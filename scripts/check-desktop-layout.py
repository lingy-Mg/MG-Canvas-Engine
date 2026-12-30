"""Run after building dist/desktop. Exercise Windows workspace layout in headless Chrome."""

import importlib

from workspace_browser_controls import professional_context, toolbar_action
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
    if dest == "center":
        dest = zone(page, "center").get_attribute("data-layout-edge") + "Center"
    page.locator("#layout-editor .le-inspector select").select_option(dest)
    if dest in ("topCenter", "bottomCenter"):
        expect(zone(page, "center")).to_have_attribute("data-layout-edge", dest.removesuffix("Center"))
        dest = "center"
    expect(item(zone(page, dest), name)).to_have_count(1)


def open_settings(page):
    page.bring_to_front()
    toolbar_action(page).click()
    page.locator("#customize-interface").click()
    expect(page.locator("#layout-editor")).to_be_visible()
    expect(page.locator("#desktop-settings")).to_be_hidden()
    page.locator("[data-le-tab=tools]").click()


def apply(page):
    page.locator("#layout-editor .le-primary").click()
    expect(page.locator("#layout-editor")).to_have_count(0)


def reset(page):
    previous = saved(page)
    page.locator("#layout-editor .le-reset").click()
    expect(page.locator("#layout-editor")).to_be_visible()
    assert saved(page) == previous
    apply(page)


