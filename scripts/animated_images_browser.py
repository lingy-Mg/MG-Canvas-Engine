"""Exercise real decoders without touching the system clipboard."""
from pathlib import Path
import base64
import io
import json
import subprocess
import time
import zipfile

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


def wait_media(page, expression):
    # The desktop CSP disallows eval. Hidden windows also have no animation frames to poll.
    deadline = time.monotonic() + 6
    while not page.evaluate(expression):
        if time.monotonic() > deadline:
            raise AssertionError(expression)
        page.wait_for_timeout(25)


def verify_startup_media(context, url, *, file_view=False):
    """A shown ZIP preview must not publish incomplete bytes, open a reader or start playback."""
    gif = base64.b64decode(fixtures()["animatedGif"])
    note = b"startup-file-preview"
    data = {"photo": gif, "text": note, "file": bytes(1100000)}
    assets = {key: {"id": key, "mime": "application/octet-stream", "byteLength": len(raw)}
              for key, raw in data.items()}
    assets["photo"] = {"id": "photo", "mime": "image/gif", "pixelWidth": 80, "pixelHeight": 64}
    items = [
        dict(kind="image", id="gif", assetId="photo", at=dict(x=0, y=0), width=200, height=160, rotation=0),
        dict(kind="attachment", id="note", assetId="text", name="note.txt",
             at=dict(x=250, y=0), width=404, height=440, rotation=0),
        dict(kind="attachment", id="original", assetId="file", name="large.bin",
             at=dict(x=0, y=200), width=220, height=56, rotation=0),
    ]
    doc = dict(schemaVersion=1, id="startup", theme="paper", assets=assets,
               objects={item["id"]: item for item in items}, order=[item["id"] for item in items])
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for key, raw in data.items():
            archive.writestr("assets/" + key + ".bin", raw)
        cut = buffer.tell() - 65536
        archive.writestr("board.json", json.dumps(dict(format="mg-canvas.archive", version=1, document=doc,
                                                      view=dict(center=dict(x=260, y=200), zoom=0.8))),
                         compress_type=zipfile.ZIP_DEFLATED)
    page = context.new_page()
    page.goto(url + "?window=project-open-first-frame")
    meter(page)
    page.evaluate("""([encoded,cut,fileView])=>{
      const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      const files=desktopTestFiles, bridge=window.__TAURI_INTERNALS__, previous=bridge.invoke;
      const text=CanvasRenderingContext2D.prototype.fillText;
      // Hold resource bytes until we see the actual preview camera and window.
      const key="a".repeat(64),prefix="mgcanvas.restore.v1.";
      const saved=[key,"windowPosition","boardView"].map(id=>[prefix+id,localStorage.getItem(prefix+id)]);
      files.cleanup=()=>saved.forEach(([k,v])=>v===null?localStorage.removeItem(k):localStorage.setItem(k,v));
      localStorage.setItem(prefix+"windowPosition",JSON.stringify("local"));
      localStorage.setItem(prefix+"boardView",JSON.stringify(fileView?"file":"local"));
      localStorage.setItem(prefix+key,JSON.stringify({view:{center:{x:325,y:180},zoom:1.15},windowPosition:{x:145,y:70}}));
      const transform=CanvasRenderingContext2D.prototype.setTransform;
      CanvasRenderingContext2D.prototype.setTransform=function(z,b,c,d,x,y){
        if(this.canvas.id==="canvas"&&z===d&&z!==devicePixelRatio&&z>0)
          files.camera=[z/devicePixelRatio,(this.canvas.width/2-x)/z,(this.canvas.height/2-y)/z];
        return transform.apply(this,arguments);
      };
      files.moves=[];
      files.drawn=[];
      CanvasRenderingContext2D.prototype.fillText=function(value,...args){
        files.drawn.push(String(value));return text.call(this,value,...args);
      };
      bridge.invoke=(command,args,options)=>{
        if(command==='desktop_project_data'){
          if(args.startupTail)return Promise.resolve(bytes.slice(cut).buffer);
          return new Promise(resolve=>{files.release=()=>resolve(bytes.slice(0,cut).buffer);});
        }
        if(command==='desktop_placement'&&args.restore)files.moves.push(args.restore.x);
        if(command==='desktop_show_project_recovery'){
          files.preview=files.drawn.length;
          files.first=[files.camera,document.querySelector("#zoom-read").textContent,[...files.moves]];
          return Promise.resolve();
        }
        return previous(command,args,options);
      };
      files.opening=desktopTest(["open",{fileId:"zip",fileName:"startup.mgcanvas",
        firstFrame:true,placementKey:key,restoreLast:true,hasData:true,startupPrefix:cut,tailSave:true}]);
    }""", [base64.b64encode(buffer.getvalue()).decode(), cut, file_view])
    wait_media(page, "!!desktopTestFiles.release && !!desktopTestFiles.preview")
    assert page.evaluate("workspace.inert && desktopTestFiles.bindings.length === 0")
    camera, zoom, moves = page.evaluate("desktopTestFiles.first")
    assert not page.locator("#empty-board-hint").is_visible()
    expected = [0.8, 260, 200] if file_view else [1.15, 325, 180]
    assert zoom == ("80%" if file_view else "115%") and moves[-1] == 145, (zoom, moves)
    assert all(abs(a-b) < 0.001 for a,b in zip(camera, expected, strict=True)), camera
    assert page.evaluate("desktopTestFiles.release();desktopTestFiles.opening")["ok"]
    assert page.evaluate("[desktopTestFiles.camera,desktopTestFiles.moves]") == [camera, moves]
    page.evaluate("desktopTestFiles.cleanup()")
    assert page.evaluate("!workspace.inert && desktopTestFiles.decodes === 0 && imageFrames.length === 0")
    assert page.locator(".animation-toggle").count() == 0
    # Save before the first visible paint, including the source bytes that need no preview.
    saved = project_payload(page.evaluate("desktopTest(['snapshot', {}])")["encoded"])
    assert saved["document"] == doc
    assert {key: base64.b64decode(value) for key, value in saved["assets"].items()} == data
    page.evaluate("desktopTestFiles.show()")
    expect(page.locator(".animation-toggle")).to_have_accessible_name("暂停动图")
    wait_media(page, "imageFrames.length >= 2 && desktopTestFiles.drawn.includes('startup-file-preview')")
    assert page.evaluate("desktopTestFiles.decodes") == 1
    page.close()


def verify_desktop_animation(page, invoke):
    data = fixtures()
    meter(page)
    page.emulate_media(reduced_motion="reduce")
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
    # A reduced-motion workspace shows the poster until autoplay is allowed.
    expect(toggle).to_have_accessible_name("播放动图")
    frozen(page)
    page.emulate_media(reduced_motion="no-preference")
    expect(toggle).to_have_accessible_name("暂停动图")
    playing(page)
    page.locator("#canvas").press("Control+c")
    page.wait_for_function("!!window.originalImage")
    assert page.evaluate("originalImage") == ["image/gif", data["animatedGif"]]
    if not panel.is_visible():
        page.locator("#toggle-mind-properties").click()
    expect(panel).to_be_visible()
    panel.get_by_role("button", name="暂停动图").click()
    expect(toggle).to_have_accessible_name("播放动图")
    frozen(page)
    # Reducing motion must not prevent explicit play or restart commands.
    page.emulate_media(reduced_motion="reduce")
    expect(page.locator("html")).to_have_attribute("data-reduce-motion", "")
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
