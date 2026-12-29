"""Check the optional Markdown module, cold typing, document lifetime and rendering in Chrome."""
from argparse import ArgumentParser
from pathlib import Path
from runpy import run_path
from statistics import median
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context
from workspace_preview import DIST, ROOT, serve

MODULE = "/app/atomic-markdown.js"
SAMPLE = "# 记录\n**重点** 和 ==标记==\n-------------------  \nhttps://example.org/path\n- [ ] 核对\n\n|名称|值|\n|---|---|\n|任务|1|\n\n结束"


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


def markdown_batch(browser, url):
    from project_test_utils import project_payload
    from workspace_browser_controls import confirm_embedded_attachments, export_action
    with professional_context(browser, accept_downloads=True) as context:
        page = context.new_page()
        page.goto(url)
        canvas = page.locator("#canvas")
        canvas.evaluate("""el=>{
          const t=new DataTransfer();
          for(const [name,text] of [["甲.md","# 甲\\n[附件](共用.pdf)"],["共用.pdf","original"],
            ["乙.MARKDOWN","乙\\n![[共用.pdf]]"],["另附.txt","extra"]])t.items.add(new File([text],name));
          el.dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:t,clientX:450,clientY:200}));
        }""")
        expect(page.locator("#status")).to_contain_text("2 份 Markdown 文档 · 2 个关联文件")

        def snapshot(*, with_attachment):
            with page.expect_download() as dl:
                export_action(page,"project-export").click()
                if with_attachment:
                    confirm_embedded_attachments(page)
            return project_payload(Path(dl.value.path()).read_bytes())["document"]

        imported = snapshot(with_attachment=True)
        a, b, extra = [imported["objects"][key] for key in imported["order"][-3:]]
        assert a["content"]["kind"] == b["content"]["kind"] == "markdown"
        assert a["content"]["media"][0]["assetId"] == b["content"]["media"][0]["assetId"]
        assert a["at"]["y"] + a["height"] <= b["at"]["y"]
        assert extra["kind"] == "attachment" and extra["name"] == "另附.txt"
        canvas.press("Control+z")
        assert snapshot(with_attachment=False)["order"] == imported["order"][:-3]
        canvas.press("Control+y")
        assert snapshot(with_attachment=True) == imported
    print("Verified one drop, two Markdown documents, a shared PDF, an extra file and batch undo/redo.")


