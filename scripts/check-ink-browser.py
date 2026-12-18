"""Replay the ink renderer and mouse chords in local Chromium. Requires Playwright."""
import argparse
import posixpath
import base64
import json
import re
from pathlib import Path

from project_test_utils import project_payload
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_header_disclosure

ROOT = Path(__file__).resolve().parents[1]
HOOK = """(() => {
  const qa=window.inkQA={writes:0, errors:[], track:false};
  document.addEventListener('pointerdown',event=>{
    if(event.isTrusted&&event.pointerType==='mouse')qa.mouseId=event.pointerId;
  },true);
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){
    if(this.transaction.db.name==='mg-canvas-workspaces'){
      qa.writes++;
    }
    return put.apply(this,args);
  };
  const proto=CanvasRenderingContext2D.prototype;
  for(const name of ['beginPath','lineTo','arc','stroke','fill']){
    const original=proto[name];
    proto[name]=function(...args){
      if(this.canvas.id==='canvas'){
        if(name==='beginPath'){this.qaLine=undefined;this.qaArc=undefined;}
        if(name==='lineTo')this.qaLine=args;
        if(name==='arc')this.qaArc=args;
        if(name==='stroke'||name==='fill'){
          const line=name==='stroke',p=line?this.qaLine:this.qaArc,color=line?this.strokeStyle:this.fillStyle;
          if(p&&(color==='#116677'||color==='#445566')){
            const t=this.getTransform(),r=this.canvas.getBoundingClientRect(),d=devicePixelRatio;
            qa[color]=[(t.a*p[0]+t.c*p[1]+t.e)/d+r.left,(t.b*p[0]+t.d*p[1]+t.f)/d+r.top];
            if(color==='#445566')qa.zoom=t.a/d;
          }
        }
      }
      return original.apply(this,args);
    };
  }
  function afterInput(e){
    if(!qa.track||e.target.id!=='canvas'||e.buttons!==1)return;
    const last=e.getCoalescedEvents?.().at(-1)??e;
    qa.latest=[last.clientX,last.clientY];
    if(!qa.pending)qa.pending=requestAnimationFrame(()=>{
      qa.pending=0;
      const tip=qa['#116677'];
      qa.errors.push(tip?Math.hypot(tip[0]-qa.latest[0],tip[1]-qa.latest[1]):Infinity);
    });
  }
  document.addEventListener('pointermove',afterInput);
  document.addEventListener('pointerrawupdate',afterInput);
})();"""


def units(file):
    match = re.search(r"^const units=(.*);$", file.read_text(encoding="utf-8"), re.M)
    needed = {"features/ink.js", "features/ink-input.js", "renderers/canvas2d/canvas.js", "scene/board.js", "platform/project.js", "features/image-assets.js"}
    if not match:
        # The current React HTML embeds a single bundle. The renderer checks use
        # the matching engine modules generated alongside it in dist/.
        graph = {}

        def visit(path):
            if path in graph:
                return
            code = (file.parent / path).read_text(encoding="utf-8")
            imports = re.findall(r"\bfrom\s+[\"'](\.[^\"'\n]+)[\"']", code)
            deps = {name: posixpath.normpath(posixpath.join(posixpath.dirname(path), name)) for name in imports}
            for dep in deps.values():
                visit(dep)
            graph[path] = {"path": path, "code": code, "deps": deps}

        for path in sorted(needed):
            visit(path)
        return list(graph.values())

    graph = json.loads(match[1])
    for item in reversed(graph):
        if item["path"] in needed:
            needed.update(item["deps"].values())
    return [item for item in graph if item["path"] in needed]


def dispatch_pen(session, kind, x, y, force):
    session.send("Input.dispatchMouseEvent", {"type": kind, "x": x, "y": y, "force": force,
                 "pointerType": "pen", "button": "none" if kind == "mouseMoved" else "left",
                 "buttons": 0 if kind == "mouseReleased" else 1, "clickCount": 1})


