"""Run after npm run build. Exercise the production editor, including pointerup."""
import argparse
import json
import math
from pathlib import Path
import subprocess
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_preview_settings, professional_context


BOARD = r"""
import {box} from "./tests/fixtures/viewport-access.ts";
import {encodeProject} from "./platform/project.ts";
import {AssetVault} from "./features/image-assets.ts";
import {newCard} from "./features/card-content.ts";
const objects={},order=[];
const chain=process.argv.includes("chain");
function put(o){objects[o.id]=o;order.push(o.id)}
for(let i=0;i<(chain?55000:60000);i++){
  const x=2000+i%300*116,y=1500+Math.floor(i/300)*76;
  put(box("r"+i,x,y));put(box("l"+i,-x-76,-y-43));
}
for(let x=-5;x<=5;x++)for(let y=-4;y<=4;y++){
  if(Math.abs(y)>=2)put({...box("tile"+x+"_"+y,x*110-43,y*72-21),label:"流程 "+x});
}
put(box("start",-310,-24,100,48,"#d40ad4"));
put(box("near",-180,-24,100,48,"#a60eb8"));
if(chain){
  for(let i=1;i<=9998;i++)put(box("row"+i,-180+112*i,-24,100,48));
  put(box("balance",-1119696,1000));put(box("extra",0,1500));
}
put({...newCard("markdown",{x:-46,y:chain?1000:-45},"# 会议安排\n讨论工作计划"),id:"paper",width:160,height:90});
put({kind:"mindmap",id:"map",origin:{x:218,y:chain?1000:0},rootId:"a",layout:"right",topics:{
 a:{id:"a",text:"议程",collapsed:false,childIds:["b","c"]},
 b:{id:"b",text:"评审",collapsed:false,childIds:[]},
 c:{id:"c",text:"分工",collapsed:false,childIds:[]}}});
process.stdout.write(encodeProject({schemaVersion:1,id:"collision",theme:"paper",order,objects,assets:{}},new AssetVault()));
"""

TRACE = """() => {
  localStorage.setItem("mg-canvas:workspace-theme","light");
  const proto=CanvasRenderingContext2D.prototype,fill=proto.fill;
  window.probes={};window.tasks=[];window.slowFrames=[];
  new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>[e.startTime,e.duration]))).observe({type:"longtask"});
  if(PerformanceObserver.supportedEntryTypes.includes("long-animation-frame")){
    new PerformanceObserver(list=>{
      for(const e of list.getEntries())slowFrames.push({start:e.startTime,duration:e.duration,blocking:e.blockingDuration,
        scripts:e.scripts.map(s=>[s.invoker,s.duration])});
    }).observe({type:"long-animation-frame"});
  }
  proto.fill=function(){
    if(this.canvas.id==="canvas"&&(this.fillStyle==="#d40ad4"||this.fillStyle==="#a60eb8")){
      const m=this.getTransform(),p=m.transformPoint({x:50,y:24});
      probes[this.fillStyle]=[p.x,p.y,m.a];
    }
    return fill.apply(this,arguments);
  };
}"""

DRAG = """async ({frames,x,y})=>{
  const canvas=document.querySelector("#canvas"),raf=()=>new Promise(requestAnimationFrame);
  const intervals=[],positions=[],outliers=[];
  let last=await raf(),start=performance.now();
  for(let i=0;i<frames;i++){
    const dx=12+155*(1-Math.cos(i*Math.PI/30))/2;
    const input=performance.now();
    canvas.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,pointerType:"mouse",
      pointerId:1,buttons:1,clientX:x+dx,clientY:y}));
    const handled=performance.now(),t=await raf();
    if(t-last>25)outliers.push({i,input,dispatch:handled-input,gap:t-last,wait:performance.now()-handled});
    intervals.push(t-last);last=t;
    positions.push([probes["#d40ad4"][0],probes["#a60eb8"][0]]);
  }
  const before=performance.now();
  canvas.dispatchEvent(new PointerEvent("pointerup",{bubbles:true,pointerType:"mouse",
    pointerId:1,button:0,clientX:x+154,clientY:y}));
  const release=performance.now()-before,settle=[];
  const released=last;
  while(last-released<800){
    const t=await raf();settle.push([t-last,probes["#a60eb8"][0],probes["#d40ad4"][0]]);last=t;
  }
  return {start,intervals,positions,release,settle,outliers,longTasks:tasks.filter(t=>t[0]>=start),
    slowFrames:slowFrames.filter(e=>e.start>=start)};
}"""


