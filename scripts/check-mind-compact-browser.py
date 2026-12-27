"""Check the compact mind-map controls and Lite placement in headless desktop Chrome."""
import argparse
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
helpers = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))
SIZES = ((360, 650), (390, 700), (430, 760), (740, 390))


def visible_control(control):
    # A normal Playwright click scrolls a clipped toolbar button into view.
    # Check the initial position first, including toolbars over the canvas.
    expect(control).to_be_in_viewport(ratio=.99)
    assert control.evaluate("""el => {
        const b = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
    }"""), control
    return control


def check_picker(board):
    page = board.p
    if not page.locator("#tool-mind").is_visible():
        page.locator("#toggle-creation").click()
    page.locator("#tool-mind").click()
    opener, menu = page.locator("#mind-create-layout"), page.locator("#mind-create-menu")
    visible_control(opener).click()
    choices = menu.locator("button")
    expect(choices).to_have_count(11)
    expect(menu.locator("[aria-pressed=true]")).to_be_focused()
    for choice in choices.all():
        visible_control(choice)
    layouts = choices.evaluate_all("buttons => buttons.map(b => b.id.slice('mind-create-'.length))")
    assert "matrix" not in layouts
    return layouts


def cancel_picker(board):
    page = board.p
    page.keyboard.press("Escape")
    expect(page.locator("#mind-create-menu")).to_be_hidden()
    expect(page.locator("#mind-create-layout")).to_be_focused()
    expect(page.locator("#tool-mind")).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("Escape")
    expect(board.canvas).to_be_focused()
    expect(page.locator("#tool-mind")).to_have_attribute("aria-pressed", "false")


def place(board, layout, title, y=.55):
    page = board.p
    page.keyboard.press("m")
    expect(page.locator("#mind-format-tools [data-menu=mind-density]")).to_be_hidden()
    visible_control(page.locator("#mind-create-layout")).click()
    visible_control(page.locator("#mind-create-" + layout)).click()
    page.mouse.click(page.viewport_size["width"] * .43, page.viewport_size["height"] * y)
    field = page.locator(".node-editor textarea")
    expect(field).to_be_focused()
    field.fill(title)
    field.press("Enter")
    expect(board.canvas).to_be_focused()
    board.frame()


def empty_table(board, shot):
    page = board.p
    place(board, "tree-table", "交付清单")
    original, = board.objects().values()
    assert original["layout"] == "tree-table" and len(original["topics"]) == 1
    root = original["rootId"]
    assert not original["topics"][root].get("structureData", {}).get("columns")
    add = visible_control(page.locator("#mind-add-column"))
    shot("empty-tree-table")
    add.click()
    cell = page.locator(".table-cell-editor textarea")
    expect(cell).to_be_focused()
    visible_control(cell).fill("负责人")
    cell.press("Tab")
    expect(cell).to_have_value("")
    visible_control(cell).fill("刘莎")
    cell.press("Enter")
    expect(board.canvas).to_be_focused()

    def data():
        return board.objects()[original["id"]]["topics"][root]["structureData"]

    column, = data()["columns"]
    assert column["title"] == "负责人" and data()["cells"][column["id"]] == "刘莎"
    # Do not refocus the canvas here. Losing keyboard focus breaks the next
    # undo even when the document has a perfectly valid history.
    page.keyboard.press("Control+z")
    assert data()["columns"] == [column] and not data().get("cells")
    page.keyboard.press("Control+y")
    assert data()["cells"][column["id"]] == "刘莎"
    shot("filled-tree-table")


