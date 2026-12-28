"""Measure low-zoom wheel interactions in isolated Chromium contexts."""
import argparse
import json
import re
import statistics
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_header_disclosure, professional_context


FIXTURE = r"""
import {readFileSync} from "node:fs";
import {largeBoard} from "./tests/fixtures/large-board.ts";
import {newCard} from "./features/card-content.ts";
import {createTable} from "./features/table.ts";
import {AssetVault} from "./features/image-assets.ts";
import {decodeProject,encodeProject} from "./platform/project.ts";
const {document:board}=largeBoard(1920);
const fixture=decodeProject(readFileSync("docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas","utf8"));
const asset=fixture.assets[0];
board.schemaVersion=9;
board.assets={[asset.meta.id]:asset.meta};
const samples=Array.from({length:640},(_,i)=>[Math.round(i/2),Math.round(22*Math.sin(i/19)),.5+.25*Math.sin(i/17)]);
const note="# 会议安排\n- **审批**和访客权限\n- 查看时间表与设备\n\n> 同步到门口屏幕\n\n\x60\x60\x60js\nconst ok = true;\n\x60\x60\x60";
function put(item){board.objects[item.id]=item;board.order.push(item.id);}
for(let i=0;i<192;i++){
  const {at:{x,y}}=board.objects["s-"+i*10];
  const at=(dx,dy)=>({x:x+dx,y:y+dy});
  put({...newCard("markdown",at(350,90),note),id:"doc-"+i});
  put({...newCard("sticky",at(10,100),"中文便签\nNotes\n回顾议程"),id:"note-"+i});
  const table=createTable(at(160,240));
  put({...table,id:"table-"+i,cells:Array.from({length:6},(_,r)=>Array.from({length:6},(_,c)=>({text:"单元 "+r+c})))});
  put({id:"image-"+i,kind:"image",assetId:asset.meta.id,at:at(120,72),width:210,height:145,rotation:0});
  put({id:"ink-"+i,kind:"ink",at:at(33,185),baseWidth:4,color:"#263655",brushVersion:1,samples});
}
// Non-executable button controls retain the probe colors in every drawing style.
for(const [index,fill] of ["#d40ad4","#a60eb8"].entries()){
  put({id:"drag-probe-"+index,kind:"shape",shape:"rect",at:{x:-1850+830*index,y:-300},width:710,height:550,
    rotation:0,cornerRadius:4,fill,stroke:fill,label:"",interaction:{version:1,kind:"button",value:"false"}});
}
console.log(encodeProject(board,new AssetVault([asset])));
"""

MIXED_FIXTURE = r"""
import {cachePNG,cacheWidth,cacheHeight} from "./tests/fixtures/cache-images.ts";
import {AssetVault} from "./features/image-assets.ts";
import {encodeProject} from "./platform/project.ts";
const board={id:"motion-bench",theme:"paper",schemaVersion:9,objects:{},order:[],assets:{}};
const vault=new AssetVault();
for(let i=0;i<8;i++){
  const id="asset-"+i;
  board.assets[id]=vault.add({meta:{id,mime:"image/png",pixelWidth:cacheWidth,pixelHeight:cacheHeight},bytes:cachePNG(i)});
}
const bytes=new TextEncoder().encode("A,B,C\n1,2,3\n4,5,6");
board.assets.file=vault.add({meta:{id:"file",mime:"application/octet-stream",byteLength:bytes.length},bytes});
const samples=Array.from({length:96},(_,i)=>[i*2,Math.round(22*Math.sin(i/9)),.5+.25*Math.sin(i/7)]);
function put(o){board.objects[o.id]=o;board.order.push(o.id);}
for(let i=0;i<2048;i++){
  const x=(i%64)*260,y=Math.floor(i/64)*310;
  put({id:"image-"+i,kind:"image",assetId:"asset-"+i%8,at:{x,y},width:240,height:146,rotation:0});
  put({id:"file-"+i,kind:"attachment",assetId:"file",name:"sheet-"+i+".csv",at:{x,y:y+152},width:240,height:145,rotation:0});
  put({id:"ink-"+i,kind:"ink",at:{x:x+18,y:y+70},baseWidth:6,color:"#263655",brushVersion:1,samples,
    ...(process.argv.includes("pen")?{subpixel:true}:{})});
}
for(const [index,fill] of ["#d40ad4","#a60eb8"].entries()){
  put({id:"drag-probe-"+index,kind:"shape",shape:"rect",at:{x:-1850+830*index,y:4200},width:710,height:550,
    rotation:0,cornerRadius:4,fill,stroke:fill,label:"",interaction:{version:1,kind:"button",value:"false"}});
}
console.log(encodeProject(board,vault));
"""

GESTURE = """async ({kind,count,stall,stallAt}) => {
    const canvas=document.querySelector("#canvas"), box=canvas.getBoundingClientRect();
    const intervals=[], frame=()=>new Promise(requestAnimationFrame);
    const probe=window.probes?.["#d40ad4"];
    let prior=await frame();
    window.gestureStart=performance.now();
    for(let i=0;i<count;i++){
      const sweep=kind.endsWith("-sweep"),zoom=kind.startsWith("zoom");
      const fast=kind==="zoom-fast-sweep";
      const phase=sweep&&!fast?(i%48<24?1:-1):(i%24<12?1:-1);
      if(kind.startsWith("drag")){
        const [x,y]=probe;
        canvas.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,pointerType:"mouse",pointerId:1,buttons:1,
          clientX:box.left+x+8+Math.sin(i/7)*60,clientY:box.top+y+Math.cos(i/7)*38}));
      }else canvas.dispatchEvent(new WheelEvent("wheel",{
        bubbles:true,cancelable:true,ctrlKey:zoom,
        clientX:box.left+box.width*(sweep ? .31 : .5),clientY:box.top+box.height/2,
        deltaX:zoom?0:phase*(sweep?50:3),deltaY:zoom?(sweep?-phase*(fast?76:32):i%2===0?-24:24):phase*(sweep?14:2)
      }));
      if(stall && i===stallAt){
        const resume=performance.now()+stall;
        while(performance.now()<resume){}
      }
      const next=await frame();intervals.push(next-prior);prior=next;
    }
    return intervals;
}"""

