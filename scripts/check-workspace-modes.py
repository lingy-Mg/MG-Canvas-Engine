"""Check the default workspace and mixed projects in a fresh Chrome profile."""
import base64
import importlib
import subprocess
from tempfile import TemporaryDirectory
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from project_test_utils import project_payload
from workspace_browser_controls import check_canvas_targets, professional_context, toolbar_action

checks = importlib.import_module("check-react-browser")
clipboard = importlib.import_module("check-react-clipboard")
ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / "dist/qa/workspace-modes"


def read(page):
    return page.evaluate("""async () => {
      const fetch = async offset => (await mgCanvasTools.callTool("canvas_read",
        {detail:"full", limit:10, offset})).structuredContent;
      const result = await fetch(0);
      let next = result.nextOffset;
      while (next != null) {
        const part = await fetch(next);
        result.objects.push(...part.objects);
        next = part.nextOffset;
      }
      return result;
    }""")


def objects(page):
    return [row["object"] for row in read(page)["objects"]]


def change(page, mode):
    toolbar_action(page).click()
    page.locator("#switch-workspace-mode").click()
    expect(page.locator("#workspace")).to_have_attribute("data-mode", mode)


def check_lite(page):
    expect(page.locator("#workspace")).to_have_attribute("data-mode", "lite")
    tools = page.locator("#main-tools button:visible")
    expect(tools).to_have_count(6)
    assert tools.evaluate_all("""els => els.sort((a,b)=>a.getBoundingClientRect().left-b.getBoundingClientRect().left)
        .map(el=>el.id.slice(5))""") == ["select", "sticky", "shapes", "connect", "mind", "ink"]
    for button in tools.all():
        expect(button).to_be_in_viewport(ratio=1)
        expect(button.locator(":scope > svg.ui-icon.dock-symbol")).to_be_visible()
        expect(button.locator(":scope > span")).to_have_css("clip-path", "inset(50%)")
    expect(page.locator("#main-tools .dock-key:visible")).to_have_count(0)


def chrome(page, mode):
    toolbar = page.locator(".desktop-toolbar")
    expect(toolbar).to_be_visible()
    expect(toolbar.locator("#desktop-file, #desktop-export, #desktop-settings-open")).to_have_count(3)
    expect(toolbar.locator('[data-workbench-command="save"]')).to_have_count(0)
    expect(page.locator("#desktop-history:visible")).to_have_count(0 if mode == "lite" else 1)
    expect(page.locator("#desktop-announcement-toggle")).to_be_in_viewport(ratio=1)
    expect(toolbar.locator("[data-desktop-menu]:visible")).to_have_count(0 if mode == "lite" else 2)
    zoom = page.locator("#canvas-navigation")
    expect(zoom).to_be_in_viewport(ratio=1)
    assert zoom.locator("button").evaluate_all("nodes => nodes.map(n=>n.id)") == [
        "fit", "zoom-out", "zoom-reset", "zoom-in"]
    box = zoom.bounding_box()
    assert 0 <= page.viewport_size["width"] - box["x"] - box["width"] <= 24, box
    assert toolbar.bounding_box()["height"] <= box["y"] <= 80, box
    return box


def check_corner_announcement(page):
    button = page.locator("#desktop-announcement-toggle")
    panel = page.locator("#desktop-announcement")
    expect(panel).to_be_hidden()
    trigger, dock = button.bounding_box(), page.locator("#main-tools").bounding_box()
    assert trigger["x"] < 24 and (trigger["x"] + trigger["width"] < dock["x"] or
                                  trigger["y"] + trigger["height"] < dock["y"]), (trigger, dock)
    button.click()
    expect(panel).to_be_in_viewport(ratio=1)
    expect(panel.locator(".announcement-entries details[open]").first).to_be_visible()
    panel.get_by_role("button", name="关闭公告").click()
    expect(panel).to_be_hidden()


def check_bottom_bar(browser):
    url = checks.preview_file().as_uri()
    for touch, expanded in ((False, 700), (True, 740)):
        with professional_context(browser, has_touch=touch, offline=True,
                                  viewport={"width": 924, "height": 779}) as context:
            page = context.new_page()
            page.goto(url)
            dock = page.locator("#main-tools")
            more = page.locator("#toggle-creation")
            # Touch has an additional multi-select button. Shrink one tile at
            # a time, then expand again with the same document and controls.
            first = 650 + 44 * int(touch)
            steps = [first, first - 44, first - 88]
            core = ("tool-select", "tool-shapes", "tool-connect", "tool-mind")
            low = ("tool-image", "tool-element-notes", "tool-path")
            for width in (1440, 924, 923, 840, 839, expanded, *steps, 480, 390, 320, 260,
                          *reversed(steps), expanded, 840, 924, 1024):
                page.set_viewport_size({"width": width, "height": 779})
                expect(more).to_be_visible(visible=width < expanded)
                count = 15 + int(touch)
                if width in steps:
                    count -= steps.index(width) + 1
                elif width < expanded:
                    count = {480: 10, 390: 8, 320: 6, 260: 5}[width]
                expect(dock.locator("button.tool:visible")).to_have_count(count)
                for name in core:
                    expect(dock.locator("#" + name)).to_be_in_viewport(ratio=1)
                if width in steps:
                    for i, name in enumerate(low):
                        expect(dock.locator("#" + name)).to_be_visible(visible=i > steps.index(width))
                    more.click()
                    menu = dock.locator("#creation-tools")
                    expect(menu.locator("button.tool:visible")).to_have_count(steps.index(width) + 2)
                    for name in low[:steps.index(width) + 1]:
                        expect(menu.locator("#" + name)).to_be_in_viewport()
                    page.keyboard.press("Escape")
                rail = checks.verify_bottom_corners(page, (30 if width <= 720 else 34) if touch else 38)
                assert dock.evaluate("e => e.scrollWidth === e.clientWidth && e.scrollHeight === e.clientHeight")
                if touch:
                    assert dock.locator("button.tool:visible").evaluate_all("""buttons => buttons.every(b => {
                        const r = b.getBoundingClientRect();
                        return r.width >= 44 && r.height >= 44 && b.contains(document.elementFromPoint(
                            r.x + r.width / 2, r.y + r.height / 2));
                    })"""), width
                if width in (924, 840, expanded):
                    checks.verify_dock_keys(page, "main-tools", ["V", "H", "R", "C", "M", "T", "P"])
                    toolbox = page.locator("#tool-table")
                    toolbox.click()
                    expect(toolbox).to_have_attribute("aria-expanded", "true")
                    menu = page.locator("#table-options")
                    expect(menu).to_be_in_viewport(ratio=1)
                    box = menu.bounding_box()
                    assert box["y"] + box["height"] < rail["y"]
                    page.keyboard.press("Escape")
                    expect(menu).to_be_hidden()
                    expect(toolbox).to_have_attribute("aria-expanded", "false")
            page.locator("#tool-shapes").focus()
            page.set_viewport_size({"width": first, "height": 779})
            expect(more).to_be_visible()
            expect(page.locator("#tool-shapes")).to_be_focused()
            page.set_viewport_size({"width": 1280, "height": 779})
            page.locator("#tool-image").focus()
            page.set_viewport_size({"width": first, "height": 779})
            expect(more).to_be_focused()
            more.press("Enter")
            expect(page.locator("#tool-image")).to_be_focused()
            page.keyboard.press("Escape")
            expect(more).to_be_focused()
            page.set_viewport_size({"width": 1280, "height": 779})
            expect(page.locator("#customize-dock")).to_be_focused()


