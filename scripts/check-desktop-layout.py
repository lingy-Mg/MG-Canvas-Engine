"""Run after building dist/desktop. Exercise Windows workspace layout in headless Chrome."""

import importlib

from playwright.sync_api import expect, sync_playwright


checks = importlib.import_module("check-react-browser")
WIDE = {"width": 1480, "height": 920}


def saved(page):
    return page.evaluate("JSON.parse(localStorage.getItem('mg-canvas:desktop-layout'))")


def zone(page, name):
    return page.locator(f'[data-layout-zone="{name}"]')


def item(page, name):
    return page.locator(f'[data-layout-id="{name}"]')


def position(page, name, dest):
    page.locator(f'[data-le-tool="{name}"]').click()
    page.locator("#layout-editor .le-inspector select").select_option(dest)
    expect(item(zone(page, dest), name)).to_have_count(1)


def open_settings(page):
    page.bring_to_front()
    page.locator("#desktop-settings-open").click()
    page.locator("#customize-interface").click()
    expect(page.locator("#layout-editor")).to_be_visible()
    expect(page.locator("#desktop-settings")).to_be_hidden()


def apply(page):
    page.locator("#layout-editor .le-primary").click()
    expect(page.locator("#layout-editor")).to_have_count(0)


def verify_cancel(page, other):
    page.bring_to_front()
    page.locator("#customize-dock").click()
    expect(page.locator("#layout-editor")).to_be_visible()
    expect(page.locator("[data-layout-zone]")).to_have_count(7)
    expect(page.locator('[data-le-quick="settings"]')).to_be_disabled()
    page.locator('[data-le-tool="settings"]').press("Delete")
    expect(item(page, "settings")).to_be_visible()
    expect(item(page, "theme")).to_have_css("touch-action", "none")
    item(page, "theme").drag_to(zone(page, "topLeft"))
    expect(item(zone(page, "topLeft"), "theme")).to_be_visible()
    tool = page.locator('[data-le-tool="tool-hand"]')
    tool.press("Home")
    expect(zone(page, "center").locator("[data-layout-id]").first).to_have_id("tool-hand")
    tool.press("Delete")
    expect(page.locator("#tool-hand")).to_be_hidden()
    tool.press("Control+z")
    expect(page.locator("#tool-hand")).to_be_visible()
    tool.press("Control+y")
    expect(page.locator("#tool-hand")).to_be_hidden()
    expect(other.locator("#tool-hand")).to_be_visible()
    assert saved(page) is None
    page.keyboard.press("Escape")
    expect(page.locator("#layout-editor")).to_have_count(0)
    expect(page.locator("[data-layout-zone]")).to_have_count(0)
    expect(page.locator("#tool-hand")).to_be_visible()
    expect(page.locator("#desktop-theme-toggle")).to_be_visible()
    assert saved(page) is None


def customize(page):
    open_settings(page)
    position(page, "settings", "center")
    position(page, "theme", "topLeft")
    position(page, "cmd:duplicate", "topLeft")
    search = page.locator("#layout-editor-search")
    search.fill("PNG")
    position(page, "cmd:project-export-png", "topLeft")
    search.clear()
    page.locator('[data-le-quick="export"]').click()
    page.locator('[data-le-quick="tool-shapes"]').click()
    page.locator("[data-le-tab=layout]").click()
    page.locator("[data-le-edge=top]").click()


def verify_apply(page, other):
    # A different window may be mid-rename when the layout changes.
    other.bring_to_front()
    other.locator("button.desktop-file-name").click()
    filename = other.locator("#desktop-filename")
    filename.fill("尚未确定的文件名")
    customize(page)
    page.locator("[data-le-tab=presets]").click()
    page.locator(".le-form input[type=text]").fill("常用布局")
    page.locator(".le-save").click()
    expect(page.locator(".le-load")).to_have_text("常用布局")
    page.locator(".le-reset").click()
    expect(zone(page, "center")).to_have_attribute("data-layout-edge", "bottom")
    page.locator(".le-load").click()
    expect(zone(page, "center")).to_have_attribute("data-layout-edge", "top")
    assert saved(page) is None
    expect(other.locator("#desktop-export")).to_be_visible()
    apply(page)
    assert saved(page)["revision"] == 1
    expect(filename).to_be_focused()
    expect(filename).to_have_value("尚未确定的文件名")
    expect(other.locator("[data-layout-zone]")).to_have_count(0)
    filename.press("Escape")
    for window in (page, other):
        bar = zone(window, "center")
        expect(bar).to_have_count(1)
        expect(bar).to_have_attribute("data-layout-edge", "top")
        expect(item(bar, "settings")).to_be_in_viewport()
        assert bar.bounding_box()["y"] < WIDE["height"] / 2
        expect(window.locator("#tool-shapes")).to_be_hidden()
        expect(window.locator("#desktop-export")).to_be_hidden()
        expect(item(zone(window, "topLeft"), "theme")).to_be_visible()
        expect(item(window, "cmd:duplicate")).to_be_disabled()


