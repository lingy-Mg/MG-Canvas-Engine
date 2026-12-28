"""End-to-end controls, cold-start isolation and bidirectional updates in Chrome."""
import json
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_menu_group

ROOT = Path(__file__).resolve().parents[1]


@contextmanager
def serve():
    class Quiet(SimpleHTTPRequestHandler):
        def end_headers(self):
            if self.path.startswith("/desktop/"):
                self.send_header("Content-Security-Policy", csp)
            super().end_headers()

        def log_message(self, *args):
            pass

    csp = json.loads((ROOT / "src-tauri/tauri.conf.json").read_bytes())["app"]["security"]["csp"]
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "dist"))) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/app/index.html"
        finally:
            server.shutdown()
            thread.join()


def management(page, title):
    page.locator("#tool-interactions").click()
    page.locator(".mc-more summary").click()
    page.locator(".mc-more").get_by_role("button", name=title, exact=True).click()


def board_gantt(page):
    page.locator("#canvas").click(button="right", position={"x": 35, "y": 100})
    open_menu_group(page, "全板甘特图").get_by_role("menuitem", name="查看全板甘特图").click()
    return page.locator("#mind-gantt-dialog")


def check(browser, url, inline=False):
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    page.set_default_timeout(4200)
    errors, requests, workers = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda req: requests.append(req.url) if req.url.endswith("interactions.js") else None)
    page.on("worker", lambda worker: workers.append(worker.url))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    seed = {"format": "mg-canvas.project", "version": 3, "id": "tasks", "objects": [
        {"id": "map", "kind": "mindmap", "origin": {"x": 100, "y": 200}, "layout": "right", "topics": [
            {"id": "project", "text": "交付"}, {"id": "test", "text": "现场验收", "parentId": "project"}]},
        {"id": "note", "kind": "shape", "at": {"x": 100, "y": 410}, "label": "待验收"},
    ]}
    page.locator("#project-picker").set_input_files({
        "name": "tasks.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(seed).encode(),
    })
    expect(page.locator("#status")).to_contain_text("项目已打开")
    menu, d = page.locator("#arrange-menu"), page.locator(".mi-panel[open]").last
    canvas = page.locator("#canvas")
    bounds = canvas.bounding_box()
    assert not requests
    cold_workers = len(workers)
    if "/desktop/" in url or inline:
        plan = page.evaluate("""async () => {
          const rev=(await mgCanvasTools.callTool('canvas_read',{detail:'status'})).structuredContent.revision;
          const draft={version:1,kind:'checkbox',target:{id:'map',topicId:'test'},field:'completed'};
          return (await mgCanvasTools.callTool('canvas_plan',{baseRevision:rev,operations:[
            {op:'control',id:'probe',x:450,y:10,label:'测试',config:draft},
            {op:'inspectInteraction',id:'probe'},{op:'previewInteraction',id:'probe'}
          ]})).structuredContent;
        }""")
        assert plan.get("ok") and plan["results"][2]["changes"][0]["to"] == "true", plan
        assert not page.locator(".mi-panel").count()
        assert len(workers) == cold_workers

    def button(name):
        return page.get_by_role("button", name=name, exact=True).last

    def read():
        return page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail:'full',ids:['map','note']})).structuredContent""")

    def objects():
        return {r["object"]["id"]: r["object"] for r in read()["objects"]}

    def task():
        return objects()["map"]["topics"]["test"]

    x, y = round(bounds["x"]+bounds["width"]*.24), round(bounds["y"]+bounds["height"]*.36)
    widget = page.locator(".mc-widget").first
    def config(index=0):
        management(page,"组件列表")
        d.get_by_role("button",name="配置",exact=True).nth(index).click()
        expect(page.locator(".mc-advanced-panel")).to_be_visible()

    def place(kind):
        page.locator("#tool-interactions").click()
        page.locator(f'[data-component="{kind}"]').click()
        page.mouse.click(x, y)
        expect(page.locator(".mc-panel")).to_be_visible()
        config(0 if kind=="checkbox" else 1)

    def bind():
        field=d.get_by_label("目标表达式")
        field.fill("现场验收")
        field.blur()

    def shot(name):
        if not inline:
            out = ROOT / "dist/qa/interactions"
            out.mkdir(exist_ok=True, parents=True)
            page.screenshot(path=out / (name + ".png"))

    try:
        page.mouse.click(x, y, button="right")
        expect(menu).to_be_visible()
        expect(menu).not_to_contain_text("联动")
        page.keyboard.press("Escape")
        place("checkbox")
        bind()
        shot("configuration")
        button("保存").click()
        expect(d).not_to_be_visible()
        assert len(requests) == (0 if inline else 1)
        box = widget.bounding_box()
        x,y = box["x"] + 6,box["y"] + box["height"]/2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x+30, y, steps=4)
        page.mouse.up()
        assert not task().get("completed")
        widget.get_by_role("checkbox").check()
        assert task()["completed"]
        gantt = board_gantt(page)
        expect(gantt.get_by_role("checkbox", name="完成 现场验收")).to_be_checked()
        edit = gantt.get_by_role("button", name="编辑进度 现场验收")
        edit.click()
        form = page.locator("dialog.gantt-task[open]")
        progress = form.get_by_label("任务进度", exact=True)
        apply = form.get_by_role("button", name="应用", exact=True)
        progress.fill("60")
        apply.click()
        assert task()["task"]["progress"] == 60 and not task().get("completed")
        # An external undo must not silently overwrite the new version with the open draft.
        edit.click()
        progress.fill("45")
        gantt.get_by_role("button", name="撤销").evaluate("(button) => button.click()")
        apply.click()
        expect(form.get_by_role("alert")).to_contain_text("任务已在别处更新")
        expect(progress).to_have_value("45")
        assert task()["completed"]
        form.get_by_role("button", name="取消").click()
        edit.click()
        progress.fill("45")
        form.get_by_role("button", name="任务", exact=True).click()
        form.get_by_label("开始日期").fill("2028-02-28")
        form.get_by_label("结束日期").fill("2028-03-01")
        apply.click()
        assert task()["task"]["progress"] == 45 and task()["endDate"] == "2028-03-01"
        shot("gantt")
        gantt.get_by_role("button", name="关闭甘特图").click()
        assert len(workers) == cold_workers, "ordinary controls started a worker"
        x, y = x+360, y+120
        place("button")
        bind()
        d.get_by_label("点击时").select_option("script")
        editor = d.get_by_label("轻量脚本")
        if not inline and "/desktop/" not in url:
            editor.fill("task.com")
            suggest = d.get_by_role("listbox", name="脚本补全")
            expect(suggest).to_contain_text("task.complete")
            editor.press("Tab")
            expect(editor).to_have_value("task.complete(target)")
            button("暂存草稿").click()
            editor.fill("target.")
            expect(suggest).to_be_visible()
            editor.press("Escape")
            expect(suggest).to_be_hidden()
            editor.dispatch_event("compositionstart")
            editor.fill("task.com")
            expect(suggest).to_be_hidden()
            editor.dispatch_event("compositionend")
            editor.fill('task.complete(target)\nunknown.call(target)')
            button("试算草稿").click()
            expect(d.locator("output")).to_contain_text("第 2 行")
            assert editor.evaluate("e=>e.selectionStart") >= len("task.complete(target)\n")
            button("恢复草稿").click()
            expect(editor).to_have_value("task.complete(target)")
            assert not task().get("completed")
        editor.fill('task.complete(target)')
        button("保存").click()
        page.locator('.mc-widget[data-kind="button"] .mc-action').click()
        expect(button("确认应用")).to_be_visible()
        assert not task().get("completed")
        shot("script")
        button("确认应用").click()
        assert task()["completed"]
        assert len(workers) >= cold_workers+2
        config()
        button("脚本与规则").click()
        d.get_by_text("字段变化时运行脚本").locator("..").locator("input").check()
        d.get_by_text("旧模板中的对象别名").click()
        aliases=d.get_by_label("对象表达式")
        aliases.fill("待验收")
        aliases.blur()
        d.get_by_placeholder("例如 note").fill("note")
        button("添加引用").click()
        d.get_by_label("轻量脚本").fill('if event.old && !event.value { content.set(note, param.label) }')
        d.get_by_label("参数 JSON", exact=False).fill('{"label":"已重开"}')
        button("试算草稿").click()
        expect(d.locator("pre").last).to_contain_text("已重开")
        assert objects()["note"]["label"] == "待验收"
        button("保存").click()
        widget.get_by_role("checkbox").uncheck()
        assert objects()["note"]["label"] == "待验收"
        widget.get_by_role("checkbox").check()
        management(page, "审核自动脚本")
        button("授权本次自动脚本").click()
        widget.get_by_role("checkbox").uncheck()
        assert objects()["note"]["label"] == "已重开" and not task().get("completed")
        page.keyboard.press("Control+z")
        assert objects()["note"]["label"] == "待验收" and task()["completed"], (objects()["note"], task(), page.evaluate("document.activeElement.tagName"))
        if not inline:
            management(page,"组件列表")
            d.locator("summary").first.click()
            expect(d).to_contain_text("最近计算")
            page.get_by_role("button",name="配置",exact=True).first.click()
            button("其他设置").click()
            button("模板库").click()
            d.get_by_label("模板名称").fill("验收联动")
            button("存为新模板").click()
            button("套用到配置").click()
            expect(d).to_contain_text("验收联动 · v1")
            button("保存").click()
            expect(d).not_to_be_visible()
            config()
            button("其他设置").click()
            button("模板库").click()
            button("发布下一版").click()
            button("预览升级或回退").click()
            expect(d).to_contain_text("v1 → v2")
            button("逐项试算（含脚本）").click()
            expect(d).to_contain_text("1 个对象")
            assert objects()["note"]["label"] == "待验收"
            button("确认更新 1 个实例").click()
            expect(d).not_to_be_visible()
            config()
            expect(d).to_contain_text("验收联动 · v2")
            button("取消").click()
            management(page,"组件列表")
            d.get_by_role("searchbox").fill("验收联动")
            button("选择筛选结果").click()
            button("重命名引用").click()
            d.get_by_label("新名称").fill("receipt")
            button("预演更改").click()
            button("确认更改 1 项").click()
            expect(d).not_to_be_visible()
            config()
            expect(d.get_by_label("轻量脚本")).to_have_value("if event.old && !event.value { content.set(receipt, param.label) }")
            button("取消").click()
            management(page,"组件列表")
            d.get_by_role("searchbox").fill("验收联动")
            button("选择筛选结果").click()
            button("停用").click()
            config()
            button("其他设置").click()
            expect(d.get_by_text("停用此控件").locator("..").locator("input")).to_be_checked()
        assert not errors, errors
        print("OK", "standalone" if inline else "desktop CSP" if "/desktop/" in url else "HTTP",
              "lazy requests", len(requests), "script workers", len(workers)-cold_workers)
    except Exception:
        print("errors", errors, "status", page.locator("#status").inner_text())
        print("active panels", page.locator(".mi-panel[open]").all_inner_texts(), "menu", menu.inner_text()[:250])
        shot("failure")
        raise
    finally:
        page.close()


def launch_example(browser, url):
    page = browser.new_page(viewport={"width": 1220, "height": 840}, has_touch=True)
    page.set_default_timeout(5500)
    errors, workers = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("worker", lambda worker: workers.append(worker.url))
    page.on("dialog", lambda d: d.accept())
    page.goto(url)
    page.locator("#project-picker").set_input_files(ROOT / "docs/fixtures/Interaction-Launch.mgcanvas")
    expect(page.locator("#status")).to_contain_text("项目已打开")
    panel = page.locator(".mi-panel[open]").last

    def read():
        data = page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail:'full',ids:['plan','complete','lane','memo','send']})).structuredContent""")
        return {r["object"]["id"]: r["object"] for r in data["objects"]}, data["viewport"]

    initial = len(workers)
    management(page, "审核自动脚本")
    expect(panel.get_by_label("授权 complete")).to_be_checked()
    assert len(workers) == initial
    panel.get_by_role("button", name="授权本次自动脚本").tap()
    expect(panel).not_to_be_visible()
    page.screenshot(path=ROOT / "dist/qa/interactions/launch.png")
    page.locator('.mc-widget[data-id="complete"] input').tap()
    assert read()[0]["memo"]["label"] == "已培训，可以上岗"
    expect(page.locator('.mc-widget[data-id="lane"]')).to_have_count(0)
    objects, camera = read()
    chart, bounds = objects["lane"], page.locator("#canvas").bounding_box()
    page.touchscreen.tap(bounds["x"]+camera["offset"]["x"]+(chart["at"]["x"]+chart["width"]*.95)*camera["zoom"],
                         bounds["y"]+camera["offset"]["y"]+(chart["at"]["y"]+15)*camera["zoom"])
    gantt = page.locator("#mind-gantt-dialog")
    done = gantt.get_by_role("checkbox", name="完成 展厅培训")
    expect(done).to_be_checked()
    done.uncheck()
    assert read()[0]["memo"]["label"] == "等待培训"
    gantt.get_by_role("button", name="关闭甘特图").click()
    page.mouse.click(bounds["x"]+camera["offset"]["x"]+(chart["at"]["x"]+60)*camera["zoom"],
                     bounds["y"]+camera["offset"]["y"]+(chart["at"]["y"]+10)*camera["zoom"])
    page.locator("#text-format-bar").get_by_role("button", name="甘特图", exact=True).click()
    page.get_by_role("button", name="任务范围", exact=True).click()
    panel.get_by_label("主任务及其子任务").select_option(label="任务 · 开幕筹备 / 展厅培训 · training")
    panel.get_by_role("button", name="保存", exact=True).click()
    expect(panel).not_to_be_visible()
    binding = read()[0]["lane"]["interaction"]
    assert binding["target"] == {"id": "plan", "topicId": "training"}
    assert binding.get("settings", {}) == chart["interaction"].get("settings", {})
    page.locator("#undo").click()
    assert read()[0]["lane"]["interaction"]["target"] == chart["interaction"]["target"]
    page.set_viewport_size({"width": 390, "height": 800})
    page.locator("#toggle-creation").tap()
    page.locator("#tool-interactions").tap()
    shelf = page.locator("#component-shelf")
    expect(shelf).to_be_visible()
    assert shelf.evaluate("p => p.scrollWidth <= p.clientWidth + 1")
    shelf.locator(".mc-close").tap()
    expect(shelf).to_be_hidden()
    assert not errors, errors
    page.close()
    print("OK embedded Gantt, explicit authorization, touch, narrow layout and scope cleanup")