TRACE = """() => {
    // Fixed probe colors in both light and dark system configurations.
    localStorage.setItem("mg-canvas:workspace-theme","light");
    window.paints=[];window.probes={};window.tasks=[];let timestamp;
    const raf=window.requestAnimationFrame;
    window.requestAnimationFrame=callback=>raf.call(window,at=>{
      timestamp=at;
      const before=performance.now(),builds=window.cacheBuilds;
      callback(at);
      const end=performance.now();
      if(end-before>.2)window.tasks.push({end,cost:end-before});
      const paint=window.paints.at(-1);
      if(paint?.at===at&&paint.end===undefined){
        paint.end=end;paint.cost=end-before;paint.rebuilt=window.cacheBuilds>builds;
      }
    });
    const proto=CanvasRenderingContext2D.prototype, off=globalThis.OffscreenCanvasRenderingContext2D?.prototype;
    const mark=(kind)=>{if(window.paints.at(-1)?.at!==timestamp)window.paints.push({at:timestamp,kind,submit:performance.now()});};
    const fillRect=proto.fillRect, drawImage=proto.drawImage, fill=proto.fill;
    proto.fillRect=function(x,y,w,h){
      if(window.paints.at(-1)?.at!==timestamp&&this.canvas.id==="canvas"&&this.getTransform().a===devicePixelRatio&&this.getTransform().e===0&&this.getTransform().f===0)
        mark(x===0&&y===0&&w===this.canvas.clientWidth&&h===this.canvas.clientHeight?"full":"damage");
      return fillRect.apply(this,arguments);
    };
    proto.drawImage=function(image){
      if(this.canvas.id==="canvas"&&image instanceof OffscreenCanvas){
        mark("bitmap");
        if(window.panWatch)window.panWatch(this,arguments);
      }
      if(this.canvas.id==="canvas"&&arguments.length===3&&image?.probePoints)
        Object.assign(window.probes,image.probePoints);
      return drawImage.apply(this,arguments);
    };
    proto.fill=function(){
      if(this.canvas.id==="canvas"&&(this.fillStyle==="#d40ad4"||this.fillStyle==="#a60eb8")){
        const p=this.getTransform().transformPoint({x:355,y:275});window.probes[this.fillStyle]=[p.x/devicePixelRatio,p.y/devicePixelRatio];
      }
      return fill.apply(this,arguments);
    };
    if(off){
      const paint=off.fill;
      off.fill=function(){
        if(this.fillStyle==="#d40ad4"||this.fillStyle==="#a60eb8"){
          const p=this.getTransform().transformPoint({x:355,y:275});
          (this.canvas.probePoints??={})[this.fillStyle]=[p.x/devicePixelRatio,p.y/devicePixelRatio];
        }
        return paint.apply(this,arguments);
      };
      const clear=off.fillRect,stripEnds=new WeakMap();
      off.fillRect=function(x,y,w,h){
        const t=this.getTransform();
        if(t.e===0&&t.f===0&&t.a===t.d){
          const fullX=Math.abs(w*t.a-this.canvas.width)<1.01,fullY=Math.abs(h*t.d-this.canvas.height)<1.01;
          if(x===0&&y===0&&fullX&&fullY)window.cacheBuilds++;
          else if(fullX||fullY)window.cacheStrips++;
          // A scrolling buffer can split a full-height strip at its wrap row.
          // Count it only when both parts cover the same columns in this frame.
          else if(y>0&&Math.abs((y+h)*t.d-this.canvas.height)<.01)stripEnds.set(this,{at:timestamp,x,y,w});
          else if(y===0){
            const part=stripEnds.get(this);
            if(part&&part.at===timestamp&&part.x===x&&part.w===w&&Math.abs(part.y-h)<.01){
              window.cacheStrips++;stripEnds.delete(this);
            }
          }
        }
        return clear.apply(this,arguments);
      };
    }
    window.cacheBuilds=0;window.cacheStrips=0;
}"""
MINIMUM = re.compile(r"(\d+\.\d) FPS · (\d+\.\d) ms")
UNDO = '#desktop-history [data-workbench-command="undo"]:visible, #undo:visible'


def open_performance_settings(page):
    gear = page.locator("#desktop-settings-open:visible")
    if gear.count():
        if not page.locator("#desktop-settings:visible").count():
            gear.click()
        page.locator("[data-settings-page=interaction]").click()
    else:
        open_header_disclosure(page, "diagnostics")


def enable_frame_debug(page):
    if page.locator("#frame-meter").count():
        return
    switch = page.locator("#frame-debug")
    if not switch.count() and not page.locator("#desktop-settings-open:visible, #view-settings .settings-layout").count():
        return
    open_performance_settings(page)
    if switch.get_attribute("aria-checked") == "false":
        switch.click()
    page.keyboard.press("Escape")


