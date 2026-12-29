"""Exercise the mind map inspector through the desktop shell in headless Chrome."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import mind_action, set_workspace_theme

ROOT = Path(__file__).resolve().parents[1]
H = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))


def mixed_map(layout="right"):
    diagram = H["mind"](layout)
    topics = diagram["topics"]
    topics["root"]["text"] = "项目计划"
    topics["first"].update(text="实施步骤", childIds=["leaf", "launch"], branchStructure=dict(
        layout="timeline", options=dict(timelineFlow="vertical", timelineTicks="week", gridColumns=3)))
    topics["leaf"].update(text="撰写草案", date="2027-01-03", endDate="2027-01-06",
                          collapsed=True, childIds=["review"])
    topics["review"] = dict(id="review", text="复核要求", childIds=[], collapsed=False)
    topics["launch"] = dict(id="launch", text="上线发布", date="2027-01-12", childIds=[], collapsed=False)
    topics["second"]["text"] = "事后回访"
    return diagram


class Inspector:
    def __init__(self, context, shots):
        self.board = H["desktop_page"](context)
        self.page = self.board.p
        self.page.set_default_timeout(4000)
        self.panel = self.page.locator("#mind-quick-panel")
        self.fields = self.panel.locator("#mind-panel-fields")
        self.single = self.panel.locator('[data-scope="appearance"]')
        self.branch = self.panel.locator('[data-scope="structure"]')
        self.shots = shots

    def open(self, diagram, target):
        project = H["project"](diagram)
        key = "mind-inspector-" + diagram["layout"]
        project["document"]["id"] = key
        self.page.locator("#project-picker").set_input_files(dict(name="验收.mgcanvas",
            mimeType="application/json", buffer=json.dumps(project, ensure_ascii=False).encode()))
        self.page.wait_for_function("""async key =>
            (await mgCanvasTools.callTool('canvas_read',{detail:'full'})).structuredContent.board.id === key""", arg=key)
        self.page.locator("#fit").click()
        self.board.frame()
        self.board.label(target)
        if not self.panel.is_visible():
            self.page.locator("#toggle-mind-properties").click()
        expect(self.panel).to_be_visible()

    def scope(self, name):
        return self.panel.locator(f'.mi-group[data-mi="{name}"]:visible')

    def field(self, name, value=None):
        return self.panel.locator(f'[name="{name}"]' + (f'[value="{value}"]' if value is not None else ""))

    def read(self):
        return self.board.objects()["map"]

    def undo(self, previous):
        self.board.key("Control+z")
        assert self.read() == previous

    def keyboard_choice(self, name):
        choices = self.field(name)
        for choice in choices.all():
            tooltip = choice.get_attribute("title")
            assert tooltip, (name, choice.input_value())
            expect(choice).to_have_accessible_name(tooltip)
            expect(choice.locator("..").locator("svg, i").first).to_be_visible()
        selected = self.panel.locator(f'input[name="{name}"]:checked')
        previous, value = self.read(), selected.input_value()
        selected.focus()
        self.page.keyboard.press("ArrowRight")
        expect(selected).not_to_have_value(value)
        expect(selected).to_be_focused()
        changed = self.read()
        assert changed != previous
        self.page.keyboard.press("Control+z")
        expect(selected).to_have_value(value)
        expect(selected).to_be_focused()
        assert self.read() == previous
        return changed

    def compact(self, title, subtitle):
        expect(self.panel.locator("#mind-panel-title")).to_have_text(title)
        expect(self.panel.locator("#mind-panel-topic")).to_have_text(subtitle)
        expect(self.panel.locator('[name="topicText"], .node-picture-actions')).to_have_count(0)
        actions = self.scope("actions").locator('details[data-mi-fold="actions"]')
        expect(actions).to_have_js_property("open", False)
        expect(actions.locator("button:visible")).to_have_count(0)
        content, viewport = self.fields.evaluate("e => [e.scrollHeight, e.clientHeight]")
        assert content <= viewport + 1, (title, subtitle, content, viewport)

    def snapshot(self, name, *groups):
        self.board.frame()
        for group in groups:
            expect(self.scope(group).first).to_be_visible()
        dimensions = self.panel.evaluate("""panel => {
          const fields = panel.querySelector('#mind-panel-fields'), r = panel.getBoundingClientRect();
          const issues = [];
          if (r.left < -1 || r.right > innerWidth+1 || r.top < -1 || r.bottom > innerHeight+1)
            issues.push(['panel', r.toJSON()]);
          if (fields.clientHeight < 44 || fields.scrollWidth > fields.clientWidth+1)
            issues.push(['fields', fields.clientHeight, fields.clientWidth, fields.scrollWidth]);
          for (const input of fields.querySelectorAll('.choice-strip input[type=radio]')) {
            if (!input.getClientRects().length) continue;
            const sample = input.nextElementSibling;
            if (!sample.querySelector('svg,i') || sample.innerText.trim() || !input.title || !input.getAttribute('aria-label'))
              issues.push(['choice', input.name, input.value]);
          }
          for (const button of fields.querySelectorAll('.topic-measure:has([name$=topicWidth]) .topic-presets button')) {
            if (button.getClientRects().length && (!button.querySelector('svg') || button.innerText || !button.title.includes(button.value)))
              issues.push(['wrap width', button.value]);
          }
          for (const node of panel.querySelectorAll('.mi-heading, .mi-caption, [data-scope], button, summary, input, textarea, select')) {
            if (!node.getClientRects().length) continue;
            const box = node.getBoundingClientRect();
            if (box.width > 1 && (box.left < r.left-1 || box.right > r.right+1))
              issues.push(['outside', node.name || node.innerText, box.x, box.width]);
            if (node.matches('.mi-heading,.mi-caption,[data-scope]') && node.scrollWidth > node.clientWidth+1)
              issues.push(['clipped', node.innerText, node.clientWidth, node.scrollWidth]);
          }
          return issues;
        }""")
        assert not dimensions, (name, dimensions)
        if self.shots:
            self.shots.mkdir(parents=True, exist_ok=True)
            self.panel.screenshot(path=self.shots / f"{name}.png")


def branch_controls(ui):
    page, board, field = ui.page, ui.board, ui.field
    page.set_viewport_size(dict(width=1320, height=768))
    set_workspace_theme(page, "dark")
    expect(page.locator("html")).to_have_attribute("data-workspace-theme", "dark")
    diagram = mixed_map()
    ui.open(diagram, "实施步骤")
    expect(ui.single).to_have_attribute("aria-pressed", "true")
    ui.compact("脑图主题", "一级 · 实施步骤")
    expect(field("topicDate")).to_be_visible()
    expect(field("topicEndDate")).to_be_hidden()
    expect(ui.panel.locator(".mind-reset:visible,.topic-inherit:visible")).to_have_count(0)
    ui.snapshot("topic-dark", "appearance")
    expect(ui.branch).to_contain_text("整个分支")
    ui.single.press("ArrowRight")
    expect(ui.branch).to_be_focused()
    expect(ui.branch).to_have_attribute("aria-pressed", "true")
    ui.compact("整个分支", "4 个主题 · 实施步骤")
    expect(field("topicWidth")).to_be_hidden()
    expect(ui.scope("actions").locator('[data-topic-action="delete"]')).to_have_count(1)
    expect(ui.scope("actions")).not_to_contain_text("新增子主题")
    expect(field("branchStructure", "timeline")).to_be_checked()
    expect(ui.scope("branch").locator(".mi-layout-preview")).to_be_visible()
    expect(field("branch-timelineFlow", "vertical")).to_be_checked()
    expect(field("branch-timelineTicks")).to_have_value("week")
    expect(field("topicSide").first).to_be_hidden()
    expect(ui.scope("schedule")).to_have_count(0)
    expect(ui.scope("branch").locator("[name=mindDepth]")).to_be_visible()
    ui.snapshot("branch-dark", "branch", "actions")
    page.set_viewport_size(dict(width=1320, height=680))
    reset = ui.scope("branch").locator(".mi-heading > .mi-reset")
    expect(reset).to_have_attribute("title", "恢复当前布局的默认设置")
    reset.click()
    expected = deepcopy(diagram)
    expected["topics"]["first"]["branchStructure"]["options"] = dict(gridColumns=3)
    assert ui.read() == expected
    expect(reset).to_be_hidden()
    expect(ui.scope("branch").locator("summary")).to_be_focused()
    expect(field("branch-timelineFlow", "off-axis")).to_be_checked()
    expect(field("branch-timelineTicks")).to_have_value("auto")
    page.keyboard.press("Control+z")
    board.frame()
    assert ui.read() == diagram
    expect(reset).to_be_visible()
    expect(field("branch-timelineFlow", "vertical")).to_be_checked()
    expect(field("branch-timelineTicks")).to_have_value("week")
    field("branch-timelineScale", "equal").check()
    expect(field("branch-timelineTicks")).to_be_hidden()
    assert ui.read()["topics"]["first"]["branchStructure"]["options"]["timelineScale"] == "equal"
    page.keyboard.press("Control+z")
    board.frame()
    assert ui.read() == diagram
    expect(ui.branch).to_have_attribute("aria-pressed", "true")
    expect(field("branch-timelineTicks")).to_have_value("week")

    move = ui.panel.locator('details[data-mi-fold="move"]')
    expect(move.locator("summary")).to_be_visible()
    move.locator("summary").click()
    expect(move.get_by_role("button", name="下移", exact=True)).to_be_enabled()
    move.get_by_role("button", name="下移", exact=True).press("Escape")
    expect(move.locator("summary")).to_be_focused()
    expect(move.locator("button:visible")).to_have_count(0)
    look = ui.panel.locator('details[data-mi-fold="branch-look"]')
    look.locator("summary").click()
    width = field("branch-topicWidth")
    width.fill("144")
    width.press("Enter")
    ui.snapshot("branch-look", "appearance")
    affected = ("first", "leaf", "review", "launch")
    current = ui.read()
    assert current["topics"]["leaf"]["collapsed"]
    for key in affected:
        assert current["topics"][key]["appearance"]["width"] == 144
    for key in ("root", "second"):
        assert current["topics"][key] == diagram["topics"][key]
    ui.undo(diagram)
    expect(width).to_be_visible()
    field("branch-topicAlign", "right").check()
    assert all(ui.read()["topics"][key]["appearance"]["align"] == "right" for key in affected)
    ui.undo(diagram)
    color = field("branch-topicInk")
    color.fill("#d25034")
    color.press("Enter")
    painted = ui.read()
    assert all(painted["topics"][key]["appearance"]["textColor"].lower() == "#d25034" for key in affected)
    look.get_by_role("button", name="恢复自动字色", exact=True).click()
    assert ui.read() == diagram
    ui.undo(painted)
    ui.undo(diagram)

    ui.fields.evaluate("e=>e.scrollTop=e.scrollHeight")
    offset = ui.fields.evaluate("e=>e.scrollTop")
    assert offset > 0
    ui.branch.press("Home")
    expect(ui.single).to_be_focused()
    expect(field("topicWidth")).to_be_visible()
    expect(ui.fields).to_have_js_property("scrollTop", 0)
    ui.single.press("End")
    expect(ui.branch).to_be_focused()
    expect(field("branch-topicInk")).to_be_visible()
    assert abs(ui.fields.evaluate("e=>e.scrollTop") - offset) < 2
    ui.single.click()
    # Committing a local draft by clicking the branch tab must not apply it to descendants.
    ui.scope("actions").locator("summary").click()
    field("topicWidth").fill("128")
    ui.branch.click()
    expect(ui.branch).to_have_attribute("aria-pressed", "true")
    expect(ui.scope("actions").locator("details")).to_have_js_property("open", False)
    assert [key for key, topic in ui.read()["topics"].items() if topic.get("appearance")] == ["first"]
    assert ui.read()["topics"]["first"]["appearance"]["width"] == 128
    ui.undo(diagram)
    ui.single.click()
    expect(ui.scope("actions").locator("details")).to_have_js_property("open", True)
    mind_action(ui.panel, "添加备注").click()
    note = page.get_by_role("textbox", name="备注内容")
    expect(note).to_be_focused()
    note.fill("确认负责人")
    note.press("Control+Enter")
    assert ui.read()["topics"]["first"]["note"] == "确认负责人"
    expect(mind_action(ui.panel, "编辑备注")).to_be_enabled()
    ui.undo(diagram)
    board.key("F2")
    text = page.locator(".node-editor textarea")
    expect(text).to_be_focused()
    text.fill("确认计划")
    text.press("Enter")
    expect(ui.panel.locator("#mind-panel-topic")).to_have_text("一级 · 确认计划")
    assert ui.read()["topics"]["first"]["text"] == "确认计划"
    ui.undo(diagram)
    print("Checked branch scope, keyboard navigation, folded descendants, local notes, inline rename and undo.", flush=True)


def topic_and_map(ui):
    page, board, field = ui.page, ui.board, ui.field
    page.set_viewport_size(dict(width=1440, height=900))
    set_workspace_theme(page, "light")
    expect(page.locator("html")).to_have_attribute("data-workspace-theme", "light")
    diagram = mixed_map("balanced")
    ui.open(diagram, "撰写草案")
    ui.compact("脑图主题", "已折叠 · 撰写草案")
    ui.snapshot("topic-light", "schedule", "appearance")
    expect(field("topicDate")).to_have_value("2027-01-03")
    end = field("topicEndDate")
    end.fill("2027-01-08")
    board.canvas.focus()
    assert ui.read()["topics"]["leaf"]["endDate"] == "2027-01-08"
    ui.undo(diagram)
    expect(end).to_have_value("2027-01-06")
    expected = ui.keyboard_choice("topicAlign")
    assert expected["topics"]["leaf"]["appearance"]["align"] == "right"
    assert [k for k, t in expected["topics"].items() if t.get("appearance")] == ["leaf"]

    board.label("实施步骤")
    ui.branch.click()
    expect(field("topicSide", "auto")).to_be_visible()
    field("topicSide", "left").check()
    assert ui.read()["topics"]["first"]["side"] == "left"
    ui.undo(diagram)
    board.label("事后回访")
    ui.compact("脑图主题", "一级 · 事后回访")
    ui.snapshot("leaf-light", "appearance")
    expect(ui.scope("schedule")).to_have_count(0)
    expect(ui.branch).to_be_hidden()
    expect(ui.fields).to_have_js_property("scrollTop", 0)
    # The first blur reveals reset controls. It must not move the summary out from under the pointer.
    actions = ui.scope("actions").locator('details[data-mi-fold="actions"]')
    for name, key, value in (("topicWidth", "width", 143), ("topicInk", "textColor", "#332233")):
        field(name).fill(str(value))
        actions.locator("summary").click()
        expect(actions).to_have_js_property("open", True)
        assert ui.read()["topics"]["second"]["appearance"][key] == value
        if key == "textColor":
            ui.snapshot("leaf-custom-light", "appearance", "actions")
        actions.locator("summary").click()
        ui.undo(diagram)
    page.keyboard.down("Shift")
    board.label("实施步骤")
    page.keyboard.up("Shift")
    expect(ui.panel.locator("#mind-panel-topic")).to_have_text("2 个主题")
    expect(ui.branch).to_be_hidden()
    expect(field("topicText")).to_be_hidden()
    ui.snapshot("multi-light", "appearance")
    field("topicAlign", "right").check()
    changed = ui.read()
    assert {k for k, t in changed["topics"].items()
            if t.get("appearance", {}).get("align") == "right"} == {"first", "second"}
    ui.undo(diagram)

    board.label("项目计划")
    ui.compact("脑图主题", "中心 · 项目计划")
    expect(ui.branch).to_be_hidden()
    expect(field("mindDepth")).to_have_count(0)
    expect(ui.panel.locator('[data-topic-action="balance"]')).to_have_count(0)
    ui.snapshot("center-light", "appearance")
    ui.panel.locator("#property-parent").click()
    ui.compact("脑图", "6 个主题 · 项目计划")
    expect(field("mindDepth")).to_be_visible()
    expect(ui.panel.locator('[data-topic-action="balance"]')).to_be_visible()
    expect(field("mindLayout")).to_have_count(10)
    expect(field("mindLayout", "balanced")).to_be_checked()
    expect(field("mindLayout").first).to_be_hidden()
    preview = ui.scope("layout").locator("summary .mi-subtitle")
    expect(preview).to_have_text("双向")
    expect(preview.locator(".mind-layout-glyph")).to_be_visible()
    expect(ui.scope("schedule")).to_have_count(0)
    ui.snapshot("map-light", "layout", "spacing", "levels", "colors", "actions")
    expect(ui.panel.locator(".mind-swatches")).to_have_count(4)
    expect(ui.panel.locator(".mind-swatches rect")).to_have_count(24)
    assert ui.keyboard_choice("mindSkin")["skin"] == "square"
    assert ui.keyboard_choice("mindPalette")["theme"] == "mint"
    gallery = ui.scope("layout").locator("summary")
    gallery.press("Enter")
    expect(field("mindLayout", "balanced")).to_be_visible()
    ui.snapshot("gallery-light", "layout")
    # Rebuilding the gallery must not redirect the next arrow to canvas nudging.
    field("mindLayout", "balanced").focus()
    for key, layout in (("ArrowRight", "right"), ("ArrowRight", "tree"), ("Control+z", "right")):
        page.keyboard.press(key)
        expect(field("mindLayout", layout)).to_be_checked()
        expect(field("mindLayout", layout)).to_be_focused()
        assert ui.read() == {**diagram, "layout": layout}
    page.keyboard.press("Escape")
    expect(gallery).to_be_focused()
    expect(field("mindLayout", "right")).to_be_hidden()
    right = ui.read()
    expect(preview).to_have_text("向右")
    compact = field("mindDensity", "compact")
    compact.check()
    spacing = field("mindSpacing")
    expect(spacing).to_have_value("10")
    spacing.fill("14")
    spacing.press("Enter")
    assert ui.read()["density"]["compact"] == 14
    scale = field("mindScale")
    scale.fill("160")
    scale.press("Escape")
    expect(scale).to_have_value("100")
    board.key("Control+z")
    expect(spacing).to_have_value("10")
    ui.undo(right)
    ui.undo(diagram)
    expect(preview).to_have_text("双向")
    board.key("Control+Shift+l")
    expect(ui.panel.get_by_role("button", name="解锁所选对象")).to_be_visible()
    expect(ui.fields.locator("input:enabled:visible,textarea:enabled:visible,select:enabled:visible")).to_have_count(0)
    assert ui.read() == diagram
    ui.panel.get_by_role("button", name="解锁所选对象").click()
    expect(field("mindLayout", "balanced")).to_be_enabled()
    expect(field("mindLayout", "balanced")).to_be_checked()
    print("Checked date fields, side ownership, multi-selection, spacing, undo and lock.", flush=True)


def single_topic_map(ui):
    diagram = H["mind"]()
    diagram["topics"] = {"root": dict(id="root", text="中心主题", childIds=[], collapsed=False)}
    ui.open(diagram, "中心主题")
    ui.panel.locator("#property-parent").click()
    ui.compact("脑图", "1 个主题 · 中心主题")
    expect(ui.field("mindDepth")).to_have_count(0)
    expect(ui.field("mindSpacing")).to_have_count(0)
    expect(ui.field("mindDensity")).to_have_count(0)
    expect(ui.field("mindScale")).to_be_visible()
    expect(ui.panel.locator("#fold")).to_have_count(0)
    ui.snapshot("empty-map-light", "layout", "actions")
    mind_action(ui.panel, "选择中心主题").click()
    ui.compact("脑图主题", "中心主题")
    assert ui.read() == diagram


def layout_and_levels(ui):
    page, board, field = ui.page, ui.board, ui.field
    page.set_viewport_size(dict(width=1240, height=680))
    diagram = mixed_map("fishbone")
    ui.open(diagram, "项目计划")
    ui.panel.locator("#property-parent").click()
    gallery = ui.scope("layout").locator("summary")
    expect(field("mindLayout", "fishbone")).to_be_hidden()
    levels = ui.scope("levels")
    expect(levels.locator(".mi-depth-count")).to_have_text("可见 5/6")
    flow = field("fishboneFlow", "below")
    flow.check()
    expect(flow).to_be_checked()
    expect(field("mindLayout", "fishbone")).to_be_hidden()
    assert ui.read()["structureOptions"]["fishboneFlow"] == "below"
    ui.snapshot("fishbone-folded", "layout", "levels")
    reset = ui.scope("layout").locator(".mi-reset")
    reset.click()
    expect(gallery).to_be_focused()
    expect(field("mindLayout", "fishbone")).to_be_hidden()
    expect(field("fishboneFlow", "paired")).to_be_checked()
    assert ui.read() == diagram
    field("mindDepth").select_option("1")
    board.frame()
    expect(levels.locator(".mi-depth-count")).to_have_text("可见 3/6")
    ui.undo(diagram)
    expect(levels.locator(".mi-depth-count")).to_have_text("可见 5/6")
    gallery.click()
    expect(field("mindLayout", "fishbone")).to_be_checked()

    diagram = H["mind"]("logic")
    diagram["topics"] = {str(i): dict(id=str(i), text="层级" + str(i), collapsed=i == 1,
                                     childIds=[str(i + 1)] if i < 20 else []) for i in range(21)}
    diagram["rootId"] = "0"
    ui.open(diagram, "层级0")
    ui.panel.locator("#property-parent").click()
    depth, exact = field("mindDepth"), field("mindExactDepth")
    expect(depth).to_have_value("1")
    assert depth.locator("option").count() < 20
    depth.select_option("custom")
    expect(exact).to_be_focused()
    exact.fill("15")
    exact.press("Escape")
    expect(depth).to_have_value("1")
    assert ui.read() == diagram
    depth.select_option("custom")
    exact.fill("15")
    exact.press("Enter")
    board.frame()
    expect(depth).to_have_value("15")
    expect(levels.locator(".mi-depth-count")).to_have_text("可见 16/21")
    assert ui.read()["topics"]["15"]["collapsed"]
    depth.scroll_into_view_if_needed()
    ui.snapshot("deep-level", "levels")
    ui.undo(diagram)
    expect(depth).to_have_value("1")
    print("Checked folded layout gallery, fishbone placement, visibility counts and precise depth.", flush=True)


def touch_layouts(ui):
    page, board, field = ui.page, ui.board, ui.field
    page.set_viewport_size(dict(width=740, height=490))
    ui.open(mixed_map("balanced"), "项目计划")
    ui.panel.locator("#property-parent").tap()
    settings = {
        "left": ("mindDensity", "compact"), "right": ("mindDensity", "loose"),
        "balanced": ("mindDensity", "compact"), "tree": ("treeDirection", "left"),
        "org": ("orgDirection", "up"), "logic": ("logicDirection", "left"),
        "bracket": ("bracketDirection", "left"), "grid": ("gridAlignment", "left"),
        "timeline": ("timelineFlow", "vertical"), "fishbone": ("fishboneFlow", "above"),
    }
    header = ui.scope("layout").locator("summary")
    count = ui.scope("levels").locator(".mi-depth-count")
    previews = set()
    for layout, (name, value) in settings.items():
        header.tap()
        choice = field("mindLayout", layout)
        caption = choice.locator("..").inner_text().strip()
        choice.tap()
        board.frame()
        assert ui.read()["layout"] == layout
        header.tap()
        expect(header.locator(".mi-subtitle")).to_have_text(caption)
        preview = header.locator(".mi-layout-preview")
        expect(preview).to_be_visible()
        drawing = preview.inner_html()
        assert drawing and drawing not in previews, layout
        previews.add(drawing)
        option = field(name, value)
        option.tap()
        board.frame()
        expect(option).to_be_checked()
        expect(field("mindLayout", layout)).to_be_hidden()
        if layout == "grid":
            ui.panel.locator('.topic-measure:has([name=gridColumns]) button[value="3"]').tap()
            expect(field("gridColumns")).to_have_value("3")
            assert ui.read()["structureOptions"]["gridColumns"] == 3
        header.scroll_into_view_if_needed()
        ui.snapshot(f"touch-{layout}-en", "layout")
        if name != "mindDensity":
            ui.scope("layout").locator(".mi-reset").tap()
            expect(option).not_to_be_checked()
        field("mindDepth").select_option("1")
        board.frame()
        expect(count).to_have_text("3/6 visible")
        field("mindDepth").select_option("all")
        board.frame()
        expect(count).to_have_text("6/6 visible")
    print("Checked all ten folded layout panels, per-layout controls, resets and depth changes by touch.", flush=True)


def short_touch(ui):
    page, board = ui.page, ui.board
    page.set_viewport_size(dict(width=1024, height=490))
    expect(page.locator("html")).to_have_attribute("lang", "en")
    ui.open(mixed_map(), "实施步骤")
    ui.branch.tap()
    expect(ui.scope("branch").locator("[name=mindDepth]")).to_be_visible()
    ui.snapshot("touch-branch-en", "branch", "actions")
    expect(ui.branch).to_have_attribute("aria-pressed", "true")
    assert not any("\u4e00" <= ch <= "\u9fff" for ch in ui.fields.inner_text()), ui.fields.inner_text()
    horizontal = ui.field("branch-timelineFlow", "horizontal")
    horizontal.tap()
    board.frame()
    expect(horizontal).to_be_checked()
    assert ui.read()["topics"]["first"]["branchStructure"]["options"]["timelineFlow"] == "horizontal"
    transfer = ui.panel.locator("details[data-mi-fold=transfer]")
    transfer.locator("summary").tap()
    buttons = transfer.locator("button:visible")
    expect(buttons).to_have_count(2)
    expect(buttons.last).to_be_in_viewport(ratio=0.95)
    expect(buttons.first).to_be_in_viewport(ratio=0.95)
    ui.snapshot("touch-transfer-en", "transfer")
    ui.single.tap()
    expect(ui.field("topicText")).to_have_count(0)
    expect(ui.field("topicWidth")).to_be_visible()
    ui.snapshot("touch-topic-en", "appearance")
    ui.panel.locator("#property-parent").tap()
    ui.snapshot("touch-map-en", "layout", "spacing", "colors")
    ui.scope("layout").locator("summary").tap()
    ui.field("mindLayout", "grid").tap()
    expect(ui.field("gridColumns")).to_be_visible()
    assert ui.read()["layout"] == "grid"
    print("Checked touch navigation, short viewport, English labels and layout changes.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=ROOT / "dist/desktop")
    parser.add_argument("--shots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        for touch in (False, True):
            with H["desktop_context"](browser, args.assets, has_touch=touch) as context:
                errors = []
                context.on("weberror", lambda error: errors.append(str(error.error)))
                if touch:
                    context.add_init_script("""if (top === window && location.protocol === 'http:')
                        localStorage.setItem('mg-canvas:workspace-language','en')""")
                    inspector = Inspector(context, args.shots)
                    short_touch(inspector)
                    touch_layouts(inspector)
                else:
                    inspector = Inspector(context, args.shots)
                    branch_controls(inspector)
                    topic_and_map(inspector)
                    single_topic_map(inspector)
                    layout_and_levels(inspector)
                assert not errors, errors
