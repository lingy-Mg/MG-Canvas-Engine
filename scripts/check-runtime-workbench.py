"""Browser regression for concurrently clocked board apps. Run after npm run build."""
import json
import runpy
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]


def fixture():
    objects = []

    def add(key, x, y, label, kind="button", **config):
        objects.append({"id": key, "kind": "shape", "label": label, "at": {"x": x, "y": y},
                        "width": 205, "height": 64, "interaction": {"version": 2, "kind": kind, **config}})

    for name, x in [("A", 160), ("B", 430)]:
        add("out"+name, x, 180, "当前值", "display", value="原稿")
        add("inc"+name, x, 260, "加二")
        add("fail"+name, x, 340, "失败")
        add("clear"+name, x, 420, "复位")
        add("seek"+name, x, 500, "时间", "range", value="0", min=0, max=90, step=1)
        add("meter"+name, x, 580, "进度", "progress", value="0", settings={"variant": "dashboard"})
        add("blocked"+name, x, 660, "初始不可用")
        add("run"+name, x, 100, "主按钮 "+name, command="script",
            aliases={k: {"id": k+name} for k in ("out", "inc", "fail", "clear", "seek", "meter", "blocked")},
            script="""app(90, reset=clear, seek=seek)
state count = 0
on press { set count = count + 1 }
on inc { set count = count + 2 }
on blocked { set count = count + 99 }
on fail { set count = 32 require(false, "拒绝本次事件") }
frame.value(out, count)
frame.value(meter, count * 10)
frame.disabled(blocked, count == 0)
frame.disabled(inc, count >= 5)""")
    add("conflict", 700, 180, "冲突", command="script", aliases={"out": {"id": "outA"}},
        script='app() on press {} frame.value(out, "另一个输出")')
    add("plain", 700, 260, "普通开关", "switch", value="false")
    add("entry", 700, 340, "中文输入", "text", value="", settings={"liveInput": True})
    add("echo", 700, 420, "回显", "display", value="原稿")
    add("accept", 700, 500, "确认", settings={"confirm": "提交这次输入？"})
    add("formApp", 700, 580, "表单", command="script",
        aliases={k: {"id": k} for k in ("entry", "echo", "accept")},
        script='app() state msg="" on entry {set msg=event.value} on accept {set msg="已确认"} frame.value(echo,msg)')
    return {"format": "mg-canvas.project", "version": 3, "id": "apps", "objects": objects}


def linked_fixture():
    objects = []

    def add(key, x, y, label, kind="button", source="", refs=None, **config):
        if source:
            config.update(command="script", script=source)
        if refs:
            config["aliases"] = {name: {"id": target} for name, target in refs.items()}
        objects.append({"id": key, "kind": "shape", "label": label, "at": {"x": x, "y": y},
                        "width": 205, "height": 64, "interaction": {"version": 2, "kind": kind, **config}})

    add("common", 160, 90, "共享方法",
        source="app()\nstate count=0\naction bump(){\n set count=count+2\n}\non press{bump()}")
    shared = """app()
use common
state count=0
on plus { bump() }
on other { set count=count+1 }
on post { save(report.text,count) }
frame.value(out,count)"""
    for i, name in enumerate(["master", "copy"]):
        x = 160 + 260 * i
        refs = {k: k+name for k in ("out", "plus", "other", "post", "report", "extra")}
        refs.update({"common": "common"} if not i else {"source": "master"})
        add(name, x, 190, "实例" if i else "原应用", source="instance(source)" if i else shared, refs=refs)
        add("plus"+name, x, 280, "增加数量")
        add("other"+name, x, 370, "新按钮")
        add("extra"+name, x, 730, "改版后可用")
        add("post"+name, x, 460, "保存数量")
        add("out"+name, x, 550, "数量", "display", value="原始")
        objects.append({"id": "report"+name, "kind": "shape", "at": {"x": x, "y": 640}, "label": "待保存"})
    add("cycleA", 700, 190, "循环 A", source="app() use lib fn a(x)=x", refs={"lib": "cycleB"})
    add("cycleB", 700, 280, "循环 B", source="app() use lib fn b(x)=x", refs={"lib": "cycleA"})
    add("bad", 700, 370, "不可用的源", source="instance(source)", refs={"source": "plusmaster"})
    add("private", 700, 460, "受保护",
        source='app() state value="123456" on press{set value=entry.value}', refs={"entry": "digits"})
    add("digits", 700, 550, "分格码", "text", value="284396", settings={"variant": "otp"})
    return {"format": "mg-canvas.project", "version": 3, "id": "linked", "objects": objects}


