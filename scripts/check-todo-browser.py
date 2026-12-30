"""Place a blank toolbox to-do list onto a board, edit it in place, export and reopen it."""
import json
import zipfile

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import export_action, history_action, professional_context, set_workspace_theme
from workspace_preview import ROOT, serve

OUT = ROOT / "dist/qa/todo"


def export_list(page, name):
    with page.expect_download() as download:
        export_action(page, "project-export").click()
    path = OUT / name
    download.value.save_as(path)
    return path


def drag_by_title(page, todo):
    before = todo.bounding_box()
    title = todo.locator(".mc-label")
    title.hover()
    start = title.bounding_box()
    page.mouse.down()
    page.mouse.move(start["x"] + start["width"]/2 + 80, start["y"] + start["height"]/2, steps=8)
    page.mouse.up()
    page.wait_for_function("([face,x]) => face.getBoundingClientRect().x > x + 60",
                           arg=[todo.element_handle(), before["x"]])
    todo.hover(position={"x": 6, "y": before["height"]/2})
    expect(page.locator(".mc-widget.selected > .mc-face[data-variant=todo]")).to_be_visible()
    expect(page.locator(".mc-widget.selected > .mc-grip")).to_have_count(0)
    rect = todo.bounding_box()
    page.screenshot(path=OUT / "selected.png", clip={
        "x": rect["x"]-32, "y": rect["y"]-32,
        "width": rect["width"]+64, "height": rect["height"]+64})
    history_action(page, "undo")
    page.wait_for_function("([face,x]) => face.getBoundingClientRect().x === x",
                           arg=[todo.element_handle(), before["x"]])


def reorder_and_filter(page, todo):
    rows = todo.get_by_role("listitem")
    count = todo.locator(".mc-todo-count")
    toggle = todo.locator(".mc-todo-filter")
    draft = todo.get_by_role("textbox", name="添加待办")
    original = ["订好车票", "给相机充电", "查天气", "订民宿"]

    def visible(names):
        expect(rows).to_have_count(len(names))
        for i, text in enumerate(names):
            expect(rows.nth(i).get_by_role("textbox")).to_have_value(text)

    def drag_last_to_top():
        rows.last.hover()
        grip = rows.last.locator(".mc-todo-grip")
        grip.hover()
        start, target = grip.bounding_box(), rows.first.bounding_box()
        page.mouse.down()
        page.mouse.move(start["x"] + start["width"]/2, target["y"] + 5, steps=10)
        expect(todo.locator(".mc-todo-before")).to_be_visible()

    set_workspace_theme(page, "light")
    visible(original)
    before = todo.bounding_box()
    drag_last_to_top()
    # Include the edit button above the list.
    page.screenshot(path=OUT / "reorder.png", clip={
        "x": before["x"]-32, "y": before["y"]-32,
        "width": before["width"]+64, "height": before["height"]+64})
    page.keyboard.press("Escape")
    page.mouse.up()
    expect(todo.locator(".mc-todo-before,.mc-todo-moving")).to_have_count(0)
    visible(original)
    drag_last_to_top()
    page.mouse.up()
    moved = [original[-1], *original[:-1]]
    visible(moved)
    assert todo.bounding_box() == before
    history_action(page, "undo")
    visible(original)
    history_action(page, "redo")
    visible(moved)

    # The two completed rows between the visible tasks keep their slots.
    expect(toggle).to_have_attribute("aria-pressed", "false")
    count.click()
    expect(toggle).to_have_attribute("aria-pressed", "true")
    visible(["订民宿", "查天气"])
    first = rows.first.get_by_role("textbox")
    first.focus()
    first.evaluate("field => field.setSelectionRange(1, 2)")
    first.press("Alt+ArrowDown")
    visible(["查天气", "订民宿"])
    all_fields = todo.locator(".mc-todo-row textarea")
    assert all_fields.evaluate_all("fields => fields.map(f => f.value)") == ["查天气", "订好车票", "给相机充电", "订民宿"]
    last = rows.last.get_by_role("textbox")
    expect(last).to_be_focused()
    assert last.evaluate("field => [field.selectionStart, field.selectionEnd]") == [1, 2]
    last.press("Alt+ArrowUp")
    visible(["订民宿", "查天气"])
    expect(first).to_be_focused()
    first.press("Control+Enter")
    visible(["查天气"])
    draft.fill("收拾行李")
    draft.press("Enter")
    expect(count).to_have_text("3 / 5")
    visible(["查天气", "收拾行李"])
    page.locator("#canvas").click(position={"x": 380, "y": 150})
    todo.screenshot(path=OUT / "filtered.png")
    path = export_list(page, "filtered.mgcanvas")
    rows.last.get_by_role("textbox").press("Meta+Enter")
    visible(["查天气"])
    rows.first.get_by_role("checkbox").click()
    visible([])
    expect(count).to_have_text("5 / 5")
    expect(todo.get_by_text("待办已全部完成", exact=True)).to_be_visible()
    page.locator("#project-picker").set_input_files(path)
    expect(toggle).to_have_attribute("aria-pressed", "false")
    visible([*moved, "收拾行李"])
    expect(count).to_have_text("3 / 5")
    expect(todo.locator(".mc-todo-row input:checked")).to_have_count(3)
    count.click()
    visible(["查天气", "收拾行李"])
    count.click()
    visible([*moved, "收拾行李"])


