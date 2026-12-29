"""Exercise smooth wheel zoom end to end on a local project, without modifying it."""
import argparse
import json
from pathlib import Path
from statistics import median

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_preview_settings, professional_context


TRACE = """theme => {
  localStorage.setItem("mg-canvas:workspace-smooth-zoom","on");
  localStorage.setItem("mg-canvas:workspace-theme",theme);
  const raf=window.requestAnimationFrame;
  let frame;
  window.framesLog=[];
  window.requestAnimationFrame=cb=>raf.call(window,at=>{
    frame={at,start:performance.now()};
    cb(at);
    if(frame.paint){
      frame.end=performance.now();
      frame.zoom=parseFloat(document.querySelector('#zoom-read').textContent);
      window.framesLog.push(frame);
    }
    frame=null;
  });
  const p=CanvasRenderingContext2D.prototype;
  for(const key of ['fillRect','drawImage']){
    const original=p[key];
    p[key]=function(...args){
      if(key==='drawImage'&&frame?.paint==='full'&&args[0] instanceof OffscreenCanvas&&this.canvas.id==='canvas')
        frame.tiles=(frame.tiles||0)+1;
      if(frame&&!frame.paint&&this.canvas.id==='canvas'){
        if(key==='drawImage'&&args[0] instanceof OffscreenCanvas)frame.paint="bitmap";
        if(key==='fillRect'&&args[0]===0&&args[1]===0&&args[2]===this.canvas.clientWidth)frame.paint="full";
        if(frame.paint)frame.submit=performance.now();
      }
      return original.apply(this,args);
    };
  }
}"""

SWEEP = """async ({delta,spacing,x,y,init})=>{
  const c=document.querySelector('#canvas'),b=c.getBoundingClientRect();
  const tick=()=>new Promise(requestAnimationFrame);
  const fire=dy=>c.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,
    deltaY:dy,clientX:b.left+b.width*x,clientY:b.top+b.height*y}));
  await tick();
  window.framesLog=[];
  const n=init?8:Math.ceil(Math.log(320)/Math.min(1,Math.abs(delta)*.003));
  for(let i=0;i<n;i++){
    fire(delta);
    for(let j=0;j<spacing;j++)await tick();
  }
  const until=performance.now()+155;
  while(performance.now()<until)await tick();
  const rows=window.framesLog;
  return {zoom:parseFloat(document.querySelector('#zoom-read').textContent),rows};
}"""


def check_sharp(page, x, y):
    # End in the dense label range, then compare a fresh, stationary render
    # of exactly the same camera. Use a region without playing video or GIFs.
    check = page.evaluate("""async ([x,y])=>{
      const c=document.querySelector('#canvas'),b=c.getBoundingClientRect();
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const size=()=>[c.width,c.height],native=size(),tick=()=>new Promise(requestAnimationFrame);
      const wheel=deltaY=>c.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
        ctrlKey:true,clientX:b.left+b.width*x,clientY:b.top+b.height*y,deltaY}));
      window.framesLog=[];
      for(let i=0;i<4;i++)wheel(-Math.log(12)/.012);
      await tick();
      const moving=size();
      await wait(350);
      const during=window.framesLog.filter(row=>row.tiles).length,final=window.framesLog.at(-1);
      const before=c.toDataURL(),settled=size();
      window.framesLog=[];
      window.dispatchEvent(new Event('blur'));
      await wait(150);
      const samePixels=before===c.toDataURL(),redraw=window.framesLog.length;
      wheel(-120);
      await tick();
      const interrupted=size();
      window.dispatchEvent(new Event('blur'));
      await tick();await tick();
      return {during,zoom:final.zoom,finalTiles:final.tiles||0,redraw,samePixels,native,moving,
              settled,interrupted,restored:size(),dpr:devicePixelRatio};
    }""", [x, y])
    assert check["during"] and check["zoom"] == 60 and not check["finalTiles"], check
    assert check["redraw"] and check["samePixels"], check
    assert check["native"] == check["settled"] == check["restored"], check
    assert check["moving"] == check["interrupted"], check
    w, h = check["native"]
    if check["dpr"] > 1 and w*h > 10_000_000:
        assert check["moving"][0] < w and check["moving"][1] < h, check
    else:
        assert check["moving"] == check["native"], check
    print(json.dumps({"sharp": check}), flush=True)


