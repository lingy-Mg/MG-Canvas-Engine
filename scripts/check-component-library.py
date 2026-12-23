"""Exercise the complete specialized component library offline. Run after npm run build."""
from datetime import date, timedelta
from pathlib import Path
import json
import runpy
import subprocess
import sys
import tempfile
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"dist/qa/controls-plus"


def run(*args):
    return json.loads(subprocess.check_output(args,cwd=ROOT,encoding="utf8"))


def widget(page,key):
    return page.locator(f'.mc-widget[data-id="{key}"]')


def actions(page):
    for key in ["buttondashed","buttonlink","buttonround","buttonleading","buttonicon"]:
        button=widget(page,key).locator(".mc-action")
        expect(button).to_have_attribute("aria-pressed","false")
        button.click()
        expect(button).to_have_attribute("aria-pressed","true")
        button.press("Space")
        expect(button).to_have_attribute("aria-pressed","false")
    for key in ["checkboxtile","checkboxchip","switchios","switchcheck","tasktile","taskchip"]:
        before=widget(page,key).locator("input").is_checked()
        widget(page,key).locator(".mc-toggle").click()
        expect(widget(page,key).locator("input")).to_be_checked(checked=not before)
    dates=widget(page,"periods")
    dates.get_by_role("button",name="近 7 天").click()
    today=date.today()
    expect(dates.locator("input").first).to_have_value(str(today-timedelta(days=6)))
    expect(dates.locator("input").last).to_have_value(str(today))
    dates.get_by_role("button",name="清空").click()
    expect(dates.locator("input").first).to_have_value("")
    expect(dates.locator("input").last).to_have_value("")
    widget(page,"today").get_by_role("button",name="今天").click()
    expect(widget(page,"today").locator("input")).to_have_value(str(today))
    for key in ["formdashed","formlink","formround","formleading","formicon"]:
        widget(page,key).locator(".mc-action").click()
        dialog=page.get_by_role("dialog")
        expect(dialog).to_be_visible()
        expect(dialog.locator('input[type=email]')).to_have_count(1)
        dialog.get_by_role("button",name="取消",exact=True).click()
        expect(dialog).to_have_count(0)
    assert page.locator(".mc-timeline li").count()==3
    assert page.locator(".mc-empty-icon").is_visible()


def states(page):
    half=widget(page,"statemixed").get_by_role("checkbox")
    assert half.evaluate("n=>n.indeterminate")
    half.check()
    expect(half).to_be_checked()
    assert not half.evaluate("n=>n.indeterminate")
    half.press("Control+z")
    expect(half).to_have_js_property("indeterminate",True)
    colors=set()
    for state in ["info","success","warning","error"]:
        item=widget(page,"state"+state)
        message=item.get_by_role("status")
        expect(message).to_be_visible()
        colors.add(message.evaluate("n=>getComputedStyle(n).color"))
        expect(item.locator("input")).to_be_enabled()
    assert len(colors)==4,colors
    expect(widget(page,"stateerror").locator("input")).to_have_attribute("aria-invalid","true")
    expect(widget(page,"stateloading").locator("input")).to_be_disabled()
    expect(widget(page,"stateloading").locator(".mc-face")).to_have_attribute("aria-busy","true")
    expect(widget(page,"statereadOnly").locator("input")).to_have_attribute("readonly","")
    expect(widget(page,"statedisabled").locator("input")).to_be_disabled()
    expect(widget(page,"staterequired").locator("input")).to_have_attribute("aria-required","true")
    for key,size in [("large",16),("small",12)]:
        expect(widget(page,"state"+key).locator("input")).to_have_css("font-size",str(size)+"px")
    field=widget(page,"email").locator("input")
    field.fill("bad")
    field.press("Enter")
    expect(field).to_have_attribute("aria-invalid","true")
    field.press("Escape")
    expect(field).to_have_value("hello@example.org")
    widget(page,"buttonicon").locator(".mc-action").press("F2")
    panel=page.locator(".mc-panel")
    expect(panel).to_be_visible()
    feedback=panel.get_by_label("反馈",exact=True)
    feedback.select_option("loading")
    item=widget(page,"buttonicon")
    expect(item.locator(".mc-action")).to_be_disabled()
    panel.get_by_label("反馈文字",exact=True).fill("处理中")
    panel.get_by_label("反馈文字",exact=True).press("Enter")
    expect(item.get_by_role("status")).to_have_text("处理中")
    feedback.select_option("none")
    expect(item.locator(".mc-action")).to_be_enabled()
    panel.get_by_label("图标",exact=True).select_option("save")
    panel.get_by_label("字号",exact=True).select_option("large")
    expect(item).to_have_attribute("data-size","large")
    panel.get_by_role("button",name="关闭组件属性").click()


