"""Exercise the three wireframe groups in a built, headless editor."""
import json
from pathlib import Path
import runpy
from subprocess import check_output

from playwright.sync_api import expect, sync_playwright
from node_editing_browser import canvas_tool
from workspace_browser_controls import professional_context

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/wireframe-layout"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]

# Use actual inserted groups, including the editable browser and window fields.
BOARDS = """
import {insertWireframe, wireframes, wireframeInfo} from './features/wireframes.ts';
import {EditorSession} from './session/editor.ts';
import {AssetVault} from './features/image-assets.ts';
import {encodeProject} from './platform/project.ts';
console.log(JSON.stringify(wireframes.map(frame => {
  const {variant, width, height} = frame;
  const shape = (id,x,y,fill,w=64) => ({id,kind:'shape',shape:'rect',at:{x,y},width:w,height:48,
      rotation:0,cornerRadius:6,fill,stroke:fill,label:''});
  const nodes = [shape('move',68,142,'#4F46E5'),shape('overflow',width-112,112,'#0EA5E9',96),
    shape('a',32,height-110,'#94A3B8'),shape('b',224,height-110,'#94A3B8')];
  const editor = new EditorSession({id:variant,schemaVersion:1,theme:'paper',assets:{},
    objects:Object.fromEntries(nodes.map(n=>[n.id,n])),order:nodes.map(n=>n.id)}, {zoom:1,offset:{x:0,y:0}});
  insertWireframe(editor,frame,{x:0,y:0},frame.label);
  const {content,outline} = wireframeInfo(editor.doc,editor.selectedGroup);
  return {variant,width,height,content,id:outline.id,project:encodeProject(editor.doc,new AssetVault())};
})));
"""


def check(browser, url, board):
    variant, w, h = board["variant"], board["width"], board["height"]
    context = professional_context(browser, viewport={"width": 1800, "height": 1030}, reduced_motion="reduce")
    context.add_init_script("""localStorage.setItem('mg-canvas:workspace-drag-snap','on');
        localStorage.setItem('mg-canvas:workspace-theme','light')""")
    page = context.new_page()
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    canvas = page.locator("#canvas")
    width, height, follow, clip, title = [page.locator(f'input[name="wireframe{k}"]')
                                         for k in ("Width", "Height", "Follow", "Clip", "Text")]

    def settle():
        page.evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))")

    def settle_camera():
        # History navigation can briefly pan to reveal the reapplied bounds.
        previous = canvas_tool(page)["viewport"]
        for _ in range(30):
            settle()
            current = canvas_tool(page)["viewport"]
            if current == previous:
                return
            previous = current
        raise AssertionError("camera still moving")

    def objects():
        return {row["object"]["id"]: row["object"] for row in canvas_tool(page, detail="full")["objects"]}

    def screen(x, y):
        rect, view = canvas.bounding_box(), canvas_tool(page)["viewport"]
        return tuple(rect[a] + view["offset"][a] + v * view["zoom"] for a, v in zip("xy", (x, y)))

    def drag(start, end, shot=None):
        a, b = screen(*start), screen(*end)
        page.mouse.move(*a)
        page.mouse.down()
        page.mouse.move(*b, steps=2 if shot else 6)
        if shot:
            settle()
            page.screenshot(path=OUT / f"{variant}-{shot}.png")
        page.mouse.up()
        settle()

    def pixel(x, y):
        settle()
        return canvas.evaluate("""(c,[x,y])=>{
            const b=c.getBoundingClientRect();
            return [...c.getContext('2d').getImageData((x-b.x)*c.width/b.width,
                (y-b.y)*c.height/b.height,1,1).data].slice(0,3);
        }""", screen(x, y))

    def select():
        if not width.is_visible():
            page.mouse.click(*screen(0, 100))
        expect(width).to_have_value(str(w))
        expect(height).to_have_value(str(h))
        settle()

    def set_value(field, value):
        field.fill(str(value))
        field.press("Enter")
        expect(field).to_have_value(str(value))
        settle()

    try:
        page.goto(url)
        page.locator("#project-picker").set_input_files(dict(name=f"{variant}.mgcanvas",
              mimeType="application/json", buffer=board["project"].encode()))
        expect(page.locator("#status")).to_contain_text("项目已打开")
        page.locator("#fit").click()
        settle_camera()
        select()
        expect(follow).not_to_be_checked()
        expect(clip).to_be_disabled()
        text = "https://example.org" if variant == "browser" else "图书清单"
        if variant != "phone":
            expect(title).to_have_value("")
            set_value(title, text)
        before = objects()
        for linked in (False, True):
            if linked:
                follow.check()
                expect(clip).to_be_enabled()
                settle_camera()
            drag((0, 100), (38, 119))
            moved = objects()
            offset = moved[board["id"]]["at"]
            assert offset["x"] > 30 and offset["y"] > 10, offset
            for key in ("move", "overflow", "a", "b"):
                assert moved[key]["at"] == {a: before[key]["at"][a] + (offset[a] if linked else 0)
                                            for a in "xy"}, (key, moved[key], offset)
            canvas.press("Control+z")
            settle_camera()
            assert objects()[board["id"]]["at"] == {"x": 0, "y": 0}
            select()

        # Narrow the viewport across one shape. Confirm real pixels, including
        # the visible half and restoration when clipping is disabled again.
        expect(follow).to_be_checked()
        drag((w, h/2), (w-64, h/2+17))
        assert abs(int(width.input_value()) - w + 64) <= 1, width.input_value()
        expect(height).to_have_value(str(h))
        if variant != "phone":
            expect(title).to_have_value(text)
        blue = pixel(w-90, 132)
        assert blue == [14, 165, 233] and pixel(w-30, 132) == blue, blue
        clip.check()
        assert pixel(w-90, 132) == blue and pixel(w-30, 132) != blue
        page.screenshot(path=OUT / f"{variant}-clip.png")
        clip.uncheck()
        assert pixel(w-30, 132) == blue
        set_value(width, w)
        set_value(height, h+32)
        assert objects()[board["id"]]["vertices"][4]["y"] == h+32
        set_value(height, h)

        # Drop slightly off-target. The stored positions must be exact.
        body = board["content"]
        top = body["at"]["y"]
        for name, x, y in (("center", w//2-32, top+body["height"]//2-24),
                           ("margin", 16, top+16), ("spacing", 128, h-110)):
            at = objects()["move"]["at"]
            drag((at["x"]+32, at["y"]+24), (x+34, y+26), name)
            got = objects()["move"]["at"]
            assert got == {"x": x, "y": y}, (variant, name, got, x, y)
        assert not errors, errors
        print("OK", variant, "resize, follow, clip, center, margin and equal spacing")
    except Exception:
        print(variant, errors, page.locator("#status").inner_text())
        page.screenshot(path=OUT / f"{variant}-failure.png")
        raise
    finally:
        context.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    boards = json.loads(check_output(["node", "--input-type=module", "-e", BOARDS], cwd=ROOT))
    with serve() as preview, sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome", headless=True)
        try:
            for board in boards:
                check(chrome, preview, board)
        finally:
            chrome.close()
