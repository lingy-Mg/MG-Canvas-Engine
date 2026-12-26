"""Exercise the shipped sticker picker, private library and portable images in Chrome."""

import base64
import json
import re
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import export_action, history_action, open_menu_group, professional_context, set_workspace_theme

ROOT = Path(__file__).resolve().parents[1]
URL = (ROOT / "dist/Canvas-M5BE-Preview.html").as_uri()
OUT = ROOT / "dist/qa/stickers"


def fixture(key, name):
    data = (ROOT / "tests/fixtures/images.ts").read_text(encoding="utf-8")
    value = re.search(r'export const ' + key + r'="([^"]+)"', data)[1]
    return {"name": name, "mimeType": "image/" + key, "buffer": base64.b64decode(value)}


def start(context, errors, data=None):
    page = context.new_page()
    page.set_default_timeout(6000)
    page.on("dialog", lambda d: d.accept())
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(URL)
    if data is None:
        data = json.dumps({"format": "mg-canvas.project", "version": 3, "id": "stickers", "objects": []}).encode()
    page.locator("#project-picker").set_input_files({
        "name": "周末读书会.mgcanvas", "mimeType": "application/octet-stream", "buffer": data})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    return page


def pick(page):
    page.locator("#table-picker").click()
    page.locator("#table-options #tool-stickers").click()
    expect(page.locator("#table-options")).to_be_hidden()
    expect(page.locator("#shape-palette")).to_be_hidden()
    panel = page.locator("#sticker-picker")
    expect(panel).to_be_visible()
    return panel


def images(page, count):
    return page.evaluate("""async count => {
        const start = performance.now();
        while (true) {
            const data = (await mgCanvasTools.callTool('canvas_read',{kind:'image',detail:'full'})).structuredContent;
            if (data.objects?.length === count) return data.objects.map(x=>x.object);
            if (performance.now() - start > 5000) throw Error(JSON.stringify(data).slice(0, 500));
            await new Promise(requestAnimationFrame);
        }
    }""", count)


def button(root, name):
    return root.get_by_role("button", name=name, exact=True)


def check_stamps(page):
    page.locator("#tool-shapes").click()
    expect(page.locator("#shape-palette #shape-stickers")).to_have_count(0)
    page.locator("#shape-decision").click()
    expect(page.locator("#shape-decision")).to_have_attribute("aria-pressed", "true")
    toolbox = page.locator("#tool-table")
    expect(toolbox).to_have_accessible_name("工具箱")
    toolbox.click()
    menu = page.locator("#table-options")
    expect(menu).to_be_in_viewport(ratio=1)
    expect(menu.locator("strong")).to_have_text(["表格", "甘特图", "日历", "计算卡片", "计时器", "贴画"])
    expect(toolbox).to_have_attribute("aria-expanded", "true")
    toolbox.click()
    expect(menu).to_be_hidden()
    panel = pick(page)
    expect(toolbox).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#tool-shapes")).to_have_attribute("aria-pressed", "false")
    cards = panel.locator(".st-card")
    expect(cards).to_have_count(12)
    button(panel, "五角星").click(button="right")
    button(page.locator(".sticker-prompt"), "收藏").click()
    expect(panel.locator(".st-fav")).to_have_count(1)
    box = button(panel, "五角星").bounding_box()
    page.mouse.move(box["x"] + 35, box["y"] + 35)
    page.mouse.down()
    page.mouse.move(240, 250, steps=8)
    expect(page.locator(".sticker-preview")).to_be_visible()
    page.mouse.up()
    star, = images(page, 1)
    assert star["shadow"] is False and star["width"] == 144
    history_action(page, "undo")
    images(page, 0)
    history_action(page, "redo")
    images(page, 1)
    page.mouse.click(240, 250, button="right")
    open_menu_group(page, "复制与导出")
    with page.expect_download() as svg:
        page.get_by_role("menuitem", name="导出为 SVG…", exact=True).click()
    assert "data:image/svg+xml" in svg.value.path().read_text(encoding="utf-8")
    pick(page)
    button(panel, "最近").click()
    expect(cards).to_have_count(1)
    button(panel, "办公").click()
    expect(cards).to_have_count(8)
    panel.get_by_label("带文字").uncheck()
    expect(cards.first.locator("span")).to_have_text("收到")
    panel.get_by_label("带文字").check()
    expect(cards.first.locator("span")).to_have_count(0)
    panel.locator(".st-switch").click()
    button(panel, "已完成").click()
    page.mouse.click(420, 250)
    page.mouse.click(600, 250)
    _, a, b = images(page, 3)
    assert a["assetId"] == b["assetId"] and a["at"] != b["at"]
    page.keyboard.press("Escape")
    expect(page.locator(".sticker-armed")).to_have_count(0)
    pick(page)
    button(panel, "学习").click()
    expect(cards).to_have_count(8)
    panel.get_by_role("searchbox").fill("荧光笔")
    expect(cards).to_have_count(1)
    button(panel, "划重点").click()
    page.mouse.click(240, 440)
    images(page, 4)
    pick(page)
    button(panel, "办公").click()
    panel.locator("img").first.evaluate("img=>img.decode()")
    page.screenshot(path=OUT / "office.png")


