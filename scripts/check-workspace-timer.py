"""Exercise the window timer in the built offline editor without a desktop bridge."""
import importlib
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context


def verify(page, url):
    page.clock.install()
    page.add_init_script("""{
      window.alarms = 0;
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(...args) {
        window.alarms++;
        return start.apply(this, args);
      };
    }""")
    page.goto(url)
    canvas = page.locator("#canvas")
    entry = page.locator("#timer-toggle")
    panel = page.locator("#timer-panel")
    digits = panel.get_by_role("timer")
    submit = panel.locator("button[type=submit]")
    mini = page.locator("#timer-control")
    minutes = panel.get_by_label("分钟", exact=True)
    seconds = panel.get_by_label("秒钟", exact=True)

    def click(label):
        panel.get_by_role("button", name=label, exact=True).click()

    def paste(field, text):
        field.focus()
        field.evaluate("""(el, value) => {
            const data = new DataTransfer();
            data.setData("text/plain", value);
            el.dispatchEvent(new ClipboardEvent("paste", {clipboardData:data, bubbles:true, cancelable:true}));
        }""", text)

    def visibility(hidden):
        page.evaluate("""hidden => {
            if (hidden) Object.defineProperty(document, 'hidden', {value:true, configurable:true});
            else delete document.hidden;
            document.dispatchEvent(new Event('visibilitychange'));
        }""", hidden)

    def read():
        return page.evaluate("""async () => (await mgCanvasTools.callTool(
            'canvas_read', {detail:'full'})).structuredContent""")

    def drag(x, y, dx, dy, button="left"):
        page.mouse.move(x, y)
        page.mouse.down(button=button)
        page.mouse.move(x + dx, y + dy, steps=4)
        page.mouse.up(button=button)

    expect(canvas).to_be_visible()
    before = read()
    entry.press("Enter")
    expect(minutes).to_be_focused()
    paste(minutes, "１００：３０")
    expect(submit).to_be_disabled()
    expect(minutes).to_have_value("10")
    paste(seconds, "５９：５９")
    expect(minutes).to_have_value("59")
    seconds.press("ArrowUp")
    expect(minutes).to_have_value("60")
    expect(seconds).to_have_value("00")
    seconds.press("Enter")
    pause = panel.get_by_role("button", name="暂停", exact=True)
    expect(pause).to_be_focused()
    expect(digits).to_have_text("01:00:00")
    target = pause.bounding_box()
    page.clock.fast_forward(1100)
    expect(digits).to_have_text("59:59")
    assert pause.bounding_box() == target
    stop = panel.get_by_role("button", name="停止", exact=True)
    stop.press("Enter")
    expect(panel.get_by_role("button", name="取消", exact=True)).to_be_focused()
    page.keyboard.press("Escape")
    expect(stop).to_be_focused()
    click("暂停")
    click("重置")
    expect(submit).to_be_focused()
    assert read()["revision"] == before["revision"]
    click("10 分钟")
    submit.click()
    page.clock.fast_forward(156_000)
    expect(digits).to_have_text("07:24")
    click("暂停")
    click("+ 1 分钟")
    expect(digits).to_have_text("08:24")
    click("− 1 分钟")
    click("停止")
    page.clock.fast_forward(25_000)
    click("取消")
    expect(digits).to_have_text("07:24")
    click("收起为迷你计时")
    expect(panel).to_be_hidden()
    mini.get_by_role("button", name="继续", exact=True).click()
    expect(entry).to_have_text("07:24")
    peer = page.context.new_page()
    peer.goto(url)
    expect(peer.locator("#timer-toggle")).to_have_text("计时")
    peer.close()
    entry.click()
    click("暂停")
    click("重置")
    expect(minutes).to_have_value("10")
    assert read()["revision"] == before["revision"]

    # Keep the current composition, caret and single undo step during timer actions.
    click("正计时")
    submit.click()
    visibility(True)
    page.clock.fast_forward(3_600_000)
    expect(digits).to_have_text("00:00")
    visibility(False)
    expect(digits).to_have_text("01:00:00")
    canvas.dblclick(position={"x": 248, "y": 220})
    field = page.locator("textarea.card-input")
    expect(field).to_be_focused()
    field.dispatch_event("compositionstart")
    field.fill("周末读书会")
    click("暂停")
    expect(field).to_be_focused()
    field.dispatch_event("compositionend", {"data": "周末读书会"})
    click("继续")
    expect(field).to_be_focused()
    field.press("Escape")
    assert read()["board"]["objectCount"] == before["board"]["objectCount"] + 1
    canvas.press("Control+z")
    assert read()["board"]["objectCount"] == before["board"]["objectCount"]
    canvas.press("Control+y")
    canvas.click(position={"x": 268, "y": 240})
    if not page.locator("#mind-quick-panel").is_visible():
        page.locator("#toggle-mind-properties").click()
    after = read()
    item, view = after["objects"][0]["object"], after["viewport"]
    assert item["label"] == "周末读书会"
    # Changing the timer position leaves the selection and viewport intact.
    expect(page.locator("#mind-quick-panel")).to_be_visible()
    box = panel.bounding_box()
    assert box["x"] + box["width"] < page.locator("#mind-quick-panel").bounding_box()["x"]
    drag(box["x"] + 30, box["y"] + 24, -122, 120)
    moved = panel.bounding_box()
    assert moved["x"] == box["x"] - 122 and moved["y"] == box["y"] + 120
    state = read()
    for key in ("viewport", "revision", "selection"):
        assert state[key] == after[key]
    # Dragging a canvas object, panning and zooming leave the timer in screen coordinates.
    origin = canvas.bounding_box()
    x, y = [origin[axis] + view["offset"][axis] + (item["at"][axis] + 20) * view["zoom"]
            for axis in ("x", "y")]
    drag(x, y, 72, 24)
    assert read()["objects"][0]["object"]["at"] != item["at"]
    drag(120, 480, 52, 18, "right")
    assert read()["viewport"]["offset"] != view["offset"]
    page.locator("#zoom-in").click()
    assert read()["viewport"]["zoom"] > view["zoom"]
    assert panel.bounding_box() == moved
    click("停止")
    click("确认停止")
    click("倒计时")
    minutes.fill("00")
    seconds.fill("60")
    expect(submit).to_be_disabled()
    seconds.fill("05")
    submit.click()
    expect(panel.get_by_role("button", name="− 1 分钟")).to_be_disabled()
    click("收起为迷你计时")
    canvas.dblclick(position={"x": 294, "y": 334})
    field.fill("继续讨论")
    page.clock.fast_forward(5000)
    expect(entry).to_have_text("时间到")
    expect(field).to_be_focused()
    assert page.evaluate("alarms") == 1
    entry.click()
    click("再加 1 分钟")
    expect(digits).to_have_text("01:00")
    click("关闭提醒音")
    page.clock.fast_forward(60_000)
    expect(panel.get_by_role("status")).to_contain_text("时间到")
    expect(field).to_be_focused()
    click("再来一轮")
    expect(digits).to_have_text("00:05")
    expect(field).to_be_focused()
    page.clock.fast_forward(5000)
    click("再加 1 分钟")
    click("开启提醒音")
    visibility(True)
    page.clock.fast_forward(120_000)
    visibility(False)
    expect(panel.get_by_role("status")).to_contain_text("时间到")
    assert page.evaluate("alarms") == 1
    click("完成")
    expect(field).to_have_value("继续讨论")
    field.press("Escape")
    entry.click()
    click("正计时")
    submit.click()
    page.set_viewport_size({"width": 390, "height": 640})
    expect(panel).to_be_hidden()
    expect(mini).to_be_in_viewport(ratio=1)
    entry.click()
    expect(panel).to_be_in_viewport(ratio=1)
    panel.get_by_role("button", name="暂停").press("Escape")
    expect(panel).to_be_hidden()
    expect(entry).to_be_focused()
    entry.press("Enter")
    expect(pause).to_be_focused()
    click("停止")
    click("确认停止")
    click("倒计时")
    page.set_viewport_size({"width": 560, "height": 320})

    def fits():
        expect(panel).to_be_in_viewport(ratio=1)
        assert panel.evaluate("el => el.clientHeight >= el.scrollHeight && el.clientWidth >= el.scrollWidth")

    fits()
    paste(minutes, "70:00")
    submit.click()
    fits()
    expect(digits).to_be_in_viewport(ratio=1)
    click("暂停")
    fits()
    click("停止")
    fits()
    click("确认停止")
    paste(seconds, "00:03")
    submit.click()
    visibility(True)
    page.clock.fast_forward(3000)
    expect(panel.get_by_role("status")).to_contain_text("时间到")
    visibility(False)
    fits()
    assert page.evaluate("alarms") == 2


if __name__ == "__main__":
    out = Path(__file__).resolve().parents[1] / "dist/qa/timer"
    url = importlib.import_module("check-react-browser").preview_file().as_uri()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        with professional_context(browser, offline=True, reduced_motion="reduce",
                                  viewport={"width": 1440, "height": 900}) as context:
            page = context.new_page()
            page.set_default_timeout(5000)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            try:
                verify(page, url)
                assert not errors, errors
            except Exception:
                page.screenshot(path=out / "failure.png")
                raise
        browser.close()
    print("Verified local timers, reminders, window isolation, editing focus and history.")
