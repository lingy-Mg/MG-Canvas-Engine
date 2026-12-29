"""Verify scoped structure controls on one continuous trip through every layout."""
import argparse
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright
from project_test_utils import project_payload
from workspace_browser_controls import mind_action, open_mind_layout

ROOT = Path(__file__).resolve().parents[1]
H = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))
DIRECTIONS = {
    "tree": ("treeDirection", "left"), "logic": ("logicDirection", "left"),
    "org": ("orgDirection", "up"), "bracket": ("bracketDirection", "left"),
    "fishbone": ("fishboneDirection", "right"),
}
LAYOUTS = ("left", "balanced", "right", *DIRECTIONS, "grid", "timeline")
LABELS = ["测试分组", "预算", "邀请外部讲师", "现场布置清单", "复盘"]


def fixture(nested):
    def topic(key, text, children=(), **extra):
        return dict(id=key, text=text, childIds=list(children), collapsed=False, **extra)

    rows = [topic("group", "测试分组", ["a", "b", "c", "d"]),
            topic("a", "预算", date="2027-01-03"), topic("b", "邀请外部讲师", date="2027-01-09"),
            topic("c", "现场布置清单", date="2027-04-21"), topic("d", "复盘")]
    if nested:
        rows.extend([topic("root", "开课计划", ["group", "other"]),
                     topic("other", "后续跟进", ["leaf"], branchStructure=dict(
                         layout="grid", options=dict(gridColumns=3, gridAlignment="right"))),
                     topic("leaf", "回访")])
    diagram = H["mind"]("right")
    diagram.update(rootId="root" if nested else "group", topics={t["id"]: t for t in rows})
    if nested:
        diagram["structureOptions"] = dict(gridColumns=7, timelineFlow="horizontal")
    return H["project"](diagram)


def select_scope(board, data, title, nested=False):
    page = board.p
    panel = page.locator("#mind-quick-panel")
    board.open(data)
    board.label(title)
    if not panel.is_visible():
        page.locator("#toggle-mind-properties").click()
    if nested:
        panel.get_by_role("button", name="整个分支").click()
    elif panel.locator("#property-parent").is_visible():
        panel.locator("#property-parent").click()
    return panel


