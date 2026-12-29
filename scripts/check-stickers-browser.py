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
    arrow = page.locator("#table-picker")
    (arrow if arrow.is_visible() else page.locator("#tool-table")).click()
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
    expect(menu.locator("button > span")).to_have_text(["表格", "甘特图", "日历", "待办清单", "计算卡片", "计时器", "夯和拉", "贴画"])
    expect(toolbox).to_have_attribute("aria-expanded", "true")
    toolbox.click()
    expect(menu).to_be_hidden()
    panel = pick(page)
    expect(page.locator("#tool-stickers")).to_have_attribute("aria-expanded", "true")
    expect(page.locator("#tool-select")).to_have_attribute("aria-pressed", "true")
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
    expect(panel).to_be_visible()
    expect(panel.locator(".st-card[aria-pressed=true]")).to_have_count(0)
    history_action(page, "undo")
    images(page, 0)
    history_action(page, "redo")
    images(page, 1)
    page.mouse.click(240, 250, button="right")
    open_menu_group(page, "复制与导出")
    with page.expect_download() as svg:
        page.get_by_role("menuitem", name="导出为 SVG…", exact=True).click()
    assert "data:image/svg+xml" in svg.value.path().read_text(encoding="utf-8")
    expect(panel).to_be_visible()
    button(panel, "最近").click()
    expect(cards).to_have_count(1)
    button(panel, "办公").click()
    expect(cards).to_have_count(8)
    panel.get_by_label("带文字").uncheck()
    expect(cards.first.locator("span")).to_have_text("收到")
    panel.get_by_label("带文字").check()
    expect(cards.first.locator("span")).to_have_count(0)
    expect(panel.get_by_role("switch")).to_have_count(0)
    button(panel, "已完成").click()
    expect(toolbox).to_have_attribute("aria-pressed", "true")
    expect(button(panel, "已完成")).to_have_attribute("aria-pressed", "true")
    page.mouse.click(480, 250)
    images(page, 2)
    expect(button(panel, "已完成")).to_have_attribute("aria-pressed", "false")
    expect(page.locator("#tool-select")).to_have_attribute("aria-pressed", "true")
    page.mouse.click(760, 410)
    button(panel, "已完成").click()
    page.mouse.click(660, 250)
    _, a, b = images(page, 3)
    assert a["assetId"] == b["assetId"] and a["at"] != b["at"]
    expect(button(panel, "已完成")).to_have_attribute("aria-pressed", "false")
    button(panel, "已完成").click()
    button(panel, "收到").click()
    expect(button(panel, "已完成")).to_have_attribute("aria-pressed", "false")
    expect(button(panel, "收到")).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("Escape")
    expect(panel.locator(".st-card[aria-pressed=true]")).to_have_count(0)
    expect(panel).to_be_visible()
    button(panel, "学习").click()
    expect(cards).to_have_count(8)
    panel.get_by_role("searchbox").fill("荧光笔")
    expect(cards).to_have_count(1)
    button(panel, "划重点").click()
    page.mouse.click(840, 250)
    images(page, 4)
    expect(panel.get_by_role("searchbox")).to_have_value("荧光笔")
    expect(button(panel, "划重点")).to_have_attribute("aria-pressed", "false")
    panel.get_by_role("searchbox").press("Escape")
    expect(panel.get_by_role("searchbox")).to_have_value("")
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
    page.mouse.click(480, 440)
    original = images(page, 5)[-1]
    assert original["width"] == 144 and original["height"] == 90
    expect(panel).to_be_visible()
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
    page.mouse.click(660, 440)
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


