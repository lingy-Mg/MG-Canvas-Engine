"""Run after npm run build. Exercise the real editor and Chrome's PDF output, without a printer."""
import base64
from functools import partial
import importlib
import json
import os
from pathlib import Path
import re
from subprocess import PIPE, Popen, run
import sys

import pymupdf
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "dist/qa/print-preview"
VIEWPORT = {"width": 1344, "height": 832}


def load(page, source):
    if isinstance(source, str):
        project = ROOT / "docs/fixtures" / (source + ".mgcanvas")
    else:
        project = dict(name="test.mgcanvas", mimeType="application/octet-stream", buffer=json.dumps(source).encode())
    page.locator("#project-picker").set_input_files(project)
    page.wait_for_function("()=>/已打开|打开失败/.test(document.querySelector('#status').textContent)")
    assert "已打开" in page.inner_text("#status"), page.inner_text("#status")


def ready(page):
    page.wait_for_selector("#print-dialog[open]")
    page.wait_for_function("()=>!document.querySelector('#print-status').textContent.includes('正在准备')")
    assert page.locator("#print-submit").is_enabled(), page.inner_text("#print-status")


def pdf(page, name, count, paper=(297, 210), *, mono=False, images=0, pixels=None, vectors=True):
    ready(page)
    page.screenshot(path=OUT / f"{name}.png")
    data = page.pdf(path=OUT / f"{name}.pdf", prefer_css_page_size=True, print_background=not mono)
    assert page.locator("#print-stage #print-pages").count() == 1
    result, sizes, colors, pictures = [], [], set(), set()
    draws = 0
    with pymupdf.open(stream=data, filetype="pdf") as document:
        assert len(document) == count, (name, len(document))
        for sheet in document:
            size = sheet.rect.width, sheet.rect.height
            assert all(abs(pt * 25.4 / 72 - mm) < 0.5 for pt, mm in zip(size, paper)), size
            text = sheet.get_text()
            assert "打印预览" not in text and "页边距" not in text
            paths = sheet.get_drawings()
            if vectors:
                assert text.strip() and paths, (name, sheet.number)
            for path in paths:
                for paint in (path.get("fill"), path.get("color")):
                    if paint:
                        colors.add(tuple(round(component * 255) for component in paint))
                if path.get("color"):
                    assert path["width"] * 25.4 / 72 >= .199, (name, path["width"])
            for block in sheet.get_text("dict", flags=pymupdf.TEXTFLAGS_TEXT)["blocks"]:
                for line in block["lines"]:
                    for span in line["spans"]:
                        if span["text"].strip():
                            sizes.append(span["size"])
                            if mono:
                                assert span["color"] == 0, (name, span)
            # Inspect the PDF display list, including inline images. No screenshots of the entire page.
            info = sheet.get_image_info()
            draws += len(info)
            for item in info:
                if pixels:
                    assert (item["width"], item["height"]) == pixels, (name, item)
            for xref, *_ in sheet.get_images():
                if xref in pictures:
                    continue
                pictures.add(xref)
                pix = pymupdf.Pixmap(document, xref)
                assert pix.n in (1, 3)
                raw = pix.samples
                gray = pix.n == 1 or raw[0::3] == raw[1::3] == raw[2::3]
                if mono or name.startswith("mixed"):
                    assert gray == mono, (name, xref, gray)
                if name.startswith("mixed"):
                    assert len(set(raw[::pix.n])) > 32, (name, "lost image tones")
            result.append((text, sheet.get_text("words")))
    assert draws == images and bool(pictures) == bool(images), (name, draws, images)
    if mono:
        assert colors <= {(0, 0, 0), (255, 255, 255)}, (name, colors)
    elif vectors and not name.startswith("selected"):
        assert any(len(set(c)) > 1 for c in colors), (name, colors)
    if sizes:
        hint = re.search(r"([\d.]+) pt", page.inner_text("#print-caption"))
        assert hint and abs(float(hint[1]) - min(sizes)) < .12, (name, hint, min(sizes))
    print(name, count, "pages,", draws, "image placements,", len(pictures), "image resources",
          "minimum font %.2f pt" % min(sizes) if sizes else "")
    return result


