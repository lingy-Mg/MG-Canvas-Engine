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
    expect(panel.locator("li").first).to_contain_text("inc")
    expect(panel.locator("li").first).to_contain_text("3 → 5")
    panel.get_by_role("button", name="暂停").click()
    frozen = apps()["runA"]["time"]
    page.wait_for_timeout(125)
    now = apps()
    assert now["runA"]["time"] == frozen and now["runB"]["time"] > before["runB"]["time"], now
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
    assert read("status")["revision"] == revision
    load({"format": "mg-canvas.project", "version": 3, "id": "empty", "objects": []})
    expect(page.locator(".mc-widget")).to_have_count(0)
    assert not apps()
    assert not errors, errors
    page.close()
    print("OK two clocks, rollback, F2, conflict, slider, independent reset, undo, IME, confirmation and project switch")


if __name__ == "__main__":
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser, serve() as url:
        check(browser, url)
