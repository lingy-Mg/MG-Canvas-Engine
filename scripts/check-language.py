"""Exercise the built editor in Chrome, both over HTTP and as an offline file."""
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import history_action, professional_context
from workspace_preview import DIST, serve


def read(page):
    return page.evaluate("""async () =>
        (await mgCanvasTools.callTool("canvas_read", {detail:"full"})).structuredContent""")


def settings(page):
    page.locator("#desktop-settings-open").click()
    select = page.locator("#workspace-language")
    expect(select).to_be_visible()
    assert select.locator("option").all_text_contents() == ["简体中文", "English"]
    return select


def switch(page, language):
    select = settings(page)
    select.click()
    expect(select.locator("option:checked")).to_be_visible()
    assert select.evaluate("""el => {
        const menu = getComputedStyle(el, '::picker(select)');
        const selected = getComputedStyle(el.selectedOptions[0]);
        return menu.appearance === 'base-select' && getComputedStyle(el, '::picker-icon').display === 'none'
            && menu.backgroundColor === getComputedStyle(el.closest('dialog')).backgroundColor
            && selected.backgroundColor !== menu.backgroundColor && selected.fontWeight === '600';
    }""")
    select.locator(f'option[value="{language}"]').click()
    expect(page.locator("html")).to_have_attribute("lang", language)
    expect(page.locator("#workspace-language")).to_have_value(language)
    labels = ("Inline note", "Floating card") if language == "en" else ("无框旁注", "悬浮卡片")
    for mode, label in zip(("margin", "card"), labels):
        expect(page.locator("#note-style-" + mode)).to_have_accessible_name(label)
    page.locator("#desktop-settings .settings-close button").click()


