"""Build and operate every component variant in an offline Chrome editor."""
import json
import re
from pathlib import Path
import subprocess
import sys
import tempfile

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/components"
CLI = ROOT / "skills/mg-canvas-diagrams/examples/mgcanvas.py"


def run(*args):
    return json.loads(subprocess.check_output(args, cwd=ROOT, encoding="utf8"))


def exercise(page, samples):
    widget = lambda key: page.locator(f'.mc-widget[data-id="{key}"]')
    field = lambda key: widget(key).locator("input")
    widgets = page.locator(".mc-widget")
    expect(widgets).to_have_count(86)
    expect(page.locator('.mc-widget[data-state="invalid"]')).to_have_count(0)
    visible = widgets.evaluate_all("""nodes => nodes.map(n=>{
        const box=n.querySelector(".mc-face"), choices=n.querySelector(".mc-options");
        const labels=Array.from(choices?.querySelectorAll("label")??[]);
        return [n.dataset.id, n.dataset.kind, box.dataset.variant, box.dataset.layout,
                new Set(labels.map(l=>l.offsetTop)).size,
                !choices||choices.scrollHeight<=choices.clientHeight+1];
    })""")
    assert len({(kind, style) for _,kind,style,*_ in visible}) == 66
    for key,kind,style,layout,lines,fits in visible:
        c = samples[key]
        assert (kind,style,layout)==(c["kind"],c["settings"]["variant"],c["settings"].get("layout")), key
        if layout:
            assert lines=={"row":1,"column":4,"grid":2}[layout] and fits, (key,lines,fits)
    expect(widget("progress3").locator(".mc-amount")).to_have_css("background-image", re.compile("conic-gradient"))
    page.screenshot(path=OUT/"variants.png")

    # Changing a choice anywhere must update its parallel layouts and underlying task.
    widget("multicolumn1").get_by_label("声").click()
    for layout in ["row","grid","column"]:
        expect(widget("multi"+layout+"1").get_by_label("声")).to_be_checked()
    widget("radiogrid3").get_by_label("急").click()
    for layout in ["row","grid","column"]:
        expect(widget("radio"+layout+"3").get_by_label("急")).to_be_checked()
    widget("number4").get_by_role("button",name="增加首页").click()
    expect(widget("progress0").locator("progress")).to_have_attribute("value","36")
    expect(field("number0")).to_have_value("36")
    widget("number4").get_by_role("button",name="减少首页").click()
    expect(field("number0")).to_have_value("35")
    widget("switch0").get_by_role("switch").click()
    expect(field("task0")).to_be_checked()
    expect(field("checkbox0")).to_be_checked()
    expect(widget("select0").locator("select")).to_have_value("done")
    widget("button4").locator(".mc-action").click()
    expect(field("switch0")).not_to_be_checked()
    widget("checkbox2").locator("label").click()
    expect(field("task2")).to_be_checked()
    field("date1").fill("2027-03-10")
    expect(field("dates1").first).to_have_value("2027-03-10")
    expect(widget("build2")).to_have_attribute("data-kind","text")
    field("build2").fill("v3.9")
    field("build2").press("Enter")
    expect(widget("display2")).to_contain_text("v3.9")
    expect(widget("display1")).to_contain_text("v2.1")
    page.keyboard.press("Control+z")
    expect(field("build2")).to_have_value("v2.2")
    expect(widget("display2")).to_contain_text("v2.2")
    widget("form1").locator(".mc-action").click()
    dialog=page.get_by_role("dialog")
    expect(dialog).to_be_visible()
    expect(dialog.get_by_label("声")).to_be_checked()
    dialog.get_by_label("图").click()
    dialog.get_by_role("button",name="提交表单").click()
    expect(dialog).to_have_count(0)
    expect(widget("multicolumn1").get_by_label("图")).not_to_be_checked()
    page.keyboard.press("Control+z")
    expect(widget("multicolumn1").get_by_label("图")).to_be_checked()

    # Exercise the inspector without a head label or requiring a mouse hover.
    field("multirow0").first.press("F2")
    panel=page.locator(".mc-panel")
    expect(panel).to_be_visible()
    box=widget("multirow0").locator(".mc-face")
    panel.get_by_label("样式",exact=True).select_option("cards")
    expect(box).to_have_attribute("data-variant","cards")
    panel.get_by_label("排列",exact=True).select_option("column")
    expect(box).to_have_attribute("data-layout","column")
    expect(box.locator(".mc-options")).to_have_css("display","grid")
    assert box.evaluate("n=>n.clientHeight>150")
    title=box.locator(".mc-label")
    panel.get_by_label("显示标题",exact=True).uncheck()
    expect(title).to_be_hidden()
    expect(widget("multirow0").get_by_role("group",name="首页")).to_be_visible()
    panel.get_by_label("显示标题",exact=True).check()
    expect(title).to_be_visible()
    name=panel.get_by_label("标题",exact=True)
    name.fill("")
    name.press("Enter")
    expect(title).to_be_hidden()
    expect(widget("multirow0").get_by_role("group",name="多选组")).to_be_visible()


def check():
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        folder=Path(tmp)
        batch,project,offline=folder/"variants.json",folder/"variants.mgcanvas",folder/"variants.html"
        ops=run("node","scripts/component-variants.mjs")
        batch.write_text(json.dumps(ops,ensure_ascii=False),encoding="utf8")
        report=run(sys.executable,"-X","utf8",CLI,"--repo",ROOT,"new",project,"--ops",batch,"--check")
        assert report["verified"] and report["audit"]["total"]==0, report["audit"]
        run("node","scripts/mgcanvas.mjs","preview","--file",project,"--out",offline)
        browser=pw.chromium.launch(channel="chrome",headless=True)
        editor=professional_context(browser,viewport={"width":2400,"height":1570},offline=True)
        page=editor.new_page()
        errors=[]
        page.on("pageerror",lambda error: errors.append(str(error)))
        page.set_default_timeout(4500)
        # A laptop-sized window fits the full board at about 28%. Verify that
        # it still shows the actual widgets, including their current values.
        small=professional_context(browser,viewport={"width":1280,"height":720},offline=True)
        overview=small.new_page()
        overview.on("pageerror",lambda error: errors.append(str(error)))
        overview.goto(offline.as_uri())
        expect(overview.locator(".mc-widget")).to_have_count(86,timeout=5000)
        zoom=overview.evaluate("""async()=> (await mgCanvasTools.callTool(
            "canvas_read",{detail:"full",ids:["switch0"]})).structuredContent.viewport.zoom""")
        assert .15<=zoom<.35, zoom
        expect(overview.locator('.mc-widget[data-id="multicolumn1"]').get_by_label("图")).to_be_checked()
        expect(overview.locator('.mc-widget[data-id="switch0"]').get_by_role("switch")).to_be_visible()
        overview.screenshot(path=OUT/"variants-overview.png")
        small.close()
        page.goto(offline.as_uri())
        exercise(page,{op["id"]:op["config"] for op in ops if op["op"]=="control"})
        assert not errors, errors
        editor.close()
        browser.close()
        print("Verified 86 native controls, 66 base variants, linked version fields, row/column/grid bindings, stepper, form, naming and appearance")


if __name__=="__main__":
    check()
