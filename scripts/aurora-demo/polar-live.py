"""Build Polaris in an empty Chrome workbench and review captured pixels with WebMCP."""
import base64
import json
import runpy
import subprocess
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "dist/qa/polar"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]
discover = runpy.run_path(str(ROOT / "scripts/check-canvas-tools-browser.py"))["discover_native"]
locate = runpy.run_path(str(ROOT / "skills/mg-canvas-diagrams/examples/sheet-probe.py"))["locate"]


def read(name):
    return json.loads((OUT / (name + ".json")).read_bytes())


def run(browser, url):
    errors, receipts = [], []

    def open_board(project):
        tab = browser.new_page(viewport={"width": 1720, "height": 1090})
        tab.set_default_timeout(8000)
        tab.on("pageerror", lambda err: errors.append(str(err)))
        tab.goto(url)
        tab.locator("#project-picker").set_input_files(project)
        expect(tab.locator("#status")).to_contain_text("项目已打开")
        discover(tab)
        return tab

    def call(tool="canvas_read", **options):
        reply = page.evaluate("""async ([name,args])=>{
          const tool = qaTools.find(t=>t.name===name);
          const r = await document.modelContext.executeTool(tool,args);
          return typeof r==="string"?JSON.parse(r):r;
        }""", [tool, options])
        receipts.append({"tool": tool, "detail": options.get("detail"), "operations": len(options.get("operations", [])),
                         "result": {k: v for k, v in reply.items() if k not in ("schemas", "base64")}})
        (OUT / "receipts.json").write_text(json.dumps(receipts, ensure_ascii=False, indent=2), encoding="utf8")
        assert reply["ok"], str(reply)[:900]
        return reply

    def commit(rev, ops, name):
        plan = call("canvas_plan", baseRevision=rev, operations=ops, brief=True, retain=True, minGap=0, minFontPx=0)
        print(name, "plan", str(plan["after"])[:650], flush=True)
        audit = plan["after"]
        assert not audit["incomplete"] and not audit["truncated"] and not audit["total"]
        assert call(detail="status")["revision"] == rev
        done = call("canvas_edit", baseRevision=rev, operationId=name, planId=plan["planId"], brief=True)
        assert done["changed"] and done["scriptTrials"] == plan["scriptTrials"]
        return done

    def sheet(name, options):
        result = call("canvas_snapshot", baseRevision=rev, **options)
        assert result["times"] == options["times"]
        (OUT / (name + ".png")).write_bytes(base64.b64decode(result["base64"]))
        (OUT / (name + ".json")).write_text(json.dumps({k:v for k,v in result.items() if k!="base64"}), encoding="utf8")
        assert call(detail="status")["revision"] == rev
        return result

    def face(key, selector=".mc-action"):
        return page.locator('.mc-widget[data-id="' + key + '"]').locator(selector)

    def seek(t):
        face("scrub", "input").evaluate("""(node,t)=>{node.value=t;
          for(const event of ['input','change'])node.dispatchEvent(new Event(event,{bubbles:true}))}""", t)
        expect(face("launch")).to_have_text("继续" if t < 60 else "重新播放")
        page.wait_for_function("()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))")

    empty = {"format": "mg-canvas.project", "version": 3, "id": "polaris-08", "objects": []}
    page = open_board({"name": "极光 08.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(empty).encode()})
    before = call(detail="status", ops=["inspectAttachments", "editAttachment", "setModule", "control", "previewScript"])
    assert before["board"]["objectCount"] == 0 and before["board"]["id"] == "polaris-08"
    ops = read("ops")
    first = commit(before["revision"], ops, "polaris-create")
    rev = first["revision"]
    print("Native objects", first["added"], "checks", first["scriptTrials"][0]["checkedSteps"], flush=True)
    assert len(first["appReports"][0]["attachments"]) == 4
    assert first["appReports"][1]["compatibility"]["valid"]
    call("canvas_view", action="fit", baseRevision=rev)
    expect(face("launch")).to_have_text("启动发射")
    review = read("frames")
    crop = dict(review, times=[30, 38, 39, 40, 41, 43], columns=3, maxEdge=1500,
                world={"x": 1160, "y": 58, "width": 360, "height": 452})
    landing = dict(review, times=[49, 59], columns=2, maxEdge=960,
                   world={"x": 546, "y": 568, "width": 144, "height": 114})

    def inspect(prefix):
        shot = sheet(prefix+"opening", crop)
        path = OUT / (prefix+"opening.png")
        canopy = locate(path, shot, "FF5838")
        cone = locate(path, shot, "FF923E")
        pads = locate(OUT / (prefix+"feet.png"), sheet(prefix+"feet", landing), "FFD365")
        assert all(p["bounds"] for p in pads) and canopy[3]["pixels"] > 0
        stats = {"nose": cone[0]["bounds"], "top": min(p["bounds"]["top"] for p in canopy if p["pixels"]),
                 "pads": [p["bounds"]["bottom"] for p in pads]}
        print("Measured", stats, flush=True)
        return stats

    # Detect occlusion against the actual artwork. Limit corrections to this new board.
    observed = inspect("before-")
    changes = []
    if not observed["nose"] or observed["nose"]["top"] > 137:
        changes.append({"op":"update", "id":"scrub", "fields":{"at":{"x":560,"y":22},"width":520}})
    if observed["top"] < 100:
        module = next(op for op in ops if op["op"] == "setModule")
        original = "fn canopyScale(head) = 7.5"
        assert original in module["source"]
        changes.append({**module, "source":module["source"].replace(original,
            "fn canopyScale(head) = clamp((head-102)/21.5,0,7.5)")})
    # The bright pads must just touch the deck at y=649. One link moves the complete gear.
    bottom = max(observed["pads"])
    if abs(bottom - 649) > .6:
        link = next(a for a in first["appReports"][0]["attachments"] if a["child"]=="feet")
        assert link["editable"] and abs(bottom-649) < 10
        changes.append({"op":"editAttachment","id":"launch","child":"feet","line":link["line"],
                        "y":round(link["y"] + 649 - bottom,1)})
    (OUT / "repairs.json").write_text(json.dumps(changes, ensure_ascii=False,indent=2), encoding="utf8")
    if changes:
        rev = commit(rev, changes+read("trials"), "polaris-review")["revision"]
    fixed = inspect("")
    assert fixed["top"] >= 100 and fixed["nose"] and fixed["nose"]["top"] <= 137
    assert all(abs(v-649) <= .6 for v in fixed["pads"])
    assert first["appReports"][1]["memberCount"] == first["added"]
    page.screenshot(path=OUT / "start.png")
    sheet("mission", review)
    assert not call("canvas_media")["entries"]
    assert not call(detail="runtime", ids=["launch"])["instances"]
    page.locator("#file-history > summary").click()
    with page.expect_download() as download:
        page.locator("#project-export").click()
    project = OUT / "Polaris-08.mgcanvas"
    download.value.save_as(project)
    face("scenario", "select").select_option("手动回收")
    face("launch").click()
    expect(face("launch")).to_have_text("暂停")
    face("launch").click()
    seek(24)
    page.screenshot(path=OUT / "separation.png")
    seek(38)
    expect(face("release")).to_be_enabled()
    face("release").click()
    expect(face("release")).to_be_disabled()
    seek(41)
    page.mouse.move(20, 65)
    page.screenshot(path=OUT / "return.png")
    state = call(detail="runtime", ids=["launch"], fields=["deployed"])
    assert state["instances"][0]["state"]["deployed"] == 38
    sheet("standard", dict(review, events=[], times=[5, 14, 27, 46]))
    assert call(detail="runtime", ids=["launch"], fields=["deployed"])["instances"] == state["instances"]
    face("savePoint").click()
    assert "手动回收" in call(detail="full", ids=["logLine"])["objects"][0]["object"]["text"]
    call("canvas_history", baseRevision=call(detail="status")["revision"], operationId="undo-log", action="undo")
    assert call(detail="full", ids=["logLine"])["objects"][0]["object"]["text"] == "尚未记录"
    seek(60)
    page.screenshot(path=OUT / "finish.png")
    page.close()
    page = open_board(project)
    status = call(detail="status")
    assert status["board"]["objectCount"] == first["added"]
    check = call("canvas_plan", baseRevision=status["revision"], trialsOnly=True, operations=read("trials"))
    assert check["scriptTrials"] == first["scriptTrials"]
    assert not errors, errors
    page.close()
    print("WebMCP sheets, isolated runtime, real controls, write, undo, native export, reopen and replay passed.")


if __name__ == "__main__":
    subprocess.run(["node", "scripts/aurora-demo/polar.mjs"], cwd=ROOT, check=True)
    with serve() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--enable-blink-features=WebMCP"])
        try:
            run(browser, url)
        finally:
            browser.close()