def timeline(board, shot):
    page = board.p
    board.open(helpers["project"](helpers["mind"]("timeline")))
    board.label("分支一")

    def visible_topic(topic_id):
        board.frame()
        assert board.read()["selection"]["focusedTopic"]["topicId"] == topic_id
        text = board.objects()["map"]["topics"][topic_id]["text"]
        page.wait_for_function("""label => {
            const point = paintedLabels[label];
            return point && document.elementFromPoint(...point)?.id === 'canvas';
        }""", arg=text)

    add = visible_control(page.locator("#mind-add-time"))
    schedule = visible_control(page.locator("#mind-schedule"))
    shot("timeline")
    visible_topic("first")
    page.keyboard.press("F2")
    name = page.locator(".node-editor textarea")
    expect(name).to_be_focused()
    visible_control(name).press("Escape")
    visible_topic("first")
    for key, order in (("Alt+ArrowDown", ["second", "first"]), ("Alt+ArrowUp", ["first", "second"])):
        page.keyboard.press(key)
        board.frame()
        assert board.objects()["map"]["topics"]["root"]["childIds"] == order
        visible_topic("first")
    page.keyboard.press("ArrowRight")
    visible_topic("leaf")
    page.keyboard.press("ArrowLeft")
    visible_topic("first")
    for command, title in ((add, "新增时间点"), (schedule, "排期管理")):
        command.click()
        dialog = page.locator("#mind-timeline-dialog")
        expect(dialog).to_be_visible()
        expect(dialog).to_contain_text(title)
        page.keyboard.press("Escape")
        expect(dialog).to_be_hidden()


def lite_layouts(board, layouts, shot):
    page = board.p
    page.mouse.click(*page.evaluate("paintedLabels['交付清单']"), button="right")
    page.locator("#arrange-menu").get_by_text("选择整图", exact=True).click()
    assert board.read()["selection"]["focusedTopic"] is None
    visible_control(page.locator("#mind-format-tools [data-menu=mind-density]")).click()
    panel = page.locator("#inspector")
    select = panel.locator("select[name=mindLayout]")
    assert select.locator("option").evaluate_all("opts => opts.map(o => o.value)") == layouts
    for layout in layouts:
        select.select_option(layout)
        board.frame()
        expect(select).to_have_value(layout)
        expect(panel).to_be_in_viewport(ratio=.99)
        visible_control(select)
        assert panel.evaluate("""p => p.scrollWidth <= p.clientWidth + 1 &&
          [...p.querySelectorAll('input,button,select')].every(el => {
            const b = el.getBoundingClientRect();
            return !b.width || b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight;
          })"""), layout
        if layout == "timeline":
            shot("lite-layouts")
    page.keyboard.press("Escape")
    expect(panel).to_be_hidden()


def verify(browser, assets, shots, width, height, lite=False):
    with helpers["desktop_context"](browser, assets) as context:
        errors = []
        context.on("weberror", lambda error: errors.append(str(error.error)))
        board = helpers["desktop_page"](context)
        page = board.p
        page.set_default_timeout(4500)
        page.set_viewport_size(dict(width=width, height=height))
        if lite:
            page.locator("#desktop-settings-open").click()
            page.locator("#switch-workspace-mode").click()
            expect(page.locator("#workspace")).to_have_attribute("data-mode", "lite")
        board.frame()

        def shot(name):
            if shots:
                board.frame()
                page.screenshot(path=shots / f"{width}x{height}-{name}.png")

        layouts = check_picker(board)
        shot("creation")
        cancel_picker(board)
        empty_table(board, shot)
        if lite:
            old = board.objects()
            place(board, "logic", "下一张脑图", .75)
            objects = board.objects()
            assert all(objects[key] == value for key, value in old.items())
            assert [obj["layout"] for key, obj in objects.items() if key not in old] == ["logic"]
            board.open(helpers["project"](*old.values()))
            lite_layouts(board, layouts, shot)
        else:
            timeline(board, shot)
        assert not errors, errors
        print(f"Verified {width}x{height} {'Lite' if lite else 'Pro'} mind-map controls.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=ROOT / "dist/desktop")
    parser.add_argument("--shots", type=Path)
    args = parser.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as chrome:
        verify(chrome, args.assets, args.shots, 320, 760, lite=True)
        for width, height in SIZES:
            verify(chrome, args.assets, args.shots, width, height)
