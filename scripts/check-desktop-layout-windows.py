"""Exercise layout in isolated Windows WebView2 workbenches. Optionally compare warm reloads."""

import argparse
import importlib
import json
from pathlib import Path
import tempfile
import time

from playwright.sync_api import expect, sync_playwright

native = importlib.import_module("bench-desktop-idle")
measure = importlib.import_module("bench-desktop-layout")
layout = importlib.import_module("check-desktop-layout")
root = Path(__file__).resolve().parents[1]


def reload_sample(page, edge):
    page.reload()
    result = page.evaluate("""() => Promise.race([window.canvasReady, new Promise((_, fail) =>
        setTimeout(() => fail(new Error('canvas did not become ready')), 12000))])""")
    assert result.pop("lang") == "zh-CN"
    assert page.evaluate("window.initialEdge") == edge
    expect(page.locator("#desktop-settings-open:visible, #desktop-more:visible").first).to_be_in_viewport()
    result["fcp"] = native.RECOVERY["wait_for"](lambda: page.evaluate(
        "performance.getEntriesByName('first-contentful-paint')[0]?.startTime"))
    assert not page.evaluate("performance.getEntriesByType('resource').some(r => r.name.includes('/app/layout-editor.'))")
    result["firstPan"] = measure.first_pan(page)
    return {name: round(ms, 3) for name, ms in result.items()}


def run(pw, gui, work, name, samples, warm, current, results):
    processes = []
    try:
        start = time.time_ns() / 1_000_000
        page, _ = native.DESKTOP["launch"](pw, gui.resolve(strict=True), work, processes, name)
        page.set_default_timeout(12000)
        fcp = native.RECOVERY["wait_for"](lambda: page.evaluate("""() => {
            const entry = performance.getEntriesByName('first-contentful-paint')[0];
            return entry && performance.timeOrigin + entry.startTime
        }"""))
        print(name, "launch to FCP (ms)", round(fcp - start, 2), flush=True)
        if warm:
            expect(page.locator("#layout-center")).to_have_attribute("data-layout-edge", "top")
            expect(page.locator("#layout-center #desktop-settings-open")).to_be_in_viewport()
            return
        welcome = page.locator("#practice-hide-welcome")
        if welcome.is_visible():
            welcome.click()
        expect(page.locator("#customize-dock")).to_have_attribute("aria-label", "自定义界面" if current else "自定义底部工具栏")
        page.add_init_script("(" + measure.startup.OBSERVER + """)()
            window.canvasReady.then(() => {
                window.initialEdge = document.querySelector("#layout-center")?.dataset.layoutEdge
            })
        """)
        def collect(case, edge=None):
            if not samples:
                return
            reload_sample(page, edge)
            rows = [reload_sample(page, edge) for _ in range(samples)]
            results[case] = rows
            print(case, measure.stats(rows), flush=True)

        collect("default" if current else "baseline")
        if not current:
            return
        with page.context.expect_page(timeout=15000) as event:
            page.locator("#canvas").press("Control+n")
        peer = event.value
        expect(peer.locator("#canvas")).to_be_visible()
        page.bring_to_front()
        layout.customize(page)
        expect(peer.locator("#layout-center")).to_have_count(0)
        layout.apply(page)
        for window in (page, peer):
            expect(window.locator("#layout-center")).to_have_attribute("data-layout-edge", "top")
            expect(window.locator("#layout-center #desktop-settings-open")).to_be_in_viewport()
            expect(window.locator("#tool-shapes")).to_be_hidden()
        assert layout.saved(page) == layout.saved(peer)
        with peer.expect_event("close"):
            peer.evaluate("() => setTimeout(() => window.dispatchEvent(new Event('mgcanvas-close-request')), 0)")
        page.bring_to_front()
        collect("custom", "top")
    finally:
        native.close(processes)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gui", type=Path)
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--samples", type=int, default=0, help="warm reloads per case, excluding one warmup")
    parser.add_argument("--reverse", action="store_true", help="measure the baseline last in alternating rounds")
    parser.add_argument("--out", type=Path, default=root / "dist/qa/desktop-layout/webview.json")
    args = parser.parse_args()
    if args.samples < 0:
        parser.error("samples must be non-negative")
    results = {}
    with tempfile.TemporaryDirectory(prefix="mg-layout-", ignore_cleanup_errors=True) as directory, sync_playwright() as pw:
        work = Path(directory)
        if args.baseline and not args.reverse:
            run(pw, args.baseline, work, "old", args.samples, False, False, results)
        run(pw, args.gui, work, "new", args.samples, False, True, results)
        run(pw, args.gui, work, "new", 0, True, True, results)
        if args.baseline and args.reverse:
            run(pw, args.baseline, work, "old", args.samples, False, False, results)
    if results:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps({"warmReloadMs": {k: measure.stats(v) for k, v in results.items()},
                                        "samples": results}, indent=2), encoding="utf-8")
    print("WebView2 verified draft isolation, layout synchronization and restart.")
