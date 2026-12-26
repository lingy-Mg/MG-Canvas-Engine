"""Exercise real F4 programs, both sides of the sandbox port and project reopening."""
from pathlib import Path
import runpy
import sys
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import export_action, professional_context

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/web-program"
OUT.mkdir(parents=True, exist_ok=True)
drop = runpy.run_path(str(ROOT/"scripts/check-web-component.py"))["drop"]

SITE = {
    "index.html": """<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="site.css">
    <small>海岛慢行　 /　 航线 01</small><h1>灯塔步道</h1>
    <p>在画布上点「加一位」，也可以直接选一个出发时间。</p>
    <section><span>同行人数</span><strong>1</strong>
    <select id="time"><option>09:00</option><option>13:00</option></select>
    <button id="confirm">确认行程</button></section>
    <footer>等待画布消息</footer><script src="site.js"></script>""",
    "details.html": """<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="site.css">
    <small>海岛慢行　 /　 行程说明</small><h1>从栈桥出发</h1>
    <p>沿海岸向北步行 20 分钟，在白色灯塔下集合。</p>
    <a href="index.html">返回选时</a>""",
    "site.css": """body{margin:0;padding:38px;background:#f0f8f6;color:#123d43;font:16px/1.7 'Microsoft YaHei',sans-serif}
    small,footer{font-size:14px;color:#2c716c}h1{font-size:34px;margin:10px 0}p{margin:0 0 26px}
    section{display:flex;gap:14px;align-items:center;background:white;padding:24px 20px;border-radius:16px}
    strong{font: bold 32px sans-serif;min-width:54px}select,button,a{font:inherit;border:1px solid #c6dedb;border-radius:10px;
    padding:9px 15px;color:inherit;background:white}button{background:#126762;color:white}footer{margin-top:24px}""",
    "site.js": """const count=document.querySelector("strong")
    mgCanvas.on("add", step=>{
      count.textContent=Number(count.textContent)+step
      mgCanvas.emit("count",{people:Number(count.textContent)})
    })
    mgCanvas.on("reply", text=>document.querySelector("footer").textContent=text)
    """
}
PROGRAM = """const label = canvas.get("status")
if (event.type === "load") {
  label.value = event.url.includes("details") ? "行程说明" : "网页已连接"
}
if (event.type === "message" && event.name === "count") {
  label.value = event.data.people + " 人同行"
  self.send("reply", "画布已收到 · " + label.value)
}
if (event.type === "change" && event.name === "time") {
  label.value = event.value + " 出发"
}
if (event.type === "click" && event.name === "confirm") {
  label.value = "行程已确认"
  self.send("reply", label.value)
}"""


def tool(page, name, **args):
    result = page.evaluate("""async ([name,args]) =>
        (await mgCanvasTools.callTool(name,args)).structuredContent""", [name,args])
    assert result.get("ok") is not False, str(result)[:500]
    return result


def add_controls(page):
    target = tool(page, "canvas_read", detail="full", scope="selection")["objects"][0]["object"]
    ops = []
    for i,(key,caption,source) in enumerate([
        ("status","画布回执",None),
        ("add","加一位",'if (web.ready) web.send("add", 1)'),
        ("next","行程说明",'web.navigate("details.html?day=1#note")'),
        ("back","上一页",'if (web.canGoBack) web.back()'),
        ("refresh","刷新网页",'web.reload()'),
    ]):
        config = {"kind":"button","version":2} if source else {"kind":"display","version":2,"value":"请先加载网页"}
        ops.append(dict(op="control",id=key,label=caption,width=192,height=60,config=config,
                        x=target["at"]["x"]-224,y=target["at"]["y"]+25+i*82))
        if source:
            ops.append(dict(op="setProgram",id=key,event="press",language="ts",
                            source='const web = canvas.get("Web01")\n'+source))
    status = tool(page,"canvas_read",detail="status")
    assert status["programmingEnabled"]
    tool(page,"canvas_edit",baseRevision=status["revision"],operationId="web-controls",operations=ops)
    tool(page,"canvas_view",action="fit")


