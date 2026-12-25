"""Test direct insertion, project navigation, panel file edits and offline reopening."""
from pathlib import Path
import re
import runpy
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
        panel.get_by_text("HTML 代码",exact=True).click()
        panel.locator("textarea").fill("<h1>即时预览</h1>")
        panel.locator(".web-apply").click()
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
        panel.get_by_text("HTML 代码",exact=True).click()
        panel.locator("textarea").fill('<link rel="stylesheet" href="main.css"><h1>升级单页</h1>')
        panel.locator(".web-apply").click()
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


def check_desktop(browser):
    desktop = runpy.run_path(str(ROOT/"scripts/check-react-browser.py"))
    request,url = desktop["desktop_route"]()
    native=(ROOT/"src-tauri/src/lib.rs").read_text(encoding="utf-8")
    csp=re.search(r'"(sandbox allow-scripts;[^"]+)"',native).group(1).replace("\\\n","")
    with professional_context(browser,viewport={"width":1440,"height":900}) as ctx:
        ctx.route("**/*",request)
        ctx.route("http://mgweb.localhost/**",lambda route:route.fulfill(path=ROOT/"src-tauri/src/web-frame.html",
            content_type="text/html",headers={"Content-Security-Policy":csp}))
        desktop["install_windows_bridge"](ctx)
        page=ctx.new_page()
        page.set_default_timeout(6000)
        page.on("console",lambda msg:print(msg.text[:220]) if msg.type=="error" else None)
        try:
            page.goto(url)
            page.get_by_role("button", name="直接使用空白画板").click()
            page.locator("#tool-interactions").click()
            page.locator(".mc-drawer-modes button").first.click()
            tile=page.locator(".web-tile")
            expect(tile).to_be_visible()
            canvas=page.locator("#canvas")
            tile.drag_to(canvas)
            expect(page.locator(".web-bar button").last).to_have_text("设置内容")
            drag_files(page,canvas,[EXAMPLE])
            frame=page.frame_locator("iframe.web-view")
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
            print("Desktop sandbox and folder drop passed")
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
            elif "--lite" in sys.argv:
                check_lite(browser,(ROOT/"dist/Canvas-M5BE-Preview.html").as_uri())
            elif "--embedded" in sys.argv:
                check_embedded(browser,Path(sys.argv[-1]))
            else:
                check_prototype(browser)
                run(browser,sys.argv[1] if len(sys.argv)>1 else (ROOT/"dist/Canvas-M5BE-Preview.html").as_uri())