def pen_direct(page):
    canvas = page.locator("#canvas")
    session = page.context.new_cdp_session(page)
    doc = {"schemaVersion": 1, "id": "pen-direct", "theme": "paper", "order": [], "objects": {}, "assets": {}}
    page.locator("#project-picker").set_input_files({"name": "pen.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(doc).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.wait_for_function("() => Boolean(window.mgCanvasTools)")

    def read():
        data = page.evaluate("""async ()=>(await mgCanvasTools.callTool('canvas_read',{detail:'full'})).structuredContent""")
        assert data["ok"], data
        return data

    def pen(kind, x, y, force):
        dispatch_pen(session, kind, x, y, force)

    page.locator("#tool-ink").click()
    page.locator("#ink-color").fill("#116677")
    page.locator("#ink-eraser").click()
    # Leaving the ink tool restores the last writing brush for direct pen input.
    for index, (key, tool) in enumerate((("v", "select"), ("h", "hand"), ("c", "connect"),
                                         ("m", "mind"), ("t", "sticky"), (None, "path"))):
        if key:
            canvas.focus()
            page.keyboard.press(key)
        else:
            page.locator("#tool-path").click()
            page.mouse.click(260, 270)
        active = page.locator("#tool-" + tool)
        assert active.get_attribute("aria-pressed") == "true", tool
        assert page.locator("#ink-tools").is_hidden()
        x, y = 310 + index * 60, 310 + index * 20
        before = read()
        pen("mousePressed", x, y, .2)
        pen("mouseMoved", x + 20, y + 5, .8)
        if index == 0:
            page.wait_for_function(
                """([x,y]) => inkQA['#116677']?.every((n,i)=>Math.abs(n-[x,y][i]) < .02)""",
                arg=[x + 20, y + 5],
            )
            # The preview is visible before anything can be undone.
            assert page.locator("#undo").is_disabled()
        pen("mouseReleased", x + 26, y + 7, 0)
        after = read()
        assert len(after["objects"]) == len(before["objects"]) + 1, (tool, after)
        mark = after["objects"][-1]["object"]
        assert mark["kind"] == "ink" and mark["color"] == "#116677", mark
        assert abs(mark["samples"][0][2] - .2) < 1e-5 and abs(mark["samples"][-1][2] - .8) < 1e-5, mark
        assert active.get_attribute("aria-pressed") == "true", tool
        assert after["viewport"] == before["viewport"], tool
        if tool == "path":
            page.mouse.click(290, 280)
            assert page.locator("#path-finish").is_enabled()

    # Cancel a pen stroke while a different tool remains active.
    before = read()
    pen("mousePressed", 640, 510, .5)
    pen("mouseMoved", 680, 530, .5)
    page.keyboard.press("Escape")
    pen("mouseReleased", 680, 530, 0)
    assert read()["revision"] == before["revision"]
    assert page.locator("#tool-path").get_attribute("aria-pressed") == "true"
    page.keyboard.press("v")

    # Chromium needs an active pen for capture. CDP only exposes the tip, so
    # inject the eraser button flags for this contact on its way to the app.
    canvas.evaluate("""canvas => {
      canvas.addEventListener('pointerdown', e=>Object.defineProperties(e,
        {button:{value:5},buttons:{value:32}}),{capture:true,once:true});
    }""")
    pen("mousePressed", 310, 310, .2)
    pen("mouseReleased", 310, 310, 0)
    assert len(read()["objects"]) == len(before["objects"]) - 1
    page.keyboard.press("Control+z")
    assert read()["objects"] == before["objects"]
    pressure_controls(page, read, pen)
    session.detach()


def pressure_controls(page, read, pen):
    def settings(target):
        open_header_disclosure(target, "diagnostics")
        target.locator('#view-settings [data-settings-page="creation"]').click()
        target.locator("#view-settings .pressure-entry").click()
        panel = target.get_by_role("dialog", name="手写压感曲线")
        expect(panel).to_be_visible()
        return panel

    before = read()
    panel = settings(page)
    expect(panel.get_by_role("button", name="默认", exact=True)).to_have_attribute("aria-pressed", "true")
    panel.get_by_role("button", name="轻压").click()
    pad = panel.locator("canvas").bounding_box()
    x, y = pad["x"] + 40, pad["y"] + 42
    pen("mousePressed", x, y, .25)
    pen("mouseMoved", x + 30, y + 6, .75)
    expect(panel.locator(".pressure-live")).to_be_visible()
    pen("mouseReleased", x + 48, y + 9, 0)
    report = panel.locator(".pressure-pad span")
    expect(report).to_have_text("笔压 75% → 90%")
    panel.get_by_role("button", name="重压").click()
    expect(report).to_have_text("笔压 75% → 55%")
    panel.get_by_role("button", name="清空").click()
    expect(panel.get_by_role("button", name="清空")).to_be_disabled()
    panel.get_by_role("button", name="轻压").click()
    middle = panel.get_by_role("slider").nth(2)
    box = middle.bounding_box()
    x, y = box["x"] + box["width"]/2, box["y"] + box["height"]/2
    height = panel.locator(".pressure-plot").bounding_box()["height"]
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x, y + height * .1)
    expect(middle).to_have_attribute("aria-valuenow", "63")
    page.keyboard.press("Escape")
    page.mouse.up()
    expect(middle).to_have_attribute("aria-valuenow", "73")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x, y + height * .1)
    page.mouse.up()
    middle.press("ArrowUp")
    expect(middle).to_have_attribute("aria-valuenow", "64")
    expect(panel.get_by_role("button", name="自定义")).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("Escape")
    expect(page.locator("#diagnostics-toggle")).to_be_focused()
    assert read()["revision"] == before["revision"]
    pen("mousePressed", 400, 400, .25)
    pen("mouseMoved", 425, 405, .5)
    pen("mouseReleased", 450, 405, 0)
    after = read()
    assert [s[2] for s in after["objects"][-1]["object"]["samples"]] == [.45, .64, .64]

    # Another window inherits both the active mode and the editable curve.
    other = page.context.new_page()
    other.goto(page.url)
    second = settings(other)
    expect(second.get_by_role("slider").nth(2)).to_have_attribute("aria-valuenow", "64")
    second.get_by_role("button", name="等宽").click()
    expect(page.locator("#view-settings .pressure-entry span")).to_have_text("等宽")
    pen("mousePressed", 500, 400, .25)
    pen("mouseMoved", 525, 405, .75)
    pen("mouseReleased", 550, 405, 0)
    current = read()
    assert current["objects"][:-1] == after["objects"]
    assert all(s[2] == .5 for s in current["objects"][-1]["object"]["samples"])
    second.get_by_role("button", name="自定义").click()
    expect(second.get_by_role("slider").nth(2)).to_have_attribute("aria-valuenow", "64")
    second.get_by_role("button", name="恢复默认").click()
    expect(page.locator("#view-settings .pressure-entry span")).to_have_text("默认")
    other.close()


