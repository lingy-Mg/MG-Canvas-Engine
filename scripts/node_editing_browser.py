"""Regression checks shared by the Windows and Android browser harnesses."""

from playwright.sync_api import expect


def canvas_tool(page, name="canvas_read", **args):
    result = page.evaluate("async ([name,args]) => (await mgCanvasTools.callTool(name,args)).structuredContent",
                           [name, args])
    assert result["ok"], result
    return result


def check_node_editing(page, *, android):
    canvas = page.locator("#canvas")
    dock = page.locator("#main-tools")
    field = page.locator(".node-editor textarea")
    initial = page.viewport_size
    page.wait_for_function("typeof window.mgCanvasTools?.callTool === 'function'")

    def zoom_by_wheel(delta, count=1):
        canvas.evaluate("""(e,[deltaY,count]) => {
            const b=e.getBoundingClientRect();
            for(let i=0;i<count;i++)e.dispatchEvent(new WheelEvent("wheel",{ctrlKey:true,bubbles:true,cancelable:true,
                deltaY,clientX:b.left+b.width/2,clientY:b.top+b.height/2}));
        }""", [delta, count])

    # Reproduce the 37% view with room for the desktop properties panel.
    zoom_by_wheel(332)
    state = canvas_tool(page)
    v = state["viewport"]
    z = v["zoom"]
    assert round(z * 100) == 37
    x, y = v["width"] * .58, v["height"] * (.74 if android else .42)
    node = {"op": "node", "id": "flow37", "label": "流程步骤", "width": 380, "height": 200,
            "x": round((x - v["offset"]["x"]) / z - 190), "y": round((y - v["offset"]["y"]) / z - 100)}
    canvas_tool(page, "canvas_edit", baseRevision=state["revision"], operationId="add-label", operations=[node])
    canvas.click(position={"x": x, "y": y})
    canvas.press("F2")
    expect(field).to_be_focused()

    def settled_view():
        page.evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")
        return canvas_tool(page)["viewport"]

    def check_restored(before):
        after = settled_view()
        assert after["zoom"] == before["zoom"], (before, after)
        for axis in ("x", "y"):
            assert abs(before["offset"][axis] - after["offset"][axis]) < 1, (before, after)

    def check_alignment():
        # The tablet title bar and keyboard resize the canvas via ResizeObserver.
        view = settled_view()
        z = view["zoom"]
        assert z * 13 >= 12, view
        bounds = field.bounding_box()
        origin = canvas.bounding_box()
        assert abs(bounds["width"] - (node["width"] - 16) * z) < 1, bounds
        for axis, size in (("x", "width"), ("y", "height")):
            center = origin[axis] + view["offset"][axis] + (node[axis] + node[size] / 2) * z
            assert abs(bounds[axis] + bounds[size] / 2 - center) < 1, (bounds, center)

    def keyboard():
        original = field.element_handle()
        page.set_viewport_size({"width": initial["width"], "height": 410})
        expect(field).to_be_in_viewport(ratio=.99)
        expect(field).to_be_focused()
        assert original.evaluate("e => e === document.activeElement")
        expect(page.locator(".desktop-toolbar:visible, .phone-canvas-bar:visible, .tool-strip:visible, "
                            "#text-format-bar:visible, #mind-quick-panel:visible, #flow-help:visible")).to_have_count(0)

    expect(dock).to_be_visible(visible=not android)
    assert field.evaluate("e=>parseFloat(getComputedStyle(e).fontSize)") >= 16
    check_alignment()
    field.dispatch_event("compositionstart")
    field.fill("核对订单")
    if android:
        keyboard()
        check_alignment()
    field.dispatch_event("compositionend", {"data": "核对订单"})
    expect(field).to_have_value("核对订单")
    canvas.click(position={"x": 14, "y": 110})
    expect(dock).to_be_visible()
    expect(field).to_be_hidden()
    page.set_viewport_size(initial)

    check_restored(v)

    def label():
        return canvas_tool(page, ids=["flow37"], detail="full")["objects"][0]["object"]["label"]

    assert label() == "核对订单"
    canvas.press("Control+z")
    assert label() == "流程步骤"
    # At overview zoom a topic can be just a few pixels wide.
    zoom_by_wheel(332, 3)
    overview = settled_view()
    assert overview["zoom"] <= .06, overview
    page.locator("#tool-mind").evaluate("el=>el.click()")
    canvas.click(position={"x": initial["width"] * .35, "y": 165})
    expect(field).to_be_focused()
    assert settled_view()["zoom"] * 24 >= 12
    assert field.evaluate("e=>parseFloat(getComputedStyle(e).fontSize)") >= 16
    field.fill("脑图主题")
    if android:
        keyboard()
        expect(field).to_have_value("脑图主题")
        assert page.evaluate("window.__MGCANVAS_ANDROID_BACK__()")
    else:
        expect(dock).to_be_visible()
        field.press("Enter")
    expect(field).to_be_hidden()
    page.set_viewport_size(initial)
    expect(dock).to_be_visible()
    expect(page.locator(".desktop-toolbar")).to_be_visible(visible=initial["width"] > 720)
    check_restored(overview)

    # An explicit zoom while editing takes precedence over the saved overview.
    pos = {axis: overview["offset"][axis] + (node[axis] + node[size] / 2) * overview["zoom"]
           for axis, size in (("x", "width"), ("y", "height"))}
    canvas.click(position=pos)
    canvas.press("F2")
    expect(field).to_be_focused()
    expect(field).to_have_value("流程步骤")
    auto_zoom = settled_view()["zoom"]
    assert auto_zoom * 13 >= 12
    zoom_by_wheel(-85)
    manual = settled_view()["zoom"]
    assert manual > auto_zoom
    field.press("Escape")
    expect(field).to_be_hidden()
    assert settled_view()["zoom"] == manual
