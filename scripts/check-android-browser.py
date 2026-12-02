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
let staging;
window.__TAURI_INTERNALS__ = {
  invoke: async (cmd, {request}) => {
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
        for selector in ("#file-history summary", "#save", "#zoom-in", "#toggle-layers", "#diagnostics-toggle", "#tool-hand"):
            box = page.locator(selector).bounding_box()
            assert box["width"] >= 44 and box["height"] >= 44 and box["x"] + box["width"] <= width, (selector, box)

        def file_action(selector):
            page.locator("#file-history summary").tap()
            page.locator(selector).tap()

        picker = page.locator("#project-picker")
        assert picker.get_attribute("accept") is None
        with page.expect_file_chooser() as chooser:
            file_action("#project-open")
        chooser.value.set_files(FIXTURE)
        expect(page.locator("#status")).to_contain_text("项目已打开")
        pinch(page)

        file_action("#project-export")
        page.wait_for_function("() => window.exports.length === 1")
        expect(page.locator("#canvas-notice")).to_be_hidden()
        file_action("#project-export")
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
        assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as playwright, playwright.chromium.launch(channel="chrome") as browser:
        for viewport in ((360, 800), (1024, 768)):
            check(browser, *viewport)
    print("Android phone and tablet layouts, pinch, export cancellation, PNG and project round-trip verified.")
