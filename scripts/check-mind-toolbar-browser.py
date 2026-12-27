"""Drive the root panel and selected topic toolbar through the offline preview in Chromium."""
import argparse
import json
from copy import deepcopy
from pathlib import Path
from subprocess import check_output

from project_test_utils import project_payload
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import export_action, history_action, open_menu_group, open_object_menu, professional_context, set_workspace_theme


def check(page, preview, shots, quick_add_only=False):
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.add_init_script("""{
      window.topicPoints = {}; window.topicInks = {};
      let clipboard = [];
      Object.defineProperty(navigator, 'clipboard', {value: {
        async write(items) {clipboard = items;}, async read() {return clipboard;},
        async writeText(text) {clipboard = [new ClipboardItem({'text/plain':new Blob([text],{type:'text/plain'})})];},
        async readText() {return clipboard[0]?(await clipboard[0].getType('text/plain')).text():'';}
      }});
      const fill = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text,x,y,...rest) {
        if (this.canvas.id === 'canvas' && this.textAlign === 'center' && this.globalAlpha >= .99) {
          const point = new DOMPoint(x,y).matrixTransform(this.getTransform());
          const rect = this.canvas.getBoundingClientRect();
          topicPoints[text] = [rect.x + point.x * rect.width / this.canvas.width, rect.y + point.y * rect.height / this.canvas.height];
          topicInks[text] = this.fillStyle;
        }
        return fill.call(this,text,x,y,...rest);
      };
    }""")
    page.goto(preview.resolve().as_uri())
    expect(page.locator("#canvas")).to_be_visible()
    root = Path(__file__).resolve().parents[1]
    data = json.loads((root / "docs/fixtures/M5AI-Topic-Tree.mgcanvas").read_text(encoding="utf8"))
    map_id = "booking-map"
    data["document"]["order"] = [map_id, "archive-map"]
    data["document"]["objects"] = {key:data["document"]["objects"][key] for key in data["document"]["order"]}
    tree = data["document"]["objects"][map_id]
    tree["topics"]["desk"]["collapsed"] = False
    tree["topics"]["dup-a"]["text"] = "分时预约"
    original_other = data["document"]["objects"]["archive-map"]

    def load(project):
        page.locator("#project-picker").set_input_files({"name":"脑图底栏.mgcanvas","mimeType":"application/json","buffer":json.dumps(project).encode()})
        expect(page.locator("#status")).to_contain_text("项目已打开")
        page.locator("#fit").click()

    def project():
        with page.expect_download() as download:
            export_action(page, "project-export").click()
        return project_payload(Path(download.value.path()).read_bytes())

    def current():
        return project()["document"]["objects"][map_id]

    def frame():
        page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")

    def position(text):
        frame()
        page.wait_for_function("text => !!topicPoints[text]", arg=text)
        if not page.evaluate("text=>document.elementFromPoint(...topicPoints[text])?.id==='canvas'",text):
            page.locator("#fit").click()
            frame()
        x, y = page.evaluate("text => topicPoints[text]", text)
        assert page.evaluate("p=>document.elementFromPoint(...p)?.id", [x, y]) == "canvas", (text, x, y)
        return x, y

    def topic(text, **click):
        x, y = position(text)
        page.mouse.click(x, y, **click)
        frame()
        return x, y

    def select_map(*, keep_layers_open=False):
        if not page.locator("#layers-panel").is_visible():
            page.locator("#toggle-layers").click()
        page.locator(f'#layers [data-id="{map_id}"]').click()
        if not keep_layers_open and page.locator("#layers-panel").is_visible():
            page.locator("#close-layers").click()
        frame()

    def screenshot(name, target=None):
        if shots:
            shots.mkdir(parents=True, exist_ok=True)
            subject = page if target is None else target
            subject.screenshot(path=shots / (name + ".png"))

    def properties(scope):
        if not panel.is_visible():
            page.locator("#toggle-mind-properties").click()
        expect(panel).to_be_visible()
        if scope == "map":
            parent = panel.locator("#property-parent")
            if parent.is_visible():
                parent.click()
            expect(panel.locator("#mind-panel-title")).to_have_text("脑图")
            expect(panel.locator('[name="topicText"]')).to_have_count(0)
        else:
            switch = panel.locator(f'button[data-scope="{scope}"]')
            if switch.is_visible() and switch.get_attribute("aria-pressed") != "true":
                switch.click()
        return panel

    def show(group, field):
        properties(group)
        expect(field).to_be_visible()
        return field

    def number(group, name, value):
        field = show(group, page.locator(f'input[name="{name}"]'))
        field.fill(str(value))
        field.press("Enter")

    def choice(group, name, value):
        radio = show(group, page.locator(f'input[name="{name}"][value="{value}"]'))
        radio.check()
        expect(radio).to_be_checked()

    def close_options():
        page.locator("#canvas").focus()
        frame()

    def action(group, name):
        properties(group).get_by_role("button", name=name, exact=True).click()

    bar = page.locator("#text-format-bar")
    dock = page.locator("#mind-tools")
    panel = page.locator("#mind-quick-panel")
    layout = theme = "map"
    look, structure = "appearance", "structure"

    def floating(text):
        frame()
        expect(bar).to_be_hidden()
        expect(panel.locator("#mind-panel-topic")).to_contain_text(text)
        expect(panel.locator("#mind-panel-title")).to_have_text("中心主题")
        expect(panel.locator('[name="topicText"]')).to_have_value(text)
        expect(panel.locator('[name="mindLayout"]')).to_have_count(0)
        canvas_bounds = page.locator("#canvas").bounding_box()
        box = panel.bounding_box()
        assert canvas_bounds["width"] == page.viewport_size["width"]
        assert canvas_bounds["x"] < box["x"] < box["x"] + box["width"] < canvas_bounds["x"] + canvas_bounds["width"]

    def branch_toolbar():
        frame()
        expect(bar).to_be_hidden()
        expect(dock).to_be_visible()
        main = page.locator("#main-tools").bounding_box()
        row = dock.bounding_box()
        assert 0 <= row["y"] and row["y"] + row["height"] <= main["y"]
        for selector in ("#mind-child", "#mind-sibling", "#mind-edit", "#mind-done"):
            expect(dock.locator(selector)).to_be_visible()
        expect(page.locator('[name="mindLayout"]')).to_have_count(0)

    keyboard_project = deepcopy(data)
    keyboard_map = keyboard_project["document"]["objects"][map_id]
    keyboard_map["layout"] = "balanced"
    topics = keyboard_map["topics"]
    topics["root"]["childIds"] = ["booking", "upper-left", "closed-other", "archive"]
    topics["upper-left"] = {"id": "upper-left", "text": "顶部主题", "childIds": [], "collapsed": False}
    load(keyboard_project)

    def selection():
        return page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read', {scope:'selection'})).structuredContent")

    def focused(topic_id):
        assert selection()["selection"]["focusedTopic"] == {"mapId": map_id, "topicId": topic_id}

    quick_child = page.locator("#topic-quick-child")
    quick_before = page.locator("#topic-quick-sibling-before")
    quick_after = page.locator("#topic-quick-sibling")
    editing = page.locator(".node-editor textarea")
    expect(quick_child).to_be_hidden()
    topic("会议室预约")
    expect(quick_child).to_be_visible()
    expect(quick_before).to_be_hidden()
    expect(quick_after).to_be_hidden()
    quick_child.click()
    expect(editing).to_be_focused()
    expect(quick_child).to_be_hidden()
    editing.press("Escape")
    assert current() == keyboard_map

    for title, side in [("预约管理", "right"), ("顶部主题", "left")]:
        x, y = topic(title)
        expect(quick_child).to_be_visible()
        box = quick_child.bounding_box()
        assert (box["x"] > x if side == "right" else box["x"] + box["width"] < x), (title, box)
        assert abs(box["y"] + box["height"] / 2 - y) < 10, (title, box)
        screenshot(f"topic-quick-add-{side}")

    topic("预约管理")
    before = current()
    quick_child.click()
    expect(editing).to_be_focused()
    editing.fill("现场登记")
    editing.press("Enter")
    after = current()
    child_id = after["topics"]["booking"]["childIds"][-1]
    assert after["topics"][child_id]["text"] == "现场登记"
    history_action(page, "undo")
    assert current() == before

    spacing_project = deepcopy(keyboard_project)
    spaced = spacing_project["document"]["objects"][map_id]
    peers = [("top", "上方主题"), ("middle", "中间主题"), ("bottom", "下方主题")]
    order = [key for key, _ in peers]
    spaced["topics"] = {"root": {**spaced["topics"]["root"], "childIds":order}, **{
        key: {"id":key, "text":label, "childIds":[], "collapsed":False, "side":"right"} for key, label in peers
    }}
    spaced["spacing"] = 4
    load(spacing_project)

    def check_peer_buttons(text, above, below):
        x, y = topic(text)
        expect(quick_child).to_be_visible()
        for button, visible, upper in [(quick_before, above, True), (quick_after, below, False)]:
            if visible:
                expect(button).to_be_visible()
                box = button.bounding_box()
                assert abs(box["x"] + box["width"] / 2 - x) < 2, box
                assert (box["y"] + box["height"] < y if upper else box["y"] > y), box
            else:
                expect(button).to_be_hidden()

    check_peer_buttons("上方主题", True, False)
    screenshot("topic-quick-add-upper-only")
    check_peer_buttons("中间主题", False, False)
    check_peer_buttons("下方主题", False, True)

    spaced["spacing"] = 80
    load(spacing_project)
    check_peer_buttons("中间主题", True, True)
    screenshot("topic-quick-add-both")
    before = current()
    for button, index, text in [(quick_before, 1, "前一项"), (quick_after, 2, "后一项")]:
        button.press("Enter")
        expect(editing).to_be_focused()
        editing.fill(text)
        editing.press("Enter")
        after = current()
        sibling_id = after["topics"]["root"]["childIds"][index]
        assert after["topics"]["root"]["childIds"] == order[:index] + [sibling_id] + order[index:]
        assert after["topics"][sibling_id]["text"] == text
        assert after["topics"][sibling_id]["side"] == "right"
        history_action(page, "undo")
        assert current() == before
        history_action(page, "redo")
        assert current() == after
        history_action(page, "undo")
        topic("会议室预约")
        check_peer_buttons("中间主题", True, True)

    load(keyboard_project)
    topic("预约管理")
    original = quick_child.bounding_box()
    page.mouse.move(original["x"] + original["width"] / 2, original["y"] + original["height"] / 2)
    # Keep the upper branch in view after zooming the taller topic tree.
    page.mouse.wheel(0, 20)
    frame()
    panned = quick_child.bounding_box()
    assert panned["y"] < original["y"]
    page.locator("#zoom-in").click()
    frame()
    zoomed = quick_child.bounding_box()
    assert zoomed and zoomed["x"] != panned["x"] and zoomed["width"] == panned["width"]
    load(keyboard_project)
    page.keyboard.down("Shift")
    topic("预约管理")
    topic("归档")
    page.keyboard.up("Shift")
    assert len(selection()["selection"]["topics"]) == 2
    expect(quick_child).to_be_hidden()
    expect(quick_before).to_be_hidden()
    expect(quick_after).to_be_hidden()

    load(keyboard_project)
    topic("预约管理")
    workbench = page.locator("#mind-workbench")
    workbench.get_by_role("button", name="大纲", exact=True).click()
    expect(quick_child).to_be_hidden()
    expect(quick_before).to_be_hidden()
    expect(quick_after).to_be_hidden()
    workbench.get_by_role("button", name="脑图", exact=True).click()
    expect(quick_child).to_be_visible()
    select_map(keep_layers_open=True)
    page.locator("#layer-lock").click()
    expect(page.locator("#layer-unlock")).to_be_enabled()
    page.locator("#close-layers").click()
    topic("预约管理")
    expect(quick_child).to_be_hidden()
    expect(quick_before).to_be_hidden()
    expect(quick_after).to_be_hidden()
    select_map(keep_layers_open=True)
    page.locator("#layer-unlock").click()
    if page.locator("#layers-panel").is_visible():
        page.locator("#close-layers").click()
    topic("预约管理")
    expect(quick_child).to_be_visible()

    viewport = page.viewport_size
    prior_theme = page.locator("html").get_attribute("data-workspace-theme")
    page.set_viewport_size({"width":390,"height":780})
    set_workspace_theme(page, "light")
    load(keyboard_project)
    topic("会议室预约")
    page.locator("#canvas").press("ArrowRight")
    focused("booking")
    expect(quick_child).to_be_visible()
    screenshot("topic-quick-add-narrow")
    touch = page.context.new_cdp_session(page)
    box = quick_child.bounding_box()
    touch.send("Input.dispatchTouchEvent", {"type":"touchStart", "touchPoints":[{
        "x":box["x"] + box["width"] / 2, "y":box["y"] + box["height"] / 2}]})
    touch.send("Input.dispatchTouchEvent", {"type":"touchEnd", "touchPoints":[]})
    touch.detach()
    expect(editing).to_be_focused()
    editing.press("Escape")
    assert current() == keyboard_map
    assert not errors, errors
    print("Verified topic quick add, independent space checks above and below, sibling order, undo/redo, zoom, simulated touch, outline and locks.")
    if quick_add_only:
        return
    page.set_viewport_size(viewport)
    if prior_theme:
        set_workspace_theme(page, prior_theme)

    load(keyboard_project)
    revision = selection()["revision"]
    page.keyboard.down("Shift")
    topic("预约管理")
    page.keyboard.up("Shift")
    assert selection()["selection"]["topics"] == [{"mapId": map_id, "topicId": "booking"}]
    page.keyboard.down("ArrowLeft")
    focused("root")
    page.keyboard.down("ArrowLeft")
    focused("upper-left")
    page.keyboard.up("ArrowLeft")
    page.keyboard.press("ArrowDown")
    focused("archive")
    page.keyboard.press("ArrowUp")
    focused("upper-left")
    page.keyboard.press("ArrowRight")
    focused("root")
    page.keyboard.press("ArrowRight")
    focused("booking")
    page.keyboard.press("F2")
    expect(editing).to_be_focused()
    expect(editing).to_have_css("text-align", "center")
    editing.evaluate("field => field.setSelectionRange(2, 2)")
    editing.press("ArrowLeft")
    assert editing.evaluate("field => field.selectionStart") == 1
    focused("booking")
    editing.press("Escape")
    assert selection()["revision"] == revision
    topic("顶部主题")
    page.keyboard.press("F2")
    expect(editing).to_have_css("text-align", "center")
    editing.press("Escape")

    load(data)
    topic("会议室预约")
    expect(page.locator('[name="mindPalette"]:visible')).to_have_count(0)
    floating("会议室预约")
    screenshot("root-panel")
    number(layout, "mindSpacing", 32)
    number(layout, "mindScale", 120)
    choice(layout, "mindLayout", "balanced")
    choice(theme, "mindSkin", "capsule")
    choice(theme, "mindPalette", "mint")
    screenshot("root-theme")
    for axis, value in (("x", 155), ("y", 174)):
        if not panel.locator("#property-geometry-fields").is_visible():
            panel.locator("#property-geometry").click()
        number(layout, "geometry-" + axis, value)
    action(layout, "选择中心主题")
    number(look, "topicWidth", 144)
    styled = current()
    assert styled["layout"] == "balanced"
    assert styled["origin"] == {"x":155,"y":174} and styled["topics"]["root"]["appearance"]["width"] == 144
    close_options()
    topic("预约管理")
    branch_toolbar()
    screenshot("branch-toolbar")
    number(look, "topicWidth", 130)
    for name, val in [("topicFill","#315589"),("topicInk","#ffffff"),("topicStroke","#293f64")]:
        field = show(look, page.locator(f'[name="{name}"]'))
        field.fill(val)
        field.press("Enter")
    number(look, "topicStrokeWidth", 3)
    appearance = current()["topics"]["booking"]["appearance"]
    assert appearance == {"width":130,"fill":"#315589","textColor":"#ffffff","stroke":"#293f64","strokeWidth":3}
    action(look, "恢复自动宽度")
    assert current()["topics"]["booking"]["appearance"] == {k:v for k,v in appearance.items() if k != "width"}
    action(look, "恢复继承的填充")
    assert "fill" not in current()["topics"]["booking"]["appearance"]
    action(look, "继承脑图样式")
    assert "appearance" not in current()["topics"]["booking"]
    close_options()
    before = current()
    action(structure, "下移")
    # In a balanced layout Down moves past the next sibling on the same side.
    moved = current()["topics"]
    assert moved["root"]["childIds"] == ["archive", "closed-other", "booking"]
    assert [moved[k]["side"] for k in moved["root"]["childIds"]] == ["left", "right", "right"]
    history_action(page, "undo")
    assert current() == before
    topic("分时预约")
    branch_toolbar()
    expect(show(look, page.locator('[name="topicAlign"][value="center"]'))).to_be_checked()
    choice(look, "topicAlign", "right")
    assert current()["topics"]["dup-a"]["appearance"]["align"] == "right"
    close_options()
    page.keyboard.press("F2")
    expect(editing).to_have_css("text-align", "right")
    editing.press("Escape")
    choice(look, "topicAlign", "center")
    assert current()["topics"]["dup-a"]["appearance"] == {"fill":"#f6cd75"}
    number(look, "topicStrokeWidth", 2.5)
    expect(page.locator('[name="topicStrokeWidth"]')).to_have_attribute("aria-label", "下划线粗细")
    expect(page.locator('[name="topicFill"]')).to_have_value("#f6cd75")
    line = show(look, page.locator('[name="topicStroke"]'))
    expect(line).to_have_attribute("aria-label", "下划线颜色")
    line.fill("#36855e")
    line.press("Enter")
    screenshot("deep-appearance")
    changed = current()
    assert changed["topics"]["dup-a"]["appearance"]["stroke"] == "#36855e"
    history_action(page, "undo")
    assert "stroke" not in current()["topics"]["dup-a"]["appearance"]
    history_action(page, "redo")
    assert current() == changed
    topic("现场")
    action(structure,"折叠分支")
    assert current()["topics"]["desk"]["collapsed"]
    properties(look)
    expect(panel.get_by_role("button", name="展开分支")).to_be_hidden()
    page.evaluate("delete topicPoints['分时预约']")
    action(structure, "展开分支")
    assert not current()["topics"]["desk"]["collapsed"]
    page.wait_for_function("!!topicPoints['分时预约']")
    close_options()
    topic("分时预约")
    action(structure,"删除此分支")
    assert "dup-a" not in current()["topics"]
    history_action(page, "undo")
    saved = project()
    assert saved["document"]["objects"][map_id] == changed
    assert saved["document"]["objects"]["archive-map"] == original_other
    load(saved)
    topic("会议室预约")
    expect(show(layout, page.locator('[name="mindSpacing"]'))).to_have_value("32")
    expect(page.locator('[name="mindScale"]')).to_have_value("120")
    expect(page.locator('[name="mindLayout"][value="balanced"]')).to_be_checked()
    expect(show(theme, page.locator('[name="mindSkin"][value="capsule"]'))).to_be_checked()
    expect(page.locator('[name="mindPalette"][value="mint"]')).to_be_checked()
    close_options()
    topic("分时预约")
    expect(show(look, page.locator('[name="topicStroke"]'))).to_have_value("#36855e")
    close_options()
    select_map()
    action(layout, "折叠脑图")
    assert current()["topics"]["root"]["collapsed"]
    action(layout, "展开脑图")
    action(layout, "选择中心主题")
    floating("会议室预约")
    dock.locator("#mind-edit").click()
    field = page.locator(".node-editor textarea")
    expect(field).to_be_focused()
    field.fill("会议室计划")
    field.press("Enter")
    assert current()["topics"]["root"]["text"] == "会议室计划"
    history_action(page, "undo")
    assert current()["topics"]["root"]["text"] == "会议室预约"
    set_workspace_theme(page, "dark")
    frame()
    assert page.evaluate("[topicInks['预约管理'],topicInks['归档'],topicInks['其他']]") == ["#eef3fc"] * 3
    desk, calendar, archive = page.evaluate("[topicInks['现场'],topicInks['DeskFLOW'],topicInks['Cafe\u0301']]")
    assert desk and archive and desk == calendar and desk != archive
    assert "#eef3fc" not in (desk, archive)
    topic("预约管理")
    page.keyboard.down("Shift")
    topic("归档")
    page.keyboard.up("Shift")
    batch = show(look, page.locator('[name="topicInk"]'))
    batch.fill("#ffeecc")
    batch.press("Enter")
    batch_map = current()
    assert [batch_map["topics"][key]["appearance"]["textColor"] for key in ["booking", "archive"]] == ["#ffeecc"] * 2
    assert "appearance" not in batch_map["topics"]["closed-other"]
    choice(look, "topicAlign", "left")
    aligned = current()["topics"]
    for key in ("booking", "archive"):
        assert aligned[key]["appearance"] == {"textColor":"#ffeecc", "align":"left"}
    history_action(page, "undo")
    assert current() == batch_map
    history_action(page, "undo")
    assert all("appearance" not in current()["topics"][key] for key in ["booking", "archive"])
    close_options()
    source, target = position("预约管理"), position("其他")
    page.mouse.move(*source)
    page.mouse.down()
    page.mouse.move(*target, steps=8)
    page.mouse.up()
    moved = current()
    assert moved["topics"]["closed-other"]["childIds"] == ["unrelated", "booking", "archive"]
    history_action(page, "undo")
    topic("预约管理")
    topic("预约管理", button="right")
    page.get_by_role("menuitem", name="复制节点").click()
    topic("其他", button="right")
    page.get_by_role("menuitem", name="粘贴为子节点").click()
    pasted = current()
    new_id = pasted["topics"]["closed-other"]["childIds"][-1]
    assert new_id not in batch_map["topics"]
    assert pasted["topics"][new_id]["text"] == "预约管理" and not pasted["topics"][new_id]["childIds"]
    history_action(page, "undo")
    topic("预约管理", button="right")
    page.get_by_role("menuitem", name="剪切节点").click()
    expect(page.locator("#status")).to_contain_text("已剪切脑图节点")
    cut = current()
    assert "booking" not in cut["topics"]
    assert cut["topics"]["root"]["childIds"][:2] == ["desk", "calendar"]
    history_action(page, "undo")
    topic("其他")
    action(structure, "粘贴导入")
    importer = page.get_by_role("dialog", name="粘贴导入脑图")
    outline = importer.get_by_role("textbox", name="脑图大纲")
    expect(outline).to_be_focused()
    outline.fill("- 服务器\n  Linux 环境\n  - 迁移\n    完成验证")
    importer.get_by_role("button", name="导入", exact=True).click()
    expect(importer).to_be_hidden()
    imported = current()["topics"]
    server = imported["closed-other"]["childIds"][-1]
    assert imported[server]["text"] == "服务器"
    children = [imported[key] for key in imported[server]["childIds"]]
    assert [child["text"] for child in children] == ["Linux 环境", "迁移"]
    assert imported[children[1]["childIds"][0]]["text"] == "完成验证"
    history_action(page, "undo")
    page.locator("#canvas").press("M")
    page.locator("#mind-outline").click()
    expect(outline).to_be_focused()
    outline.press("Enter")
    assert outline.input_value() == "\n"
    importer.get_by_role("button", name="导入", exact=True).click()
    expect(importer.get_by_role("status")).to_have_text("请粘贴至少一行主题文字。")
    importer.get_by_role("button", name="关闭脑图导入").click()
    expect(importer).to_be_hidden()
    expect(page.locator("#canvas")).to_be_focused()
    page.locator("#mind-outline").click()
    expect(importer.get_by_role("status")).to_be_empty()
    outline.fill("独立脑图\n  一级主题\n    二级主题")
    importer.get_by_role("button", name="导入", exact=True).click()
    whole_doc = project()["document"]
    added_map = whole_doc["objects"][whole_doc["order"][-1]]
    assert added_map["topics"][added_map["rootId"]]["text"] == "独立脑图"
    history_action(page, "undo")

    load(data)
    original = current()
    topic("会议室预约", button="right")
    open_menu_group(page, "复制与导出")
    page.get_by_role("menuitem", name="复制为 Markdown", exact=True).click()
    expect(page.locator("#status")).to_contain_text("已复制为 Markdown")
    markdown = page.evaluate("navigator.clipboard.readText()")
    assert markdown.startswith("# 会议室预约\n\n") and "分时预约" in markdown
    assert current() == original
    topic("预约管理")
    action(structure, "复制为 Markdown")
    assert page.evaluate("navigator.clipboard.readText()").startswith("# 预约管理\n")
    close_options()
    topic("会议室预约")
    action(layout, "转换为 Markdown 文档")
    expect(page.locator("#status")).to_contain_text("已转换为 Markdown 文档")
    card = current()
    assert card["kind"] == "shape" and card["label"] == markdown
    assert card["at"] == original["origin"]
    open_object_menu(page)
    open_menu_group(page, "复制与导出").get_by_role("menuitem", name="复制为 Markdown", exact=True).click()
    assert page.evaluate("navigator.clipboard.readText()") == card["label"]
    open_object_menu(page).get_by_role("menuitem", name="转换为脑图", exact=True).click()
    expect(page.locator("#status")).to_contain_text("已转换为脑图")

    def outline(tree, key):
        topic = tree["topics"][key]
        return topic["text"], [outline(tree, child) for child in topic["childIds"]]

    restored = current()
    assert outline(restored, restored["rootId"]) == outline(original, original["rootId"])
    history_action(page, "undo")
    assert current() == card
    page.locator("#canvas").press("Shift+F10")
    page.get_by_role("menuitem", name="转换为脑图", exact=True).click()
    expect(page.locator("#status")).to_contain_text("已转换为脑图")
    assert outline(current(), current()["rootId"]) == outline(original, original["rootId"])

    # Exercise all selectable layouts. Legacy matrix documents are display-only.
    layouts = json.loads(check_output(["node", "--input-type=module", "-e",
        "import {MIND_LAYOUTS} from './core/document.ts'; console.log(JSON.stringify(MIND_LAYOUTS));"], cwd=root))
    layout_project = deepcopy(data)
    layout_project["document"]["objects"][map_id]["topics"]["dup-a"].pop("appearance", None)
    load(layout_project)
    for i, variant in enumerate(layouts):
        set_workspace_theme(page, "dark" if i % 2 else "light")
        select_map()
        expect(panel.locator("#mind-panel-title")).to_have_text("脑图")
        expect(panel.locator('[name="mindSkin"]')).to_have_count(3)
        expect(panel.locator('[name="mindPalette"]')).to_have_count(4)
        expect(panel.locator('[name="mindLayout"][value="matrix"]')).to_have_count(0)
        radio = page.locator(f'[name="mindLayout"][value="{variant}"]')
        show(layout, radio).check()
        expect(page.locator('[name="mindLayout"]')).to_have_count(len(layouts))
        expect(radio).to_be_checked()
        saved_layout = project()
        directional_layout = saved_layout["document"]["objects"][map_id]["layout"]
        assert saved_layout.get("mindLayouts", {}).get(map_id, directional_layout) == variant
        choices = panel.locator('fieldset.mind-choice:has(input[name="mindLayout"])')
        icons = choices.locator("svg")
        expect(icons).to_have_count(len(layouts))
        assert all(box == [46, 24] for box in icons.evaluate_all("els => els.map(el => [el.clientWidth, el.clientHeight])"))
        assert icons.evaluate_all("""els => els.every(el => {
            const topics = [...el.querySelectorAll("rect")];
            const color = getComputedStyle(el).color;
            return topics.length > 0 && topics.every(topic => {
                const {fill, stroke} = getComputedStyle(topic);
                return fill === color && stroke === "none";
            });
        })""")
        if i < 2:
            screenshot("layouts-dark" if i else "layouts-light")
            screenshot("layout-icons-dark" if i else "layout-icons-light", choices)
        choice(theme, "mindSkin", ("rounded", "square", "capsule")[i % 3])
        close_options()
        page.evaluate("window.topicPoints = {}")
        page.locator("#fit").click()
        topic("会议室预约")
        floating("会议室预约")
        if shots:
            screenshot(f"root-{variant}")

        topic("预约管理")
        focused("booking")
        branch_toolbar()
        expect(panel.locator('button[data-scope="structure"]')).to_be_visible()
        expect(show(look, page.locator('[name="topicFill"]'))).to_be_visible()
        close_options()
        topic("分时预约")
        focused("dup-a")
        branch_toolbar()
        underlined = variant in ("left", "right", "balanced")
        stroke = show(look, page.locator('[name="topicStroke"]'))
        expect(stroke).to_have_attribute("aria-label", "下划线颜色" if underlined else "描边颜色")
        expect(page.locator('[name="topicFill"]')).to_have_count(0 if underlined else 1)
        close_options()

        page.keyboard.down("Shift")
        topic("预约管理")
        page.keyboard.up("Shift")
        expect(panel.locator("#mind-panel-title")).to_have_text("主题选区")
        expect(panel.locator("#mind-panel-topic")).to_have_text("2 个主题")
        expect(panel.locator('[name="topicInk"]')).to_be_visible()
        expect(panel.locator('button[data-scope="structure"]')).to_have_count(0)
    select_map()
    page.locator("#canvas").press("Control+a")
    assert set(selection()["selection"]["ids"]) == {map_id, "archive-map"}
    expect(panel.locator("#mind-panel-title")).to_have_text("选区属性")
    expect(panel.locator('[name="topicInk"]')).to_be_visible()
    expect(panel.locator('[name="mindLayout"]')).to_have_count(0)

    page.set_viewport_size({"width":390,"height":780})
    set_workspace_theme(page, "dark")
    load(saved)
    select_map()
    expect(show(theme,page.locator('[name="mindPalette"][value="mint"]'))).to_be_checked()
    expect(bar).to_be_hidden()
    box=panel.bounding_box()
    assert box["x"]>0 and box["x"]+box["width"]<=391 and box["y"]>=0 and box["y"]+box["height"]<=781,box
    screenshot("narrow-dark-theme")
    action(layout, "选择中心主题")
    switch = page.get_by_role("group", name="脑图与大纲视图")
    expect(switch).to_be_visible()
    switch_box = switch.bounding_box()
    navigation = page.locator("#canvas-navigation").bounding_box()
    assert switch_box["x"] + switch_box["width"] <= navigation["x"]
    assert switch_box["y"] + switch_box["height"] <= dock.bounding_box()["y"]
    page.locator("#close-mind-properties").click()
    page.locator("#canvas").press("ArrowRight")
    focused("booking")
    branch_toolbar()
    page.locator("#canvas").focus()
    page.keyboard.press("Alt+F10")
    expect(panel.locator(":focus")).to_have_count(1)
    expect(panel.locator("#mind-panel-topic")).to_contain_text("预约管理")
    page.locator("#close-mind-properties").click()
    canvas = page.locator("#canvas")
    zoom = page.locator("#zoom-read")
    prior_zoom = zoom.inner_text()
    page.locator("#zoom-in").click()
    expect(zoom).not_to_have_text(prior_zoom)
    frame()
    branch_toolbar()
    box = dock.bounding_box()
    assert 0 <= box["x"] and box["x"] + box["width"] <= 391
    screenshot("narrow-dark-branch")
    canvas.click(position={"x": 20, "y": 194})
    expect(dock).to_be_hidden()
    expect(panel).to_be_hidden()
    expect(bar).to_be_hidden()
    assert not errors, errors
    print(f"Verified whole-map, root, branch, deep topic and batch property controls across {len(layouts)} layouts and all three skins.")
    print("Verified mind-map keyboard navigation, styling, ordering, folding, Markdown copy and conversion, undo/redo, and project reopen.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview", type=Path)
    parser.add_argument("--shots", type=Path)
    parser.add_argument("--quick-add-only", action="store_true")
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
        with professional_context(browser, viewport={"width":1440,"height":900}) as context:
            check(context.new_page(), args.preview, args.shots, args.quick_add_only)
