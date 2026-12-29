"""Exercise the React shell's focus, composition, and document-bound commands in Chrome."""
import argparse
import json
from pathlib import Path
import subprocess

from project_test_utils import project_payload
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import (
    history_action, open_menu_group, open_object_menu, open_preview_settings, professional_context, set_workspace_theme,
)
from workspace_preview import serve


ROOT = Path(__file__).resolve().parents[1]


def open_workspace(page, entry):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(entry)
    expect(page.locator("#status")).to_have_attribute("data-workspace", "ready")
    return errors


def check(page, entry):
    errors = open_workspace(page, entry)
    offline = entry.startswith("file:")
    if offline:
        # Offline workbenches start blank. Exercise the same demo as the HTTP editor.
        demo = subprocess.check_output([
            "node", "--input-type=module", "-e", "import {demo} from './app/demo.ts';"
            "console.log(JSON.stringify({format:'mg-canvas.project',version:1,document:demo,assets:{}}))"
        ], cwd=ROOT)
        page.locator("#project-picker").set_input_files({
            "name": "demo.mgcanvas", "mimeType": "application/json", "buffer": demo,
        })
        expect(page.locator("#status")).to_contain_text("项目已打开")
    layers = page.locator("#layers")
    page.locator("#toggle-layers").click()
    source = layers.locator('[data-id="flow-source"]')
    source.click()
    expect(source).to_have_attribute("aria-pressed", "true")
    page.locator("#layer-lock").click()
    expect(source).to_have_attribute("data-locked", "true")
    page.locator("#layer-unlock").click()
    expect(source).to_have_attribute("data-locked", "false")

    search = page.locator("#layer-search")
    count = layers.locator("button").count()
    search.focus()
    search.dispatch_event("compositionstart", {"data": ""})
    search.fill("提交")
    expect(layers.locator("button")).to_have_count(count)
    search.dispatch_event("compositionend", {"data": "提交"})
    expect(layers.locator("button")).to_have_count(1)
    expect(source).to_be_visible()
    page.locator("#layer-search-clear").click()
    expect(layers.locator("button")).to_have_count(count)
    expect(search).to_be_focused()

    menu = page.locator("#arrange-menu")
    source.click(button="right")
    expect(menu).to_be_visible()
    open_menu_group(page, "图层与排列")
    visibility = page.locator("#arrange-submenu [data-visibility-action=toggle]")
    visibility.click()
    expect(source).to_have_attribute("data-hidden", "true")
    expect(source).to_be_focused()
    source.click()
    expect(source).to_have_attribute("data-hidden", "false")
    layers.locator('[data-id="mind-room"]').click()
    tree = page.locator("#topic-tree-list")
    root = tree.get_by_role("treeitem").first
    root.focus()
    root.press("ArrowRight")
    child = tree.get_by_role("treeitem").nth(1)
    expect(child).to_be_focused()
    child.press("Space")
    expect(child).to_have_attribute("aria-selected", "true")
    child.press("Escape")
    canvas = page.locator("#canvas")
    expect(canvas).to_be_focused()

    for theme in ("dark", "light"):
        set_workspace_theme(page, theme)
        expect(page.locator("html")).to_have_attribute("data-workspace-theme", theme)
        page.locator("#fit").click()
        canvas.click(position={"x": 10, "y": 160}, button="right")
        expect(menu).to_have_accessible_name("画布操作")
        expect(menu.get_by_role("menuitem").first).to_be_focused()
        page.keyboard.press("End")
        expect(menu.get_by_role("menuitem", name="查看整板")).to_be_focused()
        page.keyboard.press("Escape")
        expect(menu).to_be_hidden()
        expect(canvas).to_be_focused()
    page.locator("#toggle-layers").click()
    bar = page.locator("#text-format-bar")
    open_object_menu(page, source=source)
    downstream = open_menu_group(page, "图层与排列").get_by_role("menuitem", name="排列后续节点…", exact=True)
    expect(bar).to_be_visible()
    expect(bar).to_have_attribute("data-layout", "object")
    expect(downstream).to_be_visible()
    owned = "el => Object.keys(el).some(key => key.startsWith('__reactFiber$'))"
    ownership = {"downstream": downstream.evaluate(owned)}
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    layers.locator('[data-id="flow-heading"]').click()
    page.locator("#close-layers").click()
    panel = text_properties(page)
    summary = panel.locator(".font-picker summary")
    field = panel.get_by_role("spinbutton", name="字号", exact=True)
    ownership.update({"field": field.evaluate(owned), "summary": summary.evaluate(owned)})
    expect(field).to_be_visible()
    initial_size = field.input_value()
    field.fill("22")
    field.press("Enter")
    expect(field).to_have_value("22")
    history_action(page, "undo")
    text_properties(page)
    expect(field).to_have_value(initial_size)
    assert all(ownership.values()), ownership
    assert not errors, errors
    return {"reactOwned": ownership, "fontSizeUndo": True, "pageErrors": errors}


