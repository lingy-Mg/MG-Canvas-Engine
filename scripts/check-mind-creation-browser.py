"""Exercise every supported mind-map type starting from the actual tool on a blank board."""
import argparse
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright

from project_test_utils import project_payload

ROOT = Path(__file__).resolve().parents[1]
HELPERS = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))
LAYOUTS = ("balanced", "left", "right", "tree", "logic", "org", "bracket", "grid", "fishbone", "timeline")
EMPTY = {"format": "mg-canvas.project", "version": 1, "assets": {},
         "document": {"schemaVersion": 1, "id": "creation", "theme": "paper", "assets": {}, "order": [], "objects": {}}}


def check_sample_placement(browser, assets, shots):
    """Check the first view of a sample, before any manual fit or reopen."""
    with HELPERS["desktop_context"](browser, assets) as context:
        errors = []
        context.on("weberror", lambda e: errors.append(str(e.error)))
        board = HELPERS["desktop_page"](context)
        page = board.p
        page.set_default_timeout(5000)
        page.locator("#desktop-settings-open").click()
        page.locator("#switch-workspace-mode").click()
        expect(page.locator("#workspace")).to_have_attribute("data-mode", "lite")
        # The first frame may still be at 100% before the new tools are measured.
        # Discard its label positions on a full repaint at the final zoom.
        page.evaluate("""() => {
            const proto = CanvasRenderingContext2D.prototype, fill = proto.fillRect;
            proto.fillRect = function(x,y,w,h) {
                if (this.canvas.id === 'canvas' && x === 0 && y === 0 &&
                    w >= this.canvas.clientWidth && h >= this.canvas.clientHeight) window.paintedLabels = {};
                return fill.call(this,x,y,w,h);
            };
        }""")

        def place(layout, x, y, keep_position=False):
            board.open(EMPTY)
            board.key("m")
            picker = page.locator("#mind-create-layout")
            example = page.locator("#mind-use-example")
            expect(picker).to_have_text("向右")
            expect(example).not_to_be_checked()
            picker.click()
            expect(page.locator("#mind-create-right")).to_be_focused()
            page.locator("#mind-create-" + layout).click()
            example.check()
            page.mouse.move(x, y)
            board.frame()
            before = board.read()["viewport"]
            page.evaluate("window.paintedLabels = {}")
            page.mouse.click(x, y)
            board.frame()
            board.frame()
            state = board.read()
            view = state["viewport"]
            item, = state["objects"]
            sample, bounds = item["object"], item["bounds"]
            assert sample["layout"] == layout
            if keep_position:
                # Placing a diagram that already fits must not recenter or zoom.
                assert view["zoom"] == before["zoom"] and view["offset"] == before["offset"]
                origin = sample["origin"]
                assert board.at((origin["x"], origin["y"])) == (x, y)
            for axis, limit in (("x", view["width"]), ("y", view["height"])):
                for corner in ("min", "max"):
                    position = view["offset"][axis] + view["zoom"] * bounds[corner][axis]
                    assert -1 <= position <= limit + 1, (layout, axis, position, limit)
            # At overview zoom, tiny labels are intentionally suppressed. All
            # painted titles must still be clickable, including the bottom row.
            topics = sample["topics"]
            titles = [t["text"] for t in topics.values()]
            painted = page.evaluate("Object.keys(paintedLabels)")
            assert topics[sample["rootId"]]["text"] in painted, layout
            if view["zoom"] >= .4:
                assert set(titles) <= set(painted), (layout, set(titles)-set(painted))
            hidden = page.evaluate("""titles => titles.filter(t => paintedLabels[t] &&
                document.elementFromPoint(...paintedLabels[t])?.id !== 'canvas')""", titles)
            if shots and (hidden or layout in ("org", "tree", "grid")):
                shots.mkdir(exist_ok=True, parents=True)
                page.screenshot(path=shots / f"placed-{layout}-{page.viewport_size['width']}.png")
            assert not hidden, (layout, hidden)

        place("balanced", 680, 420, keep_position=True)
        page.set_viewport_size(dict(width=760, height=430))
        for layout in LAYOUTS:
            place(layout, 365, 224)
        page.set_viewport_size(dict(width=390, height=758))
        place("tree", 190, 359)
        place("timeline", 190, 359)
        assert not errors, errors
        print("Verified placement anchor and visible samples in short and narrow Lite windows.", flush=True)