def book_swap(page):
    v = page.evaluate("async()=>(await mgCanvasTools.callTool('canvas_read',{})).structuredContent.viewport")
    page.locator("#canvas").click(position=dict(x=v["offset"]["x"]+395*v["zoom"], y=v["offset"]["y"]+218*v["zoom"]))
    page.click("#desktop-start")
    page.click('[data-workbench-command="project-print"]')
    capture = partial(pdf, page)
    book = capture("book", 1)
    assert "社区换书日" in book[0][0]
    page.click('#print-dialog button[value="mono"]')
    assert capture("mono", 1, mono=True) == book
    assert page.locator(".mono-mark:visible").count() > 0
    page.uncheck("#print-distinguish")
    assert page.locator(".mono-mark:visible").count() == 0
    assert capture("plain-mono", 1, mono=True) == book
    page.check("#print-distinguish")
    page.click('#print-dialog button[value="color"]')
    page.click('#print-dialog button[value="selected"]')
    text = capture("selected", 1)[0][0]
    assert "准备" in text and "交旧书" not in text
    page.click('#print-dialog button[value="mono"]')
    assert capture("selected-mono", 1, mono=True)[0][0] == text
    page.click('#print-dialog button[value="color"]')
    page.click('#print-dialog button[value="crop"]')
    box = page.locator("#print-source").bounding_box()
    page.mouse.move(box["x"] + box["width"] * .86, box["y"] + box["height"] * .985)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] * .01, box["y"] + box["height"] * .823)
    page.mouse.up()
    page.click("#print-apply")
    region = capture("region", 1)
    assert "交旧书" in region[0][0] and "准备" not in region[0][0]
    page.click("#print-more")
    page.click("#print-more")
    assert region == capture("zoom", 1)
    zoom = page.inner_text("#print-zoom")
    page.click('#print-dialog button[value="mono"]')
    assert page.inner_text("#print-zoom") == zoom
    assert region == capture("region-mono", 1, mono=True)
    page.click('#print-dialog button[value="color"]')
    page.select_option("#print-orientation", index=1)
    page.select_option("#print-paper", index=1)
    capture("a3", 1, (297, 420))
    page.select_option("#print-orientation", index=0)
    page.select_option("#print-paper", index=0)
    page.keyboard.press("Escape")
    page.wait_for_selector("#print-dialog", state="detached")
    # Editing a label commits the latest text before taking the print snapshot.
    page.locator("#canvas").dblclick(position=dict(x=v["offset"]["x"]+80*v["zoom"], y=v["offset"]["y"]+444*v["zoom"]))
    page.keyboard.press("Control+a")
    page.keyboard.insert_text("新书交接")
    page.keyboard.press("Control+p")
    ready(page)
    assert "新书交接" in page.inner_text("#print-pages")
    page.click("#print-close")
    page.wait_for_selector("#print-dialog", state="detached")
    assert page.evaluate("document.activeElement.id") == "canvas"
    page.keyboard.press("Control+p")
    ready(page)
    assert page.locator("#print-scope [value=selected]").is_enabled()
    page.keyboard.press("Escape")
    page.wait_for_selector("#print-dialog", state="detached")


def architecture(page):
    load(page, "MG-Canvas-架构与流程/MG-Canvas-架构与流程")
    page.click("#file-history summary")
    page.click("#project-print")
    capture = partial(pdf, page)
    architecture = capture("architecture", 1)
    assert "pt" in page.inner_text("#print-tip")
    page.click('#print-dialog button[value="mono"]')
    assert capture("architecture-mono", 1, mono=True) == architecture
    page.click("#print-larger")
    assert not page.inner_text("#print-tip")
    budget = capture("budget-mono", 4, mono=True)
    page.click('#print-dialog button[value="color"]')
    assert capture("budget", 4) == budget
    page.select_option("#print-ratio", label="100%")
    tiled = capture("tiles", 9)
    checks = page.locator(".print-sheet input")
    for index in range(9):
        if index != 4:
            checks.nth(index).uncheck()
    assert capture("only5", 1)[0][0] == tiled[4][0]
    page.click('#print-dialog button[value="mono"]')
    assert capture("only5-mono", 1, mono=True)[0] == tiled[4]
    checks.nth(4).uncheck()
    assert page.locator("#print-submit").is_disabled()

def card(label, x, y):
    return dict(id=label, kind="shape", at=dict(x=x, y=y), width=160, height=64,
                label=label, fill="#cfe0ff", stroke="#245290")


def large(page, objects):
    load(page, dict(format="mg-canvas.project", version=3, title="Large", id="large", objects=objects))
    page.keyboard.press("Control+p")
    ready(page)
    assert "pt" in page.inner_text("#print-tip")
    page.click("#print-mode [value=tiles]")
    ready(page)
    assert page.locator(".print-sheet").count() == 12


def sparse(page):
    large(page, [card("First", -1000000, -1000000), card("Last", 1000000, 1000000)])
    assert "5567506" in page.inner_text("#print-info")
    assert "First" in pdf(page, "sparse", 1)[0][0]
    page.click("#print-next")
    page.wait_for_selector(".print-sheet:nth-child(12).skip")
    assert page.locator("#print-submit").is_disabled()
    page.click("#print-skip")
    assert "Last" in pdf(page, "sparse-end", 1)[0][0]
    assert page.input_value("#print-first") == "5567506"
    page.fill("#print-first", "1")
    page.press("#print-first", "Enter")
    ready(page)
    assert "First" in page.inner_text("#print-pages")


