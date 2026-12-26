"""Check region annotation interactions against the built workspace."""
import argparse
import json
from pathlib import Path

from project_test_utils import project_payload
from playwright.sync_api import expect, sync_playwright

from ai.render_png import local_browser
from workspace_browser_controls import open_header_disclosure, set_workspace_theme


def check(page, context, preview, screenshots):
    url = "http://127.0.0.1/section-regression.html"
    context.route(url, lambda route: route.fulfill(path=preview, content_type="text/html; charset=utf-8"))
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    page.set_default_timeout(6500)
    driver = context.new_cdp_session(page)
    canvas = page.locator("#canvas")
    tool = page.locator("#tool-section")
    ghost = page.locator("#placement-preview")
    title = page.get_by_role("textbox", name="区域标题")
    description = page.get_by_role("textbox", name="用途说明")

    def open_board(doc):
        page.locator("#project-picker").set_input_files(
            {"name": "section-check.mgcanvas", "mimeType": "application/json",
             "buffer": json.dumps(doc, ensure_ascii=False).encode()})
        expect(page.locator("#status")).to_contain_text("项目已打开")

    def export_board():
        with page.expect_download() as pending:
            open_header_disclosure(page, "file-history")
            page.locator("#project-export").click()
        return project_payload(Path(pending.value.path()).read_bytes())["document"]

    def drag(source, target):
        page.mouse.move(*source)
        page.mouse.down()
        page.mouse.move(*target, steps=8)
        page.mouse.up()

    empty = dict(schemaVersion=1, id="section-browser", theme="paper", objects={}, order=[], assets={})
    open_board(empty)
    origin = canvas.bounding_box()
    left, top = origin["x"] + 160, origin["y"] + 185
    right, bottom = left + 540, top + 330
    tool.click()
    page.mouse.move(left, top)
    expect(ghost).to_have_attribute("data-kind", "section")
    expect(ghost).to_be_visible()
    canvas.press("Escape")
    expect(ghost).to_be_hidden()
    assert export_board() == empty

    tool.click()
    drag((right, bottom), (left, top))
    expect(title).to_be_focused()
    driver.send("Input.imeSetComposition", {"text": "shenpi", "selectionStart": 6, "selectionEnd": 6})
    driver.send("Input.insertText", {"text": "审批流程"})
    expect(title).to_have_value("审批流程")
    description.fill("确认预算与负责人")
    page.get_by_role("radio", name="青色").check()
    page.mouse.click(right + 30, top)
    doc = export_board()
    section = next(iter(doc["objects"].values()))
    assert doc["schemaVersion"] == 7
    assert (section["width"], section["height"], section["color"]) == (540, 330, "teal"), section
    assert (section["title"], section["description"]) == ("审批流程", "确认预算与负责人")

    for _ in range(5):
        page.locator("#zoom-out").click()
    expect(page.locator("#zoom-read")).to_have_text("33%")
    zoom = .8 ** 5
    cx = origin["x"] + origin["width"] / 2
    cy = origin["y"] + origin["height"] / 2
    title_x = cx + ((left + right) / 2 - cx) * zoom
    title_y = cy + ((top + bottom) / 2 - cy) * zoom
    if screenshots:
        page.screenshot(path=screenshots / "section-overview.png", clip={
            "x": title_x - 112, "y": title_y - 75, "width": 224, "height": 150})
    page.mouse.dblclick(title_x, title_y)
    expect(title).to_be_visible()
    expect(title).to_have_value("审批流程")
    page.mouse.click(right + 30, top)
    for _ in range(5):
        page.locator("#zoom-in").click()
    expect(page.locator("#zoom-read")).to_have_text("100%")
    assert export_board() == doc

    page.locator("#tool-table").click()
    page.locator("#place-table").click()
    page.mouse.click(left + 100, top + 105)
    for col, row, value in [(0, 0, "审批事项"), (1, 0, "负责人"), (0, 1, "预算复核"), (1, 1, "财务组")]:
        page.mouse.dblclick(left + 140 + 144 * col, top + 128 + 48 * row)
        page.get_by_role("textbox", name="表格单元格内容").fill(value)
        page.keyboard.press("Enter")
    doc = export_board()
    table = next(item for item in doc["objects"].values() if item["kind"] == "table")
    assert doc["schemaVersion"] == 7
    page.mouse.click(left + 43, top + 22, button="right")
    page.locator("#arrange-menu").get_by_role("menuitem", name="选择区域内对象", exact=True).click()
    expect(page.locator(".table-controls")).to_be_visible()
    page.mouse.click(left + 115, top + 115)
    expect(page.locator(".table-controls")).to_be_visible()

    if screenshots:
        for theme in ["light", "dark"]:
            set_workspace_theme(page, theme)
            page.mouse.click(right + 42, top + 70)
            page.screenshot(path=screenshots / f"section-{theme}.png")

    page.mouse.dblclick(left + 43, top + 22)
    expect(title).to_have_value("审批流程")
    page.mouse.click(right + 42, top + 70)
    drag((left + 30, top + 20), (left + 65, top + 52))
    moved = export_board()
    moved_at = moved["objects"][section["id"]]["at"]
    assert moved_at != section["at"]
    assert moved["objects"][table["id"]]["at"] == {
        axis: table["at"][axis] + moved_at[axis] - section["at"][axis] for axis in ("x", "y")}
    page.locator("#undo").click()
    assert export_board() == doc

    page.mouse.click(left + 40, top + 20)
    drag((right, bottom), (right + 47, bottom + 35))
    resized = export_board()
    resized_section = resized["objects"][section["id"]]
    assert resized_section["width"] > section["width"] and resized_section["height"] > section["height"]
    assert resized["objects"][table["id"]] == table
    page.locator("#undo").click()
    assert export_board() == doc
    page.mouse.click(left + 40, top + 20)
    canvas.press("Delete")
    assert export_board()["objects"] == {table["id"]: table}
    page.locator("#undo").click()
    assert export_board() == doc

    page.mouse.click(left + 120, top + 125, button="right")
    expect(page.locator('#arrange-menu [data-menu-key="wrap-section"]')).to_have_count(0)
    page.keyboard.press("Escape")
    open_header_disclosure(page, "diagnostics")
    page.get_by_role("button", name="创作与输入", exact=True).click()
    page.locator(".shortcut-entry:visible").click()
    shortcuts = page.locator("#shortcut-settings")
    shortcuts.locator('[data-action="wrap-section"] .shortcut-key').click()
    page.keyboard.press("F9")
    shortcuts.get_by_label("关闭快捷键设置").click()
    page.keyboard.press("Escape")
    canvas.press("F9")
    expect(title).to_be_visible()
    wrapped = [obj for obj in export_board()["objects"].values() if obj["id"] not in doc["objects"]]
    assert len(wrapped) == 1 and wrapped[0]["kind"] == "section"
    assert wrapped[0]["at"]["y"] + 54 < table["at"]["y"]
    page.locator("#undo").click()
    assert export_board() == doc

    page.locator("#save").click()
    page.wait_for_function("""id=>new Promise(resolve=>{
      const open=indexedDB.open("mg-canvas-previews",1);
      open.onsuccess=()=>{
        const db=open.result;
        const read=db.transaction("boards").objectStore("boards").get("mg-canvas-engine:m1:board:protected-section-v7");
        read.onsuccess=()=>{db.close();resolve(typeof read.result==="string"&&JSON.parse(read.result).document.objects[id].title==="审批流程");};
      };
    })""", arg=section["id"])
    expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
    page.reload()
    expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
    assert export_board() == doc
    open_board(doc)
    assert export_board() == doc

    page.set_viewport_size({"width": 390, "height": 740})
    open_board(empty)
    driver.send("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 2})
    page.locator("#toggle-creation").click()
    tool.click()
    x, y = 52, 275
    driver.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    driver.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    expect(title).to_be_visible()
    opened = title.bounding_box()
    assert opened["x"] >= 0 and opened["x"] + opened["width"] <= 390
    assert export_board()["schemaVersion"] == 7
    assert not errors, errors
    print("Verified region placement, IME, inner hit testing, resize, undo, manual save, automatic reopen, and narrow touch.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview", type=Path)
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=str(local_browser(pw.chromium)), headless=True, chromium_sandbox=True,
                                     args=["--disable-background-networking"], timeout=15000)
        try:
            context = browser.new_context(viewport={"width": 1280, "height": 820}, reduced_motion="reduce",
                                          device_scale_factor=1, accept_downloads=True)
            check(context.new_page(), context, args.preview.resolve(), args.screenshots)
        finally:
            browser.close()