def forms(browser, url):
    page = browser.new_page(viewport={"width": 1350, "height": 860})
    page.set_default_timeout(4500)
    page.on("dialog", lambda d: d.accept())
    page.goto(url)
    seed = {"format": "mg-canvas.project", "version": 3, "id": "form", "objects": []}
    configs = {"note": {}, "task": {"kind": "task", "task": {}},
               "title": {"kind": "text", "target": {"id": "note"}, "field": "text"},
               "days": {"kind": "dates", "target": {"id": "task"}, "field": "date"},
               "send": {"kind": "form"}}
    for i, (key, config) in enumerate(configs.items()):
        item = {"id": key, "kind": "shape", "at": {"x": 240, "y": 100+95*i}, "label": key}
        if config:
            item["interaction"] = {"version": 1, **config, "settings": {"group": "验收", "required": True}}
        seed["objects"].append(item)
    page.locator("#project-picker").set_input_files({
        "name": "form.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(seed).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    bounds, d = page.locator("#canvas").bounding_box(), page.locator(".mi-panel[open]").last
    def read():
        data = page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail:'full',ids:['note','task','send']})).structuredContent""")
        return {r["object"]["id"]: r["object"] for r in data["objects"]}, data["viewport"]
    page.locator('.mc-widget[data-id="send"] .mc-action').click()
    d.get_by_label("title *").fill("")
    d.get_by_role("button", name="提交表单").click()
    expect(d.locator("output")).to_contain_text("必填")
    d.get_by_label("title *").fill("已交付")
    d.get_by_label("开始日").fill("2028-02-28")
    d.get_by_label("结束日").fill("2028-02-29")
    d.get_by_role("button", name="提交表单").click()
    items, _ = read()
    assert items["note"]["label"] == "已交付" and items["task"]["interaction"]["task"]["endDate"] == "2028-02-29"
    page.keyboard.press("Control+z")
    items, _ = read()
    assert items["note"]["label"] == "note" and not items["task"]["interaction"]["task"].get("date")
    page.close()
    print("OK form validation, calendar, preview and single undo")


def form_drafts(browser, url):
    page = browser.new_page(viewport={"width": 1350, "height": 860})
    page.on("dialog", lambda d: d.accept())
    page.goto(url)
    seed = {"format": "mg-canvas.project", "version": 3, "id": "drafts", "objects": [
        {"id": "map", "kind": "mindmap", "origin": {"x": 180, "y": 150}, "layout": "right", "topics": [
            {"id": "root", "text": "项目"}, {"id": "first", "text": "甲", "completed": True, "parentId": "root"},
            {"id": "second", "text": "乙", "parentId": "root"}]}]}
    fields = {"branch": {"kind": "checkbox", "target": {"id": "map", "topicId": "root"}, "field": "completed"},
              "region": {"kind": "select", "value": "A", "options": ["A", "B"]},
              "city": {"kind": "select", "value": "A1", "options": ["A1", "B1"], "aliases": {"gate": {"id": "region"}}},
              "send": {"kind": "form"}}
    for i, (key, c) in enumerate(fields.items()):
        settings = {"group": "g"}
        if key == "city":
            settings["match"] = ["A", "B"]
        seed["objects"].append({"id": key, "kind": "shape", "at": {"x": 630, "y": 45+90*i}, "label": key,
                                "interaction": {"version": 1, **c, "settings": settings}})
    page.locator("#project-picker").set_input_files({
        "name": "drafts.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(seed).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")

    def read():
        data = page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail:'full',ids:['map','send','city']})).structuredContent""")
        return {r["object"]["id"]:r["object"] for r in data["objects"]}, data["viewport"]

    d = page.locator(".mi-panel[open]").last
    page.locator('.mc-widget[data-id="send"] .mc-action').click()
    assert d.get_by_label("branch").evaluate("n=>n.indeterminate")
    d.get_by_label("region").select_option("B")
    d.get_by_role("button", name="提交表单").click()
    expect(d.locator("output")).to_contain_text("选项")
    d.get_by_label("city").select_option("B1")
    d.get_by_role("button", name="提交表单").click()
    items, _ = read()
    assert items["map"]["topics"]["first"]["completed"] and items["city"]["interaction"]["value"] == "B1"
    page.keyboard.press("Control+z")
    assert read()[0]["city"]["interaction"]["value"] == "A1"
    page.close()
    print("OK partial branch preservation and dependent options in one draft")


