"""Check the packaged Android frontend at phone and tablet sizes in Chromium."""

import argparse
import base64
import json
import os
import secrets
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from shared_workspace_browser import install_share_bus
from workspace_browser_controls import check_canvas_targets
from project_test_utils import project_payload
from node_editing_browser import canvas_tool, check_node_editing


ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "dist/desktop"
FIXTURE = ROOT / "docs/fixtures/Book-Swap.mgcanvas"
ORIGIN = "https://tauri.localhost"
USER_AGENT = "Mozilla/5.0 (Linux; Android 16; wv) AppleWebKit/537.36 Chrome/145.0.0.0 Safari/537.36"
IPC = """
window.exports = [];
window.cancelExport = true;
window.isTauri = true;
window.mgCanvasSystemBars = {postMessage: theme => { window.systemBarTheme = theme; }};
window.androidClipboardText = null;
window.androidClipboardHtml = null;
let staging;
window.__TAURI_INTERNALS__ = {
  invoke: async (cmd, {request,text,html,action} = {}) => {
    if (cmd === "desktop_share") return window.shareTest(action);
    if (cmd === "android_document") {
      if (window.documentTest) return window.documentTest(request);
      if (request.kind === "next") return {};
    }
    if (cmd === "plugin:app|version") return "0.3.1";
    if (cmd === "android_clipboard") {
      if (typeof text === "string") {
        window.androidClipboardText = text;
        window.androidClipboardHtml = html ?? null;
        return {text:null,html:null};
      }
      return window.androidImage??{text:window.androidClipboardText,html:window.androidClipboardHtml};
    }
    if (cmd !== "android_export") throw new Error("Unexpected command " + cmd);
    if (request.kind === "begin") staging = {...request, sizeWritten: 0, chunks: []};
    else if (request.kind === "append") {
      const size = atob(request.data).length;
      if (!staging || staging.sizeWritten !== request.offset || size > 256 * 1024)
        throw new Error("Invalid export chunk");
      staging.chunks.push(request.data);
      staging.sizeWritten += size;
    } else if (request.kind === "clipboard") {
      if (staging.size !== staging.sizeWritten) throw new Error("Incomplete clipboard");
      const bytes = Uint8Array.from(staging.chunks.map(s=>atob(s)).join(""),c=>c.charCodeAt(0));
      let offset=0;
      const parts=window.androidParts={};
      for(const [type,size] of request.parts)parts[type]=bytes.slice(offset,offset+=size);
      if(offset!==bytes.length)throw Error("Invalid clipboard sizes");
      window.androidClipboardText=new TextDecoder().decode(parts["text/plain"]);
      window.androidClipboardHtml=new TextDecoder().decode(parts["text/html"]);
      staging=undefined;
    } else if (request.kind === "commit") {
      if (staging.size !== staging.sizeWritten) throw new Error("Incomplete document");
      const write=window.documentTest(request,staging);
      staging=undefined;
      return write;
    } else if (request.kind === "finish") {
      if (staging.size !== staging.sizeWritten) throw new Error("Incomplete export");
      const file = staging;
      staging = undefined;
      window.exports.push(file);
      if (window.cancelExport) {
        window.cancelExport = false;
        return null;
      }
      return file.name;
    } else if (request.kind === "cancel") staging = undefined;
    return null;
  }
};
"""


def pinch(page):
    canvas = page.locator("#canvas").bounding_box()
    x, y = canvas["x"] + canvas["width"] / 2, canvas["y"] + canvas["height"] / 2
    cdp = page.context.new_cdp_session(page)
    before = canvas_tool(page)["viewport"]["zoom"]
    for kind, radius in (("touchStart", 25), ("touchMove", 55), ("touchMove", 85), ("touchEnd", 0)):
        points = [{"x": x + direction * radius, "y": y, "id": i}
                  for i, direction in enumerate((-1, 1))] if radius else []
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
    assert canvas_tool(page)["viewport"]["zoom"] != before
    cdp.detach()


def exported(page):
    record = page.evaluate("() => window.exports.at(-1)")
    return record["name"], b"".join(base64.b64decode(chunk) for chunk in record["chunks"])


def check_pen(page):
    expect(page.locator("#status:is([data-workspace=ready],[data-workspace=saved])")).to_be_attached()
    page.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
    canvas = page.locator("#canvas").bounding_box()
    x, y = canvas["x"] + canvas["width"] / 2, canvas["y"] + canvas["height"] / 2
    session = page.context.new_cdp_session(page)
    connect = page.locator("#tool-connect")
    connect.evaluate("el => el.click()")
    expect(connect).to_have_attribute("aria-pressed", "true")
    before = canvas_tool(page, detail="full")

    def pen(kind, dx, force):
        session.send("Input.dispatchMouseEvent", {"type": kind, "x": x + dx, "y": y, "force": force,
                     "pointerType": "pen", "button": "none" if kind == "mouseMoved" else "left",
                     "buttons": 0 if kind == "mouseReleased" else 1, "clickCount": 1})

    def touch(kind, dx):
        points = [{"x": x + dx, "y": y + 65, "id": 34}] if kind != "touchEnd" else []
        session.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})

    # A finger already on the screen and a later contact must not move the board or place objects.
    touch("touchStart", -65)
    pen("mousePressed", 0, .15)
    touch("touchMove", -35)
    touch("touchEnd", 0)
    touch("touchStart", -65)
    touch("touchMove", -25)
    pen("mouseMoved", 25, .85)
    pen("mouseReleased", 40, 0)
    touch("touchMove", -10)
    touch("touchEnd", 0)
    after = canvas_tool(page, detail="full")
    assert len(after["objects"]) == len(before["objects"]) + 1, after
    mark = after["objects"][-1]["object"]
    assert mark["kind"] == "ink" and abs(mark["samples"][0][2] - .15) < 1e-5, mark
    assert abs(mark["samples"][-1][2] - .85) < 1e-5, mark
    for field in ("zoom", "offset"):
        assert after["viewport"][field] == before["viewport"][field], (field, before["viewport"], after["viewport"])
    expect(connect).to_have_attribute("aria-pressed", "true")

    pen("mousePressed", 60, .5)
    pen("mouseMoved", 75, .5)
    assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
    pen("mouseReleased", 90, 0)
    assert canvas_tool(page)["revision"] == after["revision"]
    expect(connect).to_have_attribute("aria-pressed", "true")
    page.locator("#tool-select").click()
    pinch(page)
    page.keyboard.press("Control+z")
    assert canvas_tool(page, detail="full")["objects"] == before["objects"]

    phone = page.locator("#phone-menu-open").is_visible()
    if phone:
        page.locator("#phone-menu-open").tap()
        page.locator("#phone-menu-settings").tap()
    else:
        page.locator("#desktop-settings-open").tap()
    page.get_by_role("button", name="创作与输入").tap()
    entry = page.locator(".pressure-entry")
    entry.tap()
    panel = page.get_by_role("dialog", name="手写压感曲线")
    panel.get_by_role("button", name="重压").tap()
    middle = panel.get_by_role("slider").nth(2)
    expect(middle).to_have_attribute("aria-valuenow", "27")
    assert panel.evaluate("el=>el.scrollWidth<=el.clientWidth")
    box = middle.bounding_box()
    height = panel.locator(".pressure-plot").bounding_box()["height"]
    for end in ("touchCancel", "touchEnd"):
        for kind, offset in (("touchStart", 0), ("touchMove", -.2), (end, None)):
            points = [] if offset is None else [{"x": box["x"]+box["width"]/2,
                "y": box["y"]+box["height"]/2+offset*height, "id": 8}]
            session.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
        expect(middle).to_have_attribute("aria-valuenow", "27" if end == "touchCancel" else "47")
    assert page.evaluate("window.__MGCANVAS_ANDROID_BACK__()")
    expect(panel).to_be_hidden()
    expect(entry).to_contain_text("自定义")
    for _ in range(2 if phone else 1):
        assert page.evaluate("window.__MGCANVAS_ANDROID_BACK__()")
    pen("mousePressed", 0, .25)
    pen("mouseMoved", 25, .5)
    pen("mouseReleased", 40, 0)
    samples = canvas_tool(page, detail="full")["objects"][-1]["object"]["samples"]
    assert samples[0][2] == .1 and samples[-1][2] == .47, samples
    session.detach()


def add_input_node(page, item_id):
    before = canvas_tool(page)
    camera = before["viewport"]
    canvas = page.locator("#canvas").bounding_box()
    x = round((canvas["width"] / 2 - camera["offset"]["x"]) / camera["zoom"] - 55)
    y = round((canvas["height"] / 2 - camera["offset"]["y"]) / camera["zoom"] - 35)
    canvas_tool(page, "canvas_edit", baseRevision=before["revision"], operationId=item_id,
                operations=[{"op": "node", "id": item_id, "x": x, "y": y, "width": 110,
                             "height": 70, "label": item_id}])
    return canvas["x"] + canvas["width"] / 2, canvas["y"] + canvas["height"] / 2


def node_position(page, item_id):
    return canvas_tool(page, ids=[item_id], detail="full")["objects"][0]["object"]["at"]


def check_layer_order(page, phone):
    select = page.locator("#tool-select")
    select.click()
    expect(select).to_have_attribute("aria-pressed", "true")
    canvas = page.locator("#canvas")
    canvas.press("Escape")
    lower, upper = "touch-layer-lower", "touch-layer-upper"
    x, y = add_input_node(page, lower)
    add_input_node(page, upper)
    box = canvas.bounding_box()
    overlap = {"x": x - box["x"], "y": y - box["y"]}

    def order():
        return [item["id"] for item in canvas_tool(page)["objects"] if item["id"] in (lower, upper)]

    def selected():
        return canvas_tool(page)["selection"]["ids"]

    canvas.tap(position=overlap)
    state = selected()
    assert state == [upper], (page.viewport_size, state)
    trigger = page.get_by_role("button", name="图层顺序", exact=True)
    expect(trigger).to_have_count(0)
    cdp = page.context.new_cdp_session(page)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    page.wait_for_timeout(550)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    cdp.detach()
    menu = page.locator("#arrange-menu")
    expect(menu.locator("[data-quick]")).to_have_count(4)
    assert menu.locator("button:not([data-quick])").count() <= 8
    assert menu.locator("button").evaluate_all("buttons=>buttons.every(b=>b.offsetHeight>=44)")
    expect(menu.get_by_role("menuitem", name="节点外观…" if phone else "文字与图片")).to_be_visible()
    menu.get_by_role("menuitem", name="图层与排列", exact=True).tap()
    submenu = page.locator("#arrange-submenu")
    expect(submenu.get_by_role("menuitem", name="返回", exact=True)).to_have_count(1 if phone else 0)
    expect(submenu.get_by_role("menuitem", name="置于顶层")).to_be_disabled()
    bottom = submenu.get_by_role("menuitem", name="置于底层")
    assert bottom.bounding_box()["height"] >= 44
    bottom.tap()
    expect(menu).to_be_hidden()
    assert selected() == [upper] and order() == [upper, lower]
    canvas.tap(position={"x": box["width"] * .15, "y": box["height"] * .68})
    assert not selected()
    canvas.tap(position=overlap)
    assert selected() == [lower]

    page.locator("#phone-undo" if phone else "#desktop-history [data-workbench-command=undo]").tap()
    assert order() == [lower, upper]
    page.locator("#phone-redo" if phone else "#desktop-history [data-workbench-command=redo]").tap()
    assert order() == [upper, lower]


def check_touch(page):
    item_id = "android-touch-check"
    x, y = add_input_node(page, item_id)
    cdp = page.context.new_cdp_session(page)

    def touch(x, y, dx=0, dy=0):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        if dx or dy:
            for step in (0.5, 1):
                cdp.send("Input.dispatchTouchEvent", {"type": "touchMove",
                         "touchPoints": [{"x": x + dx * step, "y": y + dy * step}]})
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

    def read():
        state = canvas_tool(page, ids=[item_id], detail="full")
        return state["objects"][0]["object"]["at"], state["viewport"]["offset"]

    page.locator("#tool-select").tap()
    assert not canvas_tool(page, scope="selection")["objects"]
    original, offset = read()
    touch(x, y, 0, 28)
    assert read() == (original, {**offset, "y": offset["y"] + 28})
    y += 28
    touch(x, y)
    assert [item["id"] for item in canvas_tool(page, scope="selection")["objects"]] == [item_id]
    touch(x, y, 48, 14)
    moved, after_drag = read()
    assert moved["x"] > original["x"] and after_drag["y"] == offset["y"] + 28
    page.keyboard.press("Control+z")
    assert read()[0] == original
    page.keyboard.press("Control+Shift+z")
    assert read()[0] == moved
    page.locator("#phone-undo").click()
    expect(page.locator("#phone-redo")).to_be_enabled()
    assert read()[0] == original
    page.locator("#phone-redo").click()
    expect(page.locator("#phone-redo")).to_be_disabled()
    assert read()[0] == moved
    page.locator("#tool-hand").tap()
    touch(x + 48, y + 14, -34, -22)
    assert read() == (moved, {"x": after_drag["x"] - 34, "y": after_drag["y"] - 22})
    cdp.detach()


