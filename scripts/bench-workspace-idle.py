"""Check idle work, including an ordinary board reopened after a control board.

Run after npm run build. Use a separate Chrome instance for process CPU counters.
Simulate visibility without freezing the renderer so an errant loop can still run.
"""
import argparse
import json
from pathlib import Path
from runpy import run_path
from time import monotonic

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
interaction = run_path(str(ROOT / "scripts/bench-interaction-browser.py"))
CASES = ("blank", "lite", "pro", "off", "switched", "library")

TRACE = """() => {
  let sample;
  const timers=new Map();
  for(const kind of ['Timeout','Interval']){
    const set=window['set'+kind],clear=window['clear'+kind];
    window['set'+kind]=function(cb,ms,...args){
      if(typeof cb!=='function')return set(cb,ms,...args);
      const id=set(function(...params){
        if(kind==='Timeout')timers.delete(id);
        if(sample)sample.timers++;
        return cb.apply(this,params);
      },ms,...args);
      timers.set(id,{kind,delay:ms});
      return id;
    };
    window['clear'+kind]=function(id){timers.delete(id);return clear(id)};
  }
  const raf=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=cb=>raf(t=>{if(sample)sample.frames++;return cb(t)});
  const proto=CanvasRenderingContext2D.prototype;
  for(const key of ['drawImage','clearRect','fillRect']){
    const draw=proto[key];
    proto[key]=function(...args){
      if(sample&&this.canvas.id==='canvas')sample.draws++;
      return draw.apply(this,args);
    };
  }
  window.startIdleSample=()=>{sample={timers:0,frames:0,draws:0}};
  window.endIdleSample=()=>{
    const result=sample;sample=undefined;
    return {...result,pending:[...timers.values()],
      animations:document.getAnimations().filter(a=>a.playState==='running').length,
      layers:document.querySelectorAll('.mc-layer').length};
  };
}"""


def process_times(session):
    return {p["id"]: (p["type"], p["cpuTime"])
            for p in session.send("SystemInfo.getProcessInfo")["processInfo"]}


def sample(page, session, browser_session, seconds):
    def metrics():
        return {m["name"]: m["value"] for m in session.send("Performance.getMetrics")["metrics"]}

    page.evaluate("startIdleSample()")
    cpu, perf = process_times(browser_session), metrics()
    start = monotonic()
    page.wait_for_timeout(seconds * 1000)
    elapsed = monotonic() - start
    end, current = metrics(), process_times(browser_session)
    result = page.evaluate("endIdleSample()")
    by_type = {}
    for pid, (kind, initial) in cpu.items():
        if pid in current:
            by_type[kind] = by_type.get(kind, 0) + current[pid][1] - initial
    result.update(seconds=round(elapsed, 3), cpuMs={k: round(v*1000, 3) for k, v in by_type.items()},
                  cpuOneCorePct=round(100*sum(by_type.values())/elapsed, 4),
                  processChanges=len(cpu.keys() ^ current.keys()),
                  scriptMs=round(1000*(end["ScriptDuration"]-perf["ScriptDuration"]), 3))
    return result