def demo(browser, url):
    page = browser.new_page(viewport={"width": 1420, "height": 900})
    page.set_default_timeout(4500)
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    page.locator("#project-picker").set_input_files(ROOT / "docs/fixtures/Interaction-Tasks.mgcanvas")
    expect(page.locator("#status")).to_contain_text("项目已打开")
    bounds = page.locator("#canvas").bounding_box()
    panel = page.locator(".mi-panel[open]").last

    def read():
        return page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail:'full',ids:['project','report','result','accept','status','handover']})).structuredContent""")

    def objects():
        return {r["object"]["id"]: r["object"] for r in read()["objects"]}

    def click(name):
        page.locator(f'.mc-widget[data-id="{name}"] .mc-face :is(input,button)').click()

    expect(page.locator('.mc-widget[data-id="accept"]')).to_be_visible()
    page.screenshot(path=ROOT / "dist/qa/interactions/demo.png")
    click("accept")
    assert objects()["result"]["label"] == "可以交付"
    page.locator('.mc-widget[data-id="status"] select').select_option("blocked")
    assert objects()["result"]["label"] == "等待验收"
    click("handover")
    expect(panel.locator("output")).to_contain_text("解除阻塞")
    panel.get_by_role("button", name="取消").click()
    page.locator('.mc-widget[data-id="status"] select').select_option("active")
    click("handover")
    panel.get_by_role("button", name="确认应用").click()
    assert objects()["report"]["cells"][0][1]["text"] == "已签收"
    page.keyboard.press("Control+z")
    assert objects()["report"]["cells"][0][1]["text"] == "尚未签收"
    assert objects()["result"]["label"] == "等待验收"
    gantt = board_gantt(page)
    gantt.get_by_role("button", name="编辑进度 设备联调").click()
    form = page.locator("dialog.gantt-task[open]")
    form.get_by_label("结束日期").fill("2026-12-20")
    form.get_by_role("button", name="应用", exact=True).click()
    assert objects()["project"]["topics"]["acceptance"]["date"] == "2026-12-19"
    gantt.get_by_role("button", name="按依赖顺延").click()
    expect(gantt).to_contain_text("2026-12-21 至 2026-12-23")
    gantt.get_by_role("button", name="确认顺延").click()
    assert objects()["project"]["topics"]["acceptance"]["date"] == "2026-12-21"
    gantt.get_by_role("button", name="撤销").click()
    assert objects()["project"]["topics"]["acceptance"]["date"] == "2026-12-19"
    done = gantt.get_by_role("checkbox", name="完成 现场验收")
    done.check()
    expect(done).to_be_checked()
    gantt.get_by_role("button", name="撤销").click()
    expect(done).not_to_be_checked()
    page.close()
    print("OK example with dropdown, conditional writes, script guard, table and atomic undo")


def independent_topics(browser, url):
    page = browser.new_page(viewport={"width": 1350, "height": 860})
    page.set_default_timeout(5500)
    page.on("dialog", lambda d: d.accept())
    page.goto(url)
    seed = {"format": "mg-canvas.project", "version": 3, "id": "topics", "objects": [
        {"id": "map", "kind": "mindmap", "origin": {"x": 200, "y": 200}, "layout": "right", "topics": [
            {"id": "root", "text": "项目"}, {"id": "a", "text": "任务甲", "parentId": "root"},
            {"id": "b", "text": "任务乙", "parentId": "root"}]},
        {"id": "note", "kind": "shape", "at": {"x": 600, "y": 360}, "label": "原值"}]}
    page.locator("#project-picker").set_input_files({
        "name": "topics.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(seed).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    result = page.evaluate("""async () => {
       const baseRevision=(await mgCanvasTools.callTool("canvas_read",{detail:"status"})).structuredContent.revision;
       const operations=["root","a","b"].map((topicId,i)=>({op:"configureInteraction",id:"map",topicId,
         config:{version:1,kind:"hotspot",sourceTopic:topicId,command:"set",target:{id:"note"},field:"text",
            value:topicId,settings:{order:i+1}}}));
       return (await mgCanvasTools.callTool("canvas_edit",{operationId:"install",baseRevision,operations})).structuredContent;
    }""")
    assert not result.get("ok"), result
    expect(page.locator(".mc-widget")).to_have_count(0)
    page.close()
    print("OK topic click actions are rejected")


def large_gantt(browser, url):
    page = browser.new_page(viewport={"width": 1280, "height": 860})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    topics = [{"id": "root", "text": "项目", "collapsed": True}]
    topics.extend({"id": f"row-{n}", "text": f"任务 {n:04}", "parentId": "root"} for n in range(1, 10000))
    topics[1]["date"] = "2027-05-08"
    topics[2].update(date="2027-05-01", work={"after": {"id": "map", "topicId": "row-1"}})
    seed = {"format": "mg-canvas.project", "version": 3, "id": "many", "objects": [
        {"id": "map", "kind": "mindmap", "origin": {"x": 100, "y": 200}, "layout": "right", "topics": topics},
    ]}
    page.locator("#project-picker").set_input_files({
        "name": "many.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(seed).encode(),
    })
    expect(page.locator("#status")).to_contain_text("项目已打开", timeout=15000)
    gantt = board_gantt(page)
    expect(gantt).to_contain_text("10000 / 10000 行")
    rows = gantt.locator(".gantt-row")
    assert 2 < rows.count() < 100
    gantt.get_by_role("button", name="折叠全部").click()
    expect(rows).to_have_count(1)
    gantt.get_by_role("button", name="展开全部").click()
    measure = "(node)=>{const t=performance.now();node.click();return performance.now()-t}"
    dependency_ms = gantt.get_by_role("button", name="按依赖顺延").evaluate(measure)
    expect(gantt).to_contain_text("将顺延 1 项")
    gantt.get_by_role("button", name="确认顺延").click()
    start = rows.filter(has_text="任务 0002").locator(".gantt-start")
    expect(start).to_have_text("05/09")
    gantt.get_by_role("button", name="撤销").click()
    expect(start).to_have_text("05/01")
    gantt.get_by_label("搜索任务").fill("任务 9999")
    expect(rows).to_have_count(2)
    last = gantt.get_by_role("checkbox", name="完成 任务 9999")
    expect(last).not_to_be_checked()
    change_ms = last.evaluate(measure)
    expect(last).to_be_checked()
    gantt.get_by_role("button", name="撤销").click()
    expect(last).not_to_be_checked()
    assert not errors, errors
    page.close()
    print("OK 10,000 tasks, virtualized rows, search and undo. Sync ms",
          dict(edit=round(change_ms,2), dependencies=round(dependency_ms,2)))


def table_example(browser, url, unlink=False):
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    seed = json.loads((ROOT / "docs/fixtures/Interaction-Table.mgcanvas").read_text("utf8"))
    if unlink:
        table = next(x for x in seed["objects"] if x["id"] == "checklist")
        review = next(x for x in seed["objects"] if x["id"] == "review")
        review["interaction"] = dict(version=2,kind="button",command="script",aliases={"grid":{"id":"checklist"}},
                                     script="let cell = table.cell(grid, 3, 3)\ntable.unbind(cell)")
    page.locator("#project-picker").set_input_files({
        "name": "table.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(seed).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    panel, canvas = page.locator(".mi-panel[open]").last, page.locator("#canvas")

    def read():
        return page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail:'full',ids:['release','checklist','review','remove']})).structuredContent""")

    def item(name):
        return next(r["object"] for r in read()["objects"] if r["object"]["id"] == name)

    def click(name):
        page.locator(f'.mc-widget[data-id="{name}"] .mc-action').click()
        panel.get_by_role("button", name="确认应用").click()

    expect(page.locator('.mc-widget[data-id="done"]')).to_be_visible()
    if unlink:
        bounds, table, camera = canvas.bounding_box(), item("checklist"), read()["viewport"]
        page.mouse.dblclick(bounds["x"]+camera["offset"]["x"]+(table["at"]["x"]+table["width"]*.31)*camera["zoom"],
                            bounds["y"]+camera["offset"]["y"]+(table["at"]["y"]+table["height"]*.625)*camera["zoom"])
        editor = page.locator("textarea:visible").last
        expect(editor).to_have_value("陈宁")
        editor.press("Enter")
        click("review")
        assert len(item("checklist")["interaction"]["links"]) == 14
        for key, count in [("z", 15), ("y", 14), ("z", 15)]:
            page.keyboard.press("Control+" + key)
            assert len(item("checklist")["interaction"]["links"]) == count
    page.locator('.mc-widget[data-id="done"] input').check()
    assert item("release")["topics"]["integration"]["completed"]
    assert item("checklist")["cells"][2][3]["text"] == "100"
    assert item("checklist")["cells"][2][2]["text"] == "已完成"
    if unlink:
        assert not errors, errors
        page.close()
        print("OK table link index follows undo, redo and next task toggle")
        return
    page.keyboard.press("Control+z")
    assert item("checklist")["cells"][2][3]["text"] == "60"
    click("review")
    assert item("checklist")["cells"][3][2]["text"] == "进行中"
    outputs = item("review")["interaction"]["outputs"]
    click("review")
    assert item("review")["interaction"]["outputs"] == outputs
    page.screenshot(path=ROOT / "dist/qa/interactions/table-example.png")
    click("remove")
    assert item("remove")["interaction"]["aliases"]["note"]["lost"]
    page.keyboard.press("Control+z")
    assert "lost" not in item("remove")["interaction"]["aliases"]["note"]
    assert not errors, errors
    page.close()
    print("OK task table example, independent checkbox, undo, creation, reuse and removal")


