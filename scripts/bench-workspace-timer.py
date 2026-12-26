"""Measure timer wake-ups, raster eviction and motion on a synthetic native project.

Build first. Pass multiple --dist paths for interleaved comparisons in one Chrome session.
Raw samples go to dist/qa/timer-perf. This exercises the web editor, not native WebViews.
"""
import argparse
import json
import math
import statistics
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
CASES = ("plain", "standby", "running", "paused", "outside", "many", "hidden", "overview", "bulk")
TRACE = """() => {
  localStorage.setItem('mg-canvas:workspace-mode','pro');
  localStorage.setItem('mg-canvas:workspace-smooth-zoom','off');
  localStorage.setItem('mg-canvas:workspace-theme','light');
  localStorage.setItem('mg-canvas:programmable-controls','off');
  let frame,stats;
  window.beginSample=()=>stats={paints:[],evictions:0,wakes:0,frames:[],started:performance.now()};
  window.endSample=()=>{const result=stats;stats=undefined;result.ms=performance.now()-result.started;return result};
  const delay=window.setTimeout;
  window.setTimeout=function(cb,ms,...args){
    if(typeof cb!=='function')return delay(cb,ms,...args);
    return delay(function(...rest){if(stats)stats.wakes++;return cb.apply(this,rest)},ms,...args);
  };
  const w=Object.getOwnPropertyDescriptor(OffscreenCanvas.prototype,'width');
  Object.defineProperty(OffscreenCanvas.prototype,'width',{...w,set(value){
    if(stats&&value===0&&this.width>256)stats.evictions++;
    w.set.call(this,value);
  }});
  const raf=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=cb=>raf(at=>{
    if(!stats)return cb(at);
    const start=performance.now();
    frame={paint:false};
    try{return cb(at)}finally{
      if(frame.paint&&stats)stats.paints.push(+(performance.now()-start).toFixed(3));
      frame=null;
    }
  });
  const p=CanvasRenderingContext2D.prototype;
  for(const key of ['fillRect','drawImage','clearRect']){
    const draw=p[key];
    p[key]=function(...args){
      if(frame&&!frame.paint&&this.canvas.id==='canvas')frame.paint=true;
      return draw.apply(this,args);
    };
  }
}"""

MOTION = """async ([action,steps,selector])=>{
  const c=document.getElementById('canvas'),b=c.getBoundingClientRect(),ctx=c.getContext('2d');
  const next=()=>new Promise(requestAnimationFrame);
  const z=action==='zoom';
  const fire=d=>c.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
    ctrlKey:z,deltaX:z?0:d*1.7,deltaY:d,clientX:b.left+b.width/2,clientY:b.top+b.height/2}));
  // A DOM overlay can leave the main context at the identity transform.
  const pos=()=>{
    if(selector){
      const box=document.querySelector(selector).getBoundingClientRect();
      return z?box.width:box.left;
    }
    const m=ctx.getTransform();return (z?m.a:m.e)/c.width
  };
  await next();
  for(let i=0;i<12;i++){fire((i<6?-1:1)*(z?12:4));await next()}
  const stats=beginSample();
  let last=performance.now(),p=pos();
  for(let i=0;i<steps;i++){
    fire((i%16<8?-1:1)*(z?12:4));
    await next();
    const now=performance.now(),v=pos();
    if(selector?v===p:Math.abs(v-p)<1e-8)throw Error('Camera did not move: '+action+' at step '+i);
    stats.frames.push(+(now-last).toFixed(3));last=now;p=v;
  }
  return endSample();
}"""