def dense(page):
    large(page, [card("Box"+str(i), i % 120 * 220, i // 120 * 110) for i in range(12000)])
    assert "416" in page.inner_text("#print-info")
    assert "Box0" in pdf(page, "dense", 12)[0][0]
    page.select_option("#print-limit", "2")
    ready(page)
    page.fill("#print-first", "415")
    page.click("#print-go")
    page.click("#print-style [value=mono]")
    last = pdf(page, "dense-end", 2, mono=True)
    assert "Box11999" in last[-1][0]
    assert page.locator(".print-sheet").count() == 2


def mixed(page):
    book = json.loads((ROOT / "docs/fixtures/Book-Swap.mgcanvas").read_bytes())
    png = (ROOT / "docs/images/map-it-out.png").read_bytes()
    book["assets"] = [dict(id="banner", mime="image/png", pixelWidth=1120, pixelHeight=300,
                           base64=base64.b64encode(png).decode())]
    book["objects"].append(dict(id="logo", kind="image", assetId="banner",
                                at=dict(x=252, y=514), width=448, height=120))
    load(page, book)
    page.evaluate("""() => {
        const revoke=URL.revokeObjectURL.bind(URL);
        window.released=new Set();
        URL.revokeObjectURL=url=>{released.add(url);revoke(url)};
    }""")
    page.keyboard.press("Control+p")
    opts = dict(images=1, pixels=(1120, 300))
    color = pdf(page, "mixed", 1, **opts)
    original = page.locator("#print-pages image").get_attribute("href")
    assert original.startswith("blob:") and not page.evaluate("url=>released.has(url)", original)
    assert "PPI" in page.inner_text("#print-caption")
    page.click("#print-style [value=mono]")
    assert pdf(page, "mixed-mono", 1, mono=True, **opts) == color
    assert page.evaluate("url=>released.has(url)", original)
    page.click("#print-style [value=color]")
    assert pdf(page, "mixed-restored", 1, **opts) == color
    page.click("#print-mode [value=tiles]")
    page.select_option("#print-ratio", label="150%")
    tiles = pdf(page, "mixed-tiles", 4, images=2, pixels=opts["pixels"], vectors=False)
    page.locator(".print-sheet input").nth(0).uncheck()
    page.click("#print-style [value=mono]")
    assert pdf(page, "mixed-tiles-mono", 3, mono=True, images=2, pixels=opts["pixels"], vectors=False) == tiles[1:]
    assert not page.locator(".print-sheet input").first.is_checked()
    last = page.locator("#print-pages image").first.get_attribute("href")
    page.keyboard.press("Escape")
    page.wait_for_function("url=>released.has(url)", arg=last)


def pictures(page):
    load(page, "M5AE-Image-Cache")
    page.keyboard.press("Control+p")
    for mode in ("color", "mono"):
        page.click(f"#print-style [value={mode}]")
        pdf(page, "pictures-"+mode, 1, images=45, pixels=(1500, 1000), mono=mode=="mono", vectors=False)
        assert page.locator("#print-pages image").evaluate_all("els=>new Set(els.map(el=>el.getAttribute('href'))).size") == 22


def desktop(page):
    page.click("#desktop-start")
    page.click('[data-workbench-command="project-print"]')
    page.wait_for_selector("#print-dialog")
    assert page.locator("#print-submit").is_disabled()
    page.keyboard.press("Escape")
    page.wait_for_selector("#print-dialog", state="detached")
    load(page, "Meeting-Room-Mobile-QA")
    page.keyboard.press("Control+p")
    a = pdf(page, "desktop", 1, images=1, pixels=(8, 5))
    assert "分辨率" in page.inner_text("#print-tip")
    page.click("#print-style [value=mono]")
    assert pdf(page, "desktop-mono", 1, images=1, pixels=(8, 5), mono=True) == a
    page.evaluate("window.print=()=>{window.printClicked=true}")
    page.click("#print-submit")
    assert page.evaluate("window.printClicked")
    page.keyboard.press("Escape")
    page.wait_for_selector("#print-dialog", state="detached")
    checks.native_menu(page, "project-print")
    ready(page)
    assert page.locator("#print-pages image").count() == 1


def exercise(context, url, action):
    failures = []
    page = context.new_page()
    page.on("pageerror", lambda error: failures.append(str(error)))
    page.goto(url)
    page.wait_for_selector("#canvas")
    action(page)
    assert not failures, failures


if __name__ == "__main__":
    run(["node", "scripts/print-preview/build.mjs"], cwd=ROOT, check=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        print("Chrome", browser.version)
        with browser.new_context(viewport=VIEWPORT) as context:
            exercise(context, (OUT / "preview.html").as_uri(), book_swap)
        with Popen(["node", "scripts/serve.mjs"], cwd=ROOT, text=True, stdout=PIPE, env={**os.environ, "PORT": "0"}) as server:
            try:
                address = server.stdout.readline().strip().removeprefix("Local preview ")
                assert address.startswith("http://127.0.0.1:")
                for case in (architecture, sparse, dense, mixed, pictures):
                    with browser.new_context(viewport=VIEWPORT) as context:
                        exercise(context, address, case)
            finally:
                server.terminate()
        if "--desktop" in sys.argv:
            sys.path.insert(0, str(ROOT / "scripts"))
            checks = importlib.import_module("check-react-browser")
            with checks.professional_context(browser, viewport=VIEWPORT) as context:
                handler, url = checks.desktop_route()
                context.route("**/*", handler)
                checks.install_windows_bridge(context)
                exercise(context, url+"?window=project-blank-print", desktop)
        browser.close()