def check_library(page):
    panel = page.locator("#sticker-picker")
    prompt = page.locator(".sticker-prompt")
    dialog = page.locator(".sticker-upload")
    manager = page.locator(".sticker-manager")
    button(panel, "上传").click()
    button(dialog, "新建分组").click()
    prompt.locator("input").fill("取消后不应保存")
    prompt.locator("input").press("Enter")
    button(dialog, "取消").click()
    button(panel, "上传").click()
    expect(dialog.locator("select option")).to_have_count(1)
    png = fixture("png", "认领阅读.png")
    dialog.locator("input[type=file]").set_input_files([png, fixture("jpeg", "摘录.jpg"), png,
        {"name": "无效.png", "mimeType": "image/png", "buffer": b"bad"}])
    expect(dialog.locator(".st-file")).to_have_count(4)
    expect(dialog.get_by_text("将复用相同图片")).to_be_visible()
    expect(dialog.locator(".st-file .st-error")).to_be_visible()
    dialog.locator(".st-file input").first.fill("我来读")
    button(dialog, "新建分组").click()
    prompt.locator("input").fill("读书会")
    prompt.locator("input").press("Enter")
    expect(prompt).to_have_count(0)
    button(dialog, "添加 2 张").click()
    expect(panel.locator(".st-card")).to_have_count(2)
    button(panel, "我来读").click()
    page.mouse.click(420, 440)
    original = images(page, 5)[-1]
    assert original["width"] == 144 and original["height"] == 90
    pick(page)
    button(panel, "管理").click()
    expect(manager.locator(".st-pick")).to_have_count(2)
    button(manager, "重命名分组").click()
    prompt.locator("input").fill("每周阅读")
    button(prompt, "确定").click()
    expect(manager.locator(".st-contents strong")).to_have_text("每周阅读")
    manager.locator(".st-pick").first.click()
    button(manager, "更多操作").click()
    page.keyboard.press("Escape")
    expect(prompt).to_have_count(0)
    expect(manager).to_be_visible()
    button(manager, "更多操作").click()
    button(prompt, "重命名").click()
    prompt.locator("input").fill("领读")
    button(prompt, "确定").click()
    entry = manager.locator(".st-pick").filter(has_text="领读")
    entry.click()
    button(manager, "更多操作").click()
    button(prompt, "替换贴画").click()
    dialog.locator("input[type=file]").set_input_files(fixture("webp", "新图片.webp"))
    button(dialog, "替换").click()
    expect(dialog).to_have_count(0)
    entry.click()
    button(manager, "加入分组").click()
    button(prompt, "新建分组").click()
    prompt.locator("input").fill("主持人")
    button(prompt, "确定").click()
    expect(manager.locator(".st-contents strong")).to_have_text("主持人")
    expect(entry).to_have_count(1)
    manager.locator("aside>button").first.click()
    expect(manager.locator(".st-pick")).to_have_count(28)
    manager.locator(".st-pick").first.drag_to(manager.locator(".st-folder").last)
    expect(manager.locator(".st-contents strong")).to_have_text("主持人")
    expect(manager.locator(".st-pick")).to_have_count(2)
    entry.drag_to(manager.locator(".st-pick").last)
    expect(manager.locator(".st-pick").last).to_contain_text("领读")
    manager.get_by_label("全选", exact=True).check()
    button(manager, "移动到").click()
    button(prompt, "每周阅读").click()
    expect(manager.locator(".st-pick")).to_have_count(3)
    entry.click()
    page.screenshot(path=OUT / "manager.png")
    button(manager, "移出本组").click()
    expect(manager.locator(".st-pick")).to_have_count(2)
    button(manager, "完成").click()
    panel.get_by_role("searchbox").fill("每周阅读")
    expect(panel.locator(".st-card")).to_have_count(2)
    panel.get_by_role("searchbox").fill("领读")
    button(panel, "领读").click()
    page.mouse.click(600, 440)
    assert images(page, 6)[-1]["assetId"] != original["assetId"]
    page.reload()
    pick(page)
    expect(button(panel, "我的")).to_have_attribute("aria-pressed", "true")
    expect(panel.locator("select option:checked")).to_have_text("每周阅读")
    expect(panel.locator(".st-card")).to_have_count(2)
    button(panel, "管理").click()
    button(manager, "每周阅读 · 更多").click()
    button(prompt, "删除分组").click()
    button(prompt, "删除").click()
    expect(manager.locator(".st-folder")).to_have_count(1)
    expect(manager.locator(".st-pick")).to_have_count(2)
    entry.click()
    button(manager, "加入分组").click()
    button(prompt, "主持人").click()
    entry.click()
    button(manager, "更多操作").click()
    expect(button(prompt, "删除贴画")).to_have_count(0)
    page.keyboard.press("Escape")
    manager.locator("aside>button").nth(1).click()
    entry.click()
    button(manager, "更多操作").click()
    button(prompt, "删除贴画").click()
    expect(prompt).to_contain_text("主持人")
    button(prompt, "删除").click()
    expect(manager.locator(".st-pick")).to_have_count(1)
    button(manager, "完成").click()
    page.keyboard.press("Escape")
    return images(page, 6)


