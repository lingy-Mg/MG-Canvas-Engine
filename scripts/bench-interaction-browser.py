"""Compare ordinary, inactive and active workbenches on identical artwork in Chrome.
Run after npm run build. Stores only aggregate timings in dist/qa/interactions.
"""
import argparse
import json
import math
from pathlib import Path
from runpy import run_path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
serve = run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]
PROBE = """() => {
 const frame = window.requestAnimationFrame.bind(window), send = Worker.prototype.postMessage;
 let requests, messages, longest, times, running;
 const reset = () => {requests=messages=longest=0;times=[];running=false};
 reset();
 window.requestAnimationFrame=callback=>{requests++;return frame(callback)};
 Worker.prototype.postMessage=function(...args){messages++;return send.apply(this,args)};
 new PerformanceObserver(list=>{for(const task of list.getEntries())longest=Math.max(longest,task.duration)})
   .observe({type:"longtask"});
 function sample(time){if(running){times.push(time);frame(sample)}}
 window.measure={
   start(active){reset();if(active){running=true;frame(sample)}},
   stop(){running=false;return {messages,requests,longest,heap:performance.memory?.usedJSHeapSize,
     intervals:times.slice(1).map((t,i)=>t-times[i])}}
 };
}"""


def board(active, count):
    rows = [{"id": "source", "kind": "shape", "at": {"x": 70, "y": 70}, "label": "source"},
            {"id": "memo", "kind": "shape", "at": {"x": 350, "y": 70}, "label": "memo"},
            {"id": "drag", "kind": "shape", "at": {"x": 630, "y": 70}, "label": "drag"}]
    for i in range(count):
        obj = {"kind": "shape", "id": "a"+str(i), "at": {"x": 70+i%25*200, "y": 270+i//25*120}, "label": str(i)}
        if active:
            obj["interaction"] = {"version": 1, "kind": "hotspot", "command": "set", "field": "text",
                                  "target": {"id": "source"}, "value": "x",
                                  "effects": [{"target": {"id": "memo"}, "field": "text", "value": "changed"}]*10}
        rows.append(obj)
    drag = rows.pop(2)
    drag["at"] = {"x": 2370, "y": 220 + (count // 50)*120}
    rows.append(drag)
    return {"format": "mg-canvas.project", "version": 3, "id": "bench", "objects": rows}


def load(browser, url, mode, count):
    page = browser.new_page(viewport={"width": 1360, "height": 860})
    page.add_init_script("("+PROBE+")()")
    stats = {"workers": 0, "imports": 0}
    def worker(_):
        stats["workers"] += 1
    def request(req):
        if req.url.endswith("interactions.js"):
            stats["imports"] += 1
    page.on("worker", worker)
    page.on("request", request)
    page.goto(url)
    def open_board(active):
        page.locator("#project-picker").set_input_files({
            "name": "benchmark.mgcanvas", "mimeType": "application/json",
            "buffer": json.dumps(board(active, count)).encode()})
        expect(page.locator("#status")).to_contain_text("项目已打开", timeout=20000)
    open_board(mode != "plain")
    # The normal project decoder may use a worker for input over 256 KiB.
    stats["openingWorkers"],stats["workers"] = stats["workers"],0
    if mode in ("enabled", "switched"):
        page.locator("#tool-interactions").click()
        panel = page.locator(".mi-panel[open]").last
        panel.get_by_role("checkbox").last.check()
        panel.get_by_role("button", name="进入交互").click()
        expect(page.locator(".mi-bar")).to_contain_text("暂停自动联动")
    if mode == "switched":
        page.on("dialog", lambda d: d.accept())
        open_board(False)
        expect(page.locator(".mi-bar")).to_have_count(0)
    return page, stats


def measure(page, stats, mode, idle):
    page.bring_to_front()
    bounds = page.locator("#canvas").bounding_box()
    page.evaluate("""async()=>await mgCanvasTools.callTool("canvas_view",{action:"fit",ids:["drag"]})""")
    page.wait_for_timeout(400)
    page.evaluate("measure.start(true)")
    x, y = bounds["x"]+410, bounds["y"]+280
    page.mouse.move(x, y)
    for n in range(16):
        page.mouse.wheel(0, 55 if n < 8 else -55)
    page.mouse.down(button="middle")
    page.mouse.move(x+80, y-60, steps=12)
    page.mouse.up(button="middle")
    page.wait_for_timeout(300)
    info = page.evaluate("""async()=> (await mgCanvasTools.callTool("canvas_read",
        {detail:"full",ids:["drag"]})).structuredContent""")
    view, item = info["viewport"], info["objects"][0]["object"]
    a = bounds["x"] + view["offset"]["x"] + view["zoom"]*(item["at"]["x"]+item["width"]/2)
    b = bounds["y"] + view["offset"]["y"] + view["zoom"]*(item["at"]["y"]+item["height"]/2)
    page.mouse.move(a,b)
    page.mouse.down()
    page.mouse.move(a+48,b+12,steps=16)
    page.mouse.up()
    page.locator("#tool-ink").click()
    x,y = a+48,b+12
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+140, y+32, steps=24)
    page.mouse.move(x+254, y-17, steps=24)
    page.mouse.up()
    page.locator("#tool-select").click()
    page.wait_for_timeout(350)
    data = page.evaluate("measure.stop()")
    after = page.evaluate("""async()=> (await mgCanvasTools.callTool("canvas_read",
        {detail:"full",ids:["drag","memo","source"]})).structuredContent.objects.map(v=>v.object)""")
    after = {x["id"]: x for x in after}
    ink = page.evaluate("""async()=> (await mgCanvasTools.callTool("canvas_read",{kind:"ink",limit:1})).structuredContent""")
    assert ink.get("objects"), (mode, ink)
    assert after["source"]["label"] == "source" and after["memo"]["label"] == "memo"
    durations = sorted(data.pop("intervals"))
    assert len(durations) > 5
    typical=durations[len(durations)//2]
    missed=sum(max(0,round(t/typical)-1) for t in durations)
    data.update(frames=len(durations), median=round(typical,2), missedPct=round(100*missed/(len(durations)+missed),2), p95=round(durations[math.ceil(len(durations)*.95)-1], 2),
                slowPct=round(100*sum(x > 25 for x in durations)/len(durations), 2),
                drag=after["drag"]["at"] != item["at"])
    assert data["drag"], (mode, a, b, bounds, item, after["drag"])
    assert stats["imports"] == (0 if mode in ("plain", "inactive") else 1), (mode, stats)
    assert not idle["requests"] and not idle["messages"], (mode, idle)
    assert not stats["workers"] and not data["messages"], (mode,stats,data)
    return {"mode": mode, **stats, "idle":idle, "input":data}


def latency(browser, url):
    # Two animation frames after pointerup bound the next paint opportunity.
    page=browser.new_page(viewport={"width":1360,"height":860})
    page.goto(url)
    topics=[{"id":"root", "text":"项目", "collapsed":True}]
    topics.extend({"id":"t"+str(i),"text":"任务"+str(i),"parentId":"root"} for i in range(999))
    objects=[{"id":"map","kind":"mindmap","origin":{"x":0,"y":0},"layout":"right","topics":topics}]
    for i in range(50):
        objects.append({"id":"box"+str(i),"kind":"shape","label":str(i),
            "at":{"x":i%10*190,"y":110+i//10*110},
            "interaction":{"version":1,"kind":"checkbox","field":"completed","target":{"id":"map","topicId":"t"+str(i)}}})
    content={"format":"mg-canvas.project","version":3,"id":"response","objects":objects}
    page.locator("#project-picker").set_input_files({"name":"response.mgcanvas","mimeType":"application/json",
        "buffer":json.dumps(content).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.locator("#tool-interactions").click()
    page.locator(".mi-panel[open]").last.get_by_role("button",name="进入交互").click()
    view=page.evaluate("""async()=> (await mgCanvasTools.callTool("canvas_read",
      {detail:"full",ids:["box25"]})).structuredContent""")
    v,obj=view["viewport"],view["objects"][0]["object"]
    bounds=page.locator("#canvas").bounding_box()
    x=bounds["x"]+v["offset"]["x"]+v["zoom"]*(obj["at"]["x"]+obj["width"]/2)
    y=bounds["y"]+v["offset"]["y"]+v["zoom"]*(obj["at"]["y"]+obj["height"]/2)
    results=[]
    for n in range(35):
        page.evaluate("""()=>{window.lag=new Promise(done=>window.addEventListener("pointerup",()=>{
          const a=performance.now();
          requestAnimationFrame(()=>requestAnimationFrame(()=>done(performance.now()-a)));
        },{capture:true,once:true}))}""")
        page.mouse.click(x,y)
        results.append(page.evaluate("lag"))
    assert page.evaluate("""async()=> (await mgCanvasTools.callTool("canvas_read",
       {detail:"full",ids:["map"]})).structuredContent.objects[0].object.topics.t25.completed""")
    page.close()
    return round(sorted(results[5:])[28],2)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--idle", type=int, default=60)
    p.add_argument("--count", type=int, default=1000)
    args = p.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome",args=["--enable-precise-memory-info"]) as browser, serve() as url:
        cases = {mode:load(browser,url,mode,args.count) for mode in ("plain","inactive","enabled","switched")}
        cases["plain"][0].wait_for_timeout(2000)
        for page, _ in cases.values():
            page.evaluate("measure.start(false)")
        cases["plain"][0].wait_for_timeout(args.idle*1000)
        idle = {mode:page.evaluate("measure.stop()") for mode,(page,_) in cases.items()}
        reports=[]
        for mode,(page,stats) in cases.items():
            result=measure(page,stats,mode,idle[mode])
            reports.append(result)
            print(json.dumps(result),flush=True)
            page.close()
        lag=latency(browser,url)
        print("Chrome pointerup to second rAF P95", lag, flush=True)
        out=ROOT/"dist/qa/interactions/browser-perf.json"
        out.parent.mkdir(exist_ok=True,parents=True)
        out.write_text(json.dumps({"clickP95":lag,"idleSeconds":args.idle,"controls":args.count,"scenarios":reports},indent=2),encoding="utf8")
        assert all(r["idle"]["messages"]==0 and r["idle"]["requests"]==0 for r in reports),reports
