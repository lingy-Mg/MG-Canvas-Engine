"""After npm run build, check the editor's real pointer path without Tauri."""
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "skills/mg-canvas-diagrams/examples"


def center(node):
    box = node.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def exercise(browser, uri):
    context = professional_context(browser, viewport={"width": 1440, "height": 920}, has_touch=True)
    page = context.new_page()
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(uri)
    expect(page.locator(".mc-widget")).to_have_count(17)
    expect(page.locator('.mc-widget[data-id="gantt"]')).to_have_count(0)
    expect(page.locator(".mc-edit").first).to_have_css("opacity", "0")

    def widget(key):
        return page.locator(f'.mc-widget[data-id="{key}"]')

    def position(key):
        return page.evaluate("""async id => {
            const result = await mgCanvasTools.callTool('canvas_read',{detail:'full', ids:[id]});
            return result.structuredContent.objects[0].object.at;
        }""", key)

    assert position("gantt")
    menu = page.locator("#arrange-menu")
    for key, control in (("name", "input"), ("build", "input"), ("stage", "select"), ("finish", ".mc-action"),
                         ("notify", "input"), ("slider", "input"), ("device", "input")):
        widget(key).locator(control).first.click(button="right")
        expect(menu).to_be_visible()
        expect(menu.locator('[data-menu-key="lock"]')).to_be_visible()
        expect(menu).not_to_contain_text("联动")
        expect(menu).not_to_contain_text("添加节点图片")
        expect(menu).not_to_contain_text("排列后续节点")
        expect(widget(key)).to_have_class(re.compile(r"\bselected\b"))
        page.keyboard.press("Escape")
        expect(menu).to_be_hidden()

    def drag(node):
        x, y = center(node)
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 39, y - 16, steps=5)
        page.mouse.up()

    # Use document coordinates. The property panel may also pan the viewport.
    for key, target in (("notify", "input"), ("finish", ".mc-action"), ("name", ".mc-grip")):
        old = position(key)
        drag(widget(key).locator(target))
        assert position(key)["x"] > old["x"] + 10, key
        expect(widget("notify").locator("input")).to_be_checked()
        expect(widget("stage").locator("select")).to_have_value("active")
        page.keyboard.press("Control+z")
        assert position(key) == old, key

    name = widget("name").locator("input")
    name.click(modifiers=["Control"])
    expect(widget("name")).to_have_class(re.compile(r"\bselected\b"))
    expect(page.locator(".mc-panel")).to_be_visible()
    page.locator(".mc-panel").get_by_label("显示标题").uncheck()
    expect(widget("name").locator(".mc-label")).to_be_hidden()
    name.click(button="right")
    expect(menu).to_be_visible()
    page.keyboard.press("Escape")
    old = position("name")
    page.keyboard.down("Control")
    drag(name)
    page.keyboard.up("Control")
    assert position("name")["x"] > old["x"] + 10
    page.keyboard.press("Control+z")
    name.fill("输入后可选择文字")
    name.press("Control+a")
    assert name.evaluate("n=>n.selectionEnd-n.selectionStart===n.value.length")
    name.press("Enter")
    assert position("name") == old
    old = position("slider")
    drag(widget("slider").locator("input"))
    assert position("slider") == old
    assert widget("slider").locator("input").input_value() != "35"

    # Touch can move an unselected component, or cancel without committing.
    cdp = page.context.new_cdp_session(page)
    for key, control in (("notify", "input"), ("finish", ".mc-action"), ("name", ".mc-grip")):
        x, y = center(widget(key).locator(control).first)
        cdp.send("Input.dispatchTouchEvent", {"type":"touchStart", "touchPoints":[{"x":x,"y":y}]})
        page.wait_for_timeout(550)
        cdp.send("Input.dispatchTouchEvent", {"type":"touchEnd", "touchPoints":[]})
        expect(menu).to_be_visible()
        expect(menu.locator("[data-quick]")).to_have_count(4)
        expect(menu.get_by_role("menuitem", name="删除组件")).to_be_visible()
        expect(widget("notify").locator("input")).to_be_checked()
        expect(widget("stage").locator("select")).to_have_value("active")
        page.keyboard.press("Escape")

    for end in ("touchCancel", "touchEnd"):
        page.mouse.click(40, 150)
        old = position("note")
        x, y = center(widget("note").locator(".mc-grip"))
        for kind, dx in (("touchStart", 0), ("touchMove", 20), ("touchMove", 48), (end, None)):
            points = [] if dx is None else [{"x": x + dx, "y": y, "id": 1}]
            cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
        assert (position("note") != old) == (end == "touchEnd"), end

    panel = page.locator(".mc-panel")
    shots = ROOT / "dist/qa/gestures"
    shots.mkdir(exist_ok=True, parents=True)
    for key, title, selector in (("name", "负责人", ".mc-grip"), ("device", "机型", "input"),
                                 ("slider", "完成度", "input"), ("dates", "验收周期", ".mc-grip")):
        widget(key).locator(selector).first.click(modifiers=[] if selector == ".mc-grip" else ["Control"])
        expect(panel.get_by_label("标题", exact=True)).to_have_value(title)
        expect(widget(key)).to_have_class(re.compile(r"\bselected\b"))
        expect(page.locator("#flow-help")).to_contain_text("握柄")
        if key == "dates":
            page.wait_for_function("""()=>document.querySelector('.mc-widget[data-id="dates"]').getBoundingClientRect().right <=
                document.querySelector('.mc-panel').getBoundingClientRect().left""")
        page.screenshot(path=shots / (key + ".png"))
    expect(widget("device").locator("input:checked")).to_have_count(2)
    assert not errors, errors
    context.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        project = Path(tmp) / "controls.mgcanvas"
        html = Path(tmp) / "gestures.html"
        result = subprocess.check_output([sys.executable, "-X", "utf8", EXAMPLES / "mgcanvas.py", "--repo", ROOT,
                                          "new", project, "--ops", EXAMPLES / "components.json", "--check"], cwd=ROOT)
        assert json.loads(result)["verified"]
        subprocess.check_output(["node", "scripts/mgcanvas.mjs", "preview", "--file", project, "--out", html], cwd=ROOT)
        browser = pw.chromium.launch(channel="chrome", headless=True)
        exercise(browser, html.as_uri())
        browser.close()
        print("Verified component context menus, drag, undo, native inputs and touch cancellation")
