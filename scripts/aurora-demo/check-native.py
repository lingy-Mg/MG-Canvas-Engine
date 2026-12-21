"""Exercise the actual board, native component events and transient frames. Requires npm run build."""
import base64
from pathlib import Path
import runpy
import sys
from playwright.sync_api import sync_playwright,expect

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/"dist/qa/native-launch"
OUT.mkdir(exist_ok=True,parents=True)
PROJECT=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT/"docs/fixtures/Native-Launch.mgcanvas"
serve=runpy.run_path(str(ROOT/"scripts/check-interactions-browser.py"))["serve"]

def check(page):
    errors=[]
    page.on("pageerror",lambda err: errors.append(str(err)))
    def read(name="canvas_read",**args):
        data=page.evaluate("([n,p])=>mgCanvasTools.callTool(n,p)",[name,args])["structuredContent"]
        assert data["ok"],str(data)[:180]
        return data
    def status():
        return read(detail="status")
    def face(id):
        return page.locator('.mc-widget[data-id="'+id+'"]')
    def shot(name):
        page.screenshot(path=OUT/(name+".png"))
    page.locator("#project-picker").set_input_files(PROJECT)
    button=face("run").locator(".mc-action")
    expect(button).to_have_text("启动发射")
    seek=face("seek").locator("input")
    reset=face("reset").locator(".mc-action")
    def scrub(value):
        seek.evaluate("(el,val)=>{el.value=val;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}",value)
        page.wait_for_function("()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))")
    shot("ready")
    assert not read("canvas_media")["entries"]
    before=status()["revision"]
    scrub(9)
    expect(button).to_have_text("继续")
    reset.click()
    expect(button).to_have_text("启动发射")
    assert status()["revision"]==before
    button.click()
    try:
        page.wait_for_function("()=>Number(document.querySelector('.mc-widget[data-id=seek] input').value)>0.2",timeout=4500)
    except Exception:
        shot("error")
        print(errors[:3],page.locator("#status").inner_text()[:450],flush=True)
        raise
    expect(page.locator("dialog[open]")).to_have_count(0)
    for t in [3.5,7,12,17,23,31,36,41,48]:
        scrub(t)
        shot("frame-"+str(t))
        print(t,face("fuelA").inner_text(),face("fuelB").inner_text(),flush=True)
        if t==23:
            image=read("canvas_snapshot",maxEdge=1600)
            (OUT/"live.png").write_bytes(base64.b64decode(image["base64"]))
            page.locator("#file-history > summary").click()
            with page.expect_download() as exported:
                page.locator("#project-export").click()
            exported.value.save_as(OUT/"during.mgcanvas")
    assert status()["revision"]==before
    assert face("fuelA").locator("progress").evaluate("e=>e.value")==12
    expect(button).to_have_text("重新播放")
    reset.click()
    expect(button).to_have_text("启动发射")
    assert status()["revision"]==before
    face("speed").locator("select").select_option("4")
    face("scenario").locator("select").select_option("低燃料返航")
    button.click()
    expect(button).to_have_text("暂停")
    scrub(38)
    shot("reserve")
    scrub(48)
    assert face("fuelA").locator("progress").evaluate("e=>e.value")==2
    face("scenario").locator("select").select_option("遥测中断")
    scrub(22)
    shot("signal")
    page.keyboard.press("Escape")
    expect(button).to_have_text("启动发射")
    assert not errors,errors[:3]
    # Start a clean workbench so local autosave cannot replace the exported project.
    page=page.context.browser.new_page(viewport={"width":1460,"height":910})
    page.on("pageerror",lambda err: errors.append(str(err)))
    page.goto(url)
    button=face("run").locator(".mc-action")
    seek=face("seek").locator("input")
    reset=face("reset").locator(".mc-action")
    page.locator("#project-picker").set_input_files(OUT/"during.mgcanvas")
    expect(face("scenario").locator("select")).to_have_value("标准任务")
    expect(seek).to_have_value("0")
    assert face("fuelA").locator("progress").evaluate("e=>e.value")==100
    face("speed").locator("select").select_option("4")
    face("loop").locator("input").check()
    scrub(47.5)
    button.click()
    page.wait_for_function("()=>Number(document.querySelector('.mc-widget[data-id=seek] input').value)<5",timeout=3000)
    expect(button).to_have_text("暂停")
    button.click()
    expect(button).to_have_text("继续")
    reset.click()
    assert not errors,errors[:3]

with serve() as url,sync_playwright() as pw:
    chrome=pw.chromium.launch(channel="chrome",headless=True)
    page=chrome.new_page(viewport={"width":1460,"height":910})
    page.goto(url)
    check(page)
    chrome.close()