def check(browser, url):
    page = browser.new_page(viewport={"width": 1480, "height": 920})
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(url)

    def load(data):
        page.locator("#project-picker").set_input_files({
            "name": "clock.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(data).encode()})
        expect(page.locator("#status")).to_contain_text("项目已打开")

    def widget(key):
        return page.locator(f'.mc-widget[data-id="{key}"]')

    def button(key):
        return widget(key).locator(".mc-action")

    def read(detail, **options):
        result = page.evaluate("async v => (await mgCanvasTools.callTool('canvas_read', v)).structuredContent",
                               {"detail": detail, **options})
        assert result.get("ok"), result
        return result

    def apps(**options):
        return {item["id"]: item for item in read("runtime", **options)["instances"]}

    load(fixture())
    expect(button("runA")).to_be_visible()
    assert not apps()
    rev = read("status")["revision"]
    readout = widget("outA").locator(".mc-value").element_handle()
    needle = widget("meterA").locator(".mc-gauge path[pathLength]")
    expect(needle).to_be_hidden()
    # First click on an event control may start the app before its clock.
    button("incA").click()
    expect(widget("outA")).to_contain_text("2")
    first = apps()["runA"]
    assert not first["playing"] and first["time"] == 0 and first["state"] == {"count": 2}, first
    # First click on a conditionally disabled button reveals the initial frame only.
    button("blockedB").click()
    expect(button("blockedB")).to_be_disabled()
    expect(button("blockedB")).to_have_css("opacity", "1")
    assert apps()["runB"]["state"] == {"count": 0} and not apps()["runB"]["trace"]
    expect(widget("outB")).to_contain_text("0")
    for key in ("runA", "runB"):
        button(key).click()
        expect(button(key)).to_have_text("暂停")
    before = apps()
    assert len(before) == 2 and all(r["playing"] for r in before.values()), before
    expect(button("blockedB")).to_be_enabled()
    assert list(apps(ids=["runA"])) == ["runA"]
    button("incA").click()
    expect(button("incA")).to_be_disabled()
    expect(widget("outA")).to_contain_text("5")
    assert readout.evaluate("n => n.isConnected"), "simple readouts should keep the same DOM"
    expect(needle).to_be_visible()
    expect(needle).to_have_attribute("stroke-dasharray", "50 100")
    button("failA").click()
    assert apps()["runA"]["state"] == {"count": 5}
    button("runA").press("F2")
    panel = page.locator(".mc-runtime")
    panel.locator("summary").click()
    expect(panel.locator(".mc-runtime-error")).to_contain_text("拒绝本次事件")
    expect(panel.locator("dd")).to_have_text("5")
    expect(panel.locator("li").first).to_contain_text("拒绝本次事件")
    kinds = panel.get_by_label("事件类型")
    kinds.select_option("error")
    expect(panel.locator("li")).to_have_count(1)
    kinds.select_option("all")
    search = panel.get_by_label("筛选事件")
    search.fill("加二")
    expect(panel.locator("li")).to_have_count(2)
    expect(panel.locator("li").first).to_contain_text("inc")
    expect(panel.locator("li").first).to_contain_text("3 → 5")
    panel.locator(".mc-runtime-event").last.click()
    expect(panel.locator("dd")).to_have_text("2")
    assert apps()["runA"]["state"] == {"count": 5}
    expect(widget("outA")).to_contain_text("5")
    panel.get_by_role("button", name="回到当前").click()
    expect(panel.locator("dd")).to_have_text("5")
    search.fill("")
    panel.get_by_role("button", name="暂停").click()
    frozen = apps()["runA"]["time"]
    page.wait_for_timeout(125)
    now = apps()
    assert now["runA"]["time"] == frozen and now["runB"]["time"] > before["runB"]["time"], now
    seconds = panel.get_by_label("定位到秒")
    seconds.fill("34.5")
    seconds.press("Enter")
    assert apps()["runA"]["time"] == 34.5
    panel.get_by_role("button", name="下一帧").click()
    assert apps()["runA"]["time"] == 34.533
    panel.get_by_role("button", name="上一帧").click()
    assert apps()["runA"]["time"] == 34.5 and apps()["runA"]["trace"] == now["runA"]["trace"]
    out = ROOT / "dist/qa/runtime-ui"
    out.mkdir(exist_ok=True, parents=True)
    panel.screenshot(path=out / "trace.png")
    panel.get_by_role("button", name="复位").click()
    expect(panel.locator("dd")).to_have_text("0")
    expect(needle).to_be_hidden()
    expect(button("incA")).to_be_enabled()
    assert apps()["runB"]["playing"]
    button("conflict").click()
    button("conflict").press("F2")
    if not panel.locator("summary").evaluate("e => e.parentElement.open"):
        panel.locator("summary").click()
    expect(panel.locator(".mc-runtime-error")).to_contain_text("正在使用")
    assert set(apps()) == {"runA", "runB"}
    expect(widget("outA")).to_contain_text("0")
    slider = widget("seekB").locator('input[type="range"]')
    box = slider.bounding_box()
    page.mouse.move(box["x"]+8, box["y"]+box["height"]/2)
    page.mouse.down()
    page.mouse.move(box["x"]+box["width"]*.75, box["y"]+box["height"]/2, steps=12)
    page.mouse.up()
    b = apps()["runB"]
    assert not b["playing"] and 60 < b["time"] < 80, b
    button("clearB").click()
    assert apps()["runB"]["time"] == 0
    expect(button("runB")).to_have_text("主按钮 B")
    assert read("status")["revision"] == rev
    # Ordinary edits must neither reset sibling sessions nor retroactively save their values.
    widget("plain").locator("input").click()
    assert read("status")["revision"] != rev
    assert len(apps()) == 2
    page.locator("#undo").click()
    assert len(apps()) == 2
    button("runA").press("F2")
    if not panel.locator("summary").evaluate("e => e.parentElement.open"):
        panel.locator("summary").click()
    panel.get_by_role("button", name="结束").click()
    expect(widget("outA")).to_contain_text("原稿")
    assert list(apps()) == ["runB"]
    button("conflict").click()
    expect(widget("outA")).to_contain_text("另一个输出")
    revision = read("status")["revision"]
    entry = widget("entry").locator("input")
    entry.focus()
    entry.dispatch_event("compositionstart")
    entry.evaluate("""e => {
        e.value='zhong';
        e.dispatchEvent(new InputEvent('input', {bubbles:true,isComposing:true}));
    }""")
    page.wait_for_timeout(370)
    assert "formApp" not in apps()
    entry.dispatch_event("compositionend")
    entry.fill("中文输入")
    expect(widget("echo")).to_contain_text("中文输入")
    expect(entry).to_be_focused()
    entry.fill("未提交")
    entry.press("Escape")
    expect(entry).to_have_value("中文输入")
    dialog = page.locator(".mi-panel[open]").last
    button("accept").click()
    dialog.get_by_role("button", name="取消").click()
    assert apps()["formApp"]["state"]["msg"] == "中文输入"
    button("accept").click()
    dialog.get_by_role("button", name="确定").click()
    expect(widget("echo")).to_contain_text("已确认")
    button("formApp").press("F2")
    panel.locator("summary").click()
    expect(panel.locator("ol")).to_contain_text("空文本 → 中文输入")
    assert "中文输入" not in str(apps()["formApp"]["trace"])
    assert read("status")["revision"] == revision
    linked = linked_fixture()
    load(linked)

    def show(key):
        button(key).press("F2")
        if not panel.locator("summary").evaluate("e => e.parentElement.open"):
            panel.locator("summary").click()

    def edit(operation_id, operation):
        value = {"baseRevision": read("status")["revision"], "operationId": operation_id,
                 "operations": [operation]}
        result = page.evaluate("async x => (await mgCanvasTools.callTool('canvas_edit',x)).structuredContent", value)
        assert result["ok"], result

    def update(key, old, new):
        config = next(row["interaction"] for row in linked["objects"] if row["id"] == key)
        config["script"] = config["script"].replace(old, new)
        edit("change-"+key, {"op": "configureScript", "id": key, "config": config})

    button("pluscopy").click()
    expect(widget("outcopy")).to_contain_text("2")
    button("plusmaster").click()
    expect(widget("outmaster")).to_contain_text("2")
    assert set(apps()) == {"master", "copy"}
    last = apps(trace=True)["copy"]["trace"][-1]
    assert last["sourceId"] == "pluscopy" and last["source"] == "增加数量", last
    assert last["changes"] == [{"name": "count", "sourceId": "common", "line": 4}], last
    show("copy")
    expect(panel.locator("li").first).to_contain_text("增加数量")
    panel.get_by_role("button", name="第 4 行").click()
    code = page.get_by_label("组件脚本")
    expect(code).to_be_visible()
    assert "set count=count+2" in code.evaluate("c=>c.value.slice(c.selectionStart,c.selectionEnd)")
    page.locator("#fit").click()
    button("postcopy").click()
    show("copy")
    kinds.select_option("save")
    expect(panel.locator("ol")).to_contain_text("保存到 report")
    saved = read("status")["revision"]
    assert apps(trace=True)["copy"]["trace"][-1]["saved"] == [{"id": "reportcopy", "field": "text"}]
    panel.locator(".mc-runtime-event").first.click()
    panel.get_by_role("button", name="回到当前").click()
    assert read("status")["revision"] == saved
    # Changing a transitive provider invalidates both active plans, including cached listeners.
    update("common", "count+2", "count+4")
    assert not apps()
    expect(widget("outcopy")).to_contain_text("原始")
    button("pluscopy").click()
    expect(widget("outcopy")).to_contain_text("4")
    update("master", "on other { set count=count+1 }", "on extra { bump() bump() }")
    assert not apps()
    button("extracopy").click()
    expect(widget("outcopy")).to_contain_text("8")
    edit("lock-library", {"op": "setLocked", "ids": ["common"], "locked": True})
    assert not apps()
    locked = read("status")["revision"]
    button("extracopy").click()
    show("copy")
    expect(panel.locator(".mc-runtime-error")).to_contain_text("锁定")
    assert not apps() and read("status")["revision"] == locked
    edit("unlock-library", {"op": "setLocked", "ids": ["common"], "locked": False})
    button("extracopy").click()
    expect(widget("outcopy")).to_contain_text("8")
    assert len(apps(trace=True)["copy"]["trace"][-1]["changes"]) == 2
    for key, message in [("cycleA", "循环引用"), ("bad", "共享来源失效")]:
        button(key).click()
        show(key)
        expect(panel.locator(".mc-runtime-error")).to_contain_text(message)
        assert key not in apps()
    button("private").click()
    show("private")
    expect(panel).to_contain_text("敏感输入")
    assert "284396" not in panel.inner_text()
    private = apps()["private"]
    assert private.get("redacted") and not private["state"] and not private["trace"], private
    # Changing the input type cannot disclose a prior private session.
    edit("new-privacy", {"op": "configureInteraction", "id": "digits",
                         "config": {"version": 2, "kind": "text", "value": "公开输入"}})
    assert "private" not in apps()
    assert "284396" not in str(apps(trace=True))
    button("private").click()
    show("private")
    expect(panel).to_contain_text("公开输入")
    assert apps()["private"]["state"]["value"] == "公开输入"
    legacy = linked_fixture()
    legacy["id"] = "compatibility"
    for item in legacy["objects"]:
        if item["id"] in ["master", "copy"]:
            item["interaction"]["parameters"] = {"limit": 3} if item["id"] == "master" else {"custom": True}
    load(legacy)

    def params():
        result = read("full", ids=["master", "copy"])
        return {r["object"]["id"]: r["object"]["interaction"]["parameters"] for r in result["objects"]}

    def package(key):
        button(key).press("F2")
        section = page.locator(".mc-package")
        section.locator(":scope > summary").click()
        return section

    initial = params()
    section = package("copy")
    section.locator(".mc-compat > summary").click()
    section.get_by_role("button", name="补齐缺失参数").click()
    assert params()["copy"] == {"custom": True, "limit": 3}
    page.locator("#undo").click()
    assert params() == initial
    section = package("master")
    section.get_by_text("管理参数", exact=True).click()
    section.get_by_label("参数名", exact=True).fill("pace")
    section.get_by_label("初值", exact=True).fill("7")
    section.get_by_role("button", name="添加参数").click()
    assert params() == {"master": {"limit": 3, "pace": 7}, "copy": {"custom": True, "limit": 3, "pace": 7}}
    page.locator("#undo").click()
    assert params() == initial
    button("common").press("F2")
    page.locator(".mc-code > summary").click()
    original = code.input_value()
    code.fill(original.replace("action bump()", "action bump(x)").replace("press{bump()}", "press{bump(1)}"))
    rev = read("status")["revision"]
    code.press("Control+Enter")
    expect(page.locator(".mc-code output")).to_contain_text("参数数量")
    assert read("status")["revision"] == rev
    # A type mismatch cannot be repaired implicitly. If the local initial frame
    # rejects the old value, show an explicit repair with a collision-free backup.
    typed = linked_fixture()
    typed["id"] = "typed"
    master = next(o["interaction"] for o in typed["objects"] if o["id"] == "master")
    copy = next(o["interaction"] for o in typed["objects"] if o["id"] == "copy")
    master.update(script="app() state n=param.limit*2 frame.value(out,n)", parameters={"limit": 3})
    copy.update(parameters={"limit": "十", "limitLocal": "已有", "custom": True})
    load(typed)
    section = package("copy")
    section.get_by_role("button", name="转为独立脚本").click()
    expect(section.locator(":scope > output")).to_contain_text("检查参数与关联脚本")
    section.locator(".mc-compat > summary").click()
    expect(section.locator(".mc-compat")).to_contain_text("limitLocal2")
    section.get_by_role("button", name="按原件修复类型").click()
    assert params()["copy"] == {"limit": 3, "limitLocal": "已有", "limitLocal2": "十", "custom": True}
    page.locator("#undo").click()
    assert params()["copy"] == copy["parameters"]
    typed["id"] = "local"
    master["script"] = "app() state n=number(param.limit) frame.value(out,n)"
    copy["parameters"]["limit"] = "10"
    load(typed)
    section = package("copy")
    section.get_by_role("button", name="转为独立脚本").click()
    detached = read("full", ids=["copy"])["objects"][0]["object"]["interaction"]
    assert detached["parameters"] == copy["parameters"] and "instance(" not in detached["script"]
    button("copy").click()
    expect(widget("outcopy")).to_contain_text("10")
    load({"format": "mg-canvas.project", "version": 3, "id": "empty", "objects": []})
    expect(page.locator(".mc-widget")).to_have_count(0)
    assert not apps()
    assert not errors, errors
    page.close()
    print("OK two clocks, rollback, F2, linked sources, redaction, parameter repair, typed backups, detach and undo")


if __name__ == "__main__":
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser, serve() as url:
        check(browser, url)