def check_dock_interactions(browser):
    with professional_context(browser, has_touch=True, offline=True, reduced_motion="reduce",
                              viewport={"width": 1280, "height": 720}) as context:
        page = context.new_page()
        page.goto(checks.preview_file().as_uri())
        select, hand, more, hint = (page.locator("#" + name) for name in
                                    ("tool-select", "tool-hand", "toggle-creation", "dock-hint"))
        select.press("ArrowRight")
        expect(hand).to_be_focused()
        expect(hint.locator("kbd")).to_have_text("H")
        expect(select).to_have_attribute("aria-pressed", "true")
        hand.press("End")
        expect(page.locator("#customize-dock")).to_be_focused()
        page.keyboard.press("ArrowLeft")
        expect(page.locator("#tool-image")).to_be_focused()  # skip disabled notes
        page.keyboard.press("Home")
        expect(select).to_be_focused()
        page.keyboard.press("Escape")
        expect(hint).to_be_hidden()
        # A real touch sequence produces a compatibility click after pointerup.
        # Holding a tool must not activate it. The next short tap still should.
        cdp = context.new_cdp_session(page)
        box = hand.bounding_box()
        point = {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2}
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [point]})
        expect(hint.locator("strong")).to_be_visible()
        expect(hint.locator("strong")).to_have_text("平移")
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        expect(hint).to_be_hidden()
        expect(select).to_have_attribute("aria-pressed", "true")
        hand.tap()
        expect(hand).to_have_attribute("aria-pressed", "true")
        select.tap()
        page.locator("#tool-table").press("ArrowUp")
        expect(page.locator("#place-table")).to_be_focused()
        page.locator("#tool-calendar").click()
        expect(page.locator("#tool-table use")).to_have_attribute("href", "#dock-calendar")
        page.set_viewport_size({"width": 390, "height": 720})
        expect(more.locator("use")).to_have_attribute("href", "#dock-calendar")
        expect(more).to_have_accessible_name("更多 · 日历")
        more.press("ArrowUp")
        expect(page.locator("#tool-document")).to_be_focused()
        page.keyboard.press("ArrowDown")
        expect(page.locator("#tool-section")).to_be_focused()
        page.keyboard.press("ArrowRight")
        expect(page.locator("#tool-path")).to_be_focused()
        page.keyboard.press("ArrowUp")
        expect(page.locator("#tool-table")).to_be_focused()
        page.keyboard.press("Escape")
        expect(more).to_be_focused()
        page.locator("#tool-mind").click()
        expect(page.locator("#tool-mind")).to_have_attribute("aria-pressed", "true")
        expect(more.locator("use")).to_have_attribute("href", "#dock-more")
        page.locator("#canvas").press("p")
        expect(more.locator("use")).to_have_attribute("href", "#glyph-ink-pen")
        page.locator("#ink-brush").click()
        expect(more.locator("use")).to_have_attribute("href", "#glyph-ink-brush")
        page.locator("#canvas").press("Escape")
        expect(more.locator("use")).to_have_attribute("href", "#dock-more")
        page.set_viewport_size({"width": 1280, "height": 720})
        expect(page.locator("#tool-table use")).to_have_attribute("href", "#dock-toolbox")


def check_dock_styles(browser):
    with browser.new_context(offline=True, viewport={"width": 1440, "height": 860}) as context:
        page = context.new_page()
        url = checks.preview_file().as_uri()
        page.goto(url)
        gear = page.locator("#desktop-settings-open")
        pointer = page.locator("#tool-select")
        gear.click()
        expect(page.locator("#dock-style-icons")).to_be_checked()
        page.locator("#dock-style-icons").press("ArrowRight")
        expect(page.locator("#dock-style-classic")).to_be_checked()
        expect(pointer.locator("use")).to_have_attribute("href", "#glyph-pointer")
        expect(pointer.locator("span")).to_have_css("clip-path", "none")
        page.locator("#switch-workspace-mode").click()
        expect(pointer.locator(".dock-key")).to_be_visible()
        page.reload()
        expect(pointer.locator("use")).to_have_attribute("href", "#glyph-pointer")
        expect(page.locator("#workspace")).not_to_have_attribute("data-layout-active", "")
        page.locator("#customize-dock").click()
        page.locator("[data-le-tab=layout]").click()
        keys = page.locator("[data-flag=keys]")
        expect(keys).to_be_checked()
        keys.uncheck()
        expect(page.locator("#workspace")).to_have_attribute("data-layout-keys", "false")
        page.locator(".le-primary").click()
        expect(page.locator("#layout-editor")).to_have_count(0)
        snapshot = page.evaluate("localStorage.getItem('mg-canvas:desktop-layout')")
        assert snapshot
        hand = page.locator("#tool-hand")
        hand.click()
        peer = context.new_page()
        peer.goto(url)
        peer.locator("#desktop-settings-open").click()
        for style, labels, symbol in [("icons", "false", "dock"), ("classic", "true", "glyph")]:
            peer.locator("#dock-style-" + style).click()
            expect(page.locator("#workspace")).to_have_attribute("data-layout-labels", labels)
            expect(hand.locator("use")).to_have_attribute("href", "#" + symbol + "-hand")
            for tool, drawing in [("connect", "#glyph-arrow"), ("mind", "#mind-branches"), ("section", "#section-frame")]:
                icon = f"#{symbol}-{tool}"
                expect(page.locator(f"#tool-{tool} use")).to_have_attribute("href", icon)
                expect(page.locator(icon + " use")).to_have_attribute("href", drawing)
            expect(hand).to_have_attribute("aria-pressed", "true")
            expect(hand.locator(".dock-key")).to_be_hidden()
            assert page.evaluate("localStorage.getItem('mg-canvas:desktop-layout')") == snapshot