def stats(values):
    ordered = sorted(values)
    return {str(p): round(ordered[math.ceil(p / 100 * len(ordered)) - 1], 2) for p in (50, 95, 99, 100)}


def run(browser, board, name, frames, folder, reference=None):
    enabled = name in ("on", "chain")
    context = professional_context(browser, viewport={"width": 1280, "height": 800}, reduced_motion="no-preference")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("(" + TRACE + ")()")
    if reference:
        page.add_init_script("""{
          const observer=new MutationObserver(()=>{
            if(document.querySelector("#layers .layer")){
              window.layersReady=performance.now();observer.disconnect();
            }
          });
          observer.observe(document,{subtree:true,childList:true});
        }""")
    entry = reference if name == "original" else Path("dist/Canvas-M5BE-Preview.html")
    page.goto(entry.resolve().as_uri())
    close = open_preview_settings(page, "interaction")
    toggle = page.get_by_role("switch", name="对象自动避让")
    if name != "original":
        expect(toggle).not_to_be_checked()
        if enabled or name == "cycled":
            toggle.click()
            expect(toggle).to_be_checked()
        if name == "cycled":
            toggle.click()
            expect(toggle).not_to_be_checked()
    close.click()
    page.locator("#project-picker").set_input_files(board)
    expect(page.locator("#status")).to_contain_text("项目已打开", timeout=90000)
    expect(page.locator("#layers .layer").first).to_be_attached()
    page.locator("#zoom-in").click()
    page.wait_for_timeout(300)
    page.evaluate("""async ()=>{
      const c=document.querySelector("#canvas"),r=c.getBoundingClientRect();
      // A zoom can reuse a raster without calling fill() again. The viewport
      // reports the live camera; older comparison builds only expose probes.
      const view=(await window.mgCanvasTools?.callTool("canvas_read",{limit:1}))?.structuredContent?.viewport;
      const p=probes["#d40ad4"],z=view?.zoom??p?.[2]??.05;
      const x=view?.offset.x??(p?p[0]+260*z:r.width/2),y=view?.offset.y??(p?p[1]:r.height/2);
      for(let i=0;i<10;i++)c.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,
         ctrlKey:true,clientX:r.left+x,clientY:r.top+y,deltaY:Math.log(z)/.03}));
    }""")
    page.wait_for_function('()=>Math.abs(probes["#d40ad4"]?.[2]-1)<.01&&Math.abs(probes["#a60eb8"]?.[2]-1)<.01', timeout=5000)
    page.wait_for_timeout(750)
    if reference:
        # Collect outside the sampled gesture. Compare retained JS heaps under
        # identical collection conditions, independently of canvas GPU memory.
        session = page.context.new_cdp_session(page)
        session.send("HeapProfiler.collectGarbage")
        heap = session.send("Runtime.getHeapUsage")["usedSize"]
        session.detach()
        page.wait_for_timeout(150)
    canvas = page.locator("#canvas").bounding_box()
    probe, near = page.evaluate('()=>[probes["#d40ad4"],probes["#a60eb8"]]')
    x, y = canvas["x"] + probe[0], canvas["y"] + probe[1]
    page.mouse.move(x, y)
    page.mouse.down()
    result = page.evaluate(DRAG, {"frames": frames, "x": x, "y": y})
    if reference:
        result.update(heapBytes=heap, layersReadyMs=page.evaluate("window.layersReady"))
    page.mouse.up()
    expect(page.locator("#status")).to_have_attribute("data-workspace", "saved", timeout=30000)
    saved = page.evaluate("""async()=>new Promise((resolve,reject)=>{
        const open=indexedDB.open("mg-canvas-workspaces",1);
        open.onsuccess=()=>{
          const db=open.result,tx=db.transaction("sessions"),req=tx.objectStore("sessions").get([location.pathname,"document"]);
          req.onsuccess=()=>{
            const doc=req.result;
            const o=doc?.objects;
            let pushed=0;
            if(o?.row1)for(let i=1;i<=9998;i++)if(o["row"+i].at.x===-44+112*i)pushed++;
            resolve(doc?[doc.order.length,o.start.at.x,o.near.at.x,o.paper.at.x,o.map.origin.x,pushed]:null);
          };
          tx.oncomplete=()=>db.close();tx.onabort=()=>reject(tx.error);
        };
    })""")
    assert saved and saved[0]==120070 and saved[1]==-156, saved
    if name == "chain":
        assert saved[2:] == [-44, -46, 218, 9998], saved
    elif enabled:
        assert saved[2:4]==[-44,68] and saved[4]>218, saved
    else:
        assert saved[2:]==[-180,-46,218,0], saved
    page.screenshot(path=folder / (name + ".png"))
    (folder / (name + ".json")).write_text(json.dumps(result), encoding="utf-8")
    active, passive = zip(*result["positions"])
    end = result["settle"][-1][1]
    gap = min(min(b-a-100 for a, b in result["positions"]), min(b-a-100 for _, b, a in result["settle"]))
    transition, elapsed = [], 0
    for step, _, _ in result["settle"]:
        transition.append(step)
        elapsed += step
        if elapsed >= 220:
            break
    print(json.dumps({"mode": name, "frames": frames, "drag_ms": stats(result["intervals"]),
                      "duration_s": round(sum(result["intervals"]) / 1000, 2),
                      "transition_ms": stats(transition),
                      "settle_ms": stats([r[0] for r in result["settle"]]),
                      "release_ms": round(result["release"], 2), "long_tasks": result["longTasks"],
                      "travel": round(max(active) - probe[0]), "pushed": round(end - near[0]),
                      "min_gap": round(gap, 2)}), flush=True)
    assert max(max(active), result["settle"][-1][2]) - probe[0] > 120 and not errors, errors
    if enabled:
        assert end-near[0] >= 130 and gap >= 11.8, result["settle"]
        assert len({r[1] for r in result["settle"]}) > 4, result["settle"]
        if frames>=120:
            assert sum(abs(a-b) > .001 for a, b in zip(passive, passive[1:])) > frames // 3
    else:
        assert max(passive) == min(passive) == near[0]
    page.keyboard.press("Control+z")
    page.wait_for_function('p=>Math.abs(probes["#d40ad4"][0]-p[0])<.01&&Math.abs(probes["#a60eb8"][0]-p[1])<.01',
                           arg=[probe[0], near[0]], timeout=5000)
    context.close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--frames", type=int, default=600)
    cli.add_argument("--runs", type=int, default=1)
    cli.add_argument("--chain", action="store_true", help="propagate through 10,000 aligned rectangles")
    cli.add_argument("--out", type=Path, default=Path("dist/qa/collision"))
    cli.add_argument("--compare-disabled", type=Path, metavar="ORIGINAL_HTML",
                     help="alternate a pre-feature editor with default off and toggled back off")
    args = cli.parse_args()
    out = args.out
    if args.chain:
        out = out / "chain"
    out.mkdir(parents=True, exist_ok=True)
    board = out / "board.mgcanvas"
    with board.open("wb") as stream:
        subprocess.run(["node", "--input-type=module", "-e", BOARD, "chain" if args.chain else "mixed"], stdout=stream, check=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        print(browser.version, flush=True)
        modes = ["chain"] if args.chain else ["on", "off"]
        if args.compare_disabled:
            out = out / "disabled"
            modes = ["original", "off", "cycled"]
        for i in range(args.runs):
            folder = out / str(i)
            folder.mkdir(parents=True, exist_ok=True)
            for name in modes:
                run(browser, board, name, args.frames, folder, args.compare_disabled)
            modes = modes[1:] + modes[:1]