def hit_test(control):
    return control.evaluate("""element => {
      const r=element.getBoundingClientRect();
      const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight && element.contains(hit);
    }""")


def viewport(page):
    return page.evaluate("async()=> (await mgCanvasTools.callTool('canvas_read',{limit:1})).structuredContent.viewport")


def check_header(page, entry, screenshots):
    errors = open_workspace(page, entry)
    status = page.locator("#status")
    fixture = ROOT / "docs/fixtures/MG-Canvas-架构与流程/MG-Canvas-架构与流程.mgcanvas"
    page.locator("#project-picker").set_input_files(fixture)
    expect(status).to_contain_text("项目已打开")
    page.locator("#fit").click()
    header = page.locator(".desktop-toolbar")
    files = page.locator("#desktop-file")
    settings = page.locator("#desktop-settings-open")
    canvas = page.locator("#canvas")
    assert header.bounding_box()["height"] == canvas.bounding_box()["y"] <= 58
    assert page.evaluate("document.documentElement.scrollWidth===innerWidth")
    for control in (".desktop-toolbar .desktop-file-name", "#desktop-export", "#zoom-out", "#fit", "#zoom-in", "#toggle-layers"):
        assert hit_test(page.locator(control)), control
    assert hit_test(files) and hit_test(settings)
    center = page.locator("#desktop-file-center")
    dialog = page.locator("#desktop-settings")
    expect(center).to_be_hidden()
    expect(dialog).to_be_hidden()
    # The zoom controls are permanent canvas occlusions, measured relative to its origin.
    navigation = page.locator("#canvas-navigation").bounding_box()
    bounds = canvas.bounding_box()
    occlusion, = [r for r in viewport(page)["occlusions"] if r["id"] == "canvas-navigation"]
    assert occlusion["edge"] == "top"
    assert abs(occlusion["left"] - (navigation["x"] - bounds["x"])) < 1
    assert abs(occlusion["bottom"] - (navigation["y"] + navigation["height"] - bounds["y"])) < 1

    fitted = viewport(page)["zoom"]
    page.locator("#zoom-in").click()
    assert viewport(page)["zoom"] > fitted
    page.locator("#zoom-out").click()
    page.locator("#fit").click()
    assert viewport(page)["zoom"] == fitted
    for current, next_value in (("false", "true"), ("true", "false")):
        close = open_preview_settings(page, "interaction")
        snap = page.locator("#settings-drag-snap")
        expect(snap).to_have_attribute("aria-checked", current)
        snap.click()
        expect(snap).to_have_attribute("aria-checked", next_value)
        close.click()
    page.locator("#toggle-layers").click()
    expect(page.locator("#layers-panel")).to_be_visible()
    page.locator("#close-layers").click()

    size = f'{page.viewport_size["width"]}x{page.viewport_size["height"]}'
    for theme in ("dark", "light"):
        set_workspace_theme(page, theme)
        expect(page.locator("html")).to_have_attribute("data-workspace-theme", theme)
        page.locator("#fit").click()
        if screenshots:
            page.screenshot(path=screenshots / f"top-{size}-{theme}.png")
    # File center takes over the viewport. Settings uses a modal and traps focus.
    files.click()
    expect(center).to_be_visible()
    expect(page.locator("#viewport")).to_have_js_property("inert", True)
    assert not hit_test(canvas)
    for command in ("open-project", "save"):
        assert hit_test(center.locator(f'[data-workbench-command="{command}"]')), command
    if screenshots:
        page.screenshot(path=screenshots / f"top-{size}-file.png")
    page.keyboard.press("Escape")
    expect(files).to_be_focused()
    expect(page.locator("#viewport")).to_have_js_property("inert", False)
    assert hit_test(canvas)
    page.locator("#desktop-export").click()
    assert hit_test(center.locator('[data-workbench-command="project-export"]'))
    page.keyboard.press("Escape")
    settings.click()
    expect(center).to_be_hidden()
    expect(page.locator("#desktop-settings:modal")).to_be_visible()
    assert not hit_test(canvas) and dialog.evaluate("el=>el.contains(document.activeElement)")
    dialog.locator("[data-settings-page=interaction]").click()
    dialog.locator("#frame-debug").click()
    dialog.locator("#frame-rate").select_option("60")
    assert page.evaluate("localStorage.getItem('mg-canvas:workspace-frame-rate')") == "60"
    if screenshots:
        page.screenshot(path=screenshots / f"top-{size}-view.png")
    dialog.get_by_role("button", name="关闭设置").click()
    expect(dialog).to_be_hidden()
    expect(settings).to_be_focused()
    expect(page.locator("#viewport > #frame-meter")).to_be_visible()
    assert hit_test(canvas) and hit_test(page.locator("#fit"))
    set_workspace_theme(page, "system")
    expect(page.locator("html")).to_have_attribute("data-workspace-theme", "dark")
    assert not errors, errors
    return {"headerHeight": header.bounding_box()["height"], "canvasHeight": canvas.bounding_box()["height"],
            "fitZoom": fitted, "overlayOcclusion": True}


