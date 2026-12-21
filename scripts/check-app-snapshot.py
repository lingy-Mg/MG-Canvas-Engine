"""Real Chrome and stdio MCP regression for isolated application contact sheets."""
import base64
from contextlib import contextmanager
import io
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from threading import Timer

from PIL import Image
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CLI = ["node", str(ROOT / "scripts" / "mgcanvas.mjs")]
OUT = ROOT / "dist" / "qa" / "app-snapshot"
REQUEST = dict(owner="counter", times=[6, 0, 3, 2, 3, 8], maxEdge=1180, columns=2,
               world=dict(x=450, y=176, width=500, height=110),
               events=[dict(event="publish", time=6), dict(event="press", time=3)])


def fixture():
    ops = json.loads((ROOT / "skills/mg-canvas-diagrams/examples/runtime-ops.json").read_text(encoding="utf-8"))
    control = ops[-2]["config"]
    control["script"] = control["script"].replace("app(", "app(8,") + (
        '\nframe.move(record,event.time*30,0)\nframe.fill(record,pick(count>0,"#119764","#de6430"))')
    return ops


def rpc(session):
    """Keep stdin open until the bridge has delivered both content blocks."""
    child = subprocess.Popen(["node", "scripts/mgcanvas-mcp.mjs", "--session", session], cwd=ROOT,
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding="utf-8")
    timer = Timer(20, child.kill)
    timer.start()

    def send(message, **params):
        child.stdin.write(json.dumps({"jsonrpc": "2.0", **message, "params": params}) + "\n")
        child.stdin.flush()
        if "id" in message:
            response = json.loads(child.stdout.readline())
            assert "error" not in response, response.get("error")
            return response["result"]

    try:
        send(dict(method="initialize", id=1), protocolVersion="2025-11-25",
             capabilities={}, clientInfo=dict(name="snapshot-test", version="1"))
        send(dict(method="notifications/initialized"))
        tools = send(dict(method="tools/list", id=2))["tools"]
        schema = next(row for row in tools if row["name"] == "canvas_snapshot")["inputSchema"]
        assert {"owner", "events", "world", "times"} <= set(schema["properties"])
        result = send(dict(method="tools/call", id=3), name="canvas_snapshot", arguments=REQUEST)
        meta = result["structuredContent"]
        assert meta["ok"] and "base64" not in meta, meta
        text, image = result["content"]
        assert json.loads(text["text"]) == meta and image["mimeType"] == "image/png"
        return meta, base64.b64decode(image["data"])
    finally:
        child.stdin.close()
        child.wait(timeout=8)
        timer.cancel()


def pixels(meta, data):
    png = Image.open(io.BytesIO(data)).convert("RGB")
    assert png.size == (meta["width"], meta["height"]) and max(png.size) <= REQUEST["maxEdge"]
    assert meta["times"] == REQUEST["times"] and meta["plannedWrites"] == 1
    assert meta["world"] == REQUEST["world"] and meta["rows"] == 3 and meta["columns"] == 2
    tiles = []
    for tile in meta["frames"]:
        seconds = tile["time"]
        world = meta["world"]
        x = tile["x"] + tile["width"] / 2
        y = tile["y"] + tile["height"] / 2
        px = round(x + (496 + seconds * 30 - world["x"] - world["width"] / 2) * meta["scale"])
        py = round(y + (214 - world["y"] - world["height"] / 2) * meta["scale"])
        expected = (17, 151, 100) if seconds >= 3 else (222, 100, 48)
        observed = png.getpixel((px, py))
        assert max(abs(a-b) for a, b in zip(observed, expected)) <= 2, (seconds, observed, expected)
        tiles.append(png.crop((tile["x"], tile["y"], tile["x"]+tile["width"], tile["y"]+tile["height"])).tobytes())
    assert tiles[2] == tiles[4] and len(set(tiles)) == 5


@contextmanager
def board(browser):
    with TemporaryDirectory(prefix="mg-snapshot-") as temp:
        file, session = Path(temp) / "sheet.mgcanvas", Path(temp) / "session.json"
        subprocess.run([*CLI, "new", "--out", file, "--ops", "-"], input=json.dumps(fixture()),
                       check=True, text=True, cwd=ROOT, capture_output=True, timeout=30)
        original = file.read_bytes()
        proc = subprocess.Popen([*CLI, "serve", "--file", file, "--session", session],
                                text=True, cwd=ROOT, stdout=subprocess.PIPE)
        page = browser.new_page(viewport={"width": 1440, "height": 880}, accept_downloads=True)
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.add_init_script("localStorage.setItem('mg-canvas:workspace-theme','light')")
        page.set_default_timeout(7000)
        try:
            page.goto(json.loads(proc.stdout.readline())["url"])
            page.locator("body:not([inert]) .mc-widget[data-id=counter] .mc-action").wait_for()
            yield page, session, file
            assert not errors, errors
            assert file.read_bytes() == original
        finally:
            page.close()
            proc.terminate()
            proc.wait(timeout=10)