def check_stall(page, screenshot, check_trace=False):
    state = page.locator("#frame-meter-state")
    marker = page.locator("#frame-meter-low")
    line = page.locator("#frame-meter-line")
    minimum = page.locator("#frame-meter-min")
    expect(state).to_have_text("空闲")
    intervals = page.evaluate(GESTURE, {"kind": "pan", "count": 300, "stall": 760, "stallAt": 270})
    expect(state).to_have_text("实时")
    expect(marker).to_have_attribute("visibility", "visible")
    expect(minimum).to_have_text(MINIMUM)
    fps, milliseconds = map(float, MINIMUM.fullmatch(minimum.inner_text()).groups())
    expected = max(intervals)
    assert expected >= 745 and abs(milliseconds - expected) <= .2, (expected, milliseconds)
    assert abs(fps - 1000 / milliseconds) < .06
    x = float(marker.get_attribute("cx"))
    y = float(marker.get_attribute("cy"))
    points = re.findall(r"[ML]([\d.]+) ([\d.]+)", line.get_attribute("d"))
    assert points and (x, y) in [(float(a), float(b)) for a, b in points]
    assert y == max(float(b) for _, b in points)
    if check_trace:
        entry = page.evaluate("""expected => performance.getEntriesByType("measure")
            .filter(entry=>entry.name.startsWith("MG Canvas long frame "))
            .find(entry=>Math.abs((entry.detail.gapMs??0)-expected)<.2)?.detail""", milliseconds)
        assert entry and entry["current"]["phase"] == "pan" and entry["queuedMs"] >= 745, entry
        print(json.dumps({"recorded_stall": entry}), flush=True)
    if screenshot:
        page.screenshot(path=screenshot)
    page.evaluate(GESTURE, {"kind": "pan", "count": 24})
    page.wait_for_function("(x) => +document.querySelector('#frame-meter-low').getAttribute('cx') < x", arg=x)
    expect(minimum).to_have_text(f"{fps:.1f} FPS · {milliseconds:.1f} ms")
    expect(state).to_have_text("空闲")
    expect(minimum).to_have_text(f"{fps:.1f} FPS · {milliseconds:.1f} ms")
    # Older builds used only the minimum and a sparkline.
    details = page.locator("#frame-meter-details")
    if details.count():
        recent, average, counts, action, queue, work = details.locator("dd").all_inner_texts()
        long_frames, total = map(int, counts.split("/"))
        assert 0 < long_frames <= total and float(recent) > 0 and float(average) >= fps
        assert action.startswith("平移 ") and float(queue.split()[0]) >= 745 and work.endswith(" ms")
        toggle = page.locator("#frame-meter button")
        toggle.click()
        expect(details).to_be_hidden()
        expect(minimum).to_have_text(f"{fps:.1f} FPS · {milliseconds:.1f} ms")
        toggle.click()
        expect(details).to_be_visible()
        expect(details.locator("dd").nth(4)).to_have_text(queue)
    page.evaluate("""() => {
        Object.defineProperty(document,"hidden",{configurable:true,value:true});
        document.dispatchEvent(new Event("visibilitychange"));
    }""")
    expect(state).to_have_text("后台暂停")
    page.wait_for_timeout(800)
    page.evaluate("""() => {
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
    }""")
    expect(state).to_have_text("空闲")
    page.evaluate(GESTURE, {"kind": "pan", "count": 24})
    expect(state).to_have_text("实时")
    recovered = float(MINIMUM.fullmatch(minimum.inner_text()).group(2))
    assert recovered < 650, recovered
    print(json.dumps({"single_stall_ms": milliseconds, "minimum_fps": fps, "recovered_ms": recovered}), flush=True)

def check_cap(page):
    open_performance_settings(page)
    control = page.locator("#frame-rate")
    assert control.locator("option").evaluate_all("nodes => nodes.map(n => n.value)") == [
        "30", "60", "120", "140", "170", "unlimited"
    ]
    expect(control).to_have_value("unlimited")
    for value in ("30", "60", "120", "140", "170", "unlimited"):
        open_performance_settings(page)
        control.select_option(value)
        page.keyboard.press("Escape")
        assert page.evaluate("localStorage.getItem('mg-canvas:workspace-frame-rate')") == value
        page.evaluate(GESTURE, {"kind": "pan", "count": 16})
        page.evaluate("() => window.paints=[]")
        page.evaluate(GESTURE, {"kind": "pan", "count": 210})
        paints = page.evaluate("window.paints")
        fps = (len(paints)-1)*1000/(paints[-1]["at"]-paints[0]["at"])
        if value != "unlimited":
            assert fps <= int(value)*1.03, (value, fps)
            expect(page.locator("#frame-meter-budget")).to_have_attribute("visibility", "visible")
        else:
            expect(page.locator("#frame-meter-budget")).to_have_attribute("visibility", "hidden")
        print(json.dumps({"cap": value, "presented_updates_per_second": round(fps, 1)}), flush=True)
    open_performance_settings(page)
    control.select_option("30")
    page.keyboard.press("Escape")
    page.evaluate(GESTURE, {"kind": "pan", "count": 45})
    page.wait_for_timeout(440)
    page.evaluate(GESTURE, {"kind": "pan", "count": 45})
    minimum = page.locator("#frame-meter-min")
    expect(minimum).to_have_text(MINIMUM)
    assert float(MINIMUM.fullmatch(minimum.inner_text()).group(2)) < 250
    page.evaluate(GESTURE, {"kind": "pan", "count": 82, "stall": 441, "stallAt": 60})
    expect(page.locator("#frame-meter-low")).to_have_attribute("data-late", "true")
    gap = float(MINIMUM.fullmatch(minimum.inner_text()).group(2))
    assert gap >= 430
    print(json.dumps({"cap": "30", "injected_pause_ms": 441, "longest_queued_frame_ms": gap}), flush=True)
    open_performance_settings(page)
    debug = page.locator("#frame-debug")
    has_debug = debug.count()
    if has_debug:
        debug.click()
        expect(page.locator("#frame-meter")).to_have_count(0)
        page.keyboard.press("Escape")
        page.evaluate("() => window.paints=[]")
        page.evaluate(GESTURE, {"kind": "pan", "count": 82, "stall": 441, "stallAt": 60})
        assert page.evaluate("window.paints.length") >= 76
        assert not page.evaluate("""() => performance.getEntriesByType('measure')
            .some(entry => entry.name.startsWith('MG Canvas long frame '))""")
    else:
        control.select_option("30")
    page.reload()
    if has_debug:
        expect(page.locator("#canvas")).to_be_visible()
        open_performance_settings(page)
        expect(debug).not_to_be_checked()
        expect(control).to_be_hidden()
        expect(page.locator("#frame-meter")).to_have_count(0)
        debug.click()
    expect(control).to_have_value("30")

def check_camera(page):
    board = page.locator("#canvas")
    page.wait_for_timeout(200)
    exact = board.evaluate("c => c.toDataURL()")
    page.evaluate("""async () => {
        window.paints=[];window.cacheStrips=0;window.cacheBuilds=0;
        const canvas=document.querySelector("#canvas"),box=canvas.getBoundingClientRect();
        const fire=(x,y,zoom)=>canvas.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,
          deltaX:x,deltaY:y,ctrlKey:zoom,clientX:box.x+box.width/2,clientY:box.y+box.height/2}));
        for(const direction of [1,-1]) for(let i=0;i<12;i++){
          fire(direction*95.25,direction*30.25,false);await new Promise(requestAnimationFrame);
        }
    }""")
    strips = page.evaluate("window.cacheStrips")
    assert strips > 0, strips
    page.wait_for_timeout(200)
    assert exact == board.evaluate("c => c.toDataURL()"), "exact paint after reversed fast pan changed pixels"
    page.evaluate("""async () => {
        window.cacheBuilds=0;
        const canvas=document.querySelector("#canvas"),box=canvas.getBoundingClientRect();
        for(const direction of [-1,1]) for(let i=0;i<12;i++){
          canvas.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,ctrlKey:true,
            deltaY:direction*76,clientX:box.x+box.width/2,clientY:box.y+box.height/2}));
          await new Promise(requestAnimationFrame);
        }
    }""")
    rebuilds = page.evaluate("window.cacheBuilds")
    assert 1 < rebuilds < 18, rebuilds
    expect(page.locator("#zoom-read")).to_have_text("5%")
    expect(page.locator(UNDO)).to_be_disabled()
    expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
    print(json.dumps({"fast_pan_uncovered_strips": strips,"zoom_cache_rebuilds": rebuilds}), flush=True)