def check(board, nested, shots=None):
    page = board.p
    panel = select_scope(board, fixture(nested), "测试分组", nested)
    prefix = "branch-" if nested else ""

    def invoke(action):
        page.evaluate("a => window.dispatchEvent(new CustomEvent('mgcanvas-menu', {detail:a}))", action)
        board.frame()

    def read():
        return board.objects()["map"]

    def scope(diagram):
        return diagram["topics"]["group"].setdefault("branchStructure", {}) if nested else diagram

    def select(control, value):
        # select_option does not give the select the focus it gets on a real click.
        control.focus()
        control.select_option(str(value))

    def visible(name, labels):
        # Do not fit the board here. The new inspector or changed orientation
        # can obscure the focused topic, even after an undo.
        if labels:
            board.frame()
            hidden = page.evaluate("""labels => labels.filter(t =>
                document.elementFromPoint(...(paintedLabels[t] ?? [-1, -1]))?.id !== "canvas")""", labels)
            assert not hidden, (name, hidden)

    def exercise(name, apply, expected, labels=()):
        before = read()
        apply()
        board.frame()
        after = read()
        assert before != after, (name, "unchanged")
        assert after == expected, (name, after, expected)
        visible(name, labels)
        # Don't refocus the canvas. History must also work with a radio or select focused.
        for key, wanted in (("Control+z", before), ("Control+y", after)):
            page.keyboard.press(key)
            board.frame()
            assert read() == wanted, (name, key, read(), wanted)
            visible(name, labels)

    def choose(layout):
        expected = read()
        scope(expected)["layout"] = layout
        if nested:
            gallery = panel.locator('details[data-mi-fold="branch"]')
            if gallery.get_attribute("open") is None:
                gallery.locator("summary").click()
        else:
            open_mind_layout(panel)
        name = "branchStructure" if nested else "mindLayout"
        control = panel.locator(f'input[name={name}][value="{layout}"]')
        exercise(layout, control.check, expected)
        expect(control).to_be_checked()

    def set_value(name, value, reset=False):
        expected = read()
        target = scope(expected)
        if name == "fishboneDirection" and not nested:
            if reset:
                del target[name]
            else:
                target[name] = value
        else:
            key = "options" if nested else "structureOptions"
            options = target.setdefault(key, {})
            if reset:
                del options[name]
                if not options:
                    del target[key]
            else:
                options[name] = value
        selector = f'[name="{prefix}{name}"]'
        if name == "gridColumns":
            control = panel.locator('input[type="number"]' + selector)

            def enter_columns():
                control.fill(str(value))
                control.press("Enter")

            exercise(name, enter_columns, expected)
            expect(control).to_have_value(str(value))
        elif name == "timelineTicks":
            control = panel.locator("select" + selector)
            exercise(name, lambda: select(control, value), expected)
            expect(control).to_have_value(str(value))
        else:
            control = panel.locator(f'input{selector}[value="{value}"]')
            exercise(name, control.check, expected, LABELS if name.endswith("Direction") else ())
            expect(control).to_be_checked()

    def positions():
        board.canvas.focus()
        invoke("fit")
        return page.evaluate("labels => labels.map(text => paintedLabels[text])", LABELS)

    if nested:
        values = panel.locator("input[name=branchStructure]").evaluate_all("es => es.map(e=>e.value)")
        assert set(values) == set(LAYOUTS) | {""}
    else:
        values = panel.locator("input[name=mindLayout]").evaluate_all("es => es.map(e=>e.value)")
        assert set(values) == set(LAYOUTS)
    for layout in LAYOUTS:
        choose(layout)
        if layout in DIRECTIONS:
            field, value = DIRECTIONS[layout]
            before = positions()
            set_value(field, value)
            after = positions()
            axis = int(layout == "org")
            assert (before[2][axis]-before[0][axis])*(after[2][axis]-after[0][axis]) < 0, (layout, before, after)
            if layout == "fishbone":
                for flow, side in (("above", -1), ("below", 1)):
                    set_value("fishboneFlow", flow)
                    head, *causes = positions()
                    assert all(side * (p[1] - head[1]) > 0 for p in causes), (flow, head, causes)
                    assert all(a[0] < b[0] for a, b in zip(causes, causes[1:])), (flow, causes)
        elif layout == "grid":
            columns = panel.locator(f'input[name="{prefix}gridColumns"]')
            expect(columns).to_have_attribute("min", "1")
            expect(columns).to_have_attribute("max", "12")
            set_value("gridColumns", 12)
            fixed = read()
            for draft, key in (("5", "Escape"), ("0", "Enter"), ("13", "Enter")):
                columns.fill(draft)
                columns.press(key)
                expect(columns).to_have_value("12")
                assert read() == fixed
            set_value("gridColumns", 1)
            points = positions()
            assert all(a[1] < b[1] for a, b in zip(points, points[1:]))
            set_value("gridColumns", 2)
            set_value("gridAlignment", "left")
            left = positions()
            assert abs(left[1][1]-left[2][1]) < 2 and left[1][1] < left[3][1], left
            set_value("gridAlignment", "right")
            right = positions()
            assert abs((left[1][0]-left[3][0])-(right[1][0]-right[3][0])) > 5, (left, right)
        elif layout == "timeline":
            set_value("timelineFlow", "horizontal")
            horizontal = positions()
            assert horizontal[1][0] < horizontal[2][0] < horizontal[3][0]
            set_value("timelineFlow", "vertical")
            vertical = positions()
            assert vertical[1][1] < vertical[2][1] < vertical[3][1]
            for tick in ("day", "week", "month", "quarter", "year"):
                set_value("timelineTicks", tick)
            set_value("timelineScale", "equal")
            expect(panel.locator(f'[name="{prefix}timelineTicks"]')).to_be_hidden()
        else:
            group, a, b, *_ = positions()
            assert (a[0] < group[0]) == (layout == "left")
            assert (b[0] < group[0]) == (layout != "right")
        if shots:
            shots.mkdir(exist_ok=True, parents=True)
            page.screenshot(path=shots / (prefix + layout + ".png"))

    saved = read()
    page.evaluate("testFiles.exports.length = 0")
    invoke("project-export")
    page.wait_for_function("() => testFiles.exports[0]?.format === 'mgcanvas'")
    select_scope(board, project_payload(bytes(page.evaluate("testFiles.exports[0].bytes"))), "测试分组", nested)
    assert read() == saved
    for layout, (name, value) in DIRECTIONS.items():
        choose(layout)
        expect(panel.locator(f'input[name="{prefix}{name}"][value="{value}"]')).to_be_checked()
        fallback = "down" if layout == "org" else "left" if layout == "fishbone" else "right"
        set_value(name, fallback, reset=True)
        if layout == "fishbone":
            expect(panel.locator(f'input[name="{prefix}fishboneFlow"][value=below]')).to_be_checked()
            set_value("fishboneFlow", "paired", reset=True)
            head, *causes = positions()
            assert all((point[1] < head[1]) == (i % 2 == 0) for i, point in enumerate(causes))
    choose("timeline")
    expect(panel.locator(f'[name="{prefix}timelineScale"][value="equal"]')).to_be_checked()
    set_value("timelineScale", "calendar", reset=True)
    expect(panel.locator(f'[name="{prefix}timelineTicks"]')).to_have_value("year")
    set_value("timelineTicks", "auto", reset=True)
    set_value("timelineFlow", "off-axis", reset=True)
    choose("grid")
    expect(panel.locator(f'[name="{prefix}gridColumns"]')).to_have_value("2")
    expect(panel.locator(f'[name="{prefix}gridAlignment"][value="right"]')).to_be_checked()
    set_value("gridAlignment", "center", reset=True)
    set_value("gridColumns", "", reset=True)
    set_value("gridColumns", 2)
    invoke("fit")
    board.label("预算")
    grid = page.locator("#mind-grid-columns")
    expect(grid).to_be_visible()
    expect(grid).to_have_value("2")
    expected = read()
    scope(expected)["options" if nested else "structureOptions"]["gridColumns"] = 1
    exercise("toolbar columns", lambda: select(grid, "1"), expected)

    # Side radio buttons are attached to the individual child, not the map.
    data = fixture(nested)
    scope(data["document"]["objects"]["map"])["layout"] = "balanced"
    board.open(data)
    board.label("预算")
    visible("opening inspector", ["预算"])
    for side in ("left", "right", "auto"):
        expected = read()
        if side == "auto":
            del expected["topics"]["a"]["side"]
        else:
            expected["topics"]["a"]["side"] = side
        control = panel.locator(f'input[name=topicSide][value="{side}"]')
        exercise("topicSide", control.check, expected, ["预算"])
        expect(control).to_be_checked()
        group, a, *_ = positions()
        assert (a[0] < group[0]) == (side == "left")
    print("Verified all layouts, controls, history and reopen for", "nested branch" if nested else "whole map", flush=True)


