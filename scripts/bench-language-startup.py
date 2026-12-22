"""Compare first usable canvas, script CPU and retained JS heap in isolated Chrome contexts."""
import argparse
import json
import math
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from pathlib import Path
from runpy import run_path
from statistics import median
from threading import Thread

from playwright.sync_api import sync_playwright


class Preview(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        # Serve preloaded assets so differences in build paths and the OS file
        # cache cannot determine which variant wins.
        asset = self.server.assets.get(urlsplit(self.path).path)
        if asset is None:
            self.send_error(404)
            return
        mime, data = asset
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def entry_assets(root, entry):
    base = root / entry
    folder = "app/" if entry == "desktop" else ""
    types = {"index.html": "text/html", "brand-icon.png": "image/png",
             folder+"style.css": "text/css", folder+"main.js": "text/javascript"}
    if (base / (folder+"english.js")).is_file():
        types[folder+"english.js"] = "text/javascript"
    return {path: (mime, (base / path).read_bytes()) for path, mime in types.items()}


# Observe the first browser frame with both the painted canvas and the editing API.
# Capture a timestamp inside the page so the Playwright polling interval is excluded.
OBSERVER = """() => {
  let resolve;
  window.canvasReady = new Promise(done => {resolve = done});
  const fill = CanvasRenderingContext2D.prototype.fillRect;
  CanvasRenderingContext2D.prototype.fillRect = function(...args) {
    const result = fill.apply(this, args);
    if (this.canvas.id === "canvas" && this.canvas.width > 1) {
      CanvasRenderingContext2D.prototype.fillRect = fill;
      const paint = performance.now();
      const check = () => {
        if (window.mgCanvasTools && document.querySelector("#tool-select") && !this.canvas.closest("[inert]")) {
          resolve({paint, ready: performance.now(), lang: document.documentElement.lang});
        } else requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    }
    return result;
  };
}"""


def sample(browser, url, lang, windows_bridge):
    prefs = [{"name": "mg-canvas:workspace-language", "value": lang}]
    if windows_bridge:
        prefs.append({"name": "mg-canvas:book-swap-welcome-v1", "value": "seen"})
    origin = urlsplit(url)
    storage = None if origin.scheme == "file" else {"cookies": [], "origins": [
        {"origin": "http://" + origin.netloc, "localStorage": prefs}]}
    with browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce",
                             storage_state=storage) as context:
        if windows_bridge:
            windows_bridge(context)
            context.add_init_script("Object.defineProperty(navigator, 'platform', {value: 'Win32'})")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        if storage is None:
            page.add_init_script("localStorage.setItem('mg-canvas:workspace-language'," + json.dumps(lang) + ")")
        page.add_init_script("(" + OBSERVER + ")()")
        session = context.new_cdp_session(page)
        session.send("Performance.enable")
        page.goto(url)
        times = page.evaluate("""() => Promise.race([window.canvasReady, new Promise((_,fail) =>
            setTimeout(() => fail(new Error("canvas did not become ready")), 10000))])""")
        assert times.pop("lang") == lang, (url, lang)
        if windows_bridge:
            assert page.locator("#workspace.windows-workspace").count() == 1
        page.wait_for_timeout(120)
        metrics = {m["name"]: m["value"] for m in session.send("Performance.getMetrics")["metrics"]}
        times["script"] = metrics["ScriptDuration"] * 1000
        times["fcp"] = page.evaluate("performance.getEntriesByName('first-contentful-paint')[0]?.startTime")
        session.send("HeapProfiler.collectGarbage")
        times["heapMiB"] = session.send("Runtime.getHeapUsage")["usedSize"] / 2**20
        # A timestamp alone cannot verify that editor actions actually work.
        page.locator("#canvas").press("h")
        page.wait_for_selector('#tool-hand[aria-pressed="true"]', timeout=3000)
        assert not errors, errors
        return times


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path, help="dist/ of the single-language build")
    parser.add_argument("after", type=Path, help="dist/ of the bilingual build")
    parser.add_argument("--runs", type=int, default=12)
    parser.add_argument("--entry", choices=["app", "desktop", "offline"], default="app")
    parser.add_argument("--trace", type=Path)
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("runs must be positive")
    if args.trace:
        if args.trace.suffix != ".jsonl":
            parser.error("trace path must end with .jsonl")
        args.trace.parent.mkdir(parents=True, exist_ok=True)
        args.trace.write_text("", encoding="utf8")
    windows_bridge = None
    if args.entry == "desktop":
        # Serving the desktop assets alone would still mount the web layout.
        checks = run_path(str(Path(__file__).with_name("check-react-browser.py")))
        windows_bridge = checks["install_windows_bridge"]
    cases = [("before", "zh-CN"), ("after", "zh-CN"), ("after", "en")]
    data = {case: [] for case in cases}
    with ThreadingHTTPServer(("127.0.0.1", 0), Preview) as server:
        server.builds = {"before": args.before.resolve(), "after": args.after.resolve()}
        server.assets = {}
        if args.entry != "offline":
            for name, path in server.builds.items():
                for file, asset in entry_assets(path, args.entry).items():
                    server.assets[f"/{name}/{args.entry}/{file}"] = asset
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
                # Rotate which build goes first. Discard the first set for browser warmup.
                for i in range(args.runs + 1):
                    shift = i % len(cases)
                    for build, lang in cases[shift:] + cases[:shift]:
                        if args.entry == "offline":
                            url = next(server.builds[build].glob("Canvas-*-Preview.html")).as_uri()
                        else:
                            url = f"http://127.0.0.1:{server.server_port}/{build}/{args.entry}/index.html"
                        metrics = sample(browser, url, lang, windows_bridge)
                        if i:
                            data[build, lang].append(metrics)
                            if args.trace:
                                with args.trace.open("a", encoding="utf8") as out:
                                    print(json.dumps(dict(run=i, entry=args.entry, build=build, lang=lang, **metrics)), file=out)
        finally:
            server.shutdown()
    for (build, lang), rows in data.items():
        stats = {}
        for name in rows[0]:
            values = sorted(row[name] for row in rows if row[name] is not None)
            if values:
                stats[name] = {"median": round(median(values), 2), "p95": round(values[math.ceil(.95*len(values))-1], 2)}
        print(json.dumps(dict(entry=args.entry, build=build, lang=lang, runs=len(rows), **stats)))


if __name__ == "__main__":
    main()
