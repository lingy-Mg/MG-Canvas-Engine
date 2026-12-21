"""Exercise temporary layout outlines and atomic movement in a built browser editor."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CLI = ["node", str(ROOT / "scripts" / "mgcanvas.mjs")]


@contextmanager
def board(browser, operations):
    with TemporaryDirectory(prefix="mg-layout-") as temp:
        file = str(Path(temp) / "layout.mgcanvas")
        session = str(Path(temp) / "session.json")
        subprocess.run([*CLI, "new", "--out", file, "--ops", "-"], input=json.dumps(operations),
                       check=True, text=True, cwd=ROOT, capture_output=True, timeout=30)
        server = subprocess.Popen([*CLI, "serve", "--file", file, "--session", session],
                                  text=True, stdout=subprocess.PIPE, cwd=ROOT)
        page = browser.new_page(viewport={"width": 1440, "height": 850})
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        try:
            page.goto(json.loads(server.stdout.readline())["url"])
            page.locator("body:not([inert]) .mc-widget").first.wait_for()
            yield page
            assert not errors, errors
        finally:
            page.close()
            server.terminate()
            server.wait(timeout=10)


def call(page, name="canvas_read", **args):
    result = page.evaluate("""async ([name, args]) =>
        (await window.mgCanvasTools.callTool(name, args)).structuredContent""", [name, args])
    assert result["ok"], result
    return result


def positions(page, ids):
    return [o["object"]["at"] for o in call(page, detail="full", ids=ids)["objects"]]


def undo(page, ids, before):
    call(page, "canvas_history", baseRevision=call(page, detail="status")["revision"],
         operationId="undo-layout", action="undo")
    assert positions(page, ids) == before


def controls(browser):
    ids = list("abcd")
    ops = [{"op": "control", "id": key, "x": i * 300, "y": (i % 2) * 110,
            "label": key, "config": {"version": 2, "kind": "button"}} for i, key in enumerate(ids)]
    with board(browser, ops) as page:
        before = positions(page, ids)
        page.locator(".mc-widget[data-id=a] .mc-grip").click()
        page.locator(".geometry-properties [data-custom=geometry] > summary").click()
        page.locator(".mc-layout-options summary").click()
        page.locator(".mc-layout-options input[aria-label='左边界 X']").fill("-40")
        expect(page.locator(".mc-layout-outline>div")).to_have_count(1)
        assert positions(page, ids) == before
        page.keyboard.press("Escape")
        expect(page.locator(".mc-layout-outline")).to_have_count(0)
        page.mouse.click(200, 200)
        page.keyboard.press("Control+a")
        assert call(page, detail="status")["selection"]["ids"] == ids
        page.locator(".mc-layout-modes [data-layout=grid]").click()
        page.locator(".mc-layout-controls input[aria-label=列数]").fill("2")
        page.locator(".mc-layout-controls input[aria-label=间距]").fill("16")
        expect(page.locator(".mc-layout-outline>div")).to_have_count(4)
        expect(page.locator(".mc-layout-controls output")).to_contain_text("2 行 × 2 列")
        assert positions(page, ids) == before
        page.locator(".mc-layout-apply").click()
        after = positions(page, ids)
        assert len({p["x"] for p in after}) == len({p["y"] for p in after}) == 2
        assert positions(page, ids) != before
        undo(page, ids, before)


def applications(browser):
    example = ROOT / "skills" / "mg-canvas-diagrams" / "examples" / "reusable-app.json"
    with board(browser, json.loads(example.read_text(encoding="utf-8"))) as page:
        owners = ["counter", "second", "third"]
        bodies = [row["object"]["interaction"]["aliases"]["output"]["id"]
                  for row in call(page, detail="full", ids=owners)["objects"]]
        ids = owners + bodies + ["rules"]
        before = positions(page, ids)
        page.locator(".mc-widget[data-id=counter] .mc-grip").click()
        for key in owners[1:]:
            # Shift routes clicks through the underlying canvas to extend the selection.
            box = page.locator(f".mc-widget[data-id={key}] .mc-grip").bounding_box()
            page.keyboard.down("Shift")
            page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
            page.keyboard.up("Shift")
        assert call(page, detail="status")["selection"]["ids"] == owners
        page.locator(".mc-layout-modes [data-layout=column]").click()
        expect(page.locator(".mc-layout-outline>div")).to_have_count(3)
        assert positions(page, ids) == before
        page.locator(".mc-layout-apply").click()
        after = positions(page, ids)
        assert len({p["x"] for p in after[:3]}) == 1 and len({p["y"] for p in after[:3]}) == 3
        assert after[-1] == before[-1]
        for i in range(3):
            for axis in ("x", "y"):
                assert after[i][axis] - after[i + 3][axis] == before[i][axis] - before[i + 3][axis]
        undo(page, ids, before)


if __name__ == "__main__":
    chrome = next((str(p) for p in [
        Path(os.environ.get("ProgramFiles", "")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("ProgramFiles(x86)", "")) / "Microsoft/Edge/Application/msedge.exe"
    ] if p.is_file()), None)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chrome, headless=True)
        try:
            controls(browser)
            applications(browser)
        finally:
            browser.close()
    print("Verified temporary outlines, grid, application stacking, source isolation and single undo.")