def conversion(board):
    page = board.p
    diagram = H["mind"]("timeline")
    topics = diagram["topics"]
    topics["first"].update(date="2027-01-03", endDate="2027-01-09")
    panel = select_scope(board, H["project"](diagram), topics["root"]["text"])
    button = mind_action(panel, "转换为 Markdown 文档")
    revision = board.read()["revision"]
    for confirm in (False, True):
        prompts = []

        def handle(dialog):
            prompts.append((dialog.type, dialog.message))
            if confirm:
                dialog.accept()
            else:
                dialog.dismiss()

        page.once("dialog", handle)
        button.click()
        board.frame()
        (kind, message), = prompts
        assert kind == "confirm" and "日期" in message and "不会保留" in message, prompts
        assert "复制为 Markdown" in message
        if not confirm:
            assert board.read()["revision"] == revision and board.objects() == {"map": diagram}
    converted = board.objects()["map"]
    assert converted["kind"] == "shape" and converted["content"]["kind"] == "markdown"
    assert converted["label"] == "# 回归根主题\n\n- 分支一\n  - 分支一的子项\n- 分支二\n"
    page.keyboard.press("Control+z")
    board.frame()
    assert board.objects() == {"map": diagram}
    print("Verified Markdown conversion warning, cancellation and full undo for timelines.", flush=True)