def shelf(page):
    page.locator("#tool-interactions").click()
    tray=page.locator("#component-shelf")
    expect(tray).to_be_visible()
    buttons=tray.locator(".mc-strip button:visible")
    expect(buttons).to_have_count(13)
    expect(tray.locator("[data-component=variable]")).to_have_count(0)
    expect(tray.locator("[data-component=gantt]")).to_have_count(0)
    seen=set()
    for group in ["输入","日期时间","选择","导航","数值","操作","展示"]:
        tray.get_by_role("button",name=group,exact=True).click()
        titles=buttons.evaluate_all("nodes=>nodes.map(n=>n.title)")
        assert len(set(titles))==len(titles) and not set(titles)&seen
        seen.update(titles)
        if group=="输入":
            assert titles==["单行输入","多行输入","标签输入","取色器","分格码"],titles
            tray.screenshot(path=OUT/"shelf-input.png")
    assert len(seen)==34 and "甘特窗口" not in seen,seen
    query=tray.get_by_role("searchbox")
    for word in ("共享变量","variable","甘特","gantt","没有此控件"):
        query.fill(word)
        expect(tray.locator(".mc-none")).to_be_visible()
    query.press("Escape")
    expect(tray.get_by_role("button",name="展示",exact=True)).to_have_attribute("aria-pressed","true")
    for word in ["单行输入","邮箱","下拉多选","仪表盘","爱心","评分"]:
        query.fill(word)
        expect(buttons).to_have_count(1)
    tray.screenshot(path=OUT/"shelf-rating.png")
    query.fill("rating")
    query.press("Enter")
    page.keyboard.press("Enter")
    placed=page.locator('.mc-widget.selected[data-kind="number"]')
    expect(placed.locator(".mc-face")).to_have_attribute("data-variant","rating")
    expect(placed.get_by_role("radio")).to_have_count(5)
    panel=page.locator(".mc-panel")
    expect(panel.locator(":scope > header strong")).to_have_text("评分")
    style=panel.get_by_label("样式",exact=True)
    assert style.locator("option").all_text_contents()==["星级评分","爱心评分"]
    style.select_option("hearts")
    expect(placed.locator(".mc-face")).to_have_attribute("data-variant","hearts")
    expect(placed.get_by_role("radio",name="3 分")).to_be_checked()
    expect(placed.locator(".mc-label")).to_have_text("评分")
    panel.get_by_role("button",name="关闭组件属性").click()
    page.locator("#tool-interactions").click()
    query.fill("分页")
    query.press("Enter")
    page.keyboard.press("Enter")
    expect(panel.locator(":scope > header strong")).to_have_text("分页")
    expect(placed.locator(".mc-face")).to_have_attribute("data-variant","pagination")
    expect(placed.get_by_role("button",name="第 3 页")).to_have_attribute("aria-current","page")
    style.select_option("pager")
    expect(placed.locator(".mc-face")).to_have_attribute("data-variant","pager")
    expect(placed.locator("input")).to_have_value("3")
    expect(placed.locator("input")).to_have_attribute("max","12")
    panel.get_by_role("button",name="关闭组件属性").click()
    page.locator("#tool-interactions").click()
    tray.get_by_role("button",name="选择",exact=True).click()
    tray.screenshot(path=OUT/"shelf-choice.png")
    tray.get_by_role("button",name="输入",exact=True).click()
    tray.get_by_role("button",name="单行输入",exact=True).click()
    page.keyboard.press("Enter")
    text=page.locator('.mc-widget.selected[data-kind="text"]')
    entry=text.locator("input")
    expect(entry).to_have_attribute("type","text")
    initial_width=text.bounding_box()["width"]
    mode=panel.get_by_label("输入类型",exact=True)
    style.select_option("line")
    expect(text.locator(".mc-face")).to_have_attribute("data-variant","line")
    mode.select_option("email")
    expect(entry).to_have_attribute("type","email")
    expect(entry).to_have_css("border-bottom-width","2px")
    entry.fill("qa@example.org")
    entry.press("Enter")
    expect(entry).to_have_value("qa@example.org")
    entry.press("F2")
    style.select_option("stacked")
    expect(entry).to_have_attribute("type","email")
    expect(entry).to_have_value("qa@example.org")
    expect(text.locator(".mc-face")).to_have_css("display","grid")
    panel.screenshot(path=OUT/"properties-email.png")
    mode.select_option("url")
    expect(mode).to_have_value("email")
    expect(entry).to_have_value("qa@example.org")
    expect(panel.locator("output").last).to_contain_text("已保留原内容")
    mode.select_option("default")
    expect(entry).to_have_attribute("type","text")
    expect(style).to_have_value("stacked")
    expect(text).to_have_css("width","254px")
    assert abs(text.bounding_box()["width"]-initial_width)<1
    panel.get_by_role("button",name="关闭组件属性").click()
    page.locator("#tool-interactions").click()
    query.fill("下划线")
    expect(buttons.filter(has_text="单行输入")).to_have_count(1)
    buttons.filter(has_text="单行输入").click()
    page.keyboard.press("Enter")
    expect(text.locator(".mc-face")).to_have_attribute("data-variant","line")
    panel.get_by_role("button",name="关闭组件属性").click()



