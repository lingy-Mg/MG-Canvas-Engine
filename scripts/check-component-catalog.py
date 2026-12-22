"""Open a plain board, store a GIF + attachment in both libraries and reuse across projects."""
import base64
import json
from pathlib import Path
import re
import runpy
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/component-catalog"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]
GIF = re.search(r'animatedGif="([^"]+)"', (ROOT / "tests/fixtures/images.ts").read_text("utf8")).group(1)
FILE = "单价,数量\n18,2".encode()


def source():
    return dict(objects=[
        dict(id="photo", kind="image", assetId="gif", at=dict(x=0, y=0), width=240, height=192),
        dict(id="sheet", kind="attachment", assetId="csv", name="数据.csv", at=dict(x=256, y=0), width=240, height=192)
    ], assets=[
        dict(id="gif", mime="image/gif", pixelWidth=80, pixelHeight=64, base64=GIF),
        dict(id="csv", mime="application/octet-stream", byteLength=len(FILE), base64=base64.b64encode(FILE).decode())
    ], groups={"media": ["photo", "sheet"]})


def check(browser, url):
    errors = []
    context = browser.new_context(viewport={"width": 1420, "height": 940})
    page = context.new_page()
    page.set_default_timeout(6000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(url)
    picker = page.locator("#project-picker")
    dialog = page.locator(".mc-my-components")
    shelf = page.locator("#component-shelf")

    def board(name, body):
        payload = dict(format="mg-canvas.project", id=name, version=3, **body)
        picker.set_input_files(dict(name=name+".mgcanvas", mimeType="application/json", buffer=json.dumps(payload).encode()))
        expect(page.locator("#status")).to_contain_text("项目已打开")

    def status():
        return page.evaluate("""async () => (await mgCanvasTools.callTool("canvas_read",{detail:"status"})).structuredContent""")

    def button(root, name):
        return root.get_by_role("button", name=name, exact=True)

    def save_as(path):
        page.locator("#file-history > summary").click()
        with page.expect_download() as download:
            page.locator("#project-export").click()
        download.value.save_as(path)

    def library():
        page.locator("#tool-interactions").click()
        button(shelf, "组件库").click()
        expect(dialog).to_be_visible()

    def snapshot(name):
        expect(dialog.locator(".mc-catalog-thumb img").first).to_be_visible()
        assert dialog.evaluate("(d)=>d.scrollWidth <= d.clientWidth + 1")
        dialog.screenshot(path=OUT / (name+".png"))

    try:
        board("original", source())
        page.locator("#fit").click()
        bounds = page.locator("#canvas").bounding_box()
        page.mouse.click(bounds["x"]+bounds["width"]*.42, bounds["y"]+bounds["height"]*.47, button="right")
        page.get_by_text("保存为组件…", exact=True).click()
        dialog.get_by_label("保存名称").fill("01 · 媒体组合")
        button(dialog, "保存到项目").click()
        expect(dialog).to_contain_text("2 个对象")
        snapshot("project")
        button(dialog, "存入全局").click()
        expect(dialog).to_contain_text("已复制")
        snapshot("global")
        dialog.locator(".mc-tile-more > summary").click()
        dialog.get_by_label("新组件名").fill("演示素材")
        button(dialog, "重命名").click()
        expect(dialog).to_contain_text("演示素材")
        button(dialog, "关闭").click()

        board("second", {"objects": []})
        assert status()["board"]["objectCount"] == 0
        page.locator("#tool-interactions").click()
        button(shelf, "全局").click()
        tile = shelf.locator('[data-global="演示素材"]')
        expect(tile).to_be_visible()
        tile.drag_to(page.locator("#canvas"), target_position={"x": 420, "y": 270}, steps=6)
        expect(shelf).to_be_hidden()
        page.wait_for_function("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail:'status'})).structuredContent.board.objectCount===2""")
        assert len(status()["selection"]["ids"]) == 2
        page.locator("#undo").click()
        assert status()["board"]["objectCount"] == 0
        page.locator("#redo").click()
        assert status()["board"]["objectCount"] == 2
        library()
        button(dialog, "全局组件").click()
        button(dialog, "存入项目").click()
        expect(dialog).to_contain_text("已复制")
        expect(dialog).to_contain_text("演示素材")
        button(dialog, "全局组件").click()
        dialog.locator(".mc-tile-more > summary").click()
        button(dialog, "移除全局组件").click()
        expect(dialog).to_contain_text("已从全局库移除")
        button(dialog, "项目组件").click()
        page.set_viewport_size({"width":390, "height":740})
        snapshot("narrow")
        button(dialog, "放置").click()
        assert status()["board"]["objectCount"] == 4
        page.set_viewport_size({"width":1420,"height":940})
        path = OUT / "reused.mgcanvas"
        save_as(path)
        with ZipFile(path) as archive:
            payloads = [archive.read(name) for name in archive.namelist()]
            assert payloads.count(base64.b64decode(GIF)) == 1 and payloads.count(FILE) == 1
        picker.set_input_files(path)
        expect(page.locator("#status")).to_contain_text("项目已打开")
        library()
        tile = dialog.locator(".mc-catalog-thumb").bounding_box()
        page.mouse.move(tile["x"]+tile["width"]/2, tile["y"]+tile["height"]/2)
        page.mouse.down()
        page.mouse.move(960, 270, steps=6)
        expect(dialog.locator(".mc-catalog-drag")).to_be_visible()
        page.mouse.up()
        expect(dialog).to_be_hidden()
        assert status()["board"]["objectCount"] == 6
        assert not errors, errors
        print("OK plain selection, project/global components, GIF, CSV bytes, native drag, undo, redo, cross-board and reopen")
    except Exception:
        print(errors, page.locator("#status").inner_text(), dialog.inner_text() if dialog.is_visible() else "")
        page.screenshot(path=OUT / "failure.png")
        raise
    finally:
        context.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with serve() as preview, sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome", headless=True)
        try:
            check(chrome, preview)
        finally:
            chrome.close()
