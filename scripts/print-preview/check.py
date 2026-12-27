"""Run after npm run build. Exercise the real editor and Chrome's PDF output, without a printer."""
import base64
from functools import partial
import importlib
from itertools import product
import json
import math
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


def pdf(page, name, count, paper=(297, 210), *, mono=False, images=0, pixels=None, vectors=True, widgets=False):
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
                if path.get("color") and not widgets:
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
            for xref, mask, *_ in sheet.get_images():
                if xref in pictures:
                    continue
                pictures.add(xref)
                pix = pymupdf.Pixmap(document, xref)
                assert pix.n in (1, 3)
                raw = pix.samples
                gray = pix.n == 1 or raw[0::3] == raw[1::3] == raw[2::3]
                if mono or name.startswith(("mixed", "transparent", "poster")):
                    assert gray == mono, (name, xref, gray)
                if mono:
                    # Chrome can write arbitrary RGB underneath fully transparent pixels.
                    channel = raw[::pix.n]
                    if mask:
                        alpha = pymupdf.Pixmap(document, mask).samples
                        assert len(alpha) == len(channel)
                        channel = (v for v, a in zip(channel, alpha) if a)
                    assert set(channel) <= {0,255}, (name,"nonbinary monochrome image")
                elif name.startswith("mixed"):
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


def drag_crop(page, x1, y1, x2, y2):
    box = page.locator("#print-source").bounding_box()
    page.mouse.move(box["x"] + box["width"] * x1, box["y"] + box["height"] * y1)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] * x2, box["y"] + box["height"] * y2)
    page.mouse.up()


def book_swap(page):
    # Emulate opening and cancelling the OS dialog without sending anything
    # to a printer. Inspect the exact nodes handed to the browser.
    page.evaluate("""() => {
        window.requests=[];
        window.print=()=>{
            window.dispatchEvent(new Event("beforeprint"));
            const pages=document.querySelector("body > #print-pages");
            requests.push([document.querySelector("#print-scope [aria-pressed=true]").value, pages.innerText]);
            window.dispatchEvent(new Event("afterprint"));
        };
    }""")
    v = page.evaluate("async()=>(await mgCanvasTools.callTool('canvas_read',{})).structuredContent.viewport")
    objects = {obj["id"]: obj for obj in json.loads((ROOT / "docs/fixtures/Book-Swap.mgcanvas").read_bytes())["objects"]}

    def screen_point(at, dx=0, dy=0):
        return {k: v["offset"][k] + (at[k] + delta)*v["zoom"] for k, delta in (("x", dx), ("y", dy))}

    page.locator("#canvas").click(position=screen_point(objects["prep"]["origin"]))
    page.click("#desktop-start")
    page.click('[data-workbench-command="project-print"]')
    capture = partial(pdf, page)
    direct = capture("selected-direct", 1)
    requests = page.evaluate("requests")
    assert len(requests) == 1 and requests[0][0] == "selected"
    assert "准备" in requests[0][1] and "场地" not in requests[0][1] and "交旧书" not in requests[0][1]
    page.click('#print-scope [value=all]')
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
    assert text == direct[0][0]
    assert "准备" in text and "交旧书" not in text
    page.click('#print-dialog button[value="mono"]')
    assert capture("selected-mono", 1, mono=True)[0][0] == text
    page.click('#print-dialog button[value="color"]')
    page.click('#print-dialog button[value="crop"]')
    drag_crop(page, .86, .985, .01, .823)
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
    page.select_option("#print-orientation", "portrait")
    page.select_option("#print-paper", index=1)
    capture("a3", 1, (297, 420))
    assert page.evaluate("requests.length") == 1
    page.select_option("#print-orientation", "landscape")
    page.select_option("#print-paper", index=0)
    page.keyboard.press("Escape")
    page.wait_for_selector("#print-dialog", state="detached")
    # Editing a label commits the latest text before taking the print snapshot.
    deposit = objects["deposit"]
    page.locator("#canvas").dblclick(position=screen_point(deposit["at"], deposit["width"]/2, deposit["height"]/2))
    page.keyboard.press("Control+a")
    page.keyboard.insert_text("新书交接")
    page.keyboard.press("Control+p")
    ready(page)
    assert "新书交接" in page.inner_text("#print-pages")
    assert page.evaluate("requests.length") == 2 and "新书交接" in page.evaluate("requests[1][1]")
    page.click("#print-close")
    page.wait_for_selector("#print-dialog", state="detached")
    assert page.evaluate("document.activeElement.id") == "canvas"
    page.keyboard.press("Control+p")
    ready(page)
    assert page.locator("#print-scope [value=selected]").is_enabled()
    assert page.evaluate("requests.length") == 3 and page.evaluate("requests[2][0]") == "selected"
    page.keyboard.down("Control")
    page.keyboard.down("p")
    page.keyboard.down("p")
    page.keyboard.up("p")
    page.keyboard.up("Control")
    assert page.evaluate("requests.length") == 4
    page.keyboard.press("Escape")
    page.wait_for_selector("#print-dialog", state="detached")


def architecture(page):
    load(page, "MG-Canvas-架构与流程/MG-Canvas-架构与流程")
    page.click("#desktop-start")
    page.click('[data-workbench-command="project-print"]')
    capture = partial(pdf, page)
    architecture = capture("architecture", 1)
    assert "pt" in page.inner_text("#print-tip")
    # A small type warning must not cover the size and position selectors.
    for height in (768, 630):
        page.set_viewport_size(dict(width=1366, height=height))
        position = page.locator("#print-position")
        if height == 630:
            position.scroll_into_view_if_needed()
        assert position.evaluate("""s=>{
            const r=s.getBoundingClientRect(), summary=document.querySelector('#print-summary').getBoundingClientRect();
            return r.bottom<=summary.top && summary.bottom<=innerHeight &&
                document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===s;
        }""")
    page.set_viewport_size(VIEWPORT)
    page.click('#print-dialog button[value="mono"]')
    assert capture("architecture-mono", 1, mono=True) == architecture
    page.click("#print-larger")
    assert not page.inner_text("#print-tip")
    budget = capture("budget-mono", 4, mono=True)
    page.click('#print-dialog button[value="color"]')
    assert capture("budget", 4) == budget
    page.select_option("#print-ratio", label="100%")
    capture("tiles-auto", 8, (210, 297))
    assert "4 × 2" in page.inner_text("#print-info")
    page.select_option("#print-orientation", "landscape")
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
    # These scenarios assert the exact indexes of a reference landscape grid.
    page.select_option("#print-orientation", "landscape")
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
    for value in ["0", "-1", "1.2", "5567507", ""]:
        page.fill("#print-first", value)
        page.press("#print-first", "Enter")
        assert page.locator("#print-first:invalid").count() == 1
        assert "Last" in page.inner_text("#print-pages")
    page.fill("#print-first", "1")
    page.press("#print-first", "Enter")
    ready(page)
    assert "First" in page.inner_text("#print-pages")


def diagonal(page):
    wire = {"id": "wire", "kind": "connector", "routing": "straight", "label": "Cross",
            "from": {"kind": "free", "point": {"x": 0, "y": 0}},
            "to": {"kind": "free", "point": {"x": 7100, "y": 4400}}}
    large(page, [wire])
    assert "49" in page.inner_text("#print-info")
    assert page.locator(".print-sheet:not(.skip)").evaluate_all("els=>els.map(e=>+e.dataset.index+1)") == [1, 8, 9]
    pdf(page, "diagonal", 3, vectors=False)
    with pymupdf.open(OUT / "diagonal.pdf") as doc:
        for sheet in doc:
            assert min(sheet.get_pixmap().samples) < 200, sheet.number
    page.click("#print-skip")
    ready(page)
    assert page.input_value("#print-first") == "16"
    assert "Cross" in page.inner_text("#print-pages")


