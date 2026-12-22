"""Run after npm run desktop:assets. --file can point to the original pricing demo."""
import argparse
import base64
import json
from pathlib import Path
import runpy
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from project_test_utils import project_payload

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "dist/qa/component-panels"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]
install_windows_bridge = runpy.run_path(str(ROOT / "scripts/check-react-browser.py"))["install_windows_bridge"]


def pricing_example():
    with TemporaryDirectory(prefix="mg-panels-") as temp:
        target = Path(temp) / "pricing.mgcanvas"
        example = ROOT / "skills/mg-canvas-diagrams/examples/library-app.json"
        subprocess.run(["node", "scripts/mgcanvas.mjs", "new", "--out", str(target), "--ops", str(example)],
                       cwd=ROOT, check=True, timeout=30, stdout=subprocess.DEVNULL)
        return target.read_bytes()


def open_board(browser, url, data, errors, desktop=True, filename="pricing.mgcanvas"):
    context = browser.new_context(viewport={"width": 1440, "height": 850})
    if desktop:
        install_windows_bridge(context)
        context.add_init_script("""addEventListener("DOMContentLoaded", () => {
          const api = window.__TAURI_INTERNALS__, invoke = api.invoke
          api.invoke = (cmd,...args) => cmd === 'desktop_fonts' ?
            Promise.resolve(['Consolas','Microsoft YaHei','Arial','Georgia']) : invoke(cmd,...args)
        })""")
    page = context.new_page()
    page.set_default_timeout(5000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url.replace("/app/", "/desktop/") if desktop else url)
    if desktop:
        encoded = "MG-CANVAS-ZIP/1\n" + base64.b64encode(data).decode() if data.startswith(b"PK") else data.decode()
        result = page.evaluate("request=>window.desktopTest(request)", [
            "open", {"fileName": filename, "fileId": "fixture", "encoded": encoded}])
        assert result["ok"], result
    else:
        page.locator("#project-picker").set_input_files({
            "name": filename, "mimeType": "application/octet-stream", "buffer": data})
    expect(page.locator(".mc-widget[data-id=second]")).to_be_visible()
    return page


def component_only(page, heading):
    panel = page.locator(".mc-panel")
    expect(panel).to_be_visible()
    expect(panel.locator("header strong").first).to_have_text(heading)
    expect(page.locator("#mind-quick-panel")).to_be_hidden()
    expect(page.locator("#mind-panel-fields form")).to_have_count(0)
    expect(page.locator("#text-format-bar")).to_be_hidden()
    expect(panel.locator(".geometry-properties")).to_have_count(1)


def canvas_only(page, heading):
    expect(page.locator("#mind-quick-panel")).to_be_visible()
    expect(page.locator("#mind-panel-title")).to_have_text(heading)
    expect(page.locator(".mc-panel")).to_be_hidden()


def check_collapsed_group(panel, rows):
    group = panel.locator(".geometry-properties")
    expect(panel.locator("header #component-geometry")).to_have_attribute("aria-expanded", "false")
    expect(group.locator("[data-custom=geometry]")).to_be_hidden()
    expect(group.locator(":scope > details:not([open])")).to_have_count(rows)
    # The group owns the single divider above the remaining object settings.
    expect(group).to_have_css("border-bottom-width", "1px")
    for row in group.locator(":scope > details").all():
        expect(row).to_have_css("border-bottom-width", "0px")