def check(browser, url):
    with professional_context(browser, viewport={"width": 1440, "height": 900}) as context:
        page = context.new_page()
        errors, requests = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda req: requests.append(urlsplit(req.url).path))
        page.add_init_script("""{
          const read = Storage.prototype.getItem;
          window.langReads = 0;
          Storage.prototype.getItem = function(key) {
            if (key === "mg-canvas:workspace-language") window.langReads++;
            return read.call(this, key);
          };
          const first = new MutationObserver(() => {
            const button = document.querySelector("#tool-shapes");
            if (button) {
              window.firstTool = button.textContent;
              first.disconnect();
            }
          });
          first.observe(document, {childList: true, subtree: true});
        }""")
        page.goto(url)
        expect(page.locator("#tool-shapes")).to_contain_text("图形")
        page.wait_for_function("typeof window.mgCanvasTools?.callTool === 'function'")
        offline = url.startswith("file:")
        if offline:
            page.locator(".desktop-file-name").click()
            page.locator("#desktop-filename").fill("语言测试")
            page.locator("#desktop-filename").press("Enter")
            expect(page.locator("#project-title")).to_have_text("语言测试")
            page.locator("#tool-shapes").click()
            page.mouse.click(267, 500)
            page.keyboard.insert_text("测试")
            page.keyboard.press("Enter")
            page.locator("#tool-select").click()
        initial = read(page)
        title = page.locator("#project-title").inner_text()
        # Modify one shape so that losing the active editor would be observable.
        page.mouse.move(267, 500)
        page.mouse.down()
        page.mouse.move(342, 525, steps=8)
        page.mouse.up()
        moved = read(page)
        assert moved["canUndo"] and moved["selection"]["ids"] and moved["objects"] != initial["objects"]
        assert "/english.js" not in requests
        switch(page, "en")
        expect(page.locator("#tool-shapes")).to_contain_text("Shapes")
        expect(page.locator("#tool-mind")).to_contain_text("Mind map")
        page.locator("#tool-mind").hover()
        expect(page.locator("#dock-hint strong")).to_have_text("Mind map")
        expect(page.locator("#dock-hint kbd")).to_have_text("M")
        page.mouse.move(1, 1)
        expect(page.locator("#project-title")).to_have_text(title)
        after = read(page)
        for key in ["revision", "objects", "selection", "canUndo", "canRedo"]:
            assert after[key] == moved[key], key
        # Toolbar occlusions can grow with longer labels. The camera must stay put.
        for key in ["bounds", "offset", "zoom"]:
            assert after["viewport"][key] == moved["viewport"][key], key
        history_action(page, "undo")
        assert read(page)["objects"] == initial["objects"]
        history_action(page, "redo")
        assert read(page)["objects"] == moved["objects"]
        history_action(page, "undo")
        page.keyboard.press("Escape")
        page.locator("#tool-interactions").click()
        drawer = page.locator("#component-drawer")
        expect(drawer).to_contain_text("Checkbox")
        expect(drawer.get_by_role("button",name="Prototyping",exact=True)).to_be_visible()
        expect(drawer.get_by_role("button",name="Free polygon",exact=True)).to_have_count(1)
        expect(drawer.locator(".mc-control-entry").first).to_have_text("Browser frame")
        search = drawer.locator("input[type=search]:visible")
        search.fill("checkbox")
        expect(drawer.locator(".mc-control-entry:visible").first).to_be_visible()
        switch(page, "zh-CN")
        expect(page.locator("#tool-mind")).to_contain_text("脑图")
        expect(drawer).to_be_visible()
        expect(search).to_have_value("checkbox")
        expect(drawer).to_contain_text("复选")
        expect(drawer.get_by_role("button",name="原型设计",exact=True)).to_be_visible()
        expect(drawer.locator(".mc-prototype[data-prototype=任意多边形]")).to_have_attribute("aria-label","任意多边形")
        expect(drawer.locator(".mc-close")).to_have_accessible_name("关闭")
        switch(page, "en")
        expect(drawer.locator(".mc-close")).to_have_accessible_name("Close")
        assert drawer.locator("header").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        drawer.locator(".mc-close").click()
        assert "/english.js" not in requests
        assert page.evaluate("window.langReads") == 1
        page.reload()
        expect(page.locator("#tool-shapes")).to_contain_text("Shapes")
        assert "Shapes" in page.evaluate("window.firstTool")
        assert page.evaluate("window.langReads") == 1
        assert not any(url.endswith("/english.js") for url in requests)
        # The three strips keep their anchors, then mount once in the live locale.
        expect(page.locator("#ink-pen, #connect-snap, #paper-transparent")).to_have_count(0)
        page.locator("#tool-ink").click()
        width = page.locator("#ink-width")
        expect(width).to_have_accessible_name("Stroke width")
        width.press("ArrowRight")
        expect(width).to_have_value("5")
        page.locator("#tool-connect").click()
        expect(page.locator("#connect-snap")).to_contain_text("Snap")
        page.locator("#tool-sticky").click()
        expect(page.locator("#paper-transparent")).to_have_accessible_name("No fill")
        switch(page, "zh-CN")
        expect(page.locator("#paper-transparent")).to_have_attribute("title", "无底色")
        page.locator("#tool-ink").click()
        expect(width).to_have_accessible_name("笔触粗细")
        expect(width).to_have_value("5")
        switch(page, "en")
        page.set_viewport_size({"width": 390, "height": 800})
        select = settings(page)
        expect(select).to_have_value("en")
        assert page.locator(".settings-content").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        select.click()
        expect(select.locator('option[value="zh-CN"]')).to_be_in_viewport(ratio=1)
        select.locator('option[value="zh-CN"]').click()
        expect(page.locator("html")).to_have_attribute("lang", "zh-CN")
        assert not errors, errors


def main():
    with serve(DIST / "app", entry="/") as url, sync_playwright() as pw:
        with pw.chromium.launch(channel="chrome", headless=True) as browser:
            check(browser, url)
            check(browser, (DIST / "Canvas-M5BE-Preview.html").as_uri())
    print("Chrome verified single-pass bilingual startup, live switching, history and narrow settings over HTTP and offline.")


if __name__ == "__main__":
    main()
