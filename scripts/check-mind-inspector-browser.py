"""Exercise the mind map inspector through the desktop shell in headless Chrome."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import set_workspace_theme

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
    page.set_viewport_size(dict(width=1320, height=680))
    set_workspace_theme(page, "dark")
    expect(page.locator("html")).to_have_attribute("data-workspace-theme", "dark")
    diagram = mixed_map()
    ui.open(diagram, "实施步骤")
    expect(ui.single).to_have_attribute("aria-pressed", "true")
    expect(ui.branch).to_contain_text("整个分支")
    ui.single.press("ArrowRight")
    expect(ui.branch).to_be_focused()
    expect(ui.branch).to_have_attribute("aria-pressed", "true")
    expect(ui.panel.locator("#mind-panel-topic")).to_contain_text("4 个主题")
    expect(field("topicText")).to_be_hidden()
    expect(field("branchStructure")).to_have_value("timeline")
    expect(field("branch-timelineFlow", "vertical")).to_be_checked()
    expect(field("branch-timelineTicks")).to_have_value("week")
    expect(field("topicSide").first).to_be_hidden()
    expect(ui.scope("schedule")).to_have_count(0)
    expect(ui.scope("table")).to_have_count(0)
    expect(ui.scope("branch").locator("[name=mindDepth]")).to_be_visible()
    ui.snapshot("branch-dark", "branch", "actions")
    reset = ui.scope("branch").locator(".mi-heading > .mi-reset")
    expect(reset).to_have_attribute("title", "恢复当前布局的默认设置")
    reset.click()
    expected = deepcopy(diagram)
    expected["topics"]["first"]["branchStructure"]["options"] = dict(gridColumns=3)
    assert ui.read() == expected
    expect(reset).to_be_hidden()
    expect(field("branchStructure")).to_be_focused()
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

    width.scroll_into_view_if_needed()
    offset = ui.fields.evaluate("e=>e.scrollTop")
    assert offset > 0
    ui.branch.press("Home")
    expect(ui.single).to_be_focused()
    expect(field("topicText")).to_have_value("实施步骤")
    expect(ui.fields).to_have_js_property("scrollTop", 0)
    ui.single.press("End")
    expect(ui.branch).to_be_focused()
    expect(field("branch-topicInk")).to_be_visible()
    assert abs(ui.fields.evaluate("e=>e.scrollTop") - offset) < 2
    ui.single.click()
    text = field("topicText")
    text.fill("确认计划")
    ui.branch.click()
    expect(ui.branch).to_have_attribute("aria-pressed", "true")
    assert ui.read()["topics"]["first"]["text"] == "确认计划"
    ui.undo(diagram)
    print("Checked timeline branch scope, keyboard navigation, folded descendants, appearance and undo.", flush=True)


def topic_and_map(ui):
    page, board, field = ui.page, ui.board, ui.field
    page.set_viewport_size(dict(width=1440, height=900))
    set_workspace_theme(page, "light")
    expect(page.locator("html")).to_have_attribute("data-workspace-theme", "light")
    diagram = mixed_map("balanced")
    ui.open(diagram, "撰写草案")
    ui.snapshot("topic-light", "content", "schedule", "appearance")
    expect(field("topicDate")).to_have_value("2027-01-03")
    end = field("topicEndDate")
    end.fill("2027-01-08")
    board.canvas.focus()
    assert ui.read()["topics"]["leaf"]["endDate"] == "2027-01-08"
    ui.undo(diagram)
    expect(end).to_have_value("2027-01-06")
    field("topicAlign", "right").check()
    expected = ui.read()
    assert expected["topics"]["leaf"]["appearance"]["align"] == "right"
    assert [k for k, t in expected["topics"].items() if t.get("appearance")] == ["leaf"]
    ui.undo(diagram)

    board.label("实施步骤")
    ui.branch.click()
    expect(field("topicSide", "auto")).to_be_visible()
    field("topicSide", "left").check()
    assert ui.read()["topics"]["first"]["side"] == "left"
    ui.undo(diagram)
    board.label("事后回访")
    expect(ui.scope("schedule")).to_have_count(0)
    expect(ui.branch).to_be_hidden()
    expect(ui.fields).to_have_js_property("scrollTop", 0)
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
    ui.panel.locator("#property-parent").click()
    expect(field("mindLayout")).to_have_count(11)
    expect(field("mindLayout", "balanced")).to_be_checked()
    expect(ui.scope("schedule")).to_have_count(0)
    expect(ui.scope("table")).to_have_count(0)
    ui.snapshot("map-light", "layout", "spacing", "levels", "colors", "actions")
    field("mindLayout", "right").check()
    right = ui.read()
    assert right["layout"] == "right"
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
    board.key("Control+Shift+l")
    expect(ui.panel.get_by_role("button", name="解锁所选对象")).to_be_visible()
    expect(ui.fields.locator("input:enabled:visible,textarea:enabled:visible,select:enabled:visible")).to_have_count(0)
    assert ui.read() == diagram
    ui.panel.get_by_role("button", name="解锁所选对象").click()
    expect(field("mindLayout", "balanced")).to_be_enabled()
    expect(field("mindLayout", "balanced")).to_be_checked()
    print("Checked date fields, side ownership, multi-selection, spacing, undo and lock.", flush=True)


def table_columns(ui):
    board, field = ui.board, ui.field
    diagram = H["mind"]("tree-table")
    topics = diagram["topics"]
    topics["root"]["structureData"] = dict(columns=[dict(id="owner", title="负责人")])
    topics["first"]["structureData"] = dict(cells=dict(owner="小陈"))
    topics["leaf"]["structureData"] = dict(cells=dict(owner="小李"))
    ui.open(diagram, "分支一")
    expect(ui.scope("schedule")).to_have_count(0)
    cell = field("treeValue-owner")
    expect(cell).to_have_value("小陈")
    cell.fill("小陈、老林")
    board.canvas.focus()
    assert ui.read()["topics"]["first"]["structureData"]["cells"]["owner"] == "小陈、老林"
    ui.undo(diagram)
    ui.panel.locator("#property-parent").click()
    ui.panel.locator(".mi-column-add").click()
    board.frame()
    columns = ui.read()["topics"]["root"]["structureData"]["columns"]
    assert len(columns) == 2
    slug = columns[-1]["id"]
    column = field("treeColumn-" + slug)
    expect(column).to_be_focused()
    assert column.evaluate("e => e.value.length > 0 && e.selectionStart === 0 && e.selectionEnd === e.value.length")
    ui.page.keyboard.insert_text("审核人")
    ui.page.keyboard.press("Enter")
    board.frame()
    assert ui.read()["topics"]["root"]["structureData"]["columns"][-1] == dict(id=slug, title="审核人")
    for direction, index in (("left", 0), ("right", 1)):
        column.locator("..").locator(".mi-column-" + direction).click()
        board.frame()
        expect(column).to_be_focused()
        assert ui.read()["topics"]["root"]["structureData"]["columns"][index]["id"] == slug
    saved = ui.read()
    revision = board.read()["revision"]
    remove = field("treeColumn-owner").locator("..").locator(".mi-column-delete")
    remove.click()
    ask = ui.panel.locator(".mi-column-confirm")
    expect(ask).to_be_visible()
    expect(ask).to_contain_text("负责人")
    expect(ask).to_contain_text("2 个有内容的单元格")
    expect(ask.get_by_role("button", name="取消")).to_be_focused()
    ui.snapshot("table-delete", "table")
    ui.page.keyboard.press("Escape")
    expect(ask).to_be_hidden()
    expect(remove).to_be_focused()
    assert board.read()["revision"] == revision and ui.read() == saved
    remove.click()
    ask.locator(".mi-column-delete").click()
    board.frame()
    expect(column).to_be_focused()
    expect(field("treeColumn-owner")).to_have_count(0)
    rows = ui.read()["topics"]
    for key in ("first", "leaf"):
        assert "owner" not in rows[key].get("structureData", {}).get("cells", {})
    ui.undo(saved)
    expect(field("treeColumn-owner")).to_have_value("负责人")
    print("Checked row edits, direct column rename, focus after reorder, cancel, delete and restore.", flush=True)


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
    buttons.last.scroll_into_view_if_needed()
    ui.snapshot("touch-transfer-en", "transfer")
    ui.single.tap()
    expect(ui.field("topicText")).to_be_visible()
    ui.panel.locator("#property-parent").tap()
    ui.snapshot("touch-map-en", "layout", "spacing", "colors")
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
                    short_touch(Inspector(context, args.shots))
                else:
                    inspector = Inspector(context, args.shots)
                    branch_controls(inspector)
                    topic_and_map(inspector)
                    table_columns(inspector)
                assert not errors, errors