def touch_shelf(browser,html):
    for width,height in [(390,844),(860,680),(1280,720)]:
        page=browser.new_page(viewport={"width":width,"height":height},has_touch=True)
        page.context.set_offline(True)
        page.set_default_timeout(5000)
        page.goto(html.as_uri())
        expect(page.locator(".mc-widget")).to_have_count(9)
        if not page.locator("#tool-interactions").is_visible():
            page.locator("#toggle-creation").tap()
        page.locator("#tool-interactions").tap()
        tray=page.locator("#component-shelf")
        tray.get_by_role("searchbox").fill("级联")
        rect=tray.bounding_box()
        assert rect["x"]>=0 and rect["x"]+rect["width"]<=width
        assert rect["y"]+rect["height"]<=page.locator("#main-tools").bounding_box()["y"]
        tray.get_by_role("button",name="层级选择").tap()
        page.touchscreen.tap(width/2,150)
        expect(page.locator(".mc-widget.selected .mc-cascader")).to_be_visible()
        page.close()
    print("Touch shelf placement OK at 390, 860 and 1280 CSS pixels",flush=True)


def review(browser,folder):
    board=Path(folder)/"review.mgcanvas"
    report=run(sys.executable,"-X","utf8",ROOT/"skills/mg-canvas-diagrams/examples/mgcanvas.py",
               "--repo",ROOT,"new",board,"--ops",ROOT/"skills/mg-canvas-diagrams/examples/review-controls.json","--check")
    assert report["verified"] and not report["audit"]["total"],report["audit"]
    html=board.with_suffix(".html")
    run("node","scripts/mgcanvas.mjs","preview","--file",board,"--out",html)
    page=browser.new_page(viewport={"width":1440,"height":920})
    page.context.set_offline(True)
    page.set_default_timeout(5000)
    errors=[]
    page.on("pageerror",lambda err:errors.append(str(err)))
    page.goto(html.as_uri())
    expect(page.locator(".mc-widget")).to_have_count(9)
    expect(page.locator('[data-state="invalid"]')).to_have_count(0)
    page.screenshot(path=OUT/"review.png")
    phase=widget(page,"phase")
    phase.get_by_role("tab",name="开发").click()
    expect(widget(page,"milestones").get_by_role("button",name="开发")).to_have_attribute("aria-current","step")
    widget(page,"switcher").get_by_role("button",name="移入详情").click()
    expect(widget(page,"scope").get_by_role("button",name="移除详情")).to_be_visible()
    widget(page,"percent").get_by_role("slider").press("ArrowRight")
    expect(widget(page,"summary").locator("progress")).to_have_attribute("value","80")
    widget(page,"stars").get_by_role("radio").last.click()
    table=page.evaluate("""async ()=> (await mgCanvasTools.callTool("canvas_read",{detail:"full",ids:["result"]})).structuredContent""")
    values=[cell["text"] for cell in table["objects"][0]["object"]["cells"][1]]
    assert values[1:5]==["开发","首页、搜索、详情","5","80"],values
    result=page.evaluate("""async revision=>(await mgCanvasTools.callTool("canvas_edit",{
      baseRevision:revision,operationId:"reverse-review",
      operations:[{op:"cell",id:"result",row:1,col:1,text:"验收"},{op:"cell",id:"result",row:1,col:4,text:"90"}]
    })).structuredContent""",table["revision"])
    assert result["ok"],result
    expect(phase.get_by_role("tab",name="验收")).to_have_attribute("aria-selected","true")
    expect(widget(page,"percent").get_by_role("slider")).to_have_value("90")
    expect(widget(page,"summary").locator("progress")).to_have_attribute("value","90")
    page.locator("#undo").click()
    expect(phase.get_by_role("tab",name="开发")).to_have_attribute("aria-selected","true")
    expect(widget(page,"summary").locator("progress")).to_have_attribute("value","80")
    assert not errors,errors
    page.close()
    touch_shelf(browser,html)
    print("Table, tabs, rating, transfer, progress, reverse WebMCP edit and single undo OK",flush=True)


