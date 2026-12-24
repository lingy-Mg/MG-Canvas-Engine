"""Exercise the standalone prototype with Chrome's PDF print path. No printer is used."""
from pathlib import Path
import re
from subprocess import run

import pymupdf
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "dist/qa/print-preview"


def check(page):
    failures = []
    page.on("pageerror", lambda error: failures.append(str(error)))
    page.goto((OUT / "preview.html").as_uri())
    page.evaluate("document.fonts.ready")

    def capture(name, count, paper=(297, 210), *, mono=False):
        page.screenshot(path=OUT / f"{name}.png")
        data = page.pdf(path=OUT / f"{name}.pdf", prefer_css_page_size=True, print_background=not mono)
        result = []
        sizes, colors = [], set()
        with pymupdf.open(stream=data, filetype="pdf") as pdf:
            assert len(pdf) == count, (name, len(pdf))
            for sheet in pdf:
                size = sheet.rect.width, sheet.rect.height
                assert all(abs(pt * 25.4 / 72 - mm) < 0.5 for pt, mm in zip(size, paper)), size
                # Both source boards contain only vectors. Inspect the PDF display list,
                # including inline images, instead of judging an enlarged screenshot.
                text = sheet.get_text()
                assert text.strip() and "打印预览" not in text and "页边距" not in text
                paths = sheet.get_drawings()
                assert paths and not sheet.get_image_info(), (name, sheet.number)
                for path in paths:
                    for paint in (path.get("fill"), path.get("color")):
                        if paint:
                            colors.add(tuple(round(component * 255) for component in paint))
                    if path.get("color"):
                        assert path["width"] * 25.4 / 72 >= .199, (name, path["width"])
                for block in sheet.get_text("dict")["blocks"]:
                    for line in block["lines"]:
                        for span in line["spans"]:
                            if span["text"].strip():
                                sizes.append(span["size"])
                                if mono:
                                    assert span["color"] == 0, (name, span)
                result.append((text, sheet.get_text("words")))
        if mono:
            assert colors == {(0, 0, 0), (255, 255, 255)}, (name, colors)
        else:
            assert any(len(set(c)) > 1 for c in colors), (name, colors)
        hint = re.search(r"([\d.]+) pt", page.inner_text("#caption"))
        assert hint and abs(float(hint[1]) - min(sizes)) < .12, (name, hint, min(sizes))
        print(name, count, "pages, no bitmaps, minimum font %.2f pt" % min(sizes))
        return result

    book = capture("book", 1)
    assert "社区换书日" in book[0][0]
    page.click('[value="mono"]')
    assert capture("mono", 1, mono=True) == book
    assert page.locator(".mono-mark:visible").count() > 0
    page.uncheck("#distinguish")
    assert page.locator(".mono-mark:visible").count() == 0
    assert capture("plain-mono", 1, mono=True) == book
    page.check("#distinguish")
    page.click('[value="color"]')
    page.click('[value="selected"]')
    text = capture("selected", 1)[0][0]
    assert "准备" in text and "交旧书" not in text
    page.click('[value="mono"]')
    assert capture("selected-mono", 1, mono=True)[0][0] == text
    page.click('[value="color"]')
    page.click('[value="crop"]')
    box = page.locator("#source").bounding_box()
    page.mouse.move(box["x"] + box["width"] * .86, box["y"] + box["height"] * .985)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] * .01, box["y"] + box["height"] * .823)
    page.mouse.up()
    page.click("#apply")
    region = capture("region", 1)
    assert "交旧书" in region[0][0] and "准备" not in region[0][0]
    page.click("#more")
    page.click("#more")
    assert region == capture("zoom", 1)
    zoom = page.inner_text("#zoom")
    page.click('[value="mono"]')
    assert page.inner_text("#zoom") == zoom
    assert region == capture("region-mono", 1, mono=True)
    page.click('[value="color"]')
    page.select_option("#orientation", index=1)
    page.select_option("#paper", index=1)
    capture("a3", 1, (297, 420))
    page.select_option("#orientation", index=0)
    page.select_option("#paper", index=0)
    page.select_option("#board", index=1)
    architecture = capture("architecture", 1)
    assert "pt" in page.inner_text("#tip")
    page.click('[value="mono"]')
    assert capture("architecture-mono", 1, mono=True) == architecture
    page.click("#larger")
    assert not page.inner_text("#tip")
    budget = capture("budget-mono", 4, mono=True)
    page.click('[value="color"]')
    assert capture("budget", 4) == budget
    page.select_option("#ratio", label="100%")
    page.click('[value="tiles"]')
    tiled = capture("tiles", 9)
    checks = page.locator(".sheet input")
    for index in range(9):
        if index != 4:
            checks.nth(index).uncheck()
    assert capture("only5", 1)[0][0] == tiled[4][0]
    page.click('[value="mono"]')
    assert capture("only5-mono", 1, mono=True)[0] == tiled[4]
    checks.nth(4).uncheck()
    assert page.locator("#print").is_disabled()
    assert not failures, failures


if __name__ == "__main__":
    run(["node", "scripts/print-preview/build.mjs"], cwd=ROOT, check=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        print("Chrome", browser.version)
        check(browser.new_page(viewport={"width": 1344, "height": 832}))
        browser.close()