def verify_pricing(page):
    grip = page.locator(".mc-widget[data-id=second] .mc-grip")
    panel = page.locator(".mc-panel")
    grip.click()
    component_only(page, "按钮")
    check_collapsed_group(panel, 1)
    panel.locator("#component-geometry").click()
    expect(panel.locator("[name=geometry-x]")).to_have_value("252")
    title = panel.locator("input[data-title]")
    expect(title).to_have_value("加 3 件")
    expect(panel.locator(".mc-studio")).to_be_hidden()
    expect(panel.locator(".mc-open-studio")).to_contain_text("开发工作台")
    panel.get_by_role("button",name="编辑标题模板").click()
    expect(title).to_have_value("加 {param.step} 件")
    panel.locator("header strong").first.click()
    expect(title).to_have_value("加 3 件")
    toggle = page.locator("#toggle-mind-properties")
    expect(toggle).to_have_attribute("aria-controls", "component-properties")
    expect(toggle).to_have_attribute("aria-expanded", "true")
    page.screenshot(path=OUTPUT / "after-desktop.png")
    toggle.click()
    expect(toggle).to_have_attribute("aria-expanded", "false")
    expect(panel).to_be_hidden()
    page.locator("#canvas").focus()
    page.keyboard.press("Alt+F10")
    component_only(page, "按钮")
    page.keyboard.press("Escape")
    expect(panel).to_be_hidden()
    page.keyboard.press("F2")
    component_only(page, "按钮")
    expect(title).to_be_focused()
    page.keyboard.press("Escape")
    expect(page.locator("#canvas")).to_be_focused()
    grip.click()
    grip.click(button="right")
    expect(page.locator("#arrange-menu")).to_be_visible()
    expect(page.locator("#mind-quick-panel")).to_be_hidden()
    page.keyboard.press("Escape")
    page.keyboard.press("Control+Shift+l")
    canvas_only(page, "组件属性")
    page.locator("#property-lock").click()
    component_only(page, "按钮")
    page.locator("#canvas").focus()
    page.keyboard.press("h")
    expect(panel).to_be_hidden()
    page.keyboard.press("v")
    component_only(page, "按钮")
    page.keyboard.press("Control+a")
    component_only(page, "组件排列")
    check_collapsed_group(panel, 2)
    spacing = panel.locator('[data-custom="spacing"]')
    spacing.locator("summary").click()
    expect(spacing.locator('[name="arrangeGap"]')).to_be_visible()
    assert panel.evaluate("p => p.scrollWidth <= p.clientWidth")
    def positions():
        data = page.evaluate("() => window.desktopTest(['snapshot',{}])")
        objects = project_payload(data["encoded"])["document"]["objects"]
        return sorted((v["at"]["x"],v["width"]) for v in objects.values())
    before = positions()
    spacing.locator('[name="arrangeGap"]').fill("36")
    spacing.get_by_role("button", name="水平应用").click()
    moved = positions()
    assert moved != before
    assert all(abs(b - a - width - 36) <= 2 for (a,width),(b,_) in zip(moved,moved[1:])), moved
    page.locator("#canvas").press("Control+z")
    assert positions() == before
    component_only(page, "组件排列")
    expect(spacing.locator('[name="arrangeGap"]')).to_have_value("36")
    font = panel.locator(".font-picker")
    font.locator("summary").click()
    expect(font.locator('option[value="local:Consolas"]')).to_have_count(1)
    font.get_by_role("radio",name="黑体").check()
    assert page.locator(".mc-widget").evaluate_all("els => els.every(e=>getComputedStyle(e).fontFamily.includes('SimHei'))")
    panel.screenshot(path=OUTPUT/"multiple-fonts.png")
    page.locator("#canvas").press("Control+z")
    font.locator("summary").click()
    page.screenshot(path=OUTPUT / "layout.png")
    panel.get_by_role("button", name="竖排", exact=True).click()
    panel.get_by_role("button", name="应用排列", exact=True).click()
    expect(panel).to_contain_text("已应用排列")
    component_only(page, "组件排列")
    page.locator("#canvas").focus()
    page.keyboard.press("Control+z")
    component_only(page, "组件排列")
    page.context.close()


