"""Exercise real decoders without touching the system clipboard."""
from pathlib import Path
import json
import subprocess

from playwright.sync_api import expect
from project_test_utils import project_payload


ROOT = Path(__file__).resolve().parents[1]


def fixtures():
    return json.loads(subprocess.check_output(["node", "--input-type=module", "-e",
        "import * as images from './tests/fixtures/images.ts'; console.log(JSON.stringify(images))"], cwd=ROOT))


def meter(page):
    page.evaluate("""() => {
        const decode=ImageDecoder.prototype.decode;
        window.imageFrames=[];
        ImageDecoder.prototype.decode=function(options){
          imageFrames.push(options.frameIndex);
          return decode.call(this,options);
        };
    }""")


def frozen(page):
    before = page.evaluate("imageFrames.length")
    page.wait_for_timeout(420)
    assert page.evaluate("imageFrames.length") == before


def playing(page):
    page.wait_for_function("n => imageFrames.length >= n+2", arg=page.evaluate("imageFrames.length"), timeout=4000)


def verify_animated_clipboard(page, paste, state):
    data = fixtures()
    canvas = page.locator("#canvas")
    canvas.focus()
    canvas.hover(position={"x": 360, "y": 230})
    meter(page)
    assert paste("", image=data["animatedGif"], mime="image/gif")
    toggle = page.locator(".animation-toggle")
    expect(toggle).to_have_accessible_name("暂停动图")
    revision = state()["revision"]
    playing(page)
    # Check actual canvas pixels, including the partial redraw path.
    page.evaluate("""() => {
      window.sampleImage=()=>{
        const c=document.getElementById("canvas"),rect=c.getBoundingClientRect();
        const b=document.querySelector(".animation-toggle").getBoundingClientRect();
        return c.getContext("2d").getImageData((b.left-rect.left+32)*c.width/rect.width,
          (b.top-rect.top+12)*c.height/rect.height,1,1).data[0];
      };
    }""")
    page.wait_for_function("sampleImage() > 245", timeout=3000)
    page.wait_for_function("sampleImage() < 10", timeout=3000)
    # The 80 × 64 image keeps a small corner icon and a larger clickable area.
    expect(toggle).to_have_css("width", "13px")
    button = toggle.bounding_box()
    page.mouse.click(button["x"] + button["width"]/2 + 10, button["y"] + button["height"]/2)
    expect(toggle).to_have_accessible_name("播放动图")
    page.locator("#zoom-out").click()
    expect(toggle).to_have_css("width", "12px")
    page.locator("#zoom-out").click()
    expect(toggle).to_have_count(0)
    for _ in range(3):
        page.locator("#zoom-in").click()
    expect(toggle).to_have_css("width", "16px")
    expect(toggle).to_have_accessible_name("播放动图")
    page.locator("#zoom-out").click()
    page.evaluate("dispatchEvent(new Event('blur'));dispatchEvent(new Event('focus'))")
    frozen(page)
    toggle.click()
    playing(page)
    page.evaluate("dispatchEvent(new Event('blur'))")
    frozen(page)
    page.evaluate("dispatchEvent(new Event('focus'))")
    playing(page)
    page.evaluate("""Object.defineProperty(document,'hidden',{value:true, configurable:true});
        document.dispatchEvent(new Event('visibilitychange'))""")
    frozen(page)
    page.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))")
    playing(page)
    assert state()["revision"] == revision
    rect = canvas.bounding_box()
    page.mouse.move(rect["x"] + 770, rect["y"] + 320)
    page.mouse.down(button="middle")
    page.mouse.move(rect["x"] + 30, rect["y"] + 320, steps=4)
    page.mouse.up(button="middle")
    expect(toggle).to_have_count(0)
    frozen(page)
    page.locator("#fit").click()
    playing(page)
    canvas.press("Control+z")
    expect(toggle).to_have_count(0)
    frozen(page)
    canvas.press("Control+Shift+z")
    playing(page)
    canvas.press("Control+z")
    expect(toggle).to_have_count(0)
    for name, mime in [("animatedWebp", "image/webp"), ("animatedAvif", "image/avif")]:
        canvas.focus()
        assert paste("", image=data["png"], mime="image/png",
                     html=f'<img src="data:{mime};base64,{data[name]}">')
        playing(page)
        assert state()["board"]["objectCount"] == 1
        canvas.press("Control+z")
        page.wait_for_function("() => !document.querySelector('.animation-toggle')")
        assert state()["board"]["objectCount"] == 0
    frozen(page)


def verify_desktop_animation(page, invoke):
    data = fixtures()
    meter(page)
    page.evaluate("""data => {
      const bridge=window.__TAURI_INTERNALS__,invoke=bridge.invoke;
      bridge.invoke=(cmd,args,options)=>{
        if(cmd!=="desktop_copy_image")return invoke(cmd,args,options);
        window.originalImage=[options.headers["x-mgcanvas-format"],btoa(String.fromCharCode(...new Uint8Array(args)))];
        return Promise.resolve();
      };
      window.copied=[{types:['image/png','image/gif'], async getType(type){
        const bytes=Uint8Array.from(atob(type==='image/gif'?data.animatedGif:data.png), c=>c.charCodeAt(0));
        return new Blob([bytes],{type});
      }}];
    }""", data)
    page.locator("#canvas").focus()
    nav = page.get_by_role("navigation", name="主菜单")
    nav.get_by_text("编辑", exact=True).click()
    nav.locator('[data-workbench-command="paste"]').click()
    panel = page.locator("#mind-quick-panel")
    toggle = page.locator(".animation-toggle")
    expect(toggle).to_have_accessible_name("暂停动图")
    page.locator("#canvas").press("Control+c")
    page.wait_for_function("!!window.originalImage")
    assert page.evaluate("originalImage") == ["image/gif", data["animatedGif"]]
    panel.get_by_role("button", name="暂停动图").click()
    expect(toggle).to_have_accessible_name("播放动图")
    frozen(page)
    toggle.click()
    expect(panel.get_by_role("button", name="暂停动图")).to_be_visible()
    playing(page)
    page.evaluate("window.__MGCANVAS_MINIMIZED__=true;dispatchEvent(new Event('mgcanvas-window-visibility'))")
    frozen(page)
    page.evaluate("window.__MGCANVAS_MINIMIZED__=false;dispatchEvent(new Event('mgcanvas-window-visibility'))")
    playing(page)
    toggle.click()
    page.evaluate("imageFrames.length=0")
    panel.get_by_role("button", name="从头播放").click()
    playing(page)
    assert page.evaluate("imageFrames[0]") == 0
    board = project_payload(invoke("snapshot")["encoded"])
    assert data["animatedGif"] in board["assets"].values()
