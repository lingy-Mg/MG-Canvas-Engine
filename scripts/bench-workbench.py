"""Compare isolated builds in Chrome. Time the actual editor and verify the final state."""
import argparse
import json
import math
import re
import statistics
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context

ROOT = Path(__file__).resolve().parents[1]
timer = run_path(str(ROOT / "scripts/bench-workspace-timer.py"))
drop = run_path(str(ROOT / "scripts/check-web-component.py"))["drop"]
controls = run_path(str(ROOT / "scripts/bench-interaction-browser.py"))["board"]


def summary(samples):
    assert samples
    return dict(p50ms=round(statistics.median(samples), 3),
                p95ms=round(sorted(samples)[math.ceil(.95 * len(samples)) - 1], 3))


def open_board(page, data):
    page.locator("#project-picker").set_input_files(
        dict(name="sample.mgcanvas", mimeType="application/octet-stream", buffer=data))
    expect(page.locator("#status")).to_contain_text("项目已打开", timeout=15000)
    page.wait_for_timeout(350)


def calculator(page):
    open_board(page, (ROOT / "docs/fixtures/Reading-Budget.mgcanvas").read_bytes())
    page.mouse.click(340, 333)
    field = page.locator('.card-editor[data-kind="calculator"] textarea')
    expect(field).to_be_focused()
    field.fill("".join(f"项目{i} = {i+1} × 3 + 25\n" for i in range(500)) + "项目17 + 0")
    expect(page.locator(".calc-row")).to_have_count(501)
    data = field.evaluate("""async field=>{
      const frame=()=>new Promise(requestAnimationFrame);
      const proto=CanvasRenderingContext2D.prototype,measure=proto.measureText;
      let reads=0;
      proto.measureText=function(...args){reads++;return measure.apply(this,args)};
      const times=[],measurements=[],last=document.querySelector('.calc-row:last-child');
      try{
        for(let i=0;i<36;i++){
          await frame();
          const end=field.value.length;
          reads=0;
          const start=performance.now();
          field.setRangeText(String(i%10),end-1,end,'end');
          field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));
          field.getBoundingClientRect();
          if(i>=6){times.push(performance.now()-start);measurements.push(reads)}
        }
      } finally {proto.measureText=measure}
      return {times,measurements,retained:last.isConnected};
    }""")
    expect(page.locator(".calc-value > span:first-of-type").last).to_have_text("84")
    expect(page.locator(".calc-value").last).to_have_attribute("title", "84")
    return dict(**summary(data["times"]), textMeasurements=statistics.median(data["measurements"]),
                retained=data["retained"])


def stickers(page):
    page.locator("#table-picker").click()
    page.locator("#table-options #tool-stickers").click()
    field = page.locator("#sticker-picker").get_by_role("searchbox")
    field.fill("办")
    cards = page.locator("#sticker-picker .st-card")
    expect(cards).to_have_count(8)
    first = cards.first.locator("img").element_handle()
    page.evaluate("""()=>{window.newThumbs=0;const url=URL.createObjectURL;
      URL.createObjectURL=function(blob){newThumbs++;return url.call(this,blob)}}""")
    for i in range(20):
        field.fill("办公" if i % 2 == 0 else "办")
        expect(cards).to_have_count(8)
    return dict(newThumbnails=page.evaluate("newThumbs"), retained=first.evaluate("img=>img.isConnected"))


def catalog(page):
    page.locator("#tool-interactions").click()
    drawer = page.locator("#component-drawer")
    field = drawer.get_by_role("searchbox", name="搜索图形、控件或属性")
    entries = drawer.locator(".mc-control-entry:visible")
    expect(field).to_be_visible()
    families = entries.count()
    assert families >= 30
    field.fill("没有这个控件")
    expect(entries).to_have_count(0)
    expect(drawer.get_by_text("没有匹配的控件")).to_be_visible()
    field.fill("复选")
    expect(entries).to_have_count(1)
    expect(entries).to_have_attribute("data-family", "复选框")
    changes = field.evaluate("""field=>{
      const root=document.querySelector('.mc-drawer-results');
      const observer=new MutationObserver(()=>{});
      observer.observe(root,{attributes:true,subtree:true,childList:true});
      for(let i=0;i<20;i++){
        field.value=i%2?'复选':'复选框';
        field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));
      }
      const count=observer.takeRecords().length;
      observer.disconnect();
      return count;
    }""")
    expect(entries).to_have_count(1)
    expect(entries).to_have_attribute("data-family", "复选框")
    field.fill("网页")
    expect(entries).to_have_attribute("data-family", "Web 组件")
    field.fill("")
    expect(entries).to_have_count(families)
    return dict(families=families, mutations=changes)


