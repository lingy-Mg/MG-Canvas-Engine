"""Verify directional insertion, balanced switching and grid navigation in headless Chrome."""
import argparse
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_mind_layout

ROOT = Path(__file__).resolve().parents[1]
HELPERS = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))


def verify(browser, assets, layout, shots):
    with HELPERS["desktop_context"](browser, assets) as context:
        errors = []
        context.on("weberror", lambda e: errors.append(str(e.error)))
        board = HELPERS["desktop_page"](context)
        page = board.p
        page.set_default_timeout(5000)

        def current():
            item, = board.objects().values()
            assert item["kind"] == "mindmap"
            return item

        def shot(name):
            if shots:
                shots.mkdir(exist_ok=True, parents=True)
                page.screenshot(path=shots / (name + ".png"))

        def add_child(name):
            board.canvas.focus()
            page.keyboard.press("Tab")
            entry = page.locator(".node-editor textarea")
            expect(entry).to_be_focused()
            entry.fill(name)
            entry.press("Enter")
            expect(entry).to_be_hidden()
            board.frame()
            added, = [t for t in current()["topics"].values() if t["text"] == name]
            return added

        def undo_redo(before, after):
            board.canvas.focus()
            page.keyboard.press("Control+z")
            board.frame()
            assert current() == before
            page.keyboard.press("Control+y")
            board.frame()
            assert current() == after

        if layout == "balanced":
            # Both topics are pinned right even though their default slots alternate.
            topics = {"root": dict(id="root", childIds=["a", "b"], text="中心主题", collapsed=False)}
            for key, name in (("a", "计划"), ("b", "执行")):
                topics[key] = dict(id=key, childIds=[], text=name, side="right", collapsed=False)
            original = dict(id="map", kind="mindmap", layout=layout, origin=dict(x=0, y=0),
                            rootId="root", topics=topics)
            board.open(HELPERS["project"](original))
            board.label("中心主题")
            added = add_child("补位分支")
            assert added["side"] == "left", added
            after = current()
            for name in ("a", "b"):
                assert after["topics"][name] == topics[name]
            undo_redo(original, after)
            page.wait_for_function("""() => paintedLabels['补位分支'] &&
                paintedLabels['补位分支'][0] < paintedLabels['中心主题'][0]""")
            shot(layout)
        else:
            page.locator("#tool-mind").click()
            page.locator("#mind-create-layout").click()
            page.locator("#mind-create-" + layout).click()
            page.locator("#mind-use-example").check()
            page.mouse.move(624, 423)
            board.frame()
            page.mouse.click(624, 423)
            board.frame()
            example = current()
            assert example["layout"] == layout
            if layout == "grid":
                board.label("书架")
                for key, expected in (("ArrowDown", "靠墙固定"), ("ArrowDown", "绿植"),
                                      ("ArrowUp", "靠墙固定"), ("ArrowUp", "书架")):
                    expect(board.canvas).to_be_focused()
                    page.keyboard.press(key)
                    board.frame()
                    selected = board.read()["selection"]["focusedTopic"]
                    assert example["topics"][selected["topicId"]]["text"] == expected, selected
                    if expected == "绿植":
                        shot(layout)
                assert current() == example
            else:
                title = example["topics"][example["rootId"]]["text"]
                board.label(title)
                add_child("新增分支")
                before = current()
                topics = before["topics"]
                ids = topics[before["rootId"]]["childIds"]
                assert len(ids) == 4 and all("side" not in topics[key] for key in ids)
                titles = [topics[key]["text"] for key in ids]

                def verify_positions(expected):
                    page.wait_for_function("""([title, labels, left]) => labels.every((label, i) => {
                        const x = paintedLabels[label]?.[0], origin = paintedLabels[title]?.[0];
                        return left[i] ? x < origin : x > origin;
                    })""", arg=[title, titles, expected])

                verify_positions([layout == "left"] * 4)
                shot(layout)
                board.label(title)
                panel = page.locator("#mind-quick-panel")
                if not panel.is_visible():
                    page.locator("#toggle-mind-properties").click()
                parent = panel.locator("#property-parent")
                if parent.is_visible():
                    parent.click()
                open_mind_layout(panel)
                panel.locator('input[name="mindLayout"][value="balanced"]').check()
                board.frame()
                switched = current()
                assert switched == {**before, "layout": "balanced"}
                undo_redo(before, switched)
                verify_positions([False, True, False, True])
                shot(layout + "-balanced")
        assert not errors, errors
        print("Verified", layout, "keyboard editing and visible placement.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--assets", type=Path, default=ROOT / "dist/desktop")
    parser.add_argument("--shots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as chrome:
        for name in ("left", "right", "balanced", "grid"):
            verify(chrome, args.assets, name, args.shots)
