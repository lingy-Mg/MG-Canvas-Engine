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
    expect(page.locator(".mc-widget")).to_have_count(15)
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
    if offline:
        assert not errors, errors
        page.close()
        return
    button = page.locator("#tool-interactions")
    button.click()
    shelf = page.locator("#component-shelf")
    expect(shelf).to_be_visible()
    expect(shelf.locator("[data-component]")).to_have_count(18)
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
    field=panel.get_by_label("名称",exact=True)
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
    panel.get_by_role("button",name="高级设置").click()
    expect(page.locator(".mc-tabs")).to_be_visible()
    page.locator(".mc-advanced-panel").get_by_role("button",name="取消").click()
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
    panel.get_by_label("点击后").select_option("complete")
    bounds = face("task").bounding_box()
    page.mouse.click(bounds["x"]+bounds["width"]/2, bounds["y"]+bounds["height"]/2)
    expect(panel.locator(".mc-target")).to_contain_text("移动端验收")
    placed.locator(".mc-action").click()
    expect(stage).to_have_value("done")
    expect(page.locator("dialog[open]")).to_have_count(0)
    page.keyboard.press("Control+z")
    expect(stage).to_have_value("blocked")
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
        browser.close()
        print("Verified native controls, property edits, one-step undo, project transfer, export/reopen and offline editor")


if __name__=="__main__":
    check()
