"""Run after npm run desktop:assets. Use the real workbench with the desktop test file bridge."""
import json
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright
from project_test_utils import project_payload

ROOT = Path(__file__).resolve().parents[1]
QA = ROOT / "dist/qa/task-links"
helpers = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))


def check(board):
    page = board.p
    page.set_viewport_size(dict(width=1980, height=960))
    board.open(json.loads((ROOT / "docs/fixtures/Task-Links.mgcanvas").read_text(encoding="utf-8")))
    page.locator("#desktop-theme-toggle").click()
    board.frame()
    dialog = page.locator("#task-connections")

    def xy(x, y):
        return board.at((x, y))

    def tap(x, y):
        page.mouse.click(*xy(x, y))
        board.frame()

    def shot(name):
        page.wait_for_timeout(280)
        page.screenshot(path=QA / (name + ".png"))

    def action(label):
        dialog.get_by_role("button", name=label, exact=True).click()
        board.frame()

    def badge(key, task, part="link"):
        return page.locator(f'[data-object="{key}"][data-key="{task}"] .tl-{part}')

    def check_values(percent, day=15, name="主视觉定稿"):
        objects = board.objects()
        topic = objects["plan"]["topics"]["design"]
        assert topic["text"] == name and objects["design"]["label"] == name
        assert (100 if topic.get("completed") else topic["task"].get("progress", 0)) == percent
        flow = objects["design"]["taskLinks"][0]
        row = objects["schedule"]["tasks"][2]
        event = objects["month"]["taskLinks"][1]
        assert row["text"] == name == event["text"]
        for item in (topic, flow, row, event):
            assert item["date"] == f"2026-12-{day}" and item["endDate"] == f"2026-12-{day+2}"
            if item is not topic:
                assert item.get("progress", 0) == percent

    original = board.objects()
    check_values(40)
    shot("overview")
    badge("plan", "design").hover()
    expect(page.locator(".tl-layer>svg path")).to_have_count(3)
    expect(page.locator(".tl-layer>svg rect")).to_have_count(4)
    shot("connections")
    tap(1205, 385)  # calendar checkbox
    check_values(100)
    board.key("Control+z")
    check_values(40)
    board.key("Control+y")
    check_values(100)
    for key, task, value in (("plan", "design", 0), ("design", "node", 100)):
        badge(key, task, "tick").click()
        board.frame()
        check_values(value)
    # No board.key() helper here. The previous click must restore keyboard control itself.
    page.keyboard.press("Control+z")
    check_values(0)
    page.keyboard.press("Control+y")
    check_values(100)
    tap(21, 571)  # inline Gantt checkbox
    check_values(0)
    for _ in range(4):
        board.key("Control+z")
    check_values(40)
    for start, end in (((1250, 385), (1390, 425)), ((711, 571), (737, 571))):
        board.drag(xy(*start), xy(*end))
        check_values(40, 16)
        board.key("Control+z")
        check_values(40)

    # Escape and dropping on a date should never move the original node.
    page.mouse.move(*xy(806, 281))
    page.mouse.down()
    page.mouse.move(*xy(1510, 338), steps=8)
    expect(page.locator(".tl-hint")).to_contain_text("2026-12-10")
    shot("drop")
    board.key("Escape")
    page.mouse.up()
    assert board.objects() == original
    board.drag(xy(806, 281), xy(1510, 338))
    linked = board.objects()
    assert linked["setup"]["at"] == original["setup"]["at"]
    assert linked["month"]["taskLinks"][-1]["date"] == "2026-12-10"
    badge("setup", "node", "tick").click()
    assert board.objects()["month"]["taskLinks"][-1]["progress"] == 100
    assert board.objects()["schedule"]["tasks"][4] == original["schedule"]["tasks"][4]
    board.key("Control+z")
    board.key("Control+z")
    board.drag(xy(452, 75), xy(1505, 183))
    linked = board.objects()
    assert linked["plan"]["origin"] == original["plan"]["origin"]
    assert linked["month"]["taskLinks"][-1]["date"] == "2026-12-03"
    assert linked["month"]["entries"] == original["month"]["entries"]
    board.key("Control+z")

    tap(410, 390)
    box = badge("schedule", "invite").bounding_box()
    board.drag((box["x"]+10, box["y"]+10), xy(452, 75))
    expect(dialog.locator(".tl-choice")).to_have_count(2)
    shot("compare")
    action("确认绑定")
    assert board.objects()["plan"]["topics"]["invite"]["task"] == dict(owner="程欢", progress=60)
    badge("design", "node").click()
    expect(dialog.locator(".tl-member")).to_have_count(4)
    shot("manager")
    action("编辑任务")
    dialog.get_by_label("任务名称").fill("视觉终稿")
    dialog.get_by_label("进度").fill("75")
    action("保存修改")
    check_values(75, name="视觉终稿")
    board.key("Control+s")
    expect(board.status).to_contain_text("已保存")
    saved = project_payload(page.evaluate("testFiles.saves.at(-1).encoded"))
    board.open(saved)
    check_values(75, name="视觉终稿")
    tap(1218, 446)
    page.locator(".day-list .day-link").click()
    expect(dialog.locator(".tl-member")).to_have_count(4)
    dialog.locator(".tl-member").filter(has_text="流程图").get_by_text("解除").click()
    action("确认解除")
    badge("design", "node", "tick").click()
    assert board.objects()["design"]["taskLinks"][0]["progress"] == 100
    assert board.objects()["month"]["taskLinks"][1]["progress"] == 75
    badge("design", "node").click()
    action("＋ 绑定任务")
    dialog.get_by_label("搜索任务").fill("视觉终稿")
    action("甘特图")
    dialog.locator(".tl-target").click()
    dialog.locator(".tl-choice").last.click()
    action("确认绑定")
    check_values(75, name="视觉终稿")
    badge("design", "node").click()
    page.set_viewport_size(dict(width=390, height=820))
    expect(dialog).to_be_visible()
    assert dialog.evaluate("d=>d.scrollWidth<=d.clientWidth && d.getBoundingClientRect().width<=innerWidth")
    shot("narrow")
    action("关闭")