def check_switch(page, desktop):
    check_lite(page)
    anchor = page.locator("#desktop-more" if desktop else "#desktop-settings-open")
    zoom = chrome(page, "lite")
    check_corner_announcement(page)
    canvas = page.locator("#canvas")
    expect(page.locator("#empty-board-hint")).to_be_visible()
    toolbar_action(page).click()
    panel = page.locator("#quick-settings")
    expect(panel).to_be_focused()
    expect(panel.locator("[data-setting]:visible")).to_have_count(7 if desktop else 6)
    background = panel.locator("[data-group=background] .settings-disclosure")
    background.click()
    panel.locator("#canvas-color-theme").check()
    panel.locator("#canvas-texture-paper").check()
    expect(panel.locator("#canvas-texture-size")).to_have_value("100")
    panel.locator("#canvas-texture-none").check()
    panel.locator("#canvas-color-auto").check()
    background.click()
    delete_lines = panel.get_by_role("switch", name="删除对象时一并删除连线")
    expect(delete_lines).to_be_checked()
    delete_lines.click()
    expect(delete_lines).not_to_be_checked()
    expect(panel.get_by_role("button", name="轻量模式", exact=True)).to_have_attribute("aria-pressed", "true")
    if desktop:
        panel.locator("[data-group=boardView] .settings-disclosure").click()
        expect(panel.get_by_label("画布位置与缩放")).to_have_value("local")
        expect(panel.get_by_label("窗口位置")).to_have_value("global")
        panel.locator("[data-group=boardView] .settings-disclosure").click()
    expect(panel.get_by_role("switch", name="画布音效")).not_to_be_checked()
    theme = panel.get_by_role("radiogroup", name="外观")
    expect(theme.get_by_role("radio")).to_have_count(3)
    expect(theme.locator("#theme-system")).to_be_checked()
    page.emulate_media(color_scheme="dark")
    expect(page.locator("html")).to_have_attribute("data-workspace-theme", "dark")
    expect(theme.locator("#theme-system")).to_be_checked()
    page.emulate_media(color_scheme="light")
    expect(page.locator("html")).to_have_attribute("data-workspace-theme", "light")
    theme.locator("#theme-system").press("ArrowLeft")
    expect(theme.locator("#theme-dark")).to_be_checked()
    expect(page.locator("html")).to_have_attribute("data-workspace-theme", "dark")
    # The first Escape belongs to the picker, not the enclosing auto popover.
    language = panel.locator("#quick-language")
    language.click()
    expect(language.locator("option:checked")).to_be_visible()
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Escape")
    expect(language).to_be_focused()
    expect(language).to_have_value("zh-CN")
    expect(language.locator("option:checked")).to_be_hidden()
    page.keyboard.press("Space")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    expect(panel.locator("#switch-workspace-mode")).to_have_accessible_name("Switch to Pro mode")
    expect(panel.get_by_role("switch", name="Delete connectors with objects")).not_to_be_checked()
    assert page.locator("#zoom-reset").get_attribute("title").startswith("Scroll to zoom, click to reset to 100%")
    panel.locator("#quick-language").select_option("zh-CN")
    page.keyboard.press("Escape")
    expect(panel).to_be_hidden()
    expect(anchor).to_be_focused()
    if desktop:
        checks.native_menu(page, "desktop-drafts-open")
        recovery = page.locator("#desktop-settings")
        expect(recovery.locator("[data-setting=drafts]")).to_be_visible()
        expect(recovery.locator("[data-setting]")).to_have_count(1)
        expect(recovery.get_by_role("searchbox")).to_have_count(0)
        page.keyboard.press("Escape")
        expect(recovery).to_be_hidden()
    canvas.dblclick(position={"x": 310, "y": 230})
    field = page.locator("textarea.card-input")
    field.fill("先写一句话")
    field.press("End")
    field.dispatch_event("compositionstart")
    page.locator("#zoom-in").click()
    expect(field).to_be_focused()
    field.dispatch_event("compositionend")
    expect(page.locator("#zoom-read")).to_have_text("125%")
    page.locator("#zoom-read").hover()
    page.mouse.wheel(0, 100)
    expect(page.locator("#zoom-read")).not_to_have_text("125%")
    expect(field).to_be_focused()
    page.locator("#zoom-reset").click()
    expect(field).to_be_focused()
    page.keyboard.insert_text("。")
    expect(field).to_have_value("先写一句话。")
    field.press("Escape")
    expect(page.locator("#empty-board-hint")).to_be_hidden()
    expect(page.locator("#text-format-bar [data-format=bold]")).to_be_visible()
    expect(page.locator("#text-format-bar input:visible")).to_have_count(0)
    initial = read(page)
    change(page, "pro")
    after = read(page)
    for key in ("revision", "objects", "selection"):
        assert after[key] == initial[key], key
    for key in ("zoom", "offset"):
        assert after["viewport"][key] == initial["viewport"][key], key
    expect(page.locator("#tool-table")).to_be_visible()
    assert zoom == chrome(page, "pro")
    toolbar_action(page).click()
    settings = page.locator("#desktop-settings")
    expect(settings).to_be_visible()
    expect(panel).to_have_count(0)
    expect(settings.locator("#theme-dark")).to_be_checked()
    expect(settings.locator("#switch-workspace-mode")).to_be_in_viewport()
    sections = {"appearance": 6, "canvas": 4, "interaction": 8, "selection": 4, "creation": 8}
    if desktop:
        sections.update(project=11, save=3, share=1)
    nav = settings.locator("[data-settings-page]")
    expect(nav).to_have_count(len(sections))
    seen = []
    for key, count in sections.items():
        settings.locator(f"[data-settings-page={key}]").click()
        if key == "interaction":
            delete_lines = settings.get_by_role("switch", name="删除对象时一并删除连线")
            expect(delete_lines).not_to_be_checked()
            delete_lines.click()
            expect(delete_lines).to_be_checked()
        if key == "project":
            expect(settings.locator("[data-setting=windowPosition]")).to_have_count(0)
            settings.locator(".settings-disclosure").click()
        if key == "save":
            expect(settings.locator("[data-setting=attachmentMode]")).to_be_visible()
        fields = settings.locator("[data-setting]:visible")
        expect(fields).to_have_count(count)
        seen.extend(fields.evaluate_all("els => els.map(el => el.dataset.setting)"))
    assert len(set(seen)) == sum(sections.values())
    if desktop:
        settings.locator("[data-settings-page=project]").click()
        expect(settings.locator("[data-setting=prewarm]")).to_be_visible()
    settings.get_by_role("searchbox").fill("原型设计")
    expect(settings.locator("[data-setting=programming]")).to_be_visible()
    page.keyboard.press("Escape")
    expect(nav).to_have_count(len(sections))
    expect(settings.locator("[data-setting=prewarm]" if desktop else "[data-setting=styles]")).to_be_visible()
    check_settings_navigation(page, settings, desktop)
    page.keyboard.press("Escape")
    expect(settings).to_be_hidden()
    expect(settings.locator("[data-setting]")).to_have_count(0)
    expect(anchor).to_be_focused()
    page.locator("#tool-table").click()
    page.locator("#place-table").click()
    change(page, "lite")
    canvas.click(position={"x": 630, "y": 230})
    assert objects(page) == [row["object"] for row in initial["objects"]]
    canvas.press("Control+z")
    expect(page.locator("#empty-board-hint")).to_be_visible()
    canvas.press("Control+y")
    assert objects(page) == [row["object"] for row in initial["objects"]]
    if not desktop:
        table = "功能 | 函数\n:--- | ---:\n绝对值 | `abs(x)`"
        assert page.evaluate("qaPaste", {"plain": table})
        pasted = objects(page)[-1]
        assert pasted["content"]["kind"] == "markdown" and pasted["label"] == table
        canvas.press("Control+z")
        assert objects(page) == [row["object"] for row in initial["objects"]]
        assert page.evaluate("qaPaste", {"plain": '[{"name":"甲"},{"name":"乙"}]'})
        pasted = objects(page)[-1]
        assert pasted["content"]["kind"] == "markdown" and '\n    "name": "甲"' in pasted["label"]
        views = page.get_by_role("group", name="JSON 视图", exact=True)
        expect(views.get_by_role("button", name="表格", exact=True)).to_be_visible()
        canvas.press("Control+z")
        expect(views).to_have_count(0)
        assert objects(page) == [row["object"] for row in initial["objects"]]
    canvas.click(button="right", position={"x": 730, "y": 310})
    menu = page.locator("#arrange-menu")
    expect(menu).to_contain_text("插入图片")
    assert not any(s in menu.inner_text() for s in ["表格", "日历", "甘特图", "区域框", "Markdown"])
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": 375, "height": 660})
    check_lite(page)
    chrome(page, "lite")
    check_corner_announcement(page)
    toolbar_action(page).click()
    panel.locator("#quick-language").select_option("en")
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": 280, "height": 660})
    page.locator("#desktop-announcement-toggle").click()
    links = page.locator(".announcement-links")
    expect(links).to_be_visible()
    assert links.evaluate("el => el.scrollWidth <= el.clientWidth")
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": 375, "height": 660})
    toolbar_action(page).click()
    panel.locator("#quick-language").select_option("zh-CN")
    page.keyboard.press("Escape")
    toolbar_action(page).click()
    expect(panel).to_be_in_viewport(ratio=1)
    page.screenshot(path=SHOTS / ("desktop-narrow.png" if desktop else "web-narrow.png"))
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": 1200, "height": 760})


