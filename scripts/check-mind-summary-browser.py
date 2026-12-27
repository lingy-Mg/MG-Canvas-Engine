"""Exercise actual summary input, canvas picks, history and project export in Chrome."""
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright

from project_test_utils import project_payload

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/mind-summary"
helpers = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))


def fixture():
    rows = [
        ("root", "有机化学", ["breaking", "reaction"]),
        ("breaking", "断键方式", ["a", "b"]),
        ("a", "均裂", []), ("b", "异裂", []),
        ("reaction", "反应类型", ["c", "d", "e", "f"]),
        ("c", "加成反应", []), ("d", "消除反应", []), ("e", "取代反应", []), ("f", "水解反应", []),
    ]
    topics = {key: dict(id=key, text=text, childIds=children, collapsed=False) for key, text, children in rows}
    return helpers["project"](dict(id="map", kind="mindmap", layout="right",
                                    rootId="root", origin=dict(x=0, y=0), topics=topics))


def check(board, desktop):
    page = board.p
    page.set_default_timeout(4500)
    page.on("dialog", lambda dialog: dialog.accept())
    name = "desktop" if desktop else "web"

    def button(action):
        return page.locator("#mind-summary-" + action)

    def point(text):
        page.wait_for_function("key => !!paintedLabels[key]", arg=text)
        return page.evaluate("key => paintedLabels[key]", text)

    def shot(suffix):
        board.frame()
        page.screenshot(path=OUT / f"{name}-{suffix}.png")

    def export(kind):
        page.evaluate("testFiles.exports.length = 0")
        command = "project-export" if kind == "mgcanvas" else "mind-export-" + kind
        page.evaluate("cmd => window.dispatchEvent(new CustomEvent('mgcanvas-menu', {detail:cmd}))", command)
        page.wait_for_function("kind => testFiles.exports[0]?.format === kind", arg=kind)
        return bytes(page.evaluate("testFiles.exports[0].bytes"))

    def mind():
        return board.objects()["map"]

    def summary():
        return mind()["summaries"][0]

    try:
        data = fixture()
        board.open(data)
        board.label("异裂")
        page.keyboard.down("Shift")
        board.label("消除反应")
        page.keyboard.up("Shift")
        expect(button("add")).to_be_visible()
        button("add").hover()
        shot("preview")
        button("add").click()
        field = page.get_by_role("textbox", name="概要", exact=True)
        expect(field).to_be_focused()
        field.press("Escape")
        assert "summaries" not in mind()
        expect(button("add")).to_be_visible()
        page.mouse.click(*point("异裂"), button="right")
        page.locator('[data-menu-key="mind-summary-add"]').click()
        expect(field).to_be_focused()
        field.fill("考前易错点")
        field.dispatch_event("keydown", {"key": "Enter", "isComposing": True})
        expect(field).to_be_focused()
        shot("writing")
        field.press("Enter")
        board.frame()
        assert set(summary()["topicIds"]) == {"b", "d"}
        assert mind()["topics"] == data["document"]["objects"]["map"]["topics"]
        expect(button("sources")).to_be_visible()
        board.key("Control+z")
        assert "summaries" not in mind()
        board.key("Control+y")
        assert summary()["text"] == "考前易错点"
        page.locator("#fit").click()
        board.frame()
        shot("cross")
        if desktop:
            (OUT / "Organic-Review.mgcanvas").write_bytes(export("mgcanvas"))
        board.label("有机化学")
        button("list").click()
        page.locator('#mind-summary-directory [data-summary-id]').click()
        expect(button("sources")).to_be_visible()
        expect(button("frame")).to_contain_text("返回原视图")
        button("frame").click()
        expect(button("frame")).to_contain_text("查看范围")
        board.frame()
        board.key("Escape")
        board.label("考前易错点")
        button("sources").click()
        board.label("消除反应")
        expect(button("apply")).to_be_disabled()
        expect(button("hint")).to_contain_text("还需选择 1 项")
        board.key("Control+z")
        expect(button("apply")).to_be_enabled()
        board.key("Control+z")
        expect(button("count")).to_contain_text("2")
        assert set(summary()["topicIds"]) == {"b", "d"}
        board.key("Control+y")
        expect(button("apply")).to_be_disabled()
        board.key("Escape")
        assert set(summary()["topicIds"]) == {"b", "d"}
        button("sources").click()
        board.label("加成反应")
        expect(button("count")).to_contain_text("3")
        shot("sources")
        button("apply").click()
        assert set(summary()["topicIds"]) == {"b", "c", "d"}
        board.key("F2")
        field.fill("本周复习重点")
        field.press("Enter")
        board.frame()
        x, y = point("本周复习重点")
        board.drag((x, y), (x, y + 54))
        assert summary()["offsetY"] > 0
        button("reset").click()
        assert not summary().get("offsetY")
        board.key("Escape")
        shot("mixed")
        board.label("反应类型")
        page.locator("#mind-fold").click()
        page.locator("#fit").click()
        board.frame()
        shot("folded")
        # Search can edit folded sources without expanding the original tree.
        board.label("本周复习重点")
        button("sources").click()
        button("count").click()
        picker = page.locator("#mind-source-picker")
        search = picker.get_by_role("searchbox")
        expect(search).to_be_visible()
        expect(picker.locator("[data-summary-topic]")).to_have_count(8)
        picker.locator(".summary-picker-filter button").last.click()
        expect(picker.locator("[data-summary-topic]")).to_have_count(3)
        expect(picker.locator('[data-summary-topic="d"]')).to_contain_text("已折叠")
        shot("picker")
        picker.locator(".summary-picker-filter button").first.click()
        search.fill("水解")
        expect(picker.locator("[data-summary-topic]")).to_have_count(1)
        search.dispatch_event("keydown", {"key": "Enter", "isComposing": True})
        expect(picker.locator('[data-summary-topic="f"]')).to_have_attribute("aria-pressed", "false")
        search.press("Enter")
        expect(button("count")).to_contain_text("4")
        row = picker.locator('[data-summary-topic="f"]')
        row.press("Control+z")
        expect(row).to_have_attribute("aria-pressed", "false")
        row.press("Control+Shift+z")
        expect(row).to_have_attribute("aria-pressed", "true")
        assert set(summary()["topicIds"]) == {"b", "c", "d"}
        picker.get_by_role("button", name="完成").click()
        expect(picker).not_to_be_visible()
        assert mind()["topics"]["reaction"]["collapsed"]
        assert set(summary()["topicIds"]) == {"b", "c", "d", "f"}
        board.key("Control+z")
        assert set(summary()["topicIds"]) == {"b", "c", "d"}
        assert mind()["topics"]["reaction"]["collapsed"]
        board.frame()
        board.label("本周复习重点")
        button("sources").click()
        button("count").click()
        picker.locator('[data-summary-topic="f"]').click()
        search.press("Escape")
        expect(picker).not_to_be_visible()
        expect(button("count")).to_contain_text("4")
        board.label("折叠 3 项")
        assert not mind()["topics"]["reaction"]["collapsed"]
        board.key("Control+z")
        expect(button("count")).to_contain_text("3")
        board.key("Escape")
        board.key("Escape")
        assert set(summary()["topicIds"]) == {"b", "c", "d"}
        if desktop:
            saved = project_payload(export("mgcanvas"))
            assert saved["document"]["schemaVersion"] == 15
            assert "本周复习重点" in export("svg").decode()
            page.evaluate("window.paintedLabels={}")
            board.open(saved)
            assert mind() == saved["document"]["objects"]["map"]
            board.label("有机化学")
            workbench = page.locator("#mind-workbench")
            workbench.get_by_role("button", name="大纲", exact=True).click()
            workbench.locator(".mind-outline-summaries summary").click()
            source = workbench.locator('.mind-outline-summaries button[title="定位来源"]').filter(has_text="消除反应")
            source.click()
            expect(workbench.locator('[data-outline-topic="d"]')).to_have_attribute("aria-selected", "true")
            shot("outline")
            workbench.get_by_role("button", name="脑图", exact=True).click()
            page.locator("#fit").click()
            board.frame()
        board.label("本周复习重点")
        board.key("Delete")
        assert "summaries" not in mind() and len(mind()["topics"]) == 9
        board.key("Control+z")
        assert summary()["text"] == "本周复习重点"
        page.locator("#fit").click()
        board.frame()
        page.mouse.dblclick(*point("本周复习重点"))
        expect(field).to_be_focused()
        field.fill("常见考点")
        field.press("Shift+Enter")
        page.keyboard.insert_text("反应机理")
        field.press("Enter")
        assert summary()["text"].splitlines() == ["常见考点", "反应机理"]

        data = fixture()
        data["document"]["schemaVersion"] = 15
        target = data["document"]["objects"]["map"]
        target["layout"] = "balanced"
        target["topics"]["breaking"]["side"] = "left"
        target["topics"]["reaction"]["side"] = "right"
        target["topics"]["reaction"]["collapsed"] = True
        target["summaries"] = [
            dict(id="cross", text="跨侧复习", topicIds=["b", "d"]),
            dict(id="first", text="断键对比", topicIds=["a", "b"]),
            dict(id="second", text="反应条件", topicIds=["c", "d", "e", "f"]),
            dict(id="repair", text="待整理题目", topicIds=["a"]),
        ]
        page.evaluate("window.paintedLabels={}")
        board.open(data)
        board.label("异裂")
        button("list").click()
        directory = page.locator("#mind-summary-directory")
        rows = directory.locator("[data-summary-id]")
        search = directory.get_by_role("searchbox")
        expect(rows).to_have_count(4)
        expect(directory.locator('[data-summary-id="second"]')).to_contain_text("折叠 4 项")
        shot("directory")
        directory.get_by_role("button", name="本主题 2").click()
        expect(rows).to_have_count(2)
        directory.get_by_role("button", name="待补 1", exact=True).click()
        expect(rows).to_have_count(1)
        expect(rows).to_contain_text("待整理题目")
        directory.get_by_role("button", name="全部 4").click()
        search.fill("水解")
        expect(rows).to_have_count(1)
        expect(rows).to_contain_text("水解反应")
        search.press("Enter")
        expect(button("frame")).to_contain_text("返回原视图")
        assert mind() == target
        button("list").click()
        directory.get_by_role("button", name="已隐藏 1", exact=True).click()
        rows.click()
        expect(button("hidden")).to_contain_text("跨侧复习")
        board.key("F2")
        expect(field).to_be_focused()
        field.fill("换侧后继续复习")
        field.press("Enter")
        assert summary() == dict(id="cross", text="换侧后继续复习", topicIds=["b", "d"])
        expect(button("frame")).to_contain_text("返回原视图")
        button("sources").click()
        button("count").click()
        picker.locator('[data-summary-topic="d"]').click()
        picker.locator('[data-summary-topic="a"]').click()
        picker.get_by_role("button", name="完成").click()
        expect(button("hidden")).not_to_be_visible()
        assert set(summary()["topicIds"]) == {"a", "b"}
        expect(button("frame")).to_contain_text("返回原视图")
        button("frame").click()
        expect(button("frame")).to_contain_text("查看范围")
        board.key("Control+z")
        assert set(summary()["topicIds"]) == {"b", "d"}
    except Exception:
        shot("failed")
        raise


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        with helpers["desktop_context"](browser, ROOT / "dist/desktop") as ctx:
            ctx.on("weberror", lambda error: errors.append(str(error.error)))
            check(helpers["desktop_page"](ctx), True)
        with browser.new_context(viewport=dict(width=1200, height=800), reduced_motion="reduce") as ctx:
            ctx.on("weberror", lambda error: errors.append(str(error.error)))
            ctx.add_init_script(helpers["RENDER_PROBE"])
            page = ctx.new_page()
            page.goto(helpers["PREVIEW"].as_uri())
            check(helpers["Editor"](page), False)
        assert not errors, errors
        print("Mind map summaries passed (desktop shell and web)")
