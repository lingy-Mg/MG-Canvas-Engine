"""After npm run desktop:assets. Exercise the native canvas through real pointer events in Chrome."""
from datetime import date, timedelta
import json
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright
from project_test_utils import project_payload

ROOT = Path(__file__).resolve().parents[1]
QA = ROOT / "dist/qa/gantt-canvas"
helpers = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))


def shot(board, name):
    board.p.mouse.move(7, 8)
    board.frame()
    board.p.screenshot(path=QA / (name + ".png"))


def insert(board):
    page = board.p
    page.set_viewport_size(dict(width=1650, height=930))
    board.open(helpers["project"]())
    tool, field = page.locator("#tool-gantt"), page.locator("#gantt-cell-editor")
    page.locator("#table-picker").click()
    tool.click()
    page.mouse.move(220, 230)
    expect(page.locator("#placement-preview")).to_have_attribute("data-kind", "gantt")
    board.key("Escape")
    assert not board.objects()
    page.locator("#table-picker").click()
    tool.click()
    page.mouse.click(220, 230)
    board.frame()
    original, = board.objects().values()
    assert original["kind"] == "gantt" and len(original["tasks"]) == 4
    key = original["id"]

    def obj():
        return board.objects()[key]

    def xy(x, y):
        return board.at((original["at"]["x"] + x, original["at"]["y"] + y))

    def click(x, y):
        page.mouse.click(*xy(x, y))
        board.frame()

    def fill(x, y, value, enter="Enter"):
        click(x, y)
        expect(field).to_be_focused()
        field.fill(value)
        field.press(enter)

    expect(page.locator("#mind-gantt-dialog")).to_be_hidden()
    shot(board, "insert")
    fill(105, 26, "活动计划")
    assert obj()["title"] == "活动计划"
    click(92, 127)
    field.fill("草稿")
    field.dispatch_event("keydown", {"key": "Enter", "isComposing": True})
    expect(field).to_be_focused()
    field.press("Escape")
    assert obj()["tasks"] == original["tasks"]
    fill(92, 127, "方案评审", "Tab")
    expect(field).to_have_attribute("aria-label", "负责人")
    field.fill("陈平")
    field.press("Enter")
    fill(405, 127, "40")
    assert obj()["tasks"][0]["owner"] == "陈平" and obj()["tasks"][0]["progress"] == 40
    click(22, 127)
    assert obj()["tasks"][0]["progress"] == 100
    board.key("Control+z")
    assert obj()["tasks"][0]["progress"] == 40
    start = date.fromisoformat(original["tasks"][0]["date"])
    fill(301, 127, str(start + timedelta(days=2)))
    assert obj()["tasks"][0]["endDate"] == str(start + timedelta(days=4))
    board.key("Control+z")
    fill(359, 127, "7")
    assert obj()["tasks"][0]["endDate"] == str(start + timedelta(days=6))
    board.key("Control+z")
    fill(90, 282, "交接")
    assert len(obj()["tasks"]) == 5 and obj()["height"] == 342
    board.drag(xy(530, 279), xy(633, 279))
    new = obj()["tasks"][-1]
    assert new["text"] == "交接" and new["date"] < new["endDate"]
    click(448, 279)
    detail = page.locator(".gantt-task")
    expect(detail).to_be_visible()
    detail.get_by_role("button", name="删除任务").click()
    detail.get_by_role("button", name="确认删除").click()
    assert len(obj()["tasks"]) == 4 and obj()["height"] == 304
    board.drag(xy(400, 25), xy(356, 86))
    assert obj()["at"]["x"] == original["at"]["x"] - 44 and obj()["at"]["y"] == original["at"]["y"] + 61
    board.key("Control+z")
    board.drag(xy(1040, 304), xy(1010, 360))
    assert obj()["width"] == 1010 and obj()["height"] == 360
    board.key("Control+z")
    board.key("Control+s")
    expect(board.status).to_contain_text("已保存")
    saved = project_payload(page.evaluate("testFiles.saves.at(-1).encoded"))
    before = obj()
    assert saved["document"]["schemaVersion"] == 13
    board.open(saved)
    assert obj() == before
    board.key("Control+a")
    board.key("Delete")
    page.locator("#table-picker").click()
    tool.click()
    board.drag((950, 530), (270, 260))
    other, = board.objects().values()
    zoom = board.read()["viewport"]["zoom"]
    assert other["kind"] == "gantt" and abs(other["width"] * zoom - 680) <= zoom
    assert abs(other["height"] * zoom - 270) <= zoom


