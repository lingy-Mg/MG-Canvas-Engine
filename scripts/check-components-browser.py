"""Exercise the project-fed frontend, offline HTML and native form widgets without Tauri."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.request import urlopen
from urllib.error import HTTPError

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "skills/mg-canvas-diagrams/examples"
OUT = ROOT / "dist/qa/components"


def run(*cmd):
    return json.loads(subprocess.check_output(cmd, cwd=ROOT, encoding="utf8"))


def exercise(browser, url, folder, offline=False):
    page = browser.new_page(viewport={"width": 1440, "height": 920})
    page.set_default_timeout(4200)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    if offline:
        page.context.set_offline(True)
    page.goto(url)
    face = lambda key: page.locator(f'.mc-widget[data-id="{key}"]')
    stage = face("stage").locator("select")
    expect(stage).to_have_value("active")
    assert not page.evaluate("!!window.__TAURI_INTERNALS__")
    widgets = page.locator(".mc-widget")
    expect(widgets).to_have_count(18)
    kinds = widgets.evaluate_all("nodes => nodes.map(node=>node.dataset.kind)")
    assert len(set(kinds)) == 17 and kinds.count("text") == 2, kinds
    expect(face("build")).to_have_attribute("data-kind","text")
    expect(stage.locator("option")).to_have_count(4)
    page.wait_for_timeout(420)
    page.screenshot(path=OUT/("offline.png" if offline else "board.png"))
    stage.select_option("blocked")
    expect(face("result")).to_contain_text("阻塞")
    face("finish").locator(".mc-action").click()
    expect(stage).to_have_value("done")
    expect(face("meter").locator("progress")).to_have_attribute("value","100")
    page.keyboard.press("Control+z")
    expect(stage).to_have_value("blocked")
    face("device").get_by_label("平板").check()
    expect(face("device").locator("input:checked")).to_have_count(3)
    face("priority").get_by_label("高").check()
    expect(face("priority").locator("input:checked")).to_have_count(1)
    face("notify").get_by_role("switch").click()
    expect(face("notify").get_by_role("switch")).not_to_be_checked()
    name = face("name").locator("input")
    name.fill("项目负责人")
    name.press("Enter")
    expect(name).to_have_value("项目负责人")
    expect(page.locator("dialog[open]")).to_have_count(0)
    expect(face("result")).to_contain_text("项目负责人")
    face("date").locator("input").fill("2027-01-09")
    expect(face("date").locator("input")).to_have_value("2027-01-09")
    face("dates").get_by_label("验收周期结束").fill("2027-01-18")
    expect(face("gantt")).to_contain_text("2027-01-18")
    face("gantt").get_by_role("button", name="打开甘特图").click()
    dialog = page.get_by_role("dialog")
    expect(dialog.get_by_label("移动端验收 · 结束日")).to_have_value("2027-01-18")
    dialog.get_by_label("移动端验收 · 开始日").fill("2027-01-12")
    dialog.get_by_role("button",name="关闭",exact=True).last.click()
    expect(face("dates").get_by_label("验收周期开始")).to_have_value("2027-01-12")
    face("task").get_by_role("checkbox").check()
    expect(stage).to_have_value("done")
    face("task").get_by_role("checkbox").uncheck()
    stage.select_option("active")
    slider = face("slider").get_by_role("slider")
    slider.press("ArrowRight")
    expect(face("meter").locator("progress")).to_have_attribute("value","40")
    expect(face("result")).to_contain_text("40%")
    face("checked").get_by_role("checkbox").check()
    face("number").locator("input").fill("4")
    face("number").locator("input").press("Enter")
    expect(face("number").locator("input")).to_have_value("4")
    face("note").locator("textarea").fill("桌面和触屏")
    face("note").locator("textarea").press("Control+Enter")
    face("build").locator("input").fill("v2.5")
    face("build").locator("input").press("Enter")
    expect(face("result")).to_contain_text("v2.5")
    face("form").locator(".mc-action").click()
    expect(dialog.get_by_label("备注")).to_have_value("桌面和触屏")
    expect(dialog.get_by_label("提测日期")).to_have_value("2027-01-09")
    expect(dialog.get_by_label("平板")).to_be_checked()
    expect(dialog.get_by_label("高")).to_be_checked()
    assert dialog.bounding_box()["height"] < 720
    if not offline:
        page.screenshot(path=OUT/"compact-form.png")
    dialog.get_by_label("负责人").fill("林夏")
    dialog.get_by_label("备注").fill("通过复测")
    dialog.get_by_role("button",name="提交表单").click()
    expect(dialog).to_have_count(0)
    expect(face("result")).to_contain_text("林夏")
    expect(face("note").locator("textarea")).to_have_value("通过复测")
    page.keyboard.press("Control+z")
    expect(name).to_have_value("项目负责人")
    expect(face("note").locator("textarea")).to_have_value("桌面和触屏")
    stage.select_option("blocked")
    if offline:
        assert not errors, errors
        page.close()
        return
    button = page.locator("#tool-interactions")
    button.click()
    shelf = page.locator("#component-shelf")
    expect(shelf).to_be_visible()
    expect(shelf.locator("[data-component]")).to_have_count(16)
    expect(shelf.locator('[data-component="gantt"]')).to_have_count(0)
    expect(shelf.locator('[data-component="variable"]')).to_have_count(0)
    expect(shelf.locator('[data-component="select"]')).to_be_visible()
    expect(shelf.locator('[data-component="button"]')).to_be_visible()
    expect(page.locator("dialog[open]")).to_have_count(0)
    page.screenshot(path=OUT/"shelf.png")
    shelf.locator('[data-component="select"]').click()
    canvas = page.locator("#canvas")
    b = canvas.bounding_box()
    x,y=b["x"]+715,b["y"]+147
    page.mouse.move(x,y)
    page.mouse.click(x,y)
    panel=page.locator(".mc-panel")
    expect(panel).to_be_visible()
    expect(shelf).to_be_hidden()
    cid = page.locator('.mc-widget.selected[data-kind="select"]').get_attribute("data-id")
    control = page.evaluate("""id => mgCanvasTools.callTool('canvas_read',{detail:'full',ids:[id]})
                            .then(r => r.structuredContent.objects[0].object)""", cid)
    assert control["interaction"]["kind"] == "select"
    position = panel.locator('[data-custom="geometry"]')
    x_field = position.locator('[name="geometry-x"]')
    expect(x_field).to_be_hidden()
    position.locator("summary").click()
    expect(x_field).to_have_value(str(control["at"]["x"]))
    x_field.press("ArrowUp")
    expect(x_field).to_have_value(str(control["at"]["x"] + 1))
    x_field.press("Control+z")
    expect(x_field).to_have_value(str(control["at"]["x"]))
    position.locator("summary").click()
    assert not errors, errors
    field=panel.get_by_label("标题",exact=True)
    field.fill("审核状态")
    field.press("Enter")
    expect(face(cid)).to_contain_text("审核状态")
    panel.get_by_label("选项 1",exact=True).fill("待审核")
    panel.get_by_label("选项 1",exact=True).press("Enter")
    expect(face(cid).locator("select")).to_have_value("待审核")
    panel.get_by_label("状态",exact=True).select_option("disabled")
    expect(face(cid).locator("select")).to_be_disabled()
    panel.get_by_label("状态",exact=True).select_option("readOnly")
    expect(face(cid)).to_have_attribute("data-state","readonly")
    panel.get_by_label("状态",exact=True).select_option("normal")
    expect(face(cid).locator("select")).to_be_enabled()
    panel.get_by_role("button",name="信息",exact=True).click()
    page.wait_for_timeout(250)
    page.screenshot(path=OUT/"properties.png")
    expect(panel.get_by_text("从画布选择")).to_have_count(0)
    panel.get_by_label("样式",exact=True).select_option("line")
    expect(face(cid).locator(".mc-face")).to_have_attribute("data-variant","line")
    page.mouse.click(b["x"]+40,b["y"]+120,button="right")
    menu=page.locator("#arrange-menu")
    expect(menu).to_be_visible()
    expect(menu).not_to_contain_text("联动")
    expect(menu).not_to_contain_text("甘特")
    page.keyboard.press("Escape")
    button.click()
    source = shelf.locator('[data-component="button"]').bounding_box()
    page.mouse.move(source["x"]+source["width"]/2, source["y"]+source["height"]/2)
    page.mouse.down()
    page.mouse.move(b["x"]+975,b["y"]+93,steps=8)
    page.mouse.up()
    placed = page.locator('.mc-widget.selected[data-kind="button"]')
    expect(placed).to_have_count(1)
    panel.locator(".mc-code summary").click()
    panel.get_by_label("组件脚本").fill('task.complete(object("移动端验收"))')
    panel.get_by_role("button",name="保存",exact=True).click()
    expect(panel.locator(".mc-code")).not_to_have_attribute("open","")
    placed.locator(".mc-action").click()
    page.get_by_role("button",name="确认应用").click()
    expect(stage).to_have_value("done")
    expect(page.locator("dialog[open]")).to_have_count(0)
    page.keyboard.press("Control+z")
    expect(stage).to_have_value("blocked")
    face("dates").locator("input").first.press("F2")
    expect(panel.get_by_label("标题",exact=True)).to_have_value("验收周期")
    expect(panel).to_be_visible()
    page.wait_for_function("""()=>document.querySelector('.mc-widget[data-id="dates"]').getBoundingClientRect().right <=
                                document.querySelector('.mc-panel').getBoundingClientRect().left""")
    page.screenshot(path=OUT/"panel-clear.png")
    panel.get_by_role("button",name="关闭组件属性").click()
    with page.expect_download() as download:
        page.locator("#project-export").evaluate("b=>b.click()")
    reopened=folder/"reopened.mgcanvas"
    download.value.save_as(reopened)
    page2 = browser.new_page()
    page2.goto((folder/"offline.html").as_uri())
    page2.on("dialog",lambda dialog:dialog.accept())
    page2.locator("#project-picker").set_input_files(reopened)
    expect(page2.locator(f'.mc-widget[data-id="{cid}"] select')).to_have_value("待审核")
    expect(page2.locator('.mc-widget[data-id="device"] input:checked')).to_have_count(3)
    page2.close()
    assert not errors, errors
    page.close()


def programming(browser,folder):
    project=folder/"联动.mgcanvas"
    report=run(sys.executable,"-X","utf8",EXAMPLES/"mgcanvas.py","--repo",ROOT,"new",project,
               "--ops",EXAMPLES/"component-code.json","--check")
    assert report["verified"] and report["audit"]["total"]==0
    offline=folder/"code.html"
    run("node","scripts/mgcanvas.mjs","preview","--file",project,"--out",offline)
    page=browser.new_page(viewport={"width":1440,"height":920})
    page.set_default_timeout(4200)
    page.context.set_offline(True)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(offline.as_uri())
    face=lambda key:page.locator(f'.mc-widget[data-id="{key}"]')
    expect(page.locator(".mc-widget")).to_have_count(8)
    page.wait_for_timeout(300)
    page.screenshot(path=OUT/"code.png")
    switch=face("toggle").get_by_role("switch")
    tick=face("tick").get_by_role("checkbox")
    switch.click()
    expect(tick).to_be_checked()
    tick.uncheck()
    expect(switch).not_to_be_checked()
    title=face("titleInput").locator("input")
    title.fill("复测通过")
    title.press("Enter")
    expect(title).to_have_value("复测通过")
    version=face("version").locator("input")
    expect(face("build")).to_have_attribute("data-kind","text")
    build=face("build").locator("input")
    build.fill("v2.6")
    build.press("Enter")
    expect(face("echo")).to_contain_text("v2.6")
    face("update").locator(".mc-action").click()
    page.get_by_role("button",name="确认应用").click()
    expect(version).to_have_value("v2.6")
    expect(switch).to_be_checked()
    page.keyboard.press("Control+z")
    expect(version).to_have_value("v2.4")
    expect(switch).not_to_be_checked()
    panel=page.locator(".mc-panel")
    code=panel.get_by_label("组件脚本")
    build.press("F2")
    panel.get_by_label("更新时机").select_option("live")
    panel.locator(".mc-code summary").click()
    code.fill('cell.set(cell("表格01", 2, 2), event.value)')
    panel.get_by_role("button",name="保存并启用").click()
    expect(panel.locator(".mc-code")).not_to_have_attribute("open","")
    panel.get_by_role("button",name="关闭组件属性").click()
    build.fill("v3.0")
    expect(version).to_have_value("v3.0")
    expect(build).to_be_focused()
    build.fill("v4.1")
    build.press("Enter")
    expect(version).to_have_value("v4.1")
    page.keyboard.press("Control+z")
    expect(build).to_have_value("v3.0")
    expect(version).to_have_value("v3.0")
    page.locator("#tool-interactions").click()
    page.locator(".mc-more summary").click()
    page.locator(".mc-more").get_by_role("button",name="编程对象").click()
    d=page.get_by_role("dialog")
    d.get_by_role("searchbox").fill("复测通过")
    obj=d.get_by_label("主题01 的编程名称")
    obj.fill("验收结果")
    obj.press("Enter")
    d.get_by_role("searchbox").fill("验收结果")
    expect(obj).to_have_value("验收结果")
    d.get_by_role("button",name="完成",exact=True).click()
    expect(title).to_have_value("复测通过")
    switch.press("F2")
    panel.locator(".mc-code summary").click()
    expect(code).to_have_value('bind(object("主题01").completed)')
    code.fill('bind(object("不存在").completed)')
    panel.get_by_role("button",name="保存",exact=True).click()
    expect(panel.locator(".mc-code output")).to_contain_text("未找到对象")
    code.fill('bind(object("验收结果").completed)')
    panel.get_by_role("button",name="保存",exact=True).click()
    assert not errors,errors
    page.close()


def galleries(browser,folder):
    for name,args in [("styles",[]),("matrix",["--matrix"])]:
        ops=run("node","scripts/component-gallery.mjs",*args)
        batch=folder/(name+".json")
        batch.write_text(json.dumps(ops,ensure_ascii=False),encoding="utf8")
        project=folder/(name+".mgcanvas")
        result=run(sys.executable,"-X","utf8",EXAMPLES/"mgcanvas.py","--repo",ROOT,"new",project,"--ops",batch,"--check")
        assert result["verified"] and result["audit"]["total"]==0, result["audit"]
        offline=folder/(name+".html")
        run("node","scripts/mgcanvas.mjs","preview","--file",project,"--out",offline)
        page=browser.new_page(viewport={"width": 1760 if args else 1440,"height": 1060 if args else 920})
        page.context.set_offline(True)
        page.set_default_timeout(4200)
        page.goto(offline.as_uri())
        widgets=page.locator(".mc-widget")
        expect(widgets).to_have_count(136 if args else 28)
        face=lambda key: page.locator(f'.mc-widget[data-id="{key}"]')
        expect(page.locator('.mc-widget[data-state="invalid"]')).to_have_count(0)
        page.wait_for_timeout(280)
        page.screenshot(path=OUT/(name+".png"))
        if args:
            groups=widgets.evaluate_all("""nodes=>nodes.map(n=>[n.dataset.kind, getComputedStyle(n).getPropertyValue('--mc-fill')])""")
            assert len(set(kind for kind,fill in groups))==17
            assert len(set((kind,fill) for kind,fill in groups))==136
            expect(face("date3").locator("input")).to_have_css("color-scheme","light")
            expect(face("date7").locator("input")).to_have_css("color-scheme","dark")
            peer=face("progress1").locator("progress").element_handle()
            face("range2").get_by_role("slider").press("ArrowRight")
            expect(face("progress2").locator("progress")).to_have_attribute("value","36")
            expect(face("gantt2")).to_contain_text("36%")
            expect(face("progress1").locator("progress")).to_have_attribute("value","35")
            assert peer.evaluate("node=>node.isConnected"), "A separate task should retain its native inputs"
        else:
            colors=page.locator('.mc-widget[data-id^="color"] .mc-action')
            assert len(set(colors.evaluate_all("nodes=>nodes.map(n=>getComputedStyle(n).backgroundColor)")))==8
            for i,radius in enumerate(["0px","10px","24px"]):
                expect(face("shape"+str(i)).locator(".mc-action")).to_have_css("border-radius",radius)
            pressed=face("shape3").locator(".mc-action")
            expect(pressed).to_have_attribute("aria-pressed","true")
            pressed.click()
            expect(pressed).to_have_attribute("aria-pressed","false")
            readonly=face("input1").locator("input")
            expect(readonly).to_be_enabled()
            expect(readonly).not_to_be_editable()
            readonly.click()
            expect(page.locator(".mc-panel")).to_be_hidden()
            expect(face("input2").locator("input")).to_be_disabled()
            expect(face("input3")).to_contain_text("*")
            choice=face("blank").locator("select")
            choice.select_option("进行中")
            choice.select_option("")
            expect(choice).to_have_value("")
        page.close()


def check():
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        folder=Path(tmp)
        project=folder/"独立画板.mgcanvas"
        offline=folder/"offline.html"
        result=run(sys.executable,"-X","utf8",EXAMPLES/"mgcanvas.py","--repo",ROOT,"new",project,"--ops",EXAMPLES/"components.json","--check")
        assert result["verified"] and result["audit"]["total"]==0
        run("node","scripts/mgcanvas.mjs","preview","--file",project,"--out",offline)
        original=project.read_bytes()
        browser=pw.chromium.launch(channel="chrome",headless=True)
        with subprocess.Popen(["node","scripts/serve.mjs","--file",project],cwd=ROOT,stdout=subprocess.PIPE,
                              text=True,env={**os.environ,"PORT":"0"}) as server:
            try:
                url=server.stdout.readline().strip().split(" ")[-1]
                assert url.startswith("http://127.0.0.1:") and "/board/" in url
                try:
                    urlopen(url+"/other",timeout=3)
                    raise AssertionError("Unexpected file access")
                except HTTPError as error:
                    assert error.code==404
                exercise(browser,url,folder)
                exercise(browser,offline.as_uri(),folder,True)
            finally:
                server.terminate()
        assert project.read_bytes()==original
        programming(browser,folder)
        galleries(browser,folder)
        browser.close()
        print("Verified native controls, property edits, one-step undo, project transfer, export/reopen and offline editor")


if __name__=="__main__":
    check()
