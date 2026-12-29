"""Test direct insertion, project navigation, panel file edits and offline reopening."""
from pathlib import Path
import base64
import json
import re
import runpy
import secrets
from statistics import median
import sys
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import export_action, professional_context

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/web-component"
EXAMPLE = ROOT / "docs/prototypes/islands"
OUT.mkdir(parents=True, exist_ok=True)


def drop(target, files=None, url=""):
    target.evaluate("""(el, [files, url]) => {
      const d=new DataTransfer(), b=el.getBoundingClientRect();
      for(const [name, text] of Object.entries(files)) d.items.add(new File([text],name));
      if(url)d.setData("text/uri-list",url);
      for (const type of ["dragover","drop"])el.dispatchEvent(new DragEvent(type,{
        dataTransfer:d,bubbles:true,cancelable:true,clientX:b.left+b.width/2,clientY:b.top+b.height/2}));
    }""", [files or {}, url])


def drag_files(page, target, paths):
    client = page.context.new_cdp_session(page)
    b = target.bounding_box()
    try:
        for event in ("dragEnter", "dragOver", "drop"):
            client.send("Input.dispatchDragEvent", {"type":event, "x":round(b["x"]+b["width"]/2),
                "y":round(b["y"]+b["height"]/2), "data":{"dragOperationsMask":1,"items":[],"files":list(map(str, paths))}})
    finally:
        client.detach()


def open_source(page, panel):
    panel.get_by_role("button",name="HTML 文件",exact=True).click()
    expect(panel.locator("textarea, [contenteditable=true]")).to_have_count(0)
    panel.get_by_role("button",name="编辑源码",exact=True).click()
    dialog=page.get_by_role("dialog",name="HTML 源码")
    field=dialog.get_by_role("textbox",name="HTML 源码")
    expect(field).to_be_focused()
    assert dialog.evaluate("d=>d.clientWidth===innerWidth && d.clientHeight===innerHeight")
    expect(field).to_have_attribute("spellcheck","false")
    expect(field).to_have_css("white-space","break-spaces")
    return dialog,field


def enter_source(page, panel, text):
    dialog,field=open_source(page,panel)
    expect(field).to_have_text("")
    page.keyboard.insert_text(text)
    dialog.get_by_text("应用到画布",exact=True).click()
    expect(dialog).to_have_count(0)