def check_window(page):
    panel = pick(page)
    grip = panel.locator("h2")
    initial = panel.bounding_box()

    def drag(dx, dy, cancel=False):
        rect = grip.bounding_box()
        x, y = rect["x"] + 25, rect["y"] + 16
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx, y + dy, steps=6)
        if cancel:
            page.keyboard.press("Escape")
        page.mouse.up()

    page.mouse.click(640, 330)
    page.locator("#tool-hand").click()
    page.locator("#zoom-in").click()
    page.locator("#tool-select").click()
    assert panel.bounding_box() == initial
    drag(60, -110, cancel=True)
    assert panel.bounding_box() == initial
    drag(60, -110)
    moved = panel.bounding_box()
    assert moved["x"] == initial["x"] + 60 and moved["y"] == initial["y"] - 110
    button(panel, "固定贴画窗").click()
    expect(button(panel, "解除固定")).to_have_attribute("aria-pressed", "true")
    drag(150, 80)
    assert panel.bounding_box() == moved
    button(panel, "办公").click()
    album = panel.bounding_box()
    assert (album["x"], album["y"]) == (moved["x"], moved["y"])
    button(panel, "已完成").click()
    page.locator("#tool-ink").click()
    expect(page.locator("#tool-ink")).to_have_attribute("aria-pressed", "true")
    expect(button(panel, "已完成")).to_have_attribute("aria-pressed", "false")
    # Reusing a pinned panel leaves the other tool and never stamps in parallel with it.
    button(panel, "收到").click()
    expect(page.locator("#tool-ink")).to_have_attribute("aria-pressed", "false")
    page.mouse.click(570, 295)
    expect(button(panel, "收到")).to_have_attribute("aria-pressed", "false")
    button(panel, "已完成").click()
    page.mouse.click(758, 295)
    a, b = images(page, 2)
    assert a["assetId"] != b["assetId"]
    expect(panel.locator(".st-card[aria-pressed=true]")).to_have_count(0)
    assert panel.bounding_box() == album
    page.screenshot(path=OUT / "pinned.png")
    button(panel, "已完成").click()
    button(panel, "收起贴画窗").click()
    expect(panel.locator(".st-grid")).to_be_hidden()
    assert panel.bounding_box()["height"] < 80
    button(panel, "取消放置").click()
    page.keyboard.press("Escape")
    button(panel, "展开贴画窗").click()
    expect(button(panel, "办公")).to_have_attribute("aria-pressed", "true")
    page.set_viewport_size({"width": 390, "height": 540})
    expect(panel).to_be_in_viewport(ratio=1)
    expect(button(panel, "关闭")).to_be_in_viewport(ratio=1)
    page.set_viewport_size({"width": 924, "height": 779})
    page.wait_for_function("x=>document.querySelector('#sticker-picker').offsetLeft===x", arg=moved["x"])
    assert panel.bounding_box() == album
    # A board switch disarms a pending sticker, even when the window stays pinned.
    button(panel, "收到").click()
    page.locator("#project-picker").set_input_files({"name": "空白.mgcanvas", "mimeType": "application/octet-stream",
        "buffer": json.dumps({"format": "mg-canvas.project", "version": 3, "id": "next", "objects": []}).encode()})
    images(page, 0)
    expect(button(panel, "收到")).to_have_attribute("aria-pressed", "false")
    button(panel, "关闭").click()
    expect(panel).to_have_count(0)
    expect(page.locator("#canvas")).to_be_focused()
    page.reload()
    expect(panel).to_have_count(0)
    pick(page)
    assert panel.bounding_box() == album
    button(panel, "解除固定").click()
    assert panel.bounding_box() == album
    grip.press("ArrowRight")
    assert panel.bounding_box()["x"] == moved["x"] + 10
    grip.dblclick()
    button(panel, "表情").click()
    assert panel.bounding_box() == initial
    page.locator("#tool-sticky").click()
    expect(panel).to_have_count(0)
    pick(page)
    expect(button(panel, "固定贴画窗")).to_have_attribute("aria-pressed", "false")
    page.mouse.click(660, 330)
    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)
    # A larger category scrolls in place even if a short result was pinned near the bottom.
    pick(page)
    panel.get_by_role("searchbox").fill("五角星")
    drag(105, 140)
    button(panel, "固定贴画窗").click()
    top = grip.bounding_box()["y"]
    panel.get_by_role("searchbox").press("Escape")
    expect(panel.locator(".st-card")).to_have_count(12)
    assert grip.bounding_box()["y"] == top
    assert panel.locator(".st-grid").evaluate("grid=>grid.scrollHeight>grid.clientHeight")
    expect(panel).to_be_in_viewport(ratio=1)
    button(panel, "关闭").click()


def verify(browser):
    errors = []
    with professional_context(browser, viewport={"width": 924, "height": 779}) as context:
        page = start(context, errors)
        set_workspace_theme(page, "light")
        check_window(page)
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
        for key, target in (("ArrowRight", "tool-gantt"), ("ArrowRight", "tool-calendar"),
                            ("ArrowDown", "tool-todo"), ("ArrowRight", "tool-calculator"),
                            ("ArrowRight", "tool-timer"), ("ArrowRight", "tool-tier")):
            page.keyboard.press(key)
            expect(page.locator("#" + target)).to_be_focused()
        page.keyboard.press("ArrowRight")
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
        grip = panel.locator("h2").bounding_box()
        touch = context.new_cdp_session(page)
        for end in ("touchCancel", "touchEnd"):
            for action, dy in (("touchStart", 0), ("touchMove", -90), (end, None)):
                points = [] if dy is None else [{"x": grip["x"]+22, "y": grip["y"]+22+dy}]
                touch.send("Input.dispatchTouchEvent", {"type": action, "touchPoints": points})
            delta = panel.locator("h2").bounding_box()["y"] - grip["y"]
            assert abs(delta - (0 if end == "touchCancel" else -90)) < 1
        panel.locator("h2").press("Home")
        button(panel, "学习").tap()
        button(panel, "划重点").tap()
        page.touchscreen.tap(195, 350)
        images(page, 1)
        expect(button(panel, "划重点")).to_have_attribute("aria-pressed", "false")
        expect(panel).to_be_visible()
        button(panel, "固定贴画窗").tap()
        page.locator("#tool-ink").tap()
        expect(panel).to_be_visible()
        button(panel, "划重点").tap()
        page.touchscreen.tap(195, 200)
        images(page, 2)
        button(panel, "关闭").tap()
        page.locator("#canvas").press("Control+z")
        images(page, 1)
        page.keyboard.press("Control+z")
        images(page, 0)
    assert not errors, errors
    print("Sticker picker, keyboard, touch, uploads, groups, project, PNG, SVG and offline HTML passed.")


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as playwright:
        verify(playwright.chromium.launch(channel="chrome", headless=True))
