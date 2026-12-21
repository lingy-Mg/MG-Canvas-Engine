"""Build a new native project from an empty live editor using only registered WebMCP operations."""
import base64
import json
from pathlib import Path
import runpy
import subprocess
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "dist/qa/launch-lab"
serve = runpy.run_path(str(ROOT/"scripts/check-interactions-browser.py"))["serve"]
discover = runpy.run_path(str(ROOT/"scripts/check-canvas-tools-browser.py"))["discover_native"]


def run(browser, url):
    page = browser.new_page(viewport={"width": 1660, "height": 1050})
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto(url)
    empty = {"format": "mg-canvas.project", "version": 3, "id": "stella-07", "objects": []}
    page.locator("#project-picker").set_input_files({"name": "逐星 07.mgcanvas",
        "mimeType": "application/json", "buffer": json.dumps(empty).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    discover(page)
    log = []

    def call(name="canvas_read", **args):
        result = page.evaluate("""async ([name,args])=>{
          const result=await document.modelContext.executeTool(qaTools.find(t=>t.name===name),args);
          return typeof result==="string"?JSON.parse(result):result
        }""", [name, args])
        log.append({"tool": name, "detail": args.get("detail"), "batch": len(args.get("operations", [])),
                    "result": {k: v for k, v in result.items() if k not in ("base64","schemas")}})
        (OUT/"live-receipts.json").write_text(json.dumps(log, ensure_ascii=False, indent=2), encoding="utf8")
        assert result["ok"], str(result)[:640]
        return result

    def face(key, selector=".mc-action"):
        return page.locator('.mc-widget[data-id="'+key+'"]').locator(selector)

    def seek(t):
        face("seek","input").evaluate("""(node,t)=>{node.value=t;
          for(const event of ['input','change'])node.dispatchEvent(new Event(event,{bubbles:true}))}""",t)
        expect(face("lift")).to_have_text("继续" if t < 50 else "重新播放")
        page.wait_for_function("()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))")

    def shot(name):
        page.screenshot(path=OUT/(name+".png"))

    before = call(detail="status", ops=["setModule","layoutApps","instantiateApp","inspectApp","previewScript"])
    assert before["board"]["id"]=="stella-07" and before["board"]["objectCount"]==0
    ops = json.loads((OUT/"build.json").read_text(encoding="utf8"))
    review = call("canvas_plan", baseRevision=before["revision"], operations=ops, brief=True, retain=True,
                  minFontPx=0, minGap=0, limit=12)
    assert review["trialCount"] == 3 and review["appReports"][1]["modules"][0]["userCount"] == 3
    assert all(r["compatibility"]["valid"] for r in review["appReports"][2:])
    print("Empty board planned",len(ops),"ops",str(review["after"])[:500],flush=True)
    assert not review["after"]["incomplete"] and not review["after"]["total"]
    assert review["appReports"][-1]["libraries"] == ["逐星读数"]
    assert call(detail="status")["board"]["objectCount"] == 0
    done = call("canvas_edit",baseRevision=before["revision"],operationId="build-stella",planId=review["planId"],brief=True)
    assert done["appReports"]==review["appReports"] and done["changed"]
    rev = done["revision"]
    status = call(detail="status")
    assert status["board"]["objectCount"]==done["added"]
    print("Committed",done["added"],"objects,",sum(t["checkedSteps"] for t in done["scriptTrials"]),"checks",flush=True)
    call("canvas_view",action="fit",baseRevision=rev)
    expect(face("lift")).to_have_text("启动发射")
    expect(face("sampleFast")).to_have_text("推进 10 秒")
    assert not call("canvas_media")["entries"]
    shot("start")
    page.locator("#file-history > summary").click()
    with page.expect_download() as export:
        page.locator("#project-export").click()
    project = OUT/"Stella-07.mgcanvas"
    export.value.save_as(project)
    face("mission","select").select_option("手动开伞")
    face("lift").click()
    expect(face("lift")).to_have_text("暂停")
    face("lift").click()
    seek(21)
    for key in ["sampleStep","sampleStep","sampleFast","sampleFast","sampleFast"]:
        face(key).click()
    traces = call(detail="runtime",ids=["sampleStep","sampleFast"],fields=["cursor"],trace=True)
    assert sorted(item["state"]["cursor"] for item in traces["instances"])==[10,30]
    page.mouse.move(15,55)
    shot("split")
    result = call("canvas_snapshot",maxEdge=1600)
    (OUT/"mcp.png").write_bytes(base64.b64decode(result["base64"]))
    seek(32)
    expect(face("canopy")).to_be_enabled()
    face("canopy").click()
    expect(face("canopy")).to_be_disabled()
    seek(33.5)
    shot("opening")
    seek(37)
    face("pin").click()
    shot("return")
    assert call(detail="status")["revision"]==rev
    face("store").click()
    saved = call(detail="full",ids=["journal"])["objects"][0]["object"]["text"]
    assert "手动开伞" in saved and "T+00:32" in saved, saved
    call("canvas_history",baseRevision=call(detail="status")["revision"],operationId="undo-journal",action="undo")
    assert "尚未写入"==call(detail="full",ids=["journal"])["objects"][0]["object"]["text"]
    seek(50)
    shot("finish")
    face("lift").press("F2")
    page.locator(".mc-open-studio").click()
    page.locator(".mc-studio-nav [data-page=reuse]").click()
    page.locator(".mc-members > summary").click()
    search=page.get_by_label("搜索组件成员")
    search.fill("fuelOne")
    expect(page.locator(".mc-member-list button")).to_have_count(1)
    expect(page.locator(".mc-member-list")).to_contain_text("一级余量")
    shot("members")
    search.fill("")
    page.locator(".mc-member-stage canvas").click()
    expect(page.locator(".mc-member-list [aria-pressed=true]")).to_have_count(1)
    assert not errors, errors
    page.close()
    # Reopen the exported bytes in a separate workspace, never substitute a disk-generated board.
    fresh=browser.new_page(viewport={"width": 1660, "height":1050})
    fresh.goto(url)
    fresh.locator("#project-picker").set_input_files(project)
    expect(fresh.locator("#status")).to_contain_text("项目已打开")
    discover(fresh)
    page=fresh
    state=call(detail="status")
    assert state["board"]["objectCount"]==done["added"]
    check=call("canvas_plan",baseRevision=state["revision"],trialsOnly=True,
               operations=json.loads((OUT/"trials.json").read_text(encoding="utf8")))
    assert check["scriptTrials"]==done["scriptTrials"]
    print("WebMCP snapshot, controls, journal undo, member selection, native export, reopen and replay passed",flush=True)


if __name__=="__main__":
    subprocess.run(["node","scripts/aurora-demo/live-lab.mjs"],cwd=ROOT,check=True)
    with serve() as url, sync_playwright() as pw:
        browser=pw.chromium.launch(channel="chrome",headless=True,args=["--enable-blink-features=WebMCP"])
        try:
            run(browser,url)
        finally:
            browser.close()