def summarize(rows):
    data = []
    for i, p in enumerate(rows):
        data.append(dict(zoom=p["zoom"], paint=p["paint"], work=round(p["end"]-p["start"], 1),
                         before=round(p["submit"]-p["start"], 1),
                         gap=round(rows[i+1]["at"]-p["at"], 1) if i+1 < len(rows) else 0))
    gaps = sorted(p["gap"] for p in data[:-1])
    work = sorted(p["work"] for p in data)
    return dict(frames=len(rows), bitmaps=sum(p["paint"] == "bitmap" for p in data),
                workMedian=median(work), workP95=work[(len(work)*95+99)//100-1],
                over16=sum(g > 16.7 for g in gaps), over25=sum(g > 25 for g in gaps),
                p95=gaps[(len(gaps)*95+99)//100-1], longest=max(gaps),
                peak=max(data, key=lambda p:p["work"]),
                worst=sorted(data, key=lambda p:p["gap"], reverse=True)[:3])


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("project", type=Path)
    ap.add_argument("previews", nargs="+", type=Path)
    ap.add_argument("--cycles", type=int, default=4)
    ap.add_argument("--runs", type=int, default=1)
    ap.add_argument("--dpr", type=float, default=1)
    ap.add_argument("--theme", choices=("light", "dark"), default="dark")
    ap.add_argument("--language", choices=("zh-CN", "en"), default="zh-CN")
    ap.add_argument("--width", type=int, default=1600)
    ap.add_argument("--height", type=int, default=900)
    ap.add_argument("--x", type=float, default=.5)
    ap.add_argument("--y", type=float, default=.5)
    ap.add_argument("--delta", type=float, default=100)
    ap.add_argument("--spacing", type=int, default=3)
    ap.add_argument("--trace", type=Path, help="Optional per-frame JSONL timing file")
    ap.add_argument("--check-sharp", action="store_true", help="Check node previews and final pixels at 60%% on a static region")
    args = ap.parse_args()
    if not (0 < args.delta and args.spacing > 0 and args.cycles > 0 and args.runs > 0):
        ap.error("delta, spacing, cycles and runs must be positive")
    project = dict(name="zoom.mgcanvas", mimeType="application/octet-stream", buffer=args.project.read_bytes())
    params = dict(spacing=args.spacing, x=args.x, y=args.y)
    if args.trace:
        if args.trace.suffix != ".jsonl" or args.trace.resolve() in [p.resolve() for p in [args.project, *args.previews]]:
            ap.error("trace output must be a separate .jsonl file")
        args.trace.write_text("", encoding="utf8")
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        for run in range(args.runs):
            for preview in args.previews[::1 if run % 2 == 0 else -1]:
                with professional_context(browser, viewport=dict(width=args.width, height=args.height),
                                          device_scale_factor=args.dpr, reduced_motion="no-preference") as context:
                    page = context.new_page()
                    page.add_init_script("("+TRACE+")("+json.dumps(args.theme)+")")
                    page.add_init_script("localStorage.setItem('mg-canvas:workspace-language'," + json.dumps(args.language) + ")")
                    page.goto(preview.resolve().as_uri())
                    expect(page.locator("html")).to_have_attribute("lang", args.language)
                    close = open_preview_settings(page, "interaction")
                    expect(page.locator("#smooth-zoom")).to_be_checked()
                    close.click()
                    page.locator("#project-picker").set_input_files(project)
                    opened = "Project opened" if args.language == "en" else "项目已打开"
                    expect(page.locator("#status")).to_contain_text(opened, timeout=30000)
                    expect(page.locator("#layers .layer").first).to_be_attached()
                    page.locator("#fit").click()
                    page.wait_for_timeout(500)
                    page.evaluate(SWEEP, dict(x=.5, y=.5, init=True, delta=500, spacing=1))
                    expect(page.locator("#zoom-read")).to_have_text("5%")
                    page.wait_for_timeout(400)
                    for cycle in range(args.cycles):
                        for direction, dy, target in [("in", -args.delta, 1600), ("out", args.delta, 5)]:
                            result = page.evaluate(SWEEP, dict(params, delta=dy))
                            rows = result["rows"]
                            assert result["zoom"] == target and len(rows) > 2, (direction, result["zoom"], len(rows))
                            values = [r["zoom"] for r in rows]
                            assert values == sorted(values, reverse=dy > 0), direction
                            info = dict(build=preview.name, language=args.language, run=run+1, cycle=cycle+1, direction=direction)
                            print(json.dumps(dict(info, **summarize(rows))), flush=True)
                            if args.trace:
                                with args.trace.open("a", encoding="utf8") as output:
                                    print(json.dumps(dict(info, rows=rows)), file=output)
                    if args.check_sharp:
                        check_sharp(page, args.x, args.y)
                    expect(page.locator("#undo")).to_be_disabled()


if __name__ == "__main__":
    main()