def board_tasks(board):
    # An existing board binding must behave like a chart without acquiring a private row list.
    page = board.p
    page.set_viewport_size(dict(width=1680, height=974))
    view = dict(kind="shape", shape="rect", id="chart", at=dict(x=0, y=0), width=1040, height=266,
                rotation=0, cornerRadius=10, label="开馆排期", fill="#ffffff", stroke="#aba9a5", interaction=dict(version=1, kind="gantt"))
    plan = dict(kind="mindmap", id="plan", origin=dict(x=300, y=450), layout="right", rootId="root", topics={
        "root": dict(id="root", text="冬日书房", childIds=["a", "b"], collapsed=True),
        "a": dict(id="a", text="布展", childIds=[], collapsed=False, date="2026-12-23", endDate="2026-12-25"),
        "b": dict(id="b", text="开馆", childIds=[], collapsed=False, date="2026-12-28"),
    })
    data = helpers["project"](view, plan)
    data["document"]["schemaVersion"] = 9
    board.open(data)
    field = page.locator("#gantt-cell-editor")
    page.mouse.click(*board.at((390, 25)))
    expect(page.locator("#mind-quick-panel")).to_contain_text("全板任务")
    page.mouse.click(*board.at((405, 165)))
    expect(field).to_be_focused()
    field.fill("45")
    field.press("Tab")
    expect(field).to_have_value("开馆")
    expect(page.locator("#mind-panel-topic")).to_contain_text("开馆")
    expect(page.locator("#property-geometry")).to_have_count(0)
    field.press("Escape")
    board.drag(board.at((604, 165)), board.at((684, 165)))
    row = board.objects()["plan"]["topics"]["a"]
    assert row["task"]["progress"] == 45 and row["date"] == "2026-12-25" and row["endDate"] == "2026-12-27"
    assert "tasks" not in board.objects()["chart"]
    board.key("Control+z")
    assert board.objects()["plan"]["topics"]["a"]["date"] == "2026-12-23"
    board.key("Control+y")
    board.key("Control+s")
    expect(board.status).to_contain_text("已保存")
    saved = project_payload(page.evaluate("testFiles.saves.at(-1).encoded"))
    board.open(saved)
    assert board.objects()["plan"]["topics"]["a"] == row
    assert board.objects()["chart"]["interaction"] == view["interaction"]


def schedule(board):
    page = board.p
    page.set_viewport_size(dict(width=1680, height=974))
    board.open(json.loads((ROOT / "docs/fixtures/Canvas-Gantt.mgcanvas").read_bytes()))
    shot(board, "canvas-dark")
    page.locator("#desktop-theme-toggle").click()
    shot(board, "canvas")
    chart = board.objects()["schedule"]
    assert not any(o["kind"] == "mindmap" for o in board.objects().values())

    def task(key):
        return next(t for t in board.objects()["schedule"]["tasks"] if t["id"] == key)

    def click(x, y):
        page.mouse.click(*board.at((x, y)))
        board.frame()

    def drag(x, dx, cancel=False):
        def cancel_preview():
            label = "2026-12-21 — 2026-12-27  ·  7 天"
            assert page.evaluate("label => !!paintedLabels[label]", label)
            page.screenshot(path=QA / "dragging.png")
            page.keyboard.press("Escape")

        board.drag(board.at((x, 317)), board.at((x + dx, 317)),
                   before_release=cancel_preview if cancel else None)

    click(110, 317)
    expect(page.locator("#gantt-cell-editor")).to_be_focused()
    shot(board, "inline")
    page.keyboard.press("Escape")
    drag(842, 56, True)
    assert board.objects()["schedule"] == chart
    drag(842, 56)
    assert task("shelves")["date"] == "2026-12-21" and task("shelves")["endDate"] == "2026-12-27"
    assert board.objects()["schedule"]["at"] == chart["at"]
    shot(board, "rescheduled")
    board.key("Control+z")
    assert board.objects()["schedule"] == chart
    board.key("Control+y")
    click(1180, 700)
    dialog = page.locator("#mind-gantt-dialog")
    expect(dialog.locator(".gantt-resolve")).to_contain_text("将顺延 4 项")
    dialog.get_by_role("button", name="确认顺延").click()
    assert task("open")["date"] == "2027-01-05"
    dialog.get_by_role("button", name="关闭甘特图").click()
    board.key("Control+z")
    board.key("Control+z")
    assert board.objects()["schedule"] == chart
    drag(749, 28)
    assert task("shelves")["date"] == "2026-12-20" and task("shelves")["endDate"] == "2026-12-25"
    board.key("Control+z")
    drag(930, -28)
    assert task("shelves")["date"] == "2026-12-19" and task("shelves")["endDate"] == "2026-12-24"
    board.key("Control+z")
    page.locator("#zoom-out").click()
    board.frame()
    drag(842, 56)
    assert task("shelves")["date"] == "2026-12-21"
    board.key("Control+z")
    click(842, 317)
    detail = page.locator(".gantt-task")
    expect(detail).to_be_visible()
    detail.get_by_label("任务进度", exact=True).fill("65")
    detail.get_by_role("button", name="应用", exact=True).click()
    assert task("shelves")["progress"] == 65
    click(1208, 28)
    expect(dialog).to_be_visible()
    expect(dialog.locator('[data-task="shelves"] .gantt-percent')).to_have_text("65%")
    for fmt in ("csv", "svg"):
        dialog.get_by_label("导出甘特图").select_option(fmt)
        expect(dialog.locator("footer output")).to_contain_text("已导出")
        content = bytes(page.evaluate("testFiles.exports.at(-1).bytes"))
        assert "书架制作与进场" in content.decode("utf-8")
        (QA / ("chart." + fmt)).write_bytes(content)
    dialog.get_by_role("button", name="关闭甘特图").click()
    assert board.objects()["handoff"]["from"]["objectId"] == "schedule"


if __name__ == "__main__":
    QA.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        for check in (insert, board_tasks, schedule):
            with helpers["desktop_context"](browser, ROOT / "dist/desktop") as context:
                errors = []
                context.on("weberror", lambda error: errors.append(str(error.error)))
                board = helpers["desktop_page"](context)
                try:
                    check(board)
                    assert not errors, errors
                except Exception:
                    print(errors)
                    shot(board, "failure")
                    raise
                print(check.__name__, "passed", browser.version)
