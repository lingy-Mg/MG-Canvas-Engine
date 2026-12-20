"""Measure outline navigation in a built preview. Times are browser-side milliseconds."""
import argparse
import json
import math
from pathlib import Path
from statistics import median

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]


def sample(size):
    project = json.loads((ROOT / "docs/fixtures/M5AI-Topic-Tree.mgcanvas").read_text(encoding="utf8"))
    topics = {"root": {"id": "root", "text": "执行项目", "childIds": [], "collapsed": False}}
    for i in range(1, size):
        parent = "root" if (i - 1) % 10 == 0 else f"t{1 + (i - 1) // 10 * 10}"
        key = f"t{i}"
        topics[parent]["childIds"].append(key)
        topics[key] = {"id": key, "text": f"任务 {i}", "childIds": [], "collapsed": False}
    project["document"]["objects"]["booking-map"]["topics"] = topics
    return json.dumps(project).encode()


def open_map(browser, preview, data):
    page = browser.new_page(viewport={"width": 1440, "height": 875})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(preview.resolve().as_uri())
    page.locator("#project-picker").set_input_files({
        "name": "outline.mgcanvas", "mimeType": "application/json", "buffer": data,
    })
    expect(page.locator("#status")).to_contain_text("项目已打开", timeout=30000)
    layer = page.locator('#layers [data-id="booking-map"]')
    if not layer.is_visible():
        page.locator("#toggle-layers").click()
    layer.click()
    if page.locator("#close-layers").is_visible():
        page.locator("#close-layers").click()
    page.wait_for_timeout(200)
    return page, errors


def check_wrapping(browser, preview):
    # The blocks between the first and last rows have never been measured. Rendering
    # them during search changes absolute scroll offsets, but must keep the same row in view.
    project = json.loads(sample(1000))
    topics = project["document"]["objects"]["booking-map"]["topics"]
    for i in range(2, 1000, 2):
        topics[f"t{i}"]["text"] += "\n说明" * 5
    topics["t702"]["note"] = "现场记录。\n" * 50 + "本场负责人"
    page, errors = open_map(browser, preview, json.dumps(project).encode())
    workbench = page.locator("#mind-workbench")
    workbench.get_by_role("button", name="大纲", exact=True).click()
    page.keyboard.press("End")
    last = workbench.locator('[data-outline-topic="t999"]')
    page.wait_for_timeout(200)
    expect(last).to_be_in_viewport()
    y = last.bounding_box()["y"]
    page.keyboard.press("Control+f")
    field = workbench.get_by_role("searchbox")
    field.fill("任务 704")
    expect(workbench.locator('[data-outline-topic="t704"]')).to_be_in_viewport()
    field.fill("本场负责人")
    expect(workbench.locator(".mind-outline-excerpt mark")).to_be_in_viewport()
    field.press("Escape")
    page.wait_for_timeout(200)
    expect(last).to_be_focused()
    assert abs(last.bounding_box()["y"] - y) < 2
    assert not errors, errors
    page.close()


def measure(browser, preview, size):
    page, errors = open_map(browser, preview, sample(size))
    workbench = page.locator("#mind-workbench")
    result = workbench.get_by_role("button", name="大纲", exact=True).evaluate("""async el=>{
      const frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const start=performance.now();
      el.click();
      await frames();
      const open=Math.round(performance.now()-start),steps=[];
      for(let i=0;i<20;i++){
        const k=performance.now();
        document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{
          key:"ArrowDown",code:"ArrowDown",bubbles:true,cancelable:true
        }));
        steps.push(Math.round(performance.now()-k));
        await frames();
      }
      return {open,steps,focus:document.activeElement.dataset.outlineTopic,
        mounted:document.querySelectorAll("[data-outline-topic]").length};
    }""")
    assert result["focus"] == "t20"
    if size >= 1000:
        assert result["mounted"] < 256, result
    # Exercise a jump to a block that has never been in the DOM, then return.
    page.keyboard.press("End")
    last = workbench.locator(f'[data-outline-topic="t{size - 1}"]')
    expect(last).to_be_focused()
    expect(last).to_be_in_viewport()
    scroll = workbench.locator(".mind-outline-scroll")
    before = scroll.evaluate("el => el.scrollTop")
    page.keyboard.press("Control+f")
    field = workbench.get_by_role("searchbox")
    field.fill("任务 1")
    expect(workbench.locator('[data-outline-topic="t1"]')).to_be_in_viewport()
    field.press("Escape")
    expect(last).to_be_focused()
    expect(last).to_be_in_viewport()
    assert abs(scroll.evaluate("el => el.scrollTop") - before) < 2
    page.keyboard.press("Home")
    expect(workbench.locator('[data-outline-topic="root"]')).to_be_focused()
    # Independent Playwright key presses. rAF is a frame callback, not physical display latency.
    page.evaluate("""()=>{
      window.outlineFrames=[];
      document.addEventListener('keydown',event=>{
        if(event.key!=='ArrowDown')return;
        const t=performance.now();
        requestAnimationFrame(()=>outlineFrames.push(Math.round(performance.now()-t)));
      },true);
    }""")
    for _ in range(35):
        page.keyboard.press("ArrowDown")
        page.evaluate("new Promise(resolve=>requestAnimationFrame(resolve))")
    expect(workbench.locator('[data-outline-topic="t35"]')).to_be_focused()
    result["frames"] = page.evaluate("outlineFrames")
    assert len(result["frames"]) == 35 and not errors, errors
    page.close()
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview", type=Path)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--sizes", type=int, nargs="+", default=[100, 1000, 3000, 10000])
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    if min(args.sizes) < 36 or args.rounds < 1:
        parser.error("Use at least 36 topics and one round.")
    results = {}
    with sync_playwright() as playwright, playwright.chromium.launch(channel="chrome") as chrome:
        for size in args.sizes:
            runs = results[size] = [measure(chrome, args.preview, size) for _ in range(args.rounds)]
            samples = sorted(t for row in runs for t in row["steps"])
            p95 = samples[math.ceil(len(samples) * .95) - 1]
            frame = median(t for row in runs for t in row["frames"])
            print(f"{size} topics | open to two frames {median(row['open'] for row in runs)} ms | "
                  f"sync key median {median(samples)} ms, p95 {p95} ms | next rAF median {frame} ms | "
                  f"max mounted at row 20 {max(row['mounted'] for row in runs)}")
        check_wrapping(chrome, args.preview)
        print("Verified multiline jumps, long note matches and search scroll restoration.")
    if args.out:
        args.out.parent.mkdir(exist_ok=True, parents=True)
        args.out.write_text(json.dumps(results, indent=2), encoding="utf8")