def edit_in_place(page, todo, paste):
    rows = todo.get_by_role("listitem")
    fields = rows.get_by_role("textbox")
    draft = todo.locator(".mc-todo-add textarea")
    count = todo.locator(".mc-todo-count")
    toggle = todo.locator(".mc-todo-filter")
    toggle.click()
    expect(rows).to_have_count(2)
    todo.locator(".mc-todo-space").click()
    expect(draft).to_be_focused()
    draft.press("ArrowUp")
    expect(fields.last).to_be_focused()
    fields.last.press("ArrowUp")
    expect(fields.first).to_be_focused()
    fields.first.fill("查天气和路况")
    fields.first.dispatch_event("keydown", {"key": "Enter", "isComposing": True})
    expect(fields.first).to_be_focused()
    fields.first.press("Enter")
    expect(draft).to_be_focused()
    expect(todo.locator(".mc-todo-list .mc-todo-add")).to_have_count(1)
    expect(count).to_have_text("2 / 4")
    draft.fill("带把伞")
    page.mouse.move(20, 20)
    rect = todo.bounding_box()
    page.screenshot(path=OUT / "inline.png", clip={
        "x": rect["x"]-32, "y": rect["y"]-32,
        "width": rect["width"]+64, "height": rect["height"]+64})
    draft.press("Enter")
    expect(draft).to_be_focused()
    paste("带证件\n[x] 设闹钟")
    expect(count).to_have_text("3 / 7")
    expect(fields.last).to_have_value("订民宿")
    draft.fill("放弃这条")
    draft.press("Escape")
    expect(fields.nth(2)).to_be_focused()
    expect(fields.nth(2)).to_have_value("带证件")
    expect(count).to_have_text("3 / 7")
    fields.nth(2).press("ArrowDown")
    expect(fields.last).to_be_focused()
    # Pasting two rows was one edit. Moving focus and cancelling added none.
    history_action(page, "undo")
    expect(count).to_have_text("2 / 5")
    fields.first.press("Enter")
    draft.press("Backspace")
    expect(fields.first).to_be_focused()
    expect(rows).to_have_count(3)
    # A soft keyboard can emit only beforeinput. Tab should reach the
    # original next checkbox even as the draft is committed before it.
    fields.first.evaluate("""f => f.dispatchEvent(new InputEvent("beforeinput", {
        inputType: "insertLineBreak", bubbles: true, cancelable: true
    }))""")
    expect(draft).to_be_focused()
    draft.fill("充电线")
    draft.press("Tab")
    expect(rows.nth(2).get_by_role("checkbox", name="带把伞")).to_be_focused()
    history_action(page, "undo")
    expect(rows).to_have_count(3)
    fields.first.press("Enter")
    draft.fill("带水")
    fields.nth(1).click()
    expect(rows).to_have_count(4)
    expect(fields.nth(2)).to_be_focused()
    expect(fields.nth(2)).to_have_value("带把伞")
    fields.nth(2).fill("")
    fields.nth(2).dispatch_event("keydown", {"key": "Backspace", "repeat": True})
    expect(rows).to_have_count(4)
    fields.nth(2).press("Backspace")
    expect(rows).to_have_count(3)
    expect(fields.nth(1)).to_be_focused()
    expect(fields.nth(1)).to_have_value("带水")
    history_action(page, "undo")
    expect(fields.nth(2)).to_have_value("带把伞")
    fields.first.fill("检查车次时间和集合地点，确认提前到达车站。"*3)
    fields.first.evaluate("f => f.setSelectionRange(2,2)")
    fields.first.press("ArrowDown")
    expect(fields.first).to_be_focused()
    assert fields.first.evaluate("f=>f.selectionStart>2")
    fields.first.press("Escape")
    toggle.click()
    expect(rows).to_have_count(6)
    assert fields.evaluate_all("fs=>fs.map(f=>f.value)") == [
        "订好车票", "给相机充电", "查天气和路况", "带水", "带把伞", "订民宿"]