def viewport(page):
    page.evaluate("()=>{window.print=()=>{window.called=true}}")
    load(page, dict(format="mg-canvas.project", version=3, title="View", id="view",
                    objects=[card("Left", -3000, -32), card("Middle", -70, -32), card("Right", 2850, -32)]))
    page.click("#zoom-in")
    page.click("#zoom-in")
    read = "async()=>(await mgCanvasTools.callTool('canvas_read',{})).structuredContent.viewport.bounds"
    bounds = page.evaluate(read)
    page.keyboard.press("Control+p")
    ready(page)
    assert not page.evaluate("window.called")
    page.click("#print-scope [value=view]")
    text = pdf(page, "viewport", 1)[0][0].strip()
    assert text == "Middle", text
    x, y, w, h = map(float, page.locator(".print-sheet>svg").get_attribute("viewBox").split())
    assert abs(bounds["min"]["x"] - x) + abs(bounds["min"]["y"] - y) < .001
    assert abs(bounds["max"]["x"] - x - w) + abs(bounds["max"]["y"] - y - h) < .001
    page.click("#print-scope [value=crop]")
    assert page.is_checked("#print-crop-view")
    page.keyboard.press("Escape")
    page.wait_for_selector("#print-picker", state="hidden")
    assert page.get_attribute("#print-scope [value=view]", "aria-pressed") == "true"
    page.keyboard.press("Escape")
    page.wait_for_selector("#print-dialog", state="detached")
    assert page.evaluate(read) == bounds


def sidebar(page):
    load(page, dict(format="mg-canvas.project", version=3, title="Side", id="side",
                    objects=[card("Left", -900, 0), card("Visible", -80, 0), card("Right", 740, 0)]))
    # The floating layers menu leaves the viewport intact. Selecting the middle
    # card opens the docked properties panel and covers the rightmost card.
    page.locator("#canvas").click()
    page.wait_for_selector("#mind-quick-panel")
    page.evaluate("()=>{window.print=()=>{}}")
    read = "async()=>(await mgCanvasTools.callTool('canvas_read',{})).structuredContent.viewport"
    camera = page.evaluate(read)
    assert camera["usableWidth"] < camera["width"]
    page.keyboard.press("Control+p")
    ready(page)
    page.click("#print-scope [value=view]")
    current = pdf(page, "sidebar", 1)
    assert current[0][0].split() == ["Left", "Visible"]
    x, y, w, h = map(float, page.get_attribute(".print-sheet>svg", "viewBox").split())
    assert abs(w * camera["zoom"] - camera["usableWidth"]) < .001
    assert abs(x - camera["bounds"]["min"]["x"]) < .001
    page.click("#print-scope [value=crop]")
    assert page.is_checked("#print-crop-view")
    box = list(map(float, page.get_attribute("#print-source svg", "viewBox").split()))
    assert max(abs(a-b) for a, b in zip(box, (x, y, w, h))) < .001
    page.click("#print-apply")
    assert pdf(page, "sidebar-crop", 1) == current
    page.click("#print-style [value=mono]")
    assert pdf(page, "sidebar-mono", 1, mono=True) == current
    page.click("#print-close")
    page.wait_for_selector("#print-dialog", state="detached")
    assert page.is_visible("#mind-quick-panel") and page.evaluate(read) == camera


def crop_navigation(page):
    load(page, json.loads((OUT / "mixed.mgcanvas").read_bytes()))
    page.keyboard.press("Control+p")
    ready(page)
    page.click("#print-scope [value=crop]")
    page.wait_for_selector("#print-source svg")
    def frame():
        return page.locator("#print-crop").bounding_box()
    def view():
        return list(map(float, page.get_attribute("#print-source svg", "viewBox").split()))
    def world():
        x, y, w, h = view()
        outer, inner = page.locator("#print-source").bounding_box(), frame()
        return (x + (inner["x"]-outer["x"])*w/outer["width"], y + (inner["y"]-outer["y"])*h/outer["height"],
                inner["width"]*w/outer["width"], inner["height"]*h/outer["height"])
    def same(a, b):
        assert max(abs(x-y) for x, y in zip(a, b)) < .1, (a, b)
    first = view()
    drag_crop(page, .10, .20, .50, .62)
    original = frame()
    drag_crop(page, .30, .40, .40, .45)
    moved = frame()
    assert moved["x"] > original["x"] and moved["y"] > original["y"]
    same([moved["width"], moved["height"]], [original["width"], original["height"]])
    region = world()
    page.mouse.wheel(0, -180)
    page.wait_for_function("()=>document.querySelector('#print-map-fit').textContent.includes('%')")
    zoomed = view()
    assert zoomed[2] < first[2]
    same(region, world())
    page.keyboard.down("Space")
    drag_crop(page, .47, .50, .25, .34)
    page.keyboard.up("Space")
    assert view()[0] > zoomed[0]
    same(region, world())
    page.click("#print-pan")
    drag_crop(page, .45, .50, .6, .56)
    same(region, world())
    page.click("#print-draw")
    page.click("#print-map-locate")
    handle = page.locator("#print-crop [data-edge=se]").bounding_box()
    page.mouse.move(handle["x"]+9, handle["y"]+9)
    page.mouse.down()
    page.mouse.move(handle["x"]-42, handle["y"]-58)
    page.mouse.up()
    adjusted = world()
    same(region[:2], adjusted[:2])
    assert adjusted[2] < region[2] and adjusted[3] < region[3]
    saved = view()
    page.screenshot(path=OUT / "crop-handles.png")
    page.click("#print-apply")
    printed = pdf(page, "crop-adjusted", 1)
    same(adjusted, map(float, page.get_attribute(".print-sheet>svg", "viewBox").split()))
    page.click("#print-reframe")
    same(saved, view())
    same(adjusted, world())
    page.mouse.move(frame()["x"] + 30, frame()["y"] + 30)
    page.mouse.down()
    page.mouse.move(frame()["x"] + 90, frame()["y"] + 80)
    page.keyboard.press("Escape")
    page.mouse.up()
    same(adjusted, world())
    page.click("#print-map-fit")
    same(first, view())
    page.click("#print-map-more")
    page.click("#print-map-less")
    same(first, view())
    page.set_viewport_size({"width": 390, "height": 658})
    page.wait_for_function("()=>document.querySelector('#print-source').clientWidth<=390")
    assert page.locator("#print-picker").evaluate("el=>el.scrollWidth<=el.clientWidth")
    page.screenshot(path=OUT / "crop-narrow.png")
    page.click("#print-cancel")
    page.set_viewport_size(VIEWPORT)
    page.locator("#print-stage").hover()
    page.keyboard.down("Control")
    page.mouse.wheel(0, -260)
    page.keyboard.up("Control")
    page.wait_for_selector("#print-stage.pannable")
    stage = page.locator("#print-stage")
    before = stage.evaluate("s=>s.scrollLeft")
    rect = stage.bounding_box()
    page.mouse.move(rect["x"]+520, rect["y"]+250)
    page.mouse.down()
    page.mouse.move(rect["x"]+460, rect["y"]+210)
    page.mouse.up()
    assert stage.evaluate("s=>s.scrollLeft") > before
    assert pdf(page, "crop-panned", 1) == printed


