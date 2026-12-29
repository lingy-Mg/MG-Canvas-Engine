"""Exercise the editor's clipboard handler without using the host clipboard."""

import base64
import json
import math
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import confirm_embedded_attachments, export_action, history_action, open_menu_group, professional_context
from project_test_utils import project_payload
from animated_images_browser import fixtures, verify_animated_clipboard


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas"
HOOK = r"""(() => {
  window.qaWrites = 0;
  async function receive(item) {
    if (window.qaRejectWrite) throw new Error('clipboard write rejected');
    const blobs = await Promise.all(item.types.map(type=>item.getType(type)));
    if (window.qaRejectImages && item.types.includes('image/png')) throw Error('images not supported');
    const data = Object.fromEntries(item.types.map((type,i)=>[type,blobs[i]]));
    window.qaBlobs = data;
    if (data['image/png']) window.qaPng = data['image/png'];
    if (data['image/svg+xml']) window.qaSvg = await data['image/svg+xml'].text();
    if (data['text/plain']) window.qaClipboardText = await data['text/plain'].text();
    if (data['text/html']) window.qaClipboardHtml = await data['text/html'].text();
    return {types:item.types, text:window.qaClipboardText, html:window.qaClipboardHtml};
  }
  Object.defineProperty(navigator, 'clipboard', {value: {
    async writeText(text) {window.qaClipboardText = text;},
    write(items) {
      if (items.length!==1) throw Error("Expected a single ClipboardItem");
      window.qaWrites++;
      return window.qaWrite=receive(items[0]);
    }
  }});
  const listen = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function(type, handler, options) {
    if (type === 'copy' && this.id === 'canvas') {
      window.qaCopy = async () => {
        const start=performance.now(), count=qaWrites;
        const clipboardData = new DataTransfer();
        handler.call(this, {target:this, isTrusted:true, cancelable:true, clipboardData, preventDefault() {}});
        const sync=performance.now()-start;
        if (qaWrites>count) {
          const result=await qaWrite;
          return {...result, sync, total:performance.now()-start, writes:qaWrites-count};
        }
        return {text:clipboardData.getData('text/plain'), html:clipboardData.getData('text/html')};
      };
    }
    if (type === 'cut' && this.id === 'canvas') {
      window.qaCut = () => handler.call(this, {target:this, isTrusted:true, cancelable:true,
        clipboardData:new DataTransfer(), preventDefault() {}});
    }
    if (type === 'paste' && this.id === 'canvas') {
      window.qaPaste = ({plain, html, markdown, image, mime, files=[], target, trusted=true}) => {
        let handled = false;
        const file = image && new File([Uint8Array.from(atob(image), ch=>ch.charCodeAt(0))], 'paste', {type:mime});
        handler.call(this, {
          target: target ? document.querySelector(target) : this,
          isTrusted: trusted, cancelable: true, defaultPrevented: false,
          clipboardData: {items: file ? [{kind:'file', type:mime, getAsFile:()=>file}] : [],
            files: files.map(({name, data}) => new File([Uint8Array.from(atob(data), ch=>ch.charCodeAt(0))], name)),
            types: ['text/plain', ...(html === undefined ? [] : ['text/html']), ...(markdown === undefined ? [] : ['text/markdown'])],
            getData(format) {
              if (format === 'text/plain') return plain;
              if (format === 'text/html') return html;
              if (format === 'text/markdown') return markdown;
              throw new Error('Unexpected clipboard format');
            }},
          preventDefault() {handled = true;}, stopPropagation() {},
        });
        return handled;
      };
      EventTarget.prototype.addEventListener = listen;
    }
    return listen.call(this, type, handler, options);
  };
  window.qaHoldImage = () => {
    const decode = window.createImageBitmap;
    window.createImageBitmap = (...args) => {
      window.createImageBitmap = decode;
      return new Promise(resolve => {
        window.qaResumeImage = () => {
          const decoded = decode(...args);
          resolve(decoded);
          return decoded.then(() => {});
        };
      });
    };
  };
})();"""