def mouse_pan(page):
    session = page.context.new_cdp_session(page)
    reference = {"kind":"ink", "id":"guide", "at":{"x":0,"y":0}, "samples":[[0,0,.5],[24,0,.5]],
                 "brushVersion":1, "baseWidth":2, "color":"#445566"}
    doc = {"schemaVersion":2, "id":"ink-browser-test", "theme":"paper", "order":["guide"], "objects":{"guide":reference}, "assets":{}}
    board = {"format":"mg-canvas.project", "version":1, "document":doc, "assets":{}}

    def open_board(data):
        page.locator("#project-picker").set_input_files({"name":"ink.mgcanvas", "mimeType":"application/json", "buffer":data})
        page.wait_for_timeout(650)

    def export():
        with page.expect_download() as download:
            open_header_disclosure(page, "file-history")
            page.locator("#project-export").click()
        return download.value.path().read_bytes()

    def frame():
        page.evaluate("() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")

    def mouse(kind, x, y, button, buttons):
        session.send("Input.dispatchMouseEvent", {"type":kind,"x":x,"y":y,"button":button,"buttons":buttons,
                     "pointerType":"mouse","clickCount":0 if kind=="mouseMoved" else 1})

    open_board(json.dumps(board).encode())
    original = export()
    page.locator("#tool-ink").click()
    frame()
    before, writes = page.evaluate("[inkQA['#445566'],inkQA.writes]")
    if before is None:
        state=page.evaluate("({status:document.querySelector('#status')?.textContent,zoom:document.querySelector('#zoom-read')?.textContent,qa:inkQA})")
        raise AssertionError(("missing painted guide",project_payload(original)["document"]["order"],state))
    mouse("mousePressed",250,230,"middle",4)
    mouse("mouseMoved",251,230,"middle",4)
    frame()
    after = page.evaluate("inkQA['#445566']")
    assert abs(after[0]-before[0]-1)<.001 and abs(after[1]-before[1])<.001, (before,after)
    mouse("mouseMoved",308,265,"middle",4)
    mouse("mouseReleased",308,265,"middle",0)
    page.wait_for_timeout(650)
    assert export()==original and page.evaluate("inkQA.writes")==writes
    assert page.locator("#tool-ink").get_attribute("aria-pressed")=="true"

    page.locator("#ink-highlighter").click()
    mouse("mousePressed",310,315,"left",1)
    mouse("mouseMoved",380,315,"left",1)
    mouse("mousePressed",380,315,"middle",5)
    mouse("mouseMoved",510,373,"middle",5)
    page.wait_for_timeout(650)
    assert page.evaluate("inkQA.writes")==writes and page.locator("#undo").is_disabled()
    mouse("mouseReleased",510,373,"middle",1)
    mouse("mouseMoved",552,373,"left",1)
    mouse("mouseReleased",552,373,"left",0)
    mixed=export()
    saved=project_payload(mixed)
    edited=saved["document"]
    strokes=[edited["objects"][k] for k in edited["order"][len(doc["order"]):]]
    assert len(strokes)==1
    zoom=page.evaluate("inkQA.zoom")
    mark=strokes[0]
    assert mark["brushVersion"]==2 and mark["subpixel"] and all(s[2]==.5 for s in mark["samples"])
    first,last=mark["samples"][0],mark["samples"][-1]
    assert abs((last[0]-first[0])*zoom-112)<.001 and all(abs(s[1]-first[1])<.001 for s in mark["samples"])
    page.locator("#undo").click()
    assert export()==original
    page.locator("#redo").click()
    assert export()==mixed
    page.wait_for_function("baseline=>inkQA.writes>baseline",arg=writes)
    open_board(mixed)
    reopened=project_payload(export())
    assert reopened["document"]==edited and reopened["assets"]==saved["assets"]

    if page.locator("#ink-tools").is_hidden():
        page.locator("#tool-ink").click()
    page.locator("#ink-pen").click()
    frame()
    zoom=page.evaluate("inkQA.zoom")
    page.locator("#canvas").evaluate("""canvas=>canvas.addEventListener('pointerdown',
      e=>inkQA.penId=e.pointerId,{once:true})""")
    writes=page.evaluate("inkQA.writes")
    dispatch_pen(session,"mousePressed",300,295,.2)
    dispatch_pen(session,"mouseMoved",365,295,.8)
    mouse("mousePressed",420,370,"middle",4)
    mouse("mouseMoved",480,400,"middle",4)
    # CDP shares mouse button state across devices. Send just the concurrent
    # pen move to the captured ID so the middle mouse button stays held.
    page.locator("#canvas").evaluate("""canvas=>canvas.dispatchEvent(new PointerEvent('pointermove',{
      pointerId:inkQA.penId,pointerType:'pen',isPrimary:true,button:-1,buttons:1,
      clientX:710,clientY:305,pressure:.3,bubbles:true,cancelable:true}))""")
    page.wait_for_timeout(650)
    assert page.evaluate("inkQA.writes")==writes
    mouse("mouseReleased",480,400,"middle",0)
    dispatch_pen(session,"mouseMoved",744,307,.9)
    dispatch_pen(session,"mouseReleased",744,307,0)
    split=project_payload(export())["document"]
    assert len(split["order"])==len(edited["order"])+2
    a,b=(split["objects"][k] for k in split["order"][-2:])
    def ends(item):
        return [(item["at"]["x"]+s[0],item["at"]["y"]+s[1]) for s in [item["samples"][0],item["samples"][-1]]]
    (a0,a1),(b0,b1)=ends(a),ends(b)
    assert abs((a1[0]-a0[0])*zoom-65)<.001 and abs((b1[0]-b0[0])*zoom-34)<.001
    assert (b0[0]-a1[0])*zoom>200 and abs(b["samples"][0][2]-.3)<1e-5
    page.locator("#undo").click()
    after_undo=project_payload(export())
    assert after_undo["document"]==edited and after_undo["assets"]==reopened["assets"]

    # Release the writing button first. Only the pre-pan piece is published.
    mouse("mousePressed",310,360,"left",1)
    mouse("mouseMoved",355,360,"left",1)
    mouse("mousePressed",355,360,"middle",5)
    mouse("mouseMoved",423,375,"middle",5)
    mouse("mouseReleased",423,375,"left",4)
    mouse("mouseMoved",495,399,"middle",4)
    mouse("mouseReleased",495,399,"middle",0)
    early=project_payload(export())["document"]
    assert len(early["order"])==len(edited["order"])+1
    begin,end=ends(early["objects"][early["order"][-1]])
    assert abs((end[0]-begin[0])*zoom-45)<.001 and end[1]==begin[1]
    page.locator("#ink-color").fill("#116677")
    page.evaluate("inkQA.track=true")
    mouse("mousePressed",320,430,"left",1)
    for i in range(1,89):
        mouse("mouseMoved",320+i*4.75,430+(i%28)*.81,"left",1)
        if i%8==0:
            frame()
    frame()
    page.evaluate("inkQA.track=false")
    mouse("mouseReleased",738,430+(88%28)*.81,"left",0)
    errors=page.evaluate("inkQA.errors")
    assert len(errors)>=10 and max(errors)<.02, (len(errors),max(errors))
    return {"nextFrameChecks":len(errors),"maxPaintedTipErrorCss":round(max(errors),6),"panOnlyWrites":0}