def verify_global_font(page):
    widget = page.locator(".mc-widget[data-id=second]")
    widget.locator(".mc-grip").click()
    panel = page.locator(".mc-panel")
    picker = panel.locator(".font-picker")
    follow = picker.locator(".font-default")
    settings = page.locator("#desktop-settings")
    def choose(value):
        page.locator("#desktop-settings-open").click()
        settings.locator('[data-settings-page="creation"]').click()
        setting = settings.get_by_role("combobox", name="全局默认字体")
        setting.select_option(value)
        if value == "simhei":
            settings.screenshot(path=OUTPUT / "global-font.png")
        page.keyboard.press("Escape")
        expect(settings).to_be_hidden()

    def document():
        data = page.evaluate("() => window.desktopTest(['snapshot',{}])")
        return project_payload(data["encoded"])["document"]

    before = document()
    choose("simhei")
    expect(picker.locator("summary strong")).to_have_text("默认 · 黑体")
    picker.locator("summary").click()
    expect(follow).to_have_attribute("aria-pressed", "true")
    expect(picker.locator(".font-quick label:visible")).to_have_count(3)
    assert "SimHei" in widget.evaluate("el => getComputedStyle(el).fontFamily")
    assert before == document()
    panel.screenshot(path=OUTPUT / "following.png")
    picker.get_by_role("radio", name="宋体").check()
    expect(follow).to_have_attribute("aria-pressed", "false")
    assert "SimSun" in widget.evaluate("el => getComputedStyle(el).fontFamily")
    fixed = document()
    # Reopen a saved board in the same user's second window, then change the first window.
    snapshot = page.evaluate("() => window.desktopTest(['snapshot',{}])")
    other = page.context.new_page()
    other.goto(page.url)
    result = other.evaluate("request => window.desktopTest(request)", [
        "open", {"fileName": "reopen.mgcanvas", "fileId": "reopen", "encoded": snapshot["encoded"]}])
    assert result["ok"], result
    independent = other.locator(".mc-widget[data-id=second]")
    inherited = other.locator(".mc-widget:not([data-id=second])").first
    expect(independent).to_be_visible()
    assert "SimSun" in independent.evaluate("el => getComputedStyle(el).fontFamily")
    assert "SimHei" in inherited.evaluate("el => getComputedStyle(el).fontFamily")
    choose("simsun")
    expect(picker.locator("summary strong")).to_have_text("独立 · 宋体")
    choose("local:Consolas")
    assert "SimSun" in widget.evaluate("el => getComputedStyle(el).fontFamily")
    other.wait_for_function("""() => getComputedStyle(document.querySelector('.mc-widget:not([data-id=second])')).fontFamily.includes("Consolas")""")
    assert "SimSun" in independent.evaluate("el => getComputedStyle(el).fontFamily")
    other.close()
    assert fixed == document()
    expect(follow.locator("strong")).to_have_text("Consolas")
    panel.screenshot(path=OUTPUT / "independent.png")
    follow.click()
    expect(follow).to_have_attribute("aria-pressed", "true")
    assert "Consolas" in widget.evaluate("el => getComputedStyle(el).fontFamily")
    choose("kaiti")
    assert "KaiTi" in widget.evaluate("el => getComputedStyle(el).fontFamily")
    page.locator("#canvas").press("Control+z")
    assert "SimSun" in widget.evaluate("el => getComputedStyle(el).fontFamily")
    page.locator("#canvas").press("Control+y")
    assert "KaiTi" in widget.evaluate("el => getComputedStyle(el).fontFamily")
    page.context.close()


def verify_font_presets(page):
    def document():
        data = page.evaluate("() => window.desktopTest(['snapshot',{}])")
        return project_payload(data["encoded"])["document"]

    before = document()
    panel = page.locator(".mc-panel")
    font = panel.locator(".font-picker")
    expect(font.locator("select")).to_be_hidden()
    font.get_by_role("button", name="自定义", exact=True).click()
    choices = font.get_by_role("combobox", name="替换快捷字体")
    choices.select_option("local:Consolas")
    font.locator(".font-quick input").nth(1).check()
    choices.select_option("kaiti")
    expect(font.locator(".font-quick span")).to_have_text(["Consolas", "楷体", "宋体", "微软雅黑"])
    panel.screenshot(path=OUTPUT / "custom-fonts.png")
    font.get_by_role("button", name="保存预设").click()
    expect(font.locator("select")).to_have_value("system")
    font.locator(".font-customize").click()
    font.get_by_role("button", name="恢复默认").click()
    font.locator("select").press("Escape")
    expect(font.locator(".font-quick span").first).to_have_text("Consolas")
    assert document() == before