def run(browser, url):
    context = professional_context(browser, viewport={"width":1440,"height":900})
    page = context.new_page()
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: print(m.text[:260]) if m.type == "error" else None)
    page.route("https://demo.example/**", lambda route: route.fulfill(content_type="text/html", body="<h1>URL example</h1>"))
    try:
        page.goto(url)
        canvas=page.locator("#canvas")
        canvas.wait_for()
        page.wait_for_function("!!window.mgCanvasTools")
        panel=page.locator(".web-properties:visible")
        frame=page.frame_locator("iframe.web-view")
        toggle=page.locator(".web-bar button").last
        drop(canvas,{"page.html":"<h1>单页</h1><script>document.querySelector('h1').textContent+='已运行'</script>"})
        expect(frame.locator("h1")).to_have_text("单页已运行")
        expect(panel).to_be_visible()
        expect(panel.locator(".web-html-info span")).to_have_text("page.html")
        expect(panel.locator(".web-html-info small")).to_have_text(re.compile(r"\d+ B"))
        expect(panel.locator("textarea, [contenteditable=true]")).to_have_count(0)
        expect(panel.locator(".web-apply")).to_be_hidden()
        page.screenshot(path=OUT/"html-panel.png")
        dialog,field=open_source(page,panel)
        expect(field).to_contain_text("<h1>单页</h1>")
        frame.locator("h1").evaluate("el=>el.dataset.session='running'")
        dialog.get_by_text("应用到画布",exact=True).click()
        expect(frame.locator("h1")).to_have_attribute("data-session","running")
        dialog,field=open_source(page,panel)
        page.keyboard.press("Control+a")
        page.keyboard.insert_text("<h1>草稿</h1>")
        page.keyboard.press("Control+z")
        expect(field).to_contain_text("<h1>单页</h1>")
        page.keyboard.press("Control+Shift+z")
        expect(field).to_have_text("<h1>草稿</h1>")
        page.once("dialog",lambda d:d.dismiss())
        page.keyboard.press("Escape")
        expect(field).to_be_focused()
        page.once("dialog",lambda d:d.accept())
        dialog.get_by_text("取消",exact=True).click()
        expect(dialog).to_have_count(0)
        expect(frame.locator("h1")).to_have_text("单页已运行")
        replacement={"name":"首页.htm","mimeType":"text/html","buffer":"<h1>替换文件</h1>".encode()}
        picker=panel.locator('input[accept=".htm,.html"]')
        picker.set_input_files(replacement)
        expect(panel.locator(".web-html-info span")).to_have_text("首页.htm")
        expect(frame.locator("h1")).to_have_text("单页已运行")
        panel.get_by_role("button",name="取消选择文件").click()
        expect(panel.locator(".web-html-info span")).to_have_text("page.html")
        picker.set_input_files(replacement)
        dialog,field=open_source(page,panel)
        expect(field).to_have_text("<h1>替换文件</h1>")
        page.keyboard.press("Escape")
        panel.locator(".web-apply").click()
        expect(frame.locator("h1")).to_have_text("替换文件")
        dialog,field=open_source(page,panel)
        page.keyboard.press("Control+a")
        page.keyboard.press("Backspace")
        page.keyboard.press("Control+Enter")
        expect(dialog.locator("output")).to_have_text("请填写 HTML 代码。")
        page.keyboard.insert_text("<h1>")
        ime=context.new_cdp_session(page)
        try:
            ime.send("Input.imeSetComposition",{"text":"gengxin","selectionStart":7,"selectionEnd":7})
            ime.send("Input.insertText",{"text":"更新源码"})
        finally:
            ime.detach()
        page.keyboard.insert_text("</h1>")
        expect(field).to_have_text("<h1>更新源码</h1>")
        page.keyboard.press("Control+Enter")
        expect(frame.locator("h1")).to_have_text("更新源码")
        expect(panel.locator(".web-html-info span")).to_have_text("首页.htm")
        canvas.focus()
        page.keyboard.press("Control+z")
        expect(frame.locator("h1")).to_have_text("替换文件")
        page.keyboard.press("Control+Shift+z")
        expect(frame.locator("h1")).to_have_text("更新源码")
        panel.get_by_text("项目文件",exact=True).click()
        panel.locator("input[webkitdirectory]").set_input_files(EXAMPLE)
        expect(panel.locator(".web-files>div")).to_have_count(9)
        expect(frame.locator("h1")).to_have_text("去灯塔看海")
        assert "data:image/svg+xml" in frame.locator(".view").evaluate("e=>getComputedStyle(e).backgroundImage")
        page.screenshot(path=OUT/"project.png")
        toggle.click()
        frame.locator("a.action").click()
        expect(frame.locator("h1")).to_have_text("灯塔步道")
        assert frame.locator(".stamp").evaluate("e=>e.naturalWidth>0")
        frame.locator("a.action").click()
        frame.get_by_text("13:00").click()
        expect(frame.locator("#result")).to_contain_text("余 8 席")
        page.screenshot(path=OUT/"linked.png")
        frame.get_by_text("返回步道", exact=False).click()
        expect(frame.locator("h1")).to_have_text("灯塔步道")
        toggle.click()
        drop(panel.locator(".web-files"),{"other.html":"<h1>新入口</h1>","readme.txt":"hi"})
        expect(panel.locator(".web-files>div")).to_have_count(11)
        panel.locator("select").select_option("other.html")
        expect(frame.locator("h1")).to_have_text("新入口")
        drop(panel.locator(".web-drop"),{"other.html":"<h1>替换后</h1>"})
        panel.get_by_text("替换同名文件").click()
        expect(frame.locator("h1")).to_have_text("替换后")
        panel.locator('[title="删除文件 · readme.txt"]').click()
        expect(panel.locator(".web-files>div")).to_have_count(10)
        panel.locator('[title="删除文件 · other.html"]').click()
        expect(panel.locator("select")).to_have_value("")
        expect(page.locator("iframe.web-view")).to_have_count(0)
        canvas.focus()
        page.keyboard.press("Control+z")
        expect(panel.locator("select")).to_have_value("other.html")
        expect(frame.locator("h1")).to_have_text("替换后")
        panel.locator("select").select_option("index.html")
        expect(frame.locator("h1")).to_have_text("去灯塔看海")
        panel.locator('[title="删除文件 · other.html"]').click()
        expect(panel.locator(".web-files>div")).to_have_count(9)
        expect(frame.locator("h1")).to_have_text("去灯塔看海")
        page.screenshot(path=OUT/"updated.png")
        with page.expect_download() as download:
            export_action(page,"project-export").click()
        download.value.save_as(OUT/"islands.mgcanvas")
        page.keyboard.press("Escape")
        panel.get_by_text("网址",exact=True).click()
        panel.locator("input[type=url]").fill("https://demo.example/route")
        panel.locator(".web-apply").click()
        expect(frame.locator("h1")).to_have_text("URL example")
        enter_source(page,panel,"<h1>即时预览</h1>")
        expect(frame.locator("h1")).to_have_text("即时预览")
        page.once("dialog",lambda dialog:dialog.accept())
        page.locator("#project-picker").set_input_files(OUT/"islands.mgcanvas")
        expect(page.locator("#status")).to_contain_text("项目已打开")
        expect(page.locator("iframe.web-view")).to_have_count(0)
        canvas.click()
        expect(toggle).to_have_text("加载网页")
        toggle.click()
        expect(toggle).to_have_text("返回画布")
        expect(frame.locator("h1")).to_have_text("去灯塔看海")
        frame.locator("body").evaluate("()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))")
        # The reopened board can auto-fit at a non-unit zoom. Point at the
        # rendered center, accounting for the iframe's world transform.
        box=page.locator(".web-view").bounding_box()
        x,y=frame.locator("a.action").evaluate("""a=>{
          const b=a.getBoundingClientRect()
          return [(b.x+b.width/2)/innerWidth,(b.y+b.height/2)/innerHeight]
        }""")
        px,py=box["x"]+x*box["width"],box["y"]+y*box["height"]
        page.wait_for_function("([x,y])=>document.elementFromPoint(x,y)?.matches('iframe.web-view.using')",arg=[px,py])
        page.mouse.click(px,py)
        expect(toggle).to_have_text("返回画布")
        expect(frame.locator("h1")).to_have_text("灯塔步道")
        page.locator(".web-bar button").first.click()
        expect(frame.locator("h1")).to_have_text("去灯塔看海")
        expect(page.locator(".web-bar button").first).to_be_hidden()
        toggle.click()
        drag_files(page,panel.locator(".web-files"),[EXAMPLE/"guide"/"images"])
        expect(panel.get_by_text("images/bay.svg",exact=True)).to_be_visible()
        panel.locator('[title="删除文件 · images/bay.svg"]').click()
        expect(panel.get_by_text("images/bay.svg",exact=True)).to_have_count(0)
        expect(page.locator("iframe.web-view")).to_have_count(1)
        drop(panel.locator(".web-files"),{
            "go.html":"""<link rel="stylesheet" href="main.css"><button onclick="location.href='/新 页面.htm?q=2#here'">下一页</button>""",
            "main.css":"@import 'more.css';","more.css":"button{color:rgb(0, 87, 91)}",
            "新 页面.htm":"""<h1 id="here"></h1><script>
            const xhr=new XMLHttpRequest()
            xhr.onload=()=>document.querySelector("h1").textContent=location.search+window.location.hash+xhr.responseText
            xhr.open("GET","/text.txt?v=1")
            xhr.send()
            </script>""","text.txt":"已读取"})
        panel.locator("select").select_option("go.html")
        button=frame.locator("button")
        expect(button).to_have_css("color","rgb(0, 87, 91)")
        toggle.click()
        button.click()
        expect(frame.locator("h1")).to_have_text("?q=2#here已读取")
        toggle.click()
        drop(canvas,url="https://demo.example/start")
        expect(page.locator("iframe.web-view").last.content_frame.locator("h1")).to_have_text("URL example")
        expect(panel.locator("input[type=url]")).to_have_value("https://demo.example/start")
        enter_source(page,panel,'<link rel="stylesheet" href="main.css"><h1>升级单页</h1>')
        panel.get_by_text("项目文件",exact=True).click()
        drop(panel.locator(".web-files"),{"main.css":"h1{color:rgb(17, 30, 67)}"})
        expect(panel.locator("select")).to_have_value("index.html")
        expect(page.locator("iframe.web-view").last.content_frame.locator("h1")).to_have_css("color","rgb(17, 30, 67)")
        assert not errors,errors
        print("Web component and file list passed")
    except Exception:
        page.screenshot(path=OUT/"failure.png")
        print(errors[:4])
        raise
    finally:
        context.close()