def verify_cancel(page, other):
    page.bring_to_front()
    page.locator("#customize-dock").click()
    expect(page.locator("#layout-editor")).to_be_visible()
    expect(page.locator("[data-layout-zone]")).to_have_count(7)
    expect(page.locator('[data-le-tab=organize]')).to_have_attribute("aria-pressed", "true")
    panel = page.locator("#layout-editor")
    card = lambda name: panel.locator(f'[data-organize-id="{name}"]')
    at = lambda tray, name: panel.locator(f'[data-tray="{tray}"] [data-organize-id="{name}"]')
    expect(at("box", "tool-stickers")).to_be_visible()
    expect(at("rail", "tool-interactions")).to_be_visible()
    card("tool-stickers").drag_to(card("tool-sticky"), steps=7)
    expect(at("rail", "tool-stickers")).to_be_visible()
    expect(item(zone(page, "center"), "tool-stickers")).to_be_visible()
    card("tool-interactions").drag_to(card("tool-gantt"), steps=7)
    expect(at("box", "tool-interactions")).to_be_visible()
    expect(page.locator("#table-options #tool-interactions")).to_have_count(1)
    card("tool-image").press("ArrowDown")
    expect(at("box", "tool-image")).to_be_focused()
    card("tool-image").press("Delete")
    expect(at("hidden", "tool-image")).to_be_visible()
    panel.locator("[data-move=rail]").click()
    expect(at("rail", "tool-image")).to_be_visible()
    item(zone(page, "center"), "tool-shapes").drag_to(card("tool-timer"), steps=7)
    expect(at("box", "tool-shapes")).to_be_visible()
    card("tool-timer").drag_to(item(zone(page, "center"), "tool-sticky"), steps=7)
    expect(at("rail", "tool-timer")).to_be_visible()
    for _ in range(7):
        page.keyboard.press("Control+z")
    expect(at("box", "tool-stickers")).to_be_visible()
    expect(at("rail", "tool-shapes")).to_be_visible()
    expect(page.locator("#table-options #tool-interactions")).to_have_count(0)
    page.locator("[data-le-tab=tools]").click()
    expect(page.locator('[data-le-quick="settings"]')).to_be_disabled()
    page.locator('[data-le-tool="settings"]').press("Delete")
    expect(toolbar_action(page)).to_be_visible()
    if page.locator("#desktop-more-menu").is_visible():
        page.locator("#desktop-more").click()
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
    page.locator(".le-default-preview").click()
    expect(zone(page, "center")).to_have_attribute("data-layout-edge", "bottom")
    expect(item(page, "export")).to_be_visible()
    page.keyboard.press("Control+z")
    expect(page.locator("#desktop-export")).to_be_hidden()
    page.keyboard.press("Control+y")
    expect(item(page, "export")).to_be_visible()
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

    page.bring_to_front()
    hand = zone(page, "center").locator("#tool-hand")
    hand.hover()
    hint = page.locator("#dock-hint")
    expect(hint.locator("strong")).to_have_text("平移")
    expect(hint).to_be_in_viewport(ratio=1)
    assert hint.bounding_box()["y"] >= hand.bounding_box()["y"] + hand.bounding_box()["height"]
    page.keyboard.press("Escape")
    expect(hint).to_be_hidden()
    # The ratio and +/- keys can move independently. A changing label must not shift the next click.
    corner = zone(page, "topRight")
    reset = item(corner, "zoom-reset")
    reset.click()
    original = corner.bounding_box()
    reset.hover()
    page.mouse.wheel(0, -100)
    expect(reset).not_to_have_text("100%")
    for name, limit in (("zoom-in", "1600%"), ("zoom-out", "5%")):
        item(corner, name).evaluate("el => {for(let i=0;i<16;i++) el.click()}")
        expect(reset).to_have_text(limit)
        assert corner.bounding_box() == original
        reset.click()
        expect(reset).to_have_text("100%")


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
    # The previous check leaves a wide viewport. Wait until the resize
    # observer has actually moved tools before choosing the menu branch.
    expect(zone(page, "center").locator(".layout-more")).to_be_visible()
    more = zone(page, "menuLeft").locator(".layout-more")
    menu = item(zone(page, "menuLeft"), "arrange")
    in_overflow = not menu.is_visible()
    if in_overflow:
        more.click()
        menu = item(zone(page, "menuLeft").locator(".layout-overflow"), "arrange")
    menu.locator("summary").click()
    expect(menu.locator(".header-popover")).to_be_in_viewport()
    page.keyboard.press("Escape")
    expect(menu.locator(".header-popover")).to_be_hidden()
    expect(menu.locator("summary")).to_be_focused()
    if in_overflow:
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
    page.locator("[data-le-panel=components] [data-side=right]").click()
    page.locator("[data-le-panel=properties] [data-side=left]").click()
    page.locator(".le-minimal").click()
    apply(page)
    snapshot = saved(page)
    other.bring_to_front()
    expect(item(zone(other, "bottomRight"), "theme")).to_be_visible()
    other.locator(".le-reset").click()
    expect(other.locator(".le-status")).to_be_hidden()
    assert saved(page) == snapshot
    other.locator(".le-primary").click()
    expect(other.locator(".le-status button")).to_be_visible()
    expect(item(zone(other, "bottomRight"), "theme")).to_be_visible()
    assert saved(page) == snapshot
    other.locator(".le-primary").click()
    other.locator(".le-status button").click()
    other.locator(".le-cancel").click()
    assert saved(page) == snapshot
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
    reset(other)
    for window in (page, other):
        expect(window.locator("[data-layout-zone]")).to_have_count(0)
        expect(window.locator("#desktop-more")).to_be_visible()
        expect(window.locator("#desktop-more-menu")).to_be_hidden()
        expect(window.locator("#desktop-announcement-toggle")).to_be_visible()
        expect(window.locator("#main-tools")).to_be_visible()
        expect(window.locator("#tool-shapes")).to_be_visible()
        expect(window.locator("#customize-dock")).to_be_visible()
        expect(item(window, "cmd:duplicate")).to_have_count(0)
    assert saved(page) == {"version": 1, "revision": 3, "layout": None}
    open_settings(other)
    other.locator("[data-le-tab=layout]").click()
    expect(other.locator("[data-le-panel=components] [data-side=left]")).to_have_attribute("aria-pressed", "true")
    expect(other.locator("[data-le-panel=properties] [data-side=right]")).to_have_attribute("aria-pressed", "true")
    other.locator("[data-le-tab=presets]").click()
    other.locator(".le-before-reset").click()
    expect(other.locator("[data-layout-id]")).to_have_count(1)
    expect(item(other, "settings")).to_be_visible()
    other.locator(".le-cancel").click()
    expect(other.locator("#desktop-more")).to_be_visible()
    assert saved(other) == {"version": 1, "revision": 3, "layout": None}
    other.reload()
    expect(other.locator("#main-tools")).to_be_visible()
    expect(other.locator("[data-layout-zone]")).to_have_count(0)
    open_settings(other)
    other.locator("[data-le-tab=presets]").click()
    expect(other.locator(".le-before-reset")).to_be_hidden()
    expect(other.locator(".le-load")).to_have_text("常用布局")
    other.locator(".le-cancel").click()