def huge_crop(page):
    load(page, dict(format="mg-canvas.project", version=3, title="Crop", id="crop",
                    objects=[card("Left", -1000000, 0), card("Middle", -80, 0),
                             card("Near", 280, 0), card("Right", 999840, 0)]))
    read = "async()=>(await mgCanvasTools.callTool('canvas_read',{})).structuredContent.viewport"
    for _ in range(40):
        if page.evaluate(read)["zoom"] >= .8:
            break
        page.click("#zoom-in")
    camera = page.evaluate(read)
    assert camera["zoom"] >= .8
    page.keyboard.press("Control+p")
    ready(page)
    page.click("#print-scope [value=crop]")
    source = page.locator("#print-source svg")
    assert float(source.get_attribute("viewBox").split()[2]) >= 2000000
    page.check("#print-crop-view")
    assert abs(float(source.get_attribute("viewBox").split()[2]) - camera["width"] / camera["zoom"]) < .001
    assert "Middle" in source.text_content() and "Near" in source.text_content()
    drag_crop(page, .39, .37, .61, .65)
    page.screenshot(path=OUT / "viewport-picker.png")
    page.click("#print-apply")
    result = pdf(page, "viewport-crop", 1)
    assert result[0][0].strip() == "Middle"
    page.click("#print-reframe")
    assert page.is_checked("#print-crop-view")
    page.uncheck("#print-crop-view")
    page.click("#print-cancel")
    assert pdf(page, "viewport-cancel", 1) == result
    page.click("#print-close")
    page.wait_for_selector("#print-dialog", state="detached")
    assert page.evaluate(read) == camera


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
    page.click("#print-scope [value=crop]")
    page.wait_for_selector("#print-source canvas")
    for _ in range(4):
        page.click("#print-map-more")
    page.wait_for_selector("#print-source svg")
    assert "Box" in page.text_content("#print-source svg")
    assert page.locator("#print-source text").count() < 2000
    page.click("#print-map-fit")
    page.wait_for_selector("#print-source canvas")
    page.click("#print-cancel")
    assert page.input_value("#print-first") == "415"


def direct_image(page):
    load(page, json.loads((OUT / "mixed.mgcanvas").read_bytes()))
    camera = page.evaluate("async()=>(await mgCanvasTools.callTool('canvas_read',{})).structuredContent.viewport")
    page.locator("#canvas").click(position=dict(x=camera["offset"]["x"] + 425*camera["zoom"],
                                                y=camera["offset"]["y"] + 565*camera["zoom"]))
    page.evaluate("""() => {
        const decode=SVGImageElement.prototype.decode;
        window.calls=[];
        SVGImageElement.prototype.decode=async function(){
            await decode.call(this);
            await new Promise(resolve=>window.resumeImage=resolve);
        };
        window.print=()=>calls.push(document.querySelectorAll("#print-pages image").length);
    }""")
    page.keyboard.press("Control+p")
    page.wait_for_function("()=>!!window.resumeImage")
    assert page.is_disabled("#print-submit") and page.evaluate("calls.length") == 0
    page.evaluate("resumeImage()")
    ready(page)
    assert page.evaluate("calls") == [1]
    pdf(page, "direct-image", 1, images=1, pixels=(1120, 300), vectors=False)
    page.click("#print-close")
    page.wait_for_selector("#print-dialog", state="detached")
    page.evaluate("window.resumeImage=null")
    page.keyboard.press("Control+p")
    page.wait_for_function("()=>!!window.resumeImage")
    page.keyboard.press("Escape")
    page.wait_for_selector("#print-dialog", state="detached")
    page.evaluate("async()=>{resumeImage();await new Promise(requestAnimationFrame)}")
    assert page.evaluate("calls") == [1]


def mixed(page):
    load(page, json.loads((OUT / "mixed.mgcanvas").read_bytes()))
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
    pdf(page, "mixed-efficient", 3, (210, 297), images=2, pixels=opts["pixels"], vectors=False)
    page.select_option("#print-orientation", "landscape")
    tiles = pdf(page, "mixed-tiles", 4, images=2, pixels=opts["pixels"], vectors=False)
    page.locator(".print-sheet input").nth(0).uncheck()
    page.click("#print-style [value=mono]")
    assert pdf(page, "mixed-tiles-mono", 3, mono=True, images=2, pixels=opts["pixels"], vectors=False) == tiles[1:]
    assert not page.locator(".print-sheet input").first.is_checked()
    page.locator(".print-sheet input").last.uncheck()
    page.evaluate("""() => {
        document.querySelector('#print-style [value=color]').click();
        document.querySelector('#print-style [value=mono]').click();
    }""")
    ready(page)
    checks = page.locator(".print-sheet input")
    assert checks.evaluate_all("els=>els.map(e=>e.checked)") == [False, True, True, False]
    page.select_option("#print-limit", "2")
    ready(page)
    page.click("#print-next")
    ready(page)
    assert checks.evaluate_all("els=>els.map(e=>e.checked)") == [True, False]
    page.click("#print-prev")
    ready(page)
    assert checks.evaluate_all("els=>els.map(e=>e.checked)") == [False, True]
    page.select_option("#print-limit", "4")
    ready(page)
    assert pdf(page, "mixed-return", 2, mono=True, images=1, pixels=opts["pixels"], vectors=False) == tiles[1:3]
    page.select_option("#print-overlap", label="10 mm")
    ready(page)
    assert checks.evaluate_all("els=>els.every(e=>e.checked)")
    last = page.locator("#print-pages image").first.get_attribute("href")
    page.keyboard.press("Escape")
    page.wait_for_function("url=>released.has(url)", arg=last)