def module_url(name, imports=()):
    code=(ROOT/"scripts"/name).read_text(encoding="utf-8")
    for dep in imports:
        code=code.replace('"./'+dep+'"','"'+module_url(dep)+'"')
    return "data:text/javascript;base64,"+base64.b64encode(code.encode()).decode()


def capture_zooms(page, url):
    page.set_viewport_size({"width":2600,"height":1220})
    if page.locator("#ink-tools").is_hidden():
        page.locator("#tool-ink").click()
    page.locator("#ink-pen").click()
    page.locator("#ink-width").evaluate("e=>{e.value='3';e.dispatchEvent(new Event('input',{bubbles:true}))}")
    page.locator("#ink-color").fill("#116677")
    run=page.evaluate("async url=>(await import(url)).editorZoom()",url)

    def export():
        with page.expect_download() as waiting:
            open_header_disclosure(page, "file-history")
            page.locator("#project-export").click()
        return waiting.value.path().read_bytes()

    saved=export()
    doc=project_payload(saved)["document"]
    strokes=[doc["objects"][k] for k in doc["order"][-len(run["ends"]):]]
    for s,(dx,dy) in zip(strokes,run["ends"],strict=True):
        assert s["kind"]=="ink" and s["baseWidth"]==3 and s["color"]=="#116677" and all(p[2]==.5 for p in s["samples"])
        a,b=s["samples"][0],s["samples"][-1]
        assert abs((b[0]-a[0])-dx)<1e-6 and abs((b[1]-a[1])-dy)<1e-6,(a,b,dx,dy)
    page.locator("#project-picker").set_input_files({"name":"zoom.mgcanvas","mimeType":"application/json","buffer":saved})
    page.wait_for_timeout(650)
    assert export()==saved
    return run["frames"]