def verify(browser):
    errors = []
    with professional_context(browser, viewport={"width": 1440, "height": 900}, color_scheme="light") as context:
        page = start(context, errors)
        set_workspace_theme(page, "light")
        check_stamps(page)
        expected = check_library(page)
        with page.expect_download() as download:
            export_action(page, "project-export").click()
        project = download.value.path().read_bytes()
    with professional_context(browser, viewport={"width": 1440, "height": 900}, color_scheme="dark") as context:
        page = start(context, errors, project)
        assert images(page, 6) == expected
        panel = pick(page)
        button(panel, "我的").click()
        expect(panel.locator(".st-card")).to_have_count(0)
        button(panel, "学习").click()
        page.screenshot(path=OUT / "study-dark.png")
        page.keyboard.press("Escape")
        export_action(page, "project-export-png").click()
        dialog = page.get_by_role("dialog", name="导出画板为 PNG")
        dialog.get_by_role("combobox", name="导出倍率").select_option("1")
        with page.expect_download() as png:
            button(dialog, "导出…").click()
        assert png.value.path().read_bytes().startswith(b"\x89PNG")
        png.value.save_as(OUT / "export.png")
        with page.expect_download() as html:
            export_action(page, "project-export-html").click()
        html.value.save_as(OUT / "readonly.html")
    with browser.new_context(offline=True) as viewer:
        page = viewer.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto((OUT / "readonly.html").as_uri())
        expect(page.locator("#board")).to_be_visible()
        expect(button(page, "适配画布")).to_be_enabled()
        page.screenshot(path=OUT / "readonly.png")
    with professional_context(browser, viewport={"width":390,"height":780}) as context:
        page = start(context, errors)
        page.locator("#toggle-creation").click()
        page.locator("#tool-table").press("Enter")
        expect(page.locator("#place-table")).to_be_focused()
        page.keyboard.press("ArrowRight")
        page.keyboard.press("ArrowRight")
        page.keyboard.press("ArrowDown")
        expect(page.locator("#tool-stickers")).to_be_focused()
        expect(page.locator("#tool-stickers")).to_be_in_viewport(ratio=1)
        page.keyboard.press("Enter")
        expect(page.locator("#sticker-picker")).to_be_in_viewport(ratio=1)
        expect(page.locator(".st-tabs [aria-pressed=true]")).to_be_focused()
        page.keyboard.press("Escape")
        expect(page.locator("#sticker-picker")).to_have_count(0)
    with browser.new_context(locale="zh-CN", has_touch=True, viewport={"width":390,"height":844}, color_scheme="light") as context:
        page = start(context, errors)
        expect(page.locator("#workspace")).to_have_attribute("data-mode", "lite")
        page.locator("#tool-shapes").tap()
        page.locator("#shape-stickers").tap()
        panel = page.locator("#sticker-picker")
        expect(panel).to_be_in_viewport(ratio=1)
        page.screenshot(path=OUT / "touch.png")
        button(panel, "学习").tap()
        button(panel, "划重点").tap()
        page.touchscreen.tap(195, 350)
        images(page, 1)
        page.keyboard.press("Control+z")
        images(page, 0)
    assert not errors, errors
    print("Sticker picker, keyboard, touch, uploads, groups, project, PNG, SVG and offline HTML passed.")


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as playwright:
        verify(playwright.chromium.launch(channel="chrome", headless=True))
