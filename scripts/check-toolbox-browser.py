"""Check one-row toolboxes on window resize, touch screens and both languages."""
import json
from pathlib import Path
import runpy

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_menu_group, professional_context, set_workspace_theme

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/toolbox"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]
TOOLS = ["place-table", "tool-gantt", "tool-calendar", "tool-todo", "tool-calculator", "tool-timer", "tool-tier", "tool-stickers"]


def check(browser, url, locale):
    context = professional_context(browser, locale=locale, has_touch=True, viewport={"width": 1280, "height": 800})
    page = context.new_page()
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    page.locator("#project-picker").set_input_files(dict(
        name="tools.mgcanvas", mimeType="application/json",
        buffer=json.dumps(dict(format="mg-canvas.project", version=3, id="tools", objects=[], assets=[])).encode()))
    canvas = page.locator("#canvas")
    expect(canvas).to_be_visible()
    picker = page.locator("#table-options")
    expect(page.locator("html")).to_have_attribute("lang", locale)
    if locale == "zh-CN":
        set_workspace_theme(page, "light")
    page.locator("#tool-table").click()
    expect(picker.locator("button")).to_have_count(len(TOOLS))
    assert picker.locator("button").evaluate_all("nodes => nodes.map(n => n.id)") == TOOLS
    for width in (1280, 820, 488, 420, 390, 360, 320, 280, 480, 1024):
        page.set_viewport_size({"width": width, "height": 390 if width==820 else 740})
        expect(picker).to_be_in_viewport(ratio=1)
        picker.screenshot(path=OUT / f"{locale}-{width}.png")
        dims = picker.evaluate("""box => {
          const rect = box.getBoundingClientRect();
          const items = Array.from(box.querySelectorAll("button"), b => {
            const label=b.querySelector("span"), r=b.getBoundingClientRect();
            return [r.y, r.width, r.height, label.scrollWidth - label.clientWidth];
          });
          return [rect.width, rect.height, box.scrollWidth-box.clientWidth, items];
        }""")
        w, h, overflow, items = dims
        assert w <= width-15 and h < 78 and overflow <= 1, (width, dims)
        assert len({y for y, *_ in items}) == 1, (width, dims)
        assert all(bw >= min(39, (width-27)/len(TOOLS)) and bh >= 44 and clip <= 1 for _, bw, bh, clip in items), (width, dims)
    page.locator("#place-table").press("End")
    expect(page.locator("#tool-stickers")).to_be_focused()
    page.keyboard.press("ArrowRight")
    expect(page.locator("#place-table")).to_be_focused()
    page.keyboard.press("Escape")
    expect(picker).to_be_hidden()
    page.set_viewport_size({"width": 360, "height": 720})
    page.locator("#toggle-creation").tap()
    page.locator("#tool-table").tap()
    page.locator("#tool-todo").tap()
    expect(picker).to_be_hidden()
    expect(page.locator("#tool-todo")).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("Escape")
    if locale == "zh-CN":
        rect = canvas.bounding_box()
        touch = context.new_cdp_session(page)
        touch.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [
            {"x": rect["x"]+80, "y": rect["y"]+130}]})
        page.wait_for_timeout(560)  # Canvas opens the menu on release after a 500 ms hold.
        touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        touch.detach()
        menu = open_menu_group(page, "全板甘特图")
        menu.get_by_role("menuitem", name="查看全板甘特图").click()
        expect(page.locator("#mind-gantt-dialog")).to_be_visible()
        page.keyboard.press("Escape")
        canvas.click(button="right", position={"x": 80, "y": 130})
        open_menu_group(page, "全板甘特图").get_by_role("menuitem", name="插入甘特图 · 全板任务").click()
        canvas.tap(position={"x": 70, "y": 110})
        expect(page.locator("#text-format-bar").get_by_role("button", name="展开甘特图")).to_be_visible()
    assert not errors, errors
    context.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with serve() as url, sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome", headless=True)
        for locale in ("zh-CN", "en"):
            check(chrome, url, locale)
        chrome.close()
    print("OK one-row toolbox, resize, keyboard, touch, Chinese, English and board Gantt")