def verify_shortcuts(page):
    page.bring_to_front()
    def count():
        return page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent.board.objectCount")

    canvas = page.locator("#canvas")
    canvas.press("r")
    expect(page.locator("#shape-process")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#tool-shapes")).to_be_hidden()
    canvas.click(position={"x": 540, "y": 380})
    assert count() == 1
    duplicate = item(page, "cmd:duplicate")
    expect(duplicate).to_be_enabled()
    duplicate.click()
    assert count() == 2
    item(page, "undo").click()
    assert count() == 1
    item(page, "cmd:project-export-png").click()
    dialog = page.get_by_role("dialog", name="导出画板为 PNG")
    expect(dialog).to_be_visible()
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    expect(page.locator("#desktop-export")).to_be_hidden()
    expect(page.locator("#tool-shapes")).to_be_hidden()


def verify_narrow(page):
    page.bring_to_front()
    page.set_viewport_size({"width": 480, "height": 620})
    bar = zone(page, "center")
    more = bar.locator(".layout-more")
    expect(more).to_be_in_viewport()
    expect(item(bar, "settings")).to_be_in_viewport()
    more.press("Enter")
    expect(more).to_have_attribute("aria-expanded", "true")
    menu = page.locator("#layout-center-more")
    expect(menu).to_be_in_viewport()
    page.keyboard.press("End")
    expect(menu.locator("button:enabled:visible").last).to_be_focused()
    page.keyboard.press("Escape")
    expect(menu).to_be_hidden()
    expect(more).to_be_focused()
    open_settings(page)
    page.locator(".le-filter").click()
    expect(page.locator('[data-le-tool="tool-shapes"]')).to_be_visible()
    expect(page.locator('[data-le-tool="settings"]')).to_be_hidden()
    page.locator('[data-le-quick="tool-shapes"]').click()
    expect(item(page, "tool-shapes")).to_have_count(1)
    page.locator(".le-cancel").click()
    expect(page.locator("#tool-shapes")).to_be_hidden()
    page.set_viewport_size(WIDE)


def verify_submenus(page):
    page.bring_to_front()
    page.set_viewport_size({"width": 400, "height": 420})
    more = zone(page, "menuLeft").locator(".layout-more")
    more.click()
    menu = item(zone(page, "menuLeft").locator(".layout-overflow"), "arrange")
    menu.locator("summary").click()
    expect(menu.locator(".header-popover")).to_be_in_viewport()
    page.keyboard.press("Escape")
    expect(menu.locator(".header-popover")).to_be_hidden()
    expect(menu.locator("summary")).to_be_focused()
    page.keyboard.press("Escape")
    expect(more).to_be_focused()
    zone(page, "center").locator(".layout-more").click()
    page.locator("#table-picker").click()
    expect(page.locator("#table-options")).to_be_in_viewport()
    page.keyboard.press("Escape")
    page.set_viewport_size(WIDE)
    expect(item(page, "arrange").locator("summary")).to_be_visible()
    expect(more).to_be_hidden()
    page.locator("#table-picker").click()
    options = page.locator("#table-options")
    expect(options).to_be_in_viewport()
    assert options.bounding_box()["y"] > page.locator("#table-picker").bounding_box()["y"]
    page.keyboard.press("Escape")


def verify_conflict_and_recovery(page, other):
    open_settings(other)
    position(other, "theme", "bottomRight")
    open_settings(page)
    page.locator("[data-le-tab=layout]").click()
    page.locator(".le-minimal").click()
    apply(page)
    other.bring_to_front()
    expect(item(zone(other, "bottomRight"), "theme")).to_be_visible()
    other.locator(".le-primary").click()
    other.locator(".le-status button").click()
    other.locator(".le-cancel").click()
    snapshot = saved(page)
    assert snapshot["revision"] == 2
    assert snapshot["layout"]["panels"]["hideComponents"] and snapshot["layout"]["panels"]["hideProperties"]
    for window in (page, other):
        expect(window.locator("[data-layout-id]")).to_have_count(1)
        expect(window.locator("#desktop-settings-open")).to_be_in_viewport()
        expect(window.locator(".desktop-window-controls button:visible")).to_have_count(3)
        expect(window.locator("#customize-dock")).to_be_hidden()
    canvas = other.locator("#canvas")
    canvas.press("r")
    expect(other.locator("#shape-palette")).to_be_visible()
    expect(other.locator("#tool-shapes")).to_be_hidden()
    canvas.press("v")
    expect(other.locator("#shape-palette")).to_be_hidden()
    expect(other.locator("#tool-select")).to_be_hidden()
    expect(other.locator("[data-layout-id]")).to_have_count(1)
    canvas.press("Shift+F11")
    zen = other.locator("#zen-toolbar")
    expect(zen).to_be_visible()
    zen.locator('[data-zen-command="desktop-settings-open"]').click()
    expect(other.locator("#desktop-settings")).to_be_visible()
    other.keyboard.press("Escape")
    expect(other.locator("#desktop-settings")).to_be_hidden()
    expect(zen).to_be_visible()
    canvas.press("Escape")
    expect(zen).to_be_hidden()
    expect(other.locator("[data-layout-id]")).to_have_count(1)
    open_settings(other)
    other.locator(".le-reset").click()
    apply(other)
    for window in (page, other):
        expect(window.locator("[data-layout-zone]")).to_have_count(0)
        expect(window.locator(".desktop-toolbar-settings #desktop-settings-open")).to_be_visible()
        expect(window.locator("#main-tools")).to_be_visible()
        expect(window.locator("#tool-shapes")).to_be_visible()
        expect(window.locator("#customize-dock")).to_be_visible()
        expect(item(window, "cmd:duplicate")).to_have_count(0)
    assert saved(page) == {"version": 1, "revision": 3, "layout": None}
    other.reload()
    expect(other.locator("#main-tools")).to_be_visible()
    expect(other.locator("[data-layout-zone]")).to_have_count(0)
    open_settings(other)
    other.locator("[data-le-tab=presets]").click()
    expect(other.locator(".le-load")).to_have_text("常用布局")
    other.locator(".le-cancel").click()


def verify_legacy(page):
    # Simulate upgrading a previous profile. The old key contains both the active
    # dock and its named layouts and must remain unchanged for an older build.
    legacy = page.evaluate("""() => {
        localStorage.removeItem("mg-canvas:desktop-layout")
        localStorage.removeItem("mg-canvas:desktop-layout-presets")
        const raw = JSON.stringify({hidden:["hand","history"], order:["ink","sticky"],
            layouts:[{name:"旧版速记", hidden:["image"]}]})
        localStorage.setItem("mg-canvas:workspace-dock", raw)
        return raw
    }""")
    page.reload()
    expect(zone(page, "center").locator("[data-layout-id]").nth(1)).to_have_id("tool-ink")
    expect(page.locator("#tool-hand")).to_be_hidden()
    expect(item(page, "undo")).to_have_count(0)
    assert saved(page) is None
    open_settings(page)
    page.locator("[data-le-tab=presets]").click()
    expect(page.locator(".le-load")).to_have_text("旧版速记")
    page.locator(".le-reset").click()
    apply(page)
    page.reload()
    expect(page.locator("#main-tools #tool-hand")).to_be_visible()
    assert page.evaluate("localStorage.getItem('mg-canvas:workspace-dock')") == legacy


def verify_desktop_layout(context, url):
    checks.install_windows_bridge(context)
    errors, assets = [], []
    context.on("page", lambda p: p.on("pageerror", lambda e: errors.append(str(e))))
    context.on("request", lambda r: assets.append(r.url.split("/")[-1]) if "/app/layout-editor." in r.url else None)
    page = context.new_page()
    page.goto(url + "?window=project-blank-layout-a")
    page.locator("#practice-hide-welcome").click()
    other = context.new_page()
    other.goto(url + "?window=project-blank-layout-b")
    expect(other.locator("#customize-dock")).to_be_visible()
    assert not assets, assets
    verify_cancel(page, other)
    verify_apply(page, other)
    assert sorted(assets) == ["layout-editor.css", "layout-editor.js"], assets
    other.reload()
    expect(item(zone(other, "center"), "settings")).to_be_visible()
    assert len(assets) == 2, assets
    verify_shortcuts(page)
    verify_narrow(other)
    verify_submenus(other)
    verify_conflict_and_recovery(page, other)
    page.close()
    verify_legacy(other)
    assert not errors, errors


if __name__ == "__main__":
    request, address = checks.desktop_route()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        with browser.new_context(viewport=WIDE, reduced_motion="reduce") as context:
            context.route("**/*", request)
            verify_desktop_layout(context, address)
        browser.close()
    print("Windows layout checks passed in Chrome with Tauri CSP.")