def check_large(browser, url):
    """Exercise many lines and a single minified line without timing-dependent assertions."""
    with professional_context(browser,viewport={"width":1280,"height":800}) as ctx:
        page=ctx.new_page()
        page.set_default_timeout(15000)
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto(url)
        canvas=page.locator("#canvas")
        panel=page.locator(".web-properties:visible")
        frame=page.frame_locator("iframe.web-view")
        try:
            drop(canvas,{"page.html":"<h1>原页</h1>"})
            expect(frame.locator("h1")).to_have_text("原页")
            panel.locator('input[accept=".htm,.html"]').evaluate("""input=>{
              window.reads={files:0,decodes:0};
              const decode=TextDecoder.prototype.decode, text=File.prototype.text;
              TextDecoder.prototype.decode=function(data,...args){
                if(data?.byteLength>1024*1024)reads.decodes++;
                return decode.call(this,data,...args);
              };
              File.prototype.text=function(){reads.files++;return text.call(this)};
              const data=new DataTransfer();
              const lines=("x".repeat(63)+"\\n").repeat(131072),single="y".repeat(8*1024*1024);
              data.items.add(new File(["<h1>大文件</h1>\\n<!--\\n",lines,single,"-->"],"large.html"));
              input.files=data.files;input.dispatchEvent(new Event("change"));
            }""")
            expect(panel.locator(".web-html-info small")).to_have_text("16.0 MiB")
            assert page.evaluate("reads")=={"files":0,"decodes":0}
            panel.locator(".web-apply").click()
            expect(frame.locator("h1")).to_have_text("大文件")
            page.evaluate("reads.decodes=0")
            for _ in range(3):
                canvas.click(position={"x":60,"y":90})
                expect(panel).to_have_count(0)
                canvas.click()
                expect(panel.locator(".web-html-info span")).to_have_text("large.html")
            assert page.evaluate("reads")=={"files":1,"decodes":0}
            panel.locator('button[aria-haspopup="dialog"]').evaluate("""b=>{
              b.addEventListener("click",()=>window.openStart=performance.now(),{once:true});
              document.addEventListener("focusin",e=>{
                if(e.target.matches(".web-source .cm-content"))window.openMs=performance.now()-openStart;
              });
            }""")
            dialog,field=open_source(page,panel)
            assert page.evaluate("reads.decodes")==1
            opened=page.evaluate("openMs")
            assert field.locator(".cm-line").count()<300
            assert field.evaluate("f=>f.textContent.length<50000")
            page.screenshot(path=OUT/"large-source.png")
            page.keyboard.press("Control+End")
            expect(field).to_contain_text("yyy-->")
            assert field.evaluate("f=>f.textContent.length<50000")
            field.evaluate("""field=>{
              window.samples=[];
              field.addEventListener("keydown",e=>{
                if(e.key.length!==1)return;
                const start=performance.now();
                requestAnimationFrame(()=>samples.push(performance.now()-start));
              },true);
            }""")
            page.keyboard.type("abcdefghijklmnopqrst",delay=20)
            page.wait_for_function("samples.length===20")
            times=page.evaluate("samples")
            expect(field).to_contain_text("yyy-->abcdefghijklmnopqrst")
            page.keyboard.insert_text("<h2>末尾修改</h2>")
            dialog.get_by_text("应用到画布",exact=True).click()
            expect(frame.locator("h1")).to_have_text("大文件")
            expect(frame.locator("h2")).to_have_text("末尾修改")
            expect(page.locator(".web-source")).to_have_count(0)
            assert not errors,errors
            print(f"16 MiB HTML, 131072 lines + 8 MiB final line: click to focus {opened:.0f} ms, "
                  f"keydown to next animation frame median {median(times):.1f} ms, max {max(times):.1f} ms")
        except Exception:
            page.screenshot(path=OUT/"large-failure.png")
            print(errors[:4])
            raise


