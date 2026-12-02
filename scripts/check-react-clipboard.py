"""Exercise the editor's clipboard handler without using the host clipboard."""

import base64
import json
import math
from pathlib import Path
import subprocess

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_header_disclosure
from project_test_utils import project_payload


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas"
HOOK = r"""(() => {
  Object.defineProperty(navigator, 'clipboard', {value: {
    async writeText(text) {window.qaClipboardText = text;}
  }});
  const listen = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function(type, handler, options) {
    if (type === 'paste' && this.id === 'canvas') {
      window.qaPaste = ({plain, markdown, image, mime, files=[], target, trusted=true}) => {
        let handled = false;
        const file = image && new File([Uint8Array.from(atob(image), ch=>ch.charCodeAt(0))], 'paste', {type:mime});
        handler.call(this, {
          target: target ? document.querySelector(target) : this,
          isTrusted: trusted, cancelable: true, defaultPrevented: false,
          clipboardData: {items: file ? [{kind:'file', type:mime, getAsFile:()=>file}] : [],
            files: files.map(({name, data}) => new File([Uint8Array.from(atob(data), ch=>ch.charCodeAt(0))], name)),
            types: markdown === undefined ? ['text/plain'] : ['text/plain', 'text/markdown'],
            getData(format) {
              if (format === 'text/plain') return plain;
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


def verify(page):
    versioned = subprocess.check_output(["node", "--input-type=module", "-e",
        "import {previewFile} from './scripts/release.mjs'; console.log(previewFile)"], cwd=ROOT, text=True).strip()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(HOOK)
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto((ROOT / "dist" / versioned).as_uri())
    page.wait_for_function("typeof window.mgCanvasTools?.callTool === 'function'")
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
        page.locator("#undo").click()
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
    file_menu = page.locator("#file-history > summary").bounding_box()
    page.mouse.move(file_menu["x"] + file_menu["width"]/2, file_menu["y"] + file_menu["height"]/2)
    view = state()["viewport"]
    assert not paste("untrusted", trusted=False)
    assert paste("短")
    expect(status).to_contain_text("已粘贴便签")
    short = new_item()
    assert short["content"] == {"kind": "sticky", "fontSize": 19} and short["label"] == "短"
    assert (short["width"], short["height"]) == (160, 96)
    undo()
    widest = "会议计划与后续安排" * 3
    exact = f"  # 中文\n\n  {widest}  \n"
    assert paste(exact.replace("\n", "\r\n"))
    expect(status).to_contain_text("已粘贴便签")
    item = new_item()
    assert item["content"]["kind"] == "sticky" and item["label"] == exact
    size, width = item["content"]["fontSize"], item["width"]
    assert 216 < width < 640
    padding = min(width * .14, max(12, size * .9))
    assert item["height"] == math.ceil(4 * size * 1.5 + 2 * padding)
    assert item["at"] == world(view, {"x": view["width"] / 2, "y": view["height"] / 2})

    canvas.press("Shift+F10")
    page.get_by_role("menuitem", name="转换为独立文字", exact=True).click()
    expect(status).to_contain_text("已转换为独立文字")
    expect(canvas).to_be_focused()
    converted = new_item()
    assert converted["kind"] == "text" and converted["text"] == exact
    assert (converted["id"], converted["at"]) == (item["id"], item["at"])
    page.locator("#text-format-bar").get_by_role("button", name="转换为便签", exact=True).click()
    expect(status).to_contain_text("已转换为便签")
    restored = new_item()
    assert restored["content"]["kind"] == "sticky" and restored["label"] == exact
    assert (restored["id"], restored["width"], restored["height"]) == (item["id"], width, item["height"])
    page.locator("#undo").click()
    assert new_item() == converted
    page.locator("#undo").click()
    assert new_item() == item
    undo()

    long = "开头\n" + "这一行很长" * 40 + "\n结尾"
    assert paste(long)
    wrapped = new_item()
    assert wrapped["label"] == long and wrapped["width"] == 640 and wrapped["height"] > item["height"]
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
    editor_copies = page.locator(".markdown-code-copies").get_by_role("button", name="复制代码", exact=True)
    expect(editor_copies).to_have_count(2)
    panels = rich.locator('pre[data-block="code"]')
    for panel, button in zip(panels.all(), editor_copies.all(), strict=True):
        block, control = panel.bounding_box(), button.bounding_box()
        assert control["y"] > block["y"] and control["y"] + control["height"] < block["y"] + block["height"]
        assert control["x"] + control["width"] < block["x"] + block["width"]
        assert panel.evaluate("""pre=>{
            const r=document.createRange();r.selectNodeContents(pre);return r.getBoundingClientRect().right;
        }""") < control["x"]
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
    undo()
    bounds = canvas.bounding_box()
    page.mouse.move(bounds["x"] + 358, bounds["y"] + 224)
    assert paste("不要建立第二对象", image=encoded, mime="image/png")
    expect(status).to_contain_text("图片已嵌入")
    item = new_item()
    assert state()["board"]["objectCount"] == len(ids) + 1 and item["kind"] == "image"
    assert item["at"] == world(view, {"x": 358, "y": 224})
    with page.expect_download() as downloaded:
        open_header_disclosure(page, "file-history")
        page.locator("#project-export").click()
    assert project_payload(downloaded.value.path().read_bytes())["assets"][item["assetId"]] == encoded
    undo()
    assert paste("must not import fallback", image="PHN2Zy8+", mime="image/svg+xml")
    expect(status).to_contain_text("导入失败")
    assert not state()["canUndo"] and not paste("")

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
        open_header_disclosure(page, "file-history")
        page.locator("#project-export").click()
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
    assert not errors, errors
    print("React clipboard verified text, images, file attachments, ZIP reopening, exact downloads, undo and generation isolation.")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        try:
            verify(browser.new_page(accept_downloads=True))
        finally:
            browser.close()
