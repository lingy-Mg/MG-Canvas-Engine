"""Open shared workspace controls before using their actions."""

from pathlib import Path
import re
import subprocess


def check_canvas_targets(page, size):
    """Measure visible surfaces and probe the transparent edges of touch buttons."""
    errors = page.evaluate("""size => {
        const errors = [];
        const surfaces = '#canvas-navigation,#canvas-controls > #board-find,#toggle-mind-properties,' +
            '#desktop-theme-toggle,#desktop-announcement-toggle,#desktop-history,#phone-history,#selection-actions';
        for (const el of document.querySelectorAll(surfaces)) {
            if (!el.checkVisibility()) continue;
            if (el.offsetHeight !== size) errors.push([el.id, el.offsetHeight, size]);
            const buttons = el.matches("button") ? [el] : el.querySelectorAll("button");
            for (const b of buttons) {
                if (!b.checkVisibility()) continue;
                const r = b.getBoundingClientRect();
                for (const [dx,dy] of [[0,0],[0,21],[0,-21],[21,0],[-21,0]]) {
                    const hit = document.elementFromPoint(r.left+r.width/2+dx, r.top+r.height/2+dy);
                    if (!b.contains(hit)) errors.push([b.id || b.title, dx, dy, hit?.id]);
                }
            }
        }
        return errors;
    }""", size)
    assert not errors, (page.viewport_size, errors)


def professional_context(browser, **options):
    """Exercise the full editor in an isolated profile with an explicit mode preference."""
    options.setdefault("locale", "zh-CN")
    context = browser.new_context(**options)
    context.add_init_script("if (top === window && ['file:', 'http:', 'https:'].includes(location.protocol)) localStorage.setItem('mg-canvas:workspace-mode', 'pro')")
    return context


def load_demo(page):
    """Open the HTTP editor's example explicitly in an offline workspace."""
    from playwright.sync_api import expect
    demo = subprocess.check_output([
        "node", "--input-type=module", "-e", "import {demo} from './app/demo.ts';"
        "console.log(JSON.stringify({format:'mg-canvas.project',version:1,document:demo,assets:{}}))"
    ], cwd=Path(__file__).resolve().parents[1])
    page.locator("#project-picker").set_input_files({
        "name": "demo.mgcanvas", "mimeType": "application/json", "buffer": demo,
    })
    expect(page.locator("#status")).to_contain_text("项目已打开")


def canvas_status(page):
    """Read the current board even when the layers panel is collapsed or paginated."""
    page.wait_for_function("() => !!window.mgCanvasTools")
    return page.evaluate("""async () =>
        (await mgCanvasTools.callTool("canvas_read", {detail: "status"})).structuredContent""")


def live_objects(page, ids):
    """Read committed objects without dismissing a preview or ending IME composition."""
    objects = {}
    # Full reads return at most ten records per request.
    for start in range(0, len(ids), 10):
        batch = ids[start:start+10]
        result = page.evaluate("""async ids =>
            (await mgCanvasTools.callTool("canvas_read", {ids, detail: "full"})).structuredContent""", batch)
        assert result["ok"], result
        rows = result["objects"]
        assert len(rows) == len(batch) and {row["id"] for row in rows} == set(batch), rows
        for row in rows:
            assert row["object"]["id"] == row["id"], row
            objects[row["id"]] = row["object"]
    return objects


def live_object(page, key):
    return live_objects(page, [key])[key]


def export_action(page, command):
    if page.locator("#desktop-export").count():
        page.locator("#desktop-export").click()
        return page.locator(f'#desktop-file-center [data-workbench-command="{command}"]')
    open_header_disclosure(page, "file-history")
    return page.locator("#" + command)


def confirm_embedded_attachments(page):
    from playwright.sync_api import expect
    options = page.get_by_role("dialog", name="本次附件方式")
    expect(options.get_by_role("radio", name="附加")).to_be_checked()
    expect(options.locator(".attachment-totals")).not_to_contain_text("NaN")
    options.get_by_role("button", name="导出", exact=True).click()


def history_action(page, command):
    page.locator(f'#desktop-history [data-workbench-command="{command}"]:visible, #{command}:visible').click()


