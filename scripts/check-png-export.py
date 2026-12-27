"""Check the workbench PNG dialog, saved pixels, cancellation and tile seams in Chrome."""
import argparse
import base64
from io import BytesIO
import json
from pathlib import Path
import struct
import subprocess
import zlib

from PIL import Image, ImageChops
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import export_action, professional_context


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
        seams(page)
        if large:
            huge(page)
        page.locator("#project-picker").set_input_files(ROOT / "docs/fixtures/Book-Swap.mgcanvas")
        expect(page.locator("#status")).to_contain_text("项目已打开")
        open_export(page)
        QA.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=QA / "board.png")
        page.locator("#png-background-transparent").click()
        page.set_viewport_size({"width": 375, "height": 705})
        page.screenshot(path=QA / "mobile.png")
        assert page.locator(".png-body").evaluate("e=>e.scrollWidth===e.clientWidth")
        assert not errors, errors
        print("Verified PNG backgrounds, preview, sizing, limits, cancellation, seams and narrow layout.")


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
