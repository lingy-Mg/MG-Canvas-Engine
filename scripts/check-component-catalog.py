"""Open a plain board, store a GIF + attachment in both libraries and reuse across projects."""
import base64
import json
import re
import runpy
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright
from node_editing_browser import canvas_tool
from workspace_browser_controls import confirm_embedded_attachments, export_action, professional_context, history_action
from workspace_preview import ROOT, serve

OUT = ROOT / "dist/qa/component-catalog"
GIF = re.search(r'animatedGif="([^"]+)"', (ROOT / "tests/fixtures/images.ts").read_text("utf8")).group(1)
FILE = "单价,数量\n18,2".encode()


def source():
    return dict(objects=[
        dict(id="photo", kind="image", assetId="gif", at=dict(x=0, y=0), width=240, height=192),
        dict(id="sheet", kind="attachment", assetId="csv", name="数据.csv", at=dict(x=256, y=0), width=240, height=192)
    ], assets=[
        dict(id="gif", mime="image/gif", pixelWidth=80, pixelHeight=64, base64=GIF),
        dict(id="csv", mime="application/octet-stream", byteLength=len(FILE), base64=base64.b64encode(FILE).decode())
    ], groups={"media": ["photo", "sheet"]})


def check_wireframe_header(page, variant, name, value):
    canvas = page.locator("#canvas")
    state = canvas_tool(page, scope="selection", kind="text", detail="full")
    [row] = state["objects"]
    item = row["object"]
    assert row["group"] and item["heightMode"] == "fixed" and item["text"] == ""
    view = state["viewport"]
    point = {axis: view["offset"][axis] + (item["at"][axis] + item[size] / 2) * view["zoom"]
             for axis, size in (("x", "width"), ("y", "height"))}
    field = page.locator(".node-editor").get_by_role("textbox", name=name, exact=True)
    prop = page.locator('input[name="wireframeText"]')

    def saved():
        [current] = canvas_tool(page, ids=[item["id"]], detail="full")["objects"]
        assert current["group"] == row["group"]
        return current["object"]["text"]

    canvas.click(position=point)
    expect(field).to_be_focused()
    expect(field).to_have_value("")
    field.fill(value)
    field.press("Enter")
    expect(field).to_be_hidden()
    assert saved() == value
    expect(prop).to_have_value(value)
    canvas.screenshot(path=OUT / f"wireframe-{variant}.png")
    canvas.dblclick(position=point)
    field.fill("取消这次修改")
    field.press("Escape")
    expect(field).to_be_hidden()
    assert saved() == value
    canvas.dblclick(position=point)
    expect(field).to_have_value(value)
    field.fill("")
    field.press("Enter")
    assert saved() == ""
    canvas.press("Control+z")
    assert saved() == value
    canvas.press("Control+z")
    assert saved() == ""
    prop.fill(value)
    prop.press("Enter")
    assert saved() == value
    canvas.press("Control+z")
    assert saved() == ""