def materials(page):
    open_board(page, json.dumps(controls(False, 1)).encode())
    result = page.evaluate("""async () => {
      const read = await mgCanvasTools.callTool('canvas_read',{detail:'status'});
      const operations=Array.from({length:48},(_,i)=>({op:'defineComponent',id:'source',
        name:(i%2?'图例':'图表')+i,generic:true}));
      return (await mgCanvasTools.callTool('canvas_edit',{baseRevision:read.structuredContent.revision,
        operationId:'library',operations})).structuredContent;
    }""")
    assert result["ok"], result.get("message")
    page.locator("#tool-interactions").click()
    drawer = page.locator("#component-drawer")
    drawer.get_by_role("button", name="素材库", exact=True).click()
    drawer.get_by_role("button", name="项目组件").click()
    tiles = drawer.locator(".mc-tile")
    expect(tiles).to_have_count(48)
    field = drawer.get_by_label("搜索素材")
    field.fill("图例")
    expect(tiles).to_have_count(24)
    expect(tiles.first.locator("img")).to_have_attribute("src", re.compile("^data:image/png"))
    data = field.evaluate("""field=>{
      const list=document.querySelector('.mc-saved-list'),first=list.querySelector('img');
      const create=document.createElement,times=[],begin=performance.now();
      let images=0;
      document.createElement=function(name,...args){
        if(name==='img')images++;
        return create.call(this,name,...args);
      };
      try{
        for(let i=0;i<40;i++){
          field.value=i%2?'图例':'图';
          const start=performance.now();
          field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));
          const labels=[...list.querySelectorAll('.mc-tile strong')].map(n=>n.textContent);
          times.push(performance.now()-start);
          if(labels.length!==(i%2?24:48)||labels.some(s=>!s.startsWith(field.value)))throw Error('Stale results');
        }
      }finally{document.createElement=create}
      return {times,retained:first.isConnected,images,elapsed:performance.now()-begin};
    }""")
    field.fill("不存在")
    expect(tiles).to_have_count(0)
    field.fill("")
    expect(tiles).to_have_count(48)
    expect(tiles.first.locator("strong")).to_have_text("图表0")
    tiles.last.scroll_into_view_if_needed()
    expect(tiles.last.locator("img")).to_have_attribute("src", re.compile("^data:image/png"))
    return dict(**summary(data["times"]), retained=data["retained"], newImages=data["images"],
                totalMs=round(data["elapsed"], 2))


def check_position(page, key):
    error = page.evaluate("""async id=>{
      const read=await mgCanvasTools.callTool('canvas_read',{detail:'full',ids:[id]});
      const {objects,viewport:{offset,zoom}}=read.structuredContent;
      const {at,width,height}=objects[0].object;
      const canvas=document.querySelector('#canvas').getBoundingClientRect();
      const box=document.querySelector('.mc-widget[data-id="'+id+'"]').getBoundingClientRect();
      return Math.max(Math.abs(box.left-canvas.left-offset.x-at.x*zoom),
        Math.abs(box.top-canvas.top-offset.y-at.y*zoom),
        Math.abs(box.width-width*zoom),Math.abs(box.height-height*zoom));
    }""", key)
    assert error < .1, (key, error)


