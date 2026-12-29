"""Check the workbench PNG dialog, saved pixels, cancellation and tile seams in Chrome."""
import argparse
import base64
from io import BytesIO
import json
import math
from pathlib import Path
import struct
import subprocess
import zlib
from zipfile import ZipFile

from PIL import Image, ImageChops
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import export_action, open_preview_settings, professional_context


ROOT = Path(__file__).resolve().parents[1]
QA = ROOT / "dist/qa/png-export"


def load(page, objects, assets=None):
    data = {"format": "mg-canvas.project", "version": 3, "id": "png-test",
            "objects": objects, "assets": assets or []}
    page.locator("#project-picker").set_input_files({
        "name": "测试.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(data).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")


def open_export(page):
    export_action(page, "project-export-png").click()
    expect(page.locator("#png-export-scale")).to_be_focused()
    expect(page.locator("#png-preview")).to_be_visible()
    page.evaluate("() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")


def download(page, timeout=15000):
    with page.expect_download(timeout=timeout) as result:
        page.locator("#png-export-submit").click()
    expect(page.locator("#png-export-dialog")).to_be_hidden()
    return result.value.path()


def pixels(page):
    with Image.open(download(page)) as im:
        return im.convert("RGBA")


def shape(name, x, y):
    return {"kind": "shape", "id": name, "at": {"x": x, "y": y}, "width": 110, "height": 52,
            "fill": "#2864bc", "label": name}


def settings(page):
    load(page, [shape("start", -200, -100)])
    open_export(page)
    expect(page.locator("#png-export-grid")).to_be_checked()
    expect(page.locator("#png-export-size")).to_have_text("158 × 100 像素")
    preview = page.locator("#png-preview").evaluate("c=>c.toDataURL().split(',')[1]")
    grid = pixels(page)
    assert grid.tobytes() == Image.open(BytesIO(base64.b64decode(preview))).convert("RGBA").tobytes()
    assert len(grid.crop((0, 0, 158, 20)).getcolors()) > 1
    open_export(page)
    page.locator("#png-export-grid").uncheck()
    assert pixels(page).crop((0, 0, 158, 20)).getcolors() == [(3160, (245, 245, 246, 255))]
    open_export(page)
    page.locator("#png-background-solid").click()
    page.locator("#png-export-color").fill("bad")
    expect(page.locator("#png-export-submit")).to_be_disabled()
    page.locator("#png-export-color").fill("#ffe3c2")
    assert pixels(page).getpixel((2, 2)) == (255, 227, 194, 255)
    open_export(page)
    page.locator("#png-background-transparent").click()
    page.locator('[data-matte="black"].png-color').click()
    transparent = pixels(page)
    assert transparent.getpixel((2, 2))[3] == 0
    assert transparent.getpixel((43, 40))[3] == 255
    open_export(page)
    page.locator("#png-export-width").fill("395")
    expect(page.locator("#png-export-height")).to_have_value("250")
    page.locator("#png-export-padding").fill("0")
    expect(page.locator("#png-export-size")).to_have_text("395 × 187 像素")
    page.locator("#png-export-padding").fill("-1")
    expect(page.locator("#png-export-submit")).to_be_disabled()
    page.locator("#png-export-padding").fill("12")
    page.locator("#png-export-height").fill("0")
    expect(page.locator("#png-export-submit")).to_be_disabled()
    page.locator("#png-export-height").fill("300000")
    expect(page.locator("#png-export-submit")).to_be_disabled()
    page.locator("#png-export-fit").click()
    expect(page.locator("#png-export-submit")).to_be_enabled()
    assert int(page.locator("#png-export-height").input_value()) < 300000
    expect(page.locator("#png-export-padding")).to_have_value("12")
    page.locator("#png-export-height").fill("137")
    assert pixels(page).size == (242, 137)
    open_export(page)
    page.locator("#png-export-width").fill("40000")
    page.locator("#png-export-submit").click()
    expect(page.locator("#png-export-status progress")).to_be_visible()
    page.locator("#png-export-cancel").click()
    expect(page.locator("#png-export-submit")).to_be_enabled()
    expect(page.locator("#png-export-width")).to_have_value("40000")
    page.locator(".png-reset").click()
    expect(page.locator("#png-export-size")).to_have_text("158 × 100 像素")
    page.keyboard.press("Escape")
    expect(page.locator("#png-export-dialog")).to_be_hidden()


def viewport_and_presets(page):
    q = page.locator
    load(page, [shape("left", -3000, -26), shape("center", -55, -26), shape("right", 2890, -26)])
    q("#zoom-in").click()
    q("#zoom-in").click()
    read = "async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent.viewport"
    view = page.evaluate(read)
    bounds = view["bounds"]
    expected = tuple(math.ceil(bounds["max"][k]-bounds["min"][k]) for k in ("x", "y"))
    open_export(page)
    q("#png-scope-view").click()
    expect(q("#png-export-padding")).to_have_value("0")
    q("#png-scope-crop").click()
    expect(q("#print-crop-view")).to_be_checked()
    page.keyboard.press("Escape")
    expect(q("#png-scope-view")).to_have_attribute("aria-pressed", "true")
    q("#png-background-transparent").click()
    page.set_viewport_size({"width": 850, "height": 680})
    im = pixels(page)
    assert im.size == expected, (im.size, expected)
    left, top, right, bottom = im.getbbox()
    assert 110 <= right-left <= 116 and 52 <= bottom-top <= 58
    page.set_viewport_size({"width": 924, "height": 779})

    open_export(page)
    q("#png-background-solid").click()
    q("#png-export-color").fill("#fedcba")
    q("#png-export-padding").fill("16")
    q("#png-export-scale").select_option("long-1920")
    q(".png-preset-label button").click()
    q("#png-preset-name").fill("项目配图")
    q("#png-preset-name").press("Enter")
    expect(q("#png-preset-name")).to_have_count(0)
    page.keyboard.press("Escape")
    load(page, [shape("a", 0, 0), shape("b", 0, 400)])
    open_export(page)
    q("#png-export-scale").select_option(label="项目配图")
    expect(q("#png-export-color")).to_have_value("#fedcba")
    expect(q("#png-export-padding")).to_have_value("16")
    expect(q("#png-export-height")).to_have_value("1920")
    q(".png-preset-label button").click()
    q(".png-save-preset").get_by_role("button", name="删除").click()
    expect(q("#png-export-scale option", has_text="项目配图")).to_have_count(0)
    im = pixels(page)
    assert im.size == (math.ceil(1920*142/484), 1920) and im.getpixel((0, 0)) == (254, 220, 186, 255)


def crop_and_batch(page, downloads):
    q = page.locator
    def section(name, x, w, h):
        return {"kind": "section", "id": name, "title": "同名", "at": {"x": x, "y": -50},
                "width": w, "height": h}

    load(page, [section("one", -100, 400, 240), section("two", 340, 240, 400),
                shape("A", 60, 50), shape("B", 390, 170), shape("crossing", 260, 110)])
    read = "async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent"
    before = page.evaluate(read)

    def draw(x, y, x2, y2):
        svg = q("#print-source svg")
        expect(svg).to_be_visible()
        ox, oy, w, h = map(float, svg.get_attribute("viewBox").split())
        box = q("#print-source").bounding_box()
        for i, (a, b) in enumerate([(x, y), (x2, y2)]):
            page.mouse.move(box["x"]+(a-ox)*box["width"]/w, box["y"]+(b-oy)*box["height"]/h)
            if not i:
                page.mouse.down()
        page.mouse.up()
        q("#print-apply").click()
        expect(q("#print-picker")).to_be_hidden()

    open_export(page)
    q("#png-scope-crop").click()
    draw(112, 94, 72, 58)
    q("#png-export-padding").fill("10")
    q("#png-background-transparent").click()
    size = q("#png-export-size").inner_text()
    q("#png-reframe").click()
    q("#print-map-more").click()
    q("#print-cancel").click()
    expect(q("#png-export-size")).to_have_text(size)
    im = pixels(page)
    assert 59 <= im.width <= 61 and 55 <= im.height <= 57
    # Fractional world edges round out to a whole pixel, but never reveal more content.
    left, top, right, bottom = im.getbbox()
    assert (left, top) == (10, 10) and 10 <= im.width-right <= 11 and 10 <= im.height-bottom <= 11
    after = page.evaluate(read)
    for key in ("revision", "selection", "viewport"):
        assert before[key] == after[key]

    open_export(page)
    q("#png-scope-batch").click()
    expect(q(".png-batch-row input:checked")).to_have_count(2)
    q("#png-background-transparent").click()
    q("#png-export-scale").select_option("long-1920")
    expect(q("#png-export-size")).to_have_text("1920 × 1152 像素")
    q('[data-id="section:two"] [aria-pressed]').click()
    expect(q("#png-export-size")).to_have_text("1152 × 1920 像素")
    q("#png-batch-add").click()
    draw(385, 165, 505, 227)
    q("#png-entry-name").fill("../局部")
    expect(q(".png-batch-row input:checked")).to_have_count(3)
    page.screenshot(path=QA / "batch.png")
    with ZipFile(download(page)) as archive:
        assert archive.testzip() is None
        assert archive.namelist() == ["001-同名.png", "002-同名.png", "003-_局部.png"]
        a, b, c = [Image.open(BytesIO(archive.read(name))).convert("RGBA") for name in archive.namelist()]
        assert (a.size, b.size, c.width) == ((1920, 1152), (1152, 1920), 1920)
        # A transparent PNG still contains the section's own translucent fill.
        assert 0 < c.getpixel((0, 0))[3] < 255 and c.getpixel((200, 200))[3] == 255

    open_export(page)
    q("#png-scope-batch").click()
    q('[data-id="section:one"] input').uncheck()
    q('[data-id="section:two"] input').uncheck()
    expect(q("#png-export-submit")).to_be_disabled()
    q('[data-id="section:two"] input').check()
    q("#png-export-padding").fill("12")
    q("#png-background-transparent").click()
    q("#png-export-width").fill("40000")
    expect(q("#png-export-submit")).to_be_disabled()
    q("#png-export-width").fill("26000")
    count = len(downloads)
    q("#png-export-submit").click()
    expect(q("#png-export-status progress")).to_be_visible()
    q("#png-export-cancel").click()
    expect(q("#png-export-submit")).to_be_enabled()
    assert len(downloads) == count
    q("#png-export-scale").select_option("1")
    with ZipFile(download(page)) as archive:
        assert archive.namelist() == ["001-同名.png"]
        im = Image.open(BytesIO(archive.read(archive.namelist()[0]))).convert("RGBA")
        assert im.size == (264, 424)
        # Padding must not expose the shape crossing the left edge of this section.
        assert im.getpixel((7, 182))[3] == 0 and im.getpixel((17, 182))[3] == 255

    load(page, [shape("first", 0, 0), shape("second", 240, 0)])
    q("#canvas").focus()
    page.keyboard.press("Control+a")
    open_export(page)
    q("#png-scope-selected").click()
    expect(q("#png-export-size")).to_have_text("398 × 100 像素")
    q("#png-scope-batch").click()
    q("#png-export-scale").select_option("2")
    with ZipFile(download(page)) as archive:
        assert archive.namelist() == ["001-first.png", "002-second.png"]
        for name in archive.namelist():
            assert Image.open(BytesIO(archive.read(name))).size == (220, 104)


def canvas_surface(page):
    load(page, [shape("start", 0, 0)])
    close = open_preview_settings(page, "canvas")
    q = page.locator
    q("#canvas-color-hex").fill("#204060")
    q("#canvas-texture-paper").check()
    expect(q("#canvas-color-custom")).to_be_checked()
    close.click()
    open_export(page)
    q("#png-export-grid").uncheck()
    grain = pixels(page).crop((0, 0, 158, 20))
    assert len(grain.getcolors(3160)) > 10
    open_export(page)
    q("#png-export-texture").uncheck()
    q("#png-export-grid").uncheck()
    assert pixels(page).crop((0, 0, 158, 20)).getcolors() == [(3160, (32, 64, 96, 255))]

    # Non-square tile, deliberately not a divisor of the export strip size.
    url = page.evaluate("""() => {
      const c=document.createElement('canvas');c.width=19;c.height=13;
      const ctx=c.getContext('2d');ctx.fillStyle='#ff9900';ctx.fillRect(0,0,8,6);
      return c.toDataURL().split(',')[1];
    }""")
    close = open_preview_settings(page, "canvas")
    picker = q("#canvas-texture-file")
    picker.set_input_files({"name": "tile.png", "mimeType": "image/png", "buffer": base64.b64decode(url)})
    expect(q("#canvas-texture-image")).to_be_checked()
    q("#canvas-texture-strength").press("End")
    expect(q("#canvas-texture-strength")).to_have_value("100")
    picker.set_input_files({"name": "invalid.png", "mimeType": "image/png", "buffer": b"not a png"})
    expect(q("[data-setting=surface] [role=alert]")).to_be_visible()
    expect(q("#canvas-texture-image")).to_be_checked()
    close.click()
    expect(q("#status")).to_have_attribute("data-workspace", "saved")
    page.reload()
    expect(q("#status")).to_have_attribute("data-workspace", "saved")
    close = open_preview_settings(page, "canvas")
    expect(q("#canvas-texture-image")).to_be_checked()
    close.click()
    open_export(page)
    expect(q("#png-export-texture")).to_be_checked()
    q("#png-export-grid").uncheck()
    image = pixels(page)
    for x in range(158):
        for y in range(20):
            mark = (x - 24) % 19 < 8 and (y - 24) % 13 < 6
            assert image.getpixel((x, y)) == ((255, 153, 0, 255) if mark else (32, 64, 96, 255))


def seams(page):
    # One cut crosses the text and another bisects a translucent image with a shadow.
    data = BytesIO()
    Image.new("RGBA", (100, 80), (32, 128, 224, 127)).save(data, "PNG")
    asset = {"id": "photo", "mime": "image/png", "pixelWidth": 100, "pixelHeight": 80,
             "base64": base64.b64encode(data.getvalue()).decode()}
    photo = {"kind": "image", "assetId": "photo", "id": "picture", "at": {"x": 4012, "y": 868},
             "width": 120, "height": 80, "rotation": 0.15}
    common = [shape("start", 0, 0), shape("center", 4017, 416) | {"label": "边界"}, photo]
    outputs = []
    for width in [4500, 9000]:
        load(page, [*common, shape("end", width-158, 1140)], [asset])
        for kind in ["current", "transparent"]:
            open_export(page)
            page.locator("#png-background-"+kind).click()
            im = pixels(page)
            assert im.size == (width, 1240)
            if kind == "transparent":
                assert im.getpixel((4096, 932))[3] == 127
                assert im.getpixel((4096, 580))[3] == 0
            outputs.append(im.crop((3920, 300, 4272, 1100)))
    for reference, tiled in zip(outputs[:2], outputs[2:]):
        # Color values under near-zero alpha can differ after unpremultiplication.
        # Compare both composites, allowing subpixel coverage at rotated edges.
        for color in ["white", "black"]:
            base = Image.new("RGBA", reference.size, color)
            a, b = (Image.alpha_composite(base, im).convert("RGB") for im in [reference, tiled])
            delta = ImageChops.difference(a, b)
            assert max(high for low, high in delta.getextrema()) < 32, delta.getextrema()
            assert sum(count for i, count in enumerate(delta.histogram()) if i % 256 > 8) < 100


def huge(page):
    load(page, [shape("begin", -200, -100), shape("center", 4860, 3370), shape("end", 9748, 6869)])
    open_export(page)
    page.locator("#png-background-transparent").click()
    page.locator("#png-export-scale").select_option("4")
    # Verify the whole stream incrementally without allocating the 4+ GiB bitmap.
    data = download(page, 240000).read_bytes()
    width, height = struct.unpack_from(">II", data, 16)
    assert (width, height) == (40424, 28276)
    offset, total, stream = 8, 0, zlib.decompressobj()
    while offset < len(data):
        size = struct.unpack_from(">I", data, offset)[0]
        payload = data[offset+4:offset+8+size]
        assert zlib.crc32(payload) == struct.unpack_from(">I", data, offset+8+size)[0]
        if payload[:4] == b"IDAT":
            total += len(stream.decompress(payload[4:]))
        offset += size+12
    total += len(stream.flush())
    assert payload[:4] == b"IEND" and stream.eof and total == (width*4+1)*height
    print(width, height, "verified PNG bytes", len(data), "decompressed", total)


def verify(browser, large):
    filename = subprocess.check_output(["node", "--input-type=module", "-e",
        "import {previewFile} from './scripts/release.mjs'; console.log(previewFile)"], cwd=ROOT, text=True).strip()
    with professional_context(browser, accept_downloads=True, viewport={"width": 924, "height": 779}) as context:
        context.add_init_script("""localStorage.setItem('mg-canvas:workspace-grid','grid');
            localStorage.setItem('mg-canvas:workspace-theme','light');""")
        page = context.new_page()
        errors, downloads = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("download", lambda dl: downloads.append(dl))
        page.goto((ROOT / "dist" / filename).as_uri())
        settings(page)
        assert len(downloads) == 5
        QA.mkdir(parents=True, exist_ok=True)
        viewport_and_presets(page)
        crop_and_batch(page, downloads)
        canvas_surface(page)
        seams(page)
        close = open_preview_settings(page, "canvas")
        page.get_by_role("button", name="移除纹理图片").click()
        expect(page.locator("#canvas-texture-none")).to_be_checked()
        assert page.evaluate("localStorage.getItem('mg-canvas:workspace-texture')") is None
        page.locator("#canvas-color-auto").check()
        close.click()
        if large:
            huge(page)
        page.locator("#project-picker").set_input_files(ROOT / "docs/fixtures/Book-Swap.mgcanvas")
        expect(page.locator("#status")).to_contain_text("项目已打开")
        open_export(page)
        page.screenshot(path=QA / "board.png")
        page.locator("#png-background-transparent").click()
        page.set_viewport_size({"width": 375, "height": 705})
        page.screenshot(path=QA / "mobile.png")
        assert page.locator(".png-body").evaluate("e=>e.scrollWidth===e.clientWidth")
        assert not errors, errors
        print("Verified PNG backgrounds, viewport, crop, presets, batch ZIP, clipping, cancellation, seams and narrow layout.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--large", action="store_true", help="also export and decompress 40424 × 28276 px")
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        try:
            verify(browser, args.large)
        finally:
            browser.close()
