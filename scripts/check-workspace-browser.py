"""Check the standalone workspace with Playwright and a local Chromium browser."""
import argparse
import json
import re
from pathlib import Path

from project_test_utils import project_payload
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import export_action, load_demo, professional_context, set_workspace_theme


def show(page, panel):
    if not page.locator("#" + panel + "-panel").is_visible():
        page.locator("#toggle-" + panel).click()


def select(page, object_id):
    show(page, "layers")
    page.locator(f'#layers [data-id="{object_id}"]').click()
    if page.locator("#layers-panel").is_visible():page.locator("#close-layers").click()


def properties(page):
    panel = page.locator("#mind-quick-panel")
    if not panel.is_visible():
        page.locator("#toggle-mind-properties").click()
    expect(panel).to_be_visible()
    return panel


def use_tool(page, tool, touch=False):
    toggle = page.locator("#toggle-creation")
    activate = "tap" if touch else "click"
    if toggle.is_visible():
        getattr(toggle, activate)()
    getattr(page.locator("#tool-" + tool), activate)()


def check_strip(page, selector):
    strip = page.locator(selector)
    expect(strip).to_be_visible()
    items = strip.locator(":scope > button:visible, :scope > label:visible, :scope > .dock-group > button:visible, .mind-dock-group > .tool:visible")
    geometry = items.evaluate_all("""nodes => nodes.map(n => {
      const r=n.getBoundingClientRect();
      return {left:r.left, center:r.y+r.height/2, icon:!!n.querySelector("svg"), name:n.innerText.trim()};
    })""")
    if selector=="#ink-tools" and strip.locator("#ink-pen").count():
        for tool in ("pen","highlighter","eraser","thin","thick","finger"):
            control=strip.locator("#ink-"+tool)
            assert control.get_attribute("aria-label") and control.locator("svg").count()==1
        expect(strip.locator("#ink-width")).to_have_accessible_name("笔触粗细")
        expect(strip.locator("#ink-color")).to_have_accessible_name("自选颜色")
        assert strip.locator("#ink-swatches button[aria-label]").count()>1
    else:
        assert geometry and all(item["icon"] and item["name"] for item in geometry), (selector, geometry)
    if selector=="#shape-palette" and page.viewport_size["width"]<=530:
        assert len(geometry)==4 and geometry[2]["center"]>geometry[0]["center"]
        assert all(abs(geometry[i]["left"]-geometry[i+2]["left"])<=1 for i in range(2))
        rows = [geometry[:2], geometry[2:]]
    else:
        rows = [geometry]
    for row in rows:
        assert max(i["center"] for i in row) - min(i["center"] for i in row) <= 1, (selector, row)
    if strip.evaluate("n=>['auto','scroll'].includes(getComputedStyle(n).overflowX) && n.scrollWidth>n.clientWidth"):
        strip.evaluate("n=>n.scrollLeft=0")
        strip.hover()
        page.mouse.wheel(0, 140)
        page.wait_for_function("s=>document.querySelector(s).scrollLeft>0", arg=selector)
        strip.locator("button:enabled").first.focus()
        page.keyboard.press("Tab")
        assert strip.evaluate("n=>n.contains(document.activeElement)")
    for item in items.all():
        item.scroll_into_view_if_needed()
        assert item.evaluate("""n => {
          const r=n.getBoundingClientRect(), b=n.parentElement.getBoundingClientRect();
          const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          return r.x>=b.x-1 && r.right<=b.right+1 && n.contains(hit);
        }"""), (selector, item.inner_text())


def shot(page, output, name):
    if output:
        page.screenshot(path=output / (name + ".png"))


def open_workspace(page, entry):
    page.goto(entry)
    # Later viewport sizes can reopen the previous size's saved project.
    expect(page.locator("#status")).to_have_attribute("data-workspace", re.compile("^(ready|saved)$"))