def fixture(case, size):
    # Identical shapes behind the timers; enough to engage the real camera raster.
    rows = math.ceil(size/44)
    items = [{"kind": "shape", "id": f"n{i}", "label": str(i), "width": 24, "height": 14,
              "at": {"x": (i % 44 - 22)*28, "y": (i//44 - rows//2)*19}} for i in range(size)]
    count = {"plain": 0, "many": 8, "overview": 400}.get(case, 1)
    for i in range(count):
        if case == "overview":
            x, y = (i % 25 - 12)*242, (i//25 - 8)*184
        else:
            x, y = -504 + i % 4 * 238, -203 + i//4 * 194
        items.append({"kind": "timer", "id": f"t{i}", "at": {"x": x, "y": y}, "width": 224, "height": 168,
                      "audible": False, "mode": "stopwatch" if i % 2 else "countdown", "seconds": 600})
    return json.dumps({"format": "mg-canvas.project", "version": 3, "id": "bench-"+case,
                       "title": "Timer QA", "objects": items, "assets": []}).encode()


def run(browser, file, case, args):
    with browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce",
                             locale="zh-CN", device_scale_factor=args.dpr, offline=True) as context:
        page = context.new_page()
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("dialog", lambda d: d.accept())
        page.add_init_script("("+TRACE+")()")
        page.goto(file.as_uri())
        c = page.locator("#canvas")
        expect(c).to_be_visible()
        page.locator("#project-picker").set_input_files({
            "name": "timer.mgcanvas", "mimeType": "application/octet-stream", "buffer": fixture(case, args.size)})
        expect(page.locator("#status")).to_contain_text("项目已打开")
        page.wait_for_timeout(350)
        view = page.evaluate("""async()=> (await mgCanvasTools.callTool(
            'canvas_read',{detail:'full',ids:['n0']})).structuredContent.viewport""")
        origin = c.bounding_box()
        panel = page.locator(".timer-controls")
        play_y = 112
        for i in range(8 if case == "many" else int(case in ("running", "paused", "outside", "hidden", "bulk"))):
            # Click face buttons using board coordinates even when the card was not selected.
            x, y = -504 + i % 4 * 238 + 112, -203 + i//4 * 194 + play_y
            page.mouse.click(origin["x"]+view["offset"]["x"]+x*view["zoom"],
                             origin["y"]+view["offset"]["y"]+y*view["zoom"])
            if not i:
                # Older builds use the full face at 224 × 168, with the button farther down.
                expect(panel).to_have_count(1)
                start = panel.locator('[data-timer-action="start"]')
                if start.count():
                    rect = start.bounding_box()
                    play_y = 144
                    page.mouse.click(rect["x"]+rect["width"]/2, rect["y"]+rect["height"]/2)
            expect(panel.locator('[data-timer-action="pause"]')).to_have_count(1)
            if case == "paused":
                p = panel.locator('[data-timer-action="pause"]').bounding_box()
                page.mouse.click(p["x"]+p["width"]/2, p["y"]+p["height"]/2)
                expect(panel.locator('[data-timer-action="resume"]')).to_have_count(1)
            if case == "many":
                page.wait_for_timeout(94)
        c.press("Escape")
        expect(panel).to_have_count(0)
        if case == "outside":
            # Leave enough content to pan over, while the clock is out of view.
            c.evaluate("""el=>el.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
              deltaX:570,deltaY:0,clientX:755,clientY:480}))""")
        if case == "hidden":
            page.evaluate("""()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});
              document.dispatchEvent(new Event('visibilitychange'));}""")
        page.wait_for_timeout(620)
        if case == "outside":
            shifted = page.evaluate("""async()=> (await mgCanvasTools.callTool(
                'canvas_read',{detail:'full',ids:['t0']})).structuredContent.viewport""")
            assert shifted["offset"]["x"] - 280 * shifted["zoom"] < -90, shifted
        session = context.new_cdp_session(page)
        session.send("Performance.enable")

        def cpu():
            return next(m["value"] for m in session.send("Performance.getMetrics")["metrics"]
                        if m["name"] == "ScriptDuration") * 1000

        result = {"startZoom": view["zoom"]}
        start = cpu()
        page.evaluate("beginSample()")
        page.wait_for_timeout(args.idle)
        result["idle"] = page.evaluate("endSample()")
        result["idle"]["cpu"] = round(cpu()-start, 2)
        if case != "hidden":
            for action in ["pan", "zoom"]:
                start = cpu()
                result[action] = page.evaluate(MOTION, [action, args.steps])
                result[action]["cpu"] = round(cpu()-start, 2)
                page.wait_for_timeout(260)
        if case in ("running", "standby", "paused", "many", "bulk"):
            if case == "bulk":
                c.press("Control+a")
                page.wait_for_timeout(240)
            # Use a real mouse pointer and the grip, so the editor owns pointer capture.
            x = origin["x"]+view["offset"]["x"]+(-504+16)*view["zoom"]
            y = origin["y"]+view["offset"]["y"]+(-203+22)*view["zoom"]
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x+12, y+8, steps=3)
            start = cpu()
            page.evaluate("beginSample()")
            for _ in range(args.steps // 16):
                page.mouse.move(x+70, y+44, steps=8)
                page.mouse.move(x+12, y+8, steps=8)
            result["drag"] = page.evaluate("endSample()")
            result["drag"]["cpu"] = round(cpu()-start, 2)
            page.mouse.up()
            expect(panel).to_have_count(int(case != "bulk"))
            assert result["drag"]["paints"], "No drag frames"
            moved = page.evaluate("""async()=> (await mgCanvasTools.callTool(
                'canvas_read',{detail:'full',ids:['t0','n0']})).structuredContent.objects""")
            positions = {row["id"]: row["object"]["at"]["x"] for row in moved}
            assert positions["t0"] != -504 and (positions["n0"] != -616) == (case == "bulk"), positions
        session.send("HeapProfiler.collectGarbage")
        result["heapMiB"] = round(session.send("Runtime.getHeapUsage")["usedSize"]/2**20, 2)
        assert not errors, errors
        return result


def summary(data):
    def stats(rows):
        if not rows:
            return "-"
        return "%.2f/%.2f/%.2f" % (statistics.median(rows), sorted(rows)[math.ceil(len(rows)*.95)-1], max(rows))
    return " ".join(f"{key} {len(r['paints'])}p {r['evictions']}e {r['wakes']}w {r['cpu']}cpu {stats(r['paints'])}"
                    for key, r in data.items() if isinstance(r, dict))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, nargs="+", default=[ROOT/"dist"])
    parser.add_argument("--cases", nargs="+", choices=CASES, default=CASES)
    parser.add_argument("--runs", type=int, default=1)
    parser.add_argument("--steps", type=int, default=80)
    parser.add_argument("--idle", type=int, default=2250)
    parser.add_argument("--size", type=int, default=1320)
    parser.add_argument("--dpr", type=float, default=1)
    parser.add_argument("--out", type=Path, default=ROOT/"dist/qa/timer-perf/motion.jsonl")
    args = parser.parse_args()
    if args.steps < 16 or args.steps % 16 or args.idle < 1 or args.runs < 1 or args.size < 1 or args.dpr <= 0:
        parser.error("Use a positive multiple of 16 for --steps and positive --idle, --size, --dpr and --runs.")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser, args.out.open("w", encoding="utf8") as out:
        print("Paint callbacks, large surfaces discarded, timeouts, script ms, paint ms median/p95/max")
        for index in range(args.runs):
            for case in args.cases:
                for dist in (args.dist if index % 2 == 0 else args.dist[::-1]):
                    file = next(dist.resolve().glob("Canvas-*-Preview.html"))
                    name = file.parent.parent.name
                    result = run(browser, file, case, args)
                    record = dict(build=name, version=browser.version, case=case, run=index,
                                  size=args.size, dpr=args.dpr, **result)
                    print(json.dumps(record), file=out, flush=True)
                    print(name, case, summary(result), flush=True)
