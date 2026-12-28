"""A/B test the last blit of unselected camera gestures in the real editor.

Example: python scripts/bench-compositor.py dist/Canvas-M5BE-Preview.html --fixture docs --runs 3
The supplied local editor can also be a preview with an embedded board. No live
editor is modified. For pixel checks install Pillow and pass --check.
"""
import argparse
from io import BytesIO
import json
import math
from pathlib import Path
import subprocess

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = Path(__file__).with_suffix(".js").read_text(encoding="utf-8")
IMAGES = """
import {cachePNG,cacheWidth,cacheHeight} from "./tests/fixtures/cache-images.ts";
import {AssetVault} from "./features/image-assets.ts";
import {encodeProject} from "./platform/project.ts";
const doc={id:"photos",theme:"paper",schemaVersion:1,objects:{},order:[],assets:{}};
const vault=new AssetVault();
for(let i=0;i<12;i++){
  const id="asset-"+i;
  doc.assets[id]=vault.add({meta:{id,mime:"image/png",pixelWidth:cacheWidth,pixelHeight:cacheHeight},bytes:cachePNG(i)});
}
for(let i=0;i<1200;i++){
  const id="photo-"+i;
  doc.order.push(id);
  doc.objects[id]={id,kind:"image",assetId:"asset-"+i%12,at:{x:i%40*180-3600,y:Math.floor(i/40)*128-1920},
    width:156,height:104,rotation:0};
}
console.log(encodeProject(doc,vault));
"""