def motion(page, case):
    if case == "web":
        open_board(page, timer["fixture"]("plain", 1320))
        drop(page.locator("#canvas"), {"local.html": "<h1>Local</h1>"})
        selector = "iframe.web-view"
        frame = page.locator(selector)
        expect(frame).to_be_visible()
        page.keyboard.press("Escape")
        node = frame.element_handle()
    else:
        board = controls(True, 3000)
        board["view"] = {"center": {"x": 2400, "y": 4400}, "zoom": 1}
        open_board(page, json.dumps(board).encode())
        widgets = page.locator(".mc-widget")
        expect(widgets.first).to_be_visible()
        ids = set(widgets.evaluate_all("nodes=>nodes.map(n=>n.dataset.id)"))
        assert 1 < len(ids) < 200
        selector = '.mc-widget[data-id="a861"]'
        expect(page.locator(selector)).to_be_visible()
        check_position(page, "a861")
    page.wait_for_timeout(400)
    page.evaluate("""() => {
      window.widgetWrites=0;
      const observer=new MutationObserver(records=>{
        for(const r of records)if(r.target.matches('.mc-widget'))widgetWrites++;
      });
      const layer=document.querySelector('.mc-layer');
      const begin=window.beginSample,end=window.endSample;
      window.beginSample=()=>{
        if(layer)observer.observe(layer,{attributes:true,attributeFilter:['style'],subtree:true});
        return begin();
      };
      window.endSample=()=>{observer.disconnect();return end()};
    }""")
    metrics = page.context.new_cdp_session(page)
    metrics.send("Performance.enable")

    def cpu():
        return next(m["value"] for m in metrics.send("Performance.getMetrics")["metrics"]
                    if m["name"] == "ScriptDuration") * 1000

    start = cpu()
    sample = page.evaluate(timer["MOTION"], ["zoom" if case == "zoom" else "pan", 64, selector])
    elapsed = cpu() - start
    writes = page.evaluate("widgetWrites")
    page.wait_for_timeout(250)
    if case == "web":
        expect(frame).to_be_visible()
        assert node.evaluate("n=>n.isConnected")
        expect(frame.content_frame.locator("h1")).to_have_text("Local")
    else:
        assert ids == set(widgets.evaluate_all("nodes=>nodes.map(n=>n.dataset.id)"))
        check_position(page, "a861")
        page.evaluate("""async()=>await mgCanvasTools.callTool("canvas_view",{action:"fit",ids:["a0"]})""")
        expect(page.locator('.mc-widget[data-id="a0"]')).to_be_visible()
        check_position(page, "a0")
    return dict(**summary(sample["paints"]), scriptMs=round(elapsed, 2), frames=len(sample["paints"]), widgetWrites=writes)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, nargs="+", default=[ROOT / "dist"])
    parser.add_argument("--runs", type=int, default=1)
    cases = ["calculator", "stickers", "catalog", "materials", "web", "controls", "zoom"]
    parser.add_argument("--cases", nargs="+", default=cases, choices=cases)
    parser.add_argument("--out", type=Path, default=ROOT / "dist/qa/recent-perf/browser.jsonl")
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be positive")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser, \
            args.out.open("w", encoding="utf8") as out:
        for run in range(args.runs):
            for case in args.cases:
                for dist in (args.dist if run % 2 == 0 else args.dist[::-1]):
                    with professional_context(browser, viewport={"width": 1440, "height": 900},
                                              reduced_motion="reduce", offline=True) as context:
                        page = context.new_page()
                        errors = []
                        page.on("pageerror", lambda e: errors.append(str(e)))
                        page.on("dialog", lambda d: d.accept())
                        page.set_default_timeout(8000)
                        if case in ("web", "controls", "zoom"):
                            page.add_init_script("if(top===window){(" + timer["TRACE"] + ")();" +
                                                 "localStorage.removeItem('mg-canvas:programmable-controls')}")
                        page.goto(next(dist.resolve().glob("Canvas-*-Preview.html")).as_uri())
                        if case == "calculator":
                            data = calculator(page)
                        elif case == "stickers":
                            data = stickers(page)
                        elif case == "catalog":
                            data = catalog(page)
                        elif case == "materials":
                            data = materials(page)
                        else:
                            data = motion(page, case)
                        assert not errors, errors
                        record = dict(build=str(dist), version=browser.version, run=run, case=case, **data)
                        print(json.dumps(record), file=out, flush=True)
                        print(dist, case, data, flush=True)