def check_settings_keyboard(page):
    settings = page.locator("#desktop-settings-open")
    settings.press("Enter")
    dialog = page.locator("#desktop-settings")
    expect(dialog.get_by_role("button", name="关闭设置")).to_be_focused()

    def tab(*selectors):
        for selector in selectors:
            page.keyboard.press("Tab")
            expect(dialog.locator(selector)).to_be_focused()

    def next_page(current):
        dialog.locator(f"[data-settings-page={current}]").press("ArrowRight")
        page.keyboard.press("Control+f")
        expect(dialog.get_by_role("searchbox", name="搜索设置")).to_be_focused()
        page.keyboard.press("ArrowDown")

    tab('input[type=search]')
    page.keyboard.press("ArrowDown")
    expect(dialog.locator("#workspace-theme input:checked")).to_be_focused()
    tab("#dock-style-icons", "#workspace-language", "#canvas-sounds", "#customize-interface", ".note-styles input:checked")
    next_page("appearance")
    expect(dialog.locator("#background-dots")).to_be_focused()
    page.keyboard.press("ArrowLeft")
    expect(dialog.locator("#background-none")).to_be_checked()
    expect(dialog.locator("#background-none")).to_be_focused()
    page.keyboard.press("ArrowRight")
    expect(dialog.locator("#background-dots")).to_be_checked()
    tab("#settings-grid-snap", ".drawing-themes input:checked")
    expect(dialog.locator("#settings-grid-snap")).not_to_be_checked()
    next_page("canvas")
    expect(dialog.locator("#wheel-mode")).to_be_focused()
    tab("#smooth-zoom", "#settings-drag-snap")
    snap = dialog.locator("#settings-drag-snap")
    for stored, checked in (("on", "true"), ("off", "false")):
        snap.press("Space")
        expect(snap).to_have_attribute("aria-checked", checked)
        assert page.evaluate("localStorage.getItem('mg-canvas:workspace-drag-snap')") == stored
    tab("#object-avoidance", "#placement-level", "#delete-connected-lines", "#reduce-motion", "#frame-debug")
    page.keyboard.press("Space")
    tab("#frame-rate")
    next_page("interaction")
    expect(dialog.locator('[data-setting=marquee] input:checked')).to_be_focused()
    tab("#flow-creation-direction", "#group-double-click", "#group-outside-opacity")
    page.keyboard.press("Escape")
    expect(settings).to_be_focused()


def tab_to(page, target):
    # Optional file actions can precede the requested item.
    for _ in range(20):
        if target.evaluate("el=>el===document.activeElement"):
            break
        page.keyboard.press("Tab")
    expect(target).to_be_focused()
    assert hit_test(target)