def fixture(name):
    if name == "images":
        return subprocess.check_output(["node", "--input-type=module", "-e", IMAGES], cwd=ROOT)
    if name == "embedded":
        return
    if name == "docs":
        objects = [dict(kind="shape", id=f"doc{i}", at=dict(x=i*720-2850, y=-3500),
                        width=688, height=7500, fill="#ffffff", content=dict(kind="markdown", fontSize=16),
                        label=f"# Notes {i}\n"+("中文文档 记录一条包含 **重点** 和数字的笔记。例子 12345\n"*280))
                   for i in range(8)]
    else:
        objects = [dict(kind="shape", id=f"node{i}", at=dict(x=i % 80*124-4960, y=i//80*68-1700),
                        width=110, height=52, fill="#eeeef7", label=f"节点 {i}" if name == "titles" else "")
                   for i in range(4000)]
    return json.dumps(dict(format="mg-canvas.project", version=3, id=name, assets=[],
                           view=dict(center=dict(x=0, y=0), zoom=.6), objects=objects)).encode()


def summary(times):
    t = sorted(times)
    return [round(t[math.ceil(len(t)*p)-1], 2) for p in (.5, .95, .99, 1)]


def open_board(page, options, board):
    page.goto(options.preview.resolve().as_uri())
    expect(page.locator("#canvas")).to_be_visible()
    if board:
        page.locator("#project-picker").set_input_files(dict(
            name="sample.mgcanvas", mimeType="application/json", buffer=board))
        expect(page.locator("#status")).to_contain_text("项目已打开", timeout=30000)
    if options.warm_ms:
        page.wait_for_timeout(1000)
    page.evaluate("""async target=>{
      const c=document.querySelector('#canvas'), b=c.getBoundingClientRect();
      const tick=()=>new Promise(requestAnimationFrame);
      const wheel=(ctrlKey,deltaX,deltaY)=>c.dispatchEvent(new WheelEvent('wheel',{
        ctrlKey,deltaX,deltaY,bubbles:true,cancelable:true,clientX:b.left+b.width/2,clientY:b.top+b.height/2}));
      const v=(await mgCanvasTools.callTool('canvas_read',{detail:'summary'})).structuredContent.viewport;
      wheel(false,v.offset.x-b.width/2,v.offset.y-b.height/2);
      await tick();
      const delta=-Math.log(target/v.zoom)/.003, n=Math.ceil(Math.abs(delta)/200);
      for(let i=0;i<n;i++){wheel(true,0,delta/n);await tick()}
    }""", options.zoom)
    page.wait_for_timeout(options.warm_ms)


def check(page):
    from PIL import Image, ImageChops
    def screen():
        return Image.open(BytesIO(page.screenshot())).convert("RGB")
    actual = screen()
    page.evaluate("reference()")
    expected = screen()
    diff = ImageChops.difference(actual, expected)
    if expected.convert("L").getextrema()[0] > 150:
        raise AssertionError("empty control")
    return dict(max_channel=max(pair[1] for pair in diff.getextrema()),
                mae=round(sum(i*n for i,n in enumerate(diff.convert("L").histogram())) /
                          (diff.width*diff.height), 4))


def run(browser, options, board, mode, repeat):
    with professional_context(browser, offline=True, viewport=dict(width=options.width, height=options.height),
                              device_scale_factor=1) as ctx:
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)[:200]))
        page.add_init_script("""localStorage.setItem('mg-canvas:workspace-smooth-zoom','off')""")
        open_board(page, options, board)
        page.evaluate(SCRIPT, mode)
        for gesture in options.gestures:
            data = page.evaluate("args=>drive(...args)", [gesture, options.frames, False])
            gaps, cpu = data["gaps"], data["cpu"]
            record = dict(run=repeat, fixture=options.fixture, mode=mode, gesture=gesture, n=len(gaps),
                          gaps_ms=summary(gaps), callback_ms=summary(cpu), over16=sum(t>16.7 for t in gaps),
                          lowest_raf_fps=round(1000/max(gaps), 1),
                          over40=sum(t>=40 for t in gaps), first=round(gaps[0], 2), **data["stats"])
            if record["invalid"] or errors or (mode != "canvas" and not record["cached"]):
                raise AssertionError((record, errors))
            print(json.dumps(record), flush=True)
            page.wait_for_timeout(350)
        if options.check and mode != "canvas":
            for gesture in options.gestures:
                open_board(page, options, board)
                page.evaluate(SCRIPT, mode)
                page.evaluate("args=>drive(...args)", [gesture, 31, True])
                result = check(page)
                print(json.dumps(dict(check=mode, gesture=gesture, **result)), flush=True)
                if result["mae"] > .1 or (gesture in ("pan","sweep") and result["max_channel"] > 2):
                    raise AssertionError(result)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("preview", type=Path)
    ap.add_argument("--fixture", choices=["embedded","docs","titles","shapes","images"], default="embedded")
    ap.add_argument("--modes", nargs="+", choices=["canvas","layer","webgl2"], default=["canvas","layer","webgl2"])
    ap.add_argument("--gestures", nargs="+", choices=["pan","sweep","zoom","burst","in"], default=["pan","sweep","zoom"])
    ap.add_argument("--width", type=int, default=5120)
    ap.add_argument("--height", type=int, default=2880)
    ap.add_argument("--frames", type=int, default=480)
    ap.add_argument("--runs", type=int, default=1)
    ap.add_argument("--zoom", type=float, default=.6)
    ap.add_argument("--warm-ms", type=int, default=850, help="idle time after framing, 0 also skips the startup pause")
    ap.add_argument("--check", action="store_true")
    opts = ap.parse_args()
    board = fixture(opts.fixture)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        gpu = browser.new_browser_cdp_session().send("SystemInfo.getInfo")["gpu"]
        print(json.dumps(dict(renderer=gpu["auxAttributes"].get("glRenderer"),
                              width=opts.width, height=opts.height, quantiles=["median","p95","p99","max"])), flush=True)
        for i in range(opts.runs):
            modes = opts.modes[i%len(opts.modes):]+opts.modes[:i%len(opts.modes)]
            for mode in modes:
                run(browser, opts, board, mode, i+1)


if __name__ == "__main__":
    main()
