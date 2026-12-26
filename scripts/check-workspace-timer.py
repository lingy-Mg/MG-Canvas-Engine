"""Exercise independent board timers in the built offline editor."""
import importlib
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from project_test_utils import project_payload
from workspace_browser_controls import export_action, professional_context


def open_editor(page, url):
    page.clock.install()
    page.add_init_script("""{
      localStorage.setItem("mg-canvas:programmable-controls", "off");
      window.alarms = 0;
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(...args) {
        window.alarms++;
        return start.apply(this, args);
      };
    }""")
    page.on("dialog", lambda d: d.accept())
    page.goto(url)


def verify(page, url, out):
    open_editor(page, url)
    canvas = page.locator("#canvas")
    panel = page.locator(".timer-controls")
    digits = panel.get_by_role("timer")
    form = page.locator(".timer-editor")
    minutes = form.get_by_label("分钟", exact=True)
    seconds = form.get_by_label("秒钟", exact=True)
    submit = form.locator("button[type=submit]")
    mode = page.locator('select[name="timer-mode"]')

    def read():
        return page.evaluate("""async () => (await mgCanvasTools.callTool(
            'canvas_read', {detail:'full'})).structuredContent""")

    def cards():
        return [row["object"] for row in read()["objects"] if row["kind"] == "timer"]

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

    def drag(x, y, dx, dy, button="left"):
        page.mouse.move(x, y)
        page.mouse.down(button=button)
        page.mouse.move(x + dx, y + dy, steps=5)
        page.mouse.up(button=button)

    def place(x, y):
        page.locator("#table-picker").click()
        expect(page.locator("#table-options #tool-timer")).to_be_visible()
        page.locator("#tool-timer").click()
        canvas.click(position={"x": x, "y": y})
        expect(digits).to_have_text("10:00")
        return cards()[-1]["id"]

    def select(key):
        state = page.evaluate("""async id => (await mgCanvasTools.callTool('canvas_read',
            {detail:'full',ids:[id]})).structuredContent""", key)
        item = next(row["object"] for row in state["objects"] if row["id"] == key)
        box, view = canvas.bounding_box(), state["viewport"]
        page.mouse.click(*[box[axis] + view["offset"][axis] + (item["at"][axis] + 24) * view["zoom"]
                           for axis in ("x", "y")])
        expect(panel).to_have_count(1)

    def control(command):
        return panel.locator(f'[data-timer-action="{command}"]')

    def action(command):
        # The keyboard overlay has no pointer targets. Use the actual face on the canvas.
        rect = control(command).bounding_box()
        x, y = rect["x"] + rect["width"]/2, rect["y"] + rect["height"]/2
        assert canvas.evaluate("(el, xy) => document.elementFromPoint(...xy) === el", [x, y]), command
        page.mouse.click(x, y)

    expect(canvas).to_be_visible()
    expect(page.locator("#timer-toggle")).to_have_count(0)
    first = place(180, 196)
    expect(mode).to_have_value("countdown")
    action("edit")
    expect(minutes).to_be_focused()
    paste(minutes, "１００：３０")
    expect(submit).to_be_disabled()
    paste(seconds, "５９：５９")
    seconds.press("ArrowUp")
    expect(minutes).to_have_value("60")
    expect(seconds).to_have_value("00")
    seconds.fill("72")
    expect(submit).to_be_disabled()
    seconds.fill("00")
    seconds.press("Enter")
    expect(digits).to_have_text("01:00:00")
    action("10")
    expect(digits).to_have_text("10:00")
    revision = read()["revision"]
    action("start")
    expect(mode).to_be_disabled()
    page.clock.fast_forward(156000)
    action("pause")
    expect(control("resume")).to_have_count(1)
    paused = digits.inner_text()
    assert paused in ("07:24", "07:23"), paused
    action("less")
    expect(digits).to_have_text("06:" + paused[-2:])
    action("more")
    expect(digits).to_have_text(paused)
    action("stop")
    expect(control("cancel")).to_have_count(1)
    page.keyboard.press("Escape")
    expect(control("resume")).to_have_count(1)
    control("resume").press("Enter")
    expect(control("pause")).to_be_focused()
    control("stop").press("Enter")
    expect(control("cancel")).to_be_focused()
    action("clear")
    assert read()["revision"] == revision
    expect(mode).to_be_enabled()
    mode.select_option("stopwatch")
    expect(digits).to_have_text("00:00")
    action("start")
    visibility(True)
    page.clock.fast_forward(3600000)
    visibility(False)
    expect(digits).to_have_text("01:00:00")

    second = place(640, 196)
    assert first != second and len(cards()) == 2
    action("edit")
    paste(minutes, "00:08")
    submit.click()
    expect(digits).to_have_text("00:08")
    action("start")
    expect(control("pause")).to_have_count(1)
    page.screenshot(path=out / "two-timers.png")
    canvas.dblclick(position={"x": 330, "y": 585})
    field = page.locator("textarea.card-input")
    expect(field).to_be_focused()
    field.dispatch_event("compositionstart")
    field.fill("周末读书会")
    sounds = page.evaluate("alarms")
    page.clock.fast_forward(8000)
    expect(field).to_be_focused()
    expect(field).to_have_value("周末读书会")
    assert page.evaluate("alarms") == sounds + 1
    field.dispatch_event("compositionend", {"data": "周末读书会"})
    field.press("Escape")
    assert read()["board"]["objectCount"] == 3
    canvas.press("Control+z")
    assert read()["board"]["objectCount"] == 2
    select(second)
    expect(panel.get_by_role("status")).to_have_text("时间到")
    action("extra")
    action("pause")
    expect(digits).to_have_text("01:00")
    action("clear")
    expect(digits).to_have_text("00:08")
    # Leaving the viewport stops periodic work, but retains the one alarm.
    def scroll(dx):
        canvas.evaluate("""async (c,deltaX)=>{
            c.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
                clientX:725,clientY:450,deltaX}));
            await new Promise(requestAnimationFrame);
        }""", dx)

    action("start")
    scroll(1700)
    shifted = panel.bounding_box()
    assert shifted["x"] + shifted["width"] < 0
    sounds = page.evaluate("alarms")
    page.clock.fast_forward(8000)
    assert page.evaluate("alarms") == sounds + 1
    scroll(-1700)
    expect(panel.get_by_role("status")).to_have_text("时间到")
    assert page.evaluate("alarms") == sounds + 1
    action("clear")
    action("sound")
    action("start")
    sounds = page.evaluate("alarms")
    page.clock.fast_forward(8000)
    expect(panel.get_by_role("status")).to_have_text("时间到")
    assert page.evaluate("alarms") == sounds
    action("clear")

    select(first)
    action("pause")
    expect(control("resume")).to_have_count(1)
    assert digits.inner_text().startswith("01:")
    frozen = digits.inner_text()
    canvas.press("Control+d")
    expect(digits).to_have_text("00:00")
    assert len(cards()) == 3 and cards()[-1]["mode"] == "stopwatch"
    canvas.press("Control+z")
    assert len(cards()) == 2
    select(first)
    expect(digits).to_have_text(frozen)
    box = panel.bounding_box()
    before = read()["viewport"]
    old_at = cards()[0]["at"]
    drag(box["x"] + 24, box["y"] + 34, 44, 70)
    assert cards()[0]["at"] != old_at
    assert read()["viewport"] == before
    expect(digits).to_have_text(frozen)
    drag(100, 525, 48, 16, "right")
    assert read()["viewport"]["offset"] != before["offset"]
    page.locator("#zoom-in").click()
    page.wait_for_function("w => document.querySelector('.timer-controls')?.offsetWidth > w", arg=box["width"])
    assert read()["viewport"]["zoom"] > before["zoom"]
    expect(digits).to_have_text(frozen)
    action("resume")
    with page.expect_download() as download:
        export_action(page, "project-export").click()
    data = download.value.path().read_bytes()
    doc = project_payload(data)["document"]
    assert doc["schemaVersion"] == 14
    assert doc["objects"][first]["mode"] == "stopwatch"
    assert doc["objects"][second]["seconds"] == 8 and not doc["objects"][second]["audible"]
    for key in (first, second):
        assert not {"interaction", "round", "elapsed", "phase", "origin"} & doc["objects"][key].keys()
    page.locator("#project-picker").set_input_files({
        "name": "周末读书会.mgcanvas", "mimeType": "application/octet-stream", "buffer": data})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    select(first)
    expect(digits).to_have_text("00:00")
    select(second)
    expect(digits).to_have_text("00:08")
    # At high zoom the right inspector can cover the upper right of a card.
    sound = page.locator('input[name="timer-sound"]')
    sound.check()
    assert cards()[1]["audible"]
    action("start")
    canvas.press("Delete")
    assert len(cards()) == 1
    sounds = page.evaluate("alarms")
    page.clock.fast_forward(10000)
    assert page.evaluate("alarms") == sounds
    canvas.press("Control+z")
    select(second)
    expect(digits).to_have_text("00:08")

    # A large board uses overscanned bitmaps during motion. Check the pixels
    # drawn into those surfaces, not just the selected timer's keyboard labels.
    shapes = [dict(id=f"s{i}", kind="shape", at=dict(x=i%20*60-600, y=i//20*80-320),
                   width=36, height=22, label=str(i)) for i in range(160)]
    shapes.append(dict(id="watch", kind="timer", mode="stopwatch", at=dict(x=-176, y=-132)))
    for key, x in [("above", 0), ("reference", 300)]:
        shapes.append(dict(id=key, kind="shape", at=dict(x=x-26, y=-22),
                           width=52, height=44, fill="#219653", label=""))
    data = json.dumps(dict(format="mg-canvas.project", version=3, id="clocks", objects=shapes))
    page.locator("#project-picker").set_input_files({
        "name": "clocks.mgcanvas", "mimeType": "application/octet-stream", "buffer": data.encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.wait_for_function("""async()=> (await mgCanvasTools.callTool('canvas_read',{}))
        .structuredContent.board.id === 'clocks'""")
    select("watch")
    action("start")
    expect(control("pause")).to_have_count(1)
    canvas.press("Escape")
    page.evaluate("""() => {
        const p=OffscreenCanvasRenderingContext2D.prototype, text=p.fillText;
        window.timerDraws=[];
        const surfaces=new WeakMap();
        let next=0;
        p.fillText=function(value,...args){
            if (/^\\d{2}:\\d{2}$/.test(value)){
                if(!surfaces.has(this.canvas))surfaces.set(this.canvas,++next);
                timerDraws.push([surfaces.get(this.canvas),value]);
            }
            return text.call(this,value,...args);
        };
    }""")

    def pan(dx):
        scroll(dx)
        covered, reference = canvas.evaluate("""c=>{
            const ctx=c.getContext('2d'),m=ctx.getTransform();
            return [0,300].map(x=>[...ctx.getImageData(m.e+x*m.a,m.f,1,1).data]);
        }""")
        # Theme-aware rendering can remap fills. Sample the same shape away from the timer.
        assert covered == reference and covered[3] == 255, (covered, reference)
        return covered

    covered = pan(10)
    first_draw = page.evaluate("timerDraws.at(-1)")
    assert first_draw, "Expected a live timer on the pan surface"
    page.clock.fast_forward(3200)
    assert pan(-10) == covered, "The clock painted over the foreground object"
    second_draw = page.evaluate("timerDraws.at(-1)")
    assert first_draw[0] == second_draw[0] and first_draw[1] != second_draw[1], (first_draw, second_draw)
    scroll(1700)
    page.clock.fast_forward(60_000)
    pan(-1700)
    assert page.evaluate("timerDraws.at(-1)[1].startsWith('01:')"), "Stale reading after returning"
    assert read()["board"]["objectCount"] == len(shapes)


def verify_lite(page, url):
    # No Pro commands are needed to run a timer received in a project.
    open_editor(page, url)
    expect(page.locator("#workspace")).to_have_attribute("data-mode", "lite")
    panel = page.locator(".timer-controls")
    art = page.locator("#tool-timer .toolbox-art")
    expect(panel).to_have_count(0)
    expect(art).to_have_count(0)
    canvas = page.locator("#canvas")
    project = dict(format="mg-canvas.project", version=3, id="round", objects=[
        dict(id="watch", kind="timer", at=dict(x=-176, y=-132), seconds=20, audible=True)])
    page.locator("#project-picker").set_input_files({
        "name": "计时.mgcanvas", "mimeType": "application/octet-stream", "buffer": json.dumps(project).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    view = page.evaluate("""async()=> (await mgCanvasTools.callTool('canvas_read',{}))
        .structuredContent.viewport""")

    def select():
        canvas.click(position={axis: view["offset"][axis] + delta * view["zoom"]
                               for axis, delta in (("x", -150), ("y", -108))})
        expect(panel.get_by_role("timer")).to_have_text("00:20")

    select()
    for _ in range(2):
        panel.locator('[data-timer-action="start"]').press("Enter")
        expect(panel.locator('[data-timer-action="pause"]')).to_have_count(1)
        canvas.press("Delete")
        expect(panel).to_have_count(0)
        page.clock.fast_forward(22000)
        assert page.evaluate("alarms") == 0
        canvas.press("Control+z")
        select()

    # Keep the same DOM anchor when the desktop layout switches modes.
    page.evaluate("window.timerAnchor=document.getElementById('tool-timer')")
    change = importlib.import_module("check-workspace-modes").change
    for mode in ("pro", "lite"):
        change(page, mode)
        expect(art).to_have_count(int(mode == "pro"))
        assert page.evaluate("!!timerAnchor && timerAnchor===document.getElementById('tool-timer')")
    select()
    panel.locator('[data-timer-action="start"]').press("Enter")
    expect(panel.locator('[data-timer-action="pause"]')).to_have_count(1)
    page.clock.fast_forward(20000)
    expect(panel.get_by_role("status")).to_have_text("时间到")
    assert page.evaluate("alarms") == 1


if __name__ == "__main__":
    out = Path(__file__).resolve().parents[1] / "dist/qa/timer"
    out.mkdir(parents=True, exist_ok=True)
    url = importlib.import_module("check-react-browser").preview_file().as_uri()
    with sync_playwright() as pw:
        with pw.chromium.launch(channel="chrome", headless=True) as browser:
            with professional_context(browser, offline=True, reduced_motion="reduce", accept_downloads=True,
                                      viewport={"width": 1440, "height": 900}) as context:
                page = context.new_page()
                page.set_default_timeout(5000)
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                try:
                    verify(page, url, out)
                    assert not errors, errors
                except Exception:
                    page.screenshot(path=out / "failure.png")
                    raise
            with browser.new_context(offline=True, reduced_motion="reduce", locale="zh-CN",
                                     viewport={"width": 1440, "height": 900}) as context:
                page = context.new_page()
                page.set_default_timeout(5000)
                page.on("pageerror", lambda error: errors.append(str(error)))
                verify_lite(page, url)
                assert not errors, errors
    print("Verified Lite and Pro timers, last timer removal and undo, input focus, reminders and project reopening.")
