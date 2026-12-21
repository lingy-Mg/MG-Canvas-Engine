"""Exercise an embedded app in the unmodified workbench. Run after npm run build."""
import base64
import json
import re
from pathlib import Path
import runpy
import sys
from playwright.sync_api import sync_playwright,expect

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/"dist/qa/native-launch"
OUT.mkdir(exist_ok=True,parents=True)
serve=runpy.run_path(str(ROOT/"scripts/check-interactions-browser.py"))["serve"]
discover_native=runpy.run_path(str(ROOT/"scripts/check-canvas-tools-browser.py"))["discover_native"]
fixtures=ROOT/"docs/fixtures"

class Board:
    def __init__(self,browser,url,source):
        self.errors=[]
        self.page=browser.new_page(viewport={"width":1540,"height":1010})
        self.page.on("pageerror",lambda err:self.errors.append(str(err)))
        self.page.goto(url)
        self.page.locator("#project-picker").set_input_files(source)
        discover_native(self.page)

    def read(self,tool="canvas_read",**args):
        data=self.page.evaluate("""async ([n,p])=>{
          const result=await document.modelContext.executeTool(qaTools.find(t=>t.name===n),p)
          return typeof result==='string'?JSON.parse(result):result
        }""",[tool,args])
        assert data["ok"],str(data)[:260]
        return data

    def revision(self):
        return self.read(detail="status")["revision"]

    def state(self,key):
        return self.read(detail="runtime",ids=[key])["instances"][0]["state"]

    def face(self,key,selector=".mc-action"):
        return self.page.locator('.mc-widget[data-id="'+key+'"]').locator(selector)

    def shot(self,name):
        self.page.screenshot(path=OUT/(name+".png"))

    def export(self,name):
        self.page.locator("#file-history > summary").click()
        with self.page.expect_download() as exported:
            self.page.locator("#project-export").click()
        target=OUT/(name+".mgcanvas")
        exported.value.save_as(target)
        return target

    def undo(self):
        self.page.locator("#undo").click()

    def seek(self,t):
        field=self.face("seek","input")
        field.evaluate("""(input,t)=>{
          input.value=t
          for(const name of ['input','change'])input.dispatchEvent(new Event(name,{bubbles:true}))
        }""",t)
        expect(self.face("run")).to_have_text("重新播放" if t==48 else "继续")
        self.page.wait_for_function("()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))")

