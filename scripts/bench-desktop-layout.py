"""Compare a previous dist/desktop with stock and personalized Windows startup in Chrome."""

import argparse
import importlib
import json
import math
from http.server import ThreadingHTTPServer
from itertools import permutations
from pathlib import Path
from statistics import median
from threading import Thread

from playwright.sync_api import expect, sync_playwright


layout = importlib.import_module("check-desktop-layout")
startup = importlib.import_module("bench-language-startup")
root = layout.checks.ROOT
cases = ("baseline", "default", "custom")
types = {
    "index.html": "text/html", "app/main.js": "text/javascript", "app/style.css": "text/css",
    "app/layout-editor.js": "text/javascript", "app/layout-editor.css": "text/css",
    "brand-icon.png": "image/png", "board-branch.ico": "image/x-icon",
}


class Preview(startup.Preview):
    def end_headers(self):
        self.send_header("Content-Security-Policy", self.server.csp)
        super().end_headers()


def profile(browser, origin, custom=None):
    prefs = {"mg-canvas:workspace-language": "zh-CN", "mg-canvas:book-swap-welcome-v1": "seen"}
    if custom:
        prefs["mg-canvas:desktop-layout"] = json.dumps(custom, separators=(",", ":"))
    storage = [{"name": key, "value": value} for key, value in prefs.items()]
    state = {"cookies": [], "origins": [{"origin": origin, "localStorage": storage}]}
    context = browser.new_context(viewport=layout.WIDE, reduced_motion="reduce", storage_state=state)
    layout.checks.install_windows_bridge(context)
    context.add_init_script("Object.defineProperty(navigator, 'platform', {value: 'Win32'})")
    return context


def saved_layout(browser, origin):
    # Capture the production schema through real editor interactions, outside the timed runs.
    with profile(browser, origin) as context:
        page = context.new_page()
        page.goto(origin + "/after/index.html")
        layout.customize(page)
        layout.apply(page)
        snapshot = layout.saved(page)
        assert snapshot["layout"]["edge"] == "top"
        return snapshot


def first_pan(page):
    # Measure inside Chrome. The second animation frame bounds the next paint
    # opportunity after the first real middle-button drag, outside Python's clock.
    read = "async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent.viewport.offset"
    before = page.evaluate(read)
    bounds = page.locator("#canvas").bounding_box()
    assert bounds, "canvas is not visible"
    x = round(bounds["x"] + bounds["width"] / 2)
    y = round(bounds["y"] + bounds["height"] / 2)
    page.mouse.move(x, y)
    page.evaluate("""() => {
        window.firstPan = new Promise((done, fail) => {
            const timer = setTimeout(() => fail(new Error("no canvas drag")), 5000)
            window.addEventListener("pointermove", function drag(event) {
                if (!(event.buttons & 4) || event.target.id !== "canvas") return
                window.removeEventListener("pointermove", drag, true)
                const start = performance.now()
                requestAnimationFrame(() => requestAnimationFrame(() => {
                    clearTimeout(timer)
                    done(performance.now() - start)
                }))
            }, true)
        })
    }""")
    page.mouse.down(button="middle")
    try:
        page.mouse.move(x + 68, y - 36)
        duration = page.evaluate("window.firstPan")
    finally:
        page.mouse.up(button="middle")
    after = page.evaluate(read)
    assert after == {"x": before["x"] + 68, "y": before["y"] - 36}, (before, after)
    return duration


def sample(browser, origin, case, snapshot):
    custom = case == "custom"
    path = "/before/index.html" if case == "baseline" else "/after/index.html"
    with profile(browser, origin, snapshot if custom else None) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script("(" + startup.OBSERVER + """)()
            window.canvasReady.then(() => {
                window.initialEdge = document.querySelector("#layout-center")?.dataset.layoutEdge
            })
        """)
        session = context.new_cdp_session(page)
        session.send("Performance.enable")
        page.goto(origin + path)
        times = page.evaluate("""() => Promise.race([window.canvasReady, new Promise((_, fail) =>
            setTimeout(() => fail(new Error("canvas did not become ready")), 10000))])""")
        assert times.pop("lang") == "zh-CN"
        assert page.evaluate("window.initialEdge") == ("top" if custom else None)
        page.wait_for_function("performance.getEntriesByName('first-contentful-paint').length > 0")
        times["fcp"] = page.evaluate("performance.getEntriesByName('first-contentful-paint')[0].startTime")
        metrics = {m["name"]: m["value"] for m in session.send("Performance.getMetrics")["metrics"]}
        times["script"] = metrics["ScriptDuration"] * 1000
        times["layout"] = metrics["LayoutDuration"] * 1000
        times["style"] = metrics["RecalcStyleDuration"] * 1000
        assert not page.evaluate("performance.getEntriesByType('resource').some(r => r.name.includes('/app/layout-editor.'))")
        expect(page.locator("#workspace.windows-workspace")).to_be_visible()
        expect(page.locator("#desktop-more" if case == "default" else "#desktop-settings-open")).to_be_in_viewport()
        times["firstPan"] = first_pan(page)
        page.locator("#canvas").press("h")
        expect(page.locator("#tool-hand")).to_have_attribute("aria-pressed", "true")
        assert not errors, errors
        return {name: round(ms, 3) for name, ms in times.items()}


def stats(rows):
    summary = {}
    for name in rows[0]:
        values = sorted(row[name] for row in rows)
        summary[name] = {"median": round(median(values), 2), "p90": round(values[math.ceil(.90 * len(values)) - 1], 2)}
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path, help="previous desktop asset directory containing index.html")
    parser.add_argument("--after", type=Path, default=root / "dist/desktop")
    parser.add_argument("--runs", type=int, default=24, help="measured samples per case, preferably a multiple of six")
    parser.add_argument("--out", type=Path, default=root / "dist/qa/desktop-layout/startup.json")
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("runs must be positive")
    data = {name: [] for name in cases}
    orders = list(permutations(cases))
    with ThreadingHTTPServer(("127.0.0.1", 0), Preview) as server:
        server.csp = json.loads((root / "src-tauri/tauri.conf.json").read_bytes())["app"]["security"]["csp"]
        # The loopback server always uses the same in-memory bytes throughout the experiment.
        server.assets = {}
        for build, folder in (("before", args.baseline), ("after", args.after)):
            for file, mime in types.items():
                if build == "before" and file.startswith("app/layout-editor."):
                    continue
                server.assets[f"/{build}/{file}"] = mime, (folder / file).read_bytes()
        sizes = {path: len(data) for path, (_, data) in server.assets.items()}
        origin = f"http://127.0.0.1:{server.server_port}"
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
                version = browser.version
                snapshot = saved_layout(browser, origin)
                # Discard one warmup of each case, then balance all six orders.
                for run in range(-1, args.runs):
                    for name in orders[run % len(orders)]:
                        result = sample(browser, origin, name, snapshot)
                        if run >= 0:
                            data[name].append(result)
                    if run >= 0 and (run + 1) % 6 == 0:
                        print(f"Completed {run + 1}/{args.runs} rounds", flush=True)
        finally:
            server.shutdown()
    summary = {name: stats(rows) for name, rows in data.items()}
    report = dict(chrome=version, viewport=layout.WIDE, runs=args.runs, custom=snapshot,
                  assetBytes=sizes, milliseconds=summary, samples=data)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    for name, times in summary.items():
        print(name, json.dumps(times))


if __name__ == "__main__":
    main()
