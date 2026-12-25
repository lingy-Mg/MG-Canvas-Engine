"""Check the optional Markdown module, cold typing, document lifetime and rendering in Chrome."""
from argparse import ArgumentParser
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from runpy import run_path
from statistics import median
from threading import Thread
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
MODULE = "/app/atomic-markdown.js"
SAMPLE = "# 记录\n**重点** 和 ==标记==\n-------------------  \nhttps://example.org/path\n- [ ] 核对\n\n|名称|值|\n|---|---|\n|任务|1|\n\n结束"


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


@contextmanager
def serve(folder):
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Local, directory=str(folder))) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/app/index.html"
        finally:
            server.shutdown()
            thread.join()


def add_card(page, source):
    page.locator("#markdown-picker").set_input_files({
        "name": "记录.md", "mimeType": "text/markdown", "buffer": source.encode()
    })
    expect(page.locator("#status")).to_contain_text("已导入")


def timings(browser, url, rounds, atomic=True):
    samples = []
    for _ in range(rounds):
        with professional_context(browser) as context:
            page = context.new_page()
            requested = []
            page.on("request", lambda r: requested.append(r.url) if r.url.endswith(MODULE) else None)
            page.add_init_script("""{
                window.openTimes=[];
                addEventListener('keydown', e=>{
                  if(e.key==='F2')window.enterTime=performance.now();
                }, true);
                new MutationObserver(()=>{
                  if(!window.canvasTime && document.querySelector('#canvas'))window.canvasTime=performance.now();
                  if(window.enterTime && document.activeElement?.matches('.markdown-field')){
                    window.openTimes.push(performance.now()-window.enterTime); window.enterTime=0;
                  }
                }).observe(document,{childList:true,subtree:true});
            }""")
            page.goto(url)
            canvas = page.locator("#canvas")
            rich = page.locator(".markdown-field")
            expect(canvas).to_be_visible()
            page.wait_for_function("performance.getEntriesByName('first-contentful-paint').length")
            assert not requested
            add_card(page, SAMPLE)
            assert not requested
            for i in range(3):
                canvas.press("F2")
                expect(rich).to_be_focused()
                page.wait_for_function("i=>openTimes.length===i", arg=i+1, timeout=3000)
                if atomic:
                    expect(page.locator(".cm-editor")).to_have_count(1)
                    expect(rich.locator(".cm-atomic-hr")).to_have_count(1)
                    expect(rich.locator(".cm-atomic-link")).to_have_text("https://example.org/path")
                    expect(rich.locator(".cm-atomic-table table")).to_have_count(1)
                rich.press("Escape")
                expect(page.locator(".cm-editor")).to_have_count(0)
            assert len(requested) == int(atomic)
            samples.append(page.evaluate("[canvasTime,performance.getEntriesByName('first-contentful-paint')[0].startTime,...openTimes]"))
    print(url, "median ms (canvas mount, FCP, first edit, second, third)", [round(median(col), 1) for col in zip(*samples)])


def cold_input(browser, url, close=False):
    with professional_context(browser) as context:
        page = context.new_page()
        pending, errors = [], []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**"+MODULE, lambda route: pending.append(route))
        page.goto(url)
        canvas = page.locator("#canvas")
        rich = page.locator(".markdown-field")
        source = page.locator(".card-input")
        switch = page.locator(".card-source-switch")
        add_card(page, SAMPLE)
        with page.expect_request("**"+MODULE):
            canvas.press("F2")
        expect(source).to_be_focused()
        source.press("Control+End")
        page.keyboard.insert_text("追加")
        if close:
            source.press("Escape")
        else:
            source.dispatch_event("compositionstart")
        pending.pop().continue_()
        if not close:
            page.wait_for_load_state("networkidle")
            expect(source).to_be_focused()
            expect(page.locator(".cm-editor")).to_have_count(0)
            source.dispatch_event("compositionend")
        if close:
            page.wait_for_load_state("networkidle")
            expect(page.locator(".cm-editor")).to_have_count(0)
            expect(canvas).to_be_focused()
            canvas.press("F2")
        expect(rich).to_be_focused()
        switch.click()
        expect(source).to_have_value(SAMPLE+"追加")
        if not close:
            assert source.evaluate("e=>e.selectionEnd===e.value.length")
        switch.click()
        rich.locator(".cm-atomic-task-checkbox").click()
        switch.click()
        expect(source).to_have_value(SAMPLE.replace("[ ]", "[x]")+"追加")
        switch.click()
        rich.press("Control+z")
        switch.click()
        expect(source).to_have_value(SAMPLE+"追加")
        switch.click()
        rich.locator(".cm-atomic-table td").first.click()
        page.keyboard.press("End")
        page.keyboard.insert_text("追加")
        switch.click()
        assert "任务追加" in source.input_value()
        long_text = "开头\n"+"行内 **文字** 中文\n"*3000+"末尾"
        source.evaluate("(el,s)=>{el.value=s;el.dispatchEvent(new Event('input',{bubbles:true}))}", long_text)
        source.press("Control+End")
        switch.click()
        expect(rich).to_be_focused()
        expect(rich.locator(".cm-line").last).to_contain_text("末尾")
        assert rich.locator(".cm-line").count() < 500
        page.keyboard.insert_text("完成")
        switch.click()
        assert source.input_value() == long_text+"完成"
        source.press("Escape")
        assert not errors, errors


def failed_load(browser, url):
    with professional_context(browser) as context:
        page = context.new_page()
        page.route("**"+MODULE, lambda route: route.abort())
        page.goto(url)
        add_card(page, SAMPLE)
        with page.expect_event("requestfailed", lambda req: req.url.endswith(MODULE)):
            page.locator("#canvas").press("F2")
        source = page.locator(".card-input")
        expect(source).to_be_focused()
        source.press("Control+End")
        page.keyboard.insert_text("离线编辑")
        source.press("Escape")
        page.locator("#canvas").press("F2")
        expect(source).to_have_value(SAMPLE+"离线编辑")


def markdown_controls(browser, url):
    toolbar = run_path(str(ROOT / "scripts/check-object-toolbar-browser.py"))
    cards = run_path(str(ROOT / "scripts/check-card-branch-browser.py"))
    with professional_context(browser, viewport={"width": 1350, "height": 900},
                              permissions=["clipboard-read", "clipboard-write"]) as context:
        page = context.new_page()
        page.goto(url)
        expect(page.locator("#canvas")).to_be_visible()
        cards["check_document_layout"](page, lambda: toolbar["ticks"](page))
        add_card(page, "## 编辑说明\n核对正文中的关键文字。\n- 更新会议纪要\n- 确认最终版本")
        page.locator("#canvas").press("F2")
        expect(page.locator(".markdown-field")).to_be_focused()
        toolbar["check_markdown_toolbar"](page)


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("--baseline", type=Path, help="Optional pre-migration dist folder")
    parser.add_argument("--rounds", type=int, default=3)
    args = parser.parse_args()
    with sync_playwright() as pw, serve(DIST) as url:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        if args.baseline:
            with serve(args.baseline) as original:
                timings(browser, original, args.rounds, atomic=False)
        timings(browser, url, args.rounds)
        cold_input(browser, url)
        cold_input(browser, url, close=True)
        failed_load(browser, url)
        markdown_controls(browser, url)
        browser.close()
    print("No editor on startup/import. One module per page, one view per edit. Cold edits and long-document offsets preserved.")
