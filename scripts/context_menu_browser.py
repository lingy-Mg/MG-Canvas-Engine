"""Check the shared context-menu layout, selection scope and navigation on the shipped editor."""
import json
from pathlib import Path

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
          const icons=buttons.filter(b=>b.dataset.quick), rows=buttons.filter(b=>!b.dataset.quick);
          return buttons.every(b=>b.getAttribute("aria-label") && b.scrollWidth<=b.clientWidth+1)
            && icons.length===4 && icons.every(b=>b.querySelector("svg use") && !b.querySelector(".menu-label"))
            && new Set(icons.map(b=>b.offsetTop)).size===1
            && rows.length<=8 && rows.every(b=>!b.querySelector("svg")) && el.scrollHeight<=el.clientHeight+1
            && !buttons.some(b=>["wrap-section","edit-topic","group-enter"].includes(b.dataset.menuKey));
        }""")
        return menu.locator("button").evaluate_all("bs=>bs.map(b=>b.dataset.menuKey)")

    common = ["copy", "cut", "paste", "lock"]
    tail = ["layer-order-actions", "export-selection", "delete-selection"]
    for pos in (at(45, 20), at(40, -120)):
        canvas.click(position=pos, button="right")
        keys = rows()
        assert keys[:4] == common and keys[-3:] == tail, keys
        assert "geometry-actions" not in keys
        page.keyboard.press("Escape")
    canvas.click(position=at(45, 20), button="right")
    assert rows() == common + ["properties-outline", "task-link", "element-note", "duplicate", "node-content"] + tail
    expect(menu.locator(".menu-swatch")).to_be_visible()
    button("复制与导出").hover()
    expect(child).to_have_accessible_name("复制与导出")
    expect(child.get_by_role("menuitem", name="保存为组件…")).to_be_visible()
    button("文字与图片").hover()
    expect(child).to_have_accessible_name("文字与图片")
    button("文字与图片").click()
    expect(child.get_by_role("menuitem").first).to_be_focused()
    page.keyboard.press("ArrowLeft")
    expect(button("文字与图片")).to_be_focused()
    page.keyboard.press("Home")
    page.keyboard.press("ArrowRight")
    expect(button("剪切")).to_be_focused()
    page.keyboard.press("ArrowDown")
    expect(button("节点外观…")).to_be_focused()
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
    button("创建分组").click()
    expect(page.locator("#selection-count")).to_have_text("已选 17 个元素")
    for pos in (at(45, 20), at(40, -120)):
        canvas.click(position=pos, button="right")
        keys = rows()
        assert keys == common+["group-ungroup", "properties-font", "duplicate", "visibility"]+tail[1:], keys
        expect(button("删除整个分组")).to_be_visible()
        assert menu.bounding_box()["height"] < 400
        button("统一字体…").click()
        panel = page.locator("#mind-quick-panel")
        expect(panel).to_be_visible()
        page.keyboard.press("Escape")
        expect(panel).to_be_hidden()
        expect(page.locator("#toggle-mind-properties")).to_be_focused()
    canvas.press("Control+Shift+l")
    canvas.press("Shift+F10")
    expect(button("剪切")).to_be_disabled()
    expect(menu.locator("[data-danger]")).to_have_count(0)
    expect(menu.locator("[data-quick]").last).to_have_accessible_name("解锁所选对象")
    button("解锁所选对象").click()
    expect(canvas).to_be_focused()
    canvas.click(position={"x": 42, "y": 135}, button="right")
    open_menu_group(page, "在此添加")
    expect(child.get_by_role("menuitem", name="添加区域框")).to_have_count(0)
    page.keyboard.press("Escape")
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
    button("复制与导出").press("ArrowRight")
    expect(menu).to_be_hidden()
    expect(child).to_be_visible()
    assert child.evaluate("""e=>{const b=e.getBoundingClientRect();return b.x>=0 && b.y>=0 &&
        b.right<=innerWidth && b.bottom<=innerHeight && e.scrollWidth<=e.clientWidth+1}""")
    child.get_by_role("menuitem", name="返回").click()
    expect(button("复制与导出")).to_be_focused()
    page.keyboard.press("Escape")
    expect(canvas).to_be_focused()

    # The layer list uses the same object menus, including touch without a native contextmenu.
    page.set_viewport_size({"width": 1260, "height": 800})
    fixture = Path(__file__).resolve().parents[1]/"docs/fixtures/M5S-Cubic-Paths.mgcanvas"
    page.locator("#project-picker").set_input_files(fixture)
    page.locator("#toggle-layers").click()
    for key, action, remove in [
        ("flow-submit", "节点外观…", "删除节点"), ("flow-first", "端点与折点…", "删除连线"),
        ("qa-label", "转换为便签", "删除文字"), ("qa-picture", "图片阴影", "删除图片"),
        ("open-path", "编辑顶点", "删除路径"), ("sample-ink", "笔迹样式…", "删除笔迹"),
        ("mind-booking", "转换为 Markdown 文档", "删除整张脑图"),
    ]:
        layer = page.locator(f'#layers [data-id="{key}"]')
        layer.click(button="right")
        keys = rows()
        assert keys[:4] == common and keys[-3:] == tail, (key,keys)
        expect(menu.locator(f'button[aria-label="{action}"]')).to_be_visible()
        expect(button(remove)).to_be_visible()
        page.keyboard.press("Escape")
        expect(layer).to_be_focused()

    touch = context.new_cdp_session(page)
    touch.send("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 2})
    layer = page.locator('#layers [data-id="qa-picture"]')
    layer.scroll_into_view_if_needed()
    box = layer.bounding_box()
    touch.send("Input.dispatchTouchEvent", {"type":"touchStart", "touchPoints":[{"x":box["x"]+30, "y":box["y"]+16}]})
    page.wait_for_timeout(550)
    touch.send("Input.dispatchTouchEvent", {"type":"touchEnd", "touchPoints":[]})
    assert rows()[:4] == common
    expect(button("删除图片")).to_be_visible()
    touch.detach()
    assert not errors, errors
    page.close()
    print("Verified shared menus, 17-member group, keyboard, hover, compact return, feedback and paste position.")