def crowded(board):
    """Search through folded ancestors and verify ephemeral previews on a 1,285-topic map."""
    page = board.p
    page.set_viewport_size(dict(width=1980, height=960))
    source = json.loads((ROOT / "docs/fixtures/Task-Links.mgcanvas").read_text(encoding="utf-8"))
    source["objects"] = [o for o in source["objects"] if o["kind"] in ("mindmap", "gantt", "calendar")]
    source["title"] = "冬日书市 · 展馆筹建"
    schedule = next(o for o in source["objects"] if o["kind"] == "gantt")
    schedule["tasks"][1]["text"] = "东馆消防验收"
    topics = [dict(id="all", text="展馆筹建")]
    for hidx, hall in enumerate(("东馆", "南馆", "西馆", "北馆")):
        hid = f"hall{hidx}"
        topics.append(dict(id=hid, parentId="all", text=hall, collapsed=True))
        for n in range(1, 21):
            zone = f"{hid}zone{n}"
            topics.append(dict(id=zone, parentId=hid, text=f"第{n}展区", collapsed=True))
            for i, task in enumerate(("方案确认", "测量", "采购", "布线", "隔断", "灯光", "设备进场", "安装",
                                      "展台布置", "物料核对", "联调", "安全验收", "消防验收", "整改", "交付")):
                topics.append(dict(id=f"{zone}item{i}", parentId=zone, text=task))
    source["objects"].append(dict(kind="mindmap", id="venues", origin=dict(x=735, y=151),
                                  layout="right", theme="indigo", topics=topics))
    assert len(topics) == 1285
    (QA / "Task-Links-Large.mgcanvas").write_text(json.dumps(source, ensure_ascii=False, indent=2), encoding="utf-8")
    board.open(source)
    page.locator("#desktop-theme-toggle").click()
    board.frame()
    dialog = page.locator("#task-connections")

    def action(label):
        dialog.get_by_role("button", name=label, exact=True).click()
        board.frame()

    def shot(name):
        page.wait_for_timeout(300)
        page.screenshot(path=QA / (name + ".png"))

    def pick():
        page.mouse.click(*board.at((410, 390)))
        page.locator('[data-object="schedule"][data-key="invite"] .tl-link').click()
        action("＋ 绑定任务")
        action("脑图")

    pick()
    original = board.objects()
    view = board.read()["viewport"]
    dialog.get_by_title("进入「东馆」分支").click()
    expect(dialog.locator(".tl-route")).to_contain_text("东馆")
    expect(dialog.locator(".tl-target")).to_have_count(20)
    dialog.get_by_title("进入「第12展区」分支").click()
    expect(dialog.locator(".tl-target")).to_have_count(15)
    search = dialog.get_by_label("搜索任务")
    search.fill("验收")
    expect(dialog.locator(".tl-target")).to_have_count(2)
    action("全部脑图")
    search.fill("验收")
    expect(dialog.locator(".tl-count")).to_have_text("160 个结果")
    expect(dialog.locator(".tl-target")).to_have_count(60)
    action("下一页")
    expect(dialog.locator(".tl-pages")).to_contain_text("61–120")
    search.fill("东馆 第12展区 验收")
    expect(dialog.locator(".tl-target")).to_have_count(2)
    shot("search")
    dialog.locator(".tl-preview").last.click()
    tray = page.locator(".tl-pick")
    expect(tray).to_contain_text("消防验收")
    expect(tray).to_contain_text("东馆")
    expect(page.locator(".tl-pick-frame")).to_be_in_viewport()
    shot("preview")
    assert board.objects() == original
    tray.get_by_text("返回搜索").click()
    expect(search).to_have_value("东馆 第12展区 验收")
    assert board.read()["viewport"]["offset"] == view["offset"]
    dialog.locator(".tl-preview").last.click()
    tray.get_by_text("选择此项").click()
    expect(dialog.locator(".tl-choice").last).to_contain_text("第12展区")
    action("确认绑定")
    result = board.objects()["venues"]
    assert result["taskLinks"][0]["key"] == "hall0zone12item12"
    assert result["topics"]["hall0zone12"]["collapsed"] and result["topics"]["hall0"]["collapsed"]
    assert result["topics"]["hall0zone12item12"]["task"]["progress"] == 60
    assert "task" not in result["topics"]["hall1zone12item12"]
    board.key("Control+z")
    assert board.objects() == original
    pick()
    action("画布点选")
    board.drag(board.at((931, 334)), board.at((1050, 388)))
    assert board.read()["viewport"]["offset"] != view["offset"]
    page.mouse.move(*board.at((452, 75)))
    expect(tray).to_contain_text("嘉宾邀请")
    shot("point")
    page.mouse.click(*board.at((452, 75)))
    expect(dialog.locator(".tl-choice").last).to_contain_text("筹备")
    action("取消")
    assert board.read()["viewport"]["offset"] == view["offset"]
    assert board.objects() == original


if __name__ == "__main__":
    QA.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        with helpers["desktop_context"](browser, ROOT / "dist/desktop") as context:
            errors = []
            context.on("weberror", lambda error: errors.append(str(error.error)))
            board = helpers["desktop_page"](context)
            try:
                check(board)
                assert not errors, errors
            except Exception:
                print(errors)
                board.p.screenshot(path=QA / "failure.png")
                raise
            print("Task links passed", browser.version)
        with helpers["desktop_context"](browser, ROOT / "dist/desktop") as context:
            context.on("weberror", lambda error: errors.append(str(error.error)))
            board = helpers["desktop_page"](context)
            try:
                crowded(board)
                assert not errors, errors
            except Exception:
                print(errors)
                board.p.screenshot(path=QA / "large-failure.png")
                raise
            print("1,285 topics, branch search, isolation, undo and canvas targeting passed", browser.version)
