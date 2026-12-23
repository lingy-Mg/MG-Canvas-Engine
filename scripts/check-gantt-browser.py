"""Exercise the workbench with its Windows CSP and a simulated file bridge. Run after npm run desktop:assets."""
import csv
from io import StringIO
import json
from pathlib import Path
from runpy import run_path
import xml.etree.ElementTree as ET

from playwright.sync_api import expect, sync_playwright
from project_test_utils import project_payload

ROOT = Path(__file__).resolve().parents[1]
QA = ROOT / "dist/qa/gantt"
helpers = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))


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

    def shot(filename):
        page.mouse.move(1, 1)
        board.frame()
        page.screenshot(path=QA / filename)

    expect(dialog.locator(".gantt-row")).to_have_count(15)
    expect(dialog.locator(".gantt-link")).to_have_count(10)
    expect(dialog.locator(".gantt-stats strong")).to_have_text("39%")
    shot("dark.png")
    button("关闭甘特图").click()
    page.locator("#desktop-theme-toggle").click()
    page.locator("#mind-gantt").click()
    shot("light.png")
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
    shot("shift.png")
    button("确认顺延").click()
    assert topics()["open"]["date"] == "2027-01-05"
    page.keyboard.press("Control+z")
    assert topics()["open"]["date"] == "2027-01-03"
    page.keyboard.press("Control+y")
    assert topics()["open"]["date"] == "2027-01-05"
    bar.click()
    task.get_by_label("任务进度", exact=True).fill("85")
    task.get_by_label("工期（天）").fill("5")
    shot("task.png")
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
    shot("narrow.png")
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


if __name__ == "__main__":
    QA.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        for check in (opening, long_plan):
            with helpers["desktop_context"](browser, ROOT / "dist/desktop") as context:
                errors = []
                context.on("weberror", lambda e: errors.append(str(e.error)))
                check(helpers["desktop_page"](context))
                assert not errors, errors
                print(check.__name__, "passed", browser.version)
