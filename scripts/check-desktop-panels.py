"""Smoke-test the Windows workspace's docked panels in Chrome after desktop:assets."""
import json
from pathlib import Path
import runpy

from workspace_browser_controls import professional_context
from playwright.sync_api import expect, sync_playwright


HERE = Path(__file__).resolve().parent
bridge = runpy.run_path(str(HERE / "check-react-browser.py"))


def drag_panels(browser):
    # Both handles must be present even with no selection and an unopened library.
    with professional_context(browser, viewport=dict(width=1440, height=890)) as context:
        request, url = bridge["desktop_route"]()
        context.route("**/*", request)
        bridge["install_windows_bridge"](context)
        page = context.new_page()
        page.set_default_timeout(5000)
        page.goto(url)
        page.locator("#desktop-settings-open").click()
        page.locator("#customize-interface").click()
        editor = page.locator("#layout-editor")
        expect(editor).to_be_visible()
        editor.locator("[data-le-tab=layout]").click()
        handles = page.locator("[data-layout-panel]")
        expect(handles).to_have_count(2)
        properties = page.locator("[data-layout-panel=properties]")
        components = page.locator("[data-layout-panel=components]")
        properties.drag_to(components, steps=9)
        expect(page.locator(".desktop-panel-tabs[data-panel-side=left] [data-layout-panel]")).to_have_count(2)
        components.drag_to(page.locator("#viewport"), target_position=dict(x=1200, y=220), steps=9)
        expect(page.locator(".desktop-panel-tabs[data-panel-side=right] [data-layout-panel=components]")).to_be_visible()
        editor.locator(".le-primary").click()
        expect(handles).to_have_count(0)
        panels = page.evaluate("JSON.parse(localStorage.getItem('mg-canvas:desktop-layout')).layout.panels")
        assert panels["properties"] == "left" and panels["components"] == "right"
        page.reload()
        page.locator("#tool-interactions").click()
        expect(page.locator("#component-drawer")).to_have_attribute("data-panel-side", "right")


def secondary_tools(browser, edge):
    # A visible control is not necessarily clickable. Keep the drawer open while
    # choosing shapes from its side of the palette at the minimum Windows size.
    zones = dict(menuLeft=[], menuRight=["settings"], topLeft=[], topRight=[], bottomLeft=[], bottomRight=[],
                 center=["tool-interactions", "tool-shapes", "tool-connect", "tool-ink"])
    record = json.dumps(dict(version=1, revision=1, layout=dict(zones=zones, edge=edge)))
    with professional_context(browser, viewport=dict(width=400, height=420)) as context:
        request, url = bridge["desktop_route"]()
        context.route("**/*", request)
        bridge["install_windows_bridge"](context)
        context.add_init_script(f"""localStorage.setItem('mg-canvas:desktop-layout',{json.dumps(record)})""")
        page = context.new_page()
        page.set_default_timeout(5000)
        page.goto(url)
        page.locator("#tool-interactions").click()
        drawer = page.locator("#component-drawer")
        expect(drawer.locator(".mc-control-entry").first).to_be_visible()
        page.locator("#tool-shapes").click()
        page.locator("#shape-decision").click()
        expect(page.locator("#shape-decision")).to_have_attribute("aria-pressed", "true")
        expect(drawer.locator("header .mc-close")).to_be_in_viewport()
        page.locator("#tool-connect").click()
        page.locator("#connect-snap").click()
        page.set_viewport_size(dict(width=980, height=660))
        page.locator("#tool-ink").click()
        page.locator("#ink-highlighter").click()
        expect(drawer).to_be_visible()


