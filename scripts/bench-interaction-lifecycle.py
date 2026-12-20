"""Reopen the bound example and an ordinary board in one Chrome tab. Run after npm run build."""
import argparse
import json
from pathlib import Path
from runpy import run_path
from statistics import median
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
bench = run_path(str(ROOT / "scripts/bench-interaction-browser.py"))


def exercise(browser, url, cycles, changes, warmup):
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    page.add_init_script("(" + bench["PROBE"] + ")()")
    page.set_default_timeout(7500)
    errors, workers, imports = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.on("worker", lambda worker: workers.append(worker.url))
    page.on("request", lambda req: imports.append(req.url) if req.url.endswith("interactions.js") else None)
    page.goto(url)
    ordinary = json.dumps(bench["board"](False, 4)).encode()
    linked = (ROOT / "docs/fixtures/Interaction-Table.mgcanvas").read_bytes()
    panel, bar = page.locator(".mi-panel[open]").last, page.locator(".mi-bar")

    def load(data, name):
        page.locator("#project-picker").set_input_files({
            "name": name + ".mgcanvas", "mimeType": "application/json", "buffer": data})
        expect(page.locator("#status")).to_contain_text("项目已打开")

    def read():
        return page.evaluate("""async () => (await mgCanvasTools.callTool("canvas_read",
            {detail:"full",ids:["done","checklist","release"]})).structuredContent""")

    load(ordinary, "ordinary")
    assert not workers and not imports
    samples = []
    diagnostics = page.context.new_cdp_session(page)
    for cycle in range(1-warmup, cycles+1):
        load(linked, "linked")
        page.locator("#tool-interactions").click()
        panel.get_by_role("checkbox").last.check()
        panel.get_by_role("button", name="进入交互", exact=True).click()
        expect(bar).to_contain_text("暂停自动联动")
        state, bounds = read(), page.locator("#canvas").bounding_box()
        view = state["viewport"]
        item = next(v["object"] for v in state["objects"] if v["object"]["id"] == "done")
        x = bounds["x"] + view["offset"]["x"] + (item["at"]["x"] + item["width"]/2)*view["zoom"]
        y = bounds["y"] + view["offset"]["y"] + (item["at"]["y"] + item["height"]/2)*view["zoom"]
        for i in range(changes):
            page.mouse.click(x, y)
            current = {v["object"]["id"]: v["object"] for v in read()["objects"]}
            completed = i % 2 == 0
            assert bool(current["release"]["topics"]["integration"].get("completed")) == completed
            assert (current["checklist"]["cells"][2][2]["text"] == "已完成") == completed
        load(ordinary, "ordinary")
        expect(bar).to_have_count(0)
        expect(page.locator(".mi-panel")).to_have_count(0)
        if cycle >= 0 and (cycle % 10 == 0 or cycle == cycles):
            page.wait_for_timeout(250)
            page.request_gc()
            page.evaluate("measure.start(false)")
            page.wait_for_timeout(150)
            result = page.evaluate("measure.stop()")
            assert not result["requests"] and not result["messages"], result
            counters = diagnostics.send("Memory.getDOMCounters")
            samples.append(dict(cycle=cycle, heap=result["heap"], **counters))
    assert not errors and not workers and len(imports) == 1, (errors, workers, imports)
    page.close()
    window = min(3, len(samples)//2)
    drift = int(median(r["heap"] for r in samples[-window:]) - median(r["heap"] for r in samples[:window]))
    return dict(warmup=warmup, cycles=cycles, edits=cycles*changes, imports=len(imports), workers=len(workers),
                afterGC=samples, medianDriftBytes=drift)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--cycles", type=int, default=100)
    parser.add_argument("--changes", type=int, default=10)
    parser.add_argument("--warmup", type=int, default=10)
    args = parser.parse_args()
    assert args.cycles > 0 and args.changes > 0 and args.warmup > 0
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", args=["--enable-precise-memory-info"]) as browser, bench["serve"]() as url:
        report = exercise(browser, url, args.cycles, args.changes, args.warmup)
        output = ROOT / "dist/qa/interactions/lifecycle.json"
        output.parent.mkdir(exist_ok=True, parents=True)
        output.write_text(json.dumps(report, indent=2), "utf8")
        print(json.dumps(report))
        if args.cycles >= 100:
            assert report["medianDriftBytes"] <= 2 * 1024 * 1024, report
            counters = report["afterGC"]
            assert counters[-1]["documents"] == counters[0]["documents"]
            assert counters[-1]["jsEventListeners"] <= counters[0]["jsEventListeners"] + 2
