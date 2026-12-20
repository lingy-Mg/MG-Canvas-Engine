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

    def screenshot(name):
        if shots:
            shots.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=shots / (name + ".png"))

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

    sample = json.loads(fixture.read_text(encoding="utf8"))
    sample["document"]["objects"][map_id]["topics"]["calendar"]["note"] = "请联系现场负责人"
    load(sample)
    select_map()
    page.locator("#layer-search").fill("复核")
    page.locator('#topic-tree-list [data-topic-id="dup-a"]').click()
    enter()
    row("desk").locator(".mind-outline-caret").click()
    expect(row("desk")).to_have_attribute("aria-expanded", "false")
    expect(row("desk")).to_be_focused()
    expect(button("撤销")).to_be_disabled()
    row("desk").press("ArrowRight")
    expect(row("dup-a")).to_be_visible()
    row("desk").press("Control+z")
    expect(row("dup-a")).to_have_count(0)
    row("archive").press("Shift+F10")
    expect(page.get_by_role("menuitem", name="添加备注…")).to_be_visible()
    page.keyboard.press("Escape")
    expect(row("archive")).to_be_focused()
    row("archive").press("Control+f")
    search = workbench.get_by_role("searchbox", name="查找主题和备注")
    expect(search).to_be_focused()
    search.dispatch_event("compositionstart")
    search.fill("复核")
    search.dispatch_event("keydown", {"key": "Enter", "isComposing": True, "bubbles": True})
    expect(row("dup-a")).to_have_count(0)
    search.dispatch_event("compositionend", {"data": "复核"})
    expect(workbench.locator(".mind-outline-matches")).to_have_text("1 / 3")
    expect(row("dup-a")).to_have_attribute("aria-selected", "true")
    expect(workbench.locator(".mind-outline-match-path")).to_contain_text("同名 1/3")
    page.wait_for_timeout(65)
    search.press("ArrowUp")
    expect(row("dup-b")).to_have_attribute("aria-selected", "true")
    expect(row("dup-a")).to_have_count(0)
    button("下一个结果").click()
    expect(row("dup-a")).to_be_visible()
    search.fill("不存在的节点")
    expect(workbench.locator(".mind-outline-matches")).to_have_text("无结果")
    search.fill("负责人")
    expect(row("calendar").locator("mark")).to_have_text("负责人")
    search.press("Escape")
    expect(row("archive")).to_be_focused()
    row("archive").press("Control+f")
    search.fill("复核")
    search.press("ArrowDown")
    screenshot("search")
    search.press("Enter")
    expect(row("dup-same")).to_be_focused()
    expect(row("closed-other")).to_have_attribute("aria-expanded", "false")
    button("聚焦分支").click()
    expect(row("desk")).to_have_attribute("aria-level", "1")
    expect(row("dup-same")).to_be_focused()
    expect(row("archive")).to_have_count(0)
    expect(row("dup-a")).to_be_visible()
    page.keyboard.press("Control+f")
    search.fill("归档")
    expect(row("archive")).to_be_visible()
    search.press("Escape")
    expect(row("archive")).to_have_count(0)
    expect(row("dup-same")).to_be_focused()
    button("返回全图").click()
    expect(row("archive")).to_be_visible()
    expect(row("dup-same")).to_be_focused()
    workbench.get_by_role("navigation", name="当前主题路径").get_by_role("button", name="现场").click()
    expect(row("desk")).to_be_focused()
    button("聚焦分支").click()
    page.keyboard.press("Control+f")
    search.fill("归档")
    search.press("Enter")
    expect(row("archive")).to_be_focused()
    expect(row("desk")).to_have_attribute("aria-expanded", "false")
    expect(button("返回全图")).to_have_count(0)
    levels = workbench.get_by_role("combobox", name="显示层级")
    levels.select_option("2")
    expect(tree.get_by_role("treeitem")).to_have_count(4)
    levels.select_option("Infinity")
    expect(tree.get_by_role("treeitem")).to_have_count(11)
    levels.select_option("")
    expect(row("dup-a")).to_have_count(0)
    button("显示任务勾选框").click()
    expect(tree.get_by_role("checkbox")).to_have_count(0)
    button("显示任务勾选框").click()
    expect(button("撤销")).to_be_disabled()
    assert current() == sample["document"]["objects"][map_id]
    row("booking").click()
    for accept in (False, True):
        open_mind_section(page, "分支操作").get_by_role("button", name="粘贴导入", exact=True).click()
        dialog = page.locator("#mind-outline-dialog")
        if accept:
            dialog.locator("textarea").fill("临时任务\n  子任务")
        dialog.get_by_role("button", name="导入" if accept else "取消", exact=True).click()
        expect(row("booking")).to_be_focused()
    row("booking").press("Control+z")
    expect(tree.get_by_text("临时任务", exact=True)).to_have_count(0)
    open_mind_section(page, "分支操作").get_by_role("button", name="删除此分支", exact=True).click()
    expect(row("booking")).to_have_count(0)
    expect(row("archive")).to_be_focused()
    page.keyboard.press("Control+z")
    expect(row("booking")).to_be_visible()
    assert current() == sample["document"]["objects"][map_id]
    if panel.is_visible():
        page.locator("#close-mind-properties").click()
    button("脑图").click()
    if not page.locator("#layer-lock").is_visible():
        page.locator("#toggle-layers").click()
    page.locator("#layer-lock").click()
    enter()
    row("desk").click()
    row("desk").press("ArrowRight")
    expect(row("dup-a")).to_be_visible()
    row("desk").press("ArrowRight")
    expect(row("dup-a")).to_have_attribute("aria-selected", "true")
    expect(row("dup-a").get_by_role("checkbox")).to_be_disabled()
    expect(workbench.get_by_text("只读", exact=True)).to_be_visible()
    row("dup-a").press("Control+f")
    search.fill("负责人")
    search.press("Enter")
    expect(row("calendar")).to_be_focused()
    row("calendar").locator(".mind-outline-note").click()
    locked_note = page.locator("#element-note-text")
    expect(locked_note).to_have_value("请联系现场负责人")
    expect(locked_note).to_have_attribute("readonly", "")
    locked_note.press("Escape")
    expect(row("calendar")).to_be_focused()
    row("calendar").click(button="right")
    expect(page.get_by_role("menuitem", name="编辑文字")).to_be_disabled()
    page.get_by_role("menuitem", name="复制此分支为 Markdown").click()
    assert page.evaluate("outlineClipboard").startswith("# DeskFLOW")
    expect(row("calendar")).to_be_focused()
    row("desk").click()
    if not row("dup-a").count():
        row("desk").press("ArrowRight")
    row("dup-a").press("F2")
    expect(field).to_be_hidden()
    button("脑图").click()
    if not page.locator("#layer-unlock").is_visible():
        page.locator("#toggle-layers").click()
    page.locator("#layer-unlock").click()
    enter()
    expect(row("dup-a")).to_have_count(0)
    button("脑图").click()
    load(sample)
    select_map()
    enter()
    expect(row("root")).to_be_focused()
    expect(row("dup-a")).to_have_count(0)
    expect(panel).to_be_hidden()
    # Measure the list after the first frame.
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
    row("booking").press("Tab")
    expect(field).to_have_value("")
    field.fill("    ")
    button("完成编辑").click()
    assert current() == before_add
    row("booking").press("Tab")
    field.fill("跨行标题")
    field.press("Shift+Enter")
    field.press_sequentially("ABC")
    expect(field).to_have_value("跨行标题\nABC")
    field.press("Escape")
    expect(tree.locator('[aria-selected="true"] .mind-outline-caption')).to_have_text("跨行标题 ABC")
    page.keyboard.press("Control+z")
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
    button("更多").click()
    page.get_by_role("menuitem", name="定位到脑图").click()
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
    set_workspace_theme(page, "light")
    screenshot("outline-desktop")
    page.emulate_media(forced_colors="active")
    expect(row("archive")).to_have_css("outline-style", "solid")
    screenshot("outline-high-contrast")
    page.emulate_media(forced_colors="none")
    for width in (1280, 820, 768, 480, 390, 360, 320):
        page.set_viewport_size({"width": width, "height": 760})
        assert workbench.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
        for name in ("脑图", "大纲", "子主题", "同级主题", "查找"):
            assert button(name).evaluate("""b => {
              const r=b.getBoundingClientRect();
              return r.width>0 && r.left>=0 && r.right<=innerWidth && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            }"""), (width, name)
    page.set_viewport_size({"width":390,"height":760})
    set_workspace_theme(page, "dark")
    assert workbench.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    commands = workbench.locator(".mind-outline-commands")
    assert commands.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    button("大纲").focus()
    page.keyboard.press("Tab")
    expect(page.locator("#toggle-mind-properties")).to_be_focused()
    for control in commands.locator("button:enabled:visible").all():
        page.keyboard.press("Tab")
        expect(control).to_be_focused()
        assert control.evaluate("""b => {
          const box = b.getBoundingClientRect(), rail = b.closest('.mind-outline-commands');
          const left = rail.getBoundingClientRect().left + rail.clientLeft;
          return box.left >= left - 1 && box.right <= left + rail.clientWidth + 1;
        }""")
    assert commands.evaluate("e => e.scrollLeft == 0")
    assert button("脑图").evaluate("b => document.elementFromPoint(b.getBoundingClientRect().x + 5, b.getBoundingClientRect().y + 5) === b")
    button("更多").click()
    expect(page.get_by_role("menuitem", name="定位到脑图")).to_be_visible()
    expect(page.get_by_role("menuitem", name="撤销", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    screenshot("mind-outline-narrow")
    touch = page.context.new_cdp_session(page)
    touch.send("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 1})
    for width in (320, 360, 390):
        page.set_viewport_size({"width": width, "height": 760})
        assert workbench.evaluate("""el => [...el.querySelectorAll('button,select,.mind-outline-check')].every(control=>{
          const box=control.getBoundingClientRect();
          return !box.width || box.width>=44 && box.height>=44 && box.left>=0 && box.right<=innerWidth;
        })"""), width
    screenshot("outline-touch")
    drag(follow1, follow2, .5, "child", touch=touch)
    expect(row(follow1)).to_have_attribute("aria-level", "3")
    row("cafe").press("F2")
    expect(field).to_be_focused()
    # Android can shrink the visual viewport while leaving CSS layout unchanged.
    page.evaluate("""()=>{
      Object.defineProperty(visualViewport, 'height', {configurable:true,value:410});
      visualViewport.dispatchEvent(new Event('resize'));
    }""")
    assert field.evaluate("e => e.getBoundingClientRect().bottom <= visualViewport.height")
    field.press("Escape")
    expect(row("cafe")).to_be_focused()
    page.evaluate("delete visualViewport.height")
    assert workbench.locator(".mind-outline-scroll").evaluate("e=>!e.style.getPropertyValue('--keyboard-inset')")
    touch.send("Emulation.setTouchEmulationEnabled", {"enabled": False})
    touch.detach()
    button("更多").click()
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
    print("Verified outline search, temporary folds, scope, levels, locked reading, focus, IME, edits, dragging, history, reopen, compact controls and Markdown.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview", type=Path)
    parser.add_argument("--shots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
        check(browser.new_page(viewport={"width":1440,"height":900}), args.preview, args.shots)
