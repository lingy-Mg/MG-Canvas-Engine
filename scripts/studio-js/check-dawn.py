"""Build the TypeScript demo from an empty board with registered WebMCP tools, then operate it in Chrome."""
import argparse
import base64
import json
import runpy
import shutil
import subprocess
import time
from pathlib import Path

from PIL import Image
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "dist/qa/studio-js"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]
discover = runpy.run_path(str(ROOT / "scripts/check-canvas-tools-browser.py"))["discover_native"]


def check(browser, url):
    project = OUT / "Dawn-10.mgcanvas"
    ops = json.loads((OUT / "Dawn-10.json").read_bytes())
    receipts, errors = [], []

    def open_board(file):
        page = browser.new_page(viewport={"width": 1620, "height": 1080}, accept_downloads=True)
        page.set_default_timeout(9000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("dialog", lambda d: d.accept())
        page.goto(url)
        page.locator("#project-picker").set_input_files(file)
        expect(page.locator("#status")).to_contain_text("项目已打开")
        discover(page)
        return page

    def call(name="canvas_read", **args):
        result = page.evaluate("""async ([name,args])=>{
          const tool=qaTools.find(t=>t.name===name);
          const response=await document.modelContext.executeTool(tool,args);
          return typeof response==="string"?JSON.parse(response):response;
        }""", [name, args])
        receipts.append({"tool": name, "detail": args.get("detail"), "count": len(args.get("operations", [])),
                         "result": {key: value for key, value in result.items() if key not in ("schemas", "base64")}})
        (OUT / "Dawn-10-receipts.json").write_text(json.dumps(receipts, ensure_ascii=False), encoding="utf8")
        assert result["ok"], str(result)[:1200]
        return result

    def capture(name):
        page.mouse.move(10, 74)
        page.screenshot(path=OUT / f"dawn-10-{name}.png", animations="disabled")

    def face(key, selector=".mc-action"):
        return page.locator(f'.mc-widget[data-id="{key}"]').locator(selector)

    def await_track(playing=None, at=None):
        limit = time.monotonic() + 3
        while True:
            tracks = call(detail="runtime", ids=["launch"])["instances"]
            if playing is None and not tracks:
                return
            if tracks and tracks[0]["playing"] == playing and (at is None or tracks[0]["time"] == at):
                return tracks[0]
            if time.monotonic() > limit:
                capture("unexpected")
                raise AssertionError((tracks, playing, at, page.locator("#status").inner_text(), errors))
            page.wait_for_timeout(50)

    def seek(t):
        face("scrub", "input").evaluate("""(node,t)=>{
          node.value=t;
          for(const event of ["input","change"])node.dispatchEvent(new Event(event,{bubbles:true}));
        }""", t)
        await_track(False, t)

    def preview(operations):
        return call("canvas_plan", baseRevision=call(detail="status")["revision"],
                    operations=operations, brief=True)["appReports"]

    def contact_sheet():
        request = {"owner": "launch", "times": [0, 17, 30, 41, 60, 17], "columns": 2, "maxEdge": 2048}
        revision = call(detail="status")["revision"]
        sheet = call("canvas_snapshot", baseRevision=revision, **request)
        assert call(detail="status")["revision"] == revision
        path = OUT / "dawn-10-frames.json"
        path.write_text(json.dumps(request), encoding="utf8")
        png = OUT / "dawn-10-webmcp.png"
        png.write_bytes(base64.b64decode(sheet["base64"], validate=True))

        def verify(meta, file):
            assert meta["times"] == request["times"] and meta["plannedWrites"] == 0 and meta["duration"] == 60
            assert meta["columns"] == 2 and meta["rows"] == 3
            img = Image.open(file).convert("RGB")
            assert img.size == (meta["width"], meta["height"])
            tiles = [img.crop((f["x"], f["y"], f["x"] + f["width"], f["y"] + f["height"])).tobytes()
                     for f in meta["frames"]]
            assert len(set(tiles)) == 5 and tiles[1] == tiles[5]

        verify(sheet, png)
        disk_png = OUT / "dawn-10-cli.png"
        # The CLI intentionally refuses to overwrite even a previous QA run.
        disk_png.unlink(missing_ok=True)
        original = project.read_bytes()
        cli = subprocess.run(["node", "scripts/mgcanvas.mjs", "png", "--file", str(project), "--out", str(disk_png),
                              "--frames", str(path)], cwd=ROOT, capture_output=True, encoding="utf8", timeout=45)
        assert not cli.returncode, (cli.stdout, cli.stderr)
        assert original == project.read_bytes()
        verify(json.loads(cli.stdout), disk_png)
        print("WebMCP and CLI rendered isolated JS/TS contact sheets", flush=True)

    def save_as(path):
        page.locator("#file-history > summary").click()
        with page.expect_download() as download:
            page.locator("#project-export").click()
        download.value.save_as(path)

    page = open_board({"name": "晨星 10.mgcanvas", "mimeType": "application/json", "buffer": json.dumps({
        "format": "mg-canvas.project", "version": 3, "id": "dawn-10", "objects": []
    }).encode()})
    start = call(detail="status", ops=["setProgram", "setJSModule", "previewAutomation"])
    assert start["board"]["objectCount"] == 0
    rev = start["revision"]
    plan = call("canvas_plan", baseRevision=rev, operations=ops, brief=True, retain=True, zoom=1)
    audit = plan["after"]
    assert not audit["incomplete"] and not audit["total"] and not audit["truncated"], audit
    assert call(detail="status")["revision"] == rev
    made = call("canvas_edit", baseRevision=rev, operationId="dawn-10", planId=plan["planId"], brief=True)
    assert made["changed"] and made["added"] > 600
    call("canvas_view", baseRevision=made["revision"], action="fit")
    capture("initial")
    save_as(project)
    page.close()

    page = open_board(project)
    status = call(detail="status")
    assert status["board"]["objectCount"] == made["added"]
    call("canvas_view", baseRevision=status["revision"], action="fit")
    sample = {"op": "previewAutomation", "event": "frame", "id": "launch",
              "watch": ["phaseLabel", "heightA", "heightB", "stage", "pod", "fuelA", "fuelB"]}
    trials = preview([{**sample, "time": t} for t in [5, 17, 24, 30, 49, 58, 60]])
    frames = [r["watch"] for r in trials]
    assert frames[1]["phaseLabel"]["text"] == "两级分离"
    assert frames[2]["heightB"]["text"] == "15300 m"
    assert frames[3]["heightB"]["text"] == "18000 m"
    assert frames[4]["stage"]["x"] == 582 and frames[5]["pod"]["x"] == 1302
    assert frames[6]["fuelA"]["text"] == "16%"
    assert call(detail="status")["revision"] == status["revision"]
    await_track()
    print("Clean WebMCP creation, reload and seven frame checks", made["added"], flush=True)

    face("scenario", "select").select_option("手动回收")
    face("launch").click()
    await_track(True)
    face("launch").click()
    await_track(False)
    for t in [5, 13, 17, 24, 30, 38]:
        seek(t)
        capture(f"t{t}")
    face("deploy").click()
    seek(41)
    capture("return")
    before = await_track(False, 41)
    contact_sheet()
    assert await_track(False, 41) == before
    face("record").click()
    reports = preview([{"op": "inspectAutomation", "id": key, "includeValues": True}
                       for key in ["launch", "record"]])
    assert reports[0]["data"]["opened"] == 38 and reports[0]["data"]["missions"] == 1
    assert reports[1]["data"]["last"]["time"] == 41
    assert "手动回收" in call(detail="full", ids=["log"])["objects"][0]["object"]["text"]
    seek(49)
    capture("landing")
    seek(60)
    capture("finish")
    face("restart").click()
    await_track()
    face("scenario", "select").select_option("信号中断")
    face("launch").click()
    await_track(True)
    seek(24)
    capture("signal")
    face("scenario", "select").select_option("低燃料")
    await_track()
    face("launch").click()
    await_track(True)
    seek(30)
    capture("low")
    assert preview([{**sample, "time": 30}])[0]["watch"]["heightB"]["text"] == "14400 m"
    face("launch").click()
    assert await_track(True)["time"] >= 30
    face("restart").click()
    await_track()
    save_as(OUT / "Dawn-10-run.mgcanvas")
    page.close()
    page = open_board(OUT / "Dawn-10-run.mgcanvas")
    await_track()
    reports = preview([{"op": "inspectAutomation", "id": key, "includeValues": True}
                       for key in ["launch", "record"]])
    assert reports[0]["data"]["missions"] == 3
    assert reports[1]["data"]["last"]["mode"] == "手动回收"
    assert not errors, errors
    page.close()
    print("Dawn 10 verified playback, pause, seek, deployment, recording, recovery and persistence", flush=True)
    return project


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--fixtures", action="store_true")
    args = parser.parse_args()
    subprocess.run(["node", "scripts/studio-js/dawn.mjs"], cwd=ROOT, check=True)
    with serve() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--enable-blink-features=WebMCP"])
        try:
            demo = check(browser, url)
        finally:
            browser.close()
    if args.fixtures:
        shutil.copyfile(demo, ROOT / "docs/fixtures" / demo.name)
