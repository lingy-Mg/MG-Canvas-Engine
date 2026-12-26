"""Measure Chrome preview/PDF generation and PyMuPDF viewing. Run after build and scripts/print-preview/build.mjs."""

import argparse
import json
import math
from pathlib import Path
from statistics import median
from time import perf_counter as clock

import pymupdf
from playwright.sync_api import sync_playwright

from check import OUT, ROOT, VIEWPORT, card, exercise, load, ready, table


def board(objects):
    return dict(format="mg-canvas.project", version=3, id="size", objects=objects)


def examples():
    line = dict(
        id="wire",
        kind="connector",
        linePattern="dashed",
        routing="straight",
        strokeWidth=2,
        label="Across pages",
        arrow="both",
        **{"from": dict(kind="free", point=dict(x=0, y=30)), "to": dict(kind="free", point=dict(x=48000, y=100))},
    )
    yield "wire", board([line]), True
    yield (
        "handwriting",
        board(
            [
                dict(
                    id=f"stroke{i}",
                    kind="ink",
                    brushVersion=version,
                    baseWidth=6,
                    color="#2072a3",
                    at=dict(x=0, y=i * 60),
                    samples=[[j * 4, round(15 * math.sin(j * 0.08)), 0.5] for j in range(1600)],
                )
                for i, version in enumerate([1, 4, 5, 6, 7, 8])
            ]
        ),
        True,
    )
    yield (
        "path",
        board(
            [
                dict(
                    id="wave",
                    kind="path",
                    at=dict(x=0, y=0),
                    vertices=[dict(x=10 * j, y=round(40 * math.sin(j * 0.1))) for j in range(800)],
                    closed=False,
                    stroke="#234598",
                    strokeWidth=2,
                )
            ]
        ),
        True,
    )
    yield (
        "document",
        board(
            [
                dict(
                    id="doc",
                    kind="shape",
                    at=dict(x=0, y=0),
                    width=540,
                    height=24000,
                    content=dict(kind="markdown", fontSize=16),
                    label="\n".join(f"**Row {i}** 记录日期及日程安排" for i in range(600)),
                ),
                dict(
                    id="plain",
                    kind="text",
                    at=dict(x=580, y=0),
                    width=300,
                    fontSize=16,
                    text="\n".join(f"Page label {i}" for i in range(600)),
                ),
            ]
        ),
        True,
    )
    yield "table", board([table(80, 60)]), True
    yield "boxes", board([card("Box" + str(i), i % 120 * 220, i // 120 * 110) for i in range(12000)]), True
    yield (
        "topics",
        board(
            [
                dict(
                    id="map",
                    kind="mindmap",
                    origin=dict(x=0, y=0),
                    layout="right",
                    topics=[dict(id="root", text="Main")]
                    + [dict(id="t" + str(i), parentId="root", text="Topic " + str(i)) for i in range(400)],
                )
            ]
        ),
        True,
    )
    yield "controls", json.loads((OUT / "control-styles.mgcanvas").read_bytes()), False
    yield (
        "calendar",
        board(
            [
                dict(
                    id="cal",
                    kind="calendar",
                    month="2026-12",
                    at=dict(x=0, y=0),
                    entries={f"2026-12-{i:02d}": f"Task {i}" for i in range(1, 32)},
                )
            ]
        ),
        False,
    )
    yield (
        "cards",
        dict(
            board(
                [
                    dict(
                        id="area",
                        kind="section",
                        title="Project",
                        description="Review",
                        at=dict(x=0, y=0),
                        width=960,
                        height=540,
                    ),
                    dict(id="timer", kind="timer", at=dict(x=30, y=80), seconds=300, audible=False),
                    dict(
                        id="note",
                        kind="shape",
                        at=dict(x=30, y=355),
                        width=360,
                        height=160,
                        content=dict(kind="sticky", fontSize=17),
                        label="阶段评审",
                    ),
                    dict(
                        id="calc",
                        kind="shape",
                        at=dict(x=410, y=80),
                        width=510,
                        height=200,
                        content=dict(kind="calculator", title="预算", fontSize=18),
                        label="人数 = 30\n人数 * 50",
                    ),
                    dict(
                        id="file",
                        kind="attachment",
                        assetId="doc",
                        name="资料.txt",
                        width=340,
                        height=162,
                        at=dict(x=410, y=310),
                    ),
                ]
            ),
            assets=[dict(id="doc", mime="application/octet-stream", byteLength=6, base64="SGVsbG8K")],
        ),
        False,
    )
    yield "gantt", "Canvas-Gantt", False
    yield "pictures", "M5AE-Image-Cache", False


def measure(page, name, source, tiled, folder):
    load(page, source)
    start = clock()
    page.keyboard.press("Control+p")
    ready(page)
    opened = clock() - start
    for mode in ("color", "mono"):
        start = clock()
        if mode == "mono":
            page.click("#print-style [value=mono]")
        elif tiled:
            page.select_option("#print-orientation", "landscape")
            page.click("#print-mode [value=tiles]")
        ready(page)
        prepared = clock() - start if tiled or mode == "mono" else 0
        if name == "pictures" and mode == "mono":
            page.click("#print-style [value=color]")
            ready(page)
            start = clock()
            page.click("#print-style [value=mono]")
            ready(page)
            print("# pictures repeated monochrome preview (ms)", round((clock() - start) * 1000, 1), flush=True)
        nodes = page.locator("#print-pages *").count()
        start = clock()
        data = page.pdf(prefer_css_page_size=True, print_background=mode == "color")
        printed = clock() - start
        (folder / f"{name}-{mode}.pdf").write_bytes(data)
        samples = []
        for _ in range(3):
            start = clock()
            with pymupdf.open(stream=data, filetype="pdf") as pdf:
                sheet = pdf[0]
                sheet.get_pixmap(matrix=pymupdf.Matrix(1.5, 1.5))
                first = clock()
                sheet.get_pixmap(matrix=pymupdf.Matrix(3, 3))
                samples.append((first - start, clock() - first))
        with pymupdf.open(stream=data, filetype="pdf") as pdf:
            ms = [opened, prepared, printed, *map(median, zip(*samples))]
            print(
                name,
                mode,
                len(pdf),
                len(data),
                sum(len(s.read_contents()) for s in pdf),
                nodes,
                *(round(v * 1000, 1) for v in ms),
                flush=True,
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--html", type=Path, default=ROOT / "dist/Canvas-M5BE-Preview.html")
    parser.add_argument("--out", type=Path, default=ROOT / "dist/qa/print-bench/results")
    parser.add_argument("cases", nargs="*")
    opt = parser.parse_args()
    opt.out.mkdir(parents=True, exist_ok=True)
    print("board mode pages bytes commands nodes open_ms change_ms pdf_ms first_ms zoom_ms", flush=True)
    failed = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for name, source, tiled in examples():
            if opt.cases and name not in opt.cases:
                continue
            with browser.new_context(viewport=VIEWPORT) as ctx:
                try:
                    exercise(ctx, opt.html.resolve().as_uri(), lambda p: measure(p, name, source, tiled, opt.out))
                except Exception as e:
                    print("ERROR", name, str(e)[:200], flush=True)
                    failed.append(name)
        browser.close()
    if failed:
        raise SystemExit(f"Failed cases: {failed}")
