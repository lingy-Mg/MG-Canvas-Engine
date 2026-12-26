"""Exercise mind-map and canvas Gantt charts in the desktop workbench. Run after npm run desktop:assets."""
import csv
from datetime import date, timedelta
from io import StringIO
import json
from pathlib import Path
from runpy import run_path
import xml.etree.ElementTree as ET

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import set_workspace_theme
from project_test_utils import project_payload

ROOT = Path(__file__).resolve().parents[1]
QA = ROOT / "dist/qa/gantt"
helpers = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))


def shot(board, name):
    board.p.mouse.move(7, 8)
    board.frame()
    board.p.screenshot(path=QA / (name + ".png"))


def date_refresh(board):
    page = board.p
    page.set_viewport_size(dict(width=1590, height=926))
    board.open(json.loads((ROOT / "docs/fixtures/Gantt-Opening.mgcanvas").read_bytes()))
    board.label("冬日书房 · 开馆计划")

    def noon(day):
        page.clock.set_fixed_time(page.evaluate("day=>new Date(2026,11,day,12).getTime()/1000", day))

    noon(16)
    page.evaluate("""()=>{
      const delay=window.setTimeout,clear=window.clearTimeout,repeat=window.setInterval;
      const alarms=new Map();
      window.setTimeout=(cb,ms,...args)=>{
        const id=delay(cb,ms,...args);
        if(ms>60000)alarms.set(id,{cb,ms});
        return id;
      };
      window.clearTimeout=id=>{alarms.delete(id);clear(id)};
      window.setInterval=(cb,ms,...args)=>{
        if(ms===60000)throw Error('Unexpected minute polling');
        return repeat(cb,ms,...args);
      };
      window.dayAlarms=()=>[...alarms.values()].map(a=>a.ms);
      window.advanceDay=()=>alarms.values().next().value.cb();
    }""")
    page.locator("#mind-gantt").click()
    dialog = page.locator("#mind-gantt-dialog")
    dialog.get_by_role("button", name="日", exact=True).click()
    today = dialog.locator("[data-today=true]")
    expect(today).to_have_attribute("title", "2026-12-16")
    assert page.evaluate("dayAlarms()") == [43200000]
    noon(17)
    page.evaluate("advanceDay()")
    expect(today).to_have_attribute("title", "2026-12-17")
    page.evaluate("window.__MGCANVAS_MINIMIZED__=true;dispatchEvent(new Event('mgcanvas-window-visibility'))")
    assert not page.evaluate("dayAlarms()")
    noon(18)
    page.evaluate("window.__MGCANVAS_MINIMIZED__=false;dispatchEvent(new Event('mgcanvas-window-visibility'))")
    expect(today).to_have_attribute("title", "2026-12-18")
    assert page.evaluate("dayAlarms()") == [43200000]
    dialog.get_by_role("button", name="关闭甘特图").click()
    page.wait_for_function("!dayAlarms().length")