def verify_selection_images(page):
    seed = {"format": "mg-canvas.project", "version": 3, "id": "selection-images", "objects": [
        {"id": label, "kind": "shape", "at": {"x": x, "y": 0}, "width": 110, "height": 60, "label": label}
        for x, label in [(0, "start"), (180, "excluded"), (360, "finish")]
    ]}
    page.locator("#project-picker").set_input_files({
        "name": "选区.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(seed).encode(),
    })
    status, canvas = page.locator("#status"), page.locator("#canvas")
    expect(status).to_contain_text("项目已打开")

    def read():
        return page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent")

    def click(x, y=30, **kwargs):
        v = read()["viewport"]
        canvas.click(position={k: v["offset"][k] + n*v["zoom"] for k, n in (("x", x), ("y", y))}, **kwargs)

    def command(name):
        click(55, button="right")
        open_menu_group(page, "复制与导出")
        page.get_by_role("menuitem", name=name, exact=True).click()

    click(55)
    click(415, modifiers=["Shift"])
    before = read()
    formats = {"text/plain", "text/html", "image/png", "image/svg+xml"}
    count = page.evaluate("qaWrites")
    canvas.press("Control+c")
    assert page.evaluate("qaWrites") == count + 1
    assert set(page.evaluate("qaWrite.then(result=>result.types)")) == formats
    copied = page.evaluate("qaCopy()")
    assert copied["writes"] == 1 and set(copied["types"]) == formats
    assert "start" in copied["text"] and "finish" in copied["text"] and "excluded" not in copied["text"]
    assert "data-mgcanvas-clipboard" in copied["html"] and "excluded" not in copied["html"]
    assert page.evaluate("qaSvg.includes('finish') && !qaSvg.includes('excluded')")
    assert page.evaluate("async()=>{const im=await createImageBitmap(qaPng);return [im.width,im.height]}") == [518, 108]
    assert page.evaluate("qaPaste", {"plain": copied["text"], "html": copied["html"],
                                     "image": "YWJj", "mime": "image/png"})
    expect(status).to_contain_text("已粘贴画布对象")
    assert read()["board"]["objectCount"] == 5
    history_action(page, "undo")
    click(55)
    click(415, modifiers=["Shift"])
    before = read()
    command("复制为 PNG")
    expect(status).to_contain_text("已将选区复制为 PNG")
    expect(canvas).to_be_focused()
    assert page.evaluate("""async () => {
        const png = await createImageBitmap(qaPng);
        const ctx = new OffscreenCanvas(png.width,png.height).getContext('2d');
        ctx.drawImage(png,0,0);
        const pixel = (x,y) => ctx.getImageData(x,y,1,1).data.join();
        return [png.width,png.height,pixel(259,54)===pixel(2,2),pixel(40,40)!==pixel(2,2)];
    }""") == [518, 108, True, True]
    command("复制为 SVG")
    expect(status).to_contain_text("已将选区复制为 SVG")
    svg = page.evaluate("qaSvg")
    assert svg == page.evaluate("qaClipboardText")
    assert "start</tspan>" in svg and "finish</tspan>" in svg and "excluded" not in svg
    assert page.evaluate("""() => {
      const doc = new DOMParser().parseFromString(qaSvg,'image/svg+xml');
      return [doc.rootElement?.getAttribute('width'),doc.querySelectorAll('text').length];
    }""") == ["518", 2]
    with page.expect_download() as result:
        command("导出为 SVG…")
    assert result.value.path().read_text(encoding="utf-8") == svg
    command("导出为 PNG…")
    expect(page.locator("#png-export-title")).to_have_text("导出选区为 PNG")
    page.locator("#png-export-scale").select_option("2")
    expect(page.locator("#png-export-size")).to_have_text("1036 × 216 像素")
    with page.expect_download() as result:
        page.locator("#png-export-submit").click()
    data = result.value.path().read_bytes()
    assert [int.from_bytes(data[i:i+4], "big") for i in (16, 20)] == [1036, 216]
    after = read()
    for key in ("selection", "revision", "viewport"):
        assert after[key] == before[key]
    page.evaluate("window.qaRejectWrite = true")
    command("复制为 PNG")
    expect(status).to_contain_text("复制选区失败")
    page.evaluate("window.qaRejectWrite = false")
    # Right-clicking a selected topic must keep the other object in a mixed selection.
    page.locator("#project-picker").set_input_files(FIXTURE)
    expect(status).to_contain_text("项目已打开")
    click(140, 148)
    click(60, -80, modifiers=["Shift"])
    mixed = read()["selection"]
    click(60, -80, button="right")
    open_menu_group(page, "复制与导出")
    page.get_by_role("menuitem", name="复制为 SVG", exact=True).click()
    page.wait_for_function("qaSvg.includes('会议室预约')")
    assert read()["selection"] == mixed
    svg = page.evaluate("qaSvg")
    assert "预约管理" not in svg and "门口屏幕" not in svg and "data:image/" in svg
    assert page.evaluate("""async () => {
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qaSvg);
      await img.decode();
      const ctx = new OffscreenCanvas(img.width,img.height).getContext('2d');
      ctx.drawImage(img,0,0);
      const pixel = (x,y) => ctx.getImageData(x,y,1,1).data.join();
      return pixel(img.width-80,img.height-60) !== pixel(0,0);
    }""")
    # A slow image copy must not replace a more recent selection.
    page.evaluate("() => {qaHoldImage(); window.delayedCopy=qaCopy().catch(()=>null);}")
    page.wait_for_function("typeof qaResumeImage==='function'")
    click(-140, -102)
    newer = page.evaluate("qaCopy()")
    assert newer["text"] == "提交预约"
    page.evaluate("async()=>{await qaResumeImage(); await delayedCopy; delete window.qaResumeImage;}")
    assert page.evaluate("qaClipboardText") == newer["text"]
    print("Selection PNG/SVG clipboard and downloads verified.")

    seed["objects"] = [
        {"id": f"node-{i}", "kind": "shape", "at": {"x": (i%30)*340, "y": (i//30)*360},
         "width": 140, "height": 74, "label": f"任务 {i}"} for i in range(600)
    ]
    page.locator("#project-picker").set_input_files({
        "name": "大选区.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(seed).encode(),
    })
    expect(status).to_contain_text("项目已打开")
    canvas.press("Control+a")
    first = page.evaluate("qaCopy()")
    assert set(first["types"]) == formats and first["writes"] == 1
    page.evaluate("window.firstPng=qaPng")
    repeat = page.evaluate("qaCopy()")
    assert repeat["writes"] == 1 and page.evaluate("firstPng===qaPng")
    w, h = page.evaluate("async()=>{const im=await createImageBitmap(qaPng);return [im.width,im.height]}")
    assert w*h <= 4194304 and max(w,h) <= 4096
    assert page.evaluate("qaSvg.includes('任务 599') && qaSvg.includes('width=\"10048\"')")
    print(f"600 objects, PNG {w}x{h}, copy handler {first['sync']:.1f} ms, "
          f"formats ready {first['total']:.1f} ms, repeat {repeat['total']:.1f} ms.")
    # Simulate an immediate Ctrl+V before the clipboard supplies the new preview.
    assert page.evaluate("""async () => {
        const done = qaCopy();
        const handled = qaPaste({plain:'old clipboard'});
        await done;
        return handled;
    }""")
    assert read()["board"]["objectCount"] == 1200
    history_action(page, "undo")
    canvas.press("Control+a")
    page.evaluate("""() => {
      window.qaRejectImages=true;
      qaCopy().catch(()=>{});
    }""")
    expect(status).to_contain_text("已复制对象和文字，图片不可用")
    page.evaluate("window.qaRejectImages=false")
    assert "data-mgcanvas-clipboard" in page.evaluate("qaClipboardHtml")


def verify_large_pictures(page, drop, paste, state):
    canvas, status = page.locator("#canvas"), page.locator("#status")
    prompt = page.get_by_role("dialog", name="继续添加到这张画板？")

    def open_project(data):
        page.locator("#project-picker").set_input_files({
            "name": "大图.mgcanvas", "mimeType": "application/octet-stream", "buffer": data,
        })
        expect(status).to_contain_text("项目已打开")
        canvas.focus()

    def blank(key):
        open_project(json.dumps({"format": "mg-canvas.project", "version": 3, "id": key, "objects": []}).encode())
        assert state()["board"]["id"] == key

    blank("large-imports")
    bitmap = page.evaluate("""() => {
      const c = document.createElement("canvas");
      c.width = 5000; c.height = 5000;
      return c.toDataURL().split(",")[1];
    }""")
    pictures = [{"name": "small.png", "data": fixtures()["png"]}, {"name": "large.png", "data": bitmap}]
    assert paste("", files=pictures)
    expect(prompt).to_contain_text("2400 万像素")
    prompt.get_by_role("button", name="取消").click()
    expect(prompt).to_have_count(0)
    assert not state()["canUndo"] and not state()["board"]["objectCount"]

    with TemporaryDirectory() as folder:
        path = Path(folder) / "large.svg"
        path.write_bytes(b'<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"/>' + b" " * (8 * 1024 * 1024))
        drop("", [str(path)])
        expect(prompt).to_contain_text("8 MiB")
        prompt.get_by_role("button", name="继续添加").click()
        expect(status).to_contain_text("图片已嵌入")
        assert state()["board"]["objectCount"] == 1

    canvas.focus()
    assert paste("", files=pictures)
    expect(status).to_contain_text("已添加 2 个文件")
    assert state()["board"]["objectCount"] == 3
    history_action(page, "undo")
    assert state()["board"]["objectCount"] == 1
    with page.expect_download() as downloaded:
        export_action(page, "project-export").click()
    archive = downloaded.value.path().read_bytes()
    assert project_payload(archive)["largeAssets"]
    open_project(archive)
    assert paste("", image=bitmap, mime="image/png")
    expect(status).to_contain_text("图片已嵌入")
    assert state()["board"]["objectCount"] == 2

    blank("other-imports")
    assert paste("", image=bitmap, mime="image/png")
    expect(prompt).to_contain_text("2400 万像素")
    page.keyboard.press("Escape")
    expect(prompt).to_have_count(0)
    assert not state()["canUndo"]

    with TemporaryDirectory() as folder:
        path = Path(folder) / "combined.bin"
        with path.open("wb") as target:
            target.truncate(49 * 1024 * 1024)
        drop("", [str(path)])
        expect(prompt).to_contain_text("合计将超过 48 MiB")
        prompt.get_by_role("button", name="继续添加").click()
        expect(status).to_contain_text("已添加附件")
    canvas.focus()
    assert paste("", image=bitmap, mime="image/png")
    expect(status).to_contain_text("图片已嵌入")
    assert state()["board"]["objectCount"] == 2
    print("Large images verified drag, paste, batch cancellation, undo, cumulative limits and per-board consent.")


def verify(page):
    versioned = subprocess.check_output(["node", "--input-type=module", "-e",
        "import {previewFile} from './scripts/release.mjs'; console.log(previewFile)"], cwd=ROOT, text=True).strip()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(HOOK)
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto((ROOT / "dist" / versioned).as_uri())
    page.wait_for_function("typeof window.mgCanvasTools?.callTool === 'function'")
    verify_selection_images(page)
    page.locator("#project-picker").set_input_files(FIXTURE)
    status = page.locator("#status")
    expect(status).to_contain_text("项目已打开")

    def state():
        return page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read',{detail:'full',limit:10})).structuredContent")

    def paste(plain, **options):
        return page.evaluate("qaPaste", {"plain": plain, **options})

    def world(view, screen):
        return {axis: math.floor((screen[axis] - view["offset"][axis]) / view["zoom"] + .5) for axis in ("x", "y")}

    def new_item():
        return next(row["object"] for row in state()["objects"] if row["id"] not in ids)

    def undo():
        history_action(page, "undo")
        assert {row["id"] for row in state()["objects"]} == ids
        canvas.focus()

    before = state()
    ids = {row["id"] for row in before["objects"]}
    view = before["viewport"]
    canvas = page.locator("#canvas")
    canvas.click(position={"x": 30, "y": 150}, button="right")
    page.get_by_role("menuitem", name="复制整张画布为 Markdown", exact=True).click()
    expect(status).to_contain_text("已复制整张画布为 Markdown")
    expect(canvas).to_be_focused()
    copied = page.evaluate("qaClipboardText")
    assert copied.startswith(f"# {FIXTURE.stem}\n")
    assert "### 会议室预约" in copied and "- 提交预约 → 审核" in copied
    assert "触摸验收：审核 → 显示预约待连接" in copied
    assert "- 图片 1（" in copied and "base64," not in copied
    assert state()["revision"] == before["revision"]
    page.evaluate("""() => { const input=document.createElement('textarea'); input.id='clipboard-test-focus';
      document.body.append(input); input.focus(); }""")
    assert not paste("仍由输入框处理", target="#clipboard-test-focus")
    assert not state()["canUndo"]
    canvas.focus()
    # Drop and paste the same filename as plain text. The drop uses its own
    # coordinates and must never import a file or reuse the paste transaction.
    client = page.context.new_cdp_session(page)
    bounds = canvas.bounding_box()
    x, y = round(bounds["x"] + 248), round(bounds["y"] + 180)
    same = "开发记录2.md"

    def drop(text, files=None):
        data = {"items": [{"mimeType": "text/plain", "data": text}], "dragOperationsMask": 1}
        if files:
            data["files"] = files
        for kind in ("dragEnter", "dragOver", "drop"):
            client.send("Input.dispatchDragEvent", {"type": kind, "x": x, "y": y, "data": data})

    drop(same)
    expect(status).to_contain_text("已拖入文字")
    dragged = new_item()
    assert dragged["label"] == same and dragged["content"]["kind"] == "sticky"
    assert dragged["at"] == world(view, {"x": x - bounds["x"], "y": y - bounds["y"]})
    assert paste(same)
    expect(status).to_contain_text("已粘贴便签")
    assert len({row["id"] for row in state()["objects"] if row["object"].get("label") == same}) == 2
    history_action(page, "undo")
    assert new_item() == dragged
    undo()
    drop("  \r\n ")
    assert not state()["canUndo"]
    drop("x" * 12001)
    expect(status).to_contain_text("文字过长")
    assert not state()["canUndo"]
    drop(same, [str(ROOT / "app/brand-icon.png"), str(ROOT / "LICENSE")])
    expect(status).to_contain_text("已添加 2 个文件")
    assert sorted(row["object"]["kind"] for row in state()["objects"] if row["id"] not in ids) == ["attachment", "image"]
    undo()
    # A copied file, a rich text selection and an internal canvas fragment can
    # all carry HTML. Only actual files enter the drag-and-drop import pipeline.
    def transfer(files, via_paste):
        if via_paste:
            assert paste("文件名后备文字", html="<b>富文本</b>", files=[
                {"name": name, "data": base64.b64encode(data.encode()).decode()} for name, data in files.items()
            ])
        else:
            paths = []
            for name, data in files.items():
                path = Path(temp) / name
                path.write_bytes(data.encode())
                paths.append(str(path))
            drop("文件名后备文字", paths)

    with TemporaryDirectory() as temp:
        notes = {"记录.md": "\ufeff# 标题\r\n[原件](记录.pdf)", "记录.pdf": "sample", "摘要.MARKDOWN": "第二份"}
        html = "<h1>静态内容</h1><script>document.querySelector('h1').textContent='已运行'</script>"
        heading = page.frame_locator("iframe.web-view").locator("h1")
        for via_paste in (False, True):
            transfer(notes, via_paste)
            expect(status).to_contain_text("2 份 Markdown 文档 · 1 个关联文件")
            cards = [row["object"] for row in state()["objects"] if row["id"] not in ids]
            assert [card["label"] for card in cards] == ["# 标题\n[原件](记录.pdf)", "第二份"]
            assert all(card["content"]["kind"] == "markdown" for card in cards)
            assert cards[0]["content"]["media"][0]["path"] == "记录.pdf"
            undo()
            transfer({"单页.HTM": html}, via_paste)
            expect(heading).to_have_text("静态内容" if via_paste else "已运行")
            assert new_item()["web"] == {"kind": "html", "path": "单页.HTM"}
            if via_paste:
                toggle = page.locator(".web-bar button").last
                expect(toggle).to_have_text("加载网页")
                toggle.click()
                expect(heading).to_have_text("已运行")
                toggle.click()
            undo()
            transfer({"index.html": '<link rel="stylesheet" href="main.css">' + html,
                      "main.css": "h1{color:rgb(11, 22, 33)}", "README.md": "说明"}, via_paste)
            expect(heading).to_have_css("color", "rgb(11, 22, 33)")
            site = new_item()["web"]
            assert site["kind"] == "project" and site["entry"] == "index.html"
            assert {f["path"] for f in site["files"]} == {"index.html", "main.css", "README.md"}
            undo()
            expect(page.locator("iframe.web-view")).to_have_count(0)
            history_action(page, "redo")
            expect(heading).to_have_text("静态内容" if via_paste else "已运行")
            undo()
    file_menu = page.locator("#desktop-file").bounding_box()
    page.mouse.move(file_menu["x"] + file_menu["width"]/2, file_menu["y"] + file_menu["height"]/2)
    view = state()["viewport"]
    assert not paste("untrusted", trusted=False)
    assert paste("短")
    expect(status).to_contain_text("已粘贴便签")
    short = new_item()
    assert short["content"] == {"kind": "sticky", "fontSize": 19} and short["label"] == "短"
    assert (short["width"], short["height"]) == (176, 110)
    copied = page.evaluate("qaCopy()")
    assert copied["text"] == "短" and 'data-mgcanvas-clipboard=' in copied["html"]
    page.evaluate("() => { window.qaRejectWrite = true; qaCut(); }")
    expect(status).to_contain_text("剪贴板写入失败")
    assert new_item() == short
    page.evaluate("() => { window.qaRejectWrite = false; qaCut(); }")
    expect(status).to_contain_text("已剪切所选对象")
    assert page.evaluate("[qaClipboardText,qaClipboardHtml]") == [copied["text"], copied["html"]]
    assert {row["id"] for row in state()["objects"]} == ids
    history_action(page, "undo")
    assert new_item() == short
    undo()

    xmind_text = "- 中心主题\n  - 分支一\n    - 细分\n  - 分支二"
    xmind_html = ("<html><body><div xmind-vk-document-fragment-id=\"1796359271460-8914\"><ul>"
                  "<li><p>中心主题</p><ul><li><p>分支一</p><ul><li><p>细分 &amp; 说明<br>第二行</p></li></ul></li>"
                  "<li><p>分支二 &lt;示例&gt;</p></li><li><p></p><ul><li><p>空主题的子项</p></li></ul></li>"
                  "</ul></li></ul></div></body></html>")
    assert paste(xmind_text, html=xmind_html.replace("xmind-vk-document-fragment-id", "data-id"))
    assert new_item()["label"] == xmind_text
    undo()
    assert paste(xmind_text, html=xmind_html)
    expect(status).to_contain_text("已粘贴 XMind 脑图")
    imported = new_item()
    topics = imported["topics"]
    root = topics[imported["rootId"]]
    first, second, blank = (topics[key] for key in root["childIds"])
    assert (root["text"], first["text"], second["text"]) == ("中心主题", "分支一", "分支二 <示例>")
    assert topics[first["childIds"][0]]["text"] == "细分 & 说明\n第二行"
    assert blank["text"] == "" and topics[blank["childIds"][0]]["text"] == "空主题的子项"
    assert paste(xmind_text, html=xmind_html)
    expect(status).to_contain_text("已粘贴 XMind 子主题")
    appended = new_item()
    assert appended["id"] == imported["id"] and len(appended["topics"]) == 12
    appended_root = appended["topics"][appended["rootId"]]
    assert appended_root["childIds"][:3] == root["childIds"]
    assert appended["topics"][appended_root["childIds"][3]]["text"] == "中心主题"
    history_action(page, "undo")
    assert new_item() == imported
    undo()
    widest = "会议计划与后续安排" * 3
    exact = f"  # 中文\n\n  {widest}  \n"
    assert paste(exact.replace("\n", "\r\n"))
    expect(status).to_contain_text("已粘贴便签")
    item = new_item()
    assert item["content"]["kind"] == "sticky" and item["label"] == exact
    size, width = item["content"]["fontSize"], item["width"]
    assert 220 < width < 638 and width % 22 == 0
    padding = min(width * .14, max(12, size * .9))
    assert item["height"] == math.ceil((4 * size * 1.5 + 2 * padding) / 22) * 22
    assert item["at"] == world(view, {"x": view["width"] / 2, "y": view["height"] / 2})

    canvas.press("Shift+F10")
    page.locator("#arrange-menu").get_by_role("menuitem", name="设为无底色", exact=True).click()
    expect(status).to_contain_text("已设为无底色")
    expect(canvas).to_be_focused()
    converted = new_item()
    assert converted == dict(item, fill="transparent", strokeWidth=0)
    canvas.press("Shift+F10")
    page.locator("#arrange-menu").get_by_role("menuitem", name="恢复浅黄纸色", exact=True).click()
    expect(status).to_contain_text("已恢复浅黄纸色")
    restored = new_item()
    assert restored == item
    history_action(page, "undo")
    assert new_item() == converted
    history_action(page, "undo")
    assert new_item() == item
    undo()

    long = "开头\n" + "这一行很长" * 40 + "\n结尾"
    assert paste(long)
    wrapped = new_item()
    assert wrapped["label"] == long and wrapped["width"] == 638 and wrapped["height"] > item["height"]
    assert wrapped["height"] % 22 == 0
    undo()

    table = "| 功能 | 函数 |\n|---|---|\n| 绝对值 | `abs(x)` |\n| 四舍五入 | `round(x)` `round(x,n)` |"
    escaped = "\\\n".join("\\" + line.replace("`", "\\`") for line in table.splitlines())
    for plain in (table.replace("\n", "\r\n"), escaped):
        assert paste(plain)
        document = new_item()
        assert document["content"]["kind"] == "markdown" and document["label"] == table, document
        canvas.press("F2")
        rich = page.get_by_role("textbox", name="Markdown 文档内容", exact=True)
        expect(rich.locator(".cm-atomic-table th")).to_have_text(["功能", "函数"])
        expect(rich.locator(".cm-atomic-table td")).to_have_count(4)
        rich.press("Escape")
        undo()

    bounds = canvas.bounding_box()
    page.mouse.move(bounds["x"] + 85, bounds["y"] + 128)
    source = '{"order":90071992547409931,"items":[{"name":"钢笔","qty":2},{"name":"墨水","qty":1}]}'
    pretty = json.dumps(json.loads(source), ensure_ascii=False, indent=2)
    assert paste(source)
    document = new_item()
    assert document["content"]["kind"] == "markdown" and document["label"] == f"\x60\x60\x60json\n{pretty}\n\x60\x60\x60"
    views = page.get_by_role("group", name="JSON 视图", exact=True)
    expect(views.get_by_role("button", name="格式化")).to_have_attribute("aria-pressed", "true")
    views.get_by_role("button", name="树形").click()
    branches = page.locator(".json-branch")
    expect(branches).to_have_count(4)
    branches.nth(1).click()
    expect(branches).to_have_count(2)
    folded = new_item()
    assert folded["height"] < document["height"]
    page.locator(".canvas-code-copies .code-copy").click()
    expect(status).to_contain_text("已复制代码")
    assert page.evaluate("qaClipboardText") == pretty
    views.get_by_role("button", name="表格", exact=True).click()
    expect(branches).to_have_count(0)
    table_view = new_item()
    assert table_view["id"] == document["id"] and table_view["label"].endswith(pretty + "\n\x60\x60\x60")
    history_action(page, "undo")
    expect(branches.nth(1)).to_have_attribute("aria-expanded", "false")
    assert new_item() == folded
    history_action(page, "redo")
    expect(views.get_by_role("button", name="表格", exact=True)).to_have_attribute("aria-pressed", "true")
    canvas.press("F2")
    rich = page.get_by_role("textbox", name="Markdown 文档内容", exact=True)
    expect(rich).to_be_focused()
    expect(views).to_have_count(0)
    rich.press("Escape")
    assert new_item() == table_view
    views.get_by_role("button", name="格式化").click()
    assert new_item() == document
    for _ in range(4):
        history_action(page, "undo")
    undo()
    assert paste('{"missing":}')
    assert new_item()["content"]["kind"] == "sticky" and new_item()["label"] == '{"missing":}'
    undo()

    first_code = '  print("中文")  \n\n    缩进'
    second_code = "\tkeep `literal`\n\n"
    markdown = f"# Markdown 标题\n```python\n{first_code}\n```\n~~~text\n{second_code}\n~~~\n正文中有 `行内代码`"
    bounds = canvas.bounding_box()
    page.mouse.move(bounds["x"] + 35, bounds["y"] + 90)
    assert paste("剪贴板纯文本备份", markdown=markdown)
    document = new_item()
    assert document["content"]["kind"] == "markdown" and document["label"] == markdown
    canvas_copies = page.locator(".canvas-code-copies").get_by_role("button", name="复制代码", exact=True)
    expect(canvas_copies).to_have_count(2)
    if page.locator("#mind-quick-panel").is_visible():
        page.locator("#toggle-mind-properties").click()
    before_copy = state()
    canvas_copies.first.click()
    expect(status).to_contain_text("已复制代码")
    expect(canvas_copies.first).to_have_attribute("title", "已复制")
    assert page.evaluate("qaClipboardText") == first_code
    canvas_copies.last.press("Enter")
    expect(canvas_copies.last).to_have_attribute("title", "已复制")
    assert page.evaluate("qaClipboardText") == second_code
    assert state()["revision"] == before_copy["revision"]
    assert new_item() == document

    canvas.press("F2")
    rich = page.get_by_role("textbox", name="Markdown 文档内容", exact=True)
    expect(rich).to_be_focused()
    expect(canvas_copies).to_have_count(0)
    editor_copies = rich.get_by_role("button", name="复制代码", exact=True)
    expect(editor_copies).to_have_count(2)
    panels = rich.locator(".mg-code-start")
    for panel, button in zip(panels.all(), editor_copies.all(), strict=True):
        block, control = panel.bounding_box(), button.bounding_box()
        assert control["y"] > block["y"] and control["y"] + control["height"] < block["y"] + block["height"]
        assert control["x"] + control["width"] < block["x"] + block["width"]
        assert panel.evaluate("el=>parseFloat(getComputedStyle(el).paddingRight)>=el.querySelector('.code-copy').offsetWidth")
    page.get_by_role("button", name="Markdown 源文", exact=True).click()
    expect(editor_copies).to_have_count(0)
    raw = page.get_by_role("textbox", name="Markdown 源文", exact=True)
    draft_code = "    draft()  \n\n    more()"
    raw.fill(markdown.replace(first_code, draft_code))
    page.get_by_role("button", name="排版视图", exact=True).click()
    rich.press("Control+a")
    selection = page.evaluate("getSelection().toString()")
    editor_copies.first.click()
    expect(editor_copies.first).to_have_attribute("title", "已复制")
    expect(rich).to_be_focused()
    assert page.evaluate("getSelection().toString()") == selection
    assert page.evaluate("qaClipboardText") == draft_code
    assert state()["revision"] == before_copy["revision"]
    rich.press("Escape")
    expect(canvas_copies).to_have_count(2)
    assert new_item()["label"] == markdown.replace(first_code, draft_code)
    history_action(page, "undo")
    assert new_item() == document
    undo()
    assert paste("x" * 12001)
    expect(status).to_contain_text("文字过长")
    assert not state()["canUndo"]

    fixture = json.loads(FIXTURE.read_bytes())
    encoded = fixture["assets"]["asset-1"]
    source = fixture["document"]
    fragment = {"format": fixture["format"], "version": 1, "assets": {"asset-1": encoded},
                "document": source | {"order": ["qa-picture"], "objects": {"qa-picture": source["objects"]["qa-picture"]}}}
    assert paste("MG-CANVAS-CLIPBOARD/1\r\n" + json.dumps(fragment))
    expect(status).to_contain_text("已粘贴画布对象")
    copied = new_item()
    assert copied["kind"] == "image"
    assert (copied["width"], copied["height"]) == (source["objects"]["qa-picture"]["width"], source["objects"]["qa-picture"]["height"])
    image_contents = page.evaluate("qaCopy()")
    def original_bytes(mime):
        return page.evaluate("""async mime=>{
            const data=qaBlobs[mime]??qaBlobs["web "+mime];
            return btoa(String.fromCharCode(...new Uint8Array(await data.arrayBuffer())));
        }""", mime)

    # The object is 112 × 70 on the canvas, the asset is 8 × 5.
    assert original_bytes("image/png") == encoded
    assert "image/svg+xml" not in image_contents["types"]
    canvas.press("Shift+F10")
    page.get_by_role("menuitem",name="复制原图").click()
    page.evaluate("qaWrite")
    assert original_bytes("image/png") == encoded
    assert "图片" in image_contents["text"] and "MG-CANVAS-CLIPBOARD" not in image_contents["text"]
    undo()
    assert paste(image_contents["text"], html=image_contents["html"], image="PHN2Zy8+", mime="image/svg+xml")
    expect(status).to_contain_text("已粘贴画布对象")
    pasted = new_item()
    assert pasted["id"] != copied["id"]
    assert pasted == copied | {"id": pasted["id"], "at": pasted["at"], "assetId": pasted["assetId"]}
    with page.expect_download() as downloaded:
        export_action(page, "project-export").click()
    assert project_payload(downloaded.value.path().read_bytes())["assets"][pasted["assetId"]] == encoded
    undo()
    originals = fixtures()
    for mime, name in [("image/jpeg","jpeg"), ("image/gif","animatedGif"), ("image/webp","animatedWebp")]:
        assert paste("", image=originals[name], mime=mime)
        expect(status).to_contain_text("图片已嵌入")
        result = page.evaluate("qaCopy()")
        assert "image/png" not in result["types"] and "image/svg+xml" not in result["types"]
        assert original_bytes(mime) == originals[name]
        undo()
    bounds = canvas.bounding_box()
    # The editor can pan to reveal text alongside the property panel.
    view = state()["viewport"]
    page.mouse.move(bounds["x"] + 358, bounds["y"] + 224)
    assert paste("不要建立第二对象", image=encoded, mime="image/png")
    expect(status).to_contain_text("图片已嵌入")
    item = new_item()
    assert state()["board"]["objectCount"] == len(ids) + 1 and item["kind"] == "image"
    assert item["at"] == world(view, {"x": 358, "y": 224}), (item["at"], view)
    assert (item["width"], item["height"]) == (8, 5)
    with page.expect_download() as downloaded:
        export_action(page, "project-export").click()
    assert project_payload(downloaded.value.path().read_bytes())["assets"][item["assetId"]] == encoded
    undo()
    assert paste("must not import fallback", image="PHN2Zy8+", mime="image/svg+xml")
    expect(status).to_contain_text("导入失败")
    assert not state()["canUndo"] and not paste("")

    screenshot = page.evaluate("""() => {
      const bitmap = document.createElement('canvas');
      bitmap.width = 1920;
      bitmap.height = 1080;
      return bitmap.toDataURL('image/png').split(',')[1];
    }""")
    assert paste("", files=[{"name": "screenshot.png", "data": screenshot}, {"name": "icon.png", "data": encoded}])
    expect(status).to_contain_text("已添加 2 个文件")
    large, small = (row["object"] for row in state()["objects"] if row["id"] not in ids)
    assert large["kind"] == small["kind"] == "image"
    assert (large["width"], large["height"]) == (1920, 1080)
    assert (small["width"], small["height"]) == (8, 5)
    assert small["at"]["y"] > large["at"]["y"] + large["height"]
    undo()

    binary = bytes([0, 255, 31, 27, 10, 126]) + b"file payload"
    attachments = [{"name": "现场记录.dat", "data": base64.b64encode(binary).decode()}, {"name": "空文件.txt", "data": ""}]
    assert paste("剪贴板后备文字", files=attachments)
    expect(status).to_contain_text("已添加 2 个文件")
    page.locator("#fit").click()
    items = [row["object"] for row in state()["objects"] if row["id"] not in ids]
    assert [item["name"] for item in items] == [file["name"] for file in attachments]
    assert all(item["kind"] == "attachment" for item in items)
    undo()
    assert paste("", files=attachments)
    expect(status).to_contain_text("已添加 2 个文件")
    with page.expect_download() as downloaded:
        export_action(page, "project-export").click()
        confirm_embedded_attachments(page)
    archive = downloaded.value.path().read_bytes()
    assert archive.startswith(b"PK\x03\x04")
    package = project_payload(archive)
    page.locator("#project-picker").set_input_files({"name": "附件工程.mgcanvas", "mimeType": "application/zip", "buffer": archive})
    expect(status).to_contain_text("项目已打开")
    page.locator("#fit").click()
    attachment = next(item for item in package["document"]["objects"].values() if item.get("name") == attachments[0]["name"])
    view = state()["viewport"]
    arrow = {"x": attachment["at"]["x"] + attachment["width"] - 27, "y": attachment["at"]["y"] + attachment["height"]/2}
    position = {axis: point*view["zoom"] + view["offset"][axis] for axis, point in arrow.items()}
    canvas.hover(position=position)
    expect(canvas).to_have_css("cursor", "pointer")
    with page.expect_download(timeout=8000) as downloaded:
        canvas.click(position=position)
    assert downloaded.value.suggested_filename == attachments[0]["name"]
    assert downloaded.value.path().read_bytes() == binary
    page.locator("#project-picker").set_input_files(FIXTURE)
    expect(status).to_contain_text("项目已打开")
    canvas.focus()

    page.evaluate("qaHoldImage()")
    assert paste("", image=encoded, mime="image/png")
    page.wait_for_function("typeof window.qaResumeImage === 'function'")
    assert "IMPORTING" in state()["blockingReasons"]
    empty = {"format": "mg-canvas.project", "version": 1, "assets": {},
             "document": {"schemaVersion": 1, "id": "new-generation", "theme": "paper", "order": [], "objects": {}, "assets": {}}}
    payload = b" " * (256 * 1024) + json.dumps(empty).encode()
    with page.expect_event("worker", timeout=12000):
        page.locator("#project-picker").set_input_files({"name": "other.mgcanvas", "mimeType": "application/json",
                                                         "buffer": payload})
    expect(status).to_contain_text("项目已打开")
    adopted = state()
    assert adopted["board"]["id"] == "new-generation", adopted
    assert "IMPORTING" not in adopted["blockingReasons"], adopted
    page.evaluate("qaResumeImage()")
    assert "IMPORTING" not in state()["blockingReasons"]
    assert state()["board"]["id"] == "new-generation" and state()["board"]["objectCount"] == 0
    verify_animated_clipboard(page, paste, state)
    verify_large_pictures(page, drop, paste, state)
    client.detach()
    assert not errors, errors
    print("React clipboard verified XMind hierarchy, four-format selection copy, plain text, images, attachments, ZIP reopening, undo and generation isolation.")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        try:
            with professional_context(browser, accept_downloads=True) as context:
                verify(context.new_page())
        finally:
            browser.close()