def check_files_keyboard(page):
    files = page.locator("#desktop-file")
    center = page.locator("#desktop-file-center")
    files.press("Enter")
    tab_to(page, center.locator('[data-workbench-command="save"]'))
    page.keyboard.press("Enter")
    expect(page.locator("#status")).to_contain_text("已保存")
    expect(files).to_be_focused()
    page.locator("#desktop-export").press("Enter")
    tab_to(page, center.locator('[data-workbench-command="project-export"]'))
    for suffix in ("editable", "markdown", "png", "html"):
        page.keyboard.press("Tab")
        expect(center.locator(f'[data-workbench-command="project-export-{suffix}"]')).to_be_focused()
    page.keyboard.press("Escape")
    files.press("Enter")
    tab_to(page, center.locator('[data-workbench-command="open-project"]'))
    tab_to(page, center.locator("#open"))
    page.keyboard.press("Enter")
    expect(center).to_be_hidden()
    expect(page.locator("#status")).not_to_contain_text("正在打开")
    expect(files).to_be_focused()


def check_format_scroll(page, touch=False):
    strip = page.locator("#text-format-bar")
    expect(strip).to_have_attribute("data-layout", "text")
    more = strip.get_by_role("button", name="更多颜色", exact=True)
    forward = strip.get_by_role("button", name="向右滚动格式栏")
    expect(forward).to_be_visible()
    for _ in range(6):
        if hit_test(more):
            break
        if touch:
            forward.tap()
        else:
            forward.click()
    assert hit_test(more)


def text_properties(page):
    panel = page.locator("#mind-quick-panel")
    if not panel.is_visible():
        page.locator("#toggle-mind-properties").click()
    section = panel.locator('[data-custom="text-type"]')
    if section.get_attribute("open") is None:
        section.locator("summary").click()
    return panel