def document_media(browser,url):
    import base64
    from project_test_utils import project_payload
    from workspace_browser_controls import export_action
    png=base64.b64encode((DIST/"app/brand-icon.png").read_bytes()).decode()
    markdown="# 混排\n前文\n![[附件/图.png|88]]\n中段\n![插图](附件/图.png)\n[查看附件](值班表.pdf)\n结束"
    with professional_context(browser,viewport={"width":1350,"height":900}) as context:
        page=context.new_page()
        requests=[]
        page.on("request",lambda req:requests.append(req.url) if req.url.endswith(MODULE) else None)
        page.add_init_script(run_path(str(ROOT/"scripts/check-react-clipboard.py"))["HOOK"])
        page.goto(url)
        canvas=page.locator("#canvas")
        canvas.evaluate("""(el,[md,png])=>{
          const t=new DataTransfer();
          t.items.add(new File([md],"记录.md",{type:"text/markdown"}));
          t.items.add(new File([Uint8Array.from(atob(png),c=>c.charCodeAt(0))],"图.png",{type:"image/png"}));
          t.items.add(new File(["pdf-original"],"值班表.pdf",{type:"application/pdf"}));
          el.dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:t,clientX:450,clientY:200}));
        }""",[markdown,png])
        expect(page.locator("#status")).to_contain_text("2 个关联文件")
        canvas.press("Control+c")
        page.wait_for_function("window.qaSvg && window.qaPng")
        assert page.evaluate("qaSvg.includes('data:image/png;base64,') && (qaSvg.match(/<use /g)||[]).length===2")
        assert page.evaluate("""async()=>{
          const img=await createImageBitmap(qaPng),c=document.createElement('canvas');
          c.width=img.width;c.height=img.height;
          const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
          const pixels=ctx.getImageData(0,0,img.width,img.height).data;
          let count=0;
          for(let i=0;i<pixels.length;i+=4)if(pixels[i]>240&&pixels[i+1]>65&&pixels[i+1]<140&&pixels[i+2]<25)count++;
          return count>500;
        }""")
        def download(action):
            with page.expect_download() as dl:
                export_action(page,action).click()
            return Path(dl.value.path()).read_bytes()
        for action in ("project-export-markdown","project-export-html"):
            output=download(action)
            assert png.encode() in output and base64.b64encode(b"pdf-original") not in output
        assert not requests
        canvas.press("F2")
        rich=page.locator(".markdown-field")
        expect(rich.locator(".mg-document-file img")).to_have_count(2)
        rich.press("Control+End")
        rich.evaluate("""(el,png)=>{
          const t=new DataTransfer();
          t.items.add(new File([Uint8Array.from(atob(png),c=>c.charCodeAt(0))],"图.png",{type:"image/png"}));
          el.dispatchEvent(new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData:t}));
        }""",png)
        expect(rich.locator(".mg-document-file img")).to_have_count(3)
        rich.press("Escape")
        data=download("project-export")
        saved=project_payload(data)
        assert len(saved["assets"])==2
        card=next(o for o in saved["document"]["objects"].values() if o.get("label","").startswith("# 混排"))
    with professional_context(browser,viewport={"width":1350,"height":900}) as context:
        page=context.new_page()
        page.goto(url)
        page.locator("#project-picker").set_input_files({"name":"offline.mgcanvas","mimeType":"application/octet-stream","buffer":data})
        expect(page.locator("#status")).to_contain_text("项目已打开")
        pos=page.evaluate("""async card=>{
          const c=(await mgCanvasTools.callTool("canvas_read",{limit:1})).structuredContent.viewport;
          const b=document.querySelector("#canvas").getBoundingClientRect();
          return [b.left+c.offset.x+(card.at.x+35)*c.zoom,b.top+c.offset.y+(card.at.y+38)*c.zoom];
        }""",card)
        page.mouse.click(*pos)
        if not page.locator(".markdown-field").count():
            page.locator("#canvas").press("F2")
        images=page.locator(".mg-document-file img")
        expect(images).to_have_count(3)
        images.evaluate_all("els=>Promise.all(els.map(img=>img.decode()))")
        assert images.first.evaluate("img=>img.width")==88
        rich=page.locator(".markdown-field")
        rich.press("Control+End")
        rich.evaluate("""el=>{
          const t=new DataTransfer();
          const svg='<svg xmlns="http://www.w3.org/2000/svg" width="6500" height="4000"/>';
          t.items.add(new File([svg],"大图.svg",{type:"image/svg+xml"}));
          el.dispatchEvent(new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData:t}));
        }""")
        prompt=page.get_by_role("dialog",name="继续添加到这张画板？")
        expect(prompt).to_contain_text("2400 万像素")
        prompt.get_by_role("button",name="继续添加").click()
        expect(images).to_have_count(4)
        expect(rich).to_be_focused()
        with page.expect_download() as dl:
            page.locator(".mg-document-file button").first.click()
        assert Path(dl.value.path()).read_bytes()==b"pdf-original"
    print("Verified document media loading, reuse, editing, PNG/SVG/HTML/Markdown, project reopening and attachment bytes.")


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
        # Collapse the shared properties panel to exercise the inline formatting strip.
        if page.locator("#mind-quick-panel").is_visible():
            page.locator("#toggle-mind-properties").click()
            expect(page.locator("#mind-quick-panel")).to_be_hidden()
        page.locator("#canvas").press("F2")
        expect(page.locator(".markdown-field")).to_be_focused()
        toolbar["check_markdown_toolbar"](page)


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("--baseline", type=Path, help="Optional pre-migration dist folder")
    parser.add_argument("--rounds", type=int, default=3)
    args = parser.parse_args()
    with sync_playwright() as pw, serve() as url:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        if args.baseline:
            with serve(args.baseline) as original:
                timings(browser, original, args.rounds, atomic=False)
        timings(browser, url, args.rounds)
        cold_input(browser, url)
        cold_input(browser, url, close=True)
        failed_load(browser, url)
        markdown_controls(browser, url)
        markdown_batch(browser,url)
        document_media(browser,url)
        browser.close()
    print("No editor on startup/import. One module per page, one view per edit. Cold edits and long-document offsets preserved.")