def exercise(page, url):
    page.add_init_script("localStorage.setItem('mg-canvas:programmable-controls','off')")
    page.goto(url)
    canvas = page.locator("#canvas")
    page.locator("#project-picker").set_input_files(dict(
        name="empty.mgcanvas", mimeType="application/json",
        buffer=b'{"format":"mg-canvas.project","id":"todo","version":3,"objects":[],"assets":[]}'))
    expect(page.locator("#status")).to_contain_text("项目已打开")
    assert page.evaluate("localStorage.getItem('mg-canvas:programmable-controls')") == "off"
    page.locator("#tool-table").click()
    page.locator("#table-options").screenshot(path=OUT / "toolbox.png")
    page.locator("#tool-todo").click()
    canvas.click(position={"x": 580, "y": 280})
    todo = page.locator(".mc-face[data-variant=todo]")
    draft = todo.get_by_role("textbox", name="添加待办")
    rows = todo.get_by_role("listitem")
    count = todo.locator(".mc-todo-count")
    expect(rows).to_have_count(0)
    expect(count).to_have_text("0 / 0")
    expect(draft).to_be_focused()
    draft.press("F2")
    panel = page.get_by_role("dialog", name="编辑待办清单")
    title = panel.get_by_label("清单标题")
    save = panel.get_by_role("button", name="保存", exact=True)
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
        if theme == "light":
            drag_by_title(page, todo)
    path = export_list(page, "todo.mgcanvas")
    with zipfile.ZipFile(path) as archive:
        board = json.loads(archive.read("board.json"))["document"]
    assert len(board["order"]) == 1, board["order"]
    card = board["objects"][board["order"][0]]
    assert card["content"]["kind"] == "todo" and "interaction" not in card
    assert card["content"]["title"] == "周末出行" and card["label"].startswith("- [x] 订好车票")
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
    draft.focus()
    quick = ["快速"+str(i) for i in range(10)]
    for text in quick:
        page.keyboard.insert_text(text)
        page.keyboard.press("Enter")
    expect(count).to_have_text("1 / 24")
    expect(draft).to_be_focused()
    assert listing.locator("textarea").evaluate_all("fields => fields.slice(-10).map(f => f.value)") == quick
    draft.fill("长文字"*80)
    draft.press("Enter")
    expect(count).to_have_text("1 / 25")
    assert rows.last.get_by_role("textbox").evaluate("f => f.clientHeight === f.scrollHeight")
    assert listing.evaluate("l => Math.abs(l.lastElementChild.offsetTop-l.scrollTop) <= 1")
    draft.press("ArrowUp")
    expect(rows.last.get_by_role("textbox")).to_be_focused()
    assert listing.evaluate("l => Math.abs(l.scrollHeight-l.clientHeight-l.scrollTop) <= 1")
    expect(rows.last.get_by_role("checkbox")).to_be_in_viewport()
    rows.last.get_by_role("checkbox").click()
    expect(count).to_have_text("2 / 25")
    assert listing.evaluate("l => Math.abs(l.scrollHeight-l.clientHeight-l.scrollTop) <= 1")
    page.locator("#project-picker").set_input_files(path)
    expect(count).to_have_text("2 / 4")
    expect(rows.nth(1).get_by_role("textbox")).to_have_value("给相机充电")
    expect(rows.nth(1).get_by_role("checkbox")).to_be_checked()
    expect(rows.nth(2).get_by_role("textbox")).to_have_value("查天气")
    expect(rows.last.get_by_role("checkbox")).not_to_be_checked()
    edit_in_place(page, todo, paste)
    page.locator("#project-picker").set_input_files(path)
    expect(count).to_have_text("2 / 4")
    reorder_and_filter(page, todo)
    todo.locator(".mc-label").dblclick()
    batch = panel.get_by_label("待办内容（每行一项）")
    batch.fill("一\n[x] 二\n三")
    save.click()
    expect(count).to_have_text("1 / 3")
    expect(rows.nth(1).get_by_role("checkbox")).to_be_checked()
    draft.press("F2")
    batch.fill("x"*5995+"\n"+"y"*5995)
    save.click()
    expect(panel.get_by_text("清单过长，请缩短内容后再试", exact=True)).to_be_visible()
    assert listing.locator("textarea").evaluate_all("fields => fields.map(f => f.value)") == ["一", "二", "三"]
    panel.get_by_role("button", name="取消").click()
    draft.fill("长"*12000)
    draft.press("Enter")
    expect(count).to_have_text("1 / 3")
    assert draft.evaluate("field => !field.validity.valid && field.value.length === 12000")
    draft.press("Escape")
    draft.press("F2")
    panel.get_by_label("只读", exact=True).check()
    save.click()
    expect(rows.first.get_by_role("checkbox")).to_be_disabled()
    expect(draft).to_be_hidden()
    expect(rows.first.get_by_role("button")).to_be_hidden()
    expect(todo.locator(".mc-todo-filter")).to_be_disabled()
    expect(rows.first.locator(".mc-todo-grip")).to_be_hidden()
    readonly = rows.first.get_by_role("textbox")
    readonly.press("Alt+ArrowDown")
    readonly.press("Control+Enter")
    readonly.press("Enter")
    expect(draft).to_be_hidden()
    expect(readonly).to_have_value("一")
    expect(count).to_have_text("1 / 3")

    # Legacy local lists still edit their original value with programs disabled.
    board["schemaVersion"] = 9
    card["interaction"] = dict(version=1, kind="textarea", settings=dict(variant="todo"), value=card["label"])
    card["label"] = card.pop("content")["title"]
    legacy = OUT / "legacy.mgcanvas"
    legacy.write_text(json.dumps(board), encoding="utf8")
    page.locator("#project-picker").set_input_files(legacy)
    expect(count).to_have_text("2 / 4")
    expect(page.locator(".mc-widget > .mc-grip")).to_have_count(0)
    rows.last.get_by_role("checkbox").check()
    expect(count).to_have_text("3 / 4")
    page.locator("#tool-table").click()
    page.locator("#tool-todo").click()
    rect = canvas.bounding_box()
    page.mouse.move(rect["x"]+110, rect["y"]+100)
    page.mouse.down()
    page.mouse.move(rect["x"]+460, rect["y"]+350, steps=8)
    page.mouse.up()
    expect(todo).to_have_count(2)
    placed = page.locator(".mc-widget.selected .mc-face[data-variant=todo]")
    expect(placed.locator(".mc-todo-add textarea")).to_be_focused()
    size = placed.bounding_box()
    assert abs(size["width"]-350)<1 and abs(size["height"]-250)<1, size