def check_mouse_keyboard(page):
    item_id = "android-mouse-check"
    x, y = add_input_node(page, item_id)
    original = node_position(page, item_id)
    page.locator("#tool-select").click()
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 39, y - 24, steps=4)
    page.mouse.up()
    moved = node_position(page, item_id)
    assert moved["x"] > original["x"] and moved["y"] < original["y"]
    assert [item["id"] for item in canvas_tool(page, scope="selection")["objects"]] == [item_id]
    page.keyboard.press("Control+z")
    assert node_position(page, item_id) == original
    page.keyboard.press("Control+Shift+z")
    assert node_position(page, item_id) == moved
    page.mouse.move(x - 83, y - 78)
    page.mouse.down()
    page.mouse.move(x + 105, y + 56, steps=5)
    page.mouse.up()
    assert item_id in [item["id"] for item in canvas_tool(page, scope="selection")["objects"]]
    # Clicking an already selected node starts a label edit on a one-node board.
    page.keyboard.press("Escape")
    page.mouse.click(x + 39, y - 24)
    expect(page.locator(".node-editor")).to_have_count(0)
    count = canvas_tool(page)["board"]["objectCount"]
    page.keyboard.press("Control+c")
    page.keyboard.press("Control+v")
    page.wait_for_function("""async count => (await mgCanvasTools.callTool('canvas_read'))
        .structuredContent.board.objectCount === count""", arg=count + 1)
    view = canvas_tool(page)["viewport"]
    page.mouse.wheel(0, 60)
    page.wait_for_function("""async y => (await mgCanvasTools.callTool('canvas_read'))
        .structuredContent.viewport.offset.y < y""", arg=view["offset"]["y"])
    page.keyboard.down("Control")
    try:
        page.mouse.wheel(0, -120)
        page.wait_for_function("""async zoom => (await mgCanvasTools.callTool('canvas_read'))
            .structuredContent.viewport.zoom > zoom""", arg=view["zoom"])
    finally:
        page.keyboard.up("Control")


def check_gestures(page, phone):
    """Use real touch sequences for tools, and inject failed capture and Safari events separately."""
    expect(page.locator("#status:is([data-workspace=ready],[data-workspace=saved])")).to_be_attached()
    page.set_default_timeout(5000)
    page.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
    canvas = page.locator("#canvas")
    box = canvas.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    cdp = page.context.new_cdp_session(page)

    def touch(kind, *points):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [
            {"x": x + dx, "y": y + dy, "id": i + 1} for i, (dx, dy) in enumerate(points)]})

    def drag(start, end):
        touch("touchStart", start)
        touch("touchMove", end)
        touch("touchEnd")

    def camera():
        view = canvas_tool(page)["viewport"]
        return view["zoom"], view["offset"]

    def tool(name):
        page.locator("#tool-" + name).evaluate("el=>el.click()")

    def back():
        assert page.evaluate("window.__MGCANVAS_ANDROID_BACK__()")

    def zoom_gesture():
        touch("touchStart", (-40, 0))
        touch("touchStart", (-40, 0), (40, 0))
        touch("touchMove", (-50, 0), (50, 0))
        touch("touchEnd")

    for points in [[(0, 0)], [(-40, 0), (40, 0)]]:
        before = camera()
        touch("touchStart", *points)
        back()
        touch("touchMove", *((dx + 40, dy + 40) for dx, dy in points))
        touch("touchEnd")
        assert camera() == before, (phone, points, before, camera())

    # No active device for this synthetic id. Failed capture must not strand the editor.
    canvas.evaluate("""el=>el.dispatchEvent(new PointerEvent("pointerdown",{
        pointerType:"touch",clientX:120,clientY:224,pointerId:7333,button:0,buttons:1,bubbles:true,cancelable:true}))""")
    before = camera()
    canvas.evaluate("""el=>el.dispatchEvent(new WheelEvent("wheel",{
        deltaMode:1,deltaX:-1,deltaY:2,cancelable:true,bubbles:true}))""")
    assert camera() == (before[0], {"x":before[1]["x"] + 16, "y":before[1]["y"] - 32})
    canvas.evaluate("""el=>{
        for(const [name,scale] of [["gesturestart",1],["gesturechange",1.2],["gesturechange",1.5],["gestureend",1.5]]){
            const e=new MouseEvent(name,{clientX:185,clientY:250,cancelable:true});
            Object.defineProperty(e,"scale",{value:scale});el.dispatchEvent(e);
            if(name==="gesturechange")el.dispatchEvent(new WheelEvent("wheel",{deltaY:-20,ctrlKey:true,bubbles:true}));
        }
    }""")
    assert abs(camera()[0] - before[0] * 1.5) < 1e-7

    # Reload before placing test objects so both screen sizes start at 100%.
    def reload():
        page.reload()
        # The pro dock may start with both history commands hidden. Its
        # runtime must mount without requiring a dedicated Redo element.
        expect(page.locator("#workspace")).to_have_attribute("data-mode", "pro")
        expect(page.locator("#canvas")).to_be_visible()
        expect(page.locator("#status:is([data-workspace=ready],[data-workspace=saved])")).to_be_attached()

    def settings():
        for sel in (("#phone-menu-open", "#phone-menu-settings") if phone else ("#desktop-settings-open",)):
            page.locator(sel).tap()
        expect(page.locator(".settings-layout")).to_have_count(1)
        actions.tap()
        return page.locator("#wheel-mode")

    expect(page.locator(".settings-layout")).to_have_count(0)
    actions = page.locator("[data-settings-page=interaction]")
    styles = page.locator("[data-settings-page=canvas]")
    settings().select_option("zoom")
    background = page.get_by_role("radiogroup", name="画布背景")
    dots = background.get_by_role("radio", name="点阵")
    custom = background.get_by_role("radio", name="等距网格")
    grid_snap = page.get_by_role("switch", name="网格对齐")
    motion = page.get_by_role("switch", name="减少编辑动效")
    expect(motion).not_to_be_checked()
    styles.tap()
    expect(background.get_by_role("radio")).to_have_count(6)
    expect(dots).to_be_checked()
    expect(grid_snap).not_to_be_checked()
    custom.tap()
    grid_snap.tap()
    actions.tap()
    motion.tap()
    creation_tab = page.get_by_role("button", name="创作与输入")
    creation_tab.tap()
    page.locator("#canvas-double-click").select_option("sticky")
    page.locator("#keep-empty-text").tap()
    reload()
    expect(settings()).to_have_value("zoom")
    expect(motion).to_be_checked()
    styles.tap()
    expect(custom).to_be_checked()
    expect(grid_snap).to_be_checked()
    # The tablet can switch to the phone layout when the keyboard resizes its WebView.
    page.keyboard.press("Control+f")
    search = page.get_by_role("searchbox", name="搜索设置")
    expect(search).to_be_focused()
    search.fill("背景")
    original = page.viewport_size
    page.set_viewport_size({"width": original["width"], "height": 290})
    expect(search).to_be_focused()
    expect(search).to_have_value("背景")
    expect(dots).to_be_in_viewport(ratio=.98)
    expect(motion).to_be_hidden()
    dots.tap()
    page.set_viewport_size(original)
    expect(search).to_have_value("背景")
    back()
    expect(search).to_have_value("")
    expect(dots).to_be_checked()
    grid_snap.tap()
    expect(grid_snap).not_to_be_checked()
    actions.tap()
    motion.tap()
    creation_tab.tap()
    expect(page.locator("#canvas-double-click")).to_have_value("sticky")
    expect(page.locator("#keep-empty-text")).to_have_attribute("aria-checked", "true")
    page.locator("#canvas-double-click").select_option("text")
    page.locator("#keep-empty-text").tap()
    back()
    if phone:
        back()
    before = camera()[0]
    canvas.evaluate("""el=>el.dispatchEvent(new WheelEvent("wheel",{deltaY:-30,cancelable:true,bubbles:true}))""")
    assert camera()[0] > before
    settings().select_option("pan")
    reload()
    add_input_node(page, "touch-multi")
    initial = canvas_tool(page)["revision"]
    if phone:
        page.locator("#phone-menu-open").tap()
        page.locator('[data-command="tool-multi"]').tap()
    else:
        page.locator("#tool-multi").tap()
    multi = page.locator("#tool-multi")
    expect(multi).to_have_attribute("aria-pressed", "true")
    before = camera()
    drag((-99, -87), (97, 86))
    assert canvas_tool(page)["selection"]["ids"] == ["touch-multi"]
    assert camera() == before
    page.touchscreen.tap(x, y)
    assert not canvas_tool(page)["selection"]["ids"]
    page.touchscreen.tap(x, y)
    assert canvas_tool(page)["selection"]["ids"] == ["touch-multi"]
    zoom_gesture()
    assert canvas_tool(page)["selection"]["ids"] == ["touch-multi"]
    assert canvas_tool(page)["revision"] == initial
    touch("touchStart", (0, 0))
    page.wait_for_timeout(550)
    touch("touchEnd")
    expect(page.locator("#arrange-menu [data-quick]")).to_have_count(4)
    expect(page.get_by_role("menuitem", name="删除节点", exact=True)).to_be_visible()
    assert canvas_tool(page)["selection"]["ids"] == ["touch-multi"]
    back()
    expect(multi).to_have_attribute("aria-pressed", "false")

    before = node_position(page, "touch-multi")
    touch("touchStart", (0, 0))
    touch("touchMove", (21, 18))
    touch("touchStart", (21, 18), (101, 18))
    touch("touchMove", (21, 18), (121, 18))
    touch("touchEnd")
    assert node_position(page, "touch-multi") == before
    assert canvas_tool(page)["revision"] == initial
    for name in ("table", "section", "sticky", "mind"):
        tool(name)
        zoom_gesture()
        assert canvas_tool(page)["revision"] == initial, name
        tool("select")

    tool("path")
    page.touchscreen.tap(x - 55, y - 90)
    page.touchscreen.tap(x + 55, y - 90)
    zoom_gesture()
    expect(page.locator("#path-finish")).to_be_enabled()
    page.locator("#path-finish").tap(timeout=4000)
    objects = canvas_tool(page, detail="full")["objects"]
    assert len(objects)==2 and len(objects[-1]["object"]["vertices"])==2
    page.keyboard.press("Control+z")
    page.keyboard.press("0")
    tool("connect")
    page.touchscreen.tap(x - 120, y - 116)
    zoom_gesture()
    page.touchscreen.tap(x + 120, y - 116)
    objects = canvas_tool(page, detail="full")["objects"]
    assert len(objects)==2 and objects[-1]["object"]["kind"]=="connector", objects

    # A single finger sizes a note. A second contact still switches to navigation above.
    tool("sticky")
    expect(page.locator("#paper-f9e7a6")).to_be_checked()
    zoom = camera()[0]
    touch("touchStart", (110, 80))
    touch("touchMove", (-110, -80))
    preview = page.locator("#placement-preview")
    expect(preview).to_be_visible()
    size = preview.bounding_box()
    touch("touchEnd")
    field = page.locator("textarea.card-input")
    expect(field).to_be_focused()
    field.fill("拖动创建")
    field.press("Escape")
    note = canvas_tool(page, scope="selection", detail="full")["objects"][0]["object"]
    assert note["fill"] == "#f9e7a6"
    for axis, span in (("width", 220), ("height", 160)):
        assert abs(size[axis] - span) <= zoom + 1
        assert abs(size[axis] - note[axis]*zoom) < 1
    page.keyboard.press("Control+z")

    # Reduce the available height while an input is focused, as a keyboard would.
    tool("sticky")
    page.locator("#paper-transparent").tap()
    page.touchscreen.tap(x + 40, y + 100)
    field = page.locator("textarea.card-input")
    expect(field).to_be_focused()
    field.fill("移动端输入")
    original = page.viewport_size
    page.set_viewport_size({"width": original["width"], "height": 430})
    expect(field).to_be_in_viewport(ratio=0.99)
    expect(field).to_have_value("移动端输入")
    expect(field).to_be_focused()
    assert field.evaluate("el=>parseFloat(getComputedStyle(el).fontSize)") >= 16
    page.set_viewport_size(original)
    page.keyboard.press("Escape")

    # Floating phone controls must leave the source switch tappable at the bottom
    # of a long document, even when a tablet changes to the compact toolbar.
    tool("document")
    page.touchscreen.tap(original["width"] - 125, original["height"] - 245)
    rich = page.locator(".markdown-field")
    switch = page.locator(".card-source-switch")
    expect(rich).to_be_focused()
    assert page.evaluate("!!document.getElementById('mg-atomic-styles').sheet")
    switch.tap()
    text = "## 会议记录\n" + "下次安排\n" * 45 + "最后一行"
    field.fill(text)
    field.press("Control+End")
    switch.tap()
    page.set_viewport_size({"width": original["width"], "height": 430})
    expect(rich).to_be_focused()
    expect(switch).to_be_in_viewport(ratio=.99)
    page.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
    expect(rich.locator(".cm-line").last).to_be_in_viewport(ratio=.9)
    switch.tap()
    expect(field).to_have_value(text)
    assert field.evaluate("el=>el.selectionEnd===el.value.length && el.scrollTop+el.clientHeight>=el.scrollHeight-3")
    page.set_viewport_size(original)
    page.keyboard.press("Escape")
    cdp.detach()


