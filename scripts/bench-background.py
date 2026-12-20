"""Compare two standalone editor builds using identical camera motions in Chrome."""
import argparse
import json
import math
from pathlib import Path
import random
from statistics import median
import subprocess

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SCREENS = {"4k": (1920, 1080, 2), "mobile": (390, 844, 3), "1080p": (1920, 1080, 1)}
MODES = ["none", "dots", "grid", "lines", "cross", "isometric"]
FIXTURE = """
import {largeBoard} from './tests/fixtures/large-board.ts';
const {document}=largeBoard(Number(process.argv[1]));
console.log(JSON.stringify({format:'mg-canvas.project',version:1,document,assets:{}}));
"""
MEASURE = """async ({mode,steps})=>{
  const c=document.querySelector('#canvas'), b=c.getBoundingClientRect(), ctx=c.getContext('2d');
  const tick=()=>new Promise(requestAnimationFrame);
  const wheel=(dy,z)=>c.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
    ctrlKey:z,deltaX:z?0:dy*1.7,deltaY:dy,clientX:b.left+b.width/2,clientY:b.top+b.height/2}));
  const zoom=()=>parseFloat(document.querySelector('#zoom-read').textContent);
  await tick();await tick();
  document.querySelector('#diagnostics-toggle').click();await tick();await tick();
  document.querySelector('#background-'+mode).click();await tick();
  if(!document.querySelector('#background-'+mode).checked)throw Error('Missing background '+mode);
  document.querySelector('#view-settings-close').click();await tick();await tick();
  for(let i=0;i<4&&zoom()!==64;i++){
    wheel(-Math.log(64/zoom())/.003,true);
    await tick();await tick();
  }
  if(zoom()!==64||document.visibilityState!=='visible')throw Error('Unexpected zoom or hidden editor');
  const result={};
  for(const action of ['pan','zoom']){
    const z=action==='zoom',frames=[],sizes=[],warmup=[],positions=[],zooms=[];
    for(let i=-16;i<steps;i++){
      const start=performance.now();
      wheel(((i+16)%16<8?-1:1)*(z?21:4.5),z);
      await tick();
      const end=performance.now(),m=ctx.getTransform();
      if(i<0)warmup.push(+(end-start).toFixed(3));
      if(i>=-1)frames.push(end);
      sizes.push([c.width,c.height]);
      positions.push((z?m.a:m.e)/c.width);
      zooms.push(zoom());
    }
    // A callback with no camera change cannot count as a faster frame.
    if(positions.slice(1).some((v,i)=>Math.abs(v-positions[i])<1e-7))
      throw Error('Stale camera during '+action+' / '+mode);
    if(z&&Math.max(...zooms)<105)throw Error('Zoom range too small');
    result[action]={warmup,sizes,dt:frames.slice(1).map((v,i)=>+(v-frames[i]).toFixed(3))};
  }
  return result;
}"""


def open_editor(browser, preview, size, project):
    width, height, dpr = size
    page = browser.new_page(viewport=dict(width=width, height=height), device_scale_factor=dpr,
                            reduced_motion="reduce", is_mobile=width < 500, has_touch=width < 500)
    page.add_init_script("localStorage.setItem('mg-canvas:workspace-smooth-zoom','off')")
    page.goto(preview.resolve().as_uri())
    page.locator("#project-picker").set_input_files(project)
    expect(page.locator("#status")).to_contain_text("项目已打开", timeout=30000)
    return page


def sample(page, mode, frames):
    page.bring_to_front()
    data = page.evaluate(MEASURE, dict(mode=mode, steps=frames))
    page.wait_for_function("""()=>{
      const c=document.querySelector('#canvas');
      return c.width===Math.ceil(c.clientWidth*devicePixelRatio)&&
             c.height===Math.ceil(c.clientHeight*devicePixelRatio);
    }""", timeout=3000)
    return data


def summary(rows):
    slower = 0
    for screen in dict.fromkeys(row["screen"] for row in rows):
        for mode in MODES:
            cases = [r for r in rows if r["screen"] == screen and r["mode"] == mode]
            for action in ("pan", "zoom"):
                stats = []
                for version in ("before", "after"):
                    values = sorted(t for r in cases if r["ver"] == version for t in r[action]["dt"])
                    stats.append((median(values), values[math.ceil(len(values)*.95)-1]))
                up = any(b > a + 1e-6 for a, b in zip(*stats))
                slower += up
                print(screen, mode, action, *(f"{p50:.2f}/{p95:.2f}" for p50, p95 in stats),
                      "increase" if up else "")
    return slower


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--rounds", type=int, default=6)
    parser.add_argument("--frames", type=int, default=32)
    parser.add_argument("--objects", type=int, default=20)
    parser.add_argument("--screens", choices=SCREENS, nargs="+", default=["4k", "mobile"])
    parser.add_argument("--software", action="store_true", help="Disable accelerated Canvas 2D")
    parser.add_argument("--strict", action="store_true", help="Fail on any median or P95 increase")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.frames < 16 or args.frames % 16 or args.rounds < 2 or args.rounds % 2 or args.objects < 1:
        parser.error("Use a multiple of 16 frames, even rounds and a positive object count")
    if args.output.suffix != ".json" or args.output.resolve() in (args.before.resolve(), args.after.resolve()):
        parser.error("Specify a separate JSON output file")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    fixture = subprocess.check_output(["node", "--input-type=module", "-e", FIXTURE, str(args.objects)], cwd=ROOT)
    project = dict(name="bench.mgcanvas", mimeType="application/json", buffer=fixture)
    flags = ["--disable-accelerated-2d-canvas"] if args.software else []
    rows = []
    versions = ["before", "after"]
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True, args=flags) as browser:
        report = dict(chrome=browser.version, versions=versions, builds=[args.before.name, args.after.name],
                      blocks=args.rounds, size=args.frames, objects=args.objects, flags=flags, rows=rows)
        for screen in args.screens:
            pages = {key: open_editor(browser, path, SCREENS[screen], project)
                     for key, path in zip(versions, [args.before, args.after])}
            for page in pages.values():
                sample(page, "dots", args.frames)
            for block in range(args.rounds):
                order = MODES.copy()
                random.Random(441+block).shuffle(order)
                for mode in order:
                    for ver in versions[::1 if (block+MODES.index(mode))%2 == 0 else -1]:
                        result = sample(pages[ver], mode, args.frames)
                        rows.append(dict(screen=screen, mode=mode, block=block+1, ver=ver, **result))
                args.output.write_text(json.dumps(report), encoding="utf8")
                print(screen, block+1, "/", args.rounds, flush=True)
            for page in pages.values():
                page.close()
    increases = summary(rows)
    if args.strict and increases:
        raise SystemExit(f"{increases} comparisons with increased median or P95")


if __name__ == "__main__":
    main()