def check_desktop(browser):
    desktop = runpy.run_path(str(ROOT/"scripts/check-react-browser.py"))
    request,url = desktop["desktop_route"]()
    # As in the Android harness, reproduce Tauri's per-document style nonce.
    nonce=secrets.token_urlsafe(18)
    policy=json.loads((ROOT/"src-tauri/tauri.conf.json").read_bytes())["app"]["security"]["csp"]
    policy=policy.replace("style-src 'self'",f"style-src 'self' 'nonce-{nonce}'")
    entry=(ROOT/"dist/desktop/index.html").read_text("utf-8").replace(
        '<style id="mg-atomic-styles">',f'<style id="mg-atomic-styles" nonce="{nonce}">')
    native=(ROOT/"src-tauri/src/lib.rs").read_text(encoding="utf-8")
    csp=re.search(r'"(sandbox allow-scripts;[^"]+)"',native).group(1).replace("\\\n","")
    with professional_context(browser,viewport={"width":1440,"height":900}) as ctx:
        ctx.route("**/*",request)
        ctx.route(url,lambda route:route.fulfill(body=entry,content_type="text/html",
            headers={"Content-Security-Policy":policy}))
        ctx.route("http://mgweb.localhost/**",lambda route:route.fulfill(path=ROOT/"src-tauri/src/web-frame.html",
            content_type="text/html",headers={"Content-Security-Policy":csp}))
        desktop["install_windows_bridge"](ctx)
        page=ctx.new_page()
        page.add_init_script(runpy.run_path(str(ROOT/"scripts/check-react-clipboard.py"))["HOOK"])
        page.set_default_timeout(6000)
        page.on("console",lambda msg:print(msg.text[:220]) if msg.type=="error" else None)
        try:
            page.goto(url)
            page.get_by_role("button", name="直接使用空白画板").click()
            # The desktop host needs its one-shot receiver even for a static
            # preview. Only the user's load action should run the page itself.
            canvas=page.locator("#canvas")
            canvas.focus()
            html="<h1>粘贴预览</h1><script>document.querySelector('h1').textContent='脚本已运行'</script>"
            assert page.evaluate("qaPaste",{"plain":"","files":[{"name":"桌面.html","data":base64.b64encode(html.encode()).decode()}]})
            frame=page.frame_locator("iframe.web-view")
            expect(frame.locator("h1")).to_have_text("粘贴预览")
            toggle=page.locator(".web-bar button").last
            expect(toggle).to_have_text("加载网页")
            toggle.click()
            expect(frame.locator("h1")).to_have_text("脚本已运行")
            toggle.click()
            canvas.press("Control+z")
            expect(page.locator("iframe.web-view")).to_have_count(0)
            page.locator("#tool-interactions").click()
            page.locator(".mc-drawer-modes button").last.click()
            tile=page.locator('.mc-control-entry[data-family="Web 组件"]:visible, .mc-strip [data-component="web"]:visible')
            expect(tile).to_be_visible()
            tile.drag_to(canvas)
            expect(page.locator(".web-bar button").last).to_have_text("设置内容")
            panel=page.locator(".web-properties:visible")
            dialog,field=open_source(page,panel)
            page.keyboard.insert_text("<h1>新建源码</h1>")
            expect(field).to_have_text("<h1>新建源码</h1>")
            page.once("dialog",lambda d:d.accept())
            dialog.get_by_text("取消",exact=True).click()
            expect(page.locator(".web-bar button").last).to_have_text("设置内容")
            drag_files(page,canvas,[EXAMPLE])
            expect(frame.locator("h1")).to_have_text("去灯塔看海")
            expect(page.locator(".web-files:visible>div")).to_have_count(9)
            assert frame.locator("body").evaluate("()=>self.origin")== "null"
            page.locator(".web-bar button").last.click()
            frame.locator("a.action").click()
            expect(frame.locator("h1")).to_have_text("灯塔步道")
            frame.locator("a.action").click()
            frame.get_by_text("13:00").click()
            expect(frame.locator("#result")).to_contain_text("余 8 席")
            page.screenshot(path=OUT/"desktop.png")
            page.locator(".web-bar button").last.click()
            enter_source(page,panel,"""<h1>等待</h1><script>
                mgCanvas.on("start",value=>mgCanvas.emit("echo",value))
                mgCanvas.on("finish",value=>document.querySelector("h1").textContent=value)
            </script>""")
            expect(frame.locator("h1")).to_have_text("等待")
            panel.get_by_text("网页事件 · F4").click()
            studio=page.locator(".mg-js-studio")
            studio.get_by_label("程序源码",exact=True).fill("""
                if (event.type==="load") self.send("start","已连接")
                if (event.name==="echo") self.send("finish",event.data)
            """)
            studio.get_by_role("button",name="保存",exact=True).click()
            expect(studio.locator(".mg-js-status")).to_contain_text("已保存")
            studio.get_by_role("button",name="关闭",exact=True).click()
            panel.get_by_role("button",name="回到首页").click()
            expect(frame.locator("h1")).to_have_text("已连接")
            print("Desktop sandbox, folder drop and single-file Web events passed")
        except Exception:
            page.screenshot(path=OUT/"desktop-failure.png")
            raise