def check_card_zoom(page):
    # One dense transparent card is enough to make zooming costly, even on a small board.
    project = dict(format="mg-canvas.project", version=3, id="card-zoom", assets=[],
                   view=dict(center=dict(x=0, y=0), zoom=1),
                   objects=[dict(kind="shape", id="doc", at=dict(x=-260, y=-1200),
                                 width=520, height=2400, fill="transparent", content=dict(kind="markdown"),
                                 label="Canvas frame sample 0123456789 " * 100)])
    page.locator("#project-picker").set_input_files(dict(
        name="card.mgcanvas", mimeType="application/json", buffer=json.dumps(project).encode()))
    expect(page.locator("#status")).to_contain_text("项目已打开")
    expect(page.locator("#zoom-read")).to_have_text("100%")
    page.wait_for_timeout(300)
    page.evaluate("window.paints=[]")
    page.evaluate(GESTURE, {"kind": "zoom", "count": 24})
    cached = page.evaluate("paints.filter(p => p.kind === 'bitmap').length")
    assert cached >= 20, cached
    page.wait_for_function("paints.at(-1)?.kind === 'full'", timeout=3000)
    expect(page.locator("#zoom-read")).to_have_text("100%")
    exact = page.locator("#canvas").evaluate("c => c.toDataURL()")
    page.evaluate("window.paints=[];window.dispatchEvent(new Event('blur'))")
    page.wait_for_function("paints.at(-1)?.kind === 'full'", timeout=3000)
    assert exact == page.locator("#canvas").evaluate("c => c.toDataURL()")
    expect(page.locator(UNDO)).to_be_disabled()
    print(json.dumps({"card_zoom_cached_frames": cached, "sharp_after_zoom": True}), flush=True)

    # Large displays should stay on the same preview path when switching
    # between pan and zoom. A narrow object drag should damage only its strip.
    page.set_viewport_size({"width": 3440, "height": 1440})
    page.wait_for_timeout(300)
    board = page.locator("#canvas")
    # Read through a separate canvas. Repeated readbacks from the editor
    # itself can switch Chromium to software rendering in mid-test.
    pan = board.evaluate("""async c => {
      const read = new OffscreenCanvas(c.width, c.height).getContext('2d', {willReadFrequently:true});
      read.globalCompositeOperation = 'copy';
      const pixels = () => {
        read.drawImage(c, 0, 0);
        return read.getImageData(0, 0, c.width, c.height).data;
      };
      const sharp = pixels();
      window.sharpFrame = () => {
        const next = pixels();
        if (next.length !== sharp.length) return false;
        // GPU glyph antialiasing can round a few edge samples one level differently.
        let changed = 0;
        for (let i=0; i<sharp.length; i++) {
          if (sharp[i] === next[i]) continue;
          if (Math.abs(sharp[i]-next[i]) > 1 || ++changed > sharp.length*.0005) return false;
        }
        return true;
      };
      if(devicePixelRatio!==1)return;
      // At 100% zoom whole 22 px grid steps preserve the background phase.
      // Compare both empty margins, including newly exposed rows and columns,
      // against the stationary image. Follow the text itself through each pan.
      const w=c.width,h=c.height,box=c.getBoundingClientRect(),samples=[];
      const cx=Math.floor(w/2)-200,cy=Math.floor(h/2)-100;
      const mismatch=(next,left,top,width,height,dx,dy)=>{
        let changed=0;
        for(let y=top;y<top+height;y++){
          const first=4*(y*w+left),shift=4*(dy*w+dx);
          for(let i=first;i<first+4*width;i++)
            if(Math.abs(sharp[i]-next[i+shift])>1)changed++;
        }
        return changed;
      };
      let ink=0,transferred=0,x=0,y=0;
      for(let j=cy;j<cy+200;j++)for(let i=cx;i<cx+400;i++)if(sharp[4*(j*w+i)]<160)ink++;
      window.panWatch=(ctx,[source,sx,sy,sw,sh,dx,dy,dw,dh])=>{
        if(ctx.getTransform().isIdentity&&[sx,sy,sw,sh,dx,dy].every(Number.isInteger)&&
          sw===dw&&sh===dh&&sx>=0&&sy>=0&&sx+sw<=source.width&&sy+sh<=source.height&&
          dx>=0&&dy>=0&&dx+dw<=w&&dy+dh<=h)transferred+=sw*sh;
        else transferred=NaN;
      };
      try{
        for(const [tx,ty] of [[22,22],[176,110],[352,220],[616,396],[176,110],[0,0],[-352,-220],[-616,-396],[0,0]]){
          const strips=window.cacheStrips;
          transferred=0;
          c.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX:x-tx,deltaY:y-ty,
            clientX:box.left+box.width/2,clientY:box.top+box.height/2}));
          await new Promise(requestAnimationFrame);
          x=tx;y=ty;
          const next=pixels();
          samples.push({x,y,native:transferred===w*h,strips:window.cacheStrips-strips,
            text:mismatch(next,cx,cy,400,200,x,y),
            paper:mismatch(next,8,8,720,h-16,0,0)+mismatch(next,w-728,8,720,h-16,0,0)});
        }
      }finally{delete window.panWatch;}
      return {ink,samples};
    }""")
    if pan:
        assert pan["ink"] > 1000, "the text probe must contain visible glyphs"
        for sample in pan["samples"]:
            assert sample["native"] and not sample["text"] and not sample["paper"], sample
        assert sum(s["strips"] > 0 for s in pan["samples"][1:]) >= 2, pan
        page.wait_for_function("paints.at(-1)?.kind === 'full'", timeout=3000)
        assert page.evaluate("sharpFrame()"), "reversing a native pan changed the settled frame"
        print(json.dumps({"native_pan_checks": pan}), flush=True)
    page.evaluate("window.paints=[]")
    for gesture in ("pan", "zoom", "pan"):
        page.evaluate(GESTURE, {"kind": gesture, "count": 24})
    reused = page.evaluate("paints.filter(p => p.kind === 'bitmap').length")
    assert reused >= 66, reused
    page.wait_for_function("paints.at(-1)?.kind === 'full'", timeout=3000)
    assert page.evaluate("sharpFrame()"), "pan/zoom did not restore the sharp frame"
    bounds = board.bounding_box()
    x, y = bounds["x"] + bounds["width"] / 2, bounds["y"] + bounds["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 10, y + 6)
    page.evaluate("window.paints=[]")
    page.mouse.move(x + 100, y + 40, steps=10)
    page.mouse.move(x - 65, y - 35, steps=10)
    partial = page.evaluate("paints.filter(p => p.kind === 'damage').length")
    assert partial > 0, partial
    page.keyboard.press("Escape")
    page.mouse.up()
    page.keyboard.press("Escape")
    page.wait_for_timeout(250)
    expect(page.locator(UNDO)).to_be_disabled()
    assert page.evaluate("sharpFrame()"), "cancelled drag left stale pixels"
    print(json.dumps({"wide_cached_frames": reused, "wide_drag_partial_frames": partial}), flush=True)


def check_pan_tiles(page):
    # Bring an initially offscreen document onto a 4K surface, crossing
    # both the ring wrap and the seams between scratch tiles.
    dpr = page.evaluate("devicePixelRatio")
    page.set_viewport_size({"width": round(3840/dpr), "height": round(2160/dpr)})
    cards = [dict(kind="shape", id=f"tile-{i}", at=dict(x=x, y=-620), width=408,
                  height=1240, fill="#fffefe", content=dict(kind="markdown"),
                  label="Local edge painting 0123456789 " * 90)
             for i, x in enumerate([-200, round(1980/dpr)])]
    project = dict(format="mg-canvas.project", version=3, id="edge-tiles", assets=[],
                   view=dict(center=dict(x=0, y=0), zoom=1), objects=cards)
    page.locator("#project-picker").set_input_files(dict(
        name="edge.mgcanvas", mimeType="application/json", buffer=json.dumps(project).encode()))
    expect(page.locator("#zoom-read")).to_have_text("100%")
    page.wait_for_timeout(450)
    result = page.locator("#canvas").evaluate("""async c=>{
      const off=OffscreenCanvasRenderingContext2D.prototype,draw=off.drawImage;
      const read=new OffscreenCanvas(680,c.height-40).getContext('2d',{willReadFrequently:true});
      const sample=()=>{
        const {width:w,height:h}=read.canvas;
        read.drawImage(c,c.width-w-10,20,w,h,0,0,w,h);
        return read.getImageData(0,0,w,h).data;
      };
      const tick=()=>new Promise(requestAnimationFrame),box=c.getBoundingClientRect();
      let tiles=0;
      off.drawImage=function(src,...args){
        if(this.canvas.width*this.canvas.height>=8000000&&src instanceof OffscreenCanvas&&
           args.length===8&&args[0]>0&&args[1]>0&&args[2]===args[6]&&args[3]===args[7])tiles++;
        return draw.call(this,src,...args);
      };
      let moving;
      try{
        for(const [x,y] of [[88,0],[396,88],[220,-88]]){
          c.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX:x/devicePixelRatio,
            deltaY:y/devicePixelRatio,clientX:box.left+500,clientY:box.top+500}));
          await tick();
        }
        moving=sample();
      }finally{off.drawImage=draw;}
      await new Promise(done=>setTimeout(done,350));
      const sharp=sample();
      let ink=0,mismatch=0;
      for(let i=0;i<sharp.length;i+=4){
        if(sharp[i]<150)ink++;
        if(Math.abs(sharp[i]-moving[i])>2)mismatch++;
      }
      return {tiles,ink,mismatch};
    }""")
    print(json.dumps({"pan_tiles": result}), flush=True)
    assert result["tiles"] > 1 and result["ink"] > 1000, result
    assert not result["mismatch"], result


def check_measured_cost(page):
    # Keep the same one-shape scene and viewport throughout. Neither counts
    # nor the frame meter can trigger the cache in this test.
    project = dict(format="mg-canvas.project", version=3, id="measured-pan", assets=[],
                   view=dict(center=dict(x=0, y=0), zoom=1),
                   objects=[dict(kind="shape", id="a", at=dict(x=-80, y=-50),
                                 width=160, height=100, fill="#317ab0", label="A")])
    page.locator("#project-picker").set_input_files(dict(
        name="measured.mgcanvas", mimeType="application/json", buffer=json.dumps(project).encode()))
    expect(page.locator("#status")).to_contain_text("项目已打开")
    expect(page.locator("#frame-meter")).to_have_count(0)
    page.wait_for_timeout(350)
    # Inject work inside actual full canvas draws. Nothing delays the wheel
    # dispatch or raster transfers. This checks policy, not measured FPS.
    page.evaluate("""() => {
      const ctx=document.querySelector('#canvas').getContext('2d'),fill=ctx.fillRect;
      window.paints=[]; window.delays=0;
      ctx.fillRect=function(x,y,w,h){
        if(x===0 && y===0 && w===this.canvas.clientWidth && window.delays<2){
          window.delays++;
          const until=performance.now()+5;
          while(performance.now()<until){}
        }
        return fill.apply(this,arguments);
      };
      window.restoreFill=()=>{delete ctx.fillRect;};
    }""")
    try:
        page.evaluate(GESTURE, {"kind": "pan", "count": 16})
    finally:
        page.evaluate("restoreFill()")
    paints = page.evaluate("paints.map(p=>p.kind)")
    assert paints[0] == "full" and paints.count("bitmap") >= 12, paints
    page.wait_for_timeout(1800)
    page.evaluate("window.paints=[]")
    page.evaluate(GESTURE, {"kind": "pan", "count": 2})
    assert page.evaluate("paints[0]?.kind") == "full"
    print(json.dumps({"adaptive_pan": paints, "expired_after_idle": True}), flush=True)


def check_layer(page):
    # Leave the upper probe stationary. Move all 6145 lower objects beneath it.
    canvas = page.locator("#canvas")
    page.wait_for_timeout(250)
    box = canvas.bounding_box()
    probes = page.evaluate("window.probes")
    first, second = [(box["x"]+x, box["y"]+y) for x, y in
                     [probes["#d40ad4"], probes["#a60eb8"]]]
    page.mouse.click(*first)
    page.keyboard.press("Control+a")
    page.keyboard.down("Shift")
    page.mouse.click(*second)
    page.keyboard.up("Shift")
    page.mouse.move(*first)
    page.mouse.down()
    page.evaluate("window.paints=[]")
    page.mouse.move(*second, steps=6)
    page.evaluate("() => new Promise(requestAnimationFrame)")
    assert page.evaluate("window.paints.some(p=>p.kind==='bitmap')")
    colors = canvas.evaluate("""(c,points)=>points.map(([x,y])=>Array.from(c.getContext('2d')
        .getImageData(x*devicePixelRatio,y*devicePixelRatio,1,1).data.slice(0,3)))""",
        [probes["#d40ad4"], probes["#a60eb8"]])
    assert colors[0] != [212, 10, 212] and colors[1] == [166, 14, 184], colors
    page.keyboard.press("Escape")
    page.mouse.up()
    page.mouse.click(20, 300)
    expect(page.locator(UNDO)).to_be_disabled()
    print(json.dumps({"drag_below_foreground": colors}), flush=True)
    # Commit an immediate whole-board move and verify a single undo restores
    # the original pixels. The old cached position must not survive the edit.
    page.wait_for_timeout(250)
    before = canvas.evaluate("c=>c.toDataURL()")
    page.mouse.click(*first)
    page.keyboard.press("Control+a")
    page.mouse.move(*first)
    page.mouse.down()
    page.mouse.move(first[0]+48, first[1]+65, steps=3)
    page.mouse.up()
    expect(page.locator(UNDO)).to_be_enabled()
    page.mouse.click(20, 300)
    page.wait_for_timeout(250)
    colors = canvas.evaluate("""(c,[x,y])=>[[x,y],[x+48,y+65]].map(([a,b])=>Array.from(c.getContext('2d')
        .getImageData(a*devicePixelRatio,b*devicePixelRatio,1,1).data.slice(0,3)))""", probes["#d40ad4"])
    assert colors[0] != [212, 10, 212] and colors[1] == [212, 10, 212], colors
    page.keyboard.press("Control+z")
    expect(page.locator(UNDO)).to_be_disabled()
    page.mouse.click(20, 300)
    page.wait_for_timeout(250)
    assert before == canvas.evaluate("c=>c.toDataURL()"), "whole-board undo changed exact pixels"
    print(json.dumps({"whole_board_move_undo": colors}), flush=True)


def check_smooth(page):
    open_performance_settings(page)
    switch = page.locator("#smooth-zoom")
    expect(switch).not_to_be_checked()
    switch.click()
    expect(switch).to_be_checked()
    page.keyboard.press("Escape")
    assert page.evaluate("localStorage.getItem('mg-canvas:workspace-smooth-zoom')") == "on"
    # Fixed total input over a continuous burst. Zoom must stop and retain the exact target.
    bursts = page.evaluate("""async () => {
        const canvas=document.querySelector('#canvas'),box=canvas.getBoundingClientRect();
        const tick=()=>new Promise(requestAnimationFrame),bursts=[];
        const read=()=>parseFloat(document.querySelector('#zoom-read').textContent);
        for(const deltaY of [-32,32]){
            window.paints=[];window.cacheBuilds=0;
            const values=[read()];
            for(let i=0;i<12;i++){
                canvas.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,ctrlKey:true,deltaY,
                  clientX:box.x+box.width*.38,clientY:box.y+box.height*.47}));
                await tick();values.push(read());
            }
            await new Promise(resolve=>setTimeout(resolve,400));
            const frames=window.paints.filter(p=>p.kind==='bitmap');
            const gaps=frames.slice(1).map((p,i)=>p.at-frames[i].at);
            bursts.push({values:[...values,read()],builds:window.cacheBuilds,frames:frames.length,
                         max_ms:Math.round(Math.max(0,...gaps)*10)/10});
        }
        return bursts;
    }""")
    for burst, start, end in zip(bursts, [5, 16], [16, 5]):
        values = burst["values"]
        assert values[0] == start and values[-1] == end and len(set(values)) > 2, burst
        assert values == sorted(values, reverse=start > end), burst
    print(json.dumps({"smooth_zoom": bursts}), flush=True)
    # New input and loss of focus must take immediate control of the current view.
    read = page.locator("#zoom-read")
    for interrupt in ["blur", "pan"]:
        before = page.evaluate("""reason => {
            document.querySelector('#zoom-in').click();
            if(reason==='blur') window.dispatchEvent(new Event("blur"));
            else document.querySelector('#canvas').dispatchEvent(new WheelEvent("wheel",
                {bubbles:true,cancelable:true,deltaY:5}));
            return document.querySelector('#zoom-read').textContent;
        }""", interrupt)
        page.wait_for_timeout(250)
        expect(read).to_have_text(before)
    page.emulate_media(reduced_motion="reduce")
    page.evaluate("""async () => {
        const tick=()=>new Promise(requestAnimationFrame);
        await tick();await tick();
        window.paints=[];
        for(let i=0;i<4;i++) document.querySelector('#zoom-in').click();
        await tick();await tick();
    }""")
    expect(read).to_have_text("12%")
    page.wait_for_timeout(250)
    assert page.evaluate("window.paints.filter(p=>p.kind==='bitmap').length") <= 1
    expect(page.locator(UNDO)).to_be_disabled()
    page.reload()
    expect(page.locator("#canvas")).to_be_visible()
    open_performance_settings(page)
    expect(switch).to_be_checked()


def observe_refresh(page):
    timing = page.evaluate("""async () => {
        const next=()=>new Promise(requestAnimationFrame),intervals=[];
        let previous=await next();
        for(let i=0;i<90;i++){const at=await next();intervals.push(at-previous);previous=at;}
        return {intervals,screen:[screen.width,screen.height],window:[window.screenX,window.screenY],
                visibility:document.visibilityState};
    }""")
    periods = timing.pop("intervals")
    print(json.dumps({"browser_display": timing, "idle_raf_hz": round(1000/statistics.median(periods), 1),
                      "idle_raf_mean_hz": round(1000*len(periods)/sum(periods), 1)}), flush=True)


def measure(page, label, action, count, quick_drag=False):
    drag = action.startswith("drag")
    selection = {}
    if drag:
        page.wait_for_timeout(200)
        page.wait_for_function("() => probes['#d40ad4'] && probes['#a60eb8']")
        origin = page.locator("#canvas").bounding_box()
        probes = page.evaluate("window.probes")
        first, second = [[origin["x"] + p[0], origin["y"] + p[1]] for p in
                         [probes["#d40ad4"], probes["#a60eb8"]]]
        page.mouse.click(*first)
        if action == "drag-all":
            page.evaluate("""() => window.addEventListener("keydown", function onSelect(e) {
                if (e.code !== "KeyA") return;
                window.removeEventListener("keydown", onSelect, true);
                window.selectedAt = performance.now();
            }, true)""")
            page.keyboard.press("Control+a")
        if action == "drag-multi":
            page.keyboard.down("Shift")
            page.mouse.click(*second)
            page.keyboard.up("Shift")
        if not quick_drag or action != "drag-all":
            page.wait_for_timeout(180)
        page.mouse.move(*first)
        page.mouse.down()
    elif not action.endswith("-sweep"):
        page.evaluate(GESTURE, {"kind": action, "count": 16})
    page.evaluate("() => { window.beforeGesture=window.paints;window.paints=[];window.tasks=[];window.cacheBuilds=0; }")
    page.evaluate(GESTURE, {"kind": action, "count": count})
    paints, builds, start = page.evaluate("() => [window.paints,window.cacheBuilds,window.gestureStart]")
    if action == "drag-all":
        selection = page.evaluate("""() => {
            const p=[...window.beforeGesture,...window.paints].find(p=>p.submit>=window.selectedAt);
            return {select_to_draw_ms:p ? +(p.end-window.selectedAt).toFixed(1) : null,
                    select_draw_ms:p ? +p.cost.toFixed(1) : null};
        }""")
    paints = [p for p in paints if p.get("end", 0) >= start]
    if action.startswith("zoom-"):
        # Time the settled repaint separately, outside the input burst.
        page.wait_for_function("end=>window.paints.some(p=>p.end>end && p.kind==='full')",
                               arg=paints[-1]["end"], timeout=3000)
        selection.update(page.evaluate("""last => {
            const p=window.paints.find(p=>p.end>last && p.kind==='full');
            const costs=window.tasks.filter(t=>t.end>last && t.end<=p.end).map(t=>t.cost);
            return {settle_draw_ms:+p.cost.toFixed(1),settle_peak_ms:+Math.max(...costs,p.cost).toFixed(1),
                    settle_elapsed_ms:+(p.end-last).toFixed(1)};
        }""", paints[-1]["end"]))
    if drag:
        if action == "drag-all":
            # Raster dragging need not paint a vector probe. Read a pixel outside the timed section.
            moved = page.locator("#canvas").evaluate("""(canvas,[x,y,n])=>{
                const dx=8+Math.sin((n-1)/7)*60,dy=Math.cos((n-1)/7)*38,dpr=devicePixelRatio;
                const [r,g,b]=canvas.getContext("2d").getImageData((x+dx)*dpr,(y+dy)*dpr,1,1).data;
                return r>175&&g<60&&b>175;
            }""", [*probes["#d40ad4"], count])
            assert moved, action
        else:
            assert page.evaluate("window.probes")["#d40ad4"] != probes["#d40ad4"], action
        page.keyboard.press("Escape")
        page.mouse.up()
        page.mouse.click(20, 300)
    assert len(paints) >= count // 2, (action, len(paints)) if not drag else (action, paints)
    intervals = [b["at"] - a["at"] for a, b in zip(paints, paints[1:])]
    ordered = sorted(intervals)
    peak = max(range(len(paints)), key=lambda i: paints[i]["cost"])
    return {
        "build": label, "gesture": action, "samples": len(ordered),
        **selection,
        "input_to_draw_ms": round(paints[0]["end"] - start, 1),
        "first_draw_ms": round(paints[0]["cost"], 1),
        "peak_draw_ms": round(paints[peak]["cost"], 1), "peak_draw_frame": peak+1,
        "draws_over_8ms": [{"frame": i+1, "ms": round(p["cost"], 1),
                            "after_submit_ms": round(p["end"] - p["submit"], 1)}
                           for i, p in enumerate(paints) if p["cost"] > 8][:12],
        "worst_gap_after_frame": intervals.index(max(ordered))+1,
        "rebuild_ms": [round(p["cost"], 1) for p in paints if p["rebuilt"]],
        "over_16_7ms": sum(ms > 16.7 for ms in ordered),
        "fps": round(len(ordered) * 1000 / sum(ordered), 1),
        "p95_ms": round(ordered[(95 * len(ordered) + 99) // 100 - 1], 1),
        "p99_ms": round(ordered[(99 * len(ordered) + 99) // 100 - 1], 1),
        "max_ms": round(max(ordered), 1),
        "lowest_fps": round(1000 / max(ordered), 1),
        "slow_over_25ms": sum(ms > 25 for ms in ordered),
        "full_view_paints": sum(p["kind"] == "full" for p in paints),
        "damage_paints": sum(p["kind"] == "damage" for p in paints),
        "bitmap_frames": sum(p["kind"] == "bitmap" for p in paints),
        "overscan_builds": builds,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("previews", type=Path, nargs="+")
    parser.add_argument("--frames", type=int, default=96)
    parser.add_argument("--runs", type=int, default=2)
    parser.add_argument("--drawing-theme", choices=["paper", "fineline", "manuscript", "sketch", "press", "block", "mist", "blueprint", "ink", "marker"], default="paper")
    parser.add_argument("--detail", action="store_true", help="Also measure pan and zoom at 100%% with full drawing detail")
    parser.add_argument("--profile", action="store_true")
    parser.add_argument("--hide-meter", action="store_true")
    parser.add_argument("--check-stall", action="store_true")
    parser.add_argument("--check-trace", action="store_true")
    parser.add_argument("--screenshot", type=Path)
    parser.add_argument("--drag", action="store_true")
    parser.add_argument("--quick-drag", action="store_true", help="Start dragging immediately after Select All, without the 180 ms pause")
    parser.add_argument("--mixed", action="store_true", help="2048 each of handwriting, images and CSV attachments")
    parser.add_argument("--pen", action="store_true", help="Use the current subpixel pen format for mixed-board ink")
    parser.add_argument("--dpr", type=float, default=1, help="Emulated device pixel ratio")
    parser.add_argument("--check-smooth", action="store_true")
    parser.add_argument("--check-layer", action="store_true", help="Check a large mixed selection underneath a stationary shape")
    parser.add_argument("--sweep", action="store_true", help="Also pan across the viewport and zoom 10x and back in 48-frame cycles")
    parser.add_argument("--fast-sweep", action="store_true", help="Zoom about 15x and back in 24-frame cycles")
    parser.add_argument("--check-cap", action="store_true")
    parser.add_argument("--check-camera", action="store_true")
    parser.add_argument("--headed", action="store_true", help="Use a visible Chrome window on the primary display.")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    if (args.pen or args.check_layer) and not args.mixed:
        parser.error("--pen and --check-layer require --mixed")
    board = subprocess.check_output(["node", "--input-type=module", "-e", MIXED_FIXTURE if args.mixed else FIXTURE,
                                     *(["pen"] if args.pen else [])], cwd=root)
    project = json.loads(board)
    document = project["document"]
    document["theme"] = args.drawing_theme
    board = json.dumps(project, ensure_ascii=False).encode()
    print(json.dumps({"objects": len(document["order"]), "drawing_theme": args.drawing_theme, "viewport": [1280, 800], "dpr": args.dpr,
                      "subpixel_pen": args.pen, "quick_drag": args.quick_drag}), flush=True)
    launch_args = ["--window-position=60,70", "--window-size=1450,990"] if args.headed else []
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=not args.headed, args=launch_args) as browser:
        for run in range(args.runs):
            for preview in args.previews[::1 if run % 2 == 0 else -1]:
                with professional_context(browser, viewport={"width": 1280, "height": 800}, device_scale_factor=args.dpr, reduced_motion="no-preference") as context:
                    page = context.new_page()
                    page.add_init_script("(" + TRACE + ")()")
                    page.goto(preview.resolve().as_uri())
                    expect(page.locator("#canvas")).to_be_visible()
                    page.locator("#project-picker").set_input_files({
                        "name": "overview-benchmark.mgcanvas", "mimeType": "application/json", "buffer": board
                    })
                    expect(page.locator("#status")).to_contain_text("项目已打开", timeout=30000)
                    expect(page.locator("#status")).to_have_attribute("data-workspace", "saved", timeout=30000)
                    page.locator("#fit").click()
                    page.evaluate("""async () => {
                        const c=document.querySelector("#canvas"),r=c.getBoundingClientRect();
                        for(let i=0;i<7;i++) c.dispatchEvent(new WheelEvent("wheel",{
                          bubbles:true,cancelable:true,ctrlKey:true,deltaY:500,
                          clientX:r.left+r.width/2,clientY:r.top+r.height/2
                        }));
                        for(let i=0;i<12;i++) await new Promise(requestAnimationFrame);
                    }""")
                    expect(page.locator("#zoom-read")).to_have_text("5%")
                    if args.headed:
                        page.bring_to_front()
                        page.wait_for_timeout(720)
                        observe_refresh(page)
                    if not args.hide_meter:
                        enable_frame_debug(page)
                    elif page.locator("#frame-meter").count():
                        page.locator("#frame-meter").evaluate("meter => meter.hidden = true")

                    profiler = context.new_cdp_session(page) if args.profile else None
                    if profiler:
                        profiler.send("Profiler.enable")
                        profiler.send("Profiler.start")
                    gestures = ["pan", "zoom"]
                    if args.sweep:
                        gestures.extend(["pan-sweep", "zoom-sweep"])
                    if args.fast_sweep:
                        gestures.append("zoom-fast-sweep")
                    if args.drag:
                        gestures.extend(["drag-single", "drag-multi"])
                        if args.mixed:
                            gestures.append("drag-all")
                    for kind in gestures:
                        print(json.dumps({"run": run + 1, "meter_hidden": args.hide_meter,
                                          **measure(page, preview.name, kind, args.frames, args.quick_drag)}), flush=True)
                    if args.detail:
                        page.locator("#canvas").press("Control+0")
                        expect(page.locator("#zoom-read")).to_have_text("100%")
                        page.wait_for_timeout(250)
                        for kind in ["pan", "zoom", "pan-sweep"]:
                            print(json.dumps({"run": run + 1, "zoom": "100%",
                                              **measure(page, preview.name, kind, args.frames)}), flush=True)
                    if profiler:
                        profile = profiler.send("Profiler.stop")["profile"]
                        frames = sorted(profile["nodes"], key=lambda n: n.get("hitCount", 0), reverse=True)
                        print(json.dumps({"samples": [(n["callFrame"]["functionName"], n["hitCount"])
                                                     for n in frames[:15] if n.get("hitCount")]}), flush=True)
                    meter = page.locator("#frame-meter")
                    if meter.count() and not args.hide_meter:
                        if page.locator("#frame-meter-min").count():
                            expect(page.locator("#frame-meter-min")).to_have_text(MINIMUM)
                            expect(page.locator("#frame-meter-state")).to_have_text("空闲")
                    if args.check_stall or args.check_cap:
                        enable_frame_debug(page)
                    if args.check_stall:
                        check_stall(page, args.screenshot, args.check_trace)
                    if args.check_camera:
                        check_camera(page)
                        # Keep the previous board's autosave and restoration out of this sample.
                        with professional_context(browser, device_scale_factor=args.dpr) as isolated:
                            card_page = isolated.new_page()
                            card_page.add_init_script("(" + TRACE + ")()")
                            card_page.goto(preview.resolve().as_uri())
                            expect(card_page.locator("#status")).to_have_attribute("data-workspace", "ready")
                            check_card_zoom(card_page)
                            check_measured_cost(card_page)
                            check_pan_tiles(card_page)
                    if args.check_layer:
                        check_layer(page)
                    if args.check_cap:
                        check_cap(page)
                    if args.check_smooth:
                        check_smooth(page)


if __name__ == "__main__":
    main()