def check_settings_navigation(page, settings, desktop):
    search = settings.get_by_role("searchbox")
    viewport = page.viewport_size
    page.set_viewport_size({"width": 390, "height": 550})
    settings.locator("[data-settings-page=interaction]").click()
    body = settings.locator(".settings-content")
    body.evaluate("el => el.scrollTop = el.scrollHeight")
    expect(settings.locator("#frame-debug")).to_be_in_viewport()
    position = body.evaluate("el => el.scrollTop")
    assert position > 0
    settings.locator("[data-settings-page=creation]").click()
    assert body.evaluate("el => el.scrollTop") == 0
    settings.locator("[data-settings-page=interaction]").click()
    assert body.evaluate("el => el.scrollTop") == position
    page.keyboard.press("Control+f")
    expect(search).to_be_focused()
    search.fill("框选")
    search.dispatch_event("keydown", {"key": "Escape", "isComposing": True})
    expect(search).to_have_value("框选")
    page.keyboard.press("Escape")
    expect(search).to_be_focused()
    assert body.evaluate("el => el.scrollTop") == position
    search.fill("组外")
    settings.locator(".settings-group h3 button:visible").click()
    expect(search).to_have_value("")
    expect(settings.locator("#group-outside-opacity")).to_be_focused()
    expect(settings.locator("[data-settings-page=selection]")).to_have_attribute("aria-current", "page")
    assert settings.locator(".settings-nav").evaluate("el => el.scrollWidth <= el.clientWidth")
    if desktop:
        settings.locator("[data-settings-page=project]").click()
        settings.locator(".settings-disclosure").click()
        expect(settings.locator("#windowPosition")).to_be_hidden()
        search.fill("窗口位置")
        expect(settings.locator("#windowPosition")).to_be_visible()
        settings.locator(".settings-group h3 button:visible").click()
        expect(settings.locator("#windowPosition")).to_be_focused()
        expect(settings.locator(".settings-disclosure")).to_have_attribute("aria-expanded", "true")
    page.set_viewport_size(viewport)