def flight(b):
    page=b.page
    button=b.face("run")
    expect(button).to_have_text("启动发射")
    assert not b.read("canvas_media")["entries"]
    before=b.revision()
    assert b.read(detail="runtime")["instances"]==[]
    b.shot("console-ready")
    b.face("scenario","select").select_option("手动开伞")
    expect(b.face("deploy")).to_be_disabled()
    b.face("speed","select").select_option("4")
    button.click()
    expect(button).to_have_text("暂停")
    page.wait_for_function("()=>Number(document.querySelector('.mc-widget[data-id=seek] input').value)>0.4",timeout=4000)
    button.click()
    expect(button).to_have_text("继续")
    assert b.state("run")["mission"]=="手动开伞"
    b.seek(23)
    b.shot("console-split")
    b.seek(31)
    expect(b.face("deploy")).to_be_enabled()
    b.face("deploy").click()
    expect(b.face("deploy")).to_be_disabled()
    assert b.state("run")["opened"]==31
    b.seek(36)
    b.face("mark").click()
    marked=b.state("run")["marked"]
    assert "T+00:30.0" in marked
    assert b.revision()==before
    b.shot("console-chute")
    snapshot=b.read("canvas_snapshot",maxEdge=1600)
    (OUT/"console-live.png").write_bytes(base64.b64decode(snapshot["base64"]))
    # An isolated replay must never change the visible instance or the document.
    plan=b.read("canvas_plan",baseRevision=before,brief=True,trialsOnly=True,operations=[
        {"op":"previewScript","id":"run","steps":[{"event":"scenario","value":"低燃料返航"},
         {"time":48,"expect":{"objects":{"fuelA":{"value":2}}}}]}])
    assert not plan["changed"] and b.state("run")["marked"]==marked
    assert plan["scriptTrials"][0]["frames"][-1]["state"]["mission"]=="低燃料返航"
    step={"time":36,"expect":{"objects":{"phase":{"text":"双区回收"}}}}
    trial={"op":"previewScript","id":"run","checksOnly":True,"steps":[step]}
    compact=b.read("canvas_plan",baseRevision=before,trialsOnly=True,operations=[trial])["scriptTrials"][0]
    assert compact["checkedSteps"]==1 and "frames" not in compact
    b.face("logbook").click()
    expect(b.face("logbook")).to_be_disabled()
    assert b.revision()!=before and b.state("run")["saved"]
    b.shot("console-saved")
    b.export("console-export")
    b.undo()
    expect(b.face("logbook")).to_be_enabled()
    b.seek(48)
    expect(b.face("fuelA","progress")).to_have_js_property("value",12)
    b.face("reset").click()
    expect(button).to_have_text("启动发射")
    expect(b.face("speed","select")).to_have_value("1")
    expect(b.face("scenario","select")).to_have_value("标准任务")
    assert b.state("run")["opened"]==-1
    b.face("scenario","select").select_option("遥测中断")
    b.seek(22)
    b.shot("console-outage")
    b.face("scenario","select").select_option("低燃料返航")
    b.seek(48)
    expect(b.face("fuelA","progress")).to_have_js_property("value",2)
    b.face("loop","input").check()
    b.seek(47.5)
    button.click()
    page.wait_for_function("()=>Number(document.querySelector('.mc-widget[data-id=seek] input').value)<5",timeout=3000)
    expect(button).to_have_text("暂停")
    button.click()
    button.press("F2")
    page.locator(".mc-runtime > summary").click()
    page.locator(".mc-runtime small button").first.click()
    code=page.get_by_label("组件脚本")
    expect(code).to_be_visible()
    assert "set " in code.evaluate("c=>c.value.slice(c.selectionStart,c.selectionEnd)")
    page.get_by_role("button",name="展开编辑",exact=True).click()
    b.shot("console-code")
    page.get_by_role("button",name="插入引用",exact=True).click()
    page.get_by_label("查找脚本对象").fill("chute")
    expect(page.locator(".mc-code-matches")).to_contain_text("chute")
    assert not b.errors,b.errors
    print("flight: no media, start/pause, input, seek, deploy, mark, snapshot, dry run, save/undo, loop, authoring passed",flush=True)

def orders(b):
    expect(b.face("aplus")).to_be_visible()
    before=b.revision()
    b.face("aminus").click()
    expect(b.face("aminus")).to_be_disabled()
    assert b.state("aplus")["units"]==1
    b.face("aplus").click()
    expect(b.face("aminus")).to_be_enabled()
    b.face("amember","input").check()
    b.face("bproduct","select").select_option("书架")
    b.face("bplus").click()
    b.face("bplus").click()
    expect(b.face("bratio","progress")).to_have_js_property("value",100)
    assert b.state("aplus")=={"units":2,"sku":"台灯","rebate":True,"posted":False}
    assert b.state("bplus")=={"units":3,"sku":"书架","rebate":False,"posted":False}
    assert b.revision()==before
    b.face("asubmit").click()
    expect(b.face("asubmit")).to_be_disabled()
    assert "216.00" in json.dumps(b.read(detail="full",ids=["atable"]))
    first=b.revision()
    b.face("bsubmit").click()
    expect(b.face("bsubmit")).to_be_disabled()
    assert "780.00" in json.dumps(b.read(detail="full",ids=["btable"]))
    assert before!=first!=b.revision()
    b.shot("orders-saved")
    b.undo()
    expect(b.face("bsubmit")).to_be_enabled()
    assert "780.00" not in json.dumps(b.read(detail="full",ids=["btable"]))
    assert "216.00" in json.dumps(b.read(detail="full",ids=["atable"]))
    b.face("aclear").click()
    expect(b.face("aminus")).to_be_disabled()
    assert b.state("aplus")["units"]==1 and b.state("bplus")["units"]==3
    assert not b.errors,b.errors
    print("orders: two live instances, three-cell commits, undo and independent reset passed",flush=True)

