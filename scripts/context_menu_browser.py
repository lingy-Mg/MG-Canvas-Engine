"""Check the shared context-menu layout, selection scope and navigation on the shipped editor."""
import json

from playwright.sync_api import expect
from workspace_browser_controls import open_menu_group, set_workspace_theme


def verify_context_menus(context, url):
    page = context.new_page()
    page.set_viewport_size({"width": 1260, "height": 760})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.add_init_script("""Object.defineProperty(navigator, 'clipboard', {value: {
        async readText() { return "菜单粘贴"; },
        async write([item]) { window.lastCopy = await (await item.getType("text/plain")).text(); }
    }});""")
    page.goto(url)
    canvas, menu, child = (page.locator("#" + name) for name in ("canvas", "arrange-menu", "arrange-submenu"))
    nodes = [dict(id=f"step-{i}", kind="shape", at=dict(x=i % 4 * 210, y=i // 4 * 120),
                  label=f"阶段 {i}") for i in range(16)]
    nodes.append(dict(id="table", kind="table", at=dict(x=0, y=-154), width=778, height=92,
                      cells=[["项目阶段", "负责人"], ["发布计划", "小林"]]))
    data = dict(format="mg-canvas.project", version=3, id="context-menu", objects=nodes)
    page.locator("#project-picker").set_input_files(dict(name="菜单.mgcanvas", mimeType="application/json",
                                                         buffer=json.dumps(data).encode()))
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.locator("#fit").click()

    def read():
        return page.evaluate("async()=> (await mgCanvasTools.callTool('canvas_read',{detail:'full',scope:'selection'})).structuredContent")

    view = read()["viewport"]

    def at(x, y):
        return {key: view["offset"][key]+v*view["zoom"] for key, v in (("x", x), ("y", y))}

    def button(name):
        return menu.get_by_role("menuitem", name=name, exact=True)

    def rows():
        expect(menu).to_be_visible()
        assert menu.evaluate("""el=>{
          const buttons = [...el.querySelectorAll('button')];
          return buttons.every(b=>b.querySelector('svg use') && b.scrollWidth<=b.clientWidth+1)
            && new Set(buttons.filter(b=>b.dataset.quick).map(b=>b.offsetTop)).size===1
            && buttons.filter(b=>!b.dataset.quick).length<=10 && el.scrollHeight<=el.clientHeight+1;
        }""")
        return menu.locator("button").evaluate_all("bs=>bs.map(b=>b.dataset.menuKey)")

    common = ["copy", "cut", "paste", "duplicate", "export-selection", "save-component", "layer-order-actions"]
    for pos in (at(45, 20), at(40, -120)):
        canvas.click(position=pos, button="right")
        keys = rows()
        assert keys[:7] == common and keys[-2:] == ["lock", "delete-selection"], keys
        assert "geometry-actions" not in keys
        page.keyboard.press("Escape")
    canvas.click(position=at(45, 20), button="right")
    button("复制与导出").hover()
    expect(child).to_have_accessible_name("复制与导出")
    button("编辑与属性").hover()
    expect(child).to_have_accessible_name("编辑与属性")
    button("编辑与属性").click()
    expect(child.get_by_role("menuitem").first).to_be_focused()
    page.keyboard.press("ArrowLeft")
    expect(button("编辑与属性")).to_be_focused()
    page.keyboard.press("Home")
    page.keyboard.press("ArrowRight")
    expect(button("剪切")).to_be_focused()
    page.keyboard.press("ArrowDown")
    expect(button("复制与导出")).to_be_focused()
    page.keyboard.press("ArrowUp")
    expect(button("剪切")).to_be_focused()
    button("复制").click()
    page.wait_for_function("window.lastCopy?.includes('阶段 0')")
    canvas.click(position=at(250, 20), modifiers=["Shift"])
    canvas.press("Shift+F10")
    open_menu_group(page, "尺寸与排布").locator("[data-flow-layout]").click()
    expect(child.get_by_role("status")).to_contain_text("没有连接")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    canvas.press("Control+a")
    canvas.press("Shift+F10")
    assert "geometry-actions" in rows()
    open_menu_group(page, "分组与区域").get_by_role("menuitem", name="创建分组").click()
    expect(page.locator("#selection-count")).to_have_text("已选 17 个元素")
    for pos in (at(45, 20), at(40, -120)):
        canvas.click(position=pos, button="right")
        keys = rows()
        assert keys == common+["group-actions", "object-actions", "lock", "delete-selection"], keys
        assert menu.bounding_box()["height"] < 400
        open_menu_group(page, "编辑与属性").get_by_role("menuitem", name="字体…", exact=True).click()
        expect(page.locator("#inspector")).to_be_visible()
        page.keyboard.press("Escape")
        expect(canvas).to_be_focused()
    canvas.press("Control+Shift+l")
    canvas.press("Shift+F10")
    expect(button("剪切")).to_be_disabled()
    expect(button("删除所选对象")).to_have_count(0)
    button("解锁所选对象").click()
    expect(canvas).to_be_focused()
    canvas.click(position={"x": 42, "y": 135}, button="right")
    button("粘贴到此处").click()
    expect(page.locator("#status")).to_contain_text("已粘贴便签")
    note = read()["objects"][0]["object"]
    assert note["label"] == "菜单粘贴"
    actual = at(**note["at"])
    assert abs(actual["x"]-42) < 2 and abs(actual["y"]-135) < 2, actual
    canvas.press("Control+z")
    assert read()["board"]["objectCount"] == 17
    set_workspace_theme(page, "light")
    page.set_viewport_size({"width": 320, "height": 280})
    canvas.press("Control+a")
    canvas.press("Shift+F10")
    button("分组与区域").press("ArrowRight")
    expect(menu).to_be_hidden()
    expect(child).to_be_visible()
    assert child.evaluate("""e=>{const b=e.getBoundingClientRect();return b.x>=0 && b.y>=0 &&
        b.right<=innerWidth && b.bottom<=innerHeight && e.scrollWidth<=e.clientWidth+1}""")
    child.get_by_role("menuitem", name="返回").click()
    expect(button("分组与区域")).to_be_focused()
    page.keyboard.press("Escape")
    expect(canvas).to_be_focused()
    assert not errors, errors
    page.close()
    print("Verified shared menus, 17-member group, keyboard, hover, compact return, feedback and paste position.")