def open_header_disclosure(page, name):
    disclosure = page.locator(f"#{name}")
    summary = disclosure.locator(":scope > summary")
    if disclosure.get_attribute("open") is None:
        summary.click()
    return summary


def toolbar_action(page, selector="#desktop-settings-open"):
    """Expose a folded Windows command, leaving standalone controls in place."""
    button = page.locator(selector)
    button.wait_for(state="attached")
    if page.locator(f"#desktop-more-menu {selector}").count() and not button.is_visible():
        page.locator("#desktop-more").click()
    return button


def open_preview_settings(page, section):
    """Open settings and return the close button, including for pre-dialog benchmark builds."""
    toggle = page.locator("#diagnostics-toggle:visible, #desktop-settings-open:visible").first
    legacy = toggle.get_attribute("id") == "diagnostics-toggle"
    toggle.click()
    if legacy:
        return page.locator("#view-settings-close")
    settings = page.locator("#desktop-settings")
    settings.locator(f'[data-settings-page="{section}"]').click()
    return settings.locator(".settings-close button")


def set_workspace_theme(page, theme):
    gear = page.locator("#desktop-settings-open:visible")
    if gear.count():
        gear.click()
        page.locator(f"#theme-{theme}").check()
        page.keyboard.press("Escape")
        return
    summary = open_header_disclosure(page, "diagnostics")
    page.locator(f"#theme-{theme}").check()
    summary.press("Escape")


def management(page, title):
    page.locator("#tool-interactions").click()
    page.locator(".mc-more summary").click()
    page.locator(".mc-more").get_by_role("button", name=title, exact=True).click()


def open_object_menu(page, *, source=None, position=None):
    if source is None:
        page.locator("#canvas").press("Shift+F10")
    else:
        source.click(button="right", position=position)
    return page.locator("#arrange-menu")


def open_menu_group(page, name):
    page.locator("#arrange-menu").get_by_role("menuitem", name=name, exact=True).click()
    return page.locator("#arrange-submenu")


def open_object_section(page, name):
    bar = page.locator("#text-format-bar")
    trigger = bar.get_by_role("button", name=name, exact=True)
    fields = page.locator("#inspector")
    if fields.is_visible() and fields.get_attribute("aria-label") == name:
        return fields
    if trigger.is_visible():
        trigger.click()
    else:
        menu = open_object_menu(page)
        if menu.locator('[data-menu-key="object-actions"]').count() and not menu.get_by_role("menuitem", name=name+"…", exact=True).count():
            menu = open_menu_group(page, "文字与外观")
        if name == "节点文字" and menu.locator('[data-menu-key="node-content"]').count():
            menu = open_menu_group(page, "文字与图片")
            name = "文字样式"
        elif name == "外观" and menu.locator(".menu-swatch").count():
            name = "节点外观"
        elif name == "字体" and menu.locator('[data-menu-key="properties-font"]').count():
            menu.locator('[data-menu-key="properties-font"]').click()
            return fields
        menu.get_by_role("menuitem", name=name+"…", exact=True).click()
    return fields


def open_mind_layout(panel):
    """Open the layout gallery without changing the current selection."""
    gallery = panel.locator('details[data-mi-fold="layout"]')
    if gallery.get_attribute("open") is None:
        gallery.locator(":scope > summary").click()


def mind_action(panel, name):
    """Open a folded action group through its visible summary before using a command."""
    button = panel.page.get_by_role("button", name=name, exact=True, include_hidden=True)
    group = panel.locator("details.mi-fold:not([open]):visible").filter(has=button)
    if group.count():
        group.locator(":scope > summary").click()
    return panel.get_by_role("button", name=name, exact=True)


def open_mind_section(page, name):
    panel = page.locator("#mind-quick-panel")
    bar = page.locator("#mind-format-tools")
    trigger = bar.get_by_role("button", name=name, exact=True)
    if trigger.is_visible():
        fields = page.locator("#inspector")
        if not fields.is_visible() or fields.get_attribute("aria-label") != name:
            trigger.click()
        return fields
    if not panel.is_visible():
        page.locator("#toggle-mind-properties").click()
    summary = panel.locator(".mind-panel-section > summary").filter(has_text=re.compile("^" + re.escape(name) + "$"))
    if summary.locator("..").get_attribute("open") is None:
        summary.click()
    return summary.locator("..")