def opening(board):
    page = board.p
    sample = json.loads((ROOT / "docs/fixtures/Gantt-Opening.mgcanvas").read_bytes())
    page.set_viewport_size(dict(width=1590, height=926))
    board.open(sample)
    board.label("冬日书房 · 开馆计划")
    page.screenshot(path=QA / "entry.png")
    page.locator("#mind-gantt").click()
    dialog = page.locator("#mind-gantt-dialog")
    task = page.locator(".gantt-task")
    scroll = dialog.locator(".gantt-scroll")

    def row(key):
        return dialog.locator(f'[data-task="{key}"]')

    def topics():
        return board.objects()["opening"]["topics"]

    def button(name, scope=dialog):
        return scope.get_by_role("button", name=name, exact=True)

    expect(dialog.locator(".gantt-row")).to_have_count(15)
    expect(dialog.locator(".gantt-link")).to_have_count(10)
    expect(dialog.locator(".gantt-stats strong")).to_have_text("39%")
    shot(board, "dark")
    button("关闭甘特图").click()
    set_workspace_theme(page, "light")
    page.locator("#mind-gantt").click()
    shot(board, "light")
    # The SVG viewport must never extend the scroll height as it follows the visible rows.
    initial = scroll.evaluate("el=>el.scrollHeight")
    for _ in range(3):
        scroll.evaluate("el=>el.scrollTop=el.scrollHeight")
        board.frame()
        assert scroll.evaluate("el=>el.scrollHeight") == initial
    scroll.evaluate("el=>el.scrollTop=0")
    button("折叠 现场搭建").click()
    expect(row("shelves")).to_have_count(0)
    dialog.get_by_label("搜索任务").fill("书架")
    expect(dialog.locator(".gantt-row")).to_have_count(2)
    # Exports always include hidden rows.
    for fmt in ("csv", "svg"):
        dialog.get_by_label("导出甘特图").select_option(fmt)
        expect(dialog.locator("footer output")).to_contain_text("已导出")
        content = bytes(page.evaluate("testFiles.exports.at(-1).bytes"))
        (QA / ("opening." + fmt)).write_bytes(content)
        if fmt == "csv":
            records = list(csv.reader(StringIO(content.decode("utf-8-sig"))))
            assert len(records) == 16 and records[-1][4] == "读者反馈整理"
        else:
            assert content.startswith(b"<?xml ") and content.endswith(b"</svg>\n")
            assert "正式开馆" in "".join(ET.fromstring(content).itertext())
    button("清除筛选").click()
    button("展开 现场搭建").click()
    button("依赖线").click()
    expect(dialog.locator(".gantt-link")).to_have_count(0)
    button("依赖线").click()
    button("日").click()
    bar = row("shelves").locator(".gantt-bar")

    def drag(control, dx, cancel=False):
        box = control.bounding_box()
        x, y = box["x"] + box["width"]/2, box["y"] + box["height"]/2
        board.drag((x, y), (x+dx, y), before_release=(lambda: page.keyboard.press("Escape")) if cancel else None)

    drag(bar, 72, True)
    assert topics()["shelves"]["date"] == "2026-12-19"
    drag(bar.locator('[data-mode="finish"]'), -36)
    assert topics()["shelves"]["endDate"] == "2026-12-24"
    page.keyboard.press("Control+z")
    drag(bar.locator('[data-mode="start"]'), 36)
    assert topics()["shelves"]["date"] == "2026-12-20"
    button("撤销").click()
    drag(bar, 72)
    assert topics()["shelves"]["date"] == "2026-12-21"
    button("按依赖顺延").click()
    expect(dialog.locator(".gantt-resolve")).to_contain_text("将顺延 4 项")
    assert topics()["open"]["date"] == "2027-01-03"
    shot(board, "shift")
    button("确认顺延").click()
    assert topics()["open"]["date"] == "2027-01-05"
    page.keyboard.press("Control+z")
    assert topics()["open"]["date"] == "2027-01-03"
    page.keyboard.press("Control+y")
    assert topics()["open"]["date"] == "2027-01-05"
    bar.click()
    task.get_by_label("任务进度", exact=True).fill("85")
    task.get_by_label("工期（天）").fill("5")
    shot(board, "task")
    task.locator('input[type="search"]').fill("现场验收")
    task.locator(".gantt-options label").filter(has_text="现场验收").click()
    button("应用", task).click()
    expect(task.get_by_role("alert")).to_contain_text("循环")
    assert topics()["shelves"]["task"]["progress"] == 35
    task.locator(".gantt-options label").filter(has_text="现场验收").click()
    task.locator('input[type="search"]').fill("")
    page.keyboard.press("Escape")
    expect(task).to_be_visible()
    page.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
    confirm = page.get_by_role("dialog", name="任务修改尚未应用")
    button("继续编辑", confirm).click()
    expect(task.get_by_label("任务进度", exact=True)).to_have_value("85")
    button("应用", task).click()
    assert topics()["shelves"]["task"]["progress"] == 85
    assert topics()["shelves"]["endDate"] == "2026-12-25"
    row("space").get_by_role("checkbox").check()
    assert all(topics()[key]["completed"] for key in ("shelves", "stock", "lights", "ready"))
    button("撤销").click()
    button("新增子任务 现场搭建").click()
    name_field = task.locator("textarea")
    name_field.dispatch_event("compositionstart")
    name_field.fill("手册交接")
    name_field.dispatch_event("keydown", {"key":"Enter", "ctrlKey":True, "isComposing":True})
    expect(task).to_be_visible()
    name_field.dispatch_event("compositionend", {"data":"手册交接"})
    button("里程碑", task).click()
    task.locator('input[type="date"]').fill("2027-01-03")
    button("添加", task).click()
    new = topics()["space"]["childIds"][-1]
    assert topics()[new]["text"] == "手册交接" and "endDate" not in topics()[new]
    row(new).locator(".gantt-title").click()
    button("删除任务", task).click()
    button("确认删除", task).click()
    assert new not in topics()
    page.keyboard.press("Control+s")
    expect(dialog.locator("footer output")).to_contain_text("已保存工程")
    saved = project_payload(page.evaluate("testFiles.saves.at(-1).encoded"))
    button("关闭甘特图").click()
    assert board.objects()["opening"]["layout"] == "right"
    board.open(saved)
    assert topics()["shelves"]["task"]["progress"] == 85
    assert topics()["open"]["date"] == "2027-01-05"
    board.label("冬日书房 · 开馆计划")
    page.locator(".mind-view-switch").get_by_text("大纲", exact=True).click()
    page.locator("#mind-gantt").click()
    page.set_viewport_size(dict(width=390, height=770))
    shot(board, "narrow")
    assert scroll.evaluate("e=>e.clientWidth-e.querySelector('.gantt-columns').offsetWidth") > 120
    page.keyboard.press("Escape")
    expect(page.locator(".mind-outline-document")).to_be_visible()
    page.set_viewport_size(dict(width=1360, height=860))
    page.locator("#mind-gantt").click()
    row("lights").locator(".gantt-start").click()
    button("定位到脑图").click()
    expect(dialog).to_be_hidden()
    expect(page.locator(".mind-outline-document")).to_be_hidden()
    expect(page.locator("#canvas")).to_be_focused()