def run(browser, components, properties, hidden=False):
    same = components == properties
    panels = dict(components=components, properties=properties, hideComponents=hidden, hideProperties=hidden)
    record = json.dumps(dict(version=1, revision=1, layout=dict(zones={}, panels=panels)))
    errors = []
    with professional_context(browser, viewport=dict(width=1440, height=890)) as context:
        request, url = bridge["desktop_route"]()
        context.route("**/*", request)
        bridge["install_windows_bridge"](context)
        context.add_init_script(f"""localStorage.setItem('mg-canvas:desktop-layout',{json.dumps(record)})""")
        page = context.new_page()
        page.set_default_timeout(5000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        canvas = page.locator("#canvas")
        drawer = page.locator("#component-drawer")
        ordinary = page.locator("#mind-quick-panel")
        inspector = page.locator("#component-properties")
        opener = page.locator("#tool-interactions")

        def open_components():
            if not opener.is_visible():
                page.locator("#layout-center > .layout-more").click()
            opener.click()

        toggle = page.locator("#toggle-mind-properties")
        tabs = page.locator(".desktop-panel-tabs [role=tab]")
        # Create and select an ordinary shape so the regular properties pane is available.
        canvas.press("r")
        canvas.click(position=dict(x=690, y=220))
        expect(toggle).to_be_enabled()
        if hidden:
            expect(ordinary).to_be_hidden()
            toggle.click()
        expect(ordinary).to_be_visible()
        expect(ordinary).to_have_attribute("data-panel-side", properties)
        open_components()
        expect(drawer).to_be_visible()
        expect(drawer).to_have_attribute("data-panel-side", components)
        expect(page.locator("#component-shelf")).to_have_count(0)
        expect(drawer.locator(".mc-dock-toggle")).to_have_count(0)
        search = drawer.locator(".mc-drawer-controls input[type=search]:visible")
        search.fill("按钮")
        entry = drawer.locator(".mc-control-entry[data-family=按钮]")
        for i in range(2):
            entry.drag_to(canvas, target_position=dict(x=600 + 220 * i, y=410), steps=9)
            expect(page.locator(".mc-widget")).to_have_count(i + 1)
            expect(drawer).to_be_visible()
            expect(search).to_have_value("按钮")
            expect(tabs).to_have_count(2 if same else 0)
            expect(inspector).to_be_visible(visible=not same)
        if same:
            # A saved fragment containing a programmable object is inserted through
            # the separate material-library path and still keeps the library active.
            drawer.get_by_role("button", name="素材库", exact=True).click()
            drawer.get_by_role("button", name="保存为组件", exact=True).click()
            drawer.get_by_label("保存名称").fill("侧栏按钮")
            drawer.get_by_role("button", name="保存到项目", exact=True).click()
            drawer.get_by_label("搜索素材").fill("侧栏按钮")
            thumb = drawer.locator(".mc-catalog-thumb").first
            thumb.drag_to(canvas, target_position=dict(x=790, y=570), steps=9)
            expect(page.locator(".mc-widget")).to_have_count(3)
            expect(drawer).to_be_visible()
            expect(drawer.get_by_label("搜索素材")).to_have_value("侧栏按钮")
            expect(inspector).to_be_hidden()
            drawer.get_by_role("button", name="可编程控件", exact=True).click()
            expect(tabs.first).to_have_attribute("aria-selected", "true")
            tabs.first.press("ArrowRight")
            expect(drawer).to_be_hidden()
            expect(inspector).to_be_visible()
            expect(tabs.last).to_be_focused()
            open_components()
            expect(drawer).to_be_visible()
            expect(search).to_have_value("按钮")
            expect(inspector).to_be_hidden()
            toggle.click()
            expect(inspector).to_be_visible()
            expect(drawer).to_be_hidden()
        else:
            a, b = drawer.bounding_box(), inspector.bounding_box()
            left, right = (a, b) if components == "left" else (b, a)
            assert left["x"] < 24 and right["x"] > 1000, (left, right)
            assert left["x"] + left["width"] < right["x"]
            page.locator("#fit").click()
            page.wait_for_function("""() => {
                const rect = side => document.querySelector('#viewport > [data-panel-side=' + side + ']:not([hidden],[data-panel-covered])').getBoundingClientRect()
                const left = rect('left').right, right = rect('right').left
                const objects = [...document.querySelectorAll('.mc-widget')]
                return objects.length === 2 && objects.every(node => {
                    const box = node.getBoundingClientRect()
                    return box.left >= left && box.right <= right
                })
            }""")
            page.set_viewport_size(dict(width=760, height=740))
            expect(tabs).to_have_count(2)
            page.set_viewport_size(dict(width=400, height=420))
            tabs.last.click()
            expect(inspector).to_be_visible()
            expect(inspector.locator("header .mc-close")).to_be_in_viewport()
            tabs.first.click()
            expect(search).to_have_value("按钮")
            expect(drawer.locator("header .mc-close")).to_be_in_viewport()
            page.set_viewport_size(dict(width=1440, height=890))
            expect(tabs).to_have_count(0)
            expect(drawer).to_be_visible()
            expect(inspector).to_be_visible()
        inspector.locator("header .mc-close").first.click()
        expect(drawer).to_be_visible()
        expect(search).to_have_value("按钮")
        expect(tabs).to_have_count(0)
        drawer.locator("header .mc-close").click()
        expect(drawer).to_have_count(0)
        assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        drag_panels(browser)
        for edge in ("top", "bottom"):
            secondary_tools(browser, edge)
        for side in ("left", "right"):
            run(browser, side, side)
            run(browser, side, "right" if side == "left" else "left")
        run(browser, "left", "left", hidden=True)
    print("Windows component library and properties panel smoke checks passed in Chrome.")