def modules(b):
    page=b.page
    before=b.revision()
    for key in ("probe","probe","probeB","probeB","probeB"):
        b.face(key).click()
    b.seek(23)
    assert b.state("probe")=={"cursor":10}
    assert b.state("probeB")=={"cursor":30}
    assert before==b.revision()
    b.shot("modules-side-by-side")
    b.face("probeReset").click()
    assert b.state("probe")=={"cursor":0} and b.state("probeB")=={"cursor":30}
    b.face("probeB").press("F2")
    page.locator(".mc-package > summary").click()
    expect(page.locator(".mc-package")).to_contain_text("整套 6 个对象")
    b.shot("modules-package")
    page.get_by_label("step",exact=True).fill("8")
    page.get_by_role("button",name="创建副本",exact=True).click()
    assert b.read(detail="status")["board"]["objectCount"]==637
    active=page.locator('.mc-widget[data-id^="app-"]').filter(has_text="推进")
    expect(active).to_have_count(1)
    expect(active.locator(".mc-action")).to_have_text("推进 8 秒")
    new_id=active.get_attribute("data-id")
    b.face(new_id).click()
    expect(page.locator(".mc-runtime > summary")).to_contain_text("运行中")
    assert b.state(new_id)=={"cursor":8}
    b.shot("modules-clone")
    b.face(new_id).press("F2")
    panel=page.locator(".mc-package")
    if panel.get_attribute("open") is None:
        panel.locator("summary").click()
    panel.get_by_role("button",name="转为独立脚本",exact=True).click()
    code=page.get_by_label("组件脚本")
    page.locator(".mc-code > summary").click()
    expect(code).to_have_value(re.compile(r"app\(reset="))
    b.undo()
    b.undo()
    assert b.revision()!=before
    expect(page.locator('.mc-widget[data-id^="app-"]')).to_have_count(0)
    page.locator("#fit").click()
    b.face("run").press("F2")
    page.locator(".mc-code > summary").click()
    page.get_by_role("button",name="共享函数",exact=True).click()
    page.get_by_label("查找脚本对象").fill("reserves")
    expect(page.locator(".mc-code-matches")).to_contain_text("fuelOne")
    page.locator(".mc-code-matches button").click()
    expect(page.locator(".mc-code-matches")).to_contain_text("已引用")
    page.locator(".mc-code > summary").click()
    page.locator(".mc-package > summary").click()
    page.get_by_text("管理参数",exact=True).click()
    page.get_by_label("参数名",exact=True).fill("extra")
    page.get_by_role("button",name="添加参数",exact=True).click()
    assert '"extra": 1' in json.dumps(b.read(detail="full",ids=["run"]))
    b.undo()
    assert '"extra": 1' not in json.dumps(b.read(detail="full",ids=["run"]))
    assert not b.errors,b.errors
    print("modules: independent steps, parameter overrides, linked copy, detach, undo and shared routine lookup passed",flush=True)

with serve() as url,sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome",headless=True,args=["--enable-blink-features=WebMCP"])
    source=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else fixtures/"Launch-Modules.mgcanvas"
    b=Board(browser,url,source)
    try:
        flight(b)
        b=Board(browser,url,OUT/"console-export.mgcanvas")
        expect(b.face("run")).to_have_text("启动发射")
        expect(b.face("scenario","select")).to_have_value("标准任务")
        assert b.read(detail="runtime")["instances"]==[]
        assert "T+00:30.0" in json.dumps(b.read(detail="full",ids=["archive"]),ensure_ascii=False)
        print("saved project reopened with only the explicitly recorded reading",flush=True)
        if b.face("probeB").count():
            b=Board(browser,url,source)
            expect(b.face("run")).to_have_text("启动发射")
            modules(b)
        b=Board(browser,url,Path(sys.argv[2]).resolve() if len(sys.argv)>2 else fixtures/"Order-Workbench.mgcanvas")
        orders(b)
    except Exception:
        b.shot("apps-error")
        print(b.errors,b.page.locator("#status").inner_text()[:320],flush=True)
        raise
    finally:
        browser.close()
