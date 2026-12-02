"""Check the packaged Android frontend at phone and tablet sizes in Chromium."""

import base64
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from project_test_utils import project_payload


ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "dist/desktop"
FIXTURE = ROOT / "docs/fixtures/Book-Swap.mgcanvas"
ORIGIN = "https://tauri.localhost"
USER_AGENT = "Mozilla/5.0 (Linux; Android 16; wv) AppleWebKit/537.36 Chrome/145.0.0.0 Safari/537.36"
IPC = """
window.exports = [];
window.cancelExport = true;
window.isTauri = true;
window.androidClipboardText = null;
let staging;
window.__TAURI_INTERNALS__ = {
  invoke: async (cmd, {request,text}) => {
    if (cmd === "android_clipboard") {
      if (typeof text === "string") { window.androidClipboardText = text; return null; }
      return window.androidClipboardText;
    }
    if (cmd !== "android_export") throw new Error("Unexpected command " + cmd);
    if (request.kind === "begin") staging = {...request, sizeWritten: 0, chunks: []};
    else if (request.kind === "append") {
      const size = atob(request.data).length;
      if (!staging || staging.sizeWritten !== request.offset || size > 256 * 1024)
        throw new Error("Invalid export chunk");
      staging.chunks.push(request.data);
      staging.sizeWritten += size;
    } else if (request.kind === "finish") {
      if (staging.size !== staging.sizeWritten) throw new Error("Incomplete export");
      const file = staging;
      staging = undefined;
      window.exports.push(file);
      if (window.cancelExport) {
        window.cancelExport = false;
        return null;
      }
      return file.name;
    } else if (request.kind === "cancel") staging = undefined;
    return null;
  }
};
"""


def pinch(page):
    canvas = page.locator("#canvas").bounding_box()
    x, y = canvas["x"] + canvas["width"] / 2, canvas["y"] + canvas["height"] / 2
    cdp = page.context.new_cdp_session(page)
    before = page.locator("#zoom-read").inner_text()
    for kind, radius in (("touchStart", 25), ("touchMove", 55), ("touchMove", 85), ("touchEnd", 0)):
        points = [{"x": x + direction * radius, "y": y, "id": i}
                  for i, direction in enumerate((-1, 1))] if radius else []
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
    expect(page.locator("#zoom-read")).not_to_have_text(before)
    cdp.detach()


def exported(page):
    record = page.evaluate("() => window.exports.at(-1)")
    return record["name"], b"".join(base64.b64decode(chunk) for chunk in record["chunks"])