def long_plan(board):
    page = board.p
    topics = [dict(id="root", text="多年项目", collapsed=True)]
    for n in range(1000):
        topics.append(dict(id=f"t{n}", text=f"工作项 {n}", parentId="root",
                           date=f"{2026+n//100}-03-01", endDate=f"{2026+n//100}-05-31"))
    board.open(dict(format="mg-canvas.project", version=3, id="years",
                    objects=[dict(kind="mindmap", id="plan", layout="timeline", origin=dict(x=0, y=0), topics=topics)]))
    board.label("多年项目")
    page.locator("#mind-gantt").click()
    scroll = page.locator(".gantt-scroll")
    page.get_by_label("跳到指定日期").fill("2031-05-20")
    expect(scroll.locator('.gantt-ruler [title="2031-05-20"]')).to_be_visible()
    page.get_by_role("button", name="项目结束", exact=True).click()
    scroll.evaluate("e=>e.scrollTop=e.scrollHeight")
    board.frame()
    expect(scroll.locator('[data-task="t999"] .gantt-bar')).to_be_visible()
    assert scroll.locator(".gantt-row").count() < 40
    assert scroll.locator(".gantt-ruler span").count() < 60
    assert scroll.locator(".gantt-columns").first.bounding_box()["x"] == scroll.bounding_box()["x"]
    assert scroll.locator(".gantt-head").bounding_box()["y"] == scroll.bounding_box()["y"]
    page.get_by_label("搜索任务").fill("工作项 717")
    expect(scroll.locator('[data-task="t717"]')).to_be_visible()
    assert board.objects()["plan"]["topics"]["root"]["collapsed"]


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
    set_workspace_theme(page, "light")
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
        for check in (date_refresh, opening, long_plan, insert, board_tasks, schedule):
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