def verify_mixed(page):
    widget = page.locator(".mc-widget[data-id=second]")
    grip = widget.locator(".mc-grip")
    grip.click()
    component_only(page, "按钮")
    verify_font_presets(page)
    box = widget.bounding_box()
    zoom = box["width"] / 200
    node = box["x"] - 132 * zoom, box["y"] + 132 * zoom
    page.mouse.click(*node)
    canvas_only(page, "流程节点属性")
    expect(page.locator("#mind-quick-panel")).to_contain_text("节点文字")
    expect(page.locator("#mind-quick-panel .geometry-properties")).to_be_hidden()
    font=page.locator("#mind-quick-panel .font-picker")
    expect(font).to_be_hidden()
    page.locator("#mind-quick-panel [data-scope=label]").click()
    expect(font).to_be_visible()
    font.locator("summary").click()
    expect(font.locator(".font-quick span")).to_have_text(["Consolas", "楷体", "宋体", "微软雅黑"])
    font.get_by_role("radio", name="Consolas").check()
    expect(font.locator("select")).to_have_value("local:Consolas")
    page.locator("#canvas").press("Control+z")
    expect(font.locator("select")).to_have_value("system")
    font.locator(".font-customize").click()
    font.get_by_role("button", name="恢复默认").click()
    font.get_by_role("button", name="保存预设").click()
    expect(font.locator(".font-quick span")).to_have_text(["黑体", "宋体", "楷体", "微软雅黑"])
    font.get_by_role("radio",name="宋体").check()
    expect(font.locator("select")).to_have_value("simsun")
    page.locator("#canvas").press("Control+z")
    expect(font.locator("select")).to_have_value("system")
    grip.click()
    component_only(page, "按钮")
    page.keyboard.down("Shift")
    page.mouse.click(*node)
    page.keyboard.up("Shift")
    canvas_only(page, "选区属性")
    expect(page.locator("#mind-quick-panel")).not_to_contain_text("节点文字")
    page.screenshot(path=OUTPUT / "mixed.png")
    page.keyboard.press("Control+a")
    page.keyboard.press("Control+g")
    component_only(page, "组件排列")
    page.keyboard.press("Control+Shift+g")
    canvas_only(page, "选区属性")
    # Manually hiding the regular inspector must survive a component visit.
    page.locator("#toggle-mind-properties").click()
    grip.click()
    component_only(page, "按钮")
    page.mouse.click(*node)
    expect(page.locator(".mc-panel")).to_be_hidden()
    expect(page.locator("#mind-quick-panel")).to_be_hidden()
    page.locator("#toggle-mind-properties").click()
    canvas_only(page, "流程节点属性")
    page.context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path)
    args = parser.parse_args()
    data = args.file.read_bytes() if args.file else pricing_example()
    filename = args.file.name if args.file else "pricing.mgcanvas"
    # Only the extra mixed-selection fixture changes. Never write the original.
    mixed = project_payload(data)
    doc = mixed["document"]
    doc.pop("scriptObjects", None)
    node = dict(doc["objects"]["amount"], id="flow", label="流程节点", at={"x": 20, "y": 200})
    del node["interaction"]
    doc["objects"]["flow"] = node
    doc["order"].append("flow")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    errors = []
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser, serve() as url:
        verify_global_font(open_board(browser, url, data, errors, filename=filename))
        verify_pricing(open_board(browser, url, data, errors, filename=filename))
        verify_mixed(open_board(browser, url, json.dumps(mixed).encode(), errors))
        web = open_board(browser, url, data, errors, desktop=False, filename=filename)
        web.locator(".mc-widget[data-id=second] .mc-grip").click()
        component_only(web, "按钮")
        web.set_viewport_size({"width": 740, "height": 820})
        component_only(web, "按钮")
        web.wait_for_function("""() => {
            const panel = document.querySelector(".mc-panel").getBoundingClientRect()
            const face = document.querySelector(".mc-widget[data-id=second]").getBoundingClientRect()
            return face.left >= 0 && face.right < panel.left
        }""")
        check_collapsed_group(web.locator(".mc-panel"), 1)
        web.screenshot(path=OUTPUT / "narrow-web.png")
        web.context.close()
    assert not errors, errors
    print("Chrome component inspector checks passed (Windows bridge + web).")


if __name__ == "__main__":
    main()