def check_prototype(browser):
    with professional_context(browser,viewport={"width":1440,"height":900}) as ctx:
        page=ctx.new_page()
        page.goto((ROOT/"docs/prototypes/web-component.html").as_uri())
        rows=page.locator("#paths>div")
        expect(rows).to_have_count(9)
        drop(page.locator("#paths"),{"more.htm":"<h1>added</h1>"})
        expect(rows).to_have_count(10)
        page.locator('[title="删除文件 · more.htm"]').click()
        expect(rows).to_have_count(9)
        page.locator('[title="删除文件 · index.html"]').click()
        expect(page.locator("#entry")).to_have_value("")
        print("Prototype file list passed")


def check_lite(browser,url):
    with browser.new_context(locale="zh-CN",viewport={"width":1100,"height":780}) as ctx:
        ctx.add_init_script("if(top===window)localStorage.setItem('mg-canvas:workspace-mode','lite')")
        page=ctx.new_page()
        page.set_default_timeout(6000)
        page.goto(url)
        try:
            canvas=page.locator("#canvas")
            expect(page.locator("#workspace")).to_have_attribute("data-mode","lite")
            drag_files(page,canvas,[EXAMPLE/"guide",EXAMPLE/"museum"])
            panel=page.locator(".web-properties:visible")
            expect(panel).to_be_visible()
            dialog,field=open_source(page,panel)
            page.set_viewport_size({"width":360,"height":640})
            page.keyboard.insert_text("<main>窄屏</main>")
            expect(field).to_have_text("<main>窄屏</main>")
            assert dialog.evaluate("d=>d.clientWidth===360&&d.scrollWidth===360&&d.clientHeight===640")
            page.once("dialog",lambda d:d.accept())
            page.keyboard.press("Escape")
            page.set_viewport_size({"width":1100,"height":780})
            panel.get_by_text("项目文件",exact=True).click()
            expect(panel.locator(".web-files>div")).to_have_count(8)
            expect(panel.locator("select")).to_have_value("")
            panel.locator("select").select_option("guide/index.html")
            expect(page.frame_locator("iframe.web-view").locator("h1")).to_have_text("去灯塔看海")
            panel.locator('[title="删除文件 · guide/index.html"]').click()
            expect(panel.locator("select")).to_have_value("")
            print("Lite mode and sibling folders passed")
        except Exception:
            page.screenshot(path=OUT/"lite-failure.png")
            raise