def verify_bottom_overflow(page):
    bar = zone(page, "center")
    more = bar.locator(".layout-more")
    tools = bar.locator(":scope > [data-layout-id]")
    order = tools.evaluate_all("nodes => nodes.map(n => n.dataset.layoutId)")
    assert order[0] == "tool-image"
    item(bar, "tool-image").focus()
    previous = len(order)
    for width in (480, 350):
        page.set_viewport_size({"width": width, "height": 620})
        expect(tools).not_to_have_count(previous)
        assert tools.count() < previous
        previous = tools.count()
        expect(more).to_be_focused()
        for name in ("tool-select", "tool-mind", "tool-shapes", "tool-connect"):
            expect(item(bar, name)).to_be_in_viewport()
        menu = bar.locator(".layout-overflow")
        for name in ("tool-image", "tool-element-notes", "tool-path"):
            expect(item(menu, name)).to_have_count(1)
        more.press("Enter")
        expect(item(menu, "tool-image")).to_be_focused()
        page.keyboard.press("Escape")
        expect(more).to_be_focused()
    page.set_viewport_size(WIDE)
    expect(more).to_be_hidden()
    expect(item(bar, "tool-image")).to_be_focused()
    assert tools.evaluate_all("nodes => nodes.map(n => n.dataset.layoutId)") == order


def verify_more(page, other):
    page.bring_to_front()
    more, menu = page.locator("#desktop-more"), page.locator("#desktop-more-menu")
    commands = ("settings", "zen", "fullscreen", "desktop-embed", "desktop-always-on-top")
    expect(more).to_be_in_viewport()
    expect(menu).to_be_hidden()
    page.set_viewport_size({"width": 540, "height": 180})
    more.press("Enter")
    expect(menu).to_be_in_viewport(ratio=1)
    expect(menu.locator("button:visible")).to_have_count(5)
    expect(menu.locator("#zen-mode")).to_be_focused()
    page.keyboard.press("End")
    expect(menu.locator("#desktop-always-on-top")).to_be_focused()
    expect(menu.locator("#desktop-always-on-top")).to_be_in_viewport(ratio=1)
    page.keyboard.press("Escape")
    expect(menu).to_be_hidden()
    expect(more).to_be_focused()
    page.set_viewport_size(WIDE)

    # Passing through More to enter Zen must preserve the original text editor.
    page.locator("#canvas").dblclick(position={"x": 300, "y": 206})
    field = page.locator("textarea.card-input")
    field.fill("编辑中的文字")
    more.click()
    expect(field).to_be_focused()
    menu.locator("#zen-mode").click()
    expect(field).to_be_focused()
    expect(field).to_have_value("编辑中的文字")
    page.locator("[data-zen-command=zen-mode]").click()
    field.press("Escape")

    open_settings(page)
    right = zone(page, "menuRight")
    for name in commands:
        more.click()
        item(menu, name).drag_to(item(right, "share"), steps=9)
        expect(menu).to_be_hidden()
        expect(item(right, name)).to_be_visible()
    expect(other.locator("#desktop-more")).to_be_visible()
    apply(page)
    page.reload()
    for window in (page, other):
        for name in commands:
            expect(item(zone(window, "menuRight"), name)).to_be_in_viewport()
        expect(window.locator("#desktop-more")).to_be_hidden()

    # The empty menu remains a drop target while editing.
    open_settings(page)
    for name in ("desktop-always-on-top", "settings"):
        item(right, name).drag_to(more, steps=9)
        expect(item(menu, name)).to_have_count(1)
        expect(item(page, name)).to_have_count(1)
    apply(page)
    # At startup the stock bottom bar must not fold buttons already moved
    # into the saved layout, even if the original window is very narrow.
    page.set_viewport_size({"width": 400, "height": 420})
    page.reload()
    more.click()
    expect(menu.locator("#desktop-settings-open")).to_be_visible()
    page.keyboard.press("Escape")
    page.set_viewport_size(WIDE)
    expect(page.locator("#zen-mode")).to_be_visible()
    more.click()
    expect(menu.locator("button:visible")).to_have_count(2)
    expect(menu.locator("#desktop-always-on-top")).to_be_visible()
    expect(menu.locator("#desktop-settings-open")).to_be_visible()
    page.keyboard.press("Escape")
    open_settings(page)
    reset(page)