def check_compact(page, entry, screenshots):
    page.on("dialog", lambda dialog: dialog.accept())
    errors = open_workspace(page, entry)
    status = page.locator("#status")

    header = page.locator(".desktop-toolbar")
    wide_height = header.bounding_box()["height"]
    page.set_viewport_size({"width": 820, "height": 420})
    assert header.bounding_box()["height"] == wide_height
    assert page.locator("#canvas").bounding_box()["height"] >= 350
    page.locator("#tool-ink").click()
    page.locator("#toggle-layers").click()
    search = page.locator("#layer-search")
    assert hit_test(search)
    layer_panel = page.locator("#layers-panel")
    short_panel = round(layer_panel.bounding_box()["height"])
    assert short_panel >= 125
    page.set_viewport_size({"width": 821, "height": 420})
    assert hit_test(search) and round(layer_panel.bounding_box()["height"]) == short_panel
    page.locator("#close-layers").click()
    page.locator("#tool-select").click()

    page.set_viewport_size({"width": 400, "height": 420})
    canvas = page.locator("#canvas")
    expect(canvas).to_have_js_property("width", 800)
    page.wait_for_function("""() => {
      const c=document.querySelector('#canvas');
      return devicePixelRatio===2 && c.height===c.clientHeight*2;
    }""")
    for id in ("desktop-file", "desktop-settings-open", "fit", "tool-select", "toggle-creation"):
        assert hit_test(page.locator("#" + id)), id
    expect(page.locator("#desktop-history")).to_be_hidden()
    check_files_keyboard(page)

    toggle = page.locator("#toggle-creation")
    toggle.focus()
    page.keyboard.press("Enter")
    expect(toggle).to_have_attribute("aria-expanded", "true")
    expect(page.locator("#tool-shapes")).to_be_focused()
    assert any(r["id"] == "creation-tools" and r["edge"] == "bottom" for r in viewport(page)["occlusions"])
    for id in ("tool-shapes", "tool-connect", "tool-mind", "tool-document",
               "tool-sticky", "tool-table", "tool-path", "tool-ink", "tool-image"):
        assert hit_test(page.locator("#" + id)), id
    if screenshots:
        page.screenshot(path=screenshots / "workbench-400x420-tools.png")
    page.keyboard.press("Escape")
    expect(toggle).to_be_focused()
    expect(page.locator("#creation-tools")).to_be_hidden()

    assert not any(r["id"] == "creation-tools" for r in viewport(page)["occlusions"])
    check_settings_keyboard(page)
    settings = page.locator("#desktop-settings-open")
    layers = page.locator("#toggle-layers")
    layers.focus()
    page.keyboard.press("Enter")
    expect(search).to_be_focused()
    search.fill("预约流程")
    heading = page.locator('#layers [data-id="flow-heading"]')
    heading.click()
    page.locator("#close-layers").click()
    check_format_scroll(page)
    panel = text_properties(page)
    field = panel.get_by_role("spinbutton", name="字号", exact=True)
    expect(field).to_be_visible()
    initial_size = field.input_value()
    panel_height = panel.evaluate("element=>element.clientHeight")
    assert panel_height >= 165
    field.fill("22")
    field.press("Enter")
    expect(field).to_have_value("22")
    close = panel.get_by_role("button", name="收起属性", exact=True)
    assert hit_test(settings) and hit_test(close)
    if screenshots:
        page.screenshot(path=screenshots / "workbench-400x420-properties.png")
    page.keyboard.press("Escape")
    expect(panel).to_be_hidden()
    toggle_properties = page.locator("#toggle-mind-properties")
    expect(toggle_properties).to_be_focused()
    # Narrow windows intentionally hide the history buttons; exercise the keyboard here.
    canvas.press("Control+z")
    text_properties(page)
    assert panel.bounding_box()["height"] >= 165
    expect(field).to_be_visible()
    expect(field).to_have_value(initial_size)
    assert hit_test(settings) and hit_test(close)
    close.click()
    expect(panel).to_be_hidden()
    expect(toggle_properties).to_be_focused()

    toggle_properties.click()
    expect(panel).to_be_visible()
    settings.click()
    expect(page.locator("#desktop-settings:modal")).to_be_visible()
    assert not hit_test(close)
    page.locator("[data-settings-page=interaction]").click()
    expect(page.locator("#frame-rate")).to_be_visible()
    page.keyboard.press("Escape")
    expect(settings).to_be_focused()
    assert hit_test(close)
    close.click()

    fixture = ROOT / "docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas"
    picker = page.locator("#project-picker")
    # Leave the native dialog to the platform. Verify the visible action requests
    # that picker before supplying the same file through Playwright.
    picker.evaluate("""field=>field.addEventListener('click',event=>{
      event.preventDefault();field.dataset.requested='true';
    },{once:true})""")
    page.locator("#desktop-file").press("Enter")
    tab_to(page, page.locator('#desktop-file-center [data-workbench-command="open-project"]'))
    page.keyboard.press("Enter")
    expect(picker).to_have_attribute("data-requested", "true")
    picker.set_input_files(fixture)
    expect(status).to_contain_text("项目已打开")
    layers.click()
    search.fill("提交预约")
    node = page.locator('#layers [data-id="flow-submit"]')
    node.click()
    search.fill("")
    page.locator("#close-layers").click()
    toggle_properties.click()
    panel.get_by_role("button", name="节点文字", exact=True).click()
    label = page.get_by_role("textbox", name="节点文字", exact=True)
    label.fill("小窗编辑")
    label.press("Enter")
    close.click()
    expect(node).to_contain_text("小窗编辑")
    canvas.press("Control+z")
    expect(node).to_contain_text("提交预约")
    canvas.press("Control+y")
    expect(node).to_contain_text("小窗编辑")
    canvas.press("Control+z")

    page.locator("#desktop-export").press("Enter")
    tab_to(page, page.locator('#desktop-file-center [data-workbench-command="project-export"]'))
    with page.expect_download() as download:
        page.keyboard.press("Enter")
    exported = project_payload(download.value.path().read_bytes())
    original = json.loads(fixture.read_bytes())
    assert exported["document"] == original["document"] and exported["assets"] == original["assets"]
    page.set_viewport_size({"width": 820, "height": 420})
    cdp = page.context.new_cdp_session(page)
    # A bare DPR override in headless Chrome does not dispatch media query changes.
    cdp.send("Emulation.setDeviceMetricsOverride",
             {"width": 821, "height": 420, "deviceScaleFactor": 1.5, "mobile": False})
    expect(page.locator("#canvas")).to_have_js_property("width", 1232)
    cdp.send("Emulation.setDeviceMetricsOverride",
             {"width": 820, "height": 420, "deviceScaleFactor": 2, "mobile": False})
    expect(page.locator("#canvas")).to_have_js_property("width", 1640)
    cdp.detach()
    assert not errors, errors
    return {"headerHeightAt820And821": wide_height, "shortLayerPanelHeight": short_panel,
            "propertySheetHeight": panel_height, "canvasDpr": 2, "fileRoundTrip": True}


