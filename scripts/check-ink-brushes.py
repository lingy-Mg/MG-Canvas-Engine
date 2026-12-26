"""Check transient laser trails, ink tips and the eraser with actual canvas gestures."""
import importlib
import math
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

workspace = importlib.import_module("check-workspace-modes")
dispatch_pen = importlib.import_module("check-ink-browser").dispatch_pen
shots = Path(__file__).resolve().parents[1] / "dist/qa/ink-nibs"
tools = {"pen": 1, "pencil": 4, "fountain": 5, "brush": 6, "marker": 7, "highlighter": 8}


def inks(page):
    return [o for o in workspace.objects(page) if o["kind"] == "ink"]


def touch(session, phase, *points):
    session.send("Input.dispatchTouchEvent", {"type": "touch" + phase,
                 "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(points)]})


def check_laser(page):
    page.locator("#tool-ink").click()
    page.locator("#ink-laser").click()
    expect(page.locator("#ink-width")).to_be_hidden()
    dot = page.locator("#ink-laser-dot")
    trail = page.locator("#ink-laser-trail")
    held = trail.locator("[data-held]")
    before = workspace.read(page)
    page.mouse.move(300, 340)
    expect(dot).to_be_visible()
    assert dot.bounding_box() == dict(x=294, y=334, width=12, height=12)
    expect(trail).to_have_count(0)
    page.mouse.down()
    for i in range(50):
        page.mouse.move(300+(i+1)*12, 340-75*math.sin((i+1)*math.pi/25))
    page.mouse.up()
    page.mouse.move(938, 314)
    length = held.evaluate("e=>e.getTotalLength()")
    assert abs(length - 72) < .02, length
    fading = trail.locator("path:not([data-held])")
    assert fading.count() > 1
    page.screenshot(path=shots / "laser.png")
    expect(fading).to_have_count(0, timeout=3500)
    page.mouse.move(840, 490)
    expect(held).to_be_visible()
    assert held.evaluate("e=>e.getTotalLength()") == length
    page.screenshot(path=shots / "laser-end.png")
    page.mouse.down()
    expect(trail).to_have_count(0)
    page.mouse.move(867, 490)
    page.mouse.up()
    assert held.evaluate("e=>e.getTotalLength()") == 27
    page.mouse.move(400, 200)
    session = page.context.new_cdp_session(page)
    touch(session, "Start", (650, 315))
    expect(trail).to_have_count(0)
    expect(dot).to_be_visible()
    touch(session, "Move", (690, 345))
    touch(session, "End")
    expect(dot).to_be_hidden()
    assert abs(held.evaluate("e=>e.getTotalLength()") - 50) < .02
    page.locator("#tool-select").click()
    expect(dot).to_be_hidden()
    expect(held).to_be_visible()
    page.locator("#tool-ink").click()
    page.locator("#ink-brush").click()
    expect(held).to_be_visible()
    page.locator("#ink-laser").click()
    page.mouse.click(500, 350)
    expect(trail).to_have_count(0)
    after = workspace.read(page)
    assert before["revision"] == after["revision"] and before["objects"] == after["objects"]


def check_brushes(page):
    session = page.context.new_cdp_session(page)
    for row, name in enumerate(tools):
        choice = page.locator("#ink-" + name)
        expect(choice).to_be_visible()
        choice.click()
        page.locator("#ink-width").fill("18")
        y = 176 + row * 111
        for i in range(101):
            t = i / 100
            pressure = .11 + .84 * math.sin(math.pi * t)
            x = 128 + t * 446
            dy = -30 * math.sin(4 * math.pi * t)
            dispatch_pen(session, "mouseMoved" if i else "mousePressed", x, y + dy, pressure)
        dispatch_pen(session, "mouseReleased", 574, y, 0)
        for i in range(121):
            a = i * math.pi / 20
            x = 659 + i * 2.22 + 37 * math.sin(a)
            dy = 32 * math.cos(a)
            dispatch_pen(session, "mouseMoved" if i else "mousePressed", x, y + dy, .55)
        dispatch_pen(session, "mouseReleased", x, y + dy, 0)
        for i in range(12):
            dispatch_pen(session, "mouseMoved" if i else "mousePressed", 1012 + 15*i, y+16-3*i, .68)
        dispatch_pen(session, "mouseReleased", 1177, y-17, 0)
    page.mouse.move(30, 25)
    data = inks(page)
    assert [o["brushVersion"] for o in data] == [v for v in tools.values() for _ in range(3)]
    assert all(o["baseWidth"] == 18 and o["subpixel"] for o in data)
    assert all(min(s[2] for s in o["samples"]) < .15 < .9 < max(s[2] for s in o["samples"]) for o in data[::3])
    page.screenshot(path=shots / "brushes.png")


def check_eraser(page):
    ring, slider = page.locator("#ink-eraser-ring"), page.locator("#ink-width")
    page.locator("#ink-eraser").click()
    expect(slider).to_have_accessible_name("橡皮直径")
    expect(slider).to_be_visible()
    slider.press("End")
    expect(slider).to_have_value("512")
    page.mouse.move(480, 450)
    expect(ring).to_be_visible()
    assert ring.bounding_box() == dict(x=224, y=194, width=512, height=512)
    assert page.locator("#canvas").evaluate("e=>getComputedStyle(e).cursor") == "none"
    page.screenshot(path=shots / "eraser.png")
    before = inks(page)
    page.mouse.down()
    page.mouse.move(720, 450, steps=4)
    assert ring.bounding_box()["x"] == 464
    page.keyboard.press("Escape")
    page.mouse.up()
    assert inks(page) == before
    page.mouse.click(480, 450)
    remaining = inks(page)
    assert 0 < len(remaining) < len(before) - 3
    page.keyboard.press("Control+z")
    assert inks(page) == before
    page.mouse.move(40, 30)
    expect(ring).to_be_hidden()
    page.locator("#ink-pencil").click()
    expect(slider).to_have_value("18")
    page.mouse.move(500, 300)
    expect(ring).to_be_hidden()
    workspace.change(page, "pro")
    if not page.locator("#ink-tools").is_visible():
        page.locator("#tool-ink").click()
    page.locator("#ink-eraser").click()
    expect(slider).to_have_value("512")
    page.locator("#zoom-in").click()
    page.mouse.move(480, 450)
    assert ring.bounding_box() == dict(x=224, y=194, width=512, height=512)
    page.locator("#ink-thin").click()
    page.mouse.move(480, 450)
    assert ring.bounding_box()["width"] == 12
    page.locator("#ink-finger").click()
    session = page.context.new_cdp_session(page)
    touch(session, "Start", (740, 342))
    expect(ring).to_be_visible()
    assert ring.bounding_box() == dict(x=734, y=336, width=12, height=12)
    touch(session, "Cancel")
    expect(ring).to_be_hidden()
    assert inks(page) == before
    page.set_viewport_size({"width": 360, "height": 740})
    expect(slider).to_be_in_viewport(ratio=1)
    page.screenshot(path=shots / "narrow.png")


if __name__ == "__main__":
    shots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 920}, locale="zh-CN",
                                device_scale_factor=1.5, reduced_motion="reduce", offline=True, has_touch=True)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_default_timeout(5000)
        page.goto(workspace.checks.preview_file().as_uri())
        try:
            check_laser(page)
            check_brushes(page)
            check_eraser(page)
            assert not errors, errors
        except Exception:
            print("Page errors", errors)
            page.screenshot(path=shots / "failure.png")
            raise
        browser.close()
    print("Verified laser fading and retention, six tips, pressure, eraser size, hover, cancellation, undo and zoom.")
