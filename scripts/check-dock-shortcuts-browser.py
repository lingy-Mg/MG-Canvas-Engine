"""Exercise dock shortcuts, contact areas, keyboard focus and secondary rail scrolling."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context, set_workspace_theme


def walk_focus(page, strip_id, ids, output=None):
    first=page.locator("#"+ids[0])
    first.focus()
    page.keyboard.press("Tab")
    page.keyboard.press("Shift+Tab")
    widths={}
    for index,id in enumerate(ids+list(reversed(ids[:-1]))):
        if index:
            page.keyboard.press("Tab" if index<len(ids) else "Shift+Tab")
        control=page.locator("#"+id)
        expect(control).to_be_focused()
        page.evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))")
        edges=control.evaluate("""(e,id)=>{
          const strip=document.getElementById(id),rail=strip.getBoundingClientRect(),r=e.getBoundingClientRect();
          const l=rail.left+strip.clientLeft,t=rail.top+strip.clientTop;
          const k=e.querySelector('kbd')?.getClientRects()[0]??r;
          return {start:Math.min(r.left,k.left)-l,end:l+strip.clientWidth-Math.max(r.right,k.right),
            top:Math.min(r.top,k.top)-t,bottom:t+strip.clientHeight-Math.max(r.bottom,k.bottom),
            outline:getComputedStyle(e).outlineStyle,width:r.width};
        }""",strip_id)
        assert min(edges[k] for k in ("start","end","top","bottom"))>=0 and edges["outline"]!="none",(id,index,edges)
        widths[id]=edges["width"]
        if strip_id=="main-tools":
            hint=page.locator("#dock-hint")
            expect(hint).to_be_visible()
            name=control.locator(":scope > span").text_content()
            if control.get_attribute("data-current-tool") or control.get_attribute("data-box-command"):
                name=control.get_attribute("aria-label")
            expect(hint.locator("strong")).to_have_text(name)
            key=control.locator(".dock-key")
            if key.count():
                expect(hint.locator("kbd")).to_contain_text(key.text_content())
            assert hint.evaluate("e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight}")
        if output and (index==len(ids)-1 or index==2*len(ids)-2):
            rail=page.locator("#"+strip_id).bounding_box()
            page.screenshot(path=output/f"tab-{id}-390.png",
                clip={"x":0,"y":rail["y"]-4,"width":390,"height":rail["height"]+8})
    return widths


def check_touch(browser,preview):
    ctx=browser.contexts[0]
    p=ctx.pages[0]
    url="http://127.0.0.1/mg-touch-dock"
    p.route(url,lambda r:r.fulfill(path=preview,content_type="text/html; charset=utf-8"))
    p.goto(url)
    p.locator("#status[data-workspace=ready]").wait_for(state="attached")
    cdp=ctx.new_cdp_session(p)
    def tap(control):
        box=control.bounding_box()
        point={"x":box["x"]+box["width"]/2,"y":box["y"]+box["height"]/2}
        cdp.send("Input.synthesizeTapGesture",{**point,"duration":100,"gestureSourceType":"touch"})

    for theme in ("light","dark"):
        set_workspace_theme(p, theme)
        toggle=p.locator("#toggle-creation")
        ink=p.locator("#tool-ink")
        tap(toggle)
        expect(ink).to_be_visible()
        assert ink.bounding_box()["height"]>=44
        tap(ink)
        expect(ink).to_have_attribute("aria-pressed","true")
        expect(toggle).to_have_attribute("aria-expanded","false")
        expect(p.locator("#ink-tools")).to_be_visible()
        assert p.locator("#ink-pen").bounding_box()["height"]>=44
        tap(p.locator("#tool-select"))
    print("Android touch",p.evaluate("innerWidth"),"CSS px, tool menu and both themes verified",flush=True)
    cdp.detach()


def check(browser, preview, output, narrow=False, apple=False):
    width = 390 if narrow else 1280
    ctx = professional_context(browser, viewport={"width":width,"height":780},device_scale_factor=1,reduced_motion="reduce")
    if apple:
        ctx.add_init_script("""Object.defineProperty(navigator,'platform',{get:()=>'MacIntel'});
          Object.defineProperty(navigator,'userAgentData',{get:()=>({platform:'macOS'})});""")
    p = ctx.new_page()
    p.set_default_timeout(6500)
    p.on("dialog",lambda d:d.accept())
    p.goto(preview.as_uri())
    p.locator("#status[data-workspace=ready]").wait_for(state="attached")
    doc={"schemaVersion":1,"id":"dock-qa","theme":"paper","order":[],"objects":{},"assets":{}}
    p.locator("#project-picker").set_input_files({"name":"dock.mgcanvas","mimeType":"application/json","buffer":json.dumps(doc).encode()})
    expect(p.locator("#status")).to_contain_text("项目已打开")
    canvas=p.locator("#canvas")
    def press(key):
        canvas.focus()
        p.keyboard.press(key)
    def pressed(id,yes=True):
        expect(p.locator("#"+id)).to_have_attribute("aria-pressed","true" if yes else "false")
    def click_tool(id):
        if not p.locator("#"+id).is_visible():
            p.locator("#toggle-creation").click()
        p.locator("#"+id).click()

    try:
        for id,key in (("tool-select","V"),("tool-hand","H"),("tool-connect","C"),("tool-mind","M"),
                       ("tool-shapes","R"),("tool-sticky","T"),("tool-ink","P"),("shape-process","R"),("shape-line","L"),
                       ("mind-child","Tab"),("mind-sibling","Enter"),("mind-edit","F2"),("mind-done","Esc"),
                       ("path-finish","Enter"),("path-cancel","Esc"),("path-insert","I"),
                       ("undo","⌘Z" if apple else "Ctrl+Z"),("redo","⇧⌘Z" if apple else "Ctrl+Y")):
            expect(p.locator("#"+id+" .dock-key")).to_have_text(key)
        redo=p.locator("#redo")
        groups=p.locator("#main-tools > .dock-group")
        expect(groups).to_have_count(3)
        for group,count in (("navigation",2),("creation",8 if narrow else 12),("history",2)):
            expect(p.locator("#main-tools .dock-"+group+" button.tool")).to_have_count(count)
        expect(p.locator("#customize-dock")).to_be_visible(visible=not narrow)
        expect(p.locator("#table-picker")).to_be_visible(visible=not narrow)
        expect(p.locator("#tool-table")).to_have_attribute("aria-controls","table-options")
        expect(p.locator("#tool-sticky")).to_have_attribute("aria-keyshortcuts","T")
        expect(redo).to_have_attribute("aria-keyshortcuts","Meta+Shift+Z" if apple else "Control+Y Control+Shift+Z")
        expect(redo).to_have_attribute("data-dock-hint","重做（⇧⌘Z）" if apple else "重做（Ctrl+Y 或 Ctrl+Shift+Z）")
        hand=p.locator("#tool-hand")
        hand.hover()
        hint=p.locator("#dock-hint")
        expect(hint).to_be_visible(timeout=750)
        expect(hint).to_contain_text("平移")
        expect(hint).to_contain_text("H")
        p.mouse.move(1,1)
        expect(hint).to_be_hidden()
        if narrow:
            p.locator("#toggle-creation").click()
            expect(p.locator("#customize-compact-dock")).to_be_visible()
        for id,name in (("tool-shapes","图形"),("tool-image","图片"),("tool-table","工具箱")):
            expect(p.locator("#"+id)).to_have_accessible_name(name)
        if redo.is_visible():
            expect(redo).to_have_accessible_name("重做")
        if narrow:
            p.locator("#toggle-creation").click()
        for id in ("tool-table","tool-document","tool-path","tool-image","shape-decision"):
            assert p.locator("#"+id+" .dock-key").count()==0
        for key,id in [("h","tool-hand"),("v","tool-select"),("m","tool-mind"),("c","tool-connect"),("t","tool-sticky")]:
            press(key)
            pressed(id)
        expect(p.locator("#paper-f9e7a6")).to_be_checked()
        # Leave the later connector endpoints clear of the full-height yellow note.
        canvas.click(position={"x":width/2-35,"y":32})
        field=p.locator("textarea.card-input")
        expect(field).to_be_focused()
        cdp=ctx.new_cdp_session(p)
        field.evaluate("""e=>{window.qaIME=[];for(const name of ['compositionstart','compositionend'])
          e.addEventListener(name,()=>qaIME.push(name));}""")
        cdp.send("Input.imeSetComposition",{"text":"中文","selectionStart":2,"selectionEnd":2})
        cdp.send("Input.insertText",{"text":"中文"})
        field.press("p")
        field.press("t")
        expect(field).to_have_value("中文pt")
        assert p.evaluate("qaIME")==["compositionstart","compositionend"]
        field.press("Control+Enter")
        expect(field).to_have_count(0)
        expect(p.locator("#layers .layer")).to_have_count(1)
        mod="Meta" if apple else "Control"
        press(mod+"+z")
        expect(p.locator("#layers .layer")).to_have_count(0)
        press(mod+"+Shift+z")
        expect(p.locator("#layers .layer")).to_have_count(1)
        if not apple:
            press("Control+z")
            press("Control+y")
            expect(p.locator("#layers .layer")).to_have_count(1)
        for key,message in (("r","拖出图形大小"),("l","自由直线")):
            press(key)
            pressed("tool-shapes" if key=="r" else "tool-connect")
            expect(p.locator("#flow-help")).to_contain_text(message)
        click_tool("tool-shapes")
        expect(p.locator("#shape-palette")).to_be_visible()
        if narrow:
            walk_focus(p,"shape-palette",["shape-process","shape-decision","shape-line","shape-arrow"])
        for id in ("shape-process","shape-line"):
            item=p.locator("#"+id)
            item.scroll_into_view_if_needed()
            # The desktop shape palette places the key beside the caption.
            assert item.evaluate("""e=>{const r=e.getBoundingClientRect(),l=e.querySelector('span').getBoundingClientRect(),
                k=e.querySelector('kbd').getBoundingClientRect();
                return r.height>=32&&l.right<=k.left&&k.width>0&&k.right<=r.right&&k.top>=r.top&&k.bottom<=r.bottom}""")
        if not narrow and not apple:
            set_workspace_theme(p, "light")
            p.locator("#shape-process").hover()
            top=p.locator("#shape-palette").bounding_box()
            dock=p.locator("#main-tools").bounding_box()
            p.screenshot(path=output/"dock-shapes.png",clip={"x":dock["x"]-6,"y":top["y"]-6,
                "width":dock["width"]+12,"height":dock["y"]+dock["height"]-top["y"]+12})
        p.locator("#shape-palette").get_by_role("button",name="箭头",exact=True).click()
        expect(canvas).to_be_focused()
        expect(p.locator("#flow-help")).to_contain_text("箭尾")
        pressed("tool-connect")
        pressed("connect-snap")
        p.locator("#connect-snap").click()
        pressed("connect-snap", False)
        expect(p.locator("#connect-tools")).to_be_visible()
        bounds=canvas.bounding_box()
        p.mouse.move(bounds["x"]+255,bounds["y"]+350)
        p.mouse.down()
        p.mouse.move(bounds["x"]+115,bounds["y"]+245,steps=5)
        expect(p.locator("#layers .layer")).to_have_count(1)
        p.mouse.up()
        arrow,=p.evaluate("""async ()=>(await mgCanvasTools.callTool('canvas_read',
            {kind:'connector', detail:'full'})).structuredContent.objects.map(row=>row.object)""")
        assert arrow["routing"]=="straight" and arrow["arrow"]=="end"
        assert arrow["stroke"]==canvas.evaluate("e=>getComputedStyle(e).getPropertyValue('--brand').trim()")
        assert arrow["from"]["kind"]==arrow["to"]["kind"]=="free"
        assert all(arrow["from"]["point"][axis]>arrow["to"]["point"][axis] for axis in ("x","y"))
        press("Escape")
        pressed("tool-select")
        press(mod+"+z")
        expect(p.locator("#layers .layer")).to_have_count(1)
        press("c")
        pressed("connect-snap")
        p.locator("#connect-arrow").select_option("none")
        expect(p.locator("#connect-arrowhead")).to_be_disabled()
        for key,value in (("routing","curve"),("arrow","both"),("arrowhead","open"),("linePattern","dashed")):
            p.locator("#connect-"+key).select_option(value)
        assert p.locator("#connect-tools").evaluate("e=>e.scrollWidth===e.clientWidth")
        p.mouse.move(bounds["x"]+115,bounds["y"]+245)
        p.mouse.down()
        p.mouse.move(bounds["x"]+255,bounds["y"]+350,steps=6)
        p.mouse.up()
        line,=p.evaluate("""async ()=>(await mgCanvasTools.callTool('canvas_read',
            {kind:'connector', detail:'full'})).structuredContent.objects.map(row=>row.object)""")
        assert line["from"]["kind"]==line["to"]["kind"]=="free"
        assert [line[k] for k in ("routing","arrow","arrowhead","linePattern")]==["curve","both","open","dashed"]
        press("Escape")
        expect(p.locator("#connect-tools")).to_be_hidden()
        press(mod+"+z")
        expect(p.locator("#layers .layer")).to_have_count(1)
        click_tool("tool-path")
        canvas.click(position={"x":130,"y":160})
        canvas.click(position={"x":170,"y":170})
        press("Enter")
        expect(p.locator("#path-tools")).to_be_hidden()
        expect(p.locator("#layers .layer")).to_have_count(2)
        click_tool("tool-path")
        press("Escape")
        expect(p.locator("#path-tools")).to_be_hidden()
        press(mod+"+z") # Keep both history buttons enabled for actual Tab navigation.
        expect(redo).to_be_enabled()
        expect(p.locator("#undo")).to_be_enabled()
        press("p")
        pressed("tool-ink")
        pressed("ink-swatch-e34935")
        for theme in ("light","dark"):
            set_workspace_theme(p, theme)
            rects=p.locator("#main-tools").evaluate("""dock=>{
              const box=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};};
              const rows=Array.from(dock.querySelectorAll('button.tool')).filter(b=>b.getClientRects().length).map(b=>{
                const hint=b.querySelector('kbd'), chip=b.querySelector('i');
                const icon=b.querySelector(':scope > svg.ui-icon.dock-symbol'), label=b.querySelector(':scope > span');
                return {id:b.id,button:box(b),icon:box(icon),captionClip:getComputedStyle(label).clipPath,
                  disabled:b.disabled,tip:b.dataset.dockHint,title:b.title,keyVisible:!!hint?.getClientRects().length,
                  chip:chip&&box(chip)};
              });
              const upper=document.querySelector('#ink-tools');
              return {dock:box(dock),upper:box(upper),rows,scroll:dock.scrollWidth-dock.clientWidth,
                vertical:[dock,upper].map(e=>e.scrollHeight-e.clientHeight)};
            }""")
            assert rects["scroll"]==0,(width,rects["scroll"])
            assert rects["vertical"]==[0,0],(width,rects["vertical"])
            gap=rects["dock"]["y"]-rects["upper"]["y"]-rects["upper"]["h"]
            assert gap>=5,(theme,gap)
            for row in rects["rows"]:
                icon,b=row["icon"],row["button"]
                assert b["h"]>=44 and b["w"]>=44,(row["id"],b)
                assert icon["w"]==icon["h"]>=21 and row["captionClip"]=="inset(50%)",row
                assert row["tip"] and not row["title"] and not row["keyVisible"],row
                for pos,size in (("x","w"),("y","h")):
                    assert abs(icon[pos]+icon[size]/2-b[pos]-b[size]/2)<=2,row
                if row["chip"]:
                    chip=row["chip"]
                    assert chip["w"]>0 and chip["h"]>0 and b["x"]<=chip["x"] and b["y"]<=chip["y"],row
                    assert chip["x"]+chip["w"]<=b["x"]+b["w"] and chip["y"]+chip["h"]<=b["y"]+b["h"],row
            if narrow:
                widths=walk_focus(p,"main-tools",[row["id"] for row in rects["rows"] if not row["disabled"]],output if theme=="dark" else None)
                print(theme,"390px Tab / Shift+Tab verified",len(widths),"buttons",flush=True)
                for id in ("tool-select","toggle-creation","ink-pen","ink-finger"):
                    e=p.locator("#"+id)
                    e.scroll_into_view_if_needed()
                    assert e.evaluate("e=>{let r=e.getBoundingClientRect();return r.x>=0&&r.right<=innerWidth}")
                toggle=p.locator("#toggle-creation")
                toggle.focus()
                toggle.press("Enter")
                expect(p.locator("#tool-document")).to_be_focused()
                p.keyboard.press("Tab")
                expect(p.locator("#tool-interactions")).to_be_focused()
                p.keyboard.press("Escape")
                expect(toggle).to_be_focused()
                expect(p.locator("#creation-tools")).to_be_hidden()
            if not apple:
                p.mouse.move(1,1)
                x=0 if narrow else max(0,rects["dock"]["x"]-6)
                y=rects["upper"]["y"]-7
                p.screenshot(path=output/f"dock-{theme}-{width}.png",
                    clip={"x":x,"y":y,"width":min(width-x,rects["dock"]["w"]+12),
                          "height":rects["dock"]["y"]+rects["dock"]["h"]-y+7})
            # Keyboard focus should be visible despite the scroll container's clipping.
            p.locator("#tool-select").focus()
            p.keyboard.press("Tab")
            assert p.evaluate("getComputedStyle(document.activeElement).outlineStyle")!="none"
        if not narrow:
            for test_width in (650,760,780,800,1002,1100):
                p.set_viewport_size({"width":test_width,"height":780})
                for brush in ("highlighter","eraser","pen"):
                    p.locator("#ink-"+brush).click()
                    horizontal,vertical=p.locator("#main-tools").evaluate(
                        "e=>[e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight]")
                    assert vertical==0,(test_width,brush,vertical)
                    assert horizontal==0,(test_width,brush,horizontal)
                    assert p.locator("#ink-main-color").is_visible()==(p.locator("#tool-ink").is_visible() and brush!="eraser")
        print(width,"Mac legend" if apple else "Windows", "dock width",round(rects["dock"]["w"]),
              "scroll overshoot",rects["scroll"],"gap",gap,flush=True)
    finally:
        ctx.close()


def check_basic_shapes(browser, preview, output, lite):
    factory = browser.new_context if lite else lambda **options: professional_context(browser, **options)
    with factory(locale="zh-CN", viewport={"width": 1440, "height": 900}, reduced_motion="reduce") as ctx:
        page = ctx.new_page()
        page.set_default_timeout(5000)
        page.goto(preview.as_uri())
        page.locator("#status[data-workspace=ready]").wait_for(state="attached")
        doc = dict(id="shapes", format="mg-canvas.project", version=3, objects=[], assets=[])
        page.locator("#project-picker").set_input_files(dict(name="shapes.mgcanvas", mimeType="application/json",
                                                             buffer=json.dumps(doc).encode()))
        expect(page.locator("#status")).to_contain_text("项目已打开")

        def objects():
            return page.evaluate("""async ()=>(await mgCanvasTools.callTool('canvas_read',{detail:'full'}))
                .structuredContent.objects.map(item=>item.object)""")

        page.locator("#tool-shapes").click()
        palette = page.locator("#shape-palette")
        expect(palette).to_be_visible()
        expect(palette.locator("#shape-process")).to_have_attribute("aria-pressed", "true")
        for name in ("rectangle", "circle", "capsule", "triangle", "solid", "dashed", "outline"):
            expect(palette.locator("#shape-"+name)).to_have_count(0)
        page.screenshot(path=output/("flow-lite.png" if lite else "flow-pro.png"))
        if lite:
            page.set_viewport_size({"width": 360, "height": 720})
            for kind in ("process", "decision", "stickers"):
                expect(page.locator("#shape-"+kind)).to_be_in_viewport(ratio=1)
            expect(page.locator("#tool-interactions")).to_be_hidden()
            page.screenshot(path=output/"flow-narrow.png")
            return
        page.keyboard.press("Escape")
        page.locator("#tool-interactions").click()
        drawer = page.locator("#component-drawer")
        expect(drawer.get_by_role("button",name="原型设计",exact=True)).to_have_attribute("aria-pressed", "true")
        expect(drawer.locator(".mc-prototype")).to_have_count(48)
        drawer.screenshot(path=output/"prototype-shapes.png")
        drawer.get_by_role("button",name="交互控件",exact=True).click()
        expect(drawer.locator(".mc-prototype:visible")).to_have_count(0)
        expect(drawer.locator(".mc-control-entry:visible").first).to_be_visible()
        drawer.get_by_role("button",name="图形",exact=True).click()
        canvas = page.locator("#canvas")
        for i, (name, start, end) in enumerate([
            ("空心矩形", (350, 190), (1040, 605)), ("圆形", (510, 366), (390, 300)),
            ("虚线三角形", (624, 267), (734, 350)), ("虚线胶囊", (789, 282), (972, 337)),
            ("直线", (395, 443), (958, 443)), ("虚线", (395, 525), (958, 525))]):
            drawer.locator(f'.mc-prototype[data-prototype="{name}"]').click()
            page.mouse.move(*start)
            page.mouse.down()
            page.mouse.move(*end, steps=6)
            page.mouse.up()
            expect(palette).to_be_hidden()
            items = objects()
            assert len(items) == i + 1, (name, items)
            item = items[-1]
            assert (item.get("linePattern") == "dashed") == name.startswith("虚线"), item
            if name == "空心矩形":
                for pattern in ("dashed", "solid"):
                    page.locator("input[name=outlinePattern][value="+pattern+"]").locator("..").click()
                    assert objects()[-1].get("linePattern", "solid") == pattern
            if name == "圆形":
                assert item["width"] == item["height"] == 2 * item["cornerRadius"]
        search = drawer.get_by_role("searchbox")
        search.fill("六边形")
        expect(drawer.locator(".mc-prototype:visible")).to_have_count(1)
        drawer.locator(".mc-prototype:visible").drag_to(canvas,target_position={"x":698,"y":665},steps=10)
        assert objects()[-1]["closed"] and len(objects()[-1]["vertices"]) == 6
        search.fill("任意多边形")
        search.press("Enter")
        expect(page.locator("#path-finish")).to_be_hidden()
        expect(page.locator("#path-close")).to_have_text("完成多边形")
        for pt in [(830,365),(925,388),(864,405),(830,423),(815,392)]:
            page.mouse.click(*pt)
        page.keyboard.press("Backspace")
        page.keyboard.press("Enter")
        assert len(objects()) == 8 and objects()[-1]["closed"] and len(objects()[-1]["vertices"]) == 4
        canvas.press("Control+z")
        assert len(objects()) == 7
        canvas.press("Control+y")
        assert len(objects()) == 8
        drawer.locator(".mc-prototype:visible").drag_to(canvas,target_position={"x":560,"y":400},steps=8)
        for pt in [(510,500),(595,510)]:
            page.mouse.click(*pt)
        page.locator("#path-close").click()
        assert len(objects()) == 9 and len(objects()[-1]["vertices"]) == 3
        canvas.press("Control+z")
        drawer.locator(".mc-prototype:visible").click()
        page.mouse.click(800,390)
        page.keyboard.press("Escape")
        assert len(objects()) == 8
        search.fill("")
        page.screenshot(path=output/"prototype-board.png")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("--touch-cdp",help="Use a narrow Android test browser at this loopback CDP endpoint")
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        if args.touch_cdp:
            check_touch(pw.chromium.connect_over_cdp(args.touch_cdp),args.preview.resolve())
        else:
            browser=pw.chromium.launch(channel="chrome",chromium_sandbox=True,headless=True,
                args=["--force-device-scale-factor=1"])
            try:
                for lite in (True, False):
                    check_basic_shapes(browser, args.preview.resolve(), args.output, lite)
                for narrow,apple in ((False,False),(True,False),(False,True)):
                    check(browser,args.preview.resolve(),args.output,narrow,apple)
            finally:
                browser.close()
