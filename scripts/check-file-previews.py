"""Exercise real in-canvas file previews in offline Chrome or under the desktop CSP."""
import argparse
import base64
import io
import json
from pathlib import Path
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import zipfile

from playwright.sync_api import expect, sync_playwright
from animated_images_browser import fixtures, meter
from workspace_browser_controls import confirm_embedded_attachments, professional_context, export_action, history_action

ROOT = Path(__file__).resolve().parents[1]
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS = "http://schemas.openxmlformats.org/"
OUTPUT = ROOT / "dist/qa/file-previews"


def archive(parts):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, value in parts.items():
            z.writestr(name, value)
    return buf.getvalue()


def relations(kind, targets):
    return f'<Relationships xmlns="{NS}package/2006/relationships">' + "".join(
        f'<Relationship Id="rId{i}" Type="{REL}/{kind}" Target="{target}"/>'
        for i, target in enumerate(targets, 1)) + "</Relationships>"


def samples():
    pdf = subprocess.check_output(["node", "--input-type=module", "-e", """
      import {PDFDocument,rgb} from "pdf-lib";
      const doc=await PDFDocument.create();
      for(const [name,r,g,b] of [["01  /  Design",.12,.36,.81],["02  /  Review",.09,.57,.35],["03  /  Delivery",.84,.26,.12]]){
        const p=doc.addPage([400,480]);
        p.drawRectangle({x:0,y:0,width:400,height:480,color:rgb(r,g,b)});
        p.drawText(name,{x:30,y:410,size:32,color:rgb(1,1,1)});
      }
      process.stdout.write(await doc.save());
    """], cwd=ROOT)
    psd = struct.pack(">4sH6xHIIHHIIIH", b"8BPS", 1, 3, 100, 150, 8, 3, 0, 0, 0, 0)
    psd += b"".join(bytes([c]) * 15000 for c in (18, 160, 90))
    word = archive({"word/document.xml": f'<w:document xmlns:w="{NS}wordprocessingml/2006/main"><w:body>'
                    '<w:p><w:r><w:t>一、会议记录</w:t><w:br w:type="page"/><w:t>二、交付计划</w:t></w:r></w:p>'
                    '</w:body></w:document>'})
    excel = archive({
        "xl/workbook.xml": f'<workbook xmlns="{NS}spreadsheetml/2006/main" xmlns:r="{REL}"><sheets>'
                           '<sheet name="任务清单" r:id="rId1"/><sheet name="归档" r:id="rId2"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": relations("worksheet", ["worksheets/a.xml", "worksheets/b.xml"]),
        "xl/worksheets/b.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>已归档</t></is></c></row></sheetData></worksheet>',
        "xl/sharedStrings.xml": "<sst><si><t>项目经理</t></si></sst>",
        "xl/worksheets/a.xml": '<worksheet><sheetData><row r="3"><c r="B3" t="s"><v>0</v></c>'
                               '<c r="C3"><f>1+2</f><v>3</v></c></row></sheetData></worksheet>',
    })
    deck = archive({
        "ppt/presentation.xml": f'<presentation xmlns:r="{REL}"><sldIdLst><sldId r:id="rId2"/>'
                                '<sldId r:id="rId1"/></sldIdLst></presentation>',
        "ppt/_rels/presentation.xml.rels": relations("slide", ["slides/slide1.xml", "slides/slide2.xml"]),
        "ppt/slides/slide1.xml": "<sld><p><t>第二张</t></p></sld>",
        "ppt/slides/slide2.xml": "<sld><p><t>项目说明会</t></p></sld>",
    })
    return pdf, psd, word, excel, deck