def reconcile_table(browser, url):
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.set_default_timeout(5000)
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    seed = json.loads((ROOT / "docs/fixtures/Interaction-Table.mgcanvas").read_text("utf8"))
    grid = next(x for x in seed["objects"] if x["id"] == "checklist")
    grid["cells"][2][2] = "阻塞"
    page.locator("#project-picker").set_input_files({
        "name": "manual.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(seed).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    panel = page.locator(".mi-panel[open]").last
    management(page, "表格绑定")
    panel.get_by_role("button", name="核对表格与任务差异").click()
    expect(panel).to_contain_text("1 个差异")
    panel.get_by_role("button", name="本页双向格采用表格值").click()
    panel.get_by_role("button", name="预演核对结果").click()
    expect(panel).to_contain_text("active → blocked")
    panel.get_by_role("button", name="应用绑定").click()
    def stage():
        return page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail:'full',ids:['release']})).structuredContent.objects[0].object.topics.integration.work.stage""")
    assert stage() == "blocked"
    page.keyboard.press("Control+z")
    assert stage() == "active"
    page.close()
    print("OK reconcile offline cell and task with one undo")


def table_bindings(browser, url, cleanup=False, native_edit=False):
    page = browser.new_page(viewport={"width": 1420, "height": 900})
    page.set_default_timeout(5000)
    errors, workers = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("worker", lambda worker: workers.append(worker.url))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    seed = json.loads((ROOT / "docs/fixtures/Interaction-Tasks.mgcanvas").read_text("utf8"))
    objects = {item["id"]: item for item in seed["objects"]}
    objects["again"]["interaction"] = {"version": 2, "kind": "button", "command": "script",
                                          "script": 'board.request("export.png")'}
    objects["count"]["interaction"].update(version=2, trigger="change", field="status", retain="reuse",
        target={"id": "project", "topicId": "acceptance"},
        script='let badge = shape.create("进度", 450, 650)\ncontent.set(badge, event.value)')
    script = objects["handover"]["interaction"]
    script.update(version=2, retain="reuse", script='let node = shape.create("回执", 120, 620)\n'
                  'cell.set(cell, "已完成")\ncontent.set(node, "已送审")')
    if native_edit:
        for entry, code in [("handover", "let cell = table.cell(grid, 1, 2)\nview.range(cell)"),
                            ("again", 'board.request("selection.edit")')]:
            objects[entry]["interaction"] = dict(version=2, kind="button", command="script",
                                                  aliases={"grid": {"id": "report"}}, script=code)
    if cleanup:
        for entry, code in [("handover", "table.append(grid)\nlet first = table.cell(grid, 1, 1)\ntable.nodes(first, 800, 620, 1)"),
                            ("again", "let first = table.row(grid, 1)\nrow.remove(first)")]:
            objects[entry]["interaction"] = dict(version=2,kind="button",command="script",
                                                  aliases={"grid":{"id":"report"}},script=code)
    page.locator("#project-picker").set_input_files({
        "name": "bindings.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(seed).encode(),
    })
    expect(page.locator("#status")).to_contain_text("项目已打开")
    panel = page.locator(".mi-panel[open]").last

    def read():
        return page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail:'full',ids:['project','report','handover','accept','again','count']})).structuredContent""")

    def item(name):
        return next(r["object"] for r in read()["objects"] if r["object"]["id"] == name)

    def click(name):
        page.locator(f'.mc-widget[data-id="{name}"] .mc-face :is(input,button)').click()

    def value():
        return item("report")["cells"][0][1]["text"]

    cold = len(workers)
    if cleanup:
        for entry in ("handover", "again"):
            click(entry)
            panel.get_by_role("button", name="确认应用").click()
        assert item("report")["interaction"]["links"][0]["cell"]["lost"]
        management(page, "表格绑定")
        panel.get_by_role("button", name="清理失效绑定").click()
        option = panel.get_by_role("checkbox", name="同时移除", exact=False)
        expect(option).not_to_be_checked()
        option.check()
        panel.get_by_role("button", name="确认清理").click()
        expect(panel).to_have_count(0)
        assert not item("report").get("interaction", {}).get("links")
        page.keyboard.press("Control+z")
        assert item("report")["interaction"]["links"][0]["cell"]["lost"]
        assert not errors, errors
        page.close()
        print("OK explicit generated node cleanup and undo")
        return
    management(page, "表格绑定")
    panel.get_by_role("spinbutton", name="列", exact=True).fill("2")
    tasks = panel.get_by_label("任务、父主题或标题来源")
    tasks.select_option(index=next(i for i, t in enumerate(tasks.locator("option").all_text_contents()) if "acceptance" in t))
    panel.get_by_role("button", name="预演绑定").click()
    expect(panel).to_contain_text("尚未签收 → 进行中")
    assert value() == "尚未签收"
    panel.get_by_role("button", name="应用绑定").click()
    if native_edit:
        click("handover")
        panel.get_by_role("button", name="确认应用").click()
        click("again")
        expect(panel).to_contain_text("R1C2")
        assert value() == "进行中"
        panel.get_by_role("button", name="确认编辑所选文字、节点或单元格").click()
        cell = page.locator("textarea:visible").last
        expect(cell).to_have_value("进行中")
        cell.fill("阻塞")
        cell.press("Enter")
        assert value() == "阻塞"
        assert item("project")["topics"]["acceptance"]["work"]["stage"] == "blocked"
        page.keyboard.press("Control+z")
        assert value() == "进行中"
        assert item("project")["topics"]["acceptance"]["work"]["stage"] == "active"
        assert not errors, errors
        page.close()
        print("OK confirmed selection starts native edit on the previewed cell and supports undo")
        return
    click("accept")
    assert value() == "已完成"
    page.keyboard.press("Control+z")
    assert value() == "进行中"
    table, camera, bounds = item("report"), read()["viewport"], page.locator("#canvas").bounding_box()
    page.mouse.dblclick(bounds["x"]+camera["offset"]["x"]+(table["at"]["x"]+table["width"]*.75)*camera["zoom"],
                        bounds["y"]+camera["offset"]["y"]+(table["at"]["y"]+table["height"]*.5)*camera["zoom"])
    native = page.locator("textarea:visible").last
    expect(native).to_have_value("进行中")
    native.fill("阻塞")
    native.press("Enter")
    assert value() == "阻塞"
    assert item("project")["topics"]["acceptance"]["work"]["stage"] == "blocked"
    page.keyboard.press("Control+z")
    assert value() == "进行中"
    assert len(workers) == cold
    click("handover")
    expect(panel).to_contain_text("新增 1")
    panel.locator(".mi-block").filter(has_text="B1").get_by_role("button", name="定位", exact=True).first.click()
    expect(panel).to_have_count(0)
    assert value() == "进行中"
    click("handover")
    expect(panel).to_contain_text("新增 1")
    assert value() == "进行中"
    panel.get_by_role("button", name="确认应用").click()
    assert value() == "已完成"
    assert item("project")["topics"]["acceptance"]["completed"]
    created = item("handover")["interaction"]["outputs"]["node"]["id"]
    click("handover")
    expect(panel).to_contain_text("复用")
    panel.get_by_role("button", name="取消").click()
    gantt = board_gantt(page)
    gantt.get_by_role("checkbox", name="完成 现场验收").uncheck()
    assert value() != "已完成"
    gantt.get_by_role("button", name="撤销").click()
    assert value() == "已完成"
    assert item("handover")["interaction"]["outputs"]["node"]["id"] == created
    assert "outputs" not in item("count")["interaction"]
    gantt.get_by_role("button", name="关闭甘特图").click()
    management(page, "审核自动脚本")
    panel.get_by_role("button", name="授权本次自动脚本").click()
    expect(panel).not_to_be_visible()
    click("accept")
    badge = item("count")["interaction"]["outputs"]["badge"]
    click("accept")
    assert item("count")["interaction"]["outputs"]["badge"] == badge
    click("again")
    expect(page.locator("#png-export-dialog")).not_to_be_visible()
    panel.get_by_role("button", name="确认导出 PNG").click()
    expect(page.locator("#png-export-dialog")).to_be_visible()
    page.locator("#png-export-cancel").click()
    assert not errors, errors
    page.close()
    print("OK table binding, checkbox and Gantt, structural script preview and reuse")


if __name__ == "__main__":
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser, serve() as url:
        check(browser, url)
        launch_example(browser, url)
        forms(browser, url)
        form_drafts(browser, url)
        independent_topics(browser, url)
        large_gantt(browser, url)
        demo(browser, url)
        table_bindings(browser, url)
        table_bindings(browser, url, cleanup=True)
        table_bindings(browser, url, native_edit=True)
        table_example(browser, url)
        table_example(browser, url, unlink=True)
        reconcile_table(browser, url)
        check(browser, max((ROOT / "dist").glob("Canvas-*-Preview.html"), key=lambda f: f.stat().st_mtime).as_uri(), True)
        if (ROOT / "dist/desktop/app/interactions.js").is_file():
            check(browser, url.replace("/app/", "/desktop/"))
