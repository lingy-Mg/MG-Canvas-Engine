"""Verify group navigation, lock controls and persisted edits on the built canvas."""
import argparse
import json
import math
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from project_test_utils import project_payload
from workspace_browser_controls import open_header_disclosure, open_menu_group, set_workspace_theme


def check(page, preview, output):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.set_default_timeout(6000)
    page.add_init_script("""{
      const proto=CanvasRenderingContext2D.prototype, transform=proto.setTransform;
      const stroke=proto.strokeRect,arc=proto.arc;
      window.corners=[];
      window.memberRects=0;
      proto.strokeRect=function(x,y,w,h){
        if(this.canvas.id==="canvas"&&["#976344","#c78960"].includes(this.strokeStyle))window.memberRects++;
        if(this.canvas.id==="canvas"&&w===9&&h===9){
          window.corners.push([x+4.5,y+4.5]);
          window.corners=window.corners.slice(-4);
        }
        return stroke.apply(this,arguments);
      };
      proto.arc=function(x,y,r){
        if(this.canvas.id==="canvas"&&r===5.5)window.knob=[x,y];
        return arc.apply(this,arguments);
      };
      proto.setTransform=function(a,b,c,d,e,f){
        if(this.canvas.id==="canvas"&&(e||f))window.camera=[a,d,e,f];
        return transform.apply(this,arguments);
      };
    }""")
    page.goto(preview.resolve().as_uri())
    canvas = page.locator("#canvas")
    count = page.locator("#selection-count")
    menu = page.locator("#arrange-menu")

    def ticks():
        page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")

    def at(x, y):
        return canvas.evaluate("""(el,[x,y])=>{
          const r=el.getBoundingClientRect(),[a,d,e,f]=camera;
          return [r.left+(a*x+e)*r.width/el.width,r.top+(d*y+f)*r.height/el.height];
        }""", [x, y])

    def handles():
        return canvas.evaluate("""el=>{
          const bounds=el.getBoundingClientRect();
          return [...window.corners,window.knob].map(([x,y])=>[x+bounds.left,y+bounds.top]);
        }""")

    def load(data):
        page.locator("#project-picker").set_input_files(
            dict(name="分组与锁定.mgcanvas", mimeType="application/octet-stream", buffer=data))
        expect(page.locator("#status")).to_contain_text("项目已打开")
        page.locator("#fit").click()
        ticks()

    def export():
        with page.expect_download() as pending:
            open_header_disclosure(page, "file-history")
            page.locator("#project-export").click()
        return Path(pending.value.path()).read_bytes()

    def action(name):
        return page.locator("#selection-" + name)

    def picture(name):
        ticks()
        if output:
            output.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=output / (name + ".png"))

    def drag(start, end):
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(*end, steps=7)
        page.mouse.up()
        ticks()

    objects = [
        dict(id="research", kind="shape", at=dict(x=-280, y=-75), label="用户调研"),
        dict(id="plan", kind="table", at=dict(x=-280, y=25), width=260, height=92,
             cells=[["负责人", "交付时间"], ["小林", "周五"]]),
        dict(id="tree", kind="mindmap", origin=dict(x=140, y=0),
             topics=[dict(id="r", text="发布计划"), dict(id="c", text="内测", parentId="r")]),
    ]
    load(json.dumps({"id": "group-actions", "format": "mg-canvas.project", "version": 3,
                     "objects": objects}, ensure_ascii=False).encode())
    page.mouse.click(*at(-230, -50))
    page.keyboard.down("Shift")
    page.mouse.click(*at(-230, 60))
    page.keyboard.up("Shift")
    expect(count).to_have_text("已选 2 个元素")
    page.mouse.click(*at(-230, -50), button="right")
    open_menu_group(page, "分组与区域").get_by_role("menuitem", name="创建分组").click()
    expect(canvas).to_be_focused()
    expect(action("ungroup")).to_be_visible()
    page.keyboard.down("Shift")
    page.mouse.click(*at(140, 0))
    page.keyboard.up("Shift")
    expect(action("group")).to_have_attribute("aria-label", "包含整张脑图并分组")
    expect(action("group")).to_be_visible()
    canvas.press("Control+g")
    expect(count).to_have_text("已选 3 个元素")
    expect(action("enter")).to_be_visible()
    picture("nested")
    original = project_payload(export())["document"]
    nw, _, se, _, knob = handles()
    end = [v + (other - v) * .75 for v, other in zip(nw, se)]
    drag(se, end)
    scaled = project_payload(export())["document"]
    assert scaled["objects"]["plan"]["width"] == 195, scaled["objects"]["plan"]
    assert scaled["objects"]["research"]["at"] == original["objects"]["research"]["at"]
    assert abs(scaled["objects"]["tree"]["boardTransform"]["scale"] - .75) < .005
    nw, _, se, _, knob = handles()
    center = [(a+b)/2 for a, b in zip(nw, se)]
    radius = center[1] - knob[1]
    turn = [center[0]+radius*.52, center[1]-radius*.85]
    page.keyboard.down("Shift")
    drag(knob, turn)
    page.keyboard.up("Shift")
    picture("rotated")
    packet = export()
    rotated = project_payload(packet)["document"]
    for key in ["plan", "research"]:
        assert abs(rotated["objects"][key]["rotation"]-math.pi/6) < 1e-8, rotated["objects"][key]
    assert abs(rotated["objects"]["tree"]["boardTransform"]["rotation"]-math.pi/6) < 1e-8
    # The next operation uses the new local axes. Escape restores all members.
    nw, _, se, _, knob = handles()
    page.mouse.move(*se)
    page.mouse.down()
    page.mouse.move(se[0]-50, se[1]-50, steps=6)
    page.keyboard.press("Escape")
    page.mouse.up()
    assert project_payload(export())["document"] == rotated
    canvas.press("Control+z")
    assert project_payload(export())["document"] == scaled
    canvas.press("Control+z")
    assert project_payload(export())["document"] == original
    canvas.press("Control+y")
    canvas.press("Control+y")
    assert project_payload(export())["document"] == rotated
    canvas.press("Control+z")
    canvas.press("Control+z")
    ticks()
    # A table member never grabs an outer group gesture as a divider or cell edit.
    page.mouse.dblclick(*at(-230, 60))
    expect(count).to_have_text("已选 2 个元素")
    expect(action("leave")).to_be_visible()
    canvas.press("Enter")
    expect(count).to_be_hidden()
    expect(action("leave")).to_be_visible()
    canvas.press("Escape")
    expect(count).to_have_text("已选 2 个元素")
    canvas.press("Escape")
    expect(count).to_have_text("已选 3 个元素")
    page.mouse.click(*at(140, 0), button="right")
    menu.get_by_role("menuitem", name="锁定所选对象").click()
    expect(action("unlock")).to_be_visible()
    canvas.press("Control+Shift+l")
    expect(action("lock")).to_be_visible()
    canvas.press("Control+Shift+l")
    expect(action("unlock")).to_be_visible()
    picture("locked")
    before = export()
    doc = project_payload(before)["document"]
    assert len(doc["flowGroups"]["members"]) == 2
    assert set(doc["layerLocks"]["ids"]) == {"research", "plan", "tree"}
    drag(at(140, 0), at(184, 39))
    canvas.press("Delete")
    assert project_payload(export())["document"] == doc
    canvas.press("Control+z")
    expect(action("lock")).to_be_visible()
    canvas.press("Control+y")
    expect(action("unlock")).to_be_visible()
    load(before)
    page.mouse.click(*at(140, 0))
    expect(action("unlock")).to_be_visible()
    canvas.press("Shift+F10")
    menu.get_by_role("menuitem", name="解锁所选对象").click()
    expect(canvas).to_be_focused()
    drag(at(140, 0), at(195, 30))
    moved = project_payload(export())["document"]
    assert "layerLocks" not in moved
    offsets = []
    for key, value in doc["objects"].items():
        field = "origin" if key == "tree" else "at"
        offsets.append(tuple(moved["objects"][key][field][axis] - value[field][axis] for axis in "xy"))
    assert len(set(offsets)) == 1 and offsets[0] != (0, 0)
    canvas.press("Control+Shift+g")
    assert len(project_payload(export())["document"]["flowGroups"]["members"]) == 1
    canvas.press("Control+z")
    page.set_viewport_size({"width": 390, "height": 780})
    set_workspace_theme(page, "light")
    page.locator("#fit").click()
    ticks()
    page.touchscreen.tap(*at(*[v + d for v, d in zip((140, 0), offsets[0])]))
    expect(action("lock")).to_be_visible()
    action("lock").tap()
    expect(action("unlock")).to_be_visible()
    picture("narrow")
    box = page.locator("#selection-actions").bounding_box()
    assert 0 <= box["x"] and box["x"] + box["width"] <= 390
    action("unlock").tap()
    expect(action("lock")).to_be_visible()
    page.set_viewport_size({"width": 1250, "height": 820})
    load(packet)
    tree = rotated["objects"]["tree"]["origin"]
    page.mouse.click(*at(tree["x"], tree["y"]))
    expect(action("ungroup")).to_be_visible()
    page.mouse.click(*at(tree["x"], tree["y"]), button="right")
    open_menu_group(page, "分组与区域").get_by_role("menuitem", name="取消分组").click()
    assert len(project_payload(export())["document"]["flowGroups"]["members"]) == 1
    # A drawing made of 56 independent strokes must have just one frame
    # when grouped, including the fallback selection used on drag and lock.
    strokes = [dict(id=f"pen{i}", kind="ink", color="#e04b32", baseWidth=6, brushVersion=1,
                    at=dict(x=(i % 14) * 40, y=(i // 14) * 72),
                    samples=[[0, 0, .6], [18, 22, .9], [6, 44, .4]]) for i in range(56)]
    load(json.dumps({"id": "stroke-group", "format": "mg-canvas.project", "version": 3,
                     "objects": strokes}, ensure_ascii=False).encode())
    page.mouse.click(*at(18, 22))
    page.evaluate("window.memberRects=0")
    canvas.press("Control+a")
    expect(count).to_have_text("已选 56 个元素")
    ticks()
    assert page.evaluate("window.memberRects") >= 56
    canvas.press("Control+g")
    expect(action("ungroup")).to_be_visible()
    ticks()
    page.evaluate("window.memberRects=0")
    drag(at(18, 22), at(36, 31))
    picture("strokes")
    canvas.press("Control+Shift+l")
    expect(action("unlock")).to_be_visible()
    picture("strokes-locked")
    assert page.evaluate("window.memberRects") == 0
    canvas.press("Control+Shift+l")
    canvas.press("Control+Shift+g")
    expect(action("group")).to_be_visible()
    ticks()
    assert page.evaluate("window.memberRects") >= 56
    assert not errors, errors
    print("Verified anchored scaling, snapped rotation, cancellation, direct context commands, nested grouping, table and map hits, drag, lock, delete, undo/redo, file reopen narrow touch and a single frame on 56 grouped strokes.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview", type=Path)
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True, chromium_sandbox=True) as browser:
        page = browser.new_page(viewport={"width": 1250, "height": 820}, reduced_motion="reduce", has_touch=True)
        try:
            check(page, args.preview, args.screenshots)
        except Exception:
            if args.screenshots:
                page.screenshot(path=args.screenshots / "failure.png")
            raise