def editor_page(context, file):
    page=context.new_page()
    page.add_init_script(HOOK)
    page.on("dialog",lambda dialog:dialog.accept())
    page.goto(file.resolve().as_uri())
    page.locator("#ink-swatch-223344").wait_for(state="attached")
    page.wait_for_function("!document.querySelector('#status').textContent.includes('正在检查')")
    return page


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline",type=Path)
    version=re.search(r'previewVersion="([^"]+)"',(ROOT/"scripts"/"release.mjs").read_text(encoding="utf-8"))[1]
    parser.add_argument("--current",type=Path,default=ROOT/"dist"/f"Canvas-{version}-Preview.html")
    parser.add_argument("--image",type=Path,help="Write the two-scale PNG comparison")
    parser.add_argument("--capture-zoom",action="store_true",help="Capture at 5, 25, 100 and 400 percent and compare at a common viewing zoom")
    parser.add_argument("--detail-image",type=Path,help="Write the maximum-zoom centerline and edge comparison")
    parser.add_argument("--report",type=Path,help="Write numerical measurements as UTF-8 JSON")
    parser.add_argument("--chrome",help="Chromium executable (default: installed Google Chrome)")
    args=parser.parse_args()
    baseline=args.baseline or ROOT/"preview"/("Canvas-M5AZ-Preview.html" if args.capture_zoom else "Canvas-M5AX-Preview.html")
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel=None if args.chrome else "chrome",executable_path=args.chrome,headless=True)
        context=browser.new_context(viewport={"width":1280,"height":820},device_scale_factor=1.5)
        page=editor_page(context,args.current)
        pen_direct(page)
        ui=mouse_pan(page)
        if args.capture_zoom:
            url=module_url("replay-ink-zoom.mjs",["replay-ink.mjs","ink-zoom-traces.mjs"])
            ui["captureZoom"]=capture_zooms(page,url)
        else:
            url=module_url("replay-ink.mjs")
        # An uninstrumented page keeps the timing probes out of Canvas calls.
        bench=context.new_page()
        results=bench.evaluate("""async ([url,method,groups])=>{
          try{return await (await import(url))[method](groups)}catch(error){return {error:error.message}}
        }""",[url,"replayInkZoom" if args.capture_zoom else "replayInk",[units(baseline),units(args.current)]])
        if "error" in results:
            raise RuntimeError(results["error"])
        image=base64.b64decode(results.pop("png"))
        if args.image:
            args.image.write_bytes(image)
        if "detail" in results:
            detail=base64.b64decode(results.pop("detail"))
            if args.detail_image:
                args.detail_image.write_bytes(detail)
        report={"browser":browser.version,"baseline":baseline.name,"build":args.current.name,"editor":ui,**results}
        if args.report:
            args.report.write_text(json.dumps(report,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
        print(json.dumps(report,indent=2))
        browser.close()


if __name__=="__main__":
    main()