def check(browser, width, height):
    config = json.loads((ROOT / "src-tauri/tauri.android.conf.json").read_text("utf-8"))
    csp = config["app"]["security"]["csp"]
    paths = {"/index.html": "text/html", "/app/main.js": "text/javascript",
             "/app/style.css": "text/css", "/brand-mark.svg": "image/svg+xml"}

    def serve(route):
        path = route.request.url.removeprefix(ORIGIN)
        if path in paths:
            route.fulfill(path=APP / path.lstrip("/"), content_type=paths[path],
                          headers={"Content-Security-Policy": csp})
        else:
            route.abort()

    with browser.new_context(viewport={"width": width, "height": height}, has_touch=True,
                             is_mobile=True, user_agent=USER_AGENT) as context:
        context.route(ORIGIN + "/**", serve)
        context.add_init_script(IPC)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(ORIGIN + "/index.html")
        expect(page.locator("#workspace")).to_have_class("android-workspace")
        expect(page.locator("#project-title")).to_have_text("未命名")
        phone = width <= 720 or height <= 500
        controls = ("#phone-settings", "#phone-file", "#phone-view", "#toggle-creation") if phone else (
            "#save", "#file-history summary", "#zoom-in", "#toggle-layers", "#diagnostics-toggle")
        for selector in (*controls, "#tool-hand"):
            box = page.locator(selector).bounding_box()
            assert box["width"] >= 44 and box["height"] >= 44 and box["x"] + box["width"] <= width, (selector, box)

        def file_action(selector):
            if not phone:
                page.locator("#file-history summary").tap()
                page.locator(selector).tap()
                return
            page.locator("#phone-file").tap()
            labels = {"#project-open": "打开文件…", "#project-export": "导出工程…",
                      "#project-export-png": "导出为 PNG…", "#project-new": "新建画板"}
            sheet = page.get_by_role("dialog", name="文件")
            if selector == "#project-export-png":
                sheet.get_by_text("其他导出格式", exact=True).tap()
            sheet.get_by_role("button", name=labels[selector], exact=True).tap()
            expect(sheet).to_be_hidden()

        if phone:
            expect(page.locator("#save")).to_be_hidden()
            expect(page.locator(".header-canvas-actions")).to_be_hidden()
            for selector in ("#phone-file", "#tool-select", "#tool-hand", "#toggle-creation", "#undo", "#phone-view"):
                target = page.locator(selector)
                assert target.evaluate("""control => {
                    const {left,top,width,height}=control.getBoundingClientRect();
                    return control.contains(document.elementFromPoint(left+width/2,top+height/2));
                }"""), selector
            page.locator("#phone-settings").tap()
            settings = page.get_by_role("dialog", name="设置")
            settings.get_by_role("button", name="浅色", exact=True).tap()
            expect(page.locator("html")).to_have_attribute("data-workspace-theme", "light")
            settings.get_by_role("combobox", name="最大帧率").select_option("60")
            assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            expect(settings).to_be_hidden()
            page.locator("#phone-file").tap()
            sheet = page.get_by_role("dialog", name="文件")
            expect(sheet).to_be_visible()
            bounds = sheet.bounding_box()
            assert abs(bounds["y"] + bounds["height"] - height) < 1
            assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            expect(sheet).to_be_hidden()
            page.locator("#phone-view").tap()
            view = page.get_by_role("dialog", name="画布")
            view.get_by_role("button", name="放大", exact=True).tap()
            expect(view.locator("output")).not_to_have_text("100%")
            expect(view.get_by_role("button", name="浅色", exact=True)).to_have_count(0)
            view.get_by_role("button", name="图层", exact=True).tap()
            expect(page.locator("#layers-panel")).to_be_visible()
            assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            expect(page.locator("#layers-panel")).to_be_hidden()
            page.locator("#toggle-creation").tap()
            expect(page.locator("#creation-tools")).to_be_visible()
            assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            expect(page.locator("#creation-tools")).to_be_hidden()

        picker = page.locator("#project-picker")
        assert picker.get_attribute("accept") is None
        with page.expect_file_chooser() as chooser:
            file_action("#project-open")
        chooser.value.set_files(FIXTURE)
        expect(page.locator("#status")).to_contain_text("项目已打开")
        pinch(page)

        if phone:
            file_action("#project-export")
        else:
            page.locator("#save").tap()
        page.wait_for_function("() => window.exports.length === 1")
        expect(page.locator("#canvas-notice")).to_be_hidden()
        if phone:
            file_action("#project-export")
        else:
            page.locator("#save").tap()
        expect(page.locator("#canvas-notice")).to_contain_text("已导出工程")
        name, data = exported(page)
        assert name.endswith(".mgcanvas")
        sample = project_payload(FIXTURE.read_bytes())
        assert project_payload(data)["document"]["id"] == sample.get("document", sample)["id"]

        file_action("#project-export-png")
        page.locator("#png-export-submit").tap()
        expect(page.locator("#png-export-dialog")).to_be_hidden()
        assert exported(page)[1].startswith(b"\x89PNG\r\n\x1a\n")

        file_action("#project-new")
        expect(page.locator("#project-title")).to_have_text("未命名")
        picker.set_input_files({"name": name, "mimeType": "application/octet-stream", "buffer": data})
        expect(page.locator("#status")).to_contain_text("项目已打开")
        if phone:
            def canvas_action(label):
                page.locator("#phone-view").tap()
                page.get_by_role("dialog", name="画布").get_by_role("button", name=label, exact=True).tap()

            page.evaluate("() => {window.androidClipboardText='Android clipboard check';}")
            canvas_action("粘贴")
            page.wait_for_function("""async () => JSON.stringify(
                (await mgCanvasTools.callTool("canvas_read", {detail:"full",limit:50})).structuredContent
            ).includes("Android clipboard check")""")
            canvas_action("复制所选对象")
            expect(page.locator("#canvas-notice")).to_contain_text("已复制所选对象")
            assert page.evaluate("() => window.androidClipboardText") != "Android clipboard check"
            canvas_action("所选对象的操作")
            page.get_by_role("menuitem", name="删除所选对象").tap()
            page.wait_for_function("""async () => !JSON.stringify(
                (await mgCanvasTools.callTool("canvas_read", {detail:"full",limit:50})).structuredContent
            ).includes("Android clipboard check")""")
            expect(page.locator("#undo")).to_be_enabled()
        assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as playwright, playwright.chromium.launch(channel="chrome") as browser:
        for viewport in ((320, 720), (390, 844), (844, 390), (1024, 768)):
            check(browser, *viewport)
    print("Android phone sheets, landscape, tablet, Back, pinch, file copies and PNG exports verified.")