def verify_drop_targets(page, other):
    # Start from defaults after the narrow-window checks. Removing header buttons
    # changes which menus overflow, even when the window width stays the same.
    open_settings(page)
    moves = (("zen", "bottomLeft"), ("fullscreen", "bottomRight"))
    for name, dest in moves:
        page.locator("#desktop-more").click()
        item(page.locator("#desktop-more-menu"), name).drag_to(zone(page, dest), steps=9)
        expect(item(zone(page, dest), name)).to_be_visible()
    item(page, "zen").drag_to(page.locator("#viewport"), target_position={"x": 165, "y": 270}, steps=9)
    expect(item(zone(page, "bottomLeft"), "zen")).to_be_visible()

    select = page.locator("#layout-editor .le-inspector select")
    options = select.locator("option:enabled").evaluate_all("items => items.map(o => o.value)")
    assert sorted(options) == sorted(["menuLeft", "menuRight", "topLeft", "topCenter", "topRight",
                                      "bottomLeft", "bottomCenter", "bottomRight", "toolbox", "more"]), options
    bar = zone(page, "center")
    expect(bar).to_have_attribute("data-layout-edge", "bottom")
    for edge in ("top", "bottom"):
        target = page.locator(f'[data-le-center-drop="{edge}"]')
        expect(target).to_be_in_viewport()
        item(page, "zen").drag_to(target, steps=9)
        expect(bar).to_have_count(1)
        expect(bar).to_have_attribute("data-layout-edge", edge)
        expect(item(bar, "zen")).to_be_in_viewport()
        expect(item(bar, "tool-select")).to_be_in_viewport()
        expect(select).to_have_value(edge + "Center")
        expect(target).to_be_hidden()
    for dest in ("topCenter", "bottomCenter"):
        position(page, "fullscreen", dest)
        expect(item(bar, "zen")).to_be_visible()
    for name, dest in moves:
        position(page, name, dest)

    search = page.locator("#layout-editor-search")
    search.fill("专注")
    expect(page.locator('[data-le-tool="zen"]')).to_be_visible()
    search.clear()
    expect(item(page, "announcement")).to_be_visible()
    page.locator('[data-le-quick="announcement"]').click()
    expect(page.locator("#desktop-announcement-toggle")).to_be_hidden()
    expect(other.locator("#desktop-announcement-toggle")).to_be_visible()
    position(page, "share", "topLeft")
    page.locator('[data-le-tool="tool-image"]').press("Home")
    apply(page)
    for window in (page, other):
        expect(window.locator("[data-le-center-drop]")).to_have_count(0)
        expect(window.locator("#desktop-announcement-toggle")).to_be_hidden()
        for name, dest in moves:
            expect(item(zone(window, dest), name)).to_be_in_viewport()
    page.bring_to_front()
    verify_bottom_overflow(page)
    # Lazy sharing must mount even after all its React siblings have moved.
    item(zone(page, "topLeft"), "share").click()
    expect(page.locator("#desktop-share-panel")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator("#desktop-share-panel")).to_be_hidden()
    open_settings(page)
    reset(page)
    for window in (page, other):
        expect(window.locator("#desktop-announcement-toggle")).to_be_visible()
        expect(window.locator("#desktop-more")).to_be_visible()
        expect(window.locator("#zen-mode:visible, #fullscreen:visible")).to_have_count(0)