def check():
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
        ops=run("node","scripts/component-library.mjs")
        # Pressed state belongs to a toggle with a target. Exercise the five
        # button skins against a real switch while keeping the gallery unchanged.
        for op in ops:
            if op.get("op")=="control" and op["config"]["kind"]=="button":
                op["config"].update(target={"id":"stateoff"},field="value",command="toggle")
        project=Path(folder)/"library.mgcanvas"
        batch=project.with_suffix(".json")
        batch.write_text(json.dumps(ops,ensure_ascii=False),encoding="utf8")
        report=run(sys.executable,"-X","utf8",ROOT/"skills/mg-canvas-diagrams/examples/mgcanvas.py",
                   "--repo",ROOT,"new",project,"--ops",batch,"--check")
        assert report["verified"] and not report["audit"]["total"],report["audit"]
        offline=project.with_suffix(".html")
        run("node","scripts/mgcanvas.mjs","preview","--file",project,"--out",offline)
        browser=pw.chromium.launch(channel="chrome",headless=True)
        review(browser,folder)
        for theme in ["dark","light"]:
            errors=[]
            def gallery():
                # A reload restores the draft, including controls placed in shelf().
                page=browser.new_page(viewport={"width":2220,"height":1670},color_scheme=theme)
                page.context.set_offline(True)
                page.set_default_timeout(5000)
                page.on("pageerror",lambda error:errors.append(str(error)))
                page.goto(offline.as_uri())
                expect(page.locator(".mc-widget")).to_have_count(80)
                expect(page.locator('[data-state="invalid"]')).to_have_count(0)
                return page
            page=gallery()
            page.screenshot(path=OUT/f"all-{theme}.png")
            for fn in [states,actions,shelf]:
                fn(page)
                print(theme,fn.__name__,"OK",flush=True)
            for name in ["extra-inputs","choice-controls","extra-indicators"]:
                page.close()
                page=gallery()
                exercise=runpy.run_path(str(ROOT/f"scripts/check-{name}.py"))["exercise"]
                exercise(page)
                print(theme,name,"OK",flush=True)
            assert not errors,errors
            page.close()
        browser.close()


if __name__=="__main__":
    check()