def check_gantt(page):
    def choose():
        selector = "#tool-gantt"
        if not page.locator("#tool-table").is_visible():
            page.locator("#toggle-creation").tap()
        page.locator("#tool-table").tap()
        expect(page.locator("#table-options")).to_be_in_viewport(ratio=1)
        page.locator(selector).tap()
        expect(page.locator(selector)).to_have_attribute("aria-pressed", "true")

    choose()
    assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
    expect(page.locator("#tool-gantt")).to_have_attribute("aria-pressed", "false")
    choose()
    page.touchscreen.tap(page.viewport_size["width"] // 2, 150)
    expand = page.locator("#text-format-bar").get_by_role("button", name="展开甘特图", exact=True)
    expect(expand).to_be_visible()
    expand.tap()
    expect(page.locator("#mind-gantt-dialog")).to_be_visible()
    page.locator("#mind-gantt-dialog").get_by_role("button",name="关闭甘特图").tap()
    expect(page.locator("#mind-gantt-dialog")).to_be_hidden()
    # Deselect the chart so the floating toolbar does not cover the canvas on small phones.
    page.keyboard.press("Escape")
    expect(expand).to_be_hidden()
    page.locator("#canvas").click(button="right", position={"x": 40, "y": 120})
    page.locator("#arrange-menu").get_by_role("menuitem", name="全板甘特图", exact=True).tap()
    page.locator("#arrange-submenu").get_by_role("menuitem", name="插入甘特图 · 全板任务").tap()
    page.touchscreen.tap(page.viewport_size["width"] // 2, 150)
    expect(expand).to_be_in_viewport(ratio=1)
    expand.tap()
    expect(page.locator("#mind-gantt-dialog")).to_contain_text("全板任务")


def check_phone_calendar(page):
    page.locator("#toggle-creation").tap()
    page.locator("#tool-table").tap()
    picker = page.locator("#table-options")
    expect(picker).to_be_in_viewport(ratio=1)
    expect(picker.locator("button")).to_have_count(8)
    expect(picker.locator("#tool-tier")).to_be_in_viewport(ratio=1)
    expect(picker.locator("#tool-stickers")).to_be_in_viewport(ratio=1)
    expect(picker.locator("#tool-timer")).to_be_in_viewport(ratio=1)
    expect(picker.get_by_role("button", name="计算卡片", exact=True)).to_be_in_viewport(ratio=1)
    page.locator("#tool-calendar").tap()
    page.touchscreen.tap(30, 130)
    panel = page.locator("#calendar-editor")
    # The compatibility click after a tap must never activate a newly revealed button.
    lead = page.evaluate("() => {const d=new Date();d.setDate(1);return (d.getDay()+6)%7}")
    for col, x in enumerate((45, 210, 350)):
        if x >= page.viewport_size["width"]:
            continue
        page.touchscreen.tap(x, 360)
        expect(panel.locator("#calendar-edit-day")).to_contain_text(f"月{8-lead+col}日")
        expect(panel.locator(".day-jump")).to_be_hidden()
        expect(panel.locator(".day-month")).to_be_visible()
        assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth")
        panel.locator("[data-save]").tap()
    page.touchscreen.tap(45, 360)
    panel.locator('[data-mode="write"]').tap()
    field = panel.locator("textarea")
    field.fill("当天安排")
    holiday = panel.locator("#calendar-holiday")
    panel.locator("[data-label]").tap()
    holiday.fill("纪念日")
    assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth")
    panel.locator("[data-mode=list]").tap()
    panel.get_by_role("checkbox", name="完成 · 当天安排", exact=True).tap()
    assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth")
    panel.locator(".day-reschedule").tap()
    expect(panel.locator("[data-save]")).to_be_hidden()
    assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth")
    panel.locator("[data-copy]").tap()
    panel.locator("[data-mode=write]").tap()
    expect(field).to_have_value("✓ 当天安排")
    assert holiday.input_value() != "纪念日"
    panel.locator("[data-prev]").tap()
    expect(holiday).to_have_value("纪念日")
    assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
    expect(panel).to_be_hidden()


def check_dock_size(page, phone, *, classic=False):
    dock = page.locator("#main-tools")
    expect(dock).to_have_css("height", "46px" if phone else "50px")
    # Keep the compact icons inside finger-sized targets, including in the
    # labelled layout and while returning from the phone keyboard layout.
    assert dock.evaluate("""(rail, iconSize) => {
        const r = rail.getBoundingClientRect();
        const buttons = [...rail.querySelectorAll("button.tool")].filter(b => b.offsetWidth);
        return buttons.length && rail.scrollHeight === rail.clientHeight && buttons.every(button => {
            const b = button.getBoundingClientRect();
            const icon = button.querySelector(":scope > svg.dock-symbol")?.getBoundingClientRect();
            return b.width >= 44 && b.height === 44 && b.top >= r.top && b.bottom <= r.bottom &&
                b.left >= r.left && b.right <= r.right + 0.1 && icon?.width === iconSize && icon.height === iconSize;
        });
    }""", 20 if phone or classic else 22), page.viewport_size


def check_tablet_selection(page, width, height):
    x, y = add_input_node(page, "tablet-selection")
    multi = page.locator("#tool-multi")
    multi.tap()
    cdp = page.context.new_cdp_session(page)
    for kind, points in (("touchStart", [{"x": x-100, "y": y-85}]),
                         ("touchMove", [{"x": x+98, "y": y+86}]), ("touchEnd", [])):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
    cdp.detach()
    assert canvas_tool(page)["selection"]["ids"] == ["tablet-selection"]
    assert page.evaluate("window.__MGCANVAS_ANDROID_BACK__()")
    expect(multi).to_have_attribute("aria-pressed", "false")
    before = canvas_tool(page)
    canvas = page.locator("#canvas").element_handle()
    page.set_viewport_size({"width": 390, "height": height})
    expect(page.locator("#phone-menu-open")).to_be_visible()
    expect(page.locator(".desktop-toolbar")).to_be_hidden()
    check_dock_size(page, True)
    page.set_viewport_size({"width": width, "height": height})
    expect(multi).to_be_visible()
    check_dock_size(page, False)
    assert canvas.evaluate("el => el === document.querySelector('#canvas')")
    after = canvas_tool(page)
    assert after["revision"] == before["revision"] and after["selection"] == before["selection"]
    page.locator("#canvas").press("Control+z")
    assert canvas_tool(page)["board"]["objectCount"] == 0


def check_sharing(context, width):
    def open_panel(page):
        if page.locator("#phone-menu-open").is_visible():
            page.locator("#phone-menu-open").tap()
            page.locator("#phone-menu-share").tap()
        else:
            page.locator("#desktop-share").tap()
        expect(page.locator("#desktop-share-panel")).to_be_visible()

    host, guest = context.new_page(), context.new_page()
    errors = []
    context.on("weberror", lambda e: errors.append(str(e.error)))
    for member, page in enumerate((host, guest)):
        # Separate recovery keys simulate two devices even though the test bus shares an origin.
        path = "/index.html" if member else "/host.html"
        page.goto(ORIGIN + path + "?window=project-share-" + str(member))
        expect(page.locator("#status:is([data-workspace=ready],[data-workspace=saved])")).to_be_attached()
        assert not page.evaluate("shareActivity().calls.length")
    add_input_node(host, "fromHost")
    add_input_node(guest, "beforeJoin")
    open_panel(host)
    expect(host.locator("#share-map,#share-scope")).to_have_count(0)
    host.locator("#share-host").tap()
    expect(host.locator("#share-web-link")).to_be_visible()
    assert host.locator("#desktop-share-panel").evaluate("el=>el.scrollWidth<=el.clientWidth")
    host.locator("#share-client-tab").tap()
    expect(host.locator("#share-web-link")).to_be_hidden()
    host.locator("#share-copy").tap()
    expect(host.locator("#share-copy")).to_contain_text("已复制")
    link = host.evaluate("window.androidClipboardText")
    assert link.startswith("mgcanvas://join/")
    expect(host.locator("#share-add-local")).to_have_count(0)
    assert "mapping" not in host.evaluate("shareActivity().calls")
    assert host.evaluate("window.__MGCANVAS_ANDROID_BACK__()")
    host.locator("#share-roster-toggle").tap()
    expect(host.locator(".share-invite-actions button")).to_have_count(2)
    expect(host.locator(".share-invite-actions")).to_contain_text("网页邀请")
    expect(host.locator(".share-invite-actions")).to_contain_text("客户端邀请")
    host.locator("#share-roster-toggle").tap()
    open_panel(guest)
    guest.locator("#share-join-tab").tap()
    guest.locator("#share-input").fill("invalid")
    guest.locator(".share-join button[type=submit]").tap()
    expect(guest.locator(".share-message")).to_be_visible()
    expect(guest.locator("#share-input")).to_have_attribute("autocapitalize", "none")
    guest.locator("#share-input").fill("M" + link[1:])
    guest.locator(".share-join button[type=submit]").tap()
    expect(guest.locator(".share-replace")).to_be_visible()
    assert "join" not in guest.evaluate("shareActivity().calls")
    guest.locator("#share-name").fill("安卓成员")
    guest.locator("#share-join").tap()
    expect(guest.locator("#desktop-share-panel")).to_be_hidden()
    for page in (host, guest):
        expect(page.locator("#desktop-share")).to_have_text("2 人在线")
    add_input_node(guest, "fromGuest")
    for page in (host, guest):
        page.wait_for_function("""async () => {
          const state=(await mgCanvasTools.callTool("canvas_read",{})).structuredContent;
          return state.objects.map(o=>o.id).sort().join() === "fromGuest,fromHost";
        }""")
    open_panel(guest)
    guest.locator("#share-stop").tap()
    expect(host.locator("#desktop-share")).to_have_text("1 人在线")
    open_panel(host)
    host.locator("#share-stop").tap()
    assert not guest.evaluate("window.exports.length")
    guest.reload()
    expect(guest.locator("#status[data-workspace=saved]")).to_be_attached()
    assert len(canvas_tool(guest)["objects"]) == 2
    if width <= 720:
        guest.locator("#phone-menu-open").tap()
        guest.locator(".android-boards summary:visible").tap()
    else:
        guest.locator("#desktop-file").tap()
    guest.locator(".android-boards button:not([data-remove]):visible").first.tap()
    guest.wait_for_function("""async () => {
      const state=(await mgCanvasTools.callTool("canvas_read",{})).structuredContent;
      return state.objects.length===1 && state.objects[0].id==="beforeJoin";
    }""")
    assert not guest.evaluate("window.exports.length")
    assert not errors, errors


def install_document_provider(context):
    context.add_init_script("""
      const key="a".repeat(64);
      const original={format:"mg-canvas.project",version:3,id:"vault-board",title:"Vault",objects:[],
        view:{center:{x:765,y:321},zoom:1.75}};
      const saved=JSON.parse(localStorage.getItem("source")||"null");
      const source=window.source=saved||{hash:"b".repeat(64),data:btoa(JSON.stringify(original)),writable:false};
      window.commits=0;
      window.accepted=[];
      window.released=[];
      window.queue=[];
      window.nextCalls=0;
      window.documentTest=(request,stage)=>{
        const meta={key,name:"Vault.mgcanvas",hash:source.hash,writable:source.writable,persisted:source.writable,
          backup:source.backup,previous:!!source.previous};
        switch(request.kind){
          case "next":
            window.nextCalls++;
            if(queue.length){
              const item=queue.shift();
              if(item==="slow")return new Promise(resolve=>{window.finishRead=()=>resolve({error:"UNAVAILABLE"});});
              if(item==="invalid")return {...meta,token:"bad",size:1};
              if(item==="offline")throw Error("Disconnected");
              if(item==="shared")return {shared:true,name:meta.name,hash:meta.hash,token:"shared",size:atob(source.data).length};
              return {error:item};
            }
            if(!window.incoming)return {};
            window.incoming=false;
            if(source.backup)return {key,backup:true};
            return {...meta,token:"incoming",size:atob(source.data).length};
          case "pick":case "reopen":
            window.released=released.filter(token=>token!=="opened");
            if(source.backup)return {key,backup:true};
            if(source.twin)return {...meta,key:"e".repeat(64),writable:true,token:"twin",size:atob(source.data).length};
            return {...meta,token:"opened",size:atob(source.data).length};
          case "backup":
            if(request.key!==key)throw Error("Wrong backup key");
            if(!source.backup&&source.previous)return {name:"Recovery.mgcanvas",hash:"b".repeat(64),
              previous:true,token:"previous",size:atob(source.previous).length};
            return {name:"Recovery.mgcanvas",hash:source.hash,token:"backup",size:atob(source.data).length};
          case "recovered":
            if(request.key!==key||request.token!==source.hash)throw Error("Incorrect recovery receipt");
            source.backup=false;
            source.recovered=true;
            return {};
          case "chunk":return {data:request.token==="bad"?btoa("{"):request.token==="previous"?source.previous:source.data};
          case "release":released.push(request.token);return {};
          case "accept":
            if(released.includes(request.token))throw Error("Expired snapshot");
            accepted.push(request.token);
            return {persisted:source.writable};
          case "hint":return {changed:false};
          case "probe":return source.lost?{error:"UNAVAILABLE"}:meta;
          case "commit":
            window.commits++;
            if(!source.writable||request.key!==key||request.expected!==source.hash)return "conflict";
            source.previous=source.data;
            source.data=btoa(stage.chunks.map(c=>atob(c)).join(""));
            source.hash="c".repeat(64);
            localStorage.setItem("source",JSON.stringify(source));
            return source.hash;
          default:throw Error(request.kind);
        }
      };
    """)


def check_documents(context, width):
    install_document_provider(context)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(ORIGIN + "/index.html")
    phone = width <= 720
    status = page.locator("#status")
    def menu():
        page.locator("#phone-menu-open" if phone else "#desktop-file").tap()
    expect(status).to_have_attribute("data-workspace", "ready")
    # Some WebViews omit the click on the first tap after a pinch.
    page.locator("#phone-menu-open" if phone else "#desktop-file").evaluate("""button => {
        const {x,y,width,height}=button.getBoundingClientRect();
        const point=new Touch({identifier:7,target:button,clientX:x+width/2,clientY:y+height/2});
        for(const type of ["touchstart","touchend"])button.dispatchEvent(new TouchEvent(type,{
            bubbles:true,cancelable:true,touches:type==="touchstart"?[point]:[],changedTouches:[point]
        }));
    }""")
    pick = page.locator('[data-command="android-pick"]:visible' if phone else '[data-workbench-command="android-pick"]:visible')
    pick.tap()
    expect(status).to_contain_text("原文件只读")
    page.wait_for_function('() => released.includes("opened")')
    assert page.evaluate("accepted") == ["opened"]
    add_input_node(page, "offline")
    expect(status).to_contain_text("已保存到应用内")
    assert page.evaluate("commits") == 0
    # Restart with a read-only original and unsent local edits.
    page.reload()
    expect(status).to_contain_text("原文件只读")
    assert canvas_tool(page)["objects"][0]["id"] == "offline"
    # A twin in another folder has the same name, bytes and internal board ID.
    dialogs = []
    def decline(dialog):
        dialogs.append(dialog.message)
        dialog.dismiss()
    page.once("dialog", decline)
    page.evaluate("source.twin=true")
    menu()
    page.locator('[data-command="android-authorize"]:visible').tap()
    expect(status).to_contain_text("原文件只读")
    assert len(dialogs) == 1 and "文件标识不同" in dialogs[0] and page.evaluate("commits") == 0
    page.wait_for_function('() => released.includes("twin")')
    assert page.evaluate("accepted") == []
    menu()
    page.evaluate("source.twin=false;source.writable=true")
    if phone:
        page.locator('[data-command="android-authorize"]:visible').tap()
    else:
        pick.tap()
    expect(status).to_contain_text("已写回原文件")
    assert page.evaluate("commits") == 1
    payload = project_payload(base64.b64decode(page.evaluate("source.data")))
    assert payload["document"]["order"] == ["offline"] and "androidOrigin" not in payload
    assert payload.get("view") == {"center": {"x": 765, "y": 321}, "zoom": 1.75}, payload.get("view")
    # Re-selecting the active original must keep the session and not archive another full copy.
    session = canvas_tool(page)
    menu()
    expect(page.locator('[data-command="android-backup"]:visible')).to_be_visible()
    before = page.locator(".android-boards button[data-remove]").count()
    page.evaluate("window.released=[]")
    pick.tap()
    page.wait_for_function('() => released.includes("opened")')
    menu()
    assert page.locator(".android-boards button[data-remove]").count() == before
    page.evaluate("window.cancelExport=false")
    page.locator('.android-original [data-command="project-export"]:visible').tap()
    page.wait_for_function("() => exports.length===1")
    copy = project_payload(base64.b64decode(page.evaluate('btoa(exports[0].chunks.map(atob).join(""))')))
    assert copy["view"] == payload["view"] and copy["document"] == payload["document"]
    assert session["revision"] == canvas_tool(page)["revision"]
    assert session["viewport"] == canvas_tool(page)["viewport"]
    page.reload()
    expect(status).to_contain_text("原文件已连接")
    assert canvas_tool(page)["objects"][0]["id"] == "offline"
    page.evaluate('source.hash="d".repeat(64)')
    add_input_node(page, "conflicting")
    expect(status).to_contain_text("原文件已更改")
    # After restart only a grant and digest survive. Reopening the original
    # to build embedded history must catch the conflict before any commit.
    assert page.evaluate("commits===0 && source.hash==='d'.repeat(64) && released.includes('opened')")
    menu()
    pick.tap()
    expect(status).to_contain_text("原文件已更改")
    assert any(o["id"] == "conflicting" for o in canvas_tool(page)["objects"])
    page.locator("#canvas").press("Control+z")
    assert not any(o["id"] == "conflicting" for o in canvas_tool(page)["objects"])
    page.locator("#canvas").press("Control+y")
    assert any(o["id"] == "conflicting" for o in canvas_tool(page)["objects"])
    menu()
    page.locator('[data-command="android-reopen"]:visible').tap()
    expect(status).to_contain_text("原文件已连接")
    assert [o["id"] for o in canvas_tool(page)["objects"]] == ["offline"]
    page.evaluate('source.lost=true;window.dispatchEvent(new Event("focus"))')
    expect(status).to_contain_text("无法访问原文件")
    add_input_node(page, "noGrant")
    expect(status).to_contain_text("已保存到应用内")
    assert page.evaluate("commits") == 0
    menu()
    if phone:
        page.locator(".android-boards summary:visible").tap()
    page.locator(".android-boards button:not([data-remove]):visible").first.tap()
    page.wait_for_function("""async()=> (await mgCanvasTools.callTool("canvas_read",{})).structuredContent
        .objects.some(o=>o.id==="conflicting")""")
    expect(status).to_contain_text("已保存到应用内")
    # A truncated original has no readable snapshot. The old bytes are still recoverable.
    page.once("dialog", decline)
    page.evaluate("""() => {
        source.lost=false;source.backup=true;window.incoming=true;
        window.dispatchEvent(new Event("mgcanvas-document"));
    }""")
    page.wait_for_function("() => !window.incoming")
    assert len(dialogs) == 2 and "备份" in dialogs[-1] and not page.evaluate("source.recovered")
    assert any(o["id"] == "conflicting" for o in canvas_tool(page)["objects"])
    page.once("dialog", lambda dialog: dialog.accept())
    menu()
    pick.tap()
    page.wait_for_function("() => source.recovered")
    assert page.evaluate("commits") == 0
    assert [o["id"] for o in canvas_tool(page)["objects"]] == ["offline"]
    # The in-session recovery action remains available without switching boards.
    menu()
    pick.tap()
    expect(status).to_contain_text("原文件已连接")
    page.evaluate('source.recovered=false;source.backup=true;window.dispatchEvent(new Event("focus"))')
    expect(status).to_contain_text("可恢复写入前版本")
    menu()
    page.locator('[data-command="android-backup"]:visible').tap()
    page.wait_for_function("() => source.recovered")
    assert page.evaluate("commits") == 0
    # Bad native grants, oversize and malformed snapshots must not strand the following intent.
    page.evaluate("""() => {
        window.queue=["UNAVAILABLE","TOO_LARGE","NOT_BOARD","invalid"];
        window.released=[];window.accepted=[];window.incoming=true;
        window.dispatchEvent(new Event("mgcanvas-document"));
    }""")
    page.wait_for_function('() => released.includes("incoming")')
    expect(status).to_contain_text("原文件已连接")
    assert page.evaluate("[released,accepted]") == [["bad","incoming"],["incoming"]]
    page.evaluate("""() => {
        window.queue=["shared"];
        window.dispatchEvent(new Event("mgcanvas-document"));
    }""")
    page.wait_for_function('() => released.includes("shared")')
    expect(status).not_to_contain_text("原文件已连接")
    assert page.evaluate("accepted") == ["incoming"]
    # Editing during a slow failed request also supersedes the other intents already waiting.
    page.evaluate("""() => {
        window.released=[];window.queue=["slow"];window.incoming=true;
        window.dispatchEvent(new Event("mgcanvas-document"));
    }""")
    page.wait_for_function("() => !!window.finishRead")
    page.locator("#canvas").dblclick(position={"x": 50, "y": 220})
    page.keyboard.type("Keep this edit")
    page.locator("#canvas").tap(position={"x": 50, "y": 420})
    page.evaluate("finishRead()")
    page.wait_for_function('() => released.includes("incoming")')
    assert page.evaluate("accepted") == ["incoming"]
    assert "Keep this edit" in json.dumps(canvas_tool(page, detail="full"))
    page.evaluate("""() => {
        window.nextCalls=0;window.queue=["offline"];
        window.dispatchEvent(new Event("mgcanvas-document"));
    }""")
    page.wait_for_function("() => nextCalls>0")
    page.wait_for_timeout(120)
    assert page.evaluate("nextCalls") == 1
    # Malformed bytes after a successful write offer the retained predecessor.
    # Never acknowledge or consume it as a pending failed-write backup.
    for broken in ("{", ""):
        page.once("dialog", lambda dialog: dialog.accept())
        page.evaluate("""bad => {
            window.released=[];source.recovered=false;source.data=btoa(bad);
            window.incoming=true;window.dispatchEvent(new Event("mgcanvas-document"));
        }""", broken)
        page.wait_for_function('() => released.includes("previous")')
        assert page.evaluate("atob(source.data)") == broken
        assert not page.evaluate("source.recovered")
        assert not canvas_tool(page)["objects"]
        expect(status).not_to_contain_text("原文件已连接")
    if phone:
        # The backup was imported as an independent local board. Switching
        # away from its edited revision rotates the first version in one IDB
        # transaction. Damage the current version and select it from Recents.
        add_input_node(page, "damagedLocal")
        menu()
        page.locator("[data-command=project-new]:visible").tap()
        page.wait_for_function("""async()=>!(await mgCanvasTools.callTool("canvas_read",{})).structuredContent.objects.length""")
        damaged = page.evaluate("""()=>new Promise((resolve,reject)=>{
            const open=indexedDB.open("mg-canvas-android-boards");
            open.onsuccess=()=>{
                const tx=open.result.transaction("projects","readwrite");
                const store=tx.objectStore("projects"),rows=store.getAll();
                let id;
                rows.onsuccess=()=>{
                    const row=rows.result.find(b=>b.doc?.objects?.damagedLocal);
                    id=row.head.token;
                    row.doc.order.push("absent");
                    delete row.assets;
                    store.put(row,id);
                    const old=store.get([id,"previous"]);
                    old.onsuccess=()=>{
                        if(old.result?.doc?.order?.length!==0||!Array.isArray(old.result.assets))tx.abort();
                    };
                };
                tx.oncomplete=()=>{open.result.close();resolve(id)};
                tx.onabort=()=>reject(Error("Missing previous local board"));
            };
        })""")
        add_input_node(page, "beforeRestore")
        menu()
        if not page.locator(".android-boards[open]:visible").count():
            page.locator(".android-boards summary:visible").tap()
        page.locator(f'button[data-android-board="{damaged}"]:not([data-remove]):visible').tap()
        page.wait_for_function("""async()=>!(await mgCanvasTools.callTool("canvas_read",{})).structuredContent.objects.length""")
        expect(status).not_to_contain_text("原文件已连接")
        menu()
        # Opening the fallback must not adopt or overwrite the damaged slot.
        expect(page.locator(f'.android-boards:visible button[data-android-board="{damaged}"]:not([data-remove])')).to_have_count(1)
        # Lose both working generations and the list index. The independent
        # checkpoint remains discoverable and cannot inherit a write grant.
        await_damage = """id=>new Promise((resolve,reject)=>{
            const open=indexedDB.open("mg-canvas-android-boards");
            open.onsuccess=()=>{
                const tx=open.result.transaction(["projects","recent"],"readwrite");
                const store=tx.objectStore("projects");
                store.delete(id);
                store.put({doc:null},[id,"previous"]);
                tx.objectStore("recent").delete(id);
                const check=store.get([id,"checkpoint"]);
                check.onsuccess=()=>{
                    const row=check.result;
                    if(!row?.doc?.objects?.damagedLocal||row.head.androidOrigin)tx.abort();
                };
                tx.oncomplete=()=>{open.result.close();resolve()};
                tx.onabort=()=>reject(Error("Missing independent checkpoint"));
            };
        })"""
        page.evaluate(await_damage,damaged)
        page.locator("[data-command=project-new]:visible").tap()
        menu()
        if not page.locator(".android-boards[open]:visible").count():
            page.locator(".android-boards summary:visible").tap()
        orphan=page.locator(f'button[data-android-board="{damaged}"]:not([data-remove]):visible')
        expect(orphan).to_contain_text(damaged[-8:])
        orphan.tap()
        page.wait_for_function("""async()=> (await mgCanvasTools.callTool("canvas_read",{})).structuredContent
            .objects.some(o=>o.id==="damagedLocal")""")
        expect(status).not_to_contain_text("原文件已连接")
    # A semantically damaged board is still displayable. The read grant must
    # never be promoted to a write grant when a repaired copy is adopted.
    page.evaluate("""()=>{
        source.writable=true;source.backup=false;source.previous=undefined;
        source.data=btoa(JSON.stringify({format:"mg-canvas.project",version:3,id:"bad-test",objects:[{id:"badOne",kind:"unknown"}]}));
        window.untouched=source.data;window.accepted=[];window.released=[];
        window.incoming=true;window.dispatchEvent(new Event("mgcanvas-document"));
    }""")
    expect(page.locator(".rescue-notice>button")).to_be_visible()
    page.wait_for_function('() => released.includes("incoming")')
    expect(status).not_to_contain_text("原文件已连接")
    add_input_node(page, "postRecovery")
    page.wait_for_timeout(1100)
    assert page.evaluate("source.data===untouched && !accepted.length && commits===0")
    assert any(o["id"]=="postRecovery" for o in canvas_tool(page)["objects"])
    assert not errors, errors


def check_document_stop(context, fault):
    install_document_provider(context)
    context.add_init_script("""
      // Emulate a process death with no reliable unload or hidden notification.
      for(const event of ["pagehide","beforeunload","blur","visibilitychange","freeze"])
        window.addEventListener(event,e=>e.stopImmediatePropagation(),true);
      const transaction=IDBDatabase.prototype.transaction;
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        // This legacy checkpoint predates both the paired reserve and
        // the pre-lock journal. Do not accidentally restore the new edit
        // from a current-format fallback before checking the old library.
        if(window.fault==="legacy"&&/^mg-canvas:workspace-(local|exit):/.test(key))
          throw new DOMException("Full","QuotaExceededError");
        return set.call(this,key,value);
      };
      IDBDatabase.prototype.transaction=function(stores,mode,...args){
        if(this.name==="mg-canvas-workspaces" && mode==="readwrite" && window.fault){
          window.blocked=true;
          if(window.fault==="delay")return {objectStore:()=>({get:()=>({})})};
          throw new DOMException("Full","QuotaExceededError");
        }
        return transaction.call(this,stores,mode,...args);
      };
      window.rows=(name,store)=>new Promise((resolve,reject)=>{
        const db=indexedDB.open(name);
        db.onsuccess=()=>{
          const query=db.result.transaction(store).objectStore(store).getAll();
          query.onsuccess=()=>{resolve(query.result);db.result.close()};
          query.onerror=()=>reject(query.error);
        };
        db.onerror=()=>reject(db.error);
      });
      window.sessions=()=>rows("mg-canvas-workspaces","sessions");
      window.copies=()=>rows("mg-canvas-android-boards","projects");
    """)
    def start():
        page = context.new_page()
        page.set_default_timeout(8000)
        page.goto(ORIGIN + "/index.html")
        return page

    page = start()
    expect(page.locator("#status")).to_have_attribute("data-workspace", "ready")
    page.evaluate("source.writable=true;localStorage.setItem('source',JSON.stringify(source))")
    page.locator("#phone-menu-open").tap()
    page.locator("[data-command=android-pick]:visible").tap()
    page.wait_for_function("async()=>released.includes('opened')&&(await sessions()).some(s=>s.androidOrigin)")
    expect(page.locator("#status")).to_contain_text("原文件已连接")
    page.evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")
    if fault in ("delay", "quota", "legacy"):
        page.evaluate("""fault=>{
          window.fault=fault;source.hash="d".repeat(64);
          localStorage.setItem("source",JSON.stringify(source));
        }""", fault)
        add_input_node(page, "LocalUnsynced")
        page.wait_for_function("()=>window.blocked && commits===1")
        expect(page.locator("#status")).to_have_attribute("data-workspace", "conflict")
        assert has_detached_copy(page)
        if fault == "legacy":
            # Reproduce the previous build's same-slot snapshot before upgrading.
            page.evaluate("""async()=>{
              const head=(await sessions()).find(s=>s.androidOrigin),id=head.androidBoardId;
              const [copy]=await copies();
              await new Promise((resolve,reject)=>{
                const db=indexedDB.open("mg-canvas-android-boards");
                db.onsuccess=()=>{
                  const tx=db.result.transaction(["recent","projects"],"readwrite");
                  for(const table of ["recent","projects"])tx.objectStore(table).clear();
                  tx.objectStore("recent").put({id,title:"Legacy",time:Date.now()},id);
                  copy.head={...copy.head,token:id,androidOrigin:{...head.androidOrigin,dirty:true}};
                  tx.objectStore("projects").put(copy,id);
                  tx.oncomplete=()=>{db.result.close();resolve()};tx.onabort=()=>reject(tx.error);
                };
              });
            }""")
        page.close(run_before_unload=False)
        page = start()
        expect(page.locator("#status")).to_contain_text("原文件已更改")
        if fault=="quota":
            expect(page.locator("#status")).to_contain_text("已保存到备用副本")
            assert any(o["id"]=="LocalUnsynced" for o in canvas_tool(page)["objects"])
        page.locator("#phone-menu-open").tap()
        expect(page.locator(".android-boards button:not([data-remove])")).to_have_count(1)
        page.locator("[data-command=project-new]:visible").tap()
        expect(page.locator("#phone-menu-open")).to_be_visible()
        page.wait_for_function("async()=>(await copies()).length>=2")
        assert has_detached_copy(page)
        page.locator("#phone-menu-open").tap()
        page.locator(".android-boards summary:visible").tap()
        page.locator(".android-boards button:not([data-remove]):visible").filter(
            has_text="Legacy" if fault == "legacy" else "恢复副本").tap()
        page.wait_for_function("""async()=> (await mgCanvasTools.callTool("canvas_read",{})).structuredContent
            .objects.some(o=>o.id==="LocalUnsynced")""")
        assert page.evaluate("commits===0 && source.hash==='d'.repeat(64)")
        return
    x, y = add_input_node(page, "BeforeCrash")
    expect(page.locator("#status")).to_contain_text("已写回原文件")
    if fault=="history":
        # Valid empty saves must stay empty. A manual recovery creates a
        # separate local board, even after two different blank revisions.
        for serial, name in enumerate(["BeforeCrash","Temporary"],start=1):
            if serial==2:
                add_input_node(page,name)
                page.wait_for_function("()=>commits===3")
                expect(page.locator("#status")).to_contain_text("已写回原文件")
            canvas_tool(page,"canvas_edit",baseRevision=canvas_tool(page)["revision"],
                operationId="clear"+name,operations=[{"op":"remove","id":name}])
            page.wait_for_function("count=>commits===count",arg=serial*2)
            expect(page.locator("#status")).to_contain_text("已写回原文件")
        empty=page.evaluate("source.data")
        assert not project_payload(base64.b64decode(empty))["document"]["order"]
        page.locator("#phone-menu-open").tap()
        page.locator('[data-command="android-history"]:visible').tap()
        page.wait_for_function("""async()=> (await copies()).some(row=>
            !row.head.androidOrigin&&row.head.names?.title?.includes("恢复副本")&&row.doc.order.includes("BeforeCrash"))""")
        assert not canvas_tool(page)["objects"]
        page.locator("#phone-menu-open").tap()
        page.locator(".android-boards summary:visible").tap()
        page.locator(".android-boards button:not([data-remove]):visible").filter(has_text="恢复副本").tap()
        page.wait_for_function("""async()=> (await mgCanvasTools.callTool("canvas_read",{})).structuredContent
            .objects.some(o=>o.id==="BeforeCrash")""")
        expect(page.locator("#status")).not_to_contain_text("原文件已连接")
        assert page.evaluate("source.data") == empty and page.evaluate("commits")==4
        return
    if fault=="lost":
        # Rapid provider commits must not rotate out the older checkpoint.
        for serial, name in enumerate(["More", "Latest"], start=2):
            add_input_node(page,name)
            page.wait_for_function("count=>commits===count",arg=serial)
            expect(page.locator("#status")).to_contain_text("已写回原文件")
        assert page.evaluate("""async()=> (await copies()).map(row=>row.doc.order.length).sort()""")==[1,2,3]
        # Wipe just this isolated test context's workspace, then remove access
        # to the provider. The application library must hold the latest edit.
        page.evaluate("""()=>new Promise((resolve,reject)=>{
            localStorage.clear();
            localStorage.setItem("source",JSON.stringify({...source,lost:true,data:""}));
            const open=indexedDB.open("mg-canvas-workspaces");
            open.onsuccess=()=>{
                const tx=open.result.transaction("sessions","readwrite");
                tx.objectStore("sessions").clear();
                tx.oncomplete=()=>{open.result.close();resolve()};
                tx.onabort=()=>reject(tx.error);
            };
        })""")
        page.close(run_before_unload=False)
        page=start()
        expect(page.locator("#status")).to_have_attribute("data-workspace","ready")
        page.locator("#phone-menu-open").tap()
        page.locator(".android-boards summary:visible").tap()
        page.locator(".android-boards button:not([data-remove]):visible").filter(has_text="Vault").tap()
        page.wait_for_function("""async()=> (await mgCanvasTools.callTool("canvas_read",{})).structuredContent
            .objects.some(o=>o.id==="Latest")""")
        expect(page.locator("#status")).not_to_contain_text("原文件已连接")
        assert page.evaluate("commits") == 0
        return
    before = node_position(page, "BeforeCrash")
    if fault == "drag":
        # Force the process to die before the pair lock is available. A
        # naked IndexedDB read can otherwise race the reserve check, even
        # when the edit was queued synchronously at pointerup.
        page.evaluate("""()=>new Promise(acquired=>{
          navigator.locks.request("mg-canvas:workspace-pair:"+location.pathname,()=>{
            acquired();
            return new Promise(()=>{});
          });
        })""")
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 75, y + 60, steps=6)
        page.mouse.up()
        saved = node_position(page, "BeforeCrash")
        assert saved != before, (saved, before)
        assert page.evaluate("async()=>(await sessions()).find(s=>s.order).objects.BeforeCrash.at") == before
    else:
        page.mouse.click(x, y)
        page.locator("#canvas").press("F2")
        field = page.locator(".node-editor textarea")
        expect(field).to_be_focused()
        field.evaluate("""field=>{
          field.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true}));
          field.value="未确认候选";field.setSelectionRange(2,4);
          field.dispatchEvent(new InputEvent("input",{isComposing:true,bubbles:true}));
        }""")
        assert page.evaluate("""()=>navigator.locks.request("mg-canvas:workspace-pair:"+location.pathname,
            async()=>(await sessions()).some(s=>s.draft?.value==='未确认候选'))""")
        if fault == "cancel":
            field.evaluate("""field=>{
              field.value="BeforeCrash";
              field.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true}));
            }""")
            page.wait_for_function("async()=>!(await sessions()).some(s=>s.draft)")
    page.close(run_before_unload=False)
    page = start()
    if fault == "drag":
        expect(page.locator("#status")).to_contain_text("已写回原文件")
        assert node_position(page, "BeforeCrash") == saved
    else:
        field = page.locator(".node-editor textarea")
        if fault == "ime":
            expect(field).to_have_value("未确认候选")
        else:
            expect(page.locator("#status")).to_contain_text("原文件已连接")
            expect(field).to_have_count(0)
        assert page.evaluate("commits") == 0
        payload = project_payload(base64.b64decode(page.evaluate("source.data")))
        assert payload["document"]["objects"]["BeforeCrash"]["label"] == "BeforeCrash"


def has_detached_copy(page):
    return page.evaluate("""async()=>{
        const current=(await sessions()).find(row=>row.androidOrigin)?.androidBoardId;
        return (await copies()).some(row=>row.head.token!==current &&
          !row.head.androidOrigin && row.doc.order.includes("LocalUnsynced"));
    }""")


def check(browser, width, height, pen_only=False, gestures=False, calendar=False, gantt=False, legacy=False, node_editing=False, sharing=False, documents=False, stop=None):
    config = json.loads((ROOT / "src-tauri/tauri.android.conf.json").read_text("utf-8"))
    csp = config["app"]["security"]["csp"]
    # Mirror the nonce Tauri assigns to the editor's style element at runtime.
    nonce = secrets.token_urlsafe(18)
    csp = csp.replace("style-src 'self'", f"style-src 'self' 'nonce-{nonce}'")
    entry = (APP / "index.html").read_text("utf-8").replace(
        '<style id="mg-atomic-styles">', f'<style id="mg-atomic-styles" nonce="{nonce}">')
    paths = {"/app/sharing.js": "text/javascript", "/app/share.css": "text/css",
             "/app/main.js": "text/javascript",
             "/app/announcements.js": "text/javascript", "/app/atomic-markdown.js": "text/javascript",
             "/app/interactions.js": "text/javascript",
             "/app/avoidance.js": "text/javascript", "/app/handwriting.js": "text/javascript",
             "/app/fineline.js": "text/javascript", "/app/manuscript.js": "text/javascript",
             "/app/style.css": "text/css", "/brand-icon.png": "image/png", "/app/board-html.js": "text/javascript"}

    def serve(route):
        path = route.request.url.removeprefix(ORIGIN).split("?", 1)[0]
        if path == "/index.html" or sharing and path == "/host.html":
            route.fulfill(body=entry, content_type="text/html", headers={"Content-Security-Policy": csp})
        elif path in paths:
            route.fulfill(path=APP / path.lstrip("/"), content_type=paths[path],
                          headers={"Content-Security-Policy": csp})
        else:
            route.abort()

    with browser.new_context(viewport={"width": width, "height": height}, has_touch=True,
                             is_mobile=True, locale="zh-CN", user_agent=USER_AGENT, reduced_motion="reduce") as context:
        context.route(ORIGIN + "/**", serve)
        context.grant_permissions(["clipboard-read", "clipboard-write"], origin=ORIGIN)
        context.add_init_script(IPC)
        if stop:
            check_document_stop(context, stop)
            return
        if documents:
            check_documents(context, width)
            return
        if sharing:
            install_share_bus(context)
            check_sharing(context, width)
            return
        if legacy:
            context.add_init_script("""
                delete HTMLElement.prototype.showPopover;
                delete HTMLElement.prototype.hidePopover;
                const matches = Element.prototype.matches;
                Element.prototype.matches = function(selector) {
                    if (selector.includes(":popover-open")) throw new SyntaxError("Unsupported popover selector");
                    return matches.call(this, selector);
                };
            """)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(ORIGIN + "/index.html")
        phone = width <= 720 or height <= 500
        expect(page.locator("#workspace")).to_have_class("android-workspace" if phone else "native-workspace windows-workspace")
        expect(page.locator(".desktop-toolbar")).to_be_visible(visible=not phone)
        expect(page.locator(".header, #file-history, #diagnostics, .desktop-window-controls")).to_have_count(0)
        expect(page.locator("#project-title")).to_have_text("未命名")
        expect(page.locator("#workspace")).to_have_attribute("data-mode", "lite")
        expect(page.locator("#main-tools button:visible")).to_have_count(6 if phone else 7)
        check_dock_size(page, phone)
        history = page.locator("#phone-history" if phone else "#desktop-history")
        expect(history).to_be_hidden()
        expect(page.locator("#canvas-navigation, #phone-zoom")).to_have_count(0)
        if not phone:
            check_tablet_selection(page, width, height)
        announcement = page.locator("#desktop-announcement-toggle")
        expect(announcement).to_be_in_viewport(ratio=1)
        check_canvas_targets(page, 30 if phone else 34)
        def quick_settings():
            if page.locator("#phone-menu-open").is_visible():
                page.locator("#phone-menu-open").tap()
                page.locator("#phone-menu-settings").tap()
            else:
                page.locator("#desktop-settings-open").tap()
            expect(page.locator("#quick-settings")).to_be_visible()
            expect(page.locator("#quick-settings [data-setting]:visible")).to_have_count(6)
            expect(page.locator("#quick-settings [data-setting=motion]")).to_be_visible()
            expect(page.locator("#quick-settings #delete-connected-lines")).to_be_checked()
            expect(page.locator("#quick-settings #theme-system")).to_be_checked()

        if legacy:
            expect(page.locator("#root")).to_have_attribute("data-popup-fallback", "")
            panel = page.locator("#desktop-announcement")
            expect(panel).to_be_hidden()
            announcement.tap()
            expect(panel).to_be_in_viewport(ratio=.99)
            expect(announcement).to_have_attribute("aria-expanded", "true")
            assert page.evaluate("window.__MGCANVAS_ANDROID_BACK__()")
            expect(panel).to_be_hidden()
            announcement.tap()
            panel.locator(".overlay-close").tap()
            expect(panel).to_be_hidden()
            quick_settings()
            assert page.evaluate("window.__MGCANVAS_ANDROID_BACK__()")
            expect(page.locator("#quick-settings")).to_be_hidden()
            page.locator("#tool-sticky").evaluate("el=>el.click()")
            page.touchscreen.tap(width // 2, 240)
            expect(page.locator("textarea.card-input")).to_have_attribute("placeholder", "写点什么…")
            page.keyboard.press("Escape")
            quick_settings()
            page.locator("#quick-language").select_option("en")
            page.touchscreen.tap(width // 2, height - 180)
            expect(page.locator("#quick-settings")).to_be_hidden()
            page.locator("#tool-sticky").evaluate("el=>el.click()")
            page.touchscreen.tap(width // 2, 240)
            expect(page.locator("textarea.card-input")).to_have_attribute("placeholder", "Write something…")
            page.keyboard.press("Escape")
            quick_settings()
            page.locator("#quick-language").select_option("zh-CN")
        else:
            quick_settings()
        page.locator("#dock-style-classic").tap()
        expect(page.locator("#tool-select use")).to_have_attribute("href", "#glyph-pointer")
        expect(page.locator("#tool-select > span")).to_have_css("clip-path", "none")
        expect(page.locator("#main-tools .dock-key:visible")).to_have_count(0)
        check_dock_size(page, phone, classic=True)
        page.locator("#dock-style-icons").tap()
        expect(page.locator("#tool-select use")).to_have_attribute("href", "#dock-pointer")
        sounds = page.locator("#canvas-sounds")
        sounds.tap()
        page.locator("#sound-water").tap()
        expect(page.locator("#sound-water")).to_be_checked()
        expect(page.locator("#sound-preview")).to_be_in_viewport()
        expect(page.locator("#sound-preset-basic")).to_be_checked()
        if width == 280 and not (calendar or gantt):
            page.locator("#sound-preset-light").tap()
            expect(page.locator("#sound-count")).to_have_text("7 / 24")
            page.locator(".sound-actions summary").tap()
            expect(page.locator("#sound-cue-erase")).to_be_checked()
            page.locator("#sound-preview-erase").tap()
            page.locator("#sound-cue-sibling").tap()
            expect(page.locator("#sound-count")).to_have_text("6 / 24")
            page.locator(".sound-actions summary").tap()
        assert page.locator("#quick-settings").evaluate("el => el.scrollWidth <= el.clientWidth")
        sounds.tap()
        page.locator("#switch-workspace-mode").tap()
        expect(page.locator("#workspace")).to_have_attribute("data-mode", "pro")
        expect(history).to_be_hidden()
        expect(page.locator("#canvas-navigation, #phone-zoom")).to_have_count(0)
        if node_editing:
            check_node_editing(page, android=True)
            assert not errors, errors
            return
        if calendar or gantt:
            if gantt:
                check_gantt(page)
            else:
                check_phone_calendar(page)
            assert not errors, errors
            return
        if gestures:
            check_gestures(page, width <= 720 or height <= 500)
            assert not errors, errors
            return
        if pen_only:
            check_pen(page)
            assert not errors, errors
            return
        compact = phone and width <= 360
        insets = {"left": 0, "right": 0, "top": 0, "bottom": 0}
        if width == 844:
            insets.update(left=48, top=28, bottom=22)
            page.locator("#workspace").evaluate("""(workspace, safe) => {
                for (const [side, pixels] of Object.entries(safe))
                    workspace.style.setProperty('--phone-safe-' + side, pixels + 'px');
            }""", insets)
        controls = ("#viewport #phone-menu-open", "#toggle-creation") if phone else (
            "#desktop-export", "#desktop-file", "#toggle-layers", "#desktop-settings-open")
        for selector in controls:
            box = page.locator(selector).bounding_box()
            assert box["width"] >= 44 and box["height"] >= 44 and box["x"] + box["width"] <= width, (selector, box)

        # File workflows share a browser context with raw CDP touch gestures.
        def file_action(selector):
            if not phone:
                page.locator("#desktop-export" if selector.startswith("#project-export") else "#desktop-file").tap()
                command = "open-project" if selector == "#project-open" else selector[1:]
                page.locator(f'#desktop-file-center [data-workbench-command="{command}"]').tap()
                return
            page.locator("#phone-menu-open").click()
            sheet = page.get_by_role("dialog", name="菜单")
            expect(sheet.locator(".brand-mark")).to_have_js_property("naturalWidth", 128)
            sheet.locator(f'button[data-command="{selector[1:]}"]').click()
            expect(sheet).to_be_hidden()

        def settings_panel(use_touch):
            if phone:
                page.locator("#phone-menu-open").click()
                panel = page.get_by_role("dialog", name="菜单")
                panel.locator("#phone-menu-settings").click()
            else:
                # Exercise touch to enable navigation, then the external mouse to turn it back off.
                for control in (("#desktop-settings-open",) if use_touch else ("#desktop-file", "#desktop-file-center [data-workbench-command=desktop-settings-open]")):
                    if use_touch:
                        page.locator(control).tap()
                    else:
                        page.locator(control).click()
                panel = page.get_by_role("dialog", name="设置")
            return panel

        def toggle_navigation(visible):
            panel = settings_panel(use_touch=visible)
            expect(page.locator(".settings-layout")).to_have_count(1)
            assert panel.locator(".settings-content").evaluate("el => el.scrollWidth <= el.clientWidth")
            option = panel.get_by_role("switch", name="显示选择和平移工具")
            assert option.is_checked() is not visible
            if visible:
                panel.get_by_text("显示选择和平移工具", exact=True).tap()
                expect(option).to_be_checked()
            else:
                option.press("Space")
                expect(option).not_to_be_checked()
            assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            if phone:
                expect(panel.locator("#phone-menu-settings")).to_be_visible()
                assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            expect(panel).to_be_hidden()

        dock = page.locator("#main-tools")
        default_tools, all_tools = {280: (4, 5), 320: (5, 6), 390: (5, 7), 844: (5, 7), 721: (13, 11)}.get(width, (15, 16))

        def check_dock(count):
            visible_tools = dock.locator("button.tool:visible")
            expect(visible_tools).to_have_count(count)
            check_dock_size(page, phone)
            if phone:
                assert dock.bounding_box()["width"] <= 10 + count * 52
            for control in visible_tools.all():
                assert control.evaluate("""button => {
                    const {left,top,width,height}=button.getBoundingClientRect();
                    return button.contains(document.elementFromPoint(left+width/2,top+height/2));
                }"""), control
                assert control.evaluate("""button => {
                    const label = button.querySelector(":scope > span");
                    return label?.textContent.trim() &&
                        getComputedStyle(label).clipPath === "inset(50%)" && !button.querySelector("kbd")?.getClientRects().length;
                }"""), control

        check_dock(default_tools)
        if not phone:
            if not page.locator("#tool-table").is_visible():
                page.locator("#toggle-creation").tap()
            page.locator("#tool-table").tap()
            expect(page.locator("#tool-calendar")).to_be_in_viewport(ratio=1)
            page.locator("#tool-calendar").tap()
            expect(page.locator("#tool-calendar")).to_have_attribute("aria-pressed", "true")
            page.locator("#tool-select").evaluate("el => el.click()")
            check_dock(default_tools)
        expect(dock.locator("#tool-element-notes")).to_be_visible(visible=not phone and width != 721)
        expect(page.locator("#tool-select")).to_be_visible(visible=not phone)
        expect(page.locator("#tool-hand")).to_be_hidden()
        if width == 390:
            page.set_viewport_size({"width": 430, "height": height})
            check_dock(5)
            page.set_viewport_size({"width": width, "height": height})
            check_dock(default_tools)

        if phone:
            expect(page.locator(".desktop-toolbar")).to_be_hidden()
            expect(dock.get_by_role("button", name="画布", exact=True)).to_have_count(0)
            canvas_bounds = page.locator("#canvas").bounding_box()
            assert canvas_bounds["y"] == 0 and canvas_bounds["height"] == height
            menu_open = page.locator("#viewport #phone-menu-open")
            menu_bounds = menu_open.bounding_box()
            assert menu_bounds["x"] == insets["left"] + 12 and menu_bounds["y"] == insets["top"] + 10
            assert menu_bounds["width"] >= 44 and menu_bounds["height"] == 44
            board_context = menu_open.locator(".phone-board-context")
            if width <= 300:
                expect(board_context).to_be_hidden()
            else:
                expect(board_context).to_be_visible()
                expect(board_context.locator("strong")).to_have_text("未命名")
            rail_bounds = dock.bounding_box()
            assert announcement.bounding_box()["x"] + announcement.bounding_box()["width"] < rail_bounds["x"]
            assert announcement.bounding_box()["x"] == insets["left"] + 12
            announcement_panel = page.locator("#desktop-announcement")
            expect(announcement_panel).to_be_hidden()
            announcement.tap()
            expect(announcement_panel).to_be_in_viewport(ratio=1)
            expect(announcement_panel.locator(".announcement-entries details[open]").first).to_be_visible()
            assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            expect(announcement_panel).to_be_hidden()
            assert rail_bounds["y"] + rail_bounds["height"] == height - insets["bottom"] - 8
            expect(page.locator("#undo")).to_be_hidden()
            if compact:
                page.locator("#phone-shapes").tap()
                expect(page.locator("#shape-palette")).to_be_visible()
                if width >= 320:
                    expect(page.locator("#shape-arrow")).to_be_in_viewport(ratio=1)
                page.locator("#shape-arrow").tap()
                expect(page.locator("#shape-palette")).to_be_hidden()
                expect(page.locator("#connect-tools")).to_be_visible()
                if width >= 320:
                    expect(page.locator("#connect-arrowhead")).to_be_in_viewport(ratio=1)
                expect(page.locator("#connect-snap")).to_have_attribute("aria-pressed", "true")
                page.locator("#connect-snap").tap()
                expect(page.locator("#connect-snap")).to_have_attribute("aria-pressed", "false")
                page.locator("#tool-select").tap()
                page.locator("#phone-sticky").tap()
                expect(page.locator("#sticky-palette")).to_be_visible()
                expect(page.locator("#tool-select")).to_be_visible()
                expect(page.locator("#phone-sticky")).to_have_attribute("aria-pressed", "true")
                check_dock(default_tools)
                page.locator("#tool-select").tap()
                expect(page.locator("#tool-select")).to_be_hidden()
            menu_open.tap()
            settings = page.get_by_role("dialog", name="菜单")
            settings.locator("#phone-menu-settings").tap()
            search = settings.get_by_role("searchbox", name="搜索设置")
            search.fill("快捷键")
            settings.locator(".shortcut-entry").tap()
            expect(page.locator("#shortcut-settings")).to_be_visible()
            assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            expect(page.locator("#shortcut-settings")).to_be_hidden()
            expect(search).to_have_value("快捷键")
            search.fill("笔压")
            expect(settings.locator(".pressure-entry")).to_be_visible()
            expect(settings.locator("#frame-debug")).to_be_hidden()
            assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            expect(search).to_have_value("")
            settings.get_by_role("radio", name="浅色", exact=True).tap()
            expect(page.locator("html")).to_have_attribute("data-workspace-theme", "light")
            page.wait_for_function("() => window.systemBarTheme === 'light'")
            controls = settings.locator("[data-settings-page=interaction]")
            controls.tap()
            debug = settings.get_by_role("switch", name="帧率调试")
            expect(debug).not_to_be_checked()
            expect(settings.locator("#frame-rate")).to_be_hidden()
            debug.tap()
            settings.get_by_role("combobox", name="最大帧率").select_option("60")
            settings.locator("[data-settings-page=appearance]").tap()
            settings.get_by_role("radio", name="深色", exact=True).tap()
            expect(page.locator("html")).to_have_attribute("data-workspace-theme", "dark")
            page.wait_for_function("() => window.systemBarTheme === 'dark'")
            settings.get_by_role("button", name="返回菜单").tap()
            expect(settings.locator("#phone-menu-settings")).to_be_visible()
            assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            expect(settings).to_be_hidden()
            expect(page.locator("#viewport > #frame-meter")).to_be_visible()
            menu_open.press("Enter")
            sheet = page.get_by_role("dialog", name="菜单")
            expect(sheet).to_be_visible()
            expect(sheet.get_by_role("heading", name="未命名", exact=True)).to_be_visible()
            expect(sheet.locator(".phone-menu-document [role=status]")).to_have_text(page.locator("#status").inner_text())
            back = sheet.get_by_role("button", name="返回画板")
            expect(back).to_be_focused()
            sheet.locator("#phone-menu-settings").tap()
            controls.tap()
            debug.tap()
            expect(page.locator("#frame-meter")).to_have_count(0)
            sheet.get_by_role("button", name="返回菜单").tap()
            bounds = sheet.bounding_box()
            assert bounds == {"x": 0, "y": 0, "width": width, "height": height}
            primary = sheet.locator('button[data-command="project-new"],button[data-command="android-pick"]')
            expect(primary).to_have_count(2)
            for entry in primary.all():
                box = entry.bounding_box()
                assert box["width"] >= 44 and box["height"] >= 44 and box["x"] + box["width"] <= width
            expect(sheet.locator('button[data-command="project-export"]')).to_be_visible()
            back.tap()
            expect(sheet).to_be_hidden()
            expect(menu_open).to_be_focused()
            menu_open.tap()
            expect(sheet.get_by_role("heading", name="未命名", exact=True)).to_be_visible()
            expect(sheet.locator('output[aria-label="当前缩放比例"]')).to_have_text(f'{round(canvas_tool(page)["viewport"]["zoom"] * 100)}%')
            sheet.locator('button[data-command="toggle-layers"]').tap()
            expect(page.locator("#layers-panel")).to_be_visible()
            assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            expect(page.locator("#layers-panel")).to_be_hidden()
            page.locator("#toggle-creation").tap()
            expect(page.locator("#creation-tools")).to_be_visible()
            expect(page.locator("#creation-tools #tool-interactions")).to_be_visible()
            expect(page.locator("#tool-table")).to_be_visible()
            expect(page.locator("#creation-tools #tool-image")).to_be_visible()
            expect(page.locator("#creation-tools #tool-ink")).to_be_visible()
            expect(history).to_be_hidden()
            assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
            expect(page.locator("#creation-tools")).to_be_hidden()
            if width == 390:
                dialog = page.locator("#dock-settings")
                quick = dock.locator(".phone-quick-tools button")
                original = dock.locator("#table-picker, #tool-interactions").element_handles()
                assert len(original) == 2
                page.locator("#toggle-creation").tap()
                page.locator("#customize-compact-dock").tap()
                expect(dialog).to_be_visible()
                session = page.context.new_cdp_session(page)
                preview = dialog.locator(".dock-preview button[data-tool]")
                for end, first in (("touchCancel", "shapes"), ("touchEnd", "interactions")):
                    for event, tool in (("touchStart", "interactions"), ("touchMove", "shapes")):
                        rect = dialog.locator(f".dock-preview button[data-tool={tool}]").bounding_box()
                        point = {"x": rect["x"] + rect["width"] / 2, "y": rect["y"] + rect["height"] / 2}
                        session.send("Input.dispatchTouchEvent", {"type": event, "touchPoints": [point]})
                    expect(preview.first).to_have_attribute("data-drop", "before")
                    session.send("Input.dispatchTouchEvent", {"type": end, "touchPoints": []})
                    expect(preview.first).to_have_attribute("data-tool", first)
                # Drag between the two groups, return by tap, then undo both changes.
                for event, command in (("touchStart", "tool-stickers"), ("touchMove", "tool-shapes")):
                    rect = dialog.locator(f'[data-organize-id="{command}"]').bounding_box()
                    point = {"x": rect["x"] + rect["width"] / 2, "y": rect["y"] + rect["height"] / 2}
                    session.send("Input.dispatchTouchEvent", {"type": event, "touchPoints": [point]})
                session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
                session.detach()
                expect(dialog.locator("[data-tray=rail] [data-organize-id=tool-stickers]")).to_be_visible()
                dialog.locator("[data-move=box]").tap()
                expect(dialog.locator("[data-tray=box] [data-organize-id=tool-stickers]")).to_be_visible()
                for _ in range(2):
                    dialog.get_by_role("button", name="撤销调整").tap()
                expect(preview.first).to_have_attribute("data-tool", "interactions")
                dialog.get_by_role("button", name="应用", exact=True).tap()
                component = dock.locator("#phone-interactions")
                component.tap()
                expect(page.locator("#component-shelf")).to_be_visible()
                expect(component).to_have_attribute("aria-expanded", "true")
                component.tap()
                expect(page.locator("#component-shelf")).to_be_hidden()
                page.locator("#toggle-creation").tap()
                page.locator("#customize-compact-dock").tap()
                dialog.get_by_role("button", name="恢复默认").tap()
                dialog.locator("[data-dock-tab=layouts]").tap()
                dialog.locator("[data-preset=notes]").tap()
                dialog.locator(".dock-preview button[data-tool=image]").tap()
                dialog.locator("[data-move=first]").tap()
                expect(dialog.locator("[data-option=history]")).not_to_be_checked()
                dialog.get_by_role("button", name="应用", exact=True).tap()
                expect(history).to_be_hidden()
                expect(dock.locator("#phone-shapes")).to_be_hidden()
                expect(quick).to_have_text(["图片", "文档", "便签", "工具箱"])
                check_dock(default_tools)
                page.locator("#toggle-creation").tap()
                expect(dock.locator("#tool-shapes")).to_be_hidden()
                expect(dock.locator("#creation-tools button[id^=tool-]:visible > span")).to_have_text(
                    ["图片", "文档", "便签", "工具箱", "手写"])
                assert all(button.evaluate("el => el.isConnected") for button in original)
                page.locator("#customize-compact-dock").tap()
                dialog.locator("[data-dock-tab=layouts]").tap()
                dialog.locator("[data-preset=all]").tap()
                dialog.locator("[data-dock-tab=display]").tap()
                for group in dialog.locator("section .flat").all():
                    group.tap()
                dialog.get_by_role("button", name="应用", exact=True).tap()
                check_dock(1)
                dock.get_by_role("button", name="自定义", exact=True).tap()
                dialog.get_by_role("button", name="恢复默认").tap()
                assert page.evaluate("() => window.__MGCANVAS_ANDROID_BACK__()")
                expect(dialog).to_be_hidden()
                check_dock(1)
                dock.locator("#toggle-creation").tap()
                dialog.get_by_role("button", name="恢复默认").tap()
                dialog.get_by_role("button", name="应用", exact=True).tap()
                expect(history).to_be_hidden()
                expect(quick).to_have_text(["图形", "便签", "连接", "脑图"])
                assert all(button.evaluate("el => el.isConnected") for button in original)
                check_dock(default_tools)
        else:
            expect(page.locator("#phone-menu-open")).to_be_hidden()

        # The optional controls stay on the bottom edge, including after a resize.
        def check_bottom():
            rail = dock.bounding_box()
            check_canvas_targets(page, 30 if phone else 34)
            for control in (announcement, history):
                box = control.bounding_box()
                edge = height - insets["bottom"] - 8 if phone else rail["y"] + rail["height"]
                assert abs(box["y"] + box["height"] - edge) <= 1, box
                assert box["x"] + box["width"] <= rail["x"] or box["x"] >= rail["x"] + rail["width"] or box["y"] >= rail["y"] + rail["height"], (box, rail)
        if page.locator("#customize-dock").is_visible():
            page.locator("#customize-dock").tap()
        else:
            page.locator("#toggle-creation").tap()
            page.locator("#customize-compact-dock").tap()
        dialog = page.locator("#dock-settings")
        dialog.locator("[data-dock-tab=display]").tap()
        option = dialog.locator("[data-option=history]")
        expect(option).not_to_be_checked()
        option.tap()
        dialog.get_by_role("button", name="应用", exact=True).tap()
        expect(history).to_be_visible()
        check_bottom()
        toggle_navigation(True)
        check_dock(all_tools)
        if compact:
            expect(page.locator("#phone-connect")).to_be_visible(visible=width >= 320)
        if width == 721:
            page.reload()
            check_dock(all_tools)
            page.locator("#tool-multi").tap()
            for resized, count in ((900, 15), (1024, 16), (721, 11)):
                page.set_viewport_size({"width": resized, "height": height})
                check_dock(count)
                check_bottom()
                expect(page.locator("#tool-multi")).to_have_attribute("aria-pressed", "true")
            page.locator("#tool-multi").tap()
            expect(page.locator("#tool-multi")).to_have_attribute("aria-pressed", "false")
        if phone:
            if width in (320, 390) and height > 500:
                check_touch(page)
        if width in (320, 721):
            check_mouse_keyboard(page)
        if width in (320, 390, 721, 844):
            check_layer_order(page, phone)
        if width in (390, 721) and height > 500:
            check_pen(page)
        toggle_navigation(False)

        picker = page.locator("#project-picker")
        assert picker.get_attribute("accept") is None
        with page.expect_file_chooser() as chooser:
            file_action("#project-open")

        def replace_input_fixture(dialog):
            assert dialog.type == "confirm" and "放弃当前编辑并打开这个项目" in dialog.message
            dialog.accept()

        page.on("dialog", replace_input_fixture)
        try:
            chooser.value.set_files(FIXTURE)
            expect(page.locator("#status")).to_contain_text("项目已打开")
        finally:
            page.remove_listener("dialog", replace_input_fixture)
        if screenshots := os.environ.get("MGCANVAS_ANDROID_QA_SCREENSHOTS"):
            folder = Path(screenshots)
            page.screenshot(path=folder / f"{width}x{height}.png")
            if width == 1024:
                toggle_navigation(True)
                page.screenshot(path=folder / "1024x768-all-tools.png")
                toggle_navigation(False)
            if width == 390:
                page.locator("#phone-menu-open").click()
                sheet = page.get_by_role("dialog", name="菜单")
                page.screenshot(path=folder / "390x844-menu.png")
                sheet.get_by_role("button", name="返回画板").click()
        if phone:
            page.locator("#canvas").press("0")
            fitted = canvas_tool(page)["viewport"]
            assert {"phone-menu-open", "phone-history"} <= {control["id"] for control in fitted["occlusions"]}
        pinch(page)

        if phone:
            page.locator("#canvas").press("0")
            restored = canvas_tool(page)["viewport"]
            assert (restored["zoom"], restored["offset"]) == (fitted["zoom"], fitted["offset"]), (fitted, restored)
            file_action("#project-export")
        else:
            expect(page.locator(".desktop-toolbar [data-workbench-command=save]")).to_have_count(0)
            file_action("#save")
            expect(page.locator("#canvas-notice")).to_contain_text("已保存到应用内")
            assert page.evaluate("window.exports.length") == 0
            expect(page.locator("#canvas-notice")).to_be_hidden()
            file_action("#project-export")
        page.wait_for_function("() => window.exports.length === 1")
        expect(page.locator("#canvas-notice")).to_be_hidden()
        file_action("#project-export")
        expect(page.locator("#canvas-notice")).to_contain_text("已导出工程")
        name, data = exported(page)
        assert name.endswith(".mgcanvas")
        sample = project_payload(FIXTURE.read_bytes())
        assert project_payload(data)["document"]["id"] == sample.get("document", sample)["id"]

        file_action("#project-export-png")
        page.locator("#png-export-submit").click()
        expect(page.locator("#png-export-dialog")).to_be_hidden()
        assert exported(page)[1].startswith(b"\x89PNG\r\n\x1a\n")
        file_action("#project-export-html")
        expect(page.locator("#canvas-notice")).to_contain_text("已导出 HTML")
        html_name, html = exported(page)
        assert html_name.endswith(".html") and html.startswith(b"<!doctype html>")
        assert page.evaluate("() => window.exports.at(-1).mime") == "text/html;charset=utf-8"

        file_action("#project-new")
        expect(page.locator("#project-title")).to_have_text("未命名")
        picker.set_input_files({"name": name, "mimeType": "application/octet-stream", "buffer": data})
        expect(page.locator("#status")).to_contain_text("项目已打开")
        if phone:
            def edit_action(command):
                page.locator("#phone-menu-open").click()
                sheet = page.get_by_role("dialog", name="菜单")
                sheet.locator(f'button[data-command="{command}"]').click()

            page.evaluate("""() => {
                window.androidClipboardHtml=null;window.androidParts={};
                window.androidClipboardText='Android clipboard check';
            }""")
            edit_action("phone-paste")
            page.wait_for_function("""async () => JSON.stringify(
                (await mgCanvasTools.callTool("canvas_read", {detail:"full",limit:50})).structuredContent
            ).includes("Android clipboard check")""")
            edit_action("phone-copy")
            page.wait_for_function("() => !!window.androidParts['image/png']")
            expect(page.locator("#canvas-notice")).to_contain_text("已复制所选对象")
            assert page.evaluate("() => window.androidClipboardText") == "Android clipboard check", page.evaluate(
                "[window.androidClipboardText?.slice(0,90),Object.keys(window.androidParts??{})]")
            assert "data-mgcanvas-clipboard=" in page.evaluate("() => window.androidClipboardHtml")
            assert set(page.evaluate("Object.keys(androidParts)")) == {"text/plain","text/html","image/png","image/svg+xml"}
            edit_action("phone-object-actions")
            menu = page.locator("#arrange-menu")
            submenu = page.locator("#arrange-submenu")
            expect(menu.get_by_role("menuitem", name="设为无底色", exact=True)).to_be_visible()
            trigger = menu.get_by_role("menuitem", name="图层顺序", exact=True)
            trigger.evaluate("el=>{el.dataset.activations=0; el.addEventListener('click',()=>el.dataset.activations++)}")
            trigger.scroll_into_view_if_needed()
            trigger.tap()
            expect(submenu.locator("[data-arrange]:visible")).to_have_count(4)
            expect(menu.locator("[data-activations]")).to_have_attribute("data-activations", "1")
            submenu.get_by_role("menuitem", name="返回", exact=True).tap()
            menu.get_by_role("menuitem", name="删除便签").tap()
            page.wait_for_function("""async () => !JSON.stringify(
                (await mgCanvasTools.callTool("canvas_read", {detail:"full",limit:50})).structuredContent
            ).includes("Android clipboard check")""")
            expect(page.locator("#phone-undo")).to_be_enabled()
            from animated_images_browser import fixtures
            original = fixtures()["animatedGif"]
            page.evaluate("data=>window.androidImage={mime:'image/gif',data}", original)
            edit_action("phone-paste")
            expect(page.locator("#status")).to_contain_text("图片已嵌入")
            page.locator("#canvas").press("Control+c")
            page.wait_for_function("() => !!window.androidParts['image/gif']")
            assert page.evaluate("btoa(String.fromCharCode(...androidParts['image/gif']))") == original
        assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pen-only", action="store_true", help="Run pen and touch arbitration on a phone and a tablet.")
    parser.add_argument("--gestures-only", action="store_true", help="Only check gesture transitions and input preferences.")
    parser.add_argument("--legacy-only", action="store_true", help="Check menus without native Popover support.")
    parser.add_argument("--documents-only", action="store_true", help="Check original document saves and conflicts.")
    args = parser.parse_args()
    viewports = ((390, 844), (721, 768)) if args.pen_only else (
        (280, 650), (320, 720), (390, 844), (844, 390), (721, 768), (1024, 768),
    )
    with sync_playwright() as playwright, playwright.chromium.launch(channel="chrome") as browser:
        if args.documents_only or not (args.pen_only or args.gestures_only or args.legacy_only):
            for fault in ("drag", "ime", "cancel", "delay", "quota", "legacy", "lost", "history"):
                check(browser, 390, 844, stop=fault)
                print("Android process stop verified:", fault, flush=True)
            for viewport in ((390, 844), (1024, 768)):
                check(browser, *viewport, documents=True)
            print("Android document grants, saves, restoration and conflicts verified.")
            if args.documents_only:
                raise SystemExit(0)
        if args.legacy_only or not (args.pen_only or args.gestures_only):
            for viewport in ((390, 844), (1024, 768)):
                check(browser, *viewport, legacy=True, gantt=True)
            print("Android legacy menus, Back and translated note hints verified.")
            if args.legacy_only:
                raise SystemExit(0)
        if not args.gestures_only:
            for viewport in viewports:
                check(browser, *viewport, pen_only=args.pen_only)
        if not args.pen_only:
            if not args.gestures_only:
                for viewport in ((280, 650), (390, 844), (721, 768)):
                    check(browser, *viewport, gantt=True)
                for viewport in ((280, 650), (360, 800), (390, 844), (412, 915)):
                    check(browser, *viewport, calendar=True)
            for viewport in ((390, 844), (1024, 768)):
                check(browser, *viewport, gestures=True)
                check(browser, *viewport, node_editing=True)
                check(browser, *viewport, sharing=True)
            print("Touch selection, draft handoff, Back, capture failure, WebKit scales and wheel modes verified.")
    if args.pen_only:
        print("Android phone and tablet pressure, pen priority, Back cancellation and touch zoom verified.")
    elif not args.gestures_only:
        print("Android phone, floating menu, bottom controls, tablet dock, touch, mouse, keyboard, Back and file exports verified.")