def run(page, url):
    errors = []
    page.set_default_timeout(7000)
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("console",lambda m:print(m.text[:180]) if m.type=="error" else None)
    page.goto(url)
    page.wait_for_function("!!window.mgCanvasTools")
    canvas=page.locator("#canvas")
    panel=page.locator(".web-properties:visible")
    studio=page.locator(".mg-js-studio")
    frame=page.frame_locator("iframe.web-view")
    toggle=page.locator(".web-bar button").last
    def action(key):
        return page.locator(f'.mc-widget[data-id="{key}"] .mc-action')
    def button(name):
        return studio.get_by_role("button",name=name,exact=True)
    status=page.locator('.mc-widget[data-id="status"]')
    if "--embedded" not in sys.argv:
        drop(canvas,SITE)
        expect(frame.locator("h1")).to_have_text("灯塔步道")
        expect(panel.locator("code")).to_have_text("Web01")
        add_controls(page)
        panel.get_by_text("网页事件 · F4").click()
        expect(studio.get_by_label("程序事件")).to_have_value("web")
        code=studio.get_by_label("程序源码",exact=True)
        code.fill('self.send("add", 10)')
        button("预演").click()
        expect(studio.locator(".mg-js-status")).to_contain_text("1 项网页操作")
        expect(frame.locator("strong")).to_have_text("1")
        code.fill('canvas.get("status").value="错误"\nself.navigate("missing.html")')
        button("运行").click()
        expect(studio.locator("output")).to_contain_text("未找到网页文件")
        expect(status).to_contain_text("请先加载网页")
        code.fill(PROGRAM)
        button("保存").click()
        expect(studio.locator(".mg-js-status")).to_contain_text("已保存")
        page.screenshot(path=OUT/"studio.png")
        button("关闭").click()
        with page.expect_download() as download:
            export_action(page,"project-export").click()
        download.value.save_as(OUT/"Web-Events.mgcanvas")
        page.keyboard.press("Escape")
        page.once("dialog",lambda dialog:dialog.accept())
        page.locator("#project-picker").set_input_files(OUT/"Web-Events.mgcanvas")
        expect(page.locator("#status")).to_contain_text("项目已打开")
    expect(page.locator("iframe.web-view")).to_have_count(0)
    expect(status).to_contain_text("请先加载网页")
    canvas.click()
    expect(toggle).to_have_text("加载网页")
    toggle.click()
    expect(status).to_contain_text("网页已连接")
    action("add").click()
    expect(frame.locator("strong")).to_have_text("2")
    expect(status).to_contain_text("2 人同行")
    expect(frame.locator("footer")).to_have_text("画布已收到 · 2 人同行")
    page.screenshot(path=OUT/"events.png")
    action("next").click()
    expect(frame.locator("h1")).to_have_text("从栈桥出发")
    expect(status).to_contain_text("行程说明")
    action("back").click()
    expect(frame.locator("strong")).to_have_text("1")
    expect(status).to_contain_text("网页已连接")
    action("add").click()
    expect(status).to_contain_text("2 人同行")
    action("refresh").click()
    expect(frame.locator("strong")).to_have_text("1")
    expect(status).to_contain_text("网页已连接")
    canvas.click()
    expect(toggle).to_have_text("操作网页")
    toggle.click()
    frame.locator("#time").focus()
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    expect(status).to_contain_text("13:00 出发")
    # Project reopening auto-fits the board. Map the control's center through
    # the iframe transform before sending the trusted pointer event.
    box=page.locator(".web-view").bounding_box()
    x,y=frame.locator("#confirm").evaluate("""el=>{
        const b=el.getBoundingClientRect()
        return [(b.x+b.width/2)/innerWidth,(b.y+b.height/2)/innerHeight]
    }""")
    page.mouse.click(box["x"]+x*box["width"],box["y"]+y*box["height"])
    expect(status).to_contain_text("行程已确认")
    expect(frame.locator("footer")).to_have_text("行程已确认")
    assert not errors,errors
    print("OK web program, preview isolation, reopening, both directions, navigation, click and change")


def remote_only(browser,url):
    # A network page has no injected JS. It has to opt in on its own port.
    remote="""<h1>Ready</h1><script>
    addEventListener("message", e=>{
      if(e.source!==parent || e.data?.type!=="mg-web:connect") return
      const port=e.ports[0]
      port.onmessage = e=>{
        const {name,data}=JSON.parse(e.data)
        if(name==="start")port.postMessage(JSON.stringify({type:"message",name:"echo",data}))
        if(name==="reply")document.querySelector("h1").textContent=data
      }
      port.postMessage("ready")
    })
    </script>"""
    for first in (True,False):
        with professional_context(browser,viewport={"width":1360,"height":880}) as context:
            page=context.new_page()
            page.set_default_timeout(6000)
            page.route("https://demo.example/**",lambda r:r.fulfill(content_type="text/html",body=remote))
            page.goto(url)
            canvas=page.locator("#canvas")
            page.wait_for_function("!!window.mgCanvasTools")
            if first:
                drop(canvas,url="https://demo.example/entry")
                expect(page.frame_locator("iframe.web-view").locator("h1")).to_have_text("Ready")
                page.keyboard.press("F4")
                studio=page.locator(".mg-js-studio")
                studio.get_by_label("程序源码",exact=True).fill("""
                    if (event.type==="load") self.send("start", "Hello")
                    if (event.name==="echo") self.send("reply", event.data+" Web")
                """)
                studio.get_by_role("button",name="保存",exact=True).click()
                expect(studio.locator(".mg-js-status")).to_contain_text("已保存")
                studio.get_by_role("button",name="关闭",exact=True).click()
                with page.expect_download() as download:
                    export_action(page,"project-export").click()
                download.value.save_as(OUT/"only.mgcanvas")
            else:
                page.locator("#project-picker").set_input_files(OUT/"only.mgcanvas")
                expect(page.locator("#status")).to_contain_text("项目已打开")
                expect(page.locator("iframe.web-view")).to_have_count(0)
                canvas.click()
                page.locator(".web-bar button").last.click()
                expect(page.frame_locator("iframe.web-view").locator("h1")).to_have_text("Hello Web")
    print("OK remote page opt-in and cold start with no other controls")


if __name__=="__main__":
    url=(ROOT/"dist/Canvas-M5BE-Preview.html").as_uri()
    if "--embedded" in sys.argv:
        url=(OUT/"Web-Events.html").as_uri()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome",headless=True,chromium_sandbox=True) as browser:
        with professional_context(browser,viewport={"width":1560,"height":960}) as context:
            page=context.new_page()
            try:
                run(page,url)
            except Exception:
                page.screenshot(path=OUT/"failure.png")
                raise
        if "--embedded" not in sys.argv:
            remote_only(browser,url)