def check_shelf(browser, url):
    """The bottom strip and its side switch belong to the Android layout."""
    android = runpy.run_path(str(ROOT / "scripts/check-android-browser.py"))
    context = professional_context(browser, viewport={"width": 1420, "height": 940}, user_agent=android["USER_AGENT"])
    context.add_init_script(android["IPC"])
    page = context.new_page()
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    try:
        page.goto(url)
        canvas = page.locator("#canvas")
        shelf = page.locator("#component-shelf")
        drawer = page.locator("#component-drawer")
        opener = page.locator("#tool-interactions")
        opener.click()
        expect(shelf).to_be_visible()
        expect(shelf.locator("[data-component]")).to_have_count(17)
        expect(shelf.locator('[data-component="web"]')).to_have_count(1)
        expect(shelf.locator('[data-component="gantt"],[data-component="variable"]')).to_have_count(0)
        expect(shelf.locator('[data-component="button"]')).to_be_visible()
        expect(shelf.locator('[data-preset="textarea.todo"]')).to_have_count(0)
        shelf.screenshot(path=OUT / "shelf.png")
        shelf.get_by_role("button", name="矩形", exact=True).click()
        expect(shelf.locator("[data-prototype]:visible")).to_have_count(8)
        shelf.locator('.mc-strip [data-prototype="实心矩形"]').click()
        canvas.click(position={"x":720, "y":340})
        expect(shelf).to_be_hidden()
        [box] = canvas_tool(page, scope="selection", kind="shape", detail="full")["objects"]
        assert box["object"]["fill"] == box["object"]["stroke"]
        canvas.press("Control+z")
        opener.click()
        for variant, name, value in (("browser", "地址栏", "https://example.org/图书"),
                                     ("windows", "窗口标题", "书单 · 未命名")):
            shelf.get_by_role("button", name="原型外框", exact=True).click()
            expect(shelf.locator("[data-frame]:visible")).to_have_count(3)
            shelf.locator(f'[data-frame="{variant}"]').click()
            canvas.click(position={"x": 710, "y": 420})
            expect(shelf).to_be_hidden()
            expect(page.locator(".mc-widget")).to_have_count(0)
            check_wireframe_header(page, variant, name, value)
            canvas.press("Control+z")
            opener.click()
        shelf.get_by_role("button",name="常用",exact=True).click()
        shelf.locator('[data-component="select"]').click()
        canvas.click(position={"x":715, "y":210})
        expect(shelf).to_be_hidden()
        expect(page.locator('.mc-widget.selected[data-kind="select"]')).to_be_visible()
        opener.click()
        shelf.get_by_role("button", name="切换到左侧面板").click()
        expect(shelf).to_have_count(0)
        drawer.get_by_role("searchbox", name="搜索图形、控件或属性").fill("开关")
        drawer.get_by_role("button", name="切换到底部横条").click()
        expect(shelf.get_by_role("searchbox")).to_have_value("开关")
        expect(shelf.locator(".mc-strip button:visible")).to_have_count(1)
        shelf.get_by_role("button", name="切换到左侧面板").click()
        expect(drawer.get_by_role("searchbox", name="搜索图形、控件或属性")).to_have_value("开关")
        drawer.get_by_role("button", name="素材库", exact=True).click()
        drawer.get_by_role("button", name="保存为组件", exact=True).click()
        drawer.get_by_label("保存名称").fill("测试下拉框")
        drawer.get_by_role("button", name="保存到项目", exact=True).click()
        drawer.get_by_label("搜索素材").fill("测试")
        drawer.get_by_role("button", name="切换到底部横条").click()
        expect(drawer).to_have_count(0)
        expect(shelf.get_by_label("搜索素材")).to_have_value("测试")
        expect(shelf.locator(".mc-tile")).to_have_count(1)
        shelf.get_by_role("button", name="切换到左侧面板").click()
        expect(drawer.get_by_label("搜索素材")).to_have_value("测试")
        assert not errors, errors
    finally:
        context.close()


