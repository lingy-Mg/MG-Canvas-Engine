"""Measure the five structured mind maps with asymmetric branches on the real Chrome canvas."""
import argparse
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OPTIONS = run_path(str(ROOT / "scripts/check-mind-options-browser.py"))
H = OPTIONS["H"]
TITLE = "审校计划"
HEADINGS = ["初审", "复核", "归档"]
GRID = list("甲乙丙丁戊己庚")


def fixture(layout, tall=False):
    diagram = H["mind"](layout)
    topics = {}

    def add(key, text, children=(), **extra):
        topics[key] = dict(id=key, text=text, childIds=list(children), collapsed=False, **extra)

    if layout == "grid":
        add("root", TITLE, [f"cell{i}" for i in range(len(GRID))])
        for i, label in enumerate(GRID):
            add(f"cell{i}", label + ("\n逐\n项\n查" if tall else ""),
                appearance=dict(width=88 if tall else 196))
    else:
        add("root", TITLE, ["first", "review", "archive"])
        items = ["封面", "目录", "正文", "插图", "附录", "页码", "索引", "引文", "署名"]
        add("first", HEADINGS[0], [f"item{i}" for i in range(len(items))])
        add("review", HEADINGS[1])
        add("archive", HEADINGS[2])
        for i, text in enumerate(items):
            add(f"item{i}", text, appearance=dict(width=(88, 120, 154)[i % 3]))
    diagram.update(topics=topics)
    return H["project"](diagram)


def check(board, shots):
    page = board.p

    def points(labels):
        board.canvas.focus()
        page.locator("#fit").click()
        board.frame()
        page.wait_for_function("labels => labels.every(t => paintedLabels[t])", arg=labels)
        return page.evaluate("labels => labels.map(t => paintedLabels[t])", labels)

    def capture(name):
        if shots:
            shots.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=shots / (name + ".png"))

    for layout in ("tree", "logic", "org", "bracket"):
        page.evaluate("window.paintedLabels = {}")
        panel = OPTIONS["select_scope"](board, fixture(layout), TITLE)
        labels = [TITLE, *HEADINGS, "封面", "目录", "署名"]
        axis = int(layout == "org")
        cross = 1 - axis
        root, first, review, archive, cover, contents, end = points(labels)
        if layout == "tree":
            # A whole group must end with a larger break than two short leaves.
            assert review[1] - end[1] > contents[1] - cover[1] > 0
        else:
            # A large family does not create a blank gap between short headings.
            d1 = review[cross] - first[cross]
            d2 = archive[cross] - review[cross]
            assert d1 > 0 and abs(d1 - d2) < 2, (layout, d1, d2)
            assert cover[cross] < first[cross] < review[cross] < end[cross]
        capture(layout)
        name, reverse = OPTIONS["DIRECTIONS"][layout]
        field = panel.locator(f'input[name="{name}"][value="{reverse}"]')
        page.evaluate("window.paintedLabels = {}")
        field.check()
        expect(field).to_be_checked()
        after = points(labels)
        assert (cover[axis] - root[axis]) * (after[4][axis] - after[0][axis]) < 0, (layout, root, cover, after)
        capture(layout + "-reverse")
        board.key("Control+z")
        expect(field).not_to_be_checked()
        board.key("Control+y")
        expect(field).to_be_checked()
        points(labels)
        board.label(HEADINGS[0])
        board.key("F2")
        editor = page.locator(".node-editor textarea")
        expect(editor).to_have_value(HEADINGS[0])
        editor.fill("校稿")
        editor.press("Enter")
        assert board.objects()["map"]["topics"]["first"]["text"] == "校稿"
        board.key("Control+z")
        assert board.objects()["map"]["topics"]["first"]["text"] == HEADINGS[0]
        print(f"{layout} verified asymmetric spacing, direction, topic editing and undo")

    def columns():
        positions = points(GRID)
        return sum(abs(y - positions[0][1]) < 2 for _, y in positions)

    for tall, expected in ((False, 2), (True, 4)):
        page.evaluate("window.paintedLabels = {}")
        panel = OPTIONS["select_scope"](board, fixture("grid", tall), TITLE)
        control = panel.locator('input[name="gridColumns"]')
        expect(control).to_have_value("")
        auto = columns()
        assert auto == expected, (tall, auto)
        variant = "tall" if tall else "wide"
        capture("grid-" + variant)
        page.evaluate("window.paintedLabels = {}")
        preset = panel.locator('.topic-measure:has([name="gridColumns"]) .topic-presets button[value="3"]')
        preset.click()
        expect(control).to_have_value("3")
        assert columns() == 3
        capture(f"grid-{variant}-fixed")
        page.evaluate("window.paintedLabels = {}")
        board.key("Control+z")
        expect(control).to_have_value("")
        assert columns() == auto
        page.evaluate("window.paintedLabels = {}")
        board.key("Control+y")
        expect(control).to_have_value("3")
        assert columns() == 3
        print(f"grid {variant} verified automatic {auto} columns, explicit three columns and undo")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=ROOT / "dist/desktop")
    parser.add_argument("--shots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as chrome:
        with H["desktop_context"](chrome, args.assets) as context:
            errors = []
            context.on("weberror", lambda error: errors.append(str(error.error)))
            check(H["desktop_page"](context), args.shots)
            assert not errors, errors
