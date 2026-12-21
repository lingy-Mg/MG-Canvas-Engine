"""Browser checks and native board media rendered from the same local flight scene."""
import base64
import io
import runpy
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "dist" / "qa" / "aurora"


def check(browser, path):
    page = browser.new_page(viewport={"width": 1366, "height": 768})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(path.as_uri())
    page.wait_for_selector("#run:has-text('启动发射')", timeout=5000)
    def jump(seconds):
        page.locator("#seek").evaluate("(e,t)=>{e.value=t;e.dispatchEvent(new Event('input'))}", seconds)
    def save(name):
        page.screenshot(path=OUT / (name+".png"),animations="disabled")
    save("ready")
    for t in [3.5, 6.45, 9.8, 16.9, 23.5, 34.5, 38.3, 44.5, 48]:
        jump(t)
        save("flight-"+str(t))
    assert page.locator("#phase").inner_text()=="全部回收"
    assert page.locator("#peak").inner_text()=="16.20 km"
    page.locator("#reset").click()
    page.locator("#speed button").last.click()
    page.locator("#run").click()
    page.wait_for_function("Number(document.querySelector('#seek').value)>1")
    page.locator("#run").click()
    assert "暂停" in page.locator("#phase").inner_text()
    jump(16.5)
    assert page.locator("#pip").is_visible()
    page.locator("#pip").click()
    expect(page.locator("#link")).to_contain_text("一级")
    page.locator("#night").click()
    page.locator("#lens").click()
    page.locator("#sound").click()
    page.locator("#scenario").select_option("reserve")
    assert page.locator("#fuel0").inner_text()=="83.0%"
    jump(37)
    assert "偏低" in page.locator("#alert").inner_text()
    save("night")
    page.locator("#scenario").select_option("outage")
    jump(22)
    assert page.locator("#vel").inner_text()=="—"
    jump(25)
    assert page.locator("#vel").inner_text()=="0"
    page.locator("#logs").click()
    with page.expect_download() as export:
        page.locator("#download").click()
    assert "遥测中断" in export.value.path().read_text(encoding="utf-8-sig")
    page.locator("#entries button").last.click()
    page.locator("#run").click()
    page.wait_for_selector("#run:has-text('重新发射')", timeout=3500)
    page.locator("#reset").click()
    page.locator("#scenario").select_option("standard")
    page.locator("#lens").click()
    page.locator("#night").click()
    page.locator("#sound").click()
    page.locator("#loop").click()
    jump(47.5)
    page.locator("#run").click()
    page.wait_for_function("Number(document.querySelector('#seek').value)<5")
    page.locator("#loop").click()
    page.locator("#reset").click()
    page.locator("#run").click()
    page.wait_for_selector("#run:has-text('重新发射')", timeout=22000)
    assert page.locator("#fuel0").inner_text()=="12.0%"
    assert page.locator("#fuel1").inner_text()=="15.0%"
    page.locator("#reset").click()
    page.locator('#speed button[data-id="1"]').click()
    page.locator("#run").click()
    seek=page.locator("#seek").bounding_box()
    page.mouse.move(seek["x"]+8,seek["y"]+10)
    page.mouse.down()
    page.mouse.move(seek["x"]+seek["width"]*.65,seek["y"]+10,steps=5)
    page.mouse.up()
    expect(page.locator("#run")).to_have_text("暂停演示")
    assert 29<float(page.locator("#seek").input_value())<34
    page.locator("#reset").click()
    for w,h in [(1280,720),(1024,670),(390,844),(1920,1080)]:
        page.set_viewport_size({"width": w,"height":h})
        page.wait_for_function("innerWidth>=document.body.scrollWidth")
        save("viewport-"+str(w))
    page.close()
    assert not errors, errors
    print("Verified controls, both return paths, timing, camera, scenarios, log, CSV, 4 sizes.", flush=True)


def media(browser):
    page = browser.new_page()
    page.goto((OUT / "frames.html").as_uri())
    for name,start,end,stride,hold in [
        ("all",0,48,0.25,85),("launch",4.5,10,.1,95),
        ("split",14.4,19.9,.1,100),("land",35.5,40.8,.1,110),("chute",41,48,.125,110)
    ]:
        frames=[]
        for k in range(round((end-start)/stride)+1):
            encoded=page.evaluate("t=>window.snapshotAt(t)",start+k*stride)
            with Image.open(io.BytesIO(base64.b64decode(encoded))) as image:
                frames.append(image.convert("RGB"))
        out=OUT/(name+".webp")
        times=[hold]*len(frames)
        times[-1]=1250
        frames[0].save(out, save_all=True, append_images=frames[1:], duration=times, loop=0, quality=71, method=2)
        assert out.stat().st_size<8388608, out
        print(name,len(frames),out.stat().st_size,flush=True)
    page.close()


def board(browser):
    serve=runpy.run_path(str(ROOT/"scripts/check-interactions-browser.py"))["serve"]
    with serve() as url:
        page=browser.new_page(viewport={"width":1440,"height":900})
        page.set_default_timeout(10000)
        errors=[]
        page.on("pageerror",lambda error:errors.append(str(error)))
        page.goto(url)
        page.locator("#project-picker").set_input_files(OUT/"凌霄一号.mgcanvas")
        picker=page.locator('.mc-widget[data-id="clip"] select')
        expect(picker).to_have_value("全程回放")

        def read(name,**params):
            reply=page.evaluate("([n,p])=>mgCanvasTools.callTool(n,p)",[name,params])["structuredContent"]
            assert reply["ok"],str(reply)[:260]
            return reply

        def state():
            d=read("canvas_read",detail="full",ids=["title","data"])
            return {o["id"]:o["object"] for o in d["objects"]}

        page.wait_for_function("typeof window.mgCanvasTools==='object'")
        page.screenshot(path=OUT/"board.png")
        clips=["点火升空","两级分离","一级着陆","二级开伞着陆","全程回放"]
        for clip in clips:
            picker.select_option(clip)
            page.locator('.mc-widget[data-id="show"] .mc-action').click()
            page.get_by_role("button",name="确认应用").click()
            expect(page.locator("dialog.mi-panel[open]")).to_have_count(0)
            doc=state()
            assert doc["title"]["text"]==clip,doc["title"]
            print(clip,doc["data"]["cells"][1][1]["text"],flush=True)
            if clip=="两级分离":
                page.screenshot(path=OUT/"board-split.png")
        media=read("canvas_media")["entries"]
        assert len(media)==5 and all(f["animated"] and f["state"]=="playing" for f in media)
        print("Five animated clips playing")
        page.keyboard.press("Control+z")
        assert state()["title"]["text"]==clips[-2]
        assert not errors,errors
        page.close()


with sync_playwright() as pw:
    chrome=pw.chromium.launch(channel="chrome",headless=True)
    if "--board" in sys.argv:
        board(chrome)
    elif "--media" in sys.argv:
        media(chrome)
    else:
        check(chrome,Path(sys.argv[1]).resolve() if len(sys.argv)>1 else OUT/"凌霄一号.html")
    chrome.close()