def check_layout(page, entry, width, height, output):
    page.set_viewport_size({"width": width, "height": height})
    open_workspace(page, entry)
    load_demo(page)
    canvas = page.locator("#canvas")
    bounds = canvas.bounding_box()
    assert bounds["x"] == 0 and bounds["width"] == width
    expect(page.locator("#layers-panel")).to_be_hidden()
    expect(page.locator("#inspector-panel,#toggle-inspector")).to_have_count(0)
    for theme in ("light", "dark"):
        set_workspace_theme(page, theme)
        expect(page.locator("html")).to_have_attribute("data-workspace-theme", theme)
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        for control in ("#desktop-export", "#desktop-file", "#desktop-settings-open", "#toggle-layers"):
            assert page.locator(control).evaluate("""n=>{
              const r=n.getBoundingClientRect(), p=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
              return r.x>=0 && r.right<=innerWidth && n.contains(p);
            }"""), (width, control)
        center = page.locator("#desktop-file-center")
        page.locator("#desktop-file").click()
        for command in ("open-project", "save"):
            expect(center.locator(f'[data-workbench-command="{command}"]')).to_be_visible()
        center.locator('[data-workbench-command="save"]').click()
        expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
        page.locator("#desktop-file").click()
        expect(center.locator("#open")).to_be_visible()
        page.keyboard.press("Escape")
        expect(center).to_be_hidden()
        expect(export_action(page, "project-export")).to_be_visible()
        page.keyboard.press("Escape")
        expect(center).to_be_hidden()
        select(page, "flow-source")
        initial = properties(page)
        custom = initial.locator('[data-custom="node-paint"]')
        if custom.get_attribute("open") is None:
            custom.locator("summary").click()
        p = initial.bounding_box()
        assert p["x"] > bounds["x"] and p["x"] + p["width"] < width, (width, p, bounds)
        assert initial.evaluate("n=>n.scrollWidth===n.clientWidth")
        assert canvas.bounding_box() == bounds
        stroke = initial.locator('input[name="strokeWidth"]')
        stroke.focus()
        expect(stroke).to_have_accessible_name("描边粗细")
        assert stroke.evaluate("n=>n.labels.length && n.closest('.property-number').matches(':focus-within')")
        page.keyboard.press("Escape")
        expect(initial).to_be_hidden()
        expect(page.locator("#toggle-mind-properties")).to_be_focused()
        use_tool(page, "shapes")
        check_strip(page,"#main-tools");check_strip(page,"#shape-palette")
        page.locator("#main-tools").evaluate("n=>n.scrollLeft=0")
        page.locator("#shape-palette").evaluate("n=>n.scrollLeft=0")
        if width in (400, 1440):
            shot(page, output, f"workspace-{width}-{theme}")
        page.locator("#tool-select").click()

    use_tool(page, "path")
    check_strip(page, "#path-tools")
    page.locator("#path-cancel").click()
    use_tool(page, "ink")
    check_strip(page, "#ink-tools")
    page.locator("#tool-select").click()
    use_tool(page, "mind")
    canvas.click(position={"x": int(width * .48), "y": int(bounds["height"] * .48)})
    page.keyboard.press("Escape")
    # Re-enter a saved map through its existing layer and the edit shortcut.
    select(page, "mind-room")
    panel = properties(page)
    if width==1440:
        for theme in ("light","dark"):
            set_workspace_theme(page, theme)
            shot(page,output,"workspace-map-"+theme)
        style = page.locator(".mind-style")
        expect(style.locator('select[name="mindLayout"],select[name="mindSkin"],select[name="mindPalette"]')).to_have_count(0)
        for group, count in (("mindLayout", 10), ("mindSkin", 3), ("mindPalette", 4)):
            expect(style.locator(f'input[type="radio"][name="{group}"]')).to_have_count(count)
        warm = style.get_by_role("radio", name="暖橙")
        warm.check()
        expect(warm).to_be_focused()
        page.keyboard.press("ArrowRight")
        spectrum = style.get_by_role("radio", name="缤纷")
        expect(spectrum).to_be_checked()
        expect(spectrum).to_be_focused()
    panel.locator("#close-mind-properties").click()
    canvas.press("F2")
    editor = page.get_by_role("textbox", name="脑图主题内容")
    expect(editor).to_have_value("会议室系统")
    editor.press("Escape")
    check_strip(page, "#mind-tools")
    point=canvas.evaluate("""c=>{
      const box=c.getBoundingClientRect();
      for(let y=box.height*.5;y>0;y-=12)for(let x=8;x<box.width;x+=18)
        if(document.elementFromPoint(box.left+x,box.top+y)===c)return {x,y};
    }""")
    assert point, (width,height)
    canvas.click(button="right",position=point)
    expect(page.locator("#arrange-menu")).to_be_visible()
    page.keyboard.press("Escape")