def mixed_dates(board):
    page = board.p
    panel = page.locator("#mind-quick-panel")
    start, end = panel.locator("[name=topicDate]"), panel.locator("[name=topicEndDate]")
    dates = dict(date="2027-01-04", endDate="2027-01-07")
    for outer, middle, dated in (("logic", "timeline", False), ("timeline", "logic", False), ("timeline", "logic", True)):
        diagram = H["mind"](outer)
        topics = diagram["topics"] = {
            "root": dict(id="root", text="总览", childIds=["s"], collapsed=False),
            "s": dict(id="s", text="分组", childIds=["h"], collapsed=False, branchStructure=dict(layout=middle)),
            "h": dict(id="h", text="负责组", childIds=["k"], collapsed=False, branchStructure=dict(layout="org")),
            "k": dict(id="k", text="成员", childIds=[], collapsed=False),
        }
        if dated:
            topics["h"].update(dates)
        board.open(H["project"](diagram))
        board.label("负责组")
        # An independent org root is itself an item of the immediate parent layout.
        if middle != "timeline" and not dated:
            expect(start).to_be_hidden()
            expect(end).to_be_hidden()
            continue
        expect(start).to_be_visible()
        if not dated:
            expect(end).to_be_disabled()
            start.fill(dates["date"])
            expect(end).to_be_enabled()
            end.fill(dates["endDate"])
            topics["h"].update(dates)
        expect(start).to_have_value(dates["date"])
        expect(end).to_have_value(dates["endDate"])
        assert board.objects() == {"map": diagram}
        for direct in (False, True):
            if direct:
                start.focus()
                start.fill("")
            else:
                panel.get_by_role("button", name="清除日期").click()
            board.frame()
            del topics["h"]["date"], topics["h"]["endDate"]
            assert board.objects() == {"map": diagram}
            if middle == "timeline":
                expect(start).to_be_visible()
                expect(start).to_have_value("")
                expect(end).to_be_disabled()
            else:
                expect(start).to_be_hidden()
            page.keyboard.press("Control+z")
            board.frame()
            topics["h"].update(dates)
            assert board.objects() == {"map": diagram}
            expect(start).to_have_value(dates["date"])
            expect(end).to_have_value(dates["endDate"])
    print("Verified date ownership, clearing and undo at mixed timeline boundaries.", flush=True)


def calendar_reading(board, shots):
    page = board.p
    chart = H["mind"]("timeline")
    chart["topics"] = {
        key: dict(id=key, text=text, childIds=children, collapsed=False, **({"date": date} if date else {}))
        for key, text, children, date in (
            ("root", "春季排期", ["start", "end", "waiting"], ""),
            ("start", "招募", [], "2028-02-20"), ("end", "开幕", [], "2028-03-01"),
            ("waiting", "回访", ["call", "survey"], ""), ("call", "电话", ["notes"], ""),
            ("notes", "访谈记录", [], ""), ("survey", "问卷", [], ""),
        )
    }
    panel = select_scope(board, H["project"](chart), "春季排期")
    page.set_viewport_size({"width": 1610, "height": 1320})
    panel.locator('[name="timelineFlow"][value="vertical"]').check()
    page.evaluate("window.paintedLabels={}")
    page.locator("#fit").click()
    board.frame()
    page.wait_for_function("() => paintedLabels['2028-02-29'] && paintedLabels['访谈记录']")
    points = page.evaluate("paintedLabels")
    assert points["电话"][1] < points["回访"][1] < points["问卷"][1]
    assert abs(points["电话"][1] - points["访谈记录"][1]) < 4
    if shots:
        page.screenshot(path=shots / "vertical-leap-day.png")
    board.label("2028-02-29")
    dialog = page.get_by_role("dialog", name="新增时间点")
    expect(dialog.get_by_label("日期", exact=True)).to_have_value("2028-02-29")
    dialog.get_by_label("主题", exact=True).fill("闰日彩排")
    dialog.get_by_role("button", name="确定").click()
    expect(dialog).to_be_hidden()
    assert any(t["text"] == "闰日彩排" and t["date"] == "2028-02-29"
               for t in board.objects()["map"]["topics"].values())
    board.key("Control+z")
    assert board.objects()["map"]["topics"] == chart["topics"]
    print("Verified vertical tick editing on leap day, undo and grouped unscheduled topics.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=ROOT / "dist/desktop")
    parser.add_argument("--shots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as chrome, \
            H["desktop_context"](chrome, args.assets) as context:
        errors = []
        context.on("weberror", lambda e: errors.append(str(e.error)))
        editor = H["desktop_page"](context)
        editor.p.set_default_timeout(4000)
        for mixed in (True, False):
            check(editor, mixed, args.shots)
        conversion(editor)
        mixed_dates(editor)
        calendar_reading(editor, args.shots)
        assert not errors, errors
