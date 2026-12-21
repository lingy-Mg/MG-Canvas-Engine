"""Build the skill's programmable board, exercise it in Chrome and verify one-step undo."""
from pathlib import Path
import base64
import json
import runpy
import subprocess
import sys
import tempfile

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "skills/mg-canvas-diagrams/examples"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]


def check(page, project, out):
    page.set_default_timeout(6000)
    page.locator("#project-picker").set_input_files(project)
    expect(page.locator("#status")).to_contain_text("项目已打开")
    panel = page.locator(".mi-panel[open]").last

    def call(name, **args):
        reply = page.evaluate("([n,a])=>mgCanvasTools.callTool(n,a)", [name, args])["structuredContent"]
        assert reply["ok"], str(reply)[:300]
        return reply

    def read():
        data = call("canvas_read", detail="full", ids=["sign", "done", "report", "release"])
        return {o["id"]: o["object"] for o in data["objects"]}, data["viewport"]

    def click(name):
        items, camera = read()
        box = page.locator("#canvas").bounding_box()
        obj = items[name]
        page.mouse.click(box["x"]+camera["offset"]["x"]+(obj["at"]["x"]+obj["width"]/2)*camera["zoom"],
                         box["y"]+camera["offset"]["y"]+(obj["at"]["y"]+obj["height"]/2)*camera["zoom"])

    def snapshot(name):
        png = call("canvas_snapshot", maxEdge=1800)
        (out/name).write_bytes(base64.b64decode(png["base64"], validate=True))

    assert len(call("canvas_read", detail="context", kind="binding")["entries"]) == 12
    page.locator("#tool-interactions").click()
    panel.get_by_role("button", name="进入交互", exact=True).click()
    page.locator(".mi-bar").get_by_role("button", name="开启自动联动").click()
    expect(page.locator(".mi-bar")).to_contain_text("暂停自动联动")
    click("done")
    assert read()[0]["report"]["cells"][1][2]["text"] == "100"
    page.keyboard.press("Control+z")
    items, camera = read()
    table = items["report"]
    assert table["cells"][1][2]["text"] == "30"
    box = page.locator("#canvas").bounding_box()
    page.mouse.dblclick(box["x"]+camera["offset"]["x"]+(table["at"]["x"]+table["width"]*.60)*camera["zoom"],
                        box["y"]+camera["offset"]["y"]+(table["at"]["y"]+table["height"]*.375)*camera["zoom"])
    editor = page.locator("textarea:visible").last
    expect(editor).to_have_value("30")
    editor.fill("65")
    editor.press("Enter")
    assert read()[0]["release"]["topics"]["mobile"]["work"]["progress"] == 65
    page.keyboard.press("Control+z")
    snapshot("before.png")
    click("sign")
    expect(panel).to_contain_text("新增 3")
    assert not read()[0]["release"]["topics"]["mobile"].get("completed")
    panel.get_by_role("button", name="确认应用").click()
    items, _ = read()
    assert items["release"]["topics"]["mobile"]["completed"]
    assert items["report"]["cells"][1][2]["text"] == "100"
    assert items["release"]["topics"]["tv"]["work"]["stage"] == "active"
    assert len(items["sign"]["interaction"]["outputs"]) == 3
    snapshot("after.png")
    click("sign")
    expect(panel).to_contain_text("复用")
    panel.get_by_role("button", name="取消").click()
    page.keyboard.press("Control+z")
    items, _ = read()
    assert "outputs" not in items["sign"]["interaction"]
    assert items["report"]["cells"][1][2]["text"] == "30"
    assert call("canvas_read", detail="status")["board"]["objectCount"] == 10
    print("Verified two-way task sync, preview, confirmation, reuse and undo")


if __name__ == "__main__":
    out = ROOT / "dist/qa/ai-interactive"
    out.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory() as folder, serve() as url, sync_playwright() as pw:
        project = Path(folder) / "interactive.mgcanvas"
        result = subprocess.run([sys.executable, "-X", "utf8", EXAMPLES/"mgcanvas.py", "--repo", ROOT, "new", project,
                                 "--ops", EXAMPLES/"interactive-ops.json", "--check"], capture_output=True, check=True)
        assert json.loads(result.stdout)["verified"]
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 920})
        page.goto(url)
        check(page, project, out)
        browser.close()