def check_text(page, entry):
    page.set_viewport_size({"width": 1280, "height": 800})
    open_workspace(page, entry)
    text = "画布 Mg 0123456789\n上下 Agj 09"
    project = json.loads((Path(__file__).resolve().parents[1] /
                         "docs/fixtures/M5Y-Text-Layout.mgcanvas").read_text(encoding="utf8"))
    board = project["document"]
    item = dict(board["objects"]["approval"], text=text, width=290, height=73, fontSize=26, color="#12345a")
    board.update(objects={item["id"]: item}, order=[item["id"]])
    page.locator("#project-picker").set_input_files({
        "name": "mixed-text.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(project).encode()
    })
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.wait_for_function("window.drawn?.length>=2")
    lines = page.evaluate("window.drawn.slice(-2)")
    assert [row["text"] for row in lines] == text.splitlines()
    for row in lines:
        assert row["y"] >= row["ascent"] and row["y"] + row["descent"] <= item["height"] + 1
    assert abs(lines[1]["y"] - lines[0]["y"] - 26 * 1.4) < .01
    assert page.evaluate("""() => {
      const p=document.createElement("span");p.style.font=window.drawn.at(-1).font;document.body.append(p);
      const family=getComputedStyle(p).fontFamily, ui=getComputedStyle(document.body).fontFamily;
      p.remove();return family===ui && window.measured.includes(window.drawn.at(-1).font);
    }""")
    select(page, item["id"])
    page.locator("#canvas").press("F2")
    edit = page.locator("textarea.inline-text")
    expect(edit).to_have_value(text)
    assert edit.evaluate("""n=> {
      const s=getComputedStyle(n);return s.fontFamily===getComputedStyle(document.body).fontFamily &&
        Math.abs(parseFloat(s.lineHeight)/parseFloat(s.fontSize)-1.4)<.01 && n.scrollHeight<=n.clientHeight+1;
    }""")
    page.keyboard.press("Escape")
    with page.expect_download() as downloading:
        export_action(page, "project-export").click()
    exported = project_payload(Path(downloading.value.path()).read_bytes())
    assert exported["document"]["objects"][item["id"]] == item


def actual_fonts(page):
    cdp = page.context.new_cdp_session(page)
    try:
        cdp.send("DOM.enable")
        cdp.send("CSS.enable")
        root = cdp.send("DOM.getDocument")["root"]["nodeId"]
        node = cdp.send("DOM.querySelector", {"nodeId": root, "selector": ".desktop-toolbar .desktop-file-name"})["nodeId"]
        return [font["familyName"] for font in cdp.send("CSS.getPlatformFontsForNode", {"nodeId": node})["fonts"]]
    finally:
        cdp.detach()


def check_touch_scrolling(browser, entry):
    with professional_context(browser, viewport={"width": 320, "height": 640}, device_scale_factor=2,
                             has_touch=True, is_mobile=True) as context:
        page = context.new_page()
        open_workspace(page, entry)
        # The shape grid no longer overflows horizontally. The ink strip still does at 320px.
        use_tool(page, "ink", touch=True)
        cdp = context.new_cdp_session(page)
        strip = page.locator("#ink-tools")
        assert strip.evaluate("s=>s.scrollWidth>s.clientWidth")
        bounds = strip.bounding_box()
        x = bounds["x"] + bounds["width"] - 18
        y = bounds["y"] + bounds["height"]/2
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        for fraction in (.15, .35, .55, .75):
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [
                {"x": x - fraction*bounds["width"], "y": y}]})
            page.evaluate("new Promise(requestAnimationFrame)")
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        page.wait_for_function("document.querySelector('#ink-tools').scrollLeft>0")
        page.locator("#tool-select").tap()
        use_tool(page, "shapes", touch=True)
        page.locator("#shape-line").tap()
        expect(page.locator("#shape-palette")).to_be_hidden()
        expect(page.locator("#tool-connect")).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#connect-snap")).to_have_attribute("aria-pressed", "false")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("preview", type=Path)
    parser.add_argument("--channel", default="chromium")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(channel=args.channel) as browser:
        page = professional_context(browser).new_page()
        page.on("dialog", lambda dialog: dialog.accept())
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(5500)
        page.add_init_script("""{
          window.drawn=[];window.measured=[];
          const p=CanvasRenderingContext2D.prototype, fill=p.fillText, measure=p.measureText;
          p.measureText=function(text){if(String(text).includes("Agj")) window.measured.push(this.font);return measure.call(this,text)};
          p.fillText=function(text,x,y,...rest){
            if(this.canvas.id==="canvas" && this.fillStyle==="#12345a"){
              const m=measure.call(this,text);window.drawn.push({text,y,font:this.font,ascent:m.actualBoundingBoxAscent,descent:m.actualBoundingBoxDescent});
            }
            return fill.call(this,text,x,y,...rest);
          }
        }""")
        entry = args.preview.resolve().as_uri()
        # Use the Windows workbench's 400 × 420 minimum. The touch case below still uses 320 px.
        for width,height in ((1440,900),(820,740),(568,420),(400,420)):
            check_layout(page,entry,width,height,args.screenshots)
        check_text(page,entry)
        check_touch_scrolling(browser,entry)
        assert not errors, errors
        print(f"{args.channel} {browser.version}: panels, toolbar rows, both themes, mixed text metrics and editor verified. Rendered title fonts: {actual_fonts(page)}.")


if __name__ == "__main__":
    main()