def check(page, desktop):
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.add_init_script("""window.drawn = new Set();
      window.panCopies = 0;
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (source, ...rest) {
        if (this.canvas.id === "canvas" && source instanceof OffscreenCanvas) panCopies++;
        if (this.canvas.id === "canvas" && source instanceof HTMLCanvasElement) window.lastPage = source;
        return draw.call(this, source, ...rest);
      };
      const fill = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text,...rest) {
        if (text === "第三层画板") window.leafFont = this.font;
        drawn.add(String(text)); return fill.call(this,text,...rest);
      };""")
    if desktop:
        csp = json.loads((ROOT / "src-tauri/tauri.conf.json").read_bytes())["app"]["security"]["csp"]
        origin = "http://127.0.0.1:45199/"

        def serve(route):
            path = route.request.url.removeprefix(origin)
            if path not in ("index.html", "brand-icon.png", "app/style.css", "app/main.js", "app/design-preview.js", "app/handwriting.js", "app/fineline.js", "app/manuscript.js"):
                return route.abort()
            route.fulfill(path=ROOT / "dist/desktop" / path, headers={"Content-Security-Policy": csp})
        page.route("**/*", serve)
        page.goto(origin + "index.html")
    else:
        name = subprocess.check_output(["node", "--input-type=module", "-e",
            "import {previewFile} from './scripts/release.mjs'; console.log(previewFile)"], cwd=ROOT, text=True).strip()
        page.goto((ROOT / "dist" / name).as_uri())
    # Playwright's wait_for_function uses eval, which the production desktop CSP blocks.
    def wait(expression, arg=None):
        deadline = time.monotonic() + 10
        while not page.evaluate(expression, arg):
            if time.monotonic() > deadline:
                raise AssertionError((expression, arg, errors))
            page.wait_for_timeout(50)

    wait("() => typeof window.mgCanvasTools?.callTool === 'function'")
    status, canvas = page.locator("#status"), page.locator("#canvas")

    def load(data):
        page.locator("#project-picker").set_input_files({"name": "文件预览.mgcanvas", "buffer": data,
                                                        "mimeType": "application/octet-stream"})
        expect(status).to_contain_text("项目已打开")

    def export_with_attachments():
        with page.expect_download() as download:
            export_action(page, "project-export").click()
            confirm_embedded_attachments(page)
        return download.value.path().read_bytes()

    load(json.dumps({"format": "mg-canvas.project", "version": 3, "id": "file-qa", "objects": []}).encode())
    pdf, psd, word, excel, deck = samples()

    def state():
        return page.evaluate("async()=> (await mgCanvasTools.callTool('canvas_read',{detail:'full'})).structuredContent")

    def drop(name, data):
        canvas.evaluate("""(c,[name,b64])=>{
          drawn.clear();
          const dt = new DataTransfer(), b = c.getBoundingClientRect();
          dt.items.add(new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],name));
          c.dispatchEvent(new DragEvent('drop',{clientX:b.x+225,clientY:b.y+90,dataTransfer:dt,bubbles:true,cancelable:true}));
        }""", [name, base64.b64encode(data).decode()])
        expect(status).to_contain_text("已添加附件")
        obj = state()["objects"][0]["object"]
        assert obj["name"] == name and obj["kind"] == "attachment"

    def at(x, y):
        s = state()
        item, view = s["objects"][0]["object"], s["viewport"]
        return {k: (item["at"][k]+d)*view["zoom"]+view["offset"][k] for d, k in [(x, "x"), (y, "y")]}

    def color(red, green, blue):
        wait("""([p,expected])=>{
          const c=document.querySelector('#canvas'),r=c.width/c.clientWidth;
          const pixel=c.getContext('2d').getImageData(p.x*r,p.y*r,1,1).data;
          return expected.every((v,i)=>Math.abs(pixel[i]-v)<6);
        }""", [at(196, 235), [red, green, blue]])

    def undo():
        history_action(page, "undo")
        assert not state()["objects"]

    drop("三页方案.PDF", pdf)
    color(31, 92, 207)
    def media():
        return page.evaluate("async()=> (await mgCanvasTools.callTool('canvas_media', {})).structuredContent.entries")
    first = media()[0]
    assert first["state"] == "ready" and first["page"] == 1 and first["pageCount"] == 3, first
    before = state()
    width = before["objects"][0]["object"]["width"]
    canvas.hover(position=at(width - 68, 27))
    expect(canvas).to_have_attribute("title", "下一页")
    canvas.click(position=at(width - 68, 27))
    color(23, 145, 89)
    assert media()[0]["page"] == 2
    canvas.click(position=at(width - 144, 27))
    color(31, 92, 207)
    assert media()[0]["page"] == 1
    canvas.hover(position=at(150, 230))
    page.mouse.wheel(0, 3000)
    color(214, 66, 31)
    assert media()[0]["page"] == 3
    assert state()["viewport"] == before["viewport"] and state()["revision"] == before["revision"]
    # The selected attachment leaves the viewport during a cached pan. Its page
    # must be released before the pan stops, even if the selection stays active.
    workers = []
    page.on("worker", lambda worker: workers.append(worker))
    page.wait_for_timeout(200)
    assert len(page.workers) == 1
    pan = """async (c,steps)=>{
        const box=c.getBoundingClientRect();
        window.panCopies=0;
        for(const count of steps){
          for(let i=0;i<Math.abs(count);i++){
            c.dispatchEvent(new WheelEvent("wheel",{clientX:box.x+40,clientY:box.y+60,
              deltaX:Math.sign(count)*45,bubbles:true,cancelable:true}));
            await new Promise(requestAnimationFrame);
          }
        }
        return [panCopies,lastPage.width,lastPage.height];
    }"""
    copies, w, h = canvas.evaluate(pan, [32])
    assert copies >= 20 and w == h == 0, (copies, w, h)
    page.wait_for_timeout(250)
    assert not page.workers and not workers
    # Passing through the file again should not reopen it until motion stops.
    canvas.evaluate(pan, [-32, 32])
    page.wait_for_timeout(250)
    assert not page.workers and not workers
    canvas.evaluate(pan, [-32])
    color(214, 66, 31)
    assert len(workers) == len(page.workers) == 1
    assert state()["viewport"] == before["viewport"]
    # New attachments round up to grid units. Aim at the actual scroll track and resize grip.
    pdf_frame = state()["objects"][0]["object"]
    pdf_width, pdf_height = pdf_frame["width"], pdf_frame["height"]
    canvas.hover(position=at(pdf_width - 13, 406))
    page.mouse.down()
    canvas.hover(position=at(pdf_width - 13, 75))
    page.mouse.up()
    color(31, 92, 207)
    assert state()["revision"] == before["revision"]
    # Emulated touch scrolling uses the same screen-to-world conversion and doesn't move the file.
    session = page.context.new_cdp_session(page)
    bounds = canvas.bounding_box()
    for kind, y in [("touchStart", 445), ("touchMove", 60), ("touchEnd", None)]:
        points = [] if y is None else [{key: v+bounds[key] for key, v in at(160, y).items()}]
        session.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
    session.detach()
    color(23, 145, 89)
    assert state()["viewport"] == before["viewport"] and state()["revision"] == before["revision"]
    canvas.hover(position=at(150, 210))
    page.mouse.wheel(0, -3000)
    color(31, 92, 207)
    with page.expect_download() as download:
        canvas.click(position=at(pdf_width - 27, 27))
    assert download.value.path().read_bytes() == pdf
    undo()
    history_action(page, "redo")
    color(31, 92, 207)
    load(export_with_attachments())
    color(31, 92, 207)
    canvas.click(position=at(100, 30))
    canvas.hover(position=at(pdf_width, pdf_height / 2))
    page.mouse.down()
    canvas.hover(position=at(pdf_width + 60, pdf_height / 2))
    page.mouse.up()
    assert state()["objects"][0]["object"]["width"] > 450
    color(31, 92, 207)
    canvas.press("Delete")
    assert not state()["objects"]
    for name, data, rgb in [("画板.ai", pdf, (31, 92, 207)), ("合成图.psd", psd, (18, 160, 90))]:
        drop(name, data)
        color(*rgb)
        undo()
    for name, data, label in [("会议.docx", word, "一、会议记录"), ("汇报.pptx", deck, "项目说明会"),
                              ("项目.xlsx", excel, "项目经理"), ("工时.csv", "姓名,工时\n小明,8".encode(), "小明"),
                              ("分列.tsv", "名字\t工时\n小林\t6".encode(), "小林"),
                              ("大纲.txt", "年底总结".encode(), "年底总结"),
                              ("损坏.pdf", b"%PDF-1.7\ntruncated", "无法预览此文件，可下载原件"),
                              ("旧款.ai", b"%!PS-Adobe-3.0", "无法预览，请用 AI 另存为 PDF 兼容文件")]:
        drop(name, data)
        wait("label=>drawn.has(label)", label)
        if name.endswith(".xlsx"):
            before = state()
            y = before["objects"][0]["object"]["height"] - 22
            canvas.hover(position=at(210, y))
            expect(canvas).to_have_attribute("title", "归档")
            canvas.click(position=at(210, y))
            wait("()=>drawn.has('已归档')")
            assert media()[0]["page"] == 2
            canvas.click(position=at(70, y))
            assert media()[0]["page"] == 1
            assert state()["revision"] == before["revision"]
        if name.endswith(".docx"):
            canvas.hover(position=at(150, 230))
            page.mouse.wheel(0, 2500)
            wait("()=>drawn.has('二、交付计划')")
        if name.endswith(".pdf"):
            with page.expect_download() as download:
                canvas.click(position=at(pdf_width - 27, 27))
            assert download.value.path().read_bytes() == data
        undo()
    # Embed an editable JSON board in another, then use the exported ZIP as a third attachment.
    # Deliberately reuse object and board IDs across layers.
    def board_bytes(objects, assets=(), theme="paper"):
        return json.dumps({"format": "mg-canvas.project", "version": 3, "id": "file-qa",
                           "theme": theme, "objects": objects, "assets": list(assets)}, ensure_ascii=False).encode()

    leaf = board_bytes([{"kind": "shape", "id": "nested", "at": {"x": -70, "y": 50}, "label": "第三层画板",
                         "width": 320, "height": 180, "fill": "#185abc"}], theme="sketch")
    embedded = board_bytes([{"kind": "attachment", "id": "nested", "at": {"x": 250, "y": -300},
                             "name": "明细.MGCANVAS", "assetId": "original", "width": 528, "height": 374}],
                           [{"id": "original", "mime": "application/octet-stream", "byteLength": len(leaf),
                             "base64": base64.b64encode(leaf).decode()}])
    drop("分区.mgcanvas", embedded)
    wait("()=>drawn.has('第三层画板')")
    assert "MG Notes" in page.evaluate("window.leafFont")
    package = export_with_attachments()
    assert package.startswith(b"PK")
    undo()
    drop("总图.mgcanvas", package)
    wait("()=>drawn.has('第三层画板')")
    color(24, 90, 188)
    entry = media()[0]
    assert entry["previewFormat"] == "mgcanvas" and entry["state"] == "ready", entry
    before = state()
    assert len(before["objects"]) == 1
    canvas.hover(position=at(501, 27))
    expect(canvas).to_have_attribute("title", "下载附件")
    canvas.hover(position=at(428, 27))
    expect(canvas).to_have_attribute("title", "只读预览")
    canvas.click(position=at(428, 27))
    viewer = page.locator("dialog.project-viewer")
    surface, title = viewer.locator("canvas"), viewer.locator("strong")
    expect(viewer).to_be_visible()
    expect(title).to_have_text("总图.mgcanvas")
    expect(viewer.locator("select")).to_be_visible()
    surface.hover()
    page.mouse.down()
    page.mouse.move(790, 480, steps=6)
    page.mouse.up()
    expect(title).to_have_text("总图.mgcanvas")
    surface.click()
    expect(title).to_have_text("分区.mgcanvas")
    expect(viewer.locator("select")).to_be_visible()
    zoom = viewer.locator("output")
    expect(zoom).not_to_have_text("—")
    initial_zoom = zoom.text_content()
    surface.press("+")
    expect(zoom).not_to_have_text(initial_zoom)
    parent_zoom = zoom.text_content()
    viewer.locator("select").select_option(label="明细.MGCANVAS")
    expect(title).to_have_text("明细.MGCANVAS")
    expect(viewer.locator("[role=status]")).to_be_empty()
    expect(viewer.locator("select")).to_be_hidden()
    surface.dblclick()
    for key in ["Delete", "Control+z", "Control+v", "F4", "ArrowRight"]:
        surface.press(key)
    surface.evaluate("""c=>{
        const dt=new DataTransfer();
        dt.items.add(new File(['other'],'nested.txt'));
        if(c.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true})))throw Error('drop escaped');
    }""")
    surface.press("Escape")
    expect(title).to_have_text("分区.mgcanvas")
    expect(zoom).to_have_text(parent_zoom)
    surface.press("Escape")
    expect(title).to_have_text("总图.mgcanvas")
    expect(viewer.locator("select")).to_be_visible()
    surface.tap()
    expect(title).to_have_text("分区.mgcanvas")
    viewer.get_by_role("button", name="返回上一级").click()
    expect(title).to_have_text("总图.mgcanvas")
    viewer.get_by_role("button", name="关闭", exact=True).click()
    expect(viewer).to_have_count(0)
    after = state()
    for key in ["revision", "objects", "viewport"]:
        assert before[key] == after[key], key
    with page.expect_download() as original:
        canvas.click(position=at(501, 27))
    assert original.value.path().read_bytes() == package
    saved = export_with_attachments()
    page.evaluate("drawn.clear()")
    load(saved)
    wait("()=>drawn.has('第三层画板')")
    canvas.dblclick(position=at(224, 155))
    expect(title).to_have_text("总图.mgcanvas")
    surface.press("Escape")
    expect(viewer).to_have_count(0)
    load(board_bytes([]))
    drop("无法读取.mgcanvas", b"not a board")
    wait("()=>drawn.has('无法预览此文件，可下载原件')")
    canvas.click(position=at(428, 27))
    expect(viewer.locator("[role=status]")).to_have_text("无法预览此画板")
    surface.press("Escape")
    expect(viewer).to_have_count(0)
    undo()
    # Reopen the actual skill output. File metadata and a static PNG cannot prove decoding.
    examples = ROOT / "skills/mg-canvas-diagrams/examples"
    with TemporaryDirectory() as folder:
        work = Path(folder)
        (work / "demo.gif").write_bytes(base64.b64decode(fixtures()["animatedGif"]))
        (work / "清单.csv").write_text("材料,状态\n动图验收,已就绪", encoding="utf-8")
        board = work / "materials.mgcanvas"
        subprocess.run([sys.executable, "-B", "-X", "utf8", str(examples / "mgcanvas.py"), "--repo", str(ROOT),
                        "new", str(board), "--ops", str(examples / "media-ops.json")], cwd=work, check=True, capture_output=True)
        meter(page)
        load(board.read_bytes())
        wait("async()=> (await mgCanvasTools.callTool('canvas_read',{})).structuredContent.board.objectCount===3")
        page.evaluate("async()=>mgCanvasTools.callTool('canvas_view',{action:'fit'})")
        toggle = page.locator(".animation-toggle")
        # This context requests reduced motion. Verify manual playback still decodes frames.
        expect(toggle).to_be_visible()
        expect(toggle).to_have_accessible_name("播放动图")
        assert next(e for e in media() if e["id"] == "demo")["state"] == "paused"
        toggle.click()
        wait("()=>imageFrames.includes(1) && drawn.has('动图验收')")
        entries = {item["id"]: item for item in media()}
        assert entries["demo"]["state"] == "playing" and entries["demo"]["frameCount"] > 1
        assert entries["notes"]["state"] == "ready"
        toggle.click()
        assert next(e for e in media() if e["id"] == "demo")["state"] == "paused"
        toggle.click()
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--desktop", action="store_true")
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        try:
            tab = professional_context(browser, viewport={"width": 1500, "height": 950}, accept_downloads=True,
                                   reduced_motion="reduce", has_touch=True).new_page()
            check(tab, args.desktop)
        except Exception:
            OUTPUT.mkdir(parents=True, exist_ok=True)
            tab.screenshot(path=OUTPUT / "failure.png")
            print(tab.evaluate("[...drawn].slice(-25)"))
            raise
        finally:
            browser.close()
    print("File previews, nested read-only boards, scrolling, disposal, undo, download and reopening verified.")