def check_compact_touch(page, entry, screenshots):
    errors = open_workspace(page, entry)
    settings = page.locator("#desktop-settings-open")
    toggle = page.locator("#toggle-creation")

    def theme(name):
        settings.tap()
        page.locator("#theme-" + name).tap()
        expect(page.locator("html")).to_have_attribute("data-workspace-theme", name)
        page.locator("#desktop-settings").get_by_role("button", name="关闭设置").tap()

    theme("dark")
    page.locator("#desktop-file").tap()
    save = page.locator('#desktop-file-center [data-workbench-command="save"]')
    assert hit_test(save)
    save.tap()
    expect(page.locator("#status")).to_contain_text("已保存")
    expect(page.locator("#desktop-history")).to_be_hidden()
    toggle.tap()
    ink = page.locator("#tool-ink")
    assert ink.bounding_box()["height"] >= 44 and hit_test(ink)
    if screenshots:
        page.screenshot(path=screenshots / "workbench-touch-390x844-dark.png")
    ink.tap()
    expect(toggle).to_have_attribute("aria-expanded", "false")
    expect(page.locator("#ink-pen")).to_be_visible()
    assert page.locator("#ink-pen").bounding_box()["height"] >= 44
    theme("light")
    page.locator("#tool-select").tap()
    page.locator("#toggle-layers").tap()
    page.locator('#layers [data-id="flow-heading"]').tap()
    page.locator("#close-layers").tap()
    check_format_scroll(page, touch=True)
    page.locator("#toggle-mind-properties").tap()
    panel = page.locator("#mind-quick-panel")
    expect(panel).to_be_visible()
    panel.locator('[data-custom="text-type"] summary').tap()
    assert hit_test(panel.get_by_role("spinbutton", name="字号", exact=True))
    panel.get_by_role("button", name="收起属性").tap()
    expect(panel).to_be_hidden()
    # History reappears on wider screens. Tap the real controls in the same touch session.
    bold = page.locator('#text-format-bar [data-format="bold"]')
    expect(bold).to_have_attribute("aria-pressed", "false")
    bold.tap()
    page.set_viewport_size({"width": 1024, "height": 844})
    expect(bold).to_have_attribute("aria-pressed", "true")
    for command, pressed in (("undo", "false"), ("redo", "true")):
        button = page.locator(f'#desktop-history [data-workbench-command="{command}"]')
        expect(button).to_be_enabled()
        assert hit_test(button)
        button.tap()
        expect(bold).to_have_attribute("aria-pressed", pressed)
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview", type=Path)
    parser.add_argument("--evidence", type=Path)
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    result = {}
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with serve() as url, sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        for width, height in ((1354, 890), (1280, 800), (400, 420)):
            with professional_context(browser, viewport={"width": width, "height": height}, color_scheme="dark") as context:
                result[f"header{width}"] = check_header(context.new_page(), url, args.screenshots)
        for mode, entry in (("http", url), ("offline", args.preview.resolve().as_uri())):
            with professional_context(browser, viewport={"width": 1280, "height": 800}, offline=mode == "offline") as context:
                page = context.new_page()
                result[mode] = check(page, entry)
                if mode == "http" and args.screenshots:
                    page.locator("#fit").click()
                    page.screenshot(path=args.screenshots / "workbench-1280x800.png")
        with professional_context(browser, viewport={"width": 821, "height": 420}, device_scale_factor=2) as context:
            result["compact"] = check_compact(context.new_page(), url, args.screenshots)
        with professional_context(browser, viewport={"width": 390, "height": 844}, device_scale_factor=3,
                                 has_touch=True, is_mobile=True) as context:
            check_compact_touch(context.new_page(), url, args.screenshots)
            result["touch"] = True
    if args.evidence:
        args.evidence.parent.mkdir(parents=True, exist_ok=True)
        args.evidence.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False))