def touch(browser, url):
    context = professional_context(browser, locale="en", viewport={"width": 860, "height": 680}, has_touch=True)
    page = context.new_page()
    page.set_default_timeout(5000)
    page.goto(url)
    # Legacy controls take a separate rendering path with programming enabled.
    page.locator("#project-picker").set_input_files(OUT / "legacy.mgcanvas")
    expect(page.locator(".mc-plane .mc-todo-count")).to_have_text("2 / 4")
    expect(page.locator(".mc-widget > .mc-grip")).to_have_count(0)
    page.locator("#project-picker").set_input_files(OUT / "todo.mgcanvas")
    todo = page.locator(".mc-face[data-variant=todo]")
    expect(page.locator(".mc-plane .mc-todo-count")).to_have_count(0)
    draft = todo.get_by_role("textbox", name="Add a to-do")
    draft.tap()
    draft.fill("Camera")
    todo.get_by_role("button", name="Add a to-do").tap()
    expect(todo.locator(".mc-todo-count")).to_have_text("2 / 5")
    todo.get_by_role("checkbox", name="Camera").tap()
    expect(todo.locator(".mc-todo-count")).to_have_text("3 / 5")
    todo.get_by_role("button", name="Delete to-do Camera").tap()
    expect(todo.locator(".mc-todo-count")).to_have_text("2 / 4")
    rows = todo.get_by_role("listitem")
    grip = rows.nth(1).locator(".mc-todo-grip").bounding_box()
    x, y = grip["x"] + grip["width"]/2, grip["y"] + grip["height"]/2
    end = rows.first.bounding_box()["y"] + 5
    session = context.new_cdp_session(page)
    for kind, pos in (("touchStart", y), ("touchMove", (y+end)/2), ("touchMove", end), ("touchEnd", None)):
        points = [] if pos is None else [{"x": x, "y": pos}]
        session.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
    expect(rows.first.get_by_role("textbox")).to_have_value("给相机充电")
    todo.locator(".mc-todo-filter").tap()
    expect(rows).to_have_count(2)
    todo.locator(".mc-todo-space").tap()
    expect(draft).to_be_focused()
    rows.first.get_by_role("textbox").press("Enter")
    draft.fill("Passport")
    todo.get_by_role("button", name="Add a to-do").tap()
    expect(rows.nth(1).get_by_role("textbox")).to_have_value("Passport")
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
            print("OK blank list, IME, quick add, inline insert, keyboard navigation, edit, limits, toggle, undo, paste, remove, scroll, themes, drag, cancel, shortcuts, filter, reopen, read-only, touch, English")
        except Exception:
            page.screenshot(path=OUT / "failure.png")
            print(errors)
            raise
        finally:
            browser.close()