def check(browser, url):
    errors = []
    context = professional_context(browser, viewport={"width": 1420, "height": 940})
    page = context.new_page()
    page.set_default_timeout(6000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(url)
    picker = page.locator("#project-picker")
    dialog = page.locator(".mc-my-components")
    shelf = page.locator("#component-shelf")

    def board(name, body):
        payload = dict(format="mg-canvas.project", id=name, version=3, **body)
        picker.set_input_files(dict(name=name+".mgcanvas", mimeType="application/json", buffer=json.dumps(payload).encode()))
        expect(page.locator("#status")).to_contain_text("项目已打开")

    def status():
        return page.evaluate("""async () => (await mgCanvasTools.callTool("canvas_read",{detail:"status"})).structuredContent""")

    def wait_for_read(request, test):
        # wait_for_function treats a pending Promise as truthy. Await each tool
        # result before deciding whether the edit has actually finished.
        page.evaluate("""async request => {
            const matches = """ + test + """;
            const end = performance.now() + 5000;
            do {
                const {structuredContent:data} = await mgCanvasTools.callTool("canvas_read", request);
                if (matches(data)) return;
                await new Promise(requestAnimationFrame);
            } while (performance.now() < end);
            throw Error("Timed out reading " + request.detail);
        }""", request)

    def button(root, name):
        return root.get_by_role("button", name=name, exact=True)

    def background_playback(key):
        request = {"detail": "runtime", "ids": [key]}
        wait_for_read(request, "data => data.instances.some(t=>t.playing && t.time > 0)")
        # Keep Chrome rendering while emulating WebView2's minimize notification.
        # Relying on Chrome's own rAF throttling would hide a missing pause.
        page.evaluate("""()=>{
          window.__MGCANVAS_MINIMIZED__=true;
          dispatchEvent(new Event('mgcanvas-window-visibility'));
        }""")

        def position():
            return page.evaluate("""async request=>(await mgCanvasTools.callTool('canvas_read',request))
                .structuredContent.instances[0].time""", request)

        initial = position()
        page.wait_for_timeout(280)
        assert position() == initial
        page.evaluate("""()=>{
          Object.defineProperty(document,'hidden',{configurable:true,value:true});
          document.dispatchEvent(new Event('visibilitychange'));
          window.__MGCANVAS_MINIMIZED__=false;
          dispatchEvent(new Event('mgcanvas-window-visibility'));
        }""")
        page.wait_for_timeout(220)
        assert position() == initial
        page.evaluate("""()=>{
          delete document.hidden;
          document.dispatchEvent(new Event('visibilitychange'));
        }""")
        wait_for_read(request, f"data => data.instances.some(t=>t.playing && t.time > {initial})")

    def save_as(path, *, attachments=False):
        with page.expect_download() as download:
            export_action(page, "project-export").click()
            if attachments:
                confirm_embedded_attachments(page)
        download.value.save_as(path)

    def library():
        page.locator("#tool-interactions").click()
        expect(dialog).to_be_visible()
        expect(page.locator("#component-drawer")).to_be_visible()
        expect(shelf).to_have_count(0)
        button(dialog,"素材库").click()

    def snapshot(name):
        expect(dialog.locator(".mc-catalog-thumb img").first).to_be_visible()
        assert dialog.evaluate("(d)=>d.scrollWidth <= d.clientWidth + 1")
        dialog.screenshot(path=OUT / (name+".png"))

    try:
        expect(dialog).to_have_count(0)
        opener = page.locator("#tool-interactions")
        opener.click()
        expect(page.locator("#component-drawer")).to_be_visible()
        expect(shelf).to_have_count(0)
        expect(dialog).to_have_count(1)
        expect(opener).to_have_attribute("aria-expanded","true")
        button(dialog,"素材库").click()
        page.reload()
        expect(page.locator("#component-drawer")).to_be_visible()
        expect(button(dialog,"素材库")).to_have_attribute("aria-pressed","true")
        expect(opener).to_have_attribute("aria-expanded","true")
        page.locator("#tool-hand").click()
        page.locator("#canvas").click()
        expect(page.locator("#component-drawer")).to_be_visible()
        page.locator("#tool-select").click()
        # A single photograph, followed by an actual right click on a mind-map topic.
        single = source()
        board("one-image", dict(objects=single["objects"][:1],assets=single["assets"][:1]))
        expect(page.locator("#component-drawer")).to_be_visible()
        button(dialog,"关闭").click()
        expect(opener).to_have_attribute("aria-expanded","false")
        page.locator("#fit").click()
        canvas = page.locator("#canvas")
        canvas.click(button="right")
        page.get_by_role("menuitem", name="复制与导出").click()
        page.get_by_text("保存为组件…",exact=True).click()
        dialog.get_by_label("保存名称").fill("单图")
        button(dialog,"保存到项目").click()
        expect(dialog).to_contain_text("1 个对象")
        assert dialog.bounding_box()["x"] < 24
        thumb = dialog.locator(".mc-catalog-thumb")
        thumb.click()
        assert status()["board"]["objectCount"] == 1
        thumb.drag_to(canvas,target_position={"x":720,"y":285},steps=8)
        assert status()["board"]["objectCount"] == 2
        expect(dialog).to_be_visible()
        image = thumb.locator("img").element_handle()
        dialog.get_by_label("搜索素材").fill("不存在")
        expect(dialog.locator(".mc-tile")).to_have_count(0)
        dialog.get_by_label("搜索素材").fill("单图")
        expect(thumb).to_be_visible()
        assert image.evaluate("img => img === document.querySelector('.mc-catalog-thumb img')")
        button(dialog,"原型设计").click()
        button(dialog,"素材库").click()
        expect(dialog.get_by_label("搜索素材")).to_have_value("单图")
        expect(dialog.locator(".mc-tile")).to_have_count(1)
        dialog.get_by_label("搜索素材").fill("")
        page.keyboard.press("Escape")
        expect(page.locator("#component-drawer")).to_be_visible()
        canvas.press("Escape")
        expect(page.locator("#component-drawer")).to_be_visible()
        opener.click()
        expect(page.locator("#component-drawer")).to_be_visible()
        board("one-map",dict(objects=[{"id":"map","kind":"mindmap","origin":{"x":100,"y":200},"layout":"right",
              "topics":[{"id":"project","text":"交付"},{"id":"test","text":"现场验收","parentId":"project"}]}]))
        page.locator("#fit").click()
        expect(page.locator("#component-drawer")).to_be_visible()
        expect(dialog.locator(".mc-tile")).to_have_count(0)
        box = canvas.bounding_box()
        view = page.evaluate("""async revision=>(await mgCanvasTools.callTool("canvas_view",
            {action:"fit",baseRevision:revision})).structuredContent.viewport""",status()["revision"])
        x = box["x"]+view["offset"]["x"]+100*view["zoom"]
        y = box["y"]+view["offset"]["y"]+200*view["zoom"]
        page.mouse.click(x,y,button="right")
        page.get_by_role("menuitem", name="复制与导出").click()
        page.get_by_text("保存为组件…",exact=True).click()
        dialog.get_by_label("保存名称").fill("整张脑图")
        button(dialog,"保存到项目").click()
        expect(dialog).to_contain_text("1 个对象")
        thumb = dialog.locator(".mc-catalog-thumb")
        thumb.click()
        assert status()["board"]["objectCount"] == 1
        thumb.drag_to(canvas,target_position={"x":720,"y":285},steps=8)
        assert status()["board"]["objectCount"] == 2
        maps=page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail:'full',kind:'mindmap'})).structuredContent.objects""")
        assert all(len(m["object"]["topics"])==2 for m in maps) and len(maps)==2
        snapshot("single-mindmap")
        button(dialog,"关闭").click()
        library()
        expect(shelf.locator("[data-definition],[data-global]")).to_have_count(0)
        button(dialog,"原型设计").click()
        expect(dialog.locator(".mc-tile")).to_be_hidden()
        expect(dialog.locator(".mc-control-entry").first).to_be_visible()
        snapshot_controls = OUT / "control-library.png"
        dialog.screenshot(path=snapshot_controls)
        # Wireframes use native groups. Interactive controls open an inspector.
        entries = dialog.locator(".mc-control-entry")
        expect(entries).to_have_count(38)
        assert len(set(entries.evaluate_all("nodes => nodes.map(n => n.dataset.family)"))) == 38
        inspector = page.locator("#component-properties")
        for entry in entries.all():
            name = entry.get_attribute("data-family")
            entry.drag_to(canvas, target_position={"x":700,"y":205}, steps=8)
            if name in ("浏览器外框","手机外框","Windows 窗口"):
                state = status()
                assert state["selection"]["count"] == state["board"]["objectCount"] - 2 > 1
                if name == "手机外框":
                    assert not canvas_tool(page, scope="selection", kind="text")["objects"]
                expect(page.locator(".mc-widget")).to_have_count(0)
                history_action(page, "undo")
                assert status()["board"]["objectCount"] == 2
                continue
            if name == "Web 组件":
                expect(page.locator(".web-properties")).to_be_visible()
                expect(page.locator(".web-bar button").last).to_have_text("设置内容")
                history_action(page, "undo")
                expect(page.locator(".web-bar")).to_be_hidden()
                assert status()["board"]["objectCount"] == 2
                continue
            expect(inspector.locator("header strong").first).to_have_text(name)
            assert inspector.evaluate("p=>p.scrollWidth<=p.clientWidth+1"), name
            if name == "多选组":
                inspector.screenshot(path=OUT/"multi-properties.png")
                inspector.get_by_label("排列", exact=True).select_option("column")
                expect(inspector.get_by_label("排列", exact=True)).to_have_value("column")
                history_action(page, "undo")
            history_action(page, "undo")
            expect(page.locator(".mc-widget")).to_have_count(0)
        dialog.get_by_role("searchbox", name="搜索图形、控件或属性").fill("wireframe")
        expect(dialog.locator(".mc-control-entry:visible")).to_have_count(3)
        dialog.get_by_role("searchbox", name="搜索图形、控件或属性").fill("todo")
        expect(dialog.locator(".mc-control-entry:visible")).to_have_count(0)
        dialog.get_by_role("searchbox", name="搜索图形、控件或属性").fill("开关")
        button(dialog,"素材库").click()
        button(dialog,"原型设计").click()
        expect(dialog.locator(".mc-control-entry:visible")).to_have_count(1)
        expect(dialog.get_by_role("searchbox", name="搜索图形、控件或属性")).to_have_value("开关")
        control = dialog.locator(".mc-control-entry:visible").first
        control.click()
        expect(page.locator("#viewport")).not_to_have_attribute("data-component-pick","switch")
        expect(page.locator(".mc-widget")).to_have_count(0)
        page.set_viewport_size({"width":390,"height":740})
        control.drag_to(canvas,target_position={"x":340,"y":230},steps=8)
        expect(page.locator(".mc-widget")).to_have_count(1)
        tabs = page.locator(".desktop-panel-tabs [role=tab]")
        for width in (390, 690):
            page.set_viewport_size({"width":width,"height":740})
            expect(tabs).to_have_count(2)
            tabs.first.click()
            expect(dialog).to_be_visible()
            expect(inspector).to_be_hidden()
            expect(dialog.get_by_role("searchbox", name="搜索图形、控件或属性")).to_have_value("开关")
            tabs.last.click()
            expect(inspector).to_be_visible()
            expect(dialog).to_be_hidden()
        button(inspector,"关闭组件属性").click()
        expect(dialog).to_be_visible()
        page.set_viewport_size({"width":1420,"height":940})
        button(dialog,"素材库").click()
        expect(dialog).to_contain_text("整张脑图")
        button(dialog,"关闭").click()
        board("original", source())
        page.locator("#fit").click()
        bounds = page.locator("#canvas").bounding_box()
        page.mouse.click(bounds["x"]+bounds["width"]*.42, bounds["y"]+bounds["height"]*.47, button="right")
        page.get_by_role("menuitem", name="复制与导出").click()
        page.get_by_text("保存为组件…", exact=True).click()
        dialog.get_by_label("保存名称").fill("01 · 媒体组合")
        button(dialog, "保存到项目").click()
        expect(dialog).to_contain_text("2 个对象")
        snapshot("project")
        expect(dialog.get_by_text(re.compile("^(存入全局|管理|放置|重命名)$"))).to_have_count(0)
        button(dialog, "删除 01 · 媒体组合").click()
        expect(dialog.locator(".mc-tile")).to_have_count(0)
        assert status()["board"]["objectCount"] == 2
        button(dialog, "全局组件").click()
        button(dialog, "保存为组件").click()
        dialog.get_by_label("保存名称").fill("演示素材")
        button(dialog, "保存到全局").click()
        expect(dialog).to_contain_text("已保存")
        snapshot("global")
        button(dialog, "关闭").click()

        board("second", {"objects": []})
        assert status()["board"]["objectCount"] == 0
        library()
        button(dialog, "全局组件").click()
        tile = dialog.locator('[data-global="演示素材"]')
        expect(tile).to_be_visible()
        tile.drag_to(page.locator("#canvas"), target_position={"x": 420, "y": 270}, steps=6)
        expect(shelf).to_be_hidden()
        wait_for_read({"detail":"status"}, """({board,selection}) =>
            board.id==='second' && board.objectCount===2 && selection.ids.length===2""")
        assert len(status()["selection"]["ids"]) == 2
        history_action(page, "undo")
        assert status()["board"]["objectCount"] == 0
        history_action(page, "redo")
        assert status()["board"]["objectCount"] == 2
        expect(dialog).to_be_visible()
        button(dialog, "删除 演示素材").click()
        expect(dialog).to_contain_text("已从全局库删除")
        button(dialog, "撤销删除").click()
        expect(dialog.locator('[data-global="演示素材"]')).to_be_visible()
        button(dialog, "删除 演示素材").click()
        expect(dialog).to_contain_text("已从全局库删除")
        button(dialog, "项目组件").click()
        canvas.press("Control+a")
        button(dialog, "保存为组件").click()
        dialog.get_by_label("保存名称").fill("演示素材")
        button(dialog, "保存到项目").click()
        page.set_viewport_size({"width":390, "height":740})
        snapshot("narrow")
        dialog.locator(".mc-catalog-thumb").drag_to(canvas,target_position={"x":344,"y":405},steps=8)
        assert status()["board"]["objectCount"] == 4
        expect(page.locator("#component-drawer")).to_be_visible()
        page.set_viewport_size({"width":1420,"height":940})
        path = OUT / "reused.mgcanvas"
        save_as(path, attachments=True)
        with ZipFile(path) as archive:
            payloads = [archive.read(name) for name in archive.namelist()]
            assert payloads.count(base64.b64decode(GIF)) == 1 and payloads.count(FILE) == 1
        picker.set_input_files(path)
        expect(page.locator("#status")).to_contain_text("项目已打开")
        expect(page.locator("#component-drawer")).to_be_visible()
        library()
        tile = dialog.locator(".mc-catalog-thumb").bounding_box()
        page.mouse.move(tile["x"]+tile["width"]/2, tile["y"]+tile["height"]/2)
        page.mouse.down()
        page.mouse.move(960, 270, steps=6)
        expect(dialog.locator(".mc-catalog-drag")).to_be_visible()
        page.mouse.up()
        expect(dialog).to_be_visible()
        button(dialog,"关闭").click()
        assert status()["board"]["objectCount"] == 6
        # A local switch must actually stop the runtime, not only conceal the menu.
        def switch(enabled):
            page.locator("#desktop-settings-open").click()
            settings=page.locator("#desktop-settings")
            button(settings,"创作与输入").click()
            toggle=settings.locator("#programmable-controls")
            toggle.click()
            expect(toggle).to_have_attribute("aria-checked",str(enabled).lower())
            page.keyboard.press("Escape")

        picker.set_input_files(ROOT/"docs/fixtures/Counter-10.mgcanvas")
        add=page.locator(".mc-widget[data-id=counter] .mc-action")
        expect(add).to_be_visible()
        expect(dialog).to_have_count(0)
        initial=add.bounding_box()
        library()
        page.wait_for_function("""x => document.querySelector('.mc-widget[data-id=counter] .mc-action')
            .getBoundingClientRect().x > x""", arg=initial["x"])
        button(dialog,"关闭").click()
        page.wait_for_function("""x => Math.abs(document.querySelector('.mc-widget[data-id=counter] .mc-action')
            .getBoundingClientRect().x - x) < 1""", arg=initial["x"])
        library()
        page.mouse.move(880,280)
        page.mouse.wheel(0,120)
        page.wait_for_timeout(350)
        adjusted=add.bounding_box()
        button(dialog,"关闭").click()
        assert abs(add.bounding_box()["y"]-adjusted["y"])<1
        page.locator("#fit").click()
        add.click()
        def due():
            return page.evaluate("""async () => (await mgCanvasTools.callTool("canvas_read",
              {detail:"full",ids:["due"]})).structuredContent.objects[0].object.text""")
        wait_for_read({"detail":"full","ids":["due"]}, 'data => data.objects[0].object.text==="¥ 12.00"')
        library()
        button(dialog, "原型设计").click()
        switch(False)
        expect(page.locator("#component-drawer")).to_be_visible()
        expect(dialog).to_have_count(1)
        assert status()["programmingEnabled"] is False
        expect(add).to_have_count(0)
        page.keyboard.press("F4")
        expect(page.locator(".mg-js-studio")).to_have_count(0)
        page.locator("#tool-interactions").click()
        expect(dialog).to_be_visible()
        expect(dialog.get_by_text("原型设计", exact=True)).to_have_count(0)
        expect(dialog).to_contain_text("打包计价器")
        button(dialog,"关闭").click()
        result=page.evaluate("""async revision=>(await mgCanvasTools.callTool('canvas_plan',
            {baseRevision:revision,operations:[{op:"runAutomation",id:"counter"}]})).structuredContent""",status()["revision"])
        assert not result["ok"] and "关闭" in result["message"], result
        assert due()=="¥ 12.00"
        saved = OUT/"feature-off.mgcanvas"
        save_as(saved)
        page.reload()
        picker.set_input_files(saved)
        expect(page.locator("#status")).to_contain_text("项目已打开")
        expect(add).to_have_count(0)
        expect(dialog).to_have_count(0)
        assert due()=="¥ 12.00"
        switch(True)
        assert status()["programmingEnabled"] is True
        expect(add).to_have_count(1)
        add.click()
        wait_for_read({"detail":"full","ids":["due"]}, 'data => data.objects[0].object.text==="¥ 24.00"')
        picker.set_input_files(ROOT/"docs/fixtures/Native-Launch.mgcanvas")
        page.locator(".mc-widget[data-id=run] .mc-action").click()
        background_playback("run")
        picker.set_input_files(ROOT/"docs/fixtures/Dawn-10.mgcanvas")
        launch=page.locator(".mc-widget[data-id=launch] .mc-action")
        launch.click()
        background_playback("launch")
        switch(False)
        expect(launch).to_have_count(0)
        assert not page.evaluate("""async () => (await mgCanvasTools.callTool("canvas_read",
          {detail:"runtime",ids:["launch"]})).structuredContent.instances""")
        switch(True)
        expect(launch).to_have_count(1)
        assert not page.evaluate("""async () => (await mgCanvasTools.callTool("canvas_read",
          {detail:"runtime",ids:["launch"]})).structuredContent.instances""")
        assert not errors, errors
        print("OK timeline stopped, single image and map, control browser, disabled runtime and recovery, plain selection, project/global components, GIF, CSV bytes, native drag, undo, redo, cross-board and reopen")
    except Exception:
        print(errors, page.locator("#status").inner_text(), dialog.inner_text() if dialog.is_visible() else "")
        page.screenshot(path=OUT / "failure.png")
        raise
    finally:
        context.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with serve() as preview, sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome", headless=True)
        try:
            check_shelf(chrome, preview)
            check(chrome, preview)
        finally:
            chrome.close()
