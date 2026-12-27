"""Drag a blank to-do list onto a board, edit it in place, export and reopen it."""
from pathlib import Path
import runpy

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import export_action, history_action, professional_context, set_workspace_theme

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/todo"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]


def exercise(page, url):
    page.goto(url)
    canvas = page.locator("#canvas")
    page.locator("#project-picker").set_input_files(dict(
        name="empty.mgcanvas", mimeType="application/json",
        buffer=b'{"format":"mg-canvas.project","id":"todo","version":3,"objects":[],"assets":[]}'))
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.locator("#tool-interactions").click()
    drawer = page.locator("#component-drawer")
    drawer.get_by_role("button", name="可编程控件", exact=True).click()
    drawer.get_by_label("搜索控件或属性").fill("todo")
    entry = drawer.locator(".mc-control-entry:visible")
    expect(entry).to_have_text("待办清单")
    entry.drag_to(canvas, target_position={"x": 680, "y": 360}, steps=8)
    todo = page.locator(".mc-face[data-variant=todo]")
    draft = todo.get_by_role("textbox", name="添加待办")
    rows = todo.get_by_role("listitem")
    count = todo.locator(".mc-todo-count")
    expect(rows).to_have_count(0)
    expect(count).to_have_text("0 / 0")
    expect(draft).to_be_focused()
    panel = page.locator("#component-properties")
    expect(panel.get_by_label("更新时机")).to_have_count(0)
    title = panel.locator("input[data-title]")
    title.fill("周末出行")
    title.press("Enter")
    expect(todo.locator(".mc-label")).to_have_text("周末出行")
    draft.fill("  ")
    draft.press("Enter")
    expect(rows).to_have_count(0)
    draft.fill("订好车票")
    draft.dispatch_event("keydown", {"key": "Enter", "isComposing": True})
    expect(rows).to_have_count(0)
    draft.press("Enter")
    expect(rows).to_have_count(1)
    expect(draft).to_be_focused()
    draft.fill("带上相机")
    todo.get_by_role("button", name="添加待办").click()
    expect(rows).to_have_count(2)
    expect(draft).to_be_focused()
    draft.fill("不需要的事项")
    draft.press("Escape")
    expect(rows).to_have_count(2)
    rows.first.get_by_role("checkbox").check()
    expect(count).to_have_text("1 / 2")
    history_action(page, "undo")
    expect(count).to_have_text("0 / 2")
    history_action(page, "redo")
    expect(count).to_have_text("1 / 2")
    field = rows.last.get_by_role("textbox")
    field.fill("改名后取消")
    field.press("Escape")
    expect(field).to_have_value("带上相机")
    field.fill("给相机充电")
    rows.last.get_by_role("checkbox").click()
    expect(field).to_have_value("给相机充电")
    expect(count).to_have_text("2 / 2")
    history_action(page, "undo")
    expect(field).to_have_value("带上相机")
    expect(count).to_have_text("1 / 2")
    history_action(page, "redo")
    expect(count).to_have_text("2 / 2")

    def paste(text):
        draft.focus()
        draft.evaluate("""(node,text) => {
          const data = new DataTransfer();
          data.setData("text/plain", text);
          node.dispatchEvent(new ClipboardEvent("paste", {clipboardData:data, bubbles:true, cancelable:true}));
        }""", text)

    paste("- [ ] 查天气\n\n- [x] 订民宿\n查天气")
    expect(count).to_have_text("3 / 5")
    rows.last.hover()
    rows.last.get_by_role("button").click()
    expect(count).to_have_text("3 / 4")
    rows.nth(3).get_by_role("checkbox").uncheck()
    expect(count).to_have_text("2 / 4")
    canvas.click(position={"x": 380, "y": 150})
    for theme in ("light", "dark"):
        set_workspace_theme(page, theme)
        page.mouse.move(380, 150)
        todo.screenshot(path=OUT / (theme+".png"))
    with page.expect_download() as download:
        export_action(page, "project-export").click()
    path = OUT / "todo.mgcanvas"
    download.value.save_as(path)
    paste("\n".join("第"+str(i)+"项" for i in range(10)))
    expect(count).to_have_text("2 / 14")
    listing = todo.get_by_role("list")
    expect(listing).to_be_visible()
    assert listing.evaluate("n => n.scrollTop > 0")
    before = todo.bounding_box()
    listing.hover()
    page.mouse.wheel(0, -900)
    page.wait_for_function("document.querySelector('.mc-todo-list').scrollTop===0")
    assert todo.bounding_box() == before
    rows.first.get_by_role("checkbox").uncheck()
    expect(count).to_have_text("1 / 14")
    assert listing.evaluate("n => n.scrollTop === 0")
    page.locator("#project-picker").set_input_files(path)
    expect(count).to_have_text("2 / 4")
    expect(rows.nth(1).get_by_role("textbox")).to_have_value("给相机充电")
    expect(rows.nth(1).get_by_role("checkbox")).to_be_checked()
    expect(rows.nth(2).get_by_role("textbox")).to_have_value("查天气")
    expect(rows.last.get_by_role("checkbox")).not_to_be_checked()
    todo.locator(".mc-todo-head").click()
    batch = panel.get_by_label("待办内容（每行一项）")
    batch.fill("一\n[x] 二\n三")
    batch.blur()
    expect(count).to_have_text("1 / 3")
    expect(rows.nth(1).get_by_role("checkbox")).to_be_checked()
    draft.fill("长"*12000)
    draft.press("Enter")
    expect(count).to_have_text("1 / 3")
    assert draft.evaluate("field => !field.validity.valid && field.value.length === 12000")
    draft.press("Escape")
    panel.get_by_label("状态", exact=True).select_option("readOnly")
    expect(rows.first.get_by_role("checkbox")).to_be_disabled()
    expect(draft).to_be_hidden()
    expect(rows.first.get_by_role("button")).to_be_hidden()


def touch(browser, url):
    context = professional_context(browser, locale="en", viewport={"width": 860, "height": 680}, has_touch=True)
    page = context.new_page()
    page.set_default_timeout(5000)
    page.goto(url)
    page.locator("#project-picker").set_input_files(OUT / "todo.mgcanvas")
    todo = page.locator(".mc-face[data-variant=todo]")
    draft = todo.get_by_role("textbox", name="Add a to-do")
    draft.tap()
    draft.fill("Camera")
    todo.get_by_role("button", name="Add a to-do").tap()
    expect(todo.locator(".mc-todo-count")).to_have_text("2 / 5")
    todo.get_by_role("checkbox", name="Camera").tap()
    expect(todo.locator(".mc-todo-count")).to_have_text("3 / 5")
    todo.get_by_role("button", name="Delete to-do Camera").tap()
    expect(todo.locator(".mc-todo-count")).to_have_text("2 / 4")
    context.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with serve() as preview, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = professional_context(browser, viewport={"width": 1400, "height": 900}).new_page()
        page.set_default_timeout(5000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("dialog", lambda dialog: dialog.accept())
        try:
            exercise(page, preview)
            touch(browser, preview)
            assert not errors, errors
            print("OK blank list, IME, add, cancel, edit, toggle, undo, paste, remove, scroll, themes, reopen, read-only, touch, English")
        except Exception:
            page.screenshot(path=OUT / "failure.png")
            print(errors)
            raise
        finally:
            browser.close()
