"""Exercise the dedicated mind-map outline through the workbench controls."""
import argparse
import json
from pathlib import Path

from project_test_utils import project_payload
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_header_disclosure, open_mind_section, set_workspace_theme


def check(page, preview, shots):
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.add_init_script("""Object.defineProperty(navigator, 'clipboard', {value: {
      async writeText(text) {window.outlineClipboard = text;}
    }});""")
    page.goto(preview.resolve().as_uri())
    fixture = Path(__file__).resolve().parents[1] / "docs/fixtures/M5AI-Topic-Tree.mgcanvas"
    map_id = "booking-map"
    workbench = page.locator("#mind-workbench")
    canvas = page.locator("#canvas")
    tree = workbench.get_by_role("tree")
    field = workbench.get_by_role("textbox", name="大纲主题文字")
    panel = page.locator("#mind-quick-panel")

    def load(project):
        page.locator("#project-picker").set_input_files({
            "name": "脑图大纲.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(project).encode(),
        })
        expect(page.locator("#status")).to_contain_text("项目已打开")

    def project():
        open_header_disclosure(page, "file-history")
        with page.expect_download() as download:
            page.locator("#project-export").click()
        return project_payload(Path(download.value.path()).read_bytes())

    def current():
        return project()["document"]["objects"][map_id]

    def row(id):
        return tree.locator('[data-outline-topic="' + id + '"]')

    def button(name):
        return workbench.get_by_role("button", name=name, exact=True)

    def enter():
        button("大纲").click()
        expect(tree).to_be_visible()
        expect(canvas).to_be_hidden()
        toolbar = workbench.get_by_role("toolbar", name="大纲工具栏")
        assert toolbar.evaluate("""bar => {
          const surface = el => ['backgroundColor','borderColor','borderRadius','boxShadow'].map(k => getComputedStyle(el)[k]).join('|');
          return surface(bar) === surface(document.querySelector('#text-format-bar'));
        }""")

    def select_map():
        layer = page.locator('#layers [data-id="' + map_id + '"]')
        if not layer.is_visible():
            page.locator("#toggle-layers").click()
        layer.click()
        expect(button("大纲")).to_be_visible()

    def drag(source, target, fraction, preview_value=None, cancel=False, touch=None):
        handle = row(source).locator(".mind-outline-grip").bounding_box()
        dest = row(target).bounding_box()
        x, y = handle["x"] + handle["width"] / 2, handle["y"] + handle["height"] / 2
        dx, dy = dest["x"] + dest["width"] / 2 - x, dest["y"] + dest["height"] * fraction - y
        if touch:
            touch.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
            for step in (.25, .5, .75, 1):
                touch.send("Input.dispatchTouchEvent", {"type": "touchMove",
                           "touchPoints": [{"x": x + dx * step, "y": y + dy * step}]})
        else:
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + dx, y + dy, steps=8)
        if preview_value:
            expect(row(target)).to_have_attribute("data-outline-drop", preview_value)
        if cancel:
            page.keyboard.press("Escape")
        if touch:
            touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        else:
            page.mouse.up()

    load(json.loads(fixture.read_text(encoding="utf8")))
    select_map()
    enter()
    expect(row("root")).to_be_focused()
    expect(row("dup-a")).to_have_count(0)
    expect(panel).to_be_hidden()
    # Let content-visibility replace the rows' intrinsic estimates before measuring.
    page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    tree_box = tree.bounding_box()
    page.locator("#toggle-mind-properties").click()
    expect(panel).to_be_visible()
    assert tree.bounding_box() == tree_box, (tree_box, tree.bounding_box())
    panel.locator("summary").first.press("Escape")
    expect(panel).to_be_hidden()
    row("booking").click()
    open_mind_section(page, "分支操作").get_by_role("button", name="编辑节点文字", exact=True).click()
    expect(panel).to_be_hidden()
    expect(field).to_be_focused()
    field.dispatch_event("compositionstart")
    field.fill("预约管理已调整")
    field.dispatch_event("keydown", {"key": "Enter", "isComposing": True, "bubbles": True})
    expect(field).to_be_visible()
    field.dispatch_event("compositionend")
    field.dispatch_event("keydown", {"key": "Enter", "bubbles": True})
    expect(field).to_be_visible()
    page.wait_for_timeout(60)
    field.press("Enter")
    expect(row("booking")).to_be_focused()
    expect(row("booking").locator(".mind-outline-caption")).to_have_text("预约管理已调整")
    assert current()["topics"]["booking"]["text"] == "预约管理已调整"
    row("booking").press("F2")
    field.fill("保留此次改字")
    field.press("Escape")
    expect(row("booking")).to_be_focused()
    expect(row("booking").locator(".mind-outline-caption")).to_have_text("保留此次改字")
    row("booking").press("Control+z")
    expect(row("booking").locator(".mind-outline-caption")).to_have_text("预约管理已调整")

    before_add = current()
    row("booking").press("Enter")
    field.press("Escape")
    expect(field).to_be_hidden()
    assert current() == before_add
    row("booking").press("Enter")
    field.fill("本次只加一项")
    field.press("Escape")
    expect(field).to_be_hidden()
    added_row = tree.get_by_role("treeitem", name="本次只加一项", exact=True)
    expect(added_row).to_be_focused()
    added_row.press("Control+z")
    assert current() == before_add
    row("booking").press("Enter")
    field.fill("跟进一")
    field.press("Enter")
    expect(field).to_be_focused()
    field.fill("跟进二")
    field.press("Tab")
    expect(field).to_be_focused()
    field.fill("执行")
    button("完成编辑").click()
    added = current()["topics"]
    follow1, follow2 = added["root"]["childIds"][1:3]
    child = added[follow2]["childIds"][0]
    assert (added[follow1]["text"], added[follow2]["text"], added[child]["text"]) == ("跟进一", "跟进二", "执行")
    expect(row(child)).to_have_attribute("aria-level", "3")
    row(child).press("Control+z")
    expect(row(child)).to_have_count(0)
    expect(row(follow2)).to_be_focused()
    row(follow2).press("Control+Shift+z")
    expect(row(child)).to_be_visible()

    before_drag = current()
    drag("calendar", "archive", .5, "child", cancel=True)
    assert current() == before_drag
    drag("calendar", "archive", .5, "child")
    expect(row("calendar")).to_be_focused()
    nested = current()
    assert nested["topics"]["archive"]["childIds"][-1] == "calendar" and "calendar" not in nested["topics"]["booking"]["childIds"]
    drag("calendar", "dup-b", .1, "before")
    assert current()["topics"]["archive"]["childIds"] == ["calendar", "dup-b", "cafe"]
    invalid_before = current()
    drag("archive", "calendar", .5)
    assert current() == invalid_before
    button("撤销").click()
    assert current() == nested
    button("重做").click()
    assert current() == invalid_before

    row("archive").get_by_role("checkbox").check()
    expect(row("calendar").get_by_role("checkbox")).to_be_checked()
    expect(row("dup-b").get_by_role("checkbox")).to_be_checked()
    row("archive").get_by_role("button", name="折叠 归档").click()
    expect(row("calendar")).to_have_count(0)
    expect(row("archive")).to_have_attribute("aria-expanded", "false")
    button("定位到脑图").click()
    expect(canvas).to_be_focused()
    assert page.evaluate("""async()=> (await mgCanvasTools.callTool('canvas_read',{scope:'selection'}))
      .structuredContent.selection.focusedTopic""") == {"mapId": map_id, "topicId": "archive"}
    open_mind_section(page, "分支操作").get_by_role("button", name="重开整个分支", exact=True).click()
    enter()
    expect(row("archive").get_by_role("checkbox")).not_to_be_checked()
    row("archive").get_by_role("button", name="展开 归档").click()
    expect(row("calendar").get_by_role("checkbox")).not_to_be_checked()
    row("archive").get_by_role("checkbox").check()
    saved = project()
    load(saved)
    expect(tree).to_have_count(0)
    select_map()
    enter()
    expect(row("calendar").get_by_role("checkbox")).to_be_checked()
    expect(row("booking")).to_have_attribute("aria-label", "预约管理已调整")
    expect(row(child)).to_be_visible()

    row("archive").click()
    button("Markdown").click()
    page.get_by_role("menuitem", name="复制此分支为 Markdown").click()
    expect(workbench.get_by_role("status")).to_contain_text("已复制为 Markdown")
    assert page.evaluate("outlineClipboard").startswith("# 归档\n")
    row("archive").press("Shift+F10")
    page.get_by_role("menuitem", name="复制整张脑图为 Markdown").click()
    assert page.evaluate("outlineClipboard").startswith("# 会议室预约\n")
    page.set_viewport_size({"width":390,"height":760})
    set_workspace_theme(page, "dark")
    assert workbench.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    commands = workbench.locator(".mind-outline-commands")
    assert commands.evaluate("e => e.scrollWidth > e.clientWidth")
    button("大纲").focus()
    page.keyboard.press("Tab")
    expect(page.locator("#toggle-mind-properties")).to_be_focused()
    for control in commands.locator("button:enabled").all():
        page.keyboard.press("Tab")
        expect(control).to_be_focused()
        assert control.evaluate("""b => {
          const box = b.getBoundingClientRect(), rail = b.closest('.mind-outline-commands');
          const left = rail.getBoundingClientRect().left + rail.clientLeft;
          return box.left >= left - 1 && box.right <= left + rail.clientWidth + 1;
        }""")
    assert commands.evaluate("e => e.scrollLeft > 0")
    assert button("脑图").evaluate("b => document.elementFromPoint(b.getBoundingClientRect().x + 5, b.getBoundingClientRect().y + 5) === b")
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=shots / "mind-outline-narrow.png")
    touch = page.context.new_cdp_session(page)
    touch.send("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 1})
    drag(follow1, follow2, .5, "child", touch=touch)
    expect(row(follow1)).to_have_attribute("aria-level", "3")
    touch.send("Emulation.setTouchEmulationEnabled", {"enabled": False})
    touch.detach()
    button("Markdown").click()
    page.get_by_role("menuitem", name="转换为 Markdown 文档").click()
    expect(workbench).to_be_hidden()
    assert current()["kind"] == "shape"
    canvas.press("Control+z")
    expect(button("大纲")).to_be_visible()
    enter()
    expect(row("calendar").get_by_role("checkbox")).to_be_checked()
    button("脑图").click()
    expect(canvas).to_be_focused()
    assert not errors, errors
    print("Verified shared outline selection, inline IME, consecutive topics, drag and reparent, completion, undo/redo, project reopen and Markdown actions.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview", type=Path)
    parser.add_argument("--shots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
        check(browser.new_page(viewport={"width":1440,"height":900}), args.preview, args.shots)