def verify(page, session, file):
    def call(tool="canvas_read", **args):
        return page.evaluate("""async ([name, args]) =>
            (await window.mgCanvasTools.callTool(name, args)).structuredContent""", [tool, args])

    def read():
        return call(detail="runtime", ids=["counter"], trace=True)["instances"]

    def take(**args):
        return call("canvas_snapshot", **args)

    status = call(detail="status")
    revision = status["revision"]
    assert not read()
    for bad in ({"times": [1]}, {"owner": "counter"}, {"owner": "counter", "times": [9]},
                {**REQUEST, "region": {"x": 0, "y": 0, "width": 100, "height": 100}}):
        assert take(**bad)["code"] == "INVALID"
    assert take(**REQUEST, baseRevision=revision+'X')["code"] == "STALE"
    assert take(**REQUEST, baseRevision=revision)["ok"] and not read()
    run = page.locator(".mc-widget[data-id=counter] .mc-action")
    run.click()
    run.click()
    before = read()
    assert before and not before[0]["playing"] and before[0]["state"] == {"count": 1}, before
    region = {"x": 20, "y": 20, "width": 300, "height": 240}
    view = take(region=region)
    assert view["ok"] and view["region"] == region
    anchor = run.bounding_box()
    metadata, png = rpc(session)
    pixels(metadata, png)
    (OUT / "sheet.png").write_bytes(png)
    disk_png = file.with_suffix(".png")
    disk = subprocess.run([*CLI, "png", "--file", file, "--out", disk_png, "--frames", "-"],
                          cwd=ROOT, input=json.dumps(REQUEST), capture_output=True, encoding="utf-8", timeout=45)
    assert disk.returncode == 0, (disk.stdout, disk.stderr)
    pixels(json.loads(disk.stdout), disk_png.read_bytes())
    assert read() == before and run.bounding_box() == anchor
    assert take(region=region)["viewport"] == view["viewport"]
    assert call(detail="status")["revision"] == revision
    run.focus()
    page.keyboard.press("F2")
    page.locator(".mc-open-studio").click()
    page.locator(".mc-studio-nav [data-page=debug]").click()
    page.locator(".mc-sheet-open").click()
    panel = page.locator(".mc-sheet[open]")
    image = panel.locator("img")
    expect(image).to_be_visible()
    expect(panel.locator(".mi-side")).to_contain_text("4 帧")
    seconds = panel.get_by_label("时间点（秒）")
    seconds.fill("1，10")
    seconds.press("Enter")
    expect(panel.locator("output")).to_contain_text("第 2 个时间点")
    seconds.fill("0，1.5 3、8")
    seconds.press("Enter")
    expect(image).to_be_visible()
    panel.get_by_label("先按一次主按钮").check()
    expect(image).to_be_visible()
    panel.get_by_label("范围").select_option("view")
    expect(image).to_be_visible()
    panel.screenshot(path=OUT / "workbench.png")
    image.click()
    expect(panel.get_by_text("适应窗口")).to_be_visible()
    panel.get_by_text("适应窗口").click()
    with page.expect_download() as download:
        panel.get_by_text("保存 PNG").click()
    assert download.value.suggested_filename.endswith(".png")
    assert 2045 <= max(Image.open(download.value.path()).size) <= 2048
    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)
    assert read() == before
    page.locator(".mc-sheet-open").click()
    page.keyboard.press("Escape")
    expect(panel).to_have_count(0)
    assert call(detail="status")["revision"] == revision and read() == before


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    executable = next((str(path) for path in [
        Path(os.environ.get("ProgramFiles", "")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("ProgramFiles(x86)", "")) / "Microsoft/Edge/Application/msedge.exe"
    ] if path.is_file()), None)
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(executable_path=executable, headless=True)
        try:
            with board(chrome) as page_context:
                verify(*page_context)
        finally:
            chrome.close()
    print("Verified app sheet pixels, timing, MCP image, CLI PNG, isolation, zoom, save and close.")