def table(columns, rows, rotation=0):
    return dict(id="sheet", kind="table", at=dict(x=-150, y=-180), width=96*columns,
                height=60*rows, rotation=rotation,
                cells=[[dict(text=f"{r+1}C{c+1:02d}", style=dict(fontSize=15,
                             background="#cdebef" if c//2 % 2 == 0 else "#ffbfa8"))
                        for c in range(columns)] for r in range(rows)])


def cell_marks(page):
    load(page, dict(format="mg-canvas.project", version=3, title="Grid", id="grid", objects=[table(4, 3)]))
    page.keyboard.press("Control+p")
    color = pdf(page, "cells", 1)
    page.click("#print-style [value=mono]")
    assert pdf(page, "cells-mono", 1, mono=True) == color
    assert page.locator("#print-pages .mono-mark:visible").count() == 12
    assert not page.locator("#print-pages g[clip-path] .mono-mark").count()
    assert all(f"{r}C{c:02d}" in color[0][0] for r in range(1, 4) for c in range(1, 5))


def rotated_table(page):
    large(page, [table(40, 2, math.pi/4)])
    assert page.locator(".print-sheet:not(.skip)").evaluate_all("els=>els.map(e=>+e.dataset.index+1)") == [1, 4, 5, 8, 11, 12]
    color = pdf(page, "rotated-grid", 6)
    page.click("#print-style [value=mono]")
    assert pdf(page, "rotated-grid-mono", 6, mono=True) == color
    page.click("#print-skip")
    ready(page)
    assert page.input_value("#print-first") == "15"
    last = pdf(page, "rotated-grid-end", 1, mono=True)
    assert "2C40" in last[0][0]
    cells = {word for text, _ in color + last for word in re.findall(r"[12]C\d\d", text)}
    assert cells == {f"{r}C{c:02d}" for r in range(1, 3) for c in range(1, 41)}


def png(path, width, height):
    return dict(id="png", mime="image/png", pixelWidth=width, pixelHeight=height,
                base64=base64.b64encode((ROOT / path).read_bytes()).decode())


def rotated_image(page, with_label=False):
    poster = dict(id="poster", kind="image", assetId="png", at=dict(x=0, y=0), width=3100, height=831, rotation=math.pi/4)
    objects = [poster, card("Corner", 2540, -730)] if with_label else [poster]
    load(page, dict(format="mg-canvas.project", version=3, title="Poster", id="poster",
                    objects=objects, assets=[png("docs/images/map-it-out.png", 1120, 300)]))
    page.keyboard.press("Control+p")
    ready(page)
    page.select_option("#print-orientation", "landscape")
    if with_label:
        # The image's bounding box covers the label but the image itself does not.
        page.click("#print-scope [value=crop]")
        page.wait_for_selector("#print-source svg")
        drag_crop(page, .97, .03, .8, .2)
        page.click("#print-apply")
        result = pdf(page, "corner", 1)
        assert result[0][0].strip() == "Corner" and "PPI" not in page.inner_text("#print-caption")
        page.click("#print-style [value=mono]")
        assert pdf(page, "corner-mono", 1, mono=True) == result
        return
    page.click("#print-mode [value=tiles]")
    ready(page)
    transforms = {}
    for mode in ("color", "mono"):
        page.click(f"#print-style [value={mode}]")
        name = "poster-" + mode
        pdf(page, name, 10, mono=mode=="mono", images=10, pixels=(1120, 300), vectors=False)
        active = page.locator(".print-sheet:not(.skip)").evaluate_all("els=>els.map(e=>+e.dataset.index+1)")
        assert active == [1, 2, 4, 5, 6, 7, 8, 9, 11, 12], active
        with pymupdf.open(OUT / (name+".pdf")) as doc:
            assert all(min(sheet.get_pixmap().samples) < 200 for sheet in doc)
            # Reassemble the image in physical coordinates. A4 landscape with
            # 10 mm margins and 5 mm overlap advances by 272 x 185 mm per tile.
            transforms[mode] = [sheet.get_image_info()[0]["transform"] for sheet in doc]
            for index, matrix in zip(active, transforms[mode]):
                row, col = divmod(index - 1, 3)
                offset = (0, 0, 0, 0, 272 * col, 185 * row)
                error = max(abs((v - first) * 25.4 / 72 + delta)
                            for v, first, delta in zip(matrix, transforms[mode][0], offset))
                assert error < 25.4 / 96, (mode, index, error)
    assert transforms["color"] == transforms["mono"]
    page.click("#print-scope [value=crop]")
    page.wait_for_selector("#print-source svg")
    drag_crop(page, .97, .03, .8, .2)
    assert page.is_disabled("#print-apply") and page.is_visible("#print-crop-empty")
    drag_crop(page, .45, .45, .63, .57)
    assert page.is_enabled("#print-apply") and not page.is_visible("#print-crop-empty")
    page.click("#print-apply")
    pdf(page, "poster-crop", 1, mono=True, images=1, pixels=(1120, 300), vectors=False)


def transparent(page):
    bg = dict(id="bg", kind="shape", at=dict(x=0, y=0), width=1000, height=500, fill="#dae8fd", stroke="#551177")
    pic = dict(id="photo", kind="image", assetId="png", at=dict(x=228, y=42), width=360, height=360, rotation=.22)
    load(page, dict(format="mg-canvas.project", version=3, title="Alpha", id="alpha",
                    objects=[bg, pic, card("Text", 30, 100)], assets=[png("app/brand-icon.png", 128, 128)]))
    page.keyboard.press("Control+p")
    masks = []
    for mode in ("color", "mono"):
        page.click(f"#print-style [value={mode}]")
        name = "transparent-" + mode
        pdf(page, name, 1, mono=mode=="mono", images=1, pixels=(128, 128))
        with pymupdf.open(OUT / (name+".pdf")) as doc:
            mask = doc[0].get_images()[0][1]
            assert mask
            masks.append(pymupdf.Pixmap(doc, mask).samples)
    assert masks[0] == masks[1] and {0, 255} < set(masks[0])


def svg_image(page, styled=False):
    style = "<style>rect{fill:#008088}</style>" if styled else ""
    source = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">'
              + style + '<rect x="1" y="1" width="22" height="22" fill="#1b55ff"/>'
              '<circle cx="12" cy="12" r="9" fill="#ffe815"/><path d="M4 18L12 4L20 18Z" fill="#009940"/></svg>')
    resource = dict(id="icon", mime="image/svg+xml", pixelWidth=24, pixelHeight=24,
                    base64=base64.b64encode(source.encode()).decode())
    img = dict(id="logo", kind="image", assetId="icon", at=dict(x=0, y=0), width=650, height=650)
    # The first placement is intentionally tiny. Both placements must use
    # the resolution required for the large one, regardless of drawing order.
    thumb = [dict(img,id="thumb",at=dict(x=200,y=710),width=30,height=30)] if styled else []
    load(page, dict(format="mg-canvas.project", version=3, title="SVG", id="diagram",
                    objects=[card("Label", 0, 710), *thumb, img], assets=[resource]))
    page.keyboard.press("Control+p")
    prefix = "styled-svg" if styled else "icon"
    color = pdf(page, prefix, 1, (210, 297))
    page.click("#print-style [value=mono]")
    assert pdf(page, prefix+"-mono", 1, (210, 297), mono=True, images=2*int(styled)) == color
    assert "PPI" not in page.inner_text("#print-caption")
    if styled:
        with pymupdf.open(OUT / (prefix+"-mono.pdf")) as doc:
            image = max(doc[0].get_image_info(),key=lambda im:pymupdf.Rect(im["bbox"]).width)
            assert image["width"] * 72 / pymupdf.Rect(image["bbox"]).width > 290


def pictures(page):
    load(page, "M5AE-Image-Cache")
    page.evaluate("""() => {
        const encode = HTMLCanvasElement.prototype.toBlob;
        window.photoEncodes = 0;
        HTMLCanvasElement.prototype.toBlob = function(...args) {
            if (this.width === 1500 && this.height === 1000) window.photoEncodes++;
            return encode.apply(this, args);
        };
    }""")
    page.keyboard.press("Control+p")
    for mode in ("color", "mono"):
        page.click(f"#print-style [value={mode}]")
        pdf(page, "pictures-"+mode, 1, images=45, pixels=(1500, 1000), mono=mode=="mono", vectors=False)
        assert page.locator("#print-pages image").evaluate_all("els=>new Set(els.map(el=>el.getAttribute('href'))).size") == 22
    assert page.evaluate("photoEncodes") == 22
    for mode in ("color", "mono"):
        page.click(f"#print-style [value={mode}]")
        ready(page)
    assert page.evaluate("photoEncodes") == 22


def placement(page):
    # Use the image as a physical registration mark in an otherwise vector drawing.
    image = dict(id="logo", kind="image", assetId="png", at=dict(x=0, y=280), width=224, height=60)
    load(page, dict(format="mg-canvas.project", version=3, id="placement", title="Layout",
                    objects=[card("Start", 32, 0), image, card("End", 32, 536)],
                    assets=[png("docs/images/map-it-out.png", 1120, 300)]))
    page.keyboard.press("Control+p")
    ready(page)
    assert page.input_value("#print-orientation") == "auto"
    assert "A4 纵向" in page.inner_text("#print-instructions")
    assert "277.0 mm" in page.inner_text("#print-size")
    opts = dict(images=1, pixels=(1120, 300))
    original = pdf(page, "auto-tall", 1, (210, 297), **opts)
    assert "Start" in original[0][0] and "End" in original[0][0]
    page.select_option("#print-fill", "75")
    ready(page)
    href = page.get_attribute("#print-pages image", "href")
    for index in range(9):
        page.select_option("#print-position", str(index))
        assert page.get_attribute("#print-pages image", "href") == href
        name = f"placed-{index}"
        pdf(page, name, 1, (210, 297), **opts)
        # Compare preview geometry against both physical sheet margins and
        # the embedded image matrix. The crop includes 8 units of padding.
        x, y, w, h = page.locator(".print-sheet>svg").evaluate("""s=>{
            const r=s.getBoundingClientRect(), p=s.parentElement.getBoundingClientRect();
            return [(r.x-p.x)*210/p.width,(r.y-p.y)*297/p.height,r.width*210/p.width,r.height*297/p.height]
        }""")
        scale = .75 * 277 / 616
        expected = [10 + (190 - 240*scale) * (index % 3)/2, 10 + (277 - 616*scale) * (index // 3)/2,
                    240*scale, 616*scale]
        assert max(abs(a-b) for a, b in zip([x, y, w, h], expected)) < .05, (index, x, y, w, h)
        with pymupdf.open(OUT / (name+".pdf")) as doc:
            rect = doc[0].get_image_info()[0]["bbox"]
            corners = [x+8*scale, y+288*scale, x+232*scale, y+348*scale]
            assert max(abs(a*25.4/72-b) for a, b in zip(rect, corners)) < .35, (index, rect, corners)
    page.click("#print-style [value=mono]")
    pdf(page, "placed-mono", 1, (210, 297), mono=True, **opts)
    page.select_option("#print-orientation", "landscape")
    pdf(page, "placed-horizontal", 1, mono=True, **opts)
    page.click("#print-mode [value=tiles]")
    ready(page)
    assert page.is_hidden("#print-single")
    page.click("#print-mode [value=fit]")
    ready(page)
    assert page.input_value("#print-position") == "8" and page.input_value("#print-fill") == "75"
    page.select_option("#print-orientation", "auto")
    page.select_option("#print-fill", "100")
    page.select_option("#print-position", "4")
    assert pdf(page, "auto-tall-mono", 1, (210, 297), mono=True, **opts) == original


def board_detail():
    return dict(format="mg-canvas.project",version=3,id="details",objects=[
        dict(card("Roomy",20,20),labelFontSize=16,strokeWidth=2,width=240,height=84),
        dict(card("TwoLines",360,20),label="保留\n两行",strokeWidth=2,labelFontSize=16,height=84,rotation=.12),
        dict(card("Tight",610,20),label="会议室预约清单",width=130,labelFontSize=16,fill="#8cd4fa",strokeWidth=0),
        dict(id="wire",kind="connector",routing="straight",label="Check",strokeWidth=2,linePattern="dashed",**{
            "from":dict(kind="free",point=dict(x=10,y=190)),"to":dict(kind="free",point=dict(x=760,y=190))}),
        dict(id="plain",kind="text",at=dict(x=20,y=260),width=240,height=68,heightMode="fixed",text="Text",fontSize=16),
        dict(id="card",kind="shape",at=dict(x=315,y=258),width=415,height=170,content=dict(kind="markdown",fontSize=16),
             label="**重点** 保留原始分行\n\n[资料](https://example.org)\n\n---\n\n测试内容"),
        dict(table(3,2),at=dict(x=20,y=380),rotation=-.09),
        dict(id="ink",kind="ink",brushVersion=1,at=dict(x=5,y=570),baseWidth=2,color="#334477",samples=[[0,0,.12],[54,-32,.4],[104,8,.9]]),
        dict(id="path",kind="path",at=dict(x=210,y=557),vertices=[dict(x=0,y=0),dict(x=120,y=20)],closed=False,stroke="#123456",strokeWidth=2)
    ])


def detail_samples(page):
    def data():
        return page.locator(".print-sheet").first.evaluate("""el=>({
          box:el.querySelector('svg').getAttribute('viewBox'),
          frames:[...el.querySelectorAll('rect[stroke]')].map(r=>[r.x.baseVal.value,r.y.baseVal.value,
                  r.width.baseVal.value,r.height.baseVal.value]),
          labels:[...el.querySelectorAll('tspan')].map(t=>t.textContent),
          dash:el.querySelector('[stroke-dasharray]').getAttribute('stroke-dasharray'),
          pressure:el.querySelector('path[opacity="1"]').getAttribute('d'),
          scale:[...el.querySelectorAll('[data-paper-scale]')].map(t=>[t.textContent,+t.dataset.paperScale])
        })""")

    def sizes(name):
        with pymupdf.open(OUT / (name+".pdf")) as doc:
            page = doc[0]
            fonts = {s["text"].strip():s["size"] for b in page.get_text("dict", flags=pymupdf.TEXTFLAGS_TEXT)["blocks"]
                     for ln in b["lines"] for s in ln["spans"]}
            strokes = [path["width"]*25.4/72 for path in page.get_drawings() if path.get("color")]
            return fonts, max(strokes)

    load(page, board_detail())
    read = "async()=>(await mgCanvasTools.callTool('canvas_read')).structuredContent"
    before = page.evaluate(read)
    page.keyboard.press("Control+p")
    ready(page)
    assert page.is_checked("#print-enhance")
    page.click("#print-mode [value=tiles]")
    page.select_option("#print-ratio", label="50%")
    ready(page)
    adjusted = data()
    color = pdf(page, "detail-enhanced", 1)
    panel = page.locator('#print-pages rect[fill="#8cd4fa" i]')
    assert panel.evaluate("e=>getComputedStyle(e).stroke") == "none"
    # Text stays searchable and the two original lines stay on separate baselines.
    enhanced, weight = sizes("detail-enhanced")
    assert 7.96 < enhanced["Roomy"] < 8.04 and 7.96 < enhanced["Text"] < 8.04
    assert "保留" in enhanced and "两行" in enhanced
    assert enhanced["会议室预约清单"] < 6.2 and .365 < weight < .385
    assert enhanced["1C01"] > 5.8 and enhanced["重点"] > 6.3
    assert page.locator("#print-pages [data-paper-box]").evaluate_all("""els=>els.every(el=>{
        const [x,y,w,h]=el.dataset.paperBox.split(' ').map(Number);
        if(!el.dataset.paperScale)return true;
        const b=el.getBBox(), m=el.parentElement.getCTM().inverse().multiply(el.getCTM());
        return b.x*m.a+m.e>=x-.3 && b.y*m.d+m.f>=y-.3 &&
            (b.x+b.width)*m.a+m.e<=x+w+.3 && (b.y+b.height)*m.d+m.f<=y+h+.3;
    })""")
    page.click("#print-more")
    page.click("#print-style [value=mono]")
    assert pdf(page, "detail-mono", 1, mono=True) == color
    assert panel.evaluate("e=>getComputedStyle(e).stroke") == "rgb(0, 0, 0)"
    page.uncheck("#print-enhance")
    ready(page)
    original = data()
    assert not original["scale"]
    for key in ("box", "frames", "labels"):
        assert adjusted[key] == original[key]
    assert original["dash"] != adjusted["dash"] and original["pressure"] != adjusted["pressure"]
    pdf(page, "detail-original", 1, mono=True)
    normal, normal_weight = sizes("detail-original")
    assert 5.95 < normal["Roomy"] < 6.05 and .26 < normal_weight < .27
    page.check("#print-enhance")
    page.click("#print-style [value=color]")
    assert pdf(page, "detail-reset", 1) == color
    # Manual tiling uses the unadjusted minimum (3.75 pt at 50%) too.
    assert "8 pt" in page.inner_text("#print-larger")
    page.click("#print-larger")
    ready(page)
    assert page.input_value("#print-ratio") == "107%"
    assert not page.inner_text("#print-tip") and page.is_hidden("#print-larger")
    page.click("#print-close")
    page.wait_for_selector("#print-dialog", state="detached")
    after = page.evaluate(read)
    assert (before["revision"], before["objects"]) == (after["revision"], after["objects"])


def controls(page):
    project = json.loads((OUT / "controls.mgcanvas").read_bytes())
    # A changed option, a selected radio option and a rotated switch must survive
    # detached rendering even when the canvas has dropped every native face.
    objects = {o["id"]:o for o in project["objects"]}
    objects["control-select"]["interaction"]["value"] = "已完成"
    objects["control-switch"]["rotation"] = .08
    load(page, project)
    page.wait_for_selector(".mc-layer .mc-widget")
    for _ in range(11):
        page.click("#zoom-out")
    page.wait_for_selector(".mc-layer .mc-widget", state="detached")
    page.keyboard.press("Control+p")
    ready(page)
    page.click("#print-mode [value=tiles]")
    page.select_option("#print-ratio", label="50%")
    color = pdf(page, "controls", 1, widgets=True)
    panels = page.locator("#print-pages .paper-control")
    assert panels.count() == len(project["objects"])-2  # section and drawing hotspot
    assert not panels.locator(".mc-edit,[name],[id]").count()
    assert panels.locator('.mc-widget:not([inert])').count() == 0
    assert panels.locator('input[role=switch]:checked').count() == 1
    assert panels.locator('input[type=radio]:checked').count() == 1
    assert panels.locator("select").input_value() == "已完成"
    assert panels.locator('input[type=range]').input_value() == "50"
    assert panels.locator("progress").evaluate("el=>el.value") == 60
    assert page.locator("#print-pages .paper-control[transform]").count() == 1
    button = panels.locator("[data-kind=button] .mc-action")
    face = "el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).color,getComputedStyle(el).borderRadius]"
    original = button.evaluate(face)
    assert original == ["rgb(255, 96, 0)", "rgb(0, 0, 0)", "10px"]
    assert all(text in color[0][0] for text in ("60%", "12", "已完成", "开发", "测试"))
    page.click("#print-style [value=mono]")
    assert button.evaluate(face) == ["rgb(255, 255, 255)", "rgb(0, 0, 0)", "10px"]
    assert pdf(page, "controls-mono", 1, mono=True, widgets=True) == color
    page.click("#print-style [value=color]")
    page.uncheck("#print-enhance")
    ready(page)
    assert button.evaluate(face) == original
    assert panels.locator("select").input_value() == "已完成"


def control_styles(page):
    project = json.loads((OUT / "control-styles.mgcanvas").read_bytes())
    count = len(project["objects"])
    toggle = next(o for o in project["objects"] if o["interaction"]["kind"]=="switch")
    button = next(o for o in project["objects"] if o["interaction"]["kind"]=="button")
    button.update(fill="#013488",stroke="#011241",cornerRadius=2)
    button["interaction"].update(target={"id":toggle["id"]},field="value",command="toggle")
    load(page, project)
    page.wait_for_function("n=>document.querySelectorAll('.mc-layer .mc-widget').length===n", arg=count)
    page.mouse.move(1,1)
    page.keyboard.press("Control+p")
    ready(page)
    # Compare actual layouts, not just captions. The dialog's nav, button
    # and label rules must not override any of the library variants.
    layout = """root=>{
        const props=['width','height','borderRadius','backgroundColor','color','fontSize',
                     'fontWeight','fontFamily','padding','margin','display','fill','stroke','accentColor'];
        const snapshot=widget=>[...widget.querySelectorAll('.mc-face,.mc-face *:not(.mc-pick-list *,.mc-pick-list),.mc-feedback')]
          .map(el=>[el.localName,el.type,el.value,el.checked,...props.map(k=>getComputedStyle(el)[k])]);
        return Object.fromEntries([...document.querySelectorAll(root+' .mc-widget')]
          .map(w=>[w.dataset.kind+'/'+w.querySelector('.mc-face').dataset.variant,snapshot(w)]));
    }"""
    live = page.evaluate(layout, ".mc-layer")
    assert len(live) == count and live == page.evaluate(layout, "#print-pages")
    for mode in ("color","mono"):
        page.click(f"#print-style [value={mode}]")
        ready(page)
        pressed = page.locator('#print-pages .mc-action[aria-pressed=true]')
        style = pressed.evaluate("e=>[getComputedStyle(e).backgroundColor,getComputedStyle(e).color,getComputedStyle(e).borderRadius]")
        assert style == ["rgb(1, 52, 136)" if mode=="color" else "rgb(0, 0, 0)", "rgb(255, 255, 255)", "2px"]
        path = OUT / ("control-styles-"+mode+".pdf")
        page.pdf(path=path,prefer_css_page_size=True,print_background=mode=="color")
        with pymupdf.open(path) as doc:
            assert len(doc)==1
            sheet=doc[0]
            assert all(text in sheet.get_text() for text in ["按钮","步骤条","标签页","60%"])
            if mode=="mono":
                for p in sheet.get_drawings():
                    for color in [p.get("fill"),p.get("color")]:
                        assert not color or color in [(0,0,0),(1,1,1)], color
                for b in sheet.get_text("dict",flags=pymupdf.TEXTFLAGS_TEXT)["blocks"]:
                    for ln in b["lines"]:
                        assert all(s["color"] in [0,0xffffff] for s in ln["spans"])
        print("Checked",count,"control styles in",mode,"preview and PDF")
    page.click("#print-close")
    page.wait_for_selector("#print-dialog",state="detached")
    assert live == page.evaluate(layout, ".mc-layer")


def readable_tiles(page):
    # Two distant objects force more than four sheets.
    objects = [dict(card("First",0,0),labelFontSize=16),dict(card("Last",6760,0),labelFontSize=16)]
    load(page, dict(format="mg-canvas.project", version=3, id="readable", objects=objects))
    page.keyboard.press("Control+p")
    ready(page)
    assert "8 pt" in page.inner_text("#print-larger")
    page.click("#print-larger")
    ready(page)
    assert page.input_value("#print-ratio") == "67%"
    assert not page.inner_text("#print-tip")
    assert page.locator(".print-sheet:not(.skip)").count() == 2
    readable = pdf(page,"readable",2)
    assert "First" in readable[0][0] and "Last" in readable[1][0]
    page.locator(".print-sheet input").last.uncheck()
    page.uncheck("#print-enhance")
    ready(page)
    assert page.locator(".print-sheet:not(.skip)").count() == 1


def object_contrast(page):
    # Check ink over text, a filled closed path, a pale logo, overlapping dark
    # fills, and live vs. static timer faces on the same sheet as a section.
    objects = [
        dict(id="area",kind="section",title="打印检查",description="区域与对象",at=dict(x=0,y=0),width=960,height=560),
        dict(id="clock",kind="timer",at=dict(x=30,y=82),seconds=300,audible=False),
        dict(id="calc",kind="shape",at=dict(x=408,y=82),width=516,height=204,
             content=dict(kind="calculator",title="预算",fontSize=18),label="人数 = 30\n人数 * 50"),
        dict(id="label",kind="text",at=dict(x=418,y=328),text="重点内容",fontSize=26,width=300),
        dict(id="dot",kind="ink",brushVersion=2,at=dict(x=826,y=344),baseWidth=3,
             color="#ffe135",samples=[[0,0,.5]]),
        dict(id="marker",kind="ink",brushVersion=2,at=dict(x=408,y=344),baseWidth=22,
             color="#ffe135",samples=[[i*4,0,.5] for i in range(101)]),
        dict(id="closed",kind="path",at=dict(x=428,y=396),vertices=[dict(x=0,y=80),dict(x=58,y=0),dict(x=116,y=80)],
             closed=True,stroke="#4466bb",strokeWidth=2,fill="#aadaff"),
        dict(card("状态",606,398),id="state",shape="diamond",height=114,fill="#172965",stroke="#446699"),
    ]
    for i, brush in enumerate(range(4,9)):
        objects.append(dict(id=f"pen{i}",kind="ink",brushVersion=brush,at=dict(x=806,y=397+i*30),baseWidth=8,
                            color="#428792",samples=[[0,0,.4],[20,3,.6],[50,18,.8],[85,2,.6],[110,5,.3]]))
    assets = []
    for i, art in enumerate(['<path fill="#fff799" d="M0 0H100L50 100Z"/>',
                             '<rect width="100" height="100" fill="#18348a"/><circle cx="50" cy="50" r="30" fill="#13682b"/><path d="M36 50H64" fill="none" stroke="#641712" stroke-width="5"/>']):
        source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">'+art+'</svg>'
        key = f"icon{i}"
        assets.append(dict(id=key,mime="image/svg+xml",pixelWidth=100,pixelHeight=100,base64=base64.b64encode(source.encode()).decode()))
        objects.append(dict(id=f"img{i}",kind="image",assetId=key,at=dict(x=60+i*160,y=392),width=116,height=116))
    load(page, dict(format="mg-canvas.project",version=3,id="objects",objects=objects,assets=assets))
    page.keyboard.press("Control+p")
    color = pdf(page,"objects",1)
    page.click("#print-style [value=mono]")
    assert pdf(page,"objects-mono",1,mono=True)==color
    ink = page.locator("#print-pages [data-paper-role=ink]")
    assert ink.count() >= 5 and ink.locator("path:visible").count() == ink.count()
    assert all(label in color[0][0] for label in ("打印检查","区域与对象","预算","1,500","重点内容","05:00","状态"))
    assert page.locator("#print-pages [data-paper-role=active] .paper-dark").count() == 2
    with pymupdf.open(OUT / "objects-mono.pdf") as doc:
        sheet = doc[0]
        frame = next(p["rect"] for p in sheet.get_drawings() if p["color"])
        unit = frame.width/960
        def sample(x,y,w,h):
            left, top = frame.x0+x*unit, frame.y0+y*unit
            return sheet.get_pixmap(matrix=pymupdf.Matrix(5,5), colorspace=pymupdf.csGRAY,
                                    clip=pymupdf.Rect(left,top,left+w*unit,top+h*unit)).samples
        assert max(sample(105,420,20,16)) < 10  # pale triangle is now ink
        assert min(sample(187,417,10,10)) > 245
        assert max(sample(269,405,12,27)) > 235 and min(sample(269,405,12,27)) < 20
        assert max(sample(269,438,12,21)) > 235 and min(sample(269,438,12,21)) < 20
        assert min(sample(823,341,6,6)) < 20  # a single tap cannot fall between hatch lines
        stripe = sample(600,338,120,10)
        assert .015 < sum(v<150 for v in stripe)/len(stripe) < .18
        for i in range(5):
            assert min(sample(810,397+i*30,104,24)) < 80
    page.click("#print-style [value=color]")
    assert pdf(page,"objects-back",1)==color


def highlights(page):
    objects = [card("Marks",0,0),card("Last",850,608)]
    for i in range(12):
        objects.append(dict(id=f"mark{i}",kind="ink",brushVersion=2,at=dict(x=70,y=88+40*i),
                            baseWidth=16,color="#ffdd25",samples=[[0,0,.5],[390,6,.7],[845,0,.5]]))
    load(page,dict(format="mg-canvas.project",version=3,id="strokes",objects=objects))
    page.keyboard.press("Control+p")
    color=pdf(page,"highlights",1)
    page.click("#print-style [value=mono]")
    assert pdf(page,"highlights-mono",1,mono=True)==color
    with pymupdf.open(OUT / "highlights-mono.pdf") as doc:
        # The old full-page clip expanded 12 strokes to over 60 MB of PDF
        # drawing commands. Bound actual PDF work, independent of clock speed.
        stream = doc[0].read_contents()
        assert len(stream) < 1_000_000, len(stream)
        paths = doc[0].get_drawings()
        assert sum(len(p["items"]) for p in paths) < 15000
        assert not doc[0].get_images()


def pressure_outline(page):
    # Compare the browser's actual nonzero winding to the editor's continuous
    # ink sweep. Include a U-turn, a nested disk and off-sheet re-entry.
    code = """
        import {hitInk} from './features/ink.ts';
        import {printInkPath} from './renderers/print-ink.ts';
        const points = [[-25,3,6],[24,43,3],[46,21,8],[24,43,3],[24,43,9],
                        [70,58,2],[88,18,7],[9,11,3],[46,21,8]].map(([x,y,radius])=>({x,y,radius}));
        const {d} = printInkPath(points, {min:{x:0,y:0},max:{x:60,y:60}});
        const inner = points.map(p=>({...p,radius:p.radius-.05})), tests = [];
        for(let y=.5;y<60;y++) for(let x=.5;x<60;x++){
            const full = hitInk(points,{x,y},.05);
            if(full === hitInk(inner,{x,y})) tests.push([x,y,full]);
        }
        console.log(JSON.stringify({d,tests}));
    """
    sample = json.loads(run(["node", "--input-type=module", "-e", code], cwd=ROOT, stdout=PIPE, check=True).stdout)
    assert len(sample["tests"]) > 3000
    mismatch = page.evaluate("""({d, tests}) => {
        const ctx = document.createElement("canvas").getContext("2d"), path = new Path2D(d);
        return tests.find(([x,y,hit]) => ctx.isPointInPath(path,x,y) !== hit);
    }""", sample)
    assert mismatch is None, mismatch


def poster_paths(page):
    pressure_outline(page)
    # The first 12 sheets cross a very long dashed connector, ink and a
    # document whose other rows are several pages below the current band.
    objects = [
        dict(id="wire",kind="connector",linePattern="dashed",routing="straight",strokeWidth=2,
             **{"from":dict(kind="free",point=dict(x=0,y=450)),
                "to":dict(kind="free",point=dict(x=48000,y=510))}),
        dict(id="doc",kind="shape",at=dict(x=0,y=0),width=530,height=18000,
             content=dict(kind="markdown",fontSize=16),
             label="\n".join(f"**Row{i}** details" for i in range(500))),
        dict(id="pen",kind="ink",brushVersion=1,baseWidth=6,color="#345699",
             at=dict(x=0,y=590),samples=[[j*4,round(20*math.sin(j*.08)),.5] for j in range(1600)]),
    ]
    large(page, objects)
    assert page.locator("#print-pages [data-paper-row]").count() < 60
    assert "Row0" in page.inner_text("#print-pages") and "Row499" not in page.inner_text("#print-pages")
    for mode in ("color", "mono"):
        page.click(f"#print-style [value={mode}]")
        name = "poster-paths-"+mode
        pdf(page,name,12,mono=mode=="mono",vectors=False)
        with pymupdf.open(OUT / (name+".pdf")) as doc:
            assert sum(len(s.read_contents()) for s in doc) < 2_000_000
            for sheet in doc:
                assert not sheet.get_images()
                assert min(sheet.get_pixmap(colorspace=pymupdf.csGRAY).samples)<200


def timer_state(page):
    load(page, dict(format="mg-canvas.project",version=3,id="round",objects=[
        dict(id="clock",kind="timer",at=dict(x=0,y=0),seconds=300,audible=False),
        card("Clock",380,0)]))
    camera = page.evaluate("async()=>(await mgCanvasTools.callTool('canvas_read',{})).structuredContent.viewport")
    canvas = page.locator("#canvas")
    def point(x,y):
        canvas.click(position=dict(x=camera["offset"]["x"]+x*camera["zoom"],y=camera["offset"]["y"]+y*camera["zoom"]))
    point(24,24)
    def action(command):
        el = page.locator(f'.timer-controls [data-timer-action="{command}"]')
        b = el.bounding_box()
        page.mouse.click(b["x"]+b["width"]/2,b["y"]+b["height"]/2)
    action("start")
    action("less")
    action("pause")
    # The canvas and its accessible controls update on the next display frame.
    page.wait_for_selector('.timer-controls [data-timer-action="resume"]', state="attached")
    digits=page.locator('.timer-controls [role="timer"]').inner_text()
    assert digits != "05:00"
    page.keyboard.press("Escape")
    page.keyboard.press("Control+p")
    ready(page)
    color = pdf(page,"timer",1)
    assert digits in color[0][0] and "已暂停" in color[0][0] and "继续" in color[0][0]
    page.click("#print-style [value=mono]")
    assert pdf(page,"timer-mono",1,mono=True)==color
    page.click("#print-mode [value=tiles]")
    page.select_option("#print-ratio",label="100%")
    ready(page)
    assert digits in page.inner_text("#print-pages")
    progress = page.locator('#print-pages [data-paper-role=value] rect[height="5"]')
    assert progress.count()==1 and progress.evaluate("e=>getComputedStyle(e).fill")== "rgb(0, 0, 0)"


def agenda(page, calendar=False):
    source = dict(format="mg-canvas.project",version=3,id="calendar",
                  objects=[dict(kind="calendar",id="month",at=dict(x=0,y=0),month="2026-12",
                                entries={"2026-12-03":"场地踏勘","2026-12-12":"志愿者培训"})]) if calendar else "Canvas-Gantt"
    load(page, source)
    page.keyboard.press("Control+p")
    ready(page)
    page.click("#print-mode [value=tiles]")
    page.select_option("#print-ratio",label="50%")
    name = "calendar" if calendar else "gantt"
    color = pdf(page,name,1)
    assert page.locator("#print-pages [data-paper-width][data-paper-scale]").count()
    assert ("场地踏勘" if calendar else "空间设计") in color[0][0]
    page.click("#print-style [value=mono]")
    assert pdf(page,name+"-mono",1,mono=True) == color
    assert page.locator("#print-pages .mono-weekend:visible").count() >= 2
    if calendar:
        assert page.locator('#print-pages [data-paper-role=grid] rect.paper-ink').count()>=10
    else:
        guides=page.locator('#print-pages [data-paper-role=guide] .paper-stroke')
        assert guides.count()>10 and guides.evaluate_all("es=>es.every(e=>getComputedStyle(e).strokeDasharray!=='none')")
        captions=page.locator('#print-pages [data-paper-role=caption] text')
        assert captions.count()>4 and captions.evaluate_all("""es=>es.every(el=>{
            const r=el.previousElementSibling,b=el.getBoundingClientRect(),p=r.getBoundingClientRect();
            return getComputedStyle(r).fill==="rgb(255, 255, 255)" && p.left<=b.left && p.right>=b.right;
        })""")
        values=page.locator('#print-pages [data-paper-role=value] rect')
        assert values.count()>4 and values.evaluate_all("es=>es.every(e=>getComputedStyle(e).fill==='rgb(0, 0, 0)')")


def seam_type(page):
    # A wide drawing centers the middle label in the 5 mm shared strip.
    objects = [dict(card(name,x,0),labelFontSize=16) for name,x in
               [("Left",0),("Join",1500),("Right",3000)]]
    load(page, dict(format="mg-canvas.project",version=3,id="seam",objects=objects))
    page.keyboard.press("Control+p")
    ready(page)
    page.select_option("#print-orientation","landscape")
    page.click("#print-mode [value=tiles]")
    page.select_option("#print-ratio",label="50%")
    ready(page)
    labels=page.locator("#print-pages text").filter(has_text="Join")
    assert labels.count()==2
    transforms=labels.evaluate_all("els=>els.map(e=>e.getAttribute('transform'))")
    assert transforms[0] and transforms[0]==transforms[1]
    pdf(page,"detail-seam",2)
    page.select_option("#print-limit","1")
    ready(page)
    page.click("#print-next")
    ready(page)
    assert labels.count()==1 and labels.get_attribute("transform")==transforms[0]


def mixed_detail(page):
    objects = [
        dict(id="sheet", kind="mindmap", origin=dict(x=150,y=100), layout="right", boardTransform=dict(scale=.65,rotation=.18),
             topics=[dict(id="topic",text="项目任务"),dict(id="sub",parentId="topic",text="评审")]),
        dict(id="file",kind="attachment",assetId="doc",name="资料.txt",width=340,height=162,at=dict(x=480,y=30)),
        dict(id="note",kind="shape",at=dict(x=0,y=260),width=380,height=160,content=dict(kind="sticky",fontSize=17),label="保持行距\n便签正文"),
        dict(id="formula",kind="shape",at=dict(x=480,y=260),width=380,height=182,content=dict(kind="markdown",fontSize=16),
             label="行内公式 $x^2+y^2$ 与正文\n\n$$\n\\frac{a+b}{c}\n$$"),
    ]
    load(page,dict(format="mg-canvas.project",version=3,id="mixed_detail",objects=objects,
                   assets=[dict(id="doc",mime="application/octet-stream",byteLength=6,base64="SGVsbG8K")]))
    page.keyboard.press("Control+p")
    ready(page)
    page.click("#print-mode [value=tiles]")
    page.select_option("#print-ratio",label="50%")
    ready(page)
    assert page.locator("[data-paper-math]").count()==2
    assert page.locator("[data-paper-math] path").count()>4
    assert page.locator("#print-pages g[transform^=matrix] text").count()>=2
    assert page.locator("#print-pages [data-paper-role=grid] rect.paper-ink").count()>=3
    color = pdf(page, "detail-mixed", 1)
    assert "资料" in color[0][0] and "评审" in color[0][0] and "便签正文" in color[0][0]
    page.click("#print-style [value=mono]")
    assert pdf(page, "detail-mixed-mono", 1, mono=True)==color


def english_layout(page):
    page.keyboard.press("Control+p")
    page.wait_for_selector("#print-submit:enabled")
    assert page.inner_text("#print-info") == "A4 Landscape · 1 × 1 · 1 sheet"
    assert page.inner_text("#print-submit") == "Print 1 sheet…"
    page.select_option("#print-orientation", "portrait")
    assert "A4 Portrait" in page.inner_text("#print-instructions")
    page.click("#print-mode [value=tiles]")
    page.select_option("#print-ratio", label="150%")
    page.wait_for_selector("#print-submit:enabled")
    assert page.locator(".print-sheet label").all_inner_texts() == ["Sheet 1", "Sheet 2", "Sheet 3"]
    assert page.inner_text("#print-submit") == "Print 3 sheets…"


def paper_matrix(page):
    page.keyboard.press("Control+p")
    ready(page)
    page.click("#print-mode [value=tiles]")
    page.select_option("#print-ratio", label="150%")
    papers = {"A4": (297, 210), "A3": (420, 297), "Letter": (279.4, 215.9)}
    for paper, portrait, color, overlap in product(papers, (0, 1), ("color", "mono"), (0, 10)):
        page.select_option("#print-paper", index=list(papers).index(paper))
        page.select_option("#print-orientation", "portrait" if portrait else "landscape")
        page.select_option("#print-overlap", label=f"{overlap} mm")
        page.click(f"#print-style [value={color}]")
        ready(page)
        selected = page.locator(".print-sheet:not(.skip)")
        images = selected.locator("image").count()
        assert images
        size = papers[paper]
        pdf(page, f"mixed-{paper}-{portrait}-{color}-{overlap}", selected.count(), size[::-1] if portrait else size,
            mono=color=="mono", images=images, pixels=(1120, 300), vectors=False)
    for _ in range(4):
        page.click("#print-more")
    stage = page.locator("#print-stage")
    stage.evaluate("s=>s.scrollTo(180,220)")
    page.pdf(prefer_css_page_size=True)
    assert stage.evaluate("s=>[s.scrollLeft,s.scrollTop]") == [180, 220]
    page.click("#print-style [value=color]")
    ready(page)
    assert stage.evaluate("s=>[s.scrollLeft,s.scrollTop]") == [180, 220]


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
    page.evaluate("()=>{window.print=()=>{window.printClicked=true}}")
    assert not page.evaluate("window.printClicked")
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
        with browser.new_context(viewport=VIEWPORT) as context:
            exercise(context, (OUT / "mixed.html").as_uri(), paper_matrix)
        with browser.new_context(viewport=VIEWPORT) as context:
            context.add_init_script("localStorage.setItem('mg-canvas:workspace-language','en')")
            exercise(context, (OUT / "mixed.html").as_uri(), english_layout)
        with Popen(["node", "scripts/serve.mjs"], cwd=ROOT, text=True, stdout=PIPE, env={**os.environ, "PORT": "0"}) as server:
            try:
                address = server.stdout.readline().strip().removeprefix("Local preview ")
                assert address.startswith("http://127.0.0.1:")
                for case in (architecture, sparse, dense, diagonal, viewport, huge_crop, crop_navigation, cell_marks, rotated_table,
                             rotated_image, partial(rotated_image, with_label=True), transparent,
                             mixed, direct_image, pictures, placement, detail_samples, controls, control_styles, readable_tiles, seam_type,
                             object_contrast, highlights, poster_paths, timer_state, agenda, partial(agenda, calendar=True), svg_image, partial(svg_image, styled=True)):
                    with browser.new_context(viewport=VIEWPORT) as context:
                        exercise(context, address, case)
                with browser.new_context(viewport=VIEWPORT) as context:
                    context.add_init_script("localStorage.setItem('mg-canvas:latex:v1',JSON.stringify({enabled:true,packages:[]}))")
                    exercise(context, address, mixed_detail)
                with browser.new_context(viewport=VIEWPORT) as context:
                    context.add_init_script("localStorage.setItem('mg-canvas:workspace-mode','pro')")
                    exercise(context, address, sidebar)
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