def check_sounds(browser):
    # Observe real Web Audio sources. Buffer identity identifies an effect without
    # fixing its exact sample rate, pitch or duration in the browser test.
    page = browser.new_page(viewport={"width": 1100, "height": 740}, reduced_motion="reduce", offline=True)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.add_init_script("""{
      const buffers = [], start = AudioBufferSourceNode.prototype.start;
      window.heard = [];
      AudioBufferSourceNode.prototype.start = function(...args) {
        if (!buffers.includes(this.buffer)) buffers.push(this.buffer);
        window.heard.push(buffers.indexOf(this.buffer));
        return start.apply(this, args);
      };
    }""")
    page.goto(checks.preview_file().as_uri())
    gear, canvas = page.locator("#desktop-settings-open"), page.locator("#canvas")
    toggle = page.locator("#canvas-sounds")
    heard = lambda: page.evaluate("heard.splice(0)")

    def one():
        events = heard()
        assert len(events) == 1, events
        return events[0]

    gear.click()
    expect(toggle).not_to_be_checked()
    assert not heard()
    toggle.click()
    styles = [one()]
    for style in ("water", "chime", "pixel"):
        page.locator("#sound-" + style).check()
        styles.append(one())
    assert len(set(styles)) == 4
    page.locator("#sound-volume").fill("63")
    expect(page.locator("#sound-preset-basic")).to_be_checked()
    expect(page.locator("#sound-count")).to_have_text("2 / 24")
    page.locator("#sound-preview").click()
    place, remove = heard()
    assert place == styles[-1] and place != remove
    page.keyboard.press("Escape")
    field = page.locator(".node-editor textarea")
    page.locator("#tool-shapes").click()
    page.mouse.click(660, 400)
    assert one() == place
    field.fill("默认只听放置和移除")
    field.press("Enter")
    canvas.press("F2")
    field.press("Enter")
    assert not heard()
    canvas.press("Delete")
    assert one() == remove
    canvas.press("Control+z")
    canvas.press("Control+y")
    assert not heard()

    gear.click()
    expect(page.locator("#sound-options")).to_be_hidden()
    page.locator(".sound-expand").click()
    actions = page.locator(".sound-actions")
    expect(actions.locator('input[type="checkbox"]')).to_have_count(24)
    for key, count in (("light", 7), ("rich", 14), ("all", 24)):
        page.locator("#sound-preset-" + key).check()
        expect(actions.locator("input:checked")).to_have_count(count)
    actions.locator("summary").click()
    page.locator("#sound-clear").click()
    expect(page.locator("#sound-preview")).to_be_disabled()
    page.locator("#sound-cue-edit").check()
    expect(page.locator(".sound-presets input:checked")).to_have_count(0)
    expect(page.locator("#sound-count")).to_have_text("1 / 24")
    assert not heard()
    page.reload()
    gear.click()
    expect(toggle).to_be_checked()
    expect(page.locator("#sound-pixel")).to_be_checked()
    expect(page.locator("#sound-volume")).to_have_value("63")
    expect(page.locator("#sound-cue-edit")).to_be_checked()
    expect(page.locator("#sound-cue-place")).not_to_be_checked()
    assert not heard()
    page.locator(".sound-expand").click()
    page.locator("#sound-preview").click()
    edit_only = one()
    page.keyboard.press("Escape")
    page.locator("#tool-shapes").click()
    page.mouse.click(670, 400)
    field.fill("仅在主动进入编辑时提示")
    field.press("Enter")
    assert not heard()
    canvas.press("F2")
    assert one() == edit_only
    field.press("Enter")
    canvas.press("Delete")
    assert not heard()
    gear.click()
    page.locator(".sound-expand").click()
    page.locator("#sound-preset-all").check()
    page.locator("#sound-preview").click()
    place, child, remove = heard()
    assert len({place, child, remove}) == 3
    page.keyboard.press("Escape")
    page.locator("#tool-mind").click()
    page.mouse.click(460, 300)
    assert one() == place
    field.fill("中心")
    field.press("Enter")
    finish = one()
    canvas.press("Tab")
    assert one() == child
    field.fill("子主题")
    field.press("Enter")
    assert one() == finish
    canvas.press("Enter")
    sibling = one()
    field.fill("同级主题")
    field.press("Enter")
    assert one() == finish
    canvas.press("F2")
    edit = one()
    assert len({place, child, sibling, remove, edit, finish}) == 6
    field.dispatch_event("compositionstart")
    field.press("Enter")
    expect(field).to_be_focused()
    field.dispatch_event("compositionend")
    field.fill("改名")
    field.press_sequentially("42", delay=35)  # Pass the IME's trailing Enter guard.
    assert not heard()
    field.press("Enter")
    assert one() == finish
    canvas.press("Delete")
    assert one() == remove
    canvas.press("Control+z")
    undo = one()
    canvas.press("Control+y")
    assert len({undo, one(), remove, place}) == 4
    page.locator("#tool-shapes").click()
    page.mouse.click(310, 480)
    assert one() == place
    field.fill("流程节点")
    field.press("Enter")
    assert one() == finish
    canvas.press("F2")
    assert one() == edit
    field.fill("已修改")
    field.press("Enter")
    assert one() == finish
    page.locator("#tool-sticky").click()
    page.mouse.click(720, 500)
    assert one() == place
    page.keyboard.insert_text("便签")
    assert not heard()  # Deferred placement on first input is already audible.
    page.keyboard.press("Escape")
    assert one() == finish
    page.locator("#tool-connect").click()
    page.mouse.move(310, 160)
    page.mouse.down()
    page.mouse.move(600, 160, steps=5)
    assert not heard()
    page.mouse.up()
    assert one() not in {place, edit, finish}
    canvas.press("v")
    page.mouse.click(440, 160)
    label = page.locator(".lite-line-label")
    label.fill("下一步")
    assert one() == edit
    label.press("Enter")
    assert one() == finish
    change(page, "pro")
    page.locator("#tool-table").click()
    page.locator("#place-table").click()
    page.mouse.click(330, 420)
    assert one() == place
    canvas.press("F2")
    assert one() == edit
    page.keyboard.insert_text("第一格")
    assert not heard()
    page.keyboard.press("Enter")
    assert one() == finish
    gear.click()
    page.get_by_role("searchbox", name="搜索设置").fill("音效")
    expect(page.locator("#sound-pixel")).to_be_checked()
    expect(page.locator("#sound-preset-all")).to_be_checked()
    page.locator(".sound-actions summary").click()
    page.locator("#sound-cue-undo").uncheck()
    expect(page.locator("#sound-count")).to_have_text("23 / 24")
    page.locator("#desktop-settings .settings-close button").click()
    canvas.press("Control+z")
    assert not heard()
    canvas.press("Control+y")
    one()
    gear.click()
    page.get_by_role("searchbox", name="搜索设置").fill("音效")
    page.locator("#sound-preset-all").check()
    page.locator("#sound-volume").fill("0")
    expect(page.locator("#sound-preview")).to_be_disabled()
    page.locator("#sound-volume").fill("63")
    toggle.click()
    page.locator("#desktop-settings .settings-close button").click()
    canvas.press("Control+z")
    assert not heard() and not errors, errors
    page.close()