def check(browser, assets, shots):
    with HELPERS["desktop_context"](browser, assets) as context:
        errors = []
        context.on("weberror", lambda e: errors.append(str(e.error)))
        board = HELPERS["desktop_page"](context)
        page = board.p
        page.set_default_timeout(5000)
        tool = page.locator("#tool-mind")
        picker = page.locator("#mind-create-layout")
        menu = page.locator("#mind-create-menu")
        example = page.locator("#mind-use-example")
        entry = page.locator(".node-editor textarea")
        ghost = page.locator("#placement-preview")

        def shot(name):
            if shots:
                shots.mkdir(exist_ok=True, parents=True)
                page.screenshot(path=shots / (name+".png"))

        def one():
            maps = list(board.objects().values())
            assert len(maps) == 1 and maps[0]["kind"] == "mindmap", maps
            return maps[0]

        def snapshot():
            page.evaluate("""() => { testFiles.exports.length = 0;
                window.dispatchEvent(new CustomEvent('mgcanvas-menu', {detail:'project-export'})); }""")
            page.wait_for_function("() => testFiles.exports[0]?.format === 'mgcanvas'")
            return project_payload(bytes(page.evaluate("testFiles.exports[0].bytes")))

        def arm(layout, sample):
            tool.click()
            expect(picker).to_be_visible()
            expect(picker).to_have_text("向右")
            expect(example).not_to_be_checked()
            # Place the default blank map without touching the layout chooser.
            if layout != "right" or sample:
                picker.click()
                expect(menu).to_be_visible()
                buttons = menu.locator("button")
                assert set(buttons.evaluate_all("els=>els.map(el=>el.id.slice(12))")) == set(LAYOUTS)
                assert menu.evaluate("e=>e.scrollWidth<=e.clientWidth")
                if layout == "balanced" and sample:
                    shot("picker")
                menu.locator("#mind-create-"+layout).click()
                expect(menu).to_be_hidden()
            if sample:
                example.check()
            page.mouse.move(624, 423)
            board.frame()
            expect(ghost).to_be_visible()
            if sample:
                expect(ghost.locator("canvas")).to_be_visible()
                if layout == "org":
                    shot("preview")
            else:
                expect(ghost.locator("canvas")).to_be_hidden()
            assert not board.objects()
            page.mouse.click(624, 423)
            board.frame()

        def balanced_editing(sample):
            root_id = sample["rootId"]
            root = sample["topics"][root_id]
            panel = page.locator("#mind-quick-panel")
            depth = panel.locator('select[name="mindDepth"]')

            def focused(topic_id):
                ref = board.read()["selection"]["focusedTopic"]
                assert ref == {"mapId": sample["id"], "topicId": topic_id}, (ref, topic_id)

            def press(key):
                # Catch lost focus between consecutive edits instead of refocusing for every key.
                expect(board.canvas).to_be_focused()
                page.keyboard.press(key)
                board.frame()

            def finish(text):
                expect(entry).to_be_focused()
                entry.fill(text)
                entry.press("Enter")
                board.frame()
                expect(entry).to_be_hidden()
                current = one()
                added, = [item for item in current["topics"].values() if item["text"] == text]
                focused(added["id"])
                assert added["side"] == "left", added
                assert page.evaluate("([child,root]) => paintedLabels[child][0] < paintedLabels[root][0]",
                                     [text, root["text"]])
                return added["id"], current

            def undo_redo(*states):
                board.canvas.focus()
                for expected in reversed(states[:-1]):
                    press("Control+z")
                    assert one() == expected
                for expected in states[1:]:
                    press("Control+y")
                    assert one() == expected

            def reopen(expected):
                data = snapshot()
                page.evaluate("window.paintedLabels = {}")
                board.open(data)
                assert one() == expected
                positions = page.evaluate("paintedLabels")
                center = positions[root["text"]][0]
                for i in expected["topics"][root_id]["childIds"]:
                    topic = expected["topics"][i]
                    x = positions[topic["text"]][0]
                    assert x != center and (x < center) == (topic["side"] == "left"), topic

            def whole_map():
                board.label(root["text"])
                if not panel.is_visible():
                    page.locator("#toggle-mind-properties").click()
                panel.locator("#property-parent").click()
                expect(depth).to_be_visible()

            def show_levels(value):
                depth.select_option(value)
                board.frame()
                return one()

            focused(root_id)
            left = page.locator("#topic-quick-child-left")
            expect(left).to_be_visible()
            assert left.bounding_box()["x"] < page.evaluate("text => paintedLabels[text][0]", root["text"])
            left.click()
            last, appended = finish("应急物品")
            assert appended["topics"][root_id]["childIds"] == root["childIds"] + [last]
            press("Shift+Enter")
            inserted, ordered = finish("补充物资")
            order = root["childIds"] + [inserted, last]
            assert ordered["topics"][root_id]["childIds"] == order

            previous = next(i for i in reversed(root["childIds"]) if sample["topics"][i]["side"] == "left")
            press("Alt+ArrowRight")
            nested = one()
            focused(inserted)
            assert nested["topics"][root_id]["childIds"] == root["childIds"] + [last]
            assert nested["topics"][previous]["childIds"] == sample["topics"][previous]["childIds"] + [inserted]
            assert "side" not in nested["topics"][inserted]
            press("Control+ArrowUp")
            focused(previous)
            board.label("补充物资")
            press("Home")
            focused(root_id)
            assert one() == nested
            board.label("补充物资")
            press("Alt+ArrowLeft")
            promoted = one()
            focused(inserted)
            assert promoted["topics"][root_id]["childIds"] == order
            assert promoted["topics"][inserted]["side"] == "left"
            assert promoted["topics"][previous] == sample["topics"][previous]
            undo_redo(sample, appended, ordered, nested, promoted)
            reopen(promoted)
            shot("balanced-left")

            whole_map()
            folded = show_levels("1")
            assert {i for i, topic in folded["topics"].items() if topic["collapsed"]} == {
                i for i in order if promoted["topics"][i]["childIds"]}
            undo_redo(promoted, folded)
            reopen(folded)
            shot("balanced-level-one")
            whole_map()
            root_only = show_levels("0")
            assert root_only["topics"][root_id]["collapsed"]
            assert all(root_only["topics"][i] == folded["topics"][i] for i in order)
            # Two levels are the entire example. The last cut is offered only once.
            assert depth.locator("option").evaluate_all("els=>els.filter(e=>!e.disabled).map(e=>e.value)") == ["0", "1", "all"]
            assert show_levels("all") == promoted
            assert show_levels("1") == folded
            assert show_levels("all") == promoted
            panel.locator('[data-topic-action="balance"]').click()
            board.frame()
            balanced = one()
            assert balanced["layout"] == "balanced"
            assert balanced["topics"][root_id]["childIds"] == order
            assert sum(promoted["topics"][i]["side"] == "left" for i in order) == 4
            assert sum(balanced["topics"][i]["side"] == "left" for i in order) == 3
            for i, topic in promoted["topics"].items():
                assert {k: v for k, v in balanced["topics"][i].items() if k != "side"} == {
                    k: v for k, v in topic.items() if k != "side"}
            undo_redo(promoted, balanced)
            reopen(balanced)
            shot("balanced-redistributed")
            print("Verified left insertion, hierarchy keys, fold levels, balancing, undo/redo and reopen", flush=True)

        try:
            for layout in LAYOUTS:
                board.open(EMPTY)
                arm(layout, False)
                expect(entry).to_be_focused()
                entry.fill("我的主题")
                entry.press("Enter")
                board.frame()
                blank = one()
                assert blank["layout"] == layout and len(blank["topics"]) == 1, blank
                assert blank["topics"][blank["rootId"]]["text"] == "我的主题"
                if layout == "right":
                    # The second primary branch distinguishes right from balanced.
                    for key, name in (("Tab", "第一分支"), ("Enter", "第二分支")):
                        board.key(key)
                        expect(entry).to_be_focused()
                        entry.fill(name)
                        entry.press("Enter")
                        board.frame()
                    topics = one()["topics"]
                    children = [topics[i] for i in topics[blank["rootId"]]["childIds"]]
                    assert [t["text"] for t in children] == ["第一分支", "第二分支"]
                    labels = page.evaluate("paintedLabels")
                    assert all(labels[t["text"]][0] > labels["我的主题"][0] for t in children)
                    board.key("Control+z")
                    board.key("Control+z")
                    assert one() == blank
                board.key("Control+z")
                assert not board.objects()
                arm(layout, True)
                expect(entry).to_be_hidden()
                sample = one()
                root = sample["topics"][sample["rootId"]]
                assert sample["layout"] == layout and len(root["childIds"]) >= 2, sample
                if layout == "timeline":
                    assert any("endDate" in item for item in sample["topics"].values())
                board.key("Control+z")
                assert not board.objects()
                board.key("Control+y")
                assert one() == sample
                exported = snapshot()
                board.open(exported)
                assert one() == sample
                shot("sample-"+layout)
                branch = sample["topics"][root["childIds"][0]]
                board.label(branch["text"])
                board.key("Tab")
                expect(entry).to_be_focused()
                entry.fill("新增子项")
                entry.press("Enter")
                added = one()
                assert len(added["topics"]) == len(sample["topics"])+1, layout
                assert any(added["topics"][i]["text"] == "新增子项" for i in added["topics"][branch["id"]]["childIds"])
                board.key("Control+z")
                assert one() == sample
                board.label(root["text"])
                page.locator("#mind-fold").click()
                folded = one()
                assert folded["topics"][sample["rootId"]]["collapsed"]
                badge = "+" + str(len(sample["topics"])-1)
                board.frame()
                board.label(badge)
                assert one() == sample
                expect(entry).to_be_hidden()
                if layout == "balanced":
                    balanced_editing(sample)
                assert not errors, errors
                print("Verified blank, preview, creation, undo/redo, reopen, edit and fold", layout, flush=True)
        except Exception:
            shot("failure")
            if errors:
                print(errors)
            raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--assets", type=Path, default=ROOT / "dist/desktop")
    parser.add_argument("--shots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as chrome:
        check_sample_placement(chrome, args.assets, args.shots)
        check(chrome, args.assets, args.shots)