def verify_moved_fields(page):
    open_settings(page)
    page.locator("[data-le-tab=layout]").click()
    page.locator(".le-minimal").click()
    page.locator("[data-le-tab=tools]").click()
    position(page, "announcement", "topRight")
    for name in ("file", "edit", "filename", "arrange"):
        position(page, name, "bottomCenter")
    apply(page)
    button = page.locator("#desktop-announcement-toggle")
    button.click()
    panel = page.locator("#desktop-announcement")
    expect(panel).to_be_in_viewport()
    page.wait_for_function("document.querySelector('#desktop-announcement').style.left !== ''")
    box, anchor = panel.bounding_box(), button.bounding_box()
    assert anchor["y"] + anchor["height"] <= box["y"] < anchor["y"] + anchor["height"] + 20
    assert abs(box["x"] + box["width"] - anchor["x"] - anchor["width"]) < 30
    page.keyboard.press("Escape")
    expect(panel).to_be_hidden()
    page.set_viewport_size({"width": 415, "height": 430})
    item(page, "filename").locator("button").click()
    field = page.locator("#desktop-filename")
    expect(field).to_be_focused()
    assert field.evaluate("""input => {
        const box = input.getBoundingClientRect(), slot = input.parentElement.getBoundingClientRect()
        return box.left >= slot.left - 1 && box.right <= slot.right + 1 &&
            document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === input
    }""")
    field.press("Escape")
    page.set_viewport_size(WIDE)
    open_settings(page)
    reset(page)
    assert panel.get_attribute("style") is None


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
    reset(page)
    page.reload()
    expect(page.locator("#main-tools #tool-hand")).to_be_visible()
    assert page.evaluate("localStorage.getItem('mg-canvas:workspace-dock')") == legacy


def verify_toolbox(page):
    # Move a built-in item out, put two unrelated tools in, then use all three.
    page.locator("#customize-dock").click()
    def chip(name):
        return page.locator(f'[data-organize-id="{name}"]')
    chip("tool-stickers").drag_to(chip("tool-sticky"), steps=8)
    chip("tool-shapes").drag_to(chip("tool-table"), steps=8)
    chip("tool-interactions").click()
    page.locator('[data-move="box"]').click()
    apply(page)
    for restart in (False, True):
        if restart:
            page.reload()
        expect(zone(page, "center").locator("#tool-stickers")).to_be_visible()
        expect(page.locator("#table-options #tool-stickers")).to_have_count(0)
        page.locator("#tool-stickers").click()
        expect(page.locator("#sticker-picker")).to_be_in_viewport()
        page.keyboard.press("Escape")
        page.locator("#tool-table").click()
        page.locator("#table-options #tool-shapes").click()
        expect(page.locator("#table-options")).to_be_hidden()
        expect(page.locator("#shape-palette")).to_be_visible()
        expect(page.locator("#tool-table")).to_have_attribute("aria-pressed", "true")
        page.keyboard.press("Escape")
        expect(page.locator("#tool-table")).to_have_attribute("aria-pressed", "false")
        page.locator("#table-picker").click()
        expect(page.locator("#table-options #tool-interactions")).to_be_visible()
        page.keyboard.press("Escape")
    open_settings(page)
    reset(page)
    expect(page.locator("#main-tools #tool-interactions")).to_be_visible()
    expect(page.locator("#table-options #tool-stickers")).to_have_count(1)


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
    # A mode change must restore the custom DOM slots without editing the saved layout.
    before = saved(page)
    page.bring_to_front()
    toolbar_action(page).click()
    page.locator("#switch-workspace-mode").click()
    expect(page.locator("#main-tools button:visible")).to_have_count(6)
    expect(item(zone(other, "center"), "settings")).to_be_visible()
    toolbar_action(page).click()
    page.locator("#switch-workspace-mode").click()
    expect(item(zone(page, "center"), "settings")).to_be_visible()
    assert saved(page) == before
    verify_shortcuts(page)
    verify_narrow(other)
    verify_submenus(other)
    verify_conflict_and_recovery(page, other)
    verify_more(other, page)
    verify_drop_targets(other, page)
    verify_moved_fields(other)
    page.close()
    verify_legacy(other)
    verify_toolbox(other)
    assert not errors, errors


if __name__ == "__main__":
    request, address = checks.desktop_route()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        with professional_context(browser, viewport=WIDE, reduced_motion="reduce") as context:
            context.route("**/*", request)
            verify_desktop_layout(context, address)
        browser.close()
    print("Windows layout checks passed in Chrome with Tauri CSP.")