def exercise(pw, url, case, args):
    with pw.chromium.launch(channel="chrome", headless=True) as browser:
        page = browser.new_page(viewport={"width": 1440, "height": 900}, locale="zh-CN")
        page.set_default_timeout(10000)
        errors, imports, workers = [], [], []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("request", lambda req: imports.append(req.url) if req.url.endswith("interactions.js") else None)
        page.on("worker", lambda worker: workers.append(worker))
        page.on("dialog", lambda d: d.accept())
        page.add_init_script("(" + TRACE + ")()")
        if case not in ("blank", "lite"):
            page.add_init_script("localStorage.setItem('mg-canvas:workspace-mode','pro')")
        if case == "off":
            page.add_init_script("localStorage.setItem('mg-canvas:programmable-controls','off')")
        page.goto(url)
        expect(page.locator("#canvas")).to_be_visible()

        def load(data):
            page.locator("#project-picker").set_input_files(dict(
                name="idle.mgcanvas", mimeType="application/json", buffer=data))
            expect(page.locator("#status")).to_contain_text("项目已打开", timeout=20000)

        if case == "switched":
            load((ROOT / "docs/fixtures/Interaction-Table.mgcanvas").read_bytes())
            expect(page.locator('.mc-widget[data-id="done"] input')).to_be_visible()
        if case != "blank":
            load(json.dumps(interaction["board"](False, 1200)).encode())
            expect(page.locator(".mc-widget")).to_have_count(0)
            assert page.evaluate("""async()=>(await mgCanvasTools.callTool('canvas_read',
                {detail:'full',ids:['a1199']})).structuredContent.objects?.[0]?.object.id""") == "a1199"
        if case == "library":
            page.locator("#tool-interactions").click()
            drawer = page.locator("#component-drawer")
            drawer.get_by_role("button", name="关闭", exact=True).click()
            expect(drawer).to_have_count(0)
        session = page.context.new_cdp_session(page)
        session.send("Performance.enable")
        browser_session = browser.new_browser_cdp_session()
        page.wait_for_timeout(1100)
        # The camera and the measurement use one callback each. A dormant
        # component surface must not add another callback for each step.
        pan = page.evaluate("""async()=>{
          const canvas=document.querySelector('#canvas');
          const offset=async()=>(await mgCanvasTools.callTool('canvas_read',{detail:'full',limit:1})).structuredContent.viewport.offset;
          const before=await offset();
          startIdleSample();
          for(let i=0;i<48;i++){
            canvas.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
              deltaX:2,deltaY:4,clientX:680,clientY:450}));
            await new Promise(requestAnimationFrame);
          }
          const result=endIdleSample(),after=await offset();
          if(before.y===after.y||!result.draws)throw Error('Camera did not move');
          return result.frames;
        }""")
        page.wait_for_timeout(1500)
        workers.clear()
        result = dict(case=case, chrome=browser.version, imports=len(imports), panFrames=pan)
        for mode in ("visible", "hidden"):
            if mode == "hidden":
                page.evaluate("""()=>{
                  Object.defineProperty(document,'hidden',{configurable:true,value:true});
                  document.dispatchEvent(new Event('visibilitychange'));
                }""")
                page.wait_for_timeout(500)
            result[mode] = sample(page, session, browser_session, args.seconds)
        page.evaluate("""()=>{
          delete document.hidden;
          document.dispatchEvent(new Event('visibilitychange'));
        }""")
        page.wait_for_timeout(250)
        result["idleWorkers"] = len(workers)
        assert not errors, errors
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", nargs="+", choices=CASES, default=CASES)
    parser.add_argument("--seconds", type=float, default=10)
    parser.add_argument("--out", type=Path, default=ROOT / "dist/qa/idle/measurements.jsonl")
    parser.add_argument("--check", action="store_true", help="Fail on recurring work or mounted controls")
    args = parser.parse_args()
    if args.seconds < 1:
        parser.error("Use at least one second")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, interaction["serve"]() as url, args.out.open("w", encoding="utf8") as out:
        for case in args.cases:
            row = exercise(pw, url, case, args)
            print(json.dumps(row), file=out, flush=True)
            print(case, row["panFrames"], row["visible"], row["hidden"], flush=True)
            if args.check:
                assert row["imports"] == int(case in ("switched", "library")) and not row["idleWorkers"], row
                # Allow occasional one-shot work, but no second frame loop per camera step.
                assert row["panFrames"] <= 100, row
                for phase in ("visible", "hidden"):
                    if case != "library":
                        assert not row[phase]["layers"], row
                    assert not any(row[phase][k] for k in ("timers", "frames", "draws", "animations", "pending")), row