def check_ink_sounds(browser):
    page = browser.new_page(viewport={"width": 1100, "height": 740}, offline=True, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("""{
      const start = AudioBufferSourceNode.prototype.start, stop = AudioBufferSourceNode.prototype.stop, connect = AudioNode.prototype.connect;
      window.played = [];
      AudioNode.prototype.connect = function(destination, ...args) {
        if (this instanceof AudioBufferSourceNode) {
          this.volume = destination.gain;
          this.envelope = destination;
        }
        if (this instanceof GainNode && destination instanceof BiquadFilterNode) this.filter = destination;
        if (this instanceof BiquadFilterNode) this.output = destination;
        return connect.call(this, destination, ...args);
      };
      AudioBufferSourceNode.prototype.start = function(...args) {
        this.startsAt = args[0];
        played.push(this);
        this.addEventListener("ended", () => this.finished = true);
        return start.apply(this, args);
      };
      AudioBufferSourceNode.prototype.stop = function(...args) {
        this.stopsAt = args[0];
        return stop.apply(this, args);
      };
    }""")
    page.goto(checks.preview_file().as_uri())
    gear = page.locator("#desktop-settings-open")
    gear.click()
    page.locator("#canvas-sounds").click()
    page.keyboard.press("Escape")
    page.evaluate("played.length = 0")
    page.locator("#tool-ink").click()
    page.mouse.move(310, 240)
    page.mouse.down()
    page.mouse.move(540, 240, steps=6)
    page.mouse.up()
    assert not page.evaluate("played.length")  # No placement cue for ink in Minimal.
    assert any(item["kind"] == "ink" for item in objects(page))
    page.locator("#ink-eraser").click()
    page.mouse.move(400, 195)
    page.mouse.down()
    page.mouse.move(400, 280, steps=6)
    page.mouse.up()
    assert not any(item["kind"] == "ink" for item in objects(page))
    assert not page.evaluate("played.length")  # No ordinary remove cue on erase.
    page.locator("#ink-pen").click()
    gear.click()
    page.locator(".sound-expand").click()
    page.locator(".sound-actions summary").click()
    preview_ink = page.locator("#sound-preview-ink")
    preview_erase = page.locator("#sound-preview-erase")
    expect(preview_ink).to_be_disabled()
    expect(preview_erase).to_be_disabled()
    paper_volume = page.locator("#sound-paper-volume")
    expect(paper_volume).to_be_disabled()
    expect(paper_volume).to_have_value("40")
    page.locator("#sound-preset-light").check()
    paper_volume.fill("0")
    expect(preview_ink).to_be_disabled()
    expect(preview_erase).to_be_disabled()
    expect(page.locator("#sound-preview")).to_be_enabled()
    paper_volume.fill("31")
    expect(page.locator("#sound-volume")).to_have_value("40")
    preview_ink.click()
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    assert page.evaluate("played[1].stopsAt <= played[1].startsAt")  # Cancel the pending highlighter.
    preview_erase.click()
    assert page.evaluate("played.length === 3 && played.every(x => !x.loop) && new Set(played.map(x => x.buffer)).size === 3")
    page.locator("#sound-cue-erase").uncheck()
    expect(preview_erase).to_be_disabled()
    expect(preview_ink).to_be_enabled()
    page.reload()
    gear.click()
    page.locator(".sound-expand").click()
    page.locator(".sound-actions summary").click()
    expect(paper_volume).to_have_value("31")
    expect(page.locator("#sound-cue-erase")).not_to_be_checked()
    expect(page.locator("#sound-cue-ink")).to_be_checked()
    page.locator("#sound-preset-light").check()
    page.keyboard.press("Escape")
    page.locator("#tool-ink").click()
    page.mouse.move(310, 310)
    assert not page.evaluate("played.length")
    page.mouse.down()
    assert page.evaluate("played.length === 1 && played[0].loop")
    assert page.evaluate("""() => {
        const shelf = played[0].envelope.filter.output;
        return shelf.type === "highshelf" && shelf.gain.value <= -5 && Math.abs(shelf.output.gain.value - .31) < .001;
    }""")
    page.mouse.move(490, 310, steps=8)
    page.wait_for_function("played[0].playbackRate.value > .9")
    page.wait_for_function("played[0].volume.value < .001")
    page.mouse.move(590, 350, steps=5)
    assert page.evaluate("played.length === 1 && !played[0].finished")
    page.mouse.up()
    page.wait_for_function("played[0].finished")
    assert page.evaluate("played.length === 1")  # No extra tone on release.
    page.locator("#tool-select").click()
    change(page, "pro")
    page.locator("#tool-ink").click()
    page.locator("#ink-highlighter").click()
    page.mouse.move(300, 390)
    page.mouse.down()
    page.mouse.move(500, 390, steps=5)
    assert page.evaluate("played.length === 2 && played[1].loop && played[1].buffer !== played[0].buffer")
    page.keyboard.press("Escape")
    page.mouse.up()
    page.wait_for_function("played[1].finished")
    page.locator("#ink-eraser").click()
    page.mouse.move(300, 450)
    page.mouse.down()
    assert page.evaluate("played.length === 3 && played[2].loop && played[2].volume.value === 0")
    page.mouse.move(500, 450, steps=4)
    page.wait_for_function("played[2].volume.value > .001")
    page.mouse.move(320, 450, steps=4)
    assert page.evaluate("played.length === 3 && played[2].envelope.filter.output === played[0].envelope.filter.output.output")
    page.wait_for_function("played[2].volume.value < .001")
    page.mouse.up()
    page.wait_for_function("played[2].finished")
    assert page.evaluate("new Set(played.map(x => x.buffer)).size === 3")
    # Rubbing across a real stroke must still produce only the friction loop.
    page.mouse.move(410, 270)
    page.mouse.down()
    page.mouse.move(410, 350, steps=6)
    page.mouse.up()
    page.wait_for_function("played[3]?.finished")
    assert not any(item["kind"] == "ink" for item in objects(page))
    assert page.evaluate("played.length === 4 && played[3].loop && played[3].buffer === played[2].buffer")
    # Each real change of tip pressure reshapes the same voice, without retriggering.
    pen = importlib.import_module("check-ink-browser").dispatch_pen
    session = page.context.new_cdp_session(page)
    for index, tip in enumerate(("pen", "highlighter")):
        page.locator("#ink-" + tip).click()
        y = 240 + index * 90
        pen(session, "mousePressed", 300, y, .1)
        pen(session, "mouseMoved", 360, y, .1)
        page.wait_for_function("played.at(-1).envelope.filter.gain.value < -3")
        pen(session, "mouseMoved", 440, y, .95)
        page.wait_for_function("played.at(-1).envelope.filter.gain.value > 1")
        pen(session, "mouseReleased", 440, y, 0)
        page.wait_for_function("played.at(-1).finished")
        assert page.evaluate("i => played.length === 5+i && played.at(-1).buffer === played[i].buffer", index)
    # First graze blank paper, then press firmly across both existing strokes.
    page.locator("#ink-eraser").click()
    pen(session, "mousePressed", 360, 150, .1)
    pen(session, "mouseMoved", 360, 195, .1)
    page.wait_for_function("played.length === 7 && played[6].envelope.filter.gain.value < -.1")
    pen(session, "mouseMoved", 360, 260, .95)
    page.wait_for_function("played[6].envelope.filter.gain.value > 5.5")
    pen(session, "mouseMoved", 360, 350, .95)
    pen(session, "mouseReleased", 360, 350, 0)
    page.wait_for_function("played[6].finished")
    assert page.evaluate("played.length === 7 && played[6].buffer === played[2].buffer")
    assert not any(item["kind"] == "ink" for item in objects(page))
    assert not errors, errors
    page.close()


def check_selection_preferences(page):
    canvas = page.locator("#canvas")
    source = objects(page)[-1]
    change(page, "pro")

    def preferences(mode, direction):
        toolbar_action(page).click()
        page.locator("[data-settings-page=selection]").click()
        page.locator(f"#marquee-mode input[value={mode}]").check()
        expect(page.locator(f"#marquee-mode input[value={mode}]")).to_be_checked()
        page.locator("#flow-creation-direction").select_option(direction)
        page.keyboard.press("Escape")

    def drag(start, end, selected):
        page.mouse.move(start, 390)
        page.mouse.down()
        page.mouse.move(end, 530, steps=5)
        page.mouse.up()
        assert read(page)["selection"]["ids"] == ([source["id"]] if selected else [])

    def downstream(port):
        page.mouse.move(120, 460)
        canvas.press("Tab")
        link = next(obj for obj in objects(page) if obj["kind"] == "connector")
        assert link["from"]["portId"] == port, link
        canvas.press("Control+z")

    preferences("direction", "default")
    drag(212, 315, False)
    drag(468, 365, True)
    downstream("east")
    preferences("center", "pointer")
    drag(212, 315, False)
    drag(212, 355, True)
    downstream("west")
    preferences("contain", "default")
    drag(468, 325, False)
    drag(468, 212, True)
    change(page, "lite")
    drag(212, 315, True)
    downstream("west")
    page.mouse.click(340, 460)


def check_drawing(page):
    canvas = page.locator("#canvas")
    toolbar = page.locator("#text-format-bar")
    page.locator("#tool-shapes").click()
    page.mouse.click(340, 460)
    page.keyboard.insert_text("准备")
    page.keyboard.press("Enter")
    check_selection_preferences(page)
    expect(toolbar).to_be_visible()
    toolbar.get_by_text("菱形", exact=True).click()
    node = objects(page)[-1]
    assert node["shape"] == "diamond" and node["label"] == "准备"
    page.locator("#tool-connect").click()
    page.mouse.move(530, 350)
    page.mouse.down()
    page.mouse.move(780, 350, steps=5)
    page.mouse.up()
    canvas.press("v")
    page.mouse.click(670, 350)
    label = toolbar.locator(".lite-line-label")
    label.fill("下一步")
    label.press("Enter")
    toolbar.get_by_text("反向箭头", exact=True).click()
    line = objects(page)[-1]
    assert line["label"] == "下一步" and line["arrow"] == "start"
    page.locator("#tool-mind").click()
    page.mouse.click(740, 495)
    page.keyboard.insert_text("主题")
    page.keyboard.press("Enter")
    assert objects(page)[-1]["kind"] == "mindmap"
    viewport = page.viewport_size
    page.set_viewport_size({"width": 320, "height": 760})
    opener = page.locator("#mind-format-tools [data-menu=mind-density]")
    expect(opener).to_be_in_viewport(ratio=1)
    opener.click()
    panel = page.locator("#inspector")
    expect(panel.locator("[name=mindScale]")).to_be_in_viewport(ratio=1)
    assert panel.evaluate("e=>e.scrollHeight<=e.clientHeight+1 && e.scrollWidth<=e.clientWidth")
    panel.locator("[name=mindDensity][value=compact]").check()
    spacing = panel.locator("[name=mindSpacing]")
    spacing.fill("15")
    spacing.press("Escape")
    expect(spacing).to_be_visible()
    expect(spacing).to_have_value("10")
    assert objects(page)[-1]["density"] == {"mode": "compact"}
    opener.click()
    page.set_viewport_size(viewport)
    page.locator("#tool-ink").click()
    page.mouse.move(630, 175)
    page.mouse.down()
    page.mouse.move(765, 214, steps=5)
    page.mouse.up()
    assert objects(page)[-1]["kind"] == "ink"
    page.locator("#tool-select").click()
    page.locator("#desktop-export").click()
    expect(page.locator("#png-export-dialog")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator("#png-export-dialog")).to_be_hidden()


def check_offline_files(page):
    # Browser saves must remain local even though the menu uses the desktop controls.
    before = objects(page)
    page.locator("#desktop-file").click()
    page.locator('#desktop-file-center [data-workbench-command="save"]').click()
    page.locator("#desktop-file").click()
    expect(page.locator("#open")).to_be_enabled()
    page.locator('[data-workbench-command="project-new"]').click()
    expect(page.locator("#empty-board-hint")).to_be_visible()
    page.locator("#desktop-file").click()
    page.locator('[data-file-page="recover"]').click()
    page.locator("#open").click()
    expect(page.locator("#empty-board-hint")).to_be_hidden()
    assert objects(page) == before
    page.locator("#desktop-file").click()
    page.locator('[data-workbench-command="practice-start"]').click()
    guide = page.locator(".practice-guide")
    expect(guide).to_have_attribute("data-practice-step", "select")
    guide.locator("#practice-locate").click()
    page.locator("#topic-quick-child").click()
    field = page.locator("textarea.inline-text")
    field.fill("补充书券")
    field.press("Enter")
    with page.expect_download() as saved:
        guide.get_by_role("button", name="保存练习").click()
    expect(guide).to_have_attribute("data-practice-step", "done")
    doc = project_payload(saved.value.path().read_bytes())["document"]
    assert any(t["text"] == "补充书券" for t in doc["objects"]["prep"]["topics"].values())
    guide.locator("#practice-dismiss").click()


def mixed_board(page, filename):
    def load(file):
        page.locator("#project-picker").set_input_files(file)
        expect(page.locator("#status")).to_contain_text("项目已打开")
        check_lite(page)

    load(ROOT / "docs/fixtures" / filename)
    before = objects(page)
    assert any(obj["kind"] == "gantt" or "interaction" in obj for obj in before)
    canvas = page.locator("#canvas")
    canvas.press("Control+a")
    canvas.press("Control+d")
    assert objects(page) == before
    data = page.evaluate("qaCopy()")
    assert data["text"] or data["html"]
    assert page.evaluate("v=>qaPaste({plain:v.text, html:v.html})", data)
    assert objects(page) == before
    page.evaluate("qaCut()")
    assert objects(page) == before
    canvas.press("Escape")
    canvas.press("F4")
    expect(page.locator("#component-shelf:visible,.mc-edit:visible")).to_have_count(0)
    page.screenshot(path=SHOTS / (filename + ".png"))
    assert page.evaluate("qaPaste({plain:'轻量模式追加便签'})")
    edited = objects(page)
    assert edited[:-1] == before and edited[-1]["label"] == "轻量模式追加便签"
    page.locator("#desktop-file").click()
    with page.expect_download() as saved:
        page.locator('[data-workbench-command="desktop-save-as"]').click()
    raw = saved.value.path().read_bytes()
    document = project_payload(raw)["document"]
    assert len(document["objects"]) == len(edited)
    if filename == "Counter-10.mgcanvas":
        source = project_payload((ROOT / "docs/fixtures" / filename).read_bytes())["document"]
        for key in ("componentDefinitions", "automation", "assets", "flowGroups"):
            assert document[key] == source[key], key
        # The newly created sticky also receives its own script object name.
        names = source["scriptObjects"]
        result = document["scriptObjects"]
        assert names["ids"].items() <= result["ids"].items()
        assert set(result["ids"]) - set(names["ids"]) == {edited[-1]["id"]}
        assert names["last"].items() <= result["last"].items()
    page.locator("#desktop-file").click()
    page.locator('[data-workbench-command="project-new"]').click()
    expect(page.locator("#empty-board-hint")).to_be_visible()
    load({"name": "reopen.mgcanvas", "mimeType": "application/octet-stream", "buffer": raw})
    assert objects(page) == edited
    print("Reopened", filename, "with all", len(edited), "objects")


def compare_editor(browser, desktop, fixture):
    # Use the actual CLI artifact in a disconnected context and compare the same board.
    with TemporaryDirectory() as folder, browser.new_context(
            viewport=desktop.viewport_size, offline=True, locale="zh-CN", reduced_motion="reduce") as context:
        target = Path(folder) / "board.html"
        subprocess.run(["node", "scripts/mgcanvas.mjs", "preview", "--file", str(fixture),
                        "--out", str(target)], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        web = context.new_page()
        errors = []
        web.on("pageerror", lambda error: errors.append(str(error)))
        web.goto(target.as_uri())
        expect(web.locator(".mc-widget").first).to_be_visible()
        expect(web.locator(".desktop-file-name")).to_have_text(fixture.stem)
        expect(web.locator(".desktop-window-controls, #desktop-share")).to_have_count(0)
        for mode in ("lite", "pro"):
            if mode == "pro":
                for page in (web, desktop):
                    change(page, mode)
            assert chrome(web, mode) == chrome(desktop, mode)
            for selector in ("#viewport", "#main-tools", "#desktop-file", "#desktop-export", "#zoom-reset"):
                assert web.locator(selector).bounding_box() == desktop.locator(selector).bounding_box(), selector
            assert web.locator("#main-tools button:visible").all_text_contents() == desktop.locator("#main-tools button:visible").all_text_contents()
            assert objects(web) == objects(desktop)
            expect(web.locator("#zoom-read")).to_have_text(desktop.locator("#zoom-read").inner_text())
        web.locator("#customize-dock").click()
        expect(web.locator("#layout-editor")).to_be_visible()
        assert not errors, errors


def check_desktop_board(browser, context, url):
    # Exercise the actual desktop open and save wire format with a control board.
    page = context.new_page()
    page.goto(url.replace("project-blank-modes", "project-open-modes"))
    fixture = ROOT / "docs/fixtures/Counter-10.mgcanvas"
    data = fixture.read_bytes()
    encoded = "MG-CANVAS-ZIP/1\n" + base64.b64encode(data).decode()
    loaded = page.evaluate("args => desktopTest(['open', args])", {
        "fileName": fixture.name, "fileId": "counter-mode", "encoded": encoded})
    assert loaded["ok"], loaded
    check_lite(page)
    expect(page.locator(".mc-widget").first).to_be_visible()
    compare_editor(browser, page, fixture)
    change(page, "lite")
    snapshot = page.evaluate("desktopTest(['snapshot', {}])")
    assert project_payload(snapshot["encoded"])["document"] == project_payload(data)["document"]
    page.close()


def check_canvas_sizes(playwright):
    # A mouse can be primary on a laptop whose touchscreen remains available.
    # has_touch=True alone would emulate only the tablet case.
    for mode in ("mouse", "hybrid", "touch"):
        hybrid, touch = mode == "hybrid", mode == "touch"
        args = ["--blink-settings=availablePointerTypes=6,primaryPointerType=4"] if hybrid else []
        with playwright.chromium.launch(channel="chrome", args=args) as browser, professional_context(
                browser, has_touch=touch, reduced_motion="reduce", offline=True) as context:
            if mode == "mouse":
                context.add_init_script("""localStorage.setItem("mg-canvas:shortcuts:v1", '{"board-find":[]}')""")
            page = context.new_page()
            page.goto(checks.preview_file().as_uri())
            bar = page.locator("#canvas-navigation")
            expect(bar).to_be_visible()
            assert page.evaluate("matchMedia('(any-pointer:coarse)').matches") == (touch or hybrid)
            assert page.evaluate("matchMedia('(pointer:fine)').matches") == (not touch)
            if mode == "mouse":
                page.locator("#tool-mind").click()
                page.locator("#canvas").click(position={"x": 480, "y": 320})
                topic = page.get_by_role("textbox", name="脑图主题内容")
                topic.fill("查找常驻")
                topic.press("Enter")
                expect(page.locator(".mind-view-switch")).to_be_visible()
            for width, height in ((1024, 768), (880, 768), (879, 768), (721, 768), (720, 768), (844, 390),
                                  (481, 720), (480, 720), (441, 720), (440, 720), (390, 844), (320, 700),
                                  (280, 640), (1024, 768)):
                page.set_viewport_size({"width": width, "height": height})
                size, dock_height, bar_width = (38, 56, 177)
                if touch:
                    size, dock_height, bar_width = (30, 46, 169) if width <= 720 or height <= 500 else (34, 50, 173)
                checks.check_tool_spacing(page)
                if hybrid or touch:
                    check_canvas_targets(page, size)
                expect(page.locator("#board-find")).to_be_visible(visible=not hybrid)
                expect(page.locator("#main-tools")).to_have_css("height", f"{dock_height}px")
                expect(bar).to_have_css("height", f"{size}px")
                assert bar.bounding_box()["width"] <= bar_width
            if hybrid:
                page.keyboard.press("Control+f")
            else:
                page.locator("#board-find").click()
            expect(page.locator("#board-find")).to_be_visible()
            expect(page.locator("#board-search-input")).to_be_visible()
            expect(bar).to_have_css("height", f"{size}px")
            page.keyboard.press("Escape")
            page.locator("#zoom-reset").click()
            page.locator("#zoom-in").click()
            expect(page.locator("#zoom-read")).to_have_text("125%")


def run(browser, desktop):
    errors = []
    with browser.new_context(viewport={"width": 1200, "height": 760}, locale="zh-CN", offline=not desktop,
                             reduced_motion="reduce", accept_downloads=True) as context:
        if desktop:
            handler, url = checks.desktop_route()
            context.route("**/*", handler)
            checks.install_windows_bridge(context)
            url += "?window=project-blank-modes"
        else:
            url = checks.preview_file().as_uri()
            context.add_init_script(clipboard.HOOK)
        page = context.new_page()
        page.set_default_timeout(5000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("dialog", lambda dialog: dialog.accept())
        page.goto(url)
        try:
            check_switch(page, desktop)
            check_drawing(page)
            if desktop:
                check_desktop_board(browser, context, url)
            else:
                check_offline_files(page)
                for filename in ("Canvas-Gantt.mgcanvas", "Counter-10.mgcanvas"):
                    mixed_board(page, filename)
            change(page, "pro")
            peer = context.new_page()
            peer.goto(url)
            expect(peer.locator("#workspace")).to_have_attribute("data-mode", "pro")
            change(page, "lite")
            expect(peer.locator("#workspace")).to_have_attribute("data-mode", "pro")
            peer.reload()
            check_lite(peer)
            assert not errors, errors
        except Exception:
            print("Page errors", errors)
            page.screenshot(path=SHOTS / "failure.png")
            raise


if __name__ == "__main__":
    import sys
    SHOTS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        if "--desktop" not in sys.argv:
            check_canvas_sizes(playwright)
            check_bottom_bar(browser)
            check_dock_interactions(browser)
            check_dock_styles(browser)
            check_sounds(browser)
            check_ink_sounds(browser)
        run(browser, "--desktop" in sys.argv)
        browser.close()
    print("Verified Lite and Pro controls, history, settings and window preferences.")