def check_embedded(browser,path):
    with professional_context(browser,viewport={"width":1440,"height":900}) as ctx:
        page=ctx.new_page()
        page.set_default_timeout(7000)
        page.goto(path.resolve().as_uri())
        try:
            canvas=page.locator("#canvas")
            canvas.wait_for()
            expect(page.locator("iframe.web-view")).to_have_count(0)
            canvas.click()
            page.locator(".web-bar button").last.click()
            frame=page.frame_locator("iframe.web-view")
            expect(frame.locator("h1")).to_have_text("去灯塔看海")
            expect(page.locator(".web-files:visible>div")).to_have_count(9)
            print("Self-contained Web demo passed")
        except Exception:
            page.screenshot(path=OUT/"embedded-failure.png")
            raise


if __name__=="__main__":
    with sync_playwright() as p:
        with p.chromium.launch(channel="chrome",headless=True,chromium_sandbox=True) as browser:
            if "--desktop" in sys.argv:
                check_desktop(browser)
            elif "--large" in sys.argv:
                check_large(browser,(ROOT/"dist/Canvas-M5BE-Preview.html").as_uri())
            elif "--lite" in sys.argv:
                check_lite(browser,(ROOT/"dist/Canvas-M5BE-Preview.html").as_uri())
            elif "--embedded" in sys.argv:
                check_embedded(browser,Path(sys.argv[-1]))
            else:
                check_prototype(browser)
                run(browser,sys.argv[1] if len(sys.argv)>1 else (ROOT/"dist/Canvas-M5BE-Preview.html").as_uri())
