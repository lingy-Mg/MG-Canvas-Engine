"""Exercise the built table tool in a fresh Chromium profile with isolated storage."""
import argparse
import json
from io import BytesIO
from pathlib import Path

from PIL import Image
from project_test_utils import project_payload
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import (
    export_action, history_action, open_menu_group, open_preview_settings, professional_context, set_workspace_theme,
)
from ai.render_png import local_browser


def history_buttons(page):
    history = page.locator("#desktop-history")
    return history.locator('[data-workbench-command="undo"]'), history.locator('[data-workbench-command="redo"]')


def check_table_picker(page, canvas, export, reopen, shots):
    picker = page.locator("#table-options")
    arrow = page.locator("#table-picker")
    arrow.click()
    expect(picker).to_be_in_viewport(ratio=1)
    expect(picker.locator("button > span")).to_have_text(["表格", "甘特图", "日历", "待办清单", "计算卡片", "计时器", "夯和拉", "贴画"])
    expect(page.locator("#place-table")).to_be_focused()
    if shots:
        picker.screenshot(path=shots / "table-picker.png")
    page.keyboard.press("ArrowRight")
    expect(page.locator("#tool-gantt")).to_be_focused()
    page.keyboard.press("Enter")
    expect(picker).to_be_hidden()
    expect(canvas).to_be_focused()
    origin = canvas.bounding_box()
    x, y = origin["x"] + 140, origin["y"] + 175
    page.mouse.move(x, y)
    preview = page.locator("#placement-preview")
    expect(preview).to_have_attribute("data-kind", "gantt")
    expect(preview).to_be_visible()
    page.keyboard.press("Escape")
    expect(preview).to_be_hidden()
    assert not export()["document"]["objects"]
    canvas.click(button="right", position={"x": 90, "y": 125})
    open_menu_group(page, "全板甘特图").get_by_role("menuitem", name="插入甘特图 · 全板任务").click()
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 480, y + 230, steps=6)
    page.mouse.up()
    launch = page.locator("#text-format-bar").get_by_role("button", name="展开甘特图", exact=True)
    expect(launch).to_be_visible()
    expect(page.locator(".mc-widget,.mc-layer")).to_have_count(0)
    expect(page.locator("#text-format-bar")).not_to_contain_text("组件")
    launch.click()
    dialog = page.locator("#mind-gantt-dialog")
    expect(dialog).to_contain_text("全板任务")
    dialog.get_by_role("button", name="新增任务", exact=True).click()
    add = page.locator("dialog.gantt-task[open]")
    expect(add).not_to_contain_text("组件类型")
    add.get_by_label("任务名称").fill("核对工期")
    add.get_by_label("开始日期").fill("2028-02-28")
    add.get_by_label("结束日期").fill("2028-03-01")
    add.get_by_role("button", name="添加", exact=True).click()
    row = dialog.locator(".gantt-row").filter(has_text="核对工期")
    expect(row).to_contain_text("3 天")
    expect(row).to_contain_text("02/28")
    dialog.get_by_role("button", name="关闭甘特图", exact=True).click()
    if shots:
        page.screenshot(path=shots / "gantt.png")
    history_action(page, "undo")
    canvas.focus()
    page.keyboard.press("F2")
    expect(dialog).to_be_visible()
    expect(dialog.locator(".gantt-row")).to_have_count(0)
    page.keyboard.press("Escape")
    saved = export()
    gantt, = saved["document"]["objects"].values()
    assert gantt["interaction"]["kind"] == "gantt"
    assert (gantt["width"], gantt["height"]) == (480, 230)
    history_action(page, "undo")
    expect(launch).to_have_count(0)
    assert not export()["document"]["objects"]
    history_action(page, "redo")
    page.mouse.click(x + 90, y + 115)
    expect(launch).to_be_visible()
    reopen(json.dumps(saved).encode())
    page.locator("#toggle-layers").click()
    page.locator("#layers .layer").click()
    page.locator("#close-layers").click()
    canvas.focus()
    page.keyboard.press("F2")
    expect(dialog).to_be_visible()
    page.keyboard.press("Escape")
    assert export()["document"] == saved["document"]
    close_settings = open_preview_settings(page, "creation")
    toggle = page.locator("#desktop-settings #programmable-controls")
    toggle.click()
    expect(toggle).to_have_attribute("aria-checked", "false")
    close_settings.click()
    canvas.click(button="right", position={"x": 90, "y": 125})
    open_menu_group(page, "全板甘特图").get_by_role("menuitem", name="查看全板甘特图").click()
    dialog.get_by_role("button", name="新增任务", exact=True).click()
    add.get_by_label("任务名称").fill("关闭编程后排期")
    add.get_by_role("button", name="添加", exact=True).click()
    expect(dialog.locator(".gantt-row")).to_contain_text("关闭编程后排期")
    expect(page.locator(".mc-widget,.mc-layer")).to_have_count(0)
    page.keyboard.press("Escape")
    close_settings = open_preview_settings(page, "creation")
    toggle.click()
    expect(toggle).to_have_attribute("aria-checked", "true")
    close_settings.click()
    print("Verified the table picker, Gantt keyboard navigation, drag, task updates, undo and reopening.")


def check_placement(page, canvas, controls, export, empty, shots):
    tool, ghost = page.locator("#tool-table"), page.locator("#placement-preview")
    undo, redo = history_buttons(page)
    expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
    page.evaluate("""() => {
      window.tablePlacementWrites = 0;
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function(...args) {
        if (this.transaction.db.name === 'mg-canvas-workspaces') window.tablePlacementWrites++;
        return put.apply(this, args);
      };
    }""")
    origin = canvas.bounding_box()
    x, y = origin["x"] + 250, origin["y"] + 220
    tool.click()
    page.locator("#place-table").click()
    # Closing the floating toolbox exposes the canvas under the pointer.
    tool.hover()
    expect(ghost).to_be_hidden()
    page.mouse.move(x, y)
    expect(ghost).to_be_visible()
    expect(ghost).to_have_attribute("data-kind", "table")
    first = ghost.bounding_box()
    assert (first["width"], first["height"]) == (308, 88)
    x, y = x + 85, y + 40
    page.mouse.move(x, y)
    followed = ghost.bounding_box()
    assert abs(followed["x"] - x) <= .51 and abs(followed["y"] - y) <= .51
    # Each interior divider must be discernible from the adjacent empty cell fill.
    pixels = Image.open(BytesIO(ghost.screenshot())).convert("RGB")
    w, h = pixels.size
    for x1, y1, dx, dy in [(w // 2, h // 4, 1, 0), (w // 4, h // 2, 0, 1)]:
        fill = pixels.getpixel((x1 + 5 * dx, y1 + 5 * dy))
        line = [pixels.getpixel((x1 + i * dx, y1 + i * dy)) for i in (-1, 0, 1)]
        assert any(max(abs(a - b) for a, b in zip(color, fill)) > 40 for color in line)
    if shots:
        page.screenshot(path=shots / "table-placement.png")
    canvas.press("Escape")
    expect(ghost).to_be_hidden()
    expect(tool).to_have_attribute("aria-pressed", "false")
    # Keyboard activation also uses the pointer already resting on the canvas.
    tool.press("Enter")
    expect(page.locator("#place-table")).to_be_focused()
    page.keyboard.press("Enter")
    expect(ghost).to_be_visible()
    page.locator("#tool-hand").click()
    page.mouse.move(x, y)
    expect(ghost).to_be_hidden()

    tool.click()
    page.locator("#place-table").click()
    page.mouse.move(x, y)
    page.keyboard.down("Control")
    page.mouse.wheel(0, -95)
    page.keyboard.up("Control")
    page.wait_for_function("w=>document.querySelector('#placement-preview').getBoundingClientRect().width>w+10",
                           arg=first["width"])
    page.mouse.down(button="middle")
    x, y = x + 47, y - 23
    page.mouse.move(x, y, steps=4)
    expect(ghost).to_be_hidden()
    page.mouse.up(button="middle")
    expect(ghost).to_be_visible()
    assert export()["document"] == empty
    expect(undo).to_be_disabled()
    expect(redo).to_be_disabled()
    page.mouse.move(x, y)
    expect(ghost).to_be_visible()
    page.wait_for_timeout(450)  # Longer than the workspace save debounce.
    assert page.evaluate("tablePlacementWrites") == 0
    expected = ghost.bounding_box()
    assert abs(expected["x"] - x) < 1 and abs(expected["y"] - y) < 1
    page.mouse.click(x, y)
    expect(ghost).to_be_hidden()
    expect(controls).to_be_visible()
    actual = controls.bounding_box()
    assert all(abs(actual[key] - expected[key]) < .1 for key in expected), (expected, actual)
    objects = list(export()["document"]["objects"].values())
    assert len(objects) == 1 and objects[0]["kind"] == "table"
    assert (objects[0]["width"], objects[0]["height"]) == (308, 88)
    expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
    assert page.evaluate("tablePlacementWrites") > 0
    undo.click()
    expect(undo).to_be_disabled()
    assert export()["document"] == empty


def select_table_layer(page):
    page.locator("#toggle-layers").click()
    page.locator("#layers .layer").click()
    page.locator("#close-layers").click()
    expect(page.locator(".table-controls")).to_be_visible()


def use_quick_format(page):
    # Text formatting moves to the quick bar when the properties panel is closed.
    properties = page.locator("#toggle-mind-properties")
    if properties.get_attribute("aria-expanded") == "true":
        properties.click()
    expect(page.locator("#text-format-bar")).to_have_attribute("data-layout", "table")


def check_compact_format(bar):
    strip = bar.locator(".format-strip")
    expect(bar).to_have_attribute("data-layout", "table")
    assert strip.evaluate("el => el.scrollWidth <= el.clientWidth + 1"), strip.bounding_box()
    assert strip.locator('[data-format-group="size"] button[aria-pressed]').all_text_contents() == ["14", "18", "24"]
    assert strip.locator('[data-format-group="ink"] [data-paint-value]').count() == 3
    expect(strip.locator('[data-format-group="background"],[data-menu="background"],[data-menu="paper"]')).to_have_count(0)
    expect(strip.get_by_role("spinbutton")).to_have_count(0)
    for name in ["粗体", "斜体", "居左", "居中", "居右"]:
        expect(strip.get_by_role("button", name=name, exact=True)).to_be_visible()


def check_dividers(page, canvas, chrome, bar, open_bytes, export, shots):
    values = [["123", "123", "123"], ["123", "123", ""], ["", "", "651321"], ["", "", "123123123"]]
    cells = [[{"text": value} for value in row] for row in values]
    cells[1][1]["style"] = {"background": "#cbe2f7"}
    table = dict(kind="table", id="table-reference", at={"x": 0, "y": 0}, width=324, height=184,
                 rotation=0, cells=cells, style={"background": "#fcf2d8"})
    doc = dict(schemaVersion=6, id="axis-check", theme="paper", objects={table["id"]: table}, order=[table["id"]], assets={})
    open_bytes(json.dumps(doc).encode())
    field = page.get_by_role("textbox", name="表格单元格内容")
    undo, redo = history_buttons(page)

    def near_box(actual, expected):
        assert actual and all(abs(actual[k] - v) <= 1 for k, v in expected.items()), (actual, expected)

    def bands(axis):
        return heights if axis == "row" else widths

    def frame():
        box = chrome.bounding_box()
        return box, box["width"] / sum(widths)

    def point(axis, index):
        box, z = frame()
        right = sum(widths[:index + 1]) if axis == "col" else widths[0] * .42
        bottom = sum(heights[:index + 1]) if axis == "row" else heights[0] * .42
        x, y = round(box["x"] + right * z), round(box["y"] + bottom * z)
        if index == len(bands(axis)) - 1:
            # Include the outside half of the trailing stroke's hit area.
            if axis == "row":
                y += 2
            else:
                x += 2
        return x, y

    def resize(axis, index, change, unselected=False):
        before = export()
        box, zoom = frame()
        x, y = point(axis, index)
        travel = round(change * zoom)
        dx, dy = (travel, 0) if axis == "col" else (0, travel)
        cursor = "row-resize" if axis == "row" else "col-resize"
        if unselected:
            page.mouse.click(box["x"] - 44, box["y"] + box["height"] + 40)
            expect(chrome).to_be_hidden()
        expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
        writes = page.evaluate("tablePlacementWrites")
        page.mouse.move(x, y)
        expect(canvas).to_have_css("cursor", cursor)
        page.mouse.down()
        page.mouse.move(x + dx / 2, y + dy / 2, steps=3)
        key = "height" if axis == "row" else "width"
        page.wait_for_function("""([key, old]) =>
          Math.abs(document.querySelector('.table-controls').getBoundingClientRect()[key] - old) > 2""", arg=[key, box[key]])
        expect(canvas).to_have_css("cursor", cursor)
        near_box(chrome.bounding_box(), {key: box[key] + travel / 2})
        if unselected:
            page.wait_for_timeout(450)
            assert page.evaluate("tablePlacementWrites") == writes
        page.mouse.move(x + dx, y + dy, steps=4)
        page.mouse.up()
        after = export()
        now = after["document"]["objects"][table["id"]]
        bands(axis)[index] += round(travel / zoom)
        assert now["width"] == sum(widths) and now["height"] == sum(heights), (widths, heights, now)
        assert now.get("rowWeights", heights) == heights and now.get("columnWeights", widths) == widths
        assert now["cells"] == cells and now["at"] == table["at"] and now["style"] == table["style"]
        undo.click()
        assert export() == before
        redo.click()
        assert export() == after

    def cell_box(r, c):
        box, z = frame()
        return dict(x=box["x"] + sum(widths[:c]) * z, y=box["y"] + sum(heights[:r]) * z,
                    width=widths[c] * z, height=heights[r] * z)

    def check_cells():
        for r, row in enumerate(values):
            for c, value in enumerate(row):
                want = cell_box(r, c)
                page.mouse.click(want["x"] + want["width"] / 2, want["y"] + want["height"] / 2)
                expect(chrome).to_have_accessible_name(f"表格操作，单元格，第 {r + 1} 行第 {c + 1} 列")
                near_box(chrome.locator(".table-selection").bounding_box(), want)
                canvas.press("F2")
                expect(field).to_have_value(value)
                near_box(page.locator(".table-cell-editor").bounding_box(), want)
                field.press("Escape")

    def check_pixels():
        # Sample the actual painted grid and glyphs, independent of DOM selection and editing overlays.
        for r, c in [(1, 1), (2, 2), (3, 2)]:
            box = cell_box(r, c)
            result = canvas.evaluate("""(canvas, b) => {
              const rect=canvas.getBoundingClientRect(), d=canvas.width/rect.width;
              const read=(x,y,w,h)=>canvas.getContext('2d').getImageData(Math.round(x*d),Math.round(y*d),
                Math.max(1,Math.round(w*d)),Math.max(1,Math.round(h*d))).data;
              const x=b.x-rect.left,y=b.y-rect.top;
              const bg=Array.from(read(x+b.width*.8,y+b.height*.84,1,1)).slice(0,3);
              const ink=read(x+3,y+3,b.width-6,b.height-6);
              let count=0;for(let i=0;i<ink.length;i+=4)if(Math.max(...bg.map((v,j)=>Math.abs(v-ink[i+j])))>60)count++;
              const border=read(x-1,y+b.height*.8,3,1);
              const edge=Array.from({length:border.length/4},(_,i)=>Math.max(...bg.map((v,j)=>Math.abs(v-border[4*i+j]))));
              return {bg,count,edge:Math.max(...edge)};
            }""", box)
            assert result["bg"] == ([203, 226, 247] if (r, c) == (1, 1) else [252, 242, 216]), result
            assert result["count"] > 15 and result["edge"] > 12, (r, c, result)

    widths, heights = [108] * 3, [46] * 4
    select_table_layer(page)
    use_quick_format(page)
    check_compact_format(bar)
    page.locator("#zoom-out").click()
    page.locator("#zoom-out").click()
    zoom_before = frame()[1]
    resize("row", 1, 28, unselected=True)
    resize("col", 1, 52)
    check_cells()
    page.locator("#zoom-in").click()
    page.locator("#zoom-in").click()
    page.wait_for_function("w=>document.querySelector('.table-controls').getBoundingClientRect().width > w",
                           arg=sum(widths) * zoom_before + 1)
    zoom_after = frame()[1]
    resize("row", 3, 20)
    resize("col", 2, -12)
    # A local range cannot resize its owner. Select the table before using the corner.
    chrome.locator(".table-whole").click()
    saved = export()
    box, zoom = frame()
    right, bottom = box["x"] + box["width"], box["y"] + box["height"]
    page.mouse.move(right, bottom)
    expect(canvas).to_have_css("cursor", "nwse-resize")
    page.mouse.down()
    page.mouse.move(right + 36 * zoom, bottom + 18 * zoom, steps=4)
    page.mouse.up()
    scaled = export()["document"]["objects"][table["id"]]
    assert scaled["width"] == sum(widths) + 36 and scaled["height"] == sum(heights) + 18
    assert scaled["rowWeights"] == heights and scaled["columnWeights"] == widths
    undo.click()
    assert export() == saved
    # Cancel returns from preview without replacing the pending redo step.
    x, y = point("col", 1)
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 48, y, steps=3)
    page.keyboard.press("Escape")
    page.mouse.up()
    expect(redo).to_be_enabled()
    assert export() == saved
    # Use the same downloaded project to re-enter through the ordinary file picker.
    open_bytes(json.dumps(saved).encode())
    select_table_layer(page)
    assert export() == saved
    check_cells()
    check_pixels()
    expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
    page.reload()
    expect(page.locator("#layers .layer")).to_have_count(1)
    assert export() == saved
    select_table_layer(page)
    if shots:
        want = cell_box(1, 1)
        page.mouse.click(want["x"] + want["width"] / 2, want["y"] + want["height"] / 2)
        page.screenshot(path=shots / "table-dividers.png")
    print(f"Verified middle and last dividers at {zoom_before:.0%} and {zoom_after:.0%}, live layout, undo/redo and project round trip.")


def check_large_table(page, canvas, chrome, open_bytes, shots):
    cells = [[{"text": f"格{r}-{c}"} for c in range(100)] for r in range(100)]
    table = dict(id="large", kind="table", at={"x": 0, "y": 0}, width=14400, height=4800, rotation=0, cells=cells)
    doc = dict(schemaVersion=6, id="large-board", theme="paper", objects={"large": table}, order=["large"], assets={})
    open_bytes(json.dumps(doc).encode())
    page.locator("#fit").click()
    for _ in range(12):
        page.locator("#zoom-in").click()
    select_table_layer(page)
    page.evaluate(r"""() => {
      window.tableLabels = new Set();
      for (const context of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
        const paint=context.prototype.fillText;
        context.prototype.fillText=function(text,...args) {
          if (/^格\d+-\d+$/.test(text)) tableLabels.add(text);
          return paint.call(this,text,...args);
        };
      }
    }""")
    rect = chrome.bounding_box()
    page.mouse.click(rect["x"] + rect["width"] * .505, rect["y"] + rect["height"] * .505)
    expect(chrome).to_have_accessible_name("表格操作，单元格，第 51 行第 51 列")
    canvas.press("Control+ArrowRight")
    expect(chrome).to_have_accessible_name("表格操作，单元格，第 51 行第 100 列")
    page.wait_for_function("tableLabels.has('格50-99')")
    count = page.evaluate("tableLabels.size")
    assert 0 < count < 1000, count
    for axis in ("row", "col"):
        handle = chrome.locator(f'[data-table-action="{axis}"]')
        expect(handle).to_be_in_viewport()
        handle.click()
        expect(chrome.locator(".table-axis-menu")).to_be_visible()
        page.keyboard.press("Escape")
        expect(canvas).to_be_focused()
        # Row and column menus select their entire bands. Resume at the original cell.
        rect = chrome.bounding_box()
        page.mouse.click(rect["x"] + rect["width"] * .995, rect["y"] + rect["height"] * .505)
        expect(chrome).to_have_accessible_name("表格操作，单元格，第 51 行第 100 列")
    canvas.press("Control+Shift+ArrowDown")
    expect(chrome).to_have_accessible_name("表格操作，单元格区域，第 51 行第 100 列至第 100 行第 100 列")
    canvas.press("Control+ArrowLeft")
    canvas.press("Control+ArrowUp")
    expect(chrome).to_have_accessible_name("表格操作，单元格，第 1 行第 1 列")
    expect(chrome.locator(".table-selection")).to_be_in_viewport(ratio=1)
    if shots:
        page.screenshot(path=shots / "table-large.png")
    print(f"Verified navigation and viewport painting in 10,000 cells ({count} distinct labels during the jump).")


def check(page, context, preview, shots):
    page.set_default_timeout(6000)
    # A unique test origin serves the offline bundle without touching any open editor.
    url = "http://127.0.0.1/table-regression.html"
    context.route(url, lambda route: route.fulfill(path=preview, content_type="text/html; charset=utf-8"))
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    canvas, chrome = page.locator("#canvas"), page.locator(".table-controls")
    bar = page.locator("#text-format-bar")
    field = page.get_by_role("textbox", name="表格单元格内容")
    expect(page.locator("#tool-select")).to_have_attribute("aria-pressed", "true")
    for expanded in page.locator('.panel-toggle[aria-expanded="true"]').all():
        expanded.click()

    def open_bytes(data, name="table-test.mgcanvas"):
        page.locator("#project-picker").set_input_files(
            {"name": name, "mimeType": "application/json", "buffer": data})
        expect(page.locator("#status")).to_contain_text("项目已打开")

    def export():
        with page.expect_download() as pending:
            export_action(page, "project-export").click()
        payload = project_payload(Path(pending.value.path()).read_bytes())
        # Undo restores the board, while the archive records a fresh save and its predecessors.
        count, assets = payload.pop("historyCount"), payload.pop("historyAssets")
        assert count in (1, 2, 3) and assets == 0
        saved_at = payload.pop("savedAt", None)
        assert saved_at is None or saved_at > 0
        return payload

    def tables():
        return [item for item in export()["document"]["objects"].values() if item["kind"] == "table"]

    def position(row=0, col=0, rows=2, cols=2):
        rect = chrome.bounding_box()
        return rect["x"] + (col + .5) * rect["width"] / cols, rect["y"] + (row + .5) * rect["height"] / rows

    def cell(row=0, col=0, rows=2, cols=2):
        page.mouse.click(*position(row, col, rows, cols))

    def action(key):
        chrome.locator(f'[data-table-action="{key}"]').click()

    def format_choice(key, name=None):
        if name:
            bar.locator(f'[data-format-group="{key}"]').get_by_role("button", name=name, exact=True).click()
        else:
            bar.locator(f'button[data-format="{key}"]').click()

    fixture = Path(__file__).resolve().parents[1] / "docs/fixtures/M5X-Flow-Groups.mgcanvas"
    old = json.loads(fixture.read_bytes())
    open_bytes(fixture.read_bytes())
    assert export()["document"] == old["document"]
    empty = dict(schemaVersion=1, id="grid-check", theme="paper", objects={}, order=[], assets={})
    open_bytes(json.dumps(dict(empty, id="table-picker-check")).encode())
    check_table_picker(page, canvas, export, open_bytes, shots)
    open_bytes(json.dumps(empty).encode())
    check_placement(page, canvas, chrome, export, empty, shots)
    check_dividers(page, canvas, chrome, bar, open_bytes, export, shots)
    values = [["任务", "数量", "说明"], ["整理", "10", "分两批\n再复核"], ["登记", "2", ""],
              ["校对", "2", "保留格式"], ["待定", "", ""]]
    cells = [[{"text": value} for value in row] for row in values]
    cells[3][2]["style"] = {"background": "#e2f6ff"}
    sample = dict(kind="table", id="records", at={"x": 0, "y": 0}, width=432, height=240, rotation=0, cells=cells)
    open_bytes(json.dumps(dict(empty, schemaVersion=6, objects={"records": sample}, order=["records"])).encode())
    select_table_layer(page)
    menu = chrome.locator(".table-axis-menu")

    def region(start, end=None):
        action("whole")
        cell(*start, 5, 3)
        if end:
            page.keyboard.down("Shift")
            cell(*end, 5, 3)
            page.keyboard.up("Shift")

    def command(axis, name):
        action(axis)
        menu.get_by_role("button", name=name, exact=True).click()
        expect(menu).to_be_hidden()
        expect(canvas).to_be_focused()
        return tables()[0]

    panel = page.locator("#mind-quick-panel")
    properties = page.locator("#toggle-mind-properties")

    def panel_command(name, whole=False):
        # Desktop axis menus select complete bands. Use properties for cell ranges.
        canvas.press("Alt+F10")
        expect(panel).to_be_visible()
        if whole:
            panel.locator('[data-scope="structure"]').click()
        command_button = panel.get_by_role("button", name=name, exact=True)
        expect(command_button).to_be_visible()
        command_button.click()
        expect(canvas).to_be_focused()
        properties.click()
        return tables()[0]

    def revert():
        canvas.press("Control+z")
        assert tables()[0] == sample

    region((2, 1))
    action("col")
    expect(menu).to_contain_text("按第 2 列排序")
    if shots:
        page.screenshot(path=shots / "table-sort.png")
    page.keyboard.press("Escape")
    expect(canvas).to_be_focused()
    ordered = command("col", "升序 · 保留首行")
    assert ordered["cells"] == [cells[i] for i in [0, 2, 3, 1, 4]]
    revert()
    region((3, 2), (1, 1))
    filled = panel_command("向下填充")
    assert filled["cells"][3][2] == dict(cells[3][2], text=values[1][2])
    assert filled["cells"][2][1]["text"] == "10" and filled["cells"][2][0] == cells[2][0]
    revert()
    region((1, 0), (2, 1))
    moved = command("row", "下移一行")
    assert moved["cells"] == [cells[i] for i in [0, 3, 1, 2, 4]]
    expect(chrome).to_have_accessible_name("表格操作，第 3–4 行")
    revert()
    region((1, 0), (2, 1))
    inserted = command("col", "在右侧插入2列")
    assert len(inserted["cells"][0]) == 5 and inserted["cells"][3][4] == cells[3][2]
    revert()
    region((2, 1), (1, 0))
    assert command("row", "删除所选2行")["cells"] == [cells[i] for i in [0, 3, 4]]
    revert()
    action("whole")
    fitted = panel_command("适应整表内容", whole=True)
    assert fitted["cells"] == cells and fitted["width"] < sample["width"]
    assert fitted["rowWeights"][1] > fitted["rowWeights"][0]
    assert len(set(panel_command("均分行高", whole=True)["rowWeights"])) == 1
    canvas.press("Control+z")
    assert tables()[0] == fitted
    revert()
    region((3, 2))
    assert "style" not in panel_command("恢复整表格式")["cells"][3][2]
    revert()
    print("Verified sorting, multi-band edits, fill, fitting, distribution, clear formatting and single-step undo.")
    open_bytes(json.dumps(empty).encode())
    page.locator("#tool-table").click()
    page.locator("#place-table").click()
    canvas.click(position={"x": 250, "y": 220})
    expect(chrome).to_be_visible()
    expect(bar).to_be_visible()
    assert [[c["text"] for c in r] for r in tables()[0]["cells"]] == [["", ""], ["", ""]]

    initial_table = tables()[0]
    whole_handle = chrome.get_by_role("button", name="选择整表", exact=True)
    expect(whole_handle).to_have_attribute("aria-pressed", "true")
    expect(chrome).to_have_accessible_name("表格操作，整表")
    page.set_viewport_size({"width": 1024, "height": 768})
    check_compact_format(bar)
    page.set_viewport_size({"width": 1280, "height": 820})
    canvas.press("Alt+F10")
    expect(panel.locator(":focus")).to_have_count(1)
    page.keyboard.press("Escape")
    expect(panel).to_be_hidden()
    expect(properties).to_be_focused()
    cell(0, 1)
    page.keyboard.down("Shift")
    cell(0, 0)
    page.keyboard.up("Shift")
    expect(whole_handle).to_have_attribute("aria-pressed", "false")
    expect(chrome).to_have_accessible_name("表格操作，单元格区域，第 1 行第 1 列至第 1 行第 2 列")
    check_compact_format(bar)
    format_choice("ink", "字色 · 红色")
    colored = tables()[0]
    assert [c["style"]["color"] for c in colored["cells"][0]] == ["#be384c"] * 2
    assert colored["cells"][1] == initial_table["cells"][1] and colored.get("style") == initial_table.get("style")
    history_action(page, "undo")
    # Keep the right half of the selected row visible while its focused cell is offscreen.
    original = chrome.bounding_box()
    viewport = canvas.bounding_box()
    pan = round(original["x"] - viewport["x"] + original["width"] * .75)
    page.mouse.move(viewport["x"] + 700, viewport["y"] + 430)
    page.mouse.wheel(pan, 0)
    page.wait_for_function("""() => {const r=document.querySelector('.table-controls').getBoundingClientRect();
      const x=document.querySelector('#canvas').getBoundingClientRect().left;
      return r.left+r.width/2 < x && r.right > x;}""")
    expect(bar).to_be_visible()
    assert bar.bounding_box()["y"] + bar.bounding_box()["height"] < original["y"]
    bar.get_by_role("button", name="更多字号").click()
    size = bar.get_by_role("spinbutton", name="自定义字号")
    size.fill("21")
    size.fill("28")
    expect(size).to_be_focused()
    formatted = tables()[0]
    assert all(c["style"]["fontSize"] == 28 for c in formatted["cells"][0])
    assert formatted["cells"][1] == initial_table["cells"][1] and formatted.get("style") == initial_table.get("style")
    history_action(page, "undo")
    assert tables()[0] == initial_table
    history_action(page, "redo")
    assert tables()[0] == formatted
    history_action(page, "undo")
    page.mouse.move(viewport["x"] + 700, viewport["y"] + 430)
    page.mouse.wheel(-pan, 0)
    page.wait_for_function("x=>Math.abs(document.querySelector('.table-controls').getBoundingClientRect().left-x)<1",
                           arg=original["x"])
    action("whole")
    expect(bar.locator('[data-format-group="background"]')).to_have_count(0)
    format_choice("size", "18 像素")
    expect(bar.locator('[data-menu="size"]')).to_have_text("⋯")
    format_choice("ink","字色 · 蓝色")
    assert tables()[0]["style"]["color"]=="#3567bd"
    history_action(page, "undo")
    bar.get_by_role("button",name="更多字色").click()
    expect(bar.get_by_role("button",name="透明背景")).to_have_count(0)
    control = bar.get_by_role("textbox", name="自定义字色", exact=True)
    control.fill("#734165")
    control.press("Enter")
    defaults=tables()[0]
    assert defaults["style"]=={"color":"#734165","fontSize":18}
    assert defaults["cells"] == initial_table["cells"]
    cell(1, 1)
    expect(chrome).to_have_accessible_name("表格操作，单元格，第 2 行第 2 列")
    check_compact_format(bar)
    format_choice("ink", "自动字色")
    format_choice("size", "14 像素")
    override = tables()[0]
    assert override["cells"][1][1]["style"] == {"color": "auto", "fontSize": 14}
    assert override["style"] == defaults["style"]
    assert override["cells"][0] == defaults["cells"][0] and override["cells"][1][0] == defaults["cells"][1][0]
    action("row")
    page.keyboard.press("Escape")
    expect(chrome).to_have_accessible_name("表格操作，第 2 行")
    cell(1, 1)
    action("col")
    page.keyboard.press("Escape")
    expect(chrome).to_have_accessible_name("表格操作，B 列")
    canvas.press("Escape")
    expect(whole_handle).to_have_attribute("aria-pressed", "true")
    for _ in range(4):
        history_action(page, "undo")
    assert tables()[0] == initial_table
    canvas.press("F2")
    expect(field).to_be_focused()
    field.fill("保留本次编辑")
    format_choice("bold")
    page.keyboard.press("Escape")
    expect(field).to_be_hidden()
    assert tables()[0]["cells"][0][0] == {"text": "保留本次编辑", "style": {"fontWeight": 700}}
    history_action(page, "undo")
    assert tables()[0] == initial_table
    action("whole")

    cell()
    page.keyboard.press("p")
    expect(field).to_have_value("p")
    page.keyboard.press("Escape")
    expect(canvas).to_be_focused()
    canvas.press("F2")
    expect(field).to_have_value("p")
    field.press("Escape")
    driver = context.new_cdp_session(page)
    driver.send("Input.dispatchKeyEvent", {"type": "rawKeyDown", "key": "Process", "windowsVirtualKeyCode": 229})
    expect(field).to_be_focused()
    native_field = field.element_handle()
    field.evaluate("el=>el.addEventListener('compositionend',()=>el.dataset.imeEnded='true',{once:true})")
    driver.send("Input.imeSetComposition", {"text": "项目", "selectionStart": 2, "selectionEnd": 2})
    format_choice("italic")
    expect(field).to_be_focused()
    assert field.evaluate("(el, original) => el === original && el.isConnected", native_field)
    expect(field).to_have_value("项目")
    assert field.get_attribute("data-ime-ended") is None
    page.keyboard.press("Enter")
    expect(field).to_be_visible()
    driver.send("Input.insertText", {"text": "项目计划"})
    expect(field).to_have_value("项目计划")
    # Wait for the editor's candidate-confirmation key suppression window before Tab.
    page.wait_for_timeout(65)
    page.keyboard.press("Tab")
    expect(field).to_have_count(0)
    page.keyboard.press("F2")
    field.fill("第二列")
    field.evaluate("el=>el.setSelectionRange(0,2)")
    format_choice("italic")
    assert field.evaluate("el=>[el.selectionStart,el.selectionEnd,el===document.activeElement]") == [0, 2, True]
    page.keyboard.press("Enter")
    expect(field).to_have_count(0)

    cell()
    bar.get_by_role("button",name="选择字体").click()
    bar.get_by_role("button",name="宋体（中易）",exact=True).click()
    format_choice("size", "24 像素")
    format_choice("bold")
    format_choice("strike")
    format_choice("align", "居中")
    action("whole")
    action("addCol")
    action("addRow")
    table = tables()[0]
    text = lambda grid: [[v["text"] for v in row] for row in grid["cells"]]
    assert text(table) == [["项目计划", "第二列", ""], ["", "", ""], ["", "", ""]]
    style = table["cells"][0][0]["style"]
    assert style == dict(fontFamily="simsun", fontSize=24, fontWeight=700, italic=True, strike=True, align="center"), style
    assert table["cells"][0][1]["style"]["italic"]
    assert table["cells"][1][1].get("style") is None

    # Desktop add controls operate on the whole table. Start the copy range at A1.
    cell(0, 0, 3, 3)
    canvas.focus()
    page.keyboard.down("Shift")
    cell(0, 1, 3, 3)
    page.keyboard.up("Shift")
    page.keyboard.press("Control+c")
    cell(1, 0, 3, 3)
    page.keyboard.press("Control+v")
    duplicated = tables()[0]
    assert text(duplicated)[1][:2] == ["项目计划", "第二列"]
    assert duplicated["cells"][1][0]["style"]["fontFamily"] == "simsun"
    history_action(page, "undo")
    assert tables()[0] == table
    history_action(page, "redo")
    assert tables()[0] == duplicated

    # A native plain-text control represents a spreadsheet offering only TSV.
    external = page.evaluate_handle("""()=>{const el=document.createElement('textarea');
      document.body.append(el);el.focus();return el;}""")
    page.keyboard.press("Control+v")
    page.wait_for_function("([el,expected])=>el.value===expected", arg=[external, "项目计划\t第二列"])
    external.evaluate("(el,value)=>{el.value=value;el.select();}", "编号\t金额\n甲\t120")
    page.keyboard.press("Control+c")
    external.evaluate("el=>el.remove()")
    cell(2, 2, 3, 3)
    page.keyboard.press("Control+v")
    expanded = text(tables()[0])
    assert expanded[2][2:] == ["编号", "金额"] and expanded[3][2:] == ["甲", "120"]
    history_action(page, "undo")
    assert tables()[0] == duplicated

    # A cell can contain a literal string that resembles a whole-object clipboard envelope.
    cell(2, 2, 3, 3)
    page.keyboard.press("F2")
    literal = "MG-CANVAS-CLIPBOARD/单元格原文"
    field.fill(literal)
    page.keyboard.press("Enter")
    page.keyboard.press("Control+c")
    cell(2, 1, 3, 3)
    page.keyboard.press("Control+v")
    assert text(tables()[0])[2][1] == literal
    history_action(page, "undo")
    history_action(page, "undo")
    assert tables()[0] == duplicated

    cell(0, 0, 3, 3)
    page.keyboard.press("Control+x")
    expect(page.locator("#status")).to_contain_text("已剪切单元格")
    assert text(tables()[0])[0][0] == ""
    cell(2, 2, 3, 3)
    page.keyboard.press("Control+v")
    cut = tables()[0]["cells"][2][2]
    assert cut["text"] == "项目计划" and cut["style"]["fontFamily"] == "simsun" and cut["style"]["strike"]
    history_action(page, "undo")
    history_action(page, "undo")
    assert tables()[0] == duplicated
    cell(1, 0, 3, 3)

    action("row")
    menu.get_by_role("button", name="在上方插入行").click()
    assert text(tables()[0])[2][:2] == ["项目计划", "第二列"]
    history_action(page, "undo")
    cell(1, 0, 3, 3)
    action("col")
    menu.get_by_role("button", name="删除此列").click()
    assert len(tables()[0]["cells"][0]) == 2
    history_action(page, "undo")
    assert tables()[0] == duplicated
    action("whole")
    format_choice("align", "居右")
    whole = tables()[0]
    assert whole["style"]["align"] == "right"
    assert all("align" not in c.get("style", {}) for row in whole["cells"] for c in row)

    def drag(start, end):
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(*end, steps=5)
        page.mouse.up()
        page.evaluate("()=>new Promise(requestAnimationFrame)")

    handle = whole_handle.bounding_box()
    start = handle["x"] + handle["width"] / 2, handle["y"] + handle["height"] / 2
    drag(start, (start[0] + 34, start[1] + 19))
    moved = tables()[0]
    assert moved["at"] == {"x": whole["at"]["x"] + 34, "y": whole["at"]["y"] + 19}
    rect = chrome.bounding_box()
    end = rect["x"] + rect["width"], rect["y"] + rect["height"]
    drag(end, (end[0] + 48, end[1] + 27))
    resized = tables()[0]
    assert resized["width"] == moved["width"] + 48 and resized["height"] == moved["height"] + 27
    assert resized["cells"] == whole["cells"]

    # Read painted glyphs and cell fill from the canvas in both themes.
    fills = {}
    for theme in ("dark", "light"):
        set_workspace_theme(page, theme)
        page.evaluate("()=>new Promise(requestAnimationFrame)")
        area = chrome.bounding_box()
        pixels = canvas.evaluate("""(canvas,b)=>{
          const rect=canvas.getBoundingClientRect(), d=canvas.width/rect.width;
          const c=canvas.getContext('2d'),x=Math.ceil((b.x-rect.x+8)*d),y=Math.ceil((b.y-rect.y+8)*d);
          const data=c.getImageData(x,y,Math.floor((b.width/3-16)*d),Math.floor((b.height/3-16)*d)).data;
          const lum=(r,g,b)=>[r,g,b].map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4})
            .reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
          const bg=lum(...data.slice(0,3));let readable=0;
          for(let i=0;i<data.length;i+=4){const ink=lum(data[i],data[i+1],data[i+2]);
            if((Math.max(bg,ink)+.05)/(Math.min(bg,ink)+.05)>=4.5)readable++;}
          return {fill:Array.from(data.slice(0,3)),readable};
        }""", area)
        assert pixels["readable"] > 20, (theme, pixels)
        fills[theme] = pixels["fill"]
        if shots:
            page.screenshot(path=shots / ("table-" + theme + ".png"))
    assert fills["dark"] != fills["light"]

    # Whole object paste uses the normal object fragment with a fresh ID.
    action("whole")
    page.keyboard.press("Control+c")
    page.keyboard.press("Control+v")
    copies = tables()
    assert len(copies) == 2 and copies[0]["id"] != copies[1]["id"] and copies[0]["cells"] == copies[1]["cells"]
    history_action(page, "undo")
    # Persist explicit row and column dimensions through the normal local save slot as well.
    select_table_layer(page)
    rect = chrome.bounding_box()
    for axis in ("row", "col"):
        x = rect["x"] + rect["width"] * (.22 if axis == "row" else 2/3)
        y = rect["y"] + rect["height"] * (2/3 if axis == "row" else .22)
        drag((x, y), (x + (18 if axis == "col" else 0), y + (12 if axis == "row" else 0)))
    saved = export()
    assert saved["document"]["schemaVersion"] == 6
    persisted = next(iter(saved["document"]["objects"].values()))
    assert len(set(persisted["rowWeights"])) > 1 and len(set(persisted["columnWeights"])) > 1
    page.locator("#desktop-file").click()
    page.locator('#desktop-file-center [data-workbench-command="save"]').click()
    page.wait_for_function("""expected=>new Promise(resolve=>{
      const request=indexedDB.open('mg-canvas-previews',1);
      request.onsuccess=()=>{
        const db=request.result,read=db.transaction('boards').objectStore('boards').get('mg-canvas-engine:m1:board:protected-table-v6');
        read.onsuccess=()=>{db.close();resolve(read.result===expected);};
      };
    })""", arg=json.dumps(saved, ensure_ascii=False, separators=(",", ":")))
    open_bytes(fixture.read_bytes())
    page.locator("#desktop-file").click()
    page.locator("#desktop-file-center #open").click()
    expect(page.locator("#layers .layer")).to_have_count(1)
    assert export() == saved
    open_bytes(json.dumps(saved, ensure_ascii=False).encode())
    assert export() == saved
    page.reload()
    expect(page.locator("#layers .layer")).to_have_count(1)
    assert export() == saved
    select_table_layer(page)
    use_quick_format(page)
    cell(0, 0, 3, 3)
    page.keyboard.press("F2")
    field.fill("刷新前的单元格草稿")
    format_choice("underline")
    expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
    page.reload()
    expect(field).to_have_value("刷新前的单元格草稿")
    use_quick_format(page)
    expect(bar.locator('button[data-format="underline"]')).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("Escape")
    recovered = tables()[0]["cells"][0][0]
    assert recovered["text"] == "刷新前的单元格草稿" and recovered["style"]["underline"]
    history_action(page, "undo")
    assert export() == saved

    check_large_table(page, canvas, chrome, open_bytes, shots)
    page.set_viewport_size({"width": 390, "height": 740})
    open_bytes(json.dumps(empty).encode())
    driver.send("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 2})

    def contact(kind, *points):
        driver.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [
            {"x": x, "y": y, "id": i + 1} for i, (x, y) in enumerate(points)]})

    page.locator("#toggle-creation").click()
    page.locator("#tool-table").click()
    expect(page.locator("#table-options")).to_be_in_viewport(ratio=1)
    page.locator("#place-table").click()
    bounds = canvas.bounding_box()
    x, y = bounds["x"] + 46, bounds["y"] + 220
    contact("touchStart", (x, y))
    contact("touchStart", (x, y), (x + 90, y))
    contact("touchMove", (x, y), (x + 104, y + 4))
    contact("touchEnd")
    assert tables() == []
    contact("touchStart", (x, y))
    contact("touchEnd")
    expect(chrome).to_be_visible()
    expect(bar).to_be_visible()
    bar_box = bar.bounding_box()
    assert bar_box["x"] >= 0 and bar_box["x"] + bar_box["width"] <= 391
    pos = position()
    for _ in range(2):
        contact("touchStart", pos)
        contact("touchEnd")
    expect(field).to_be_focused()
    field.fill("触屏单元格")
    page.keyboard.press("Enter")
    assert text(tables()[0])[0][0] == "触屏单元格"
    chrome.locator('[data-table-action="col"]').click()
    expect(menu).to_be_visible()
    box = menu.bounding_box()
    assert box["x"] >= 0 and box["x"] + box["width"] <= 391
    assert box["y"] >= 0 and box["y"] + box["height"] <= 741
    if shots:
        page.screenshot(path=shots / "table-narrow.png")
    menu.get_by_role("button", name="适应列宽", exact=True).click()
    expect(canvas).to_be_focused()
    assert tables()[0]["width"] < 288
    assert not errors, errors
    print("Verified Chromium hover placement, grid lines, cancellation, zoom/pan, zero preview writes, "
          "table-top formatting of whole tables, single cells and partially visible ranges, grid controls, "
          "in-composition formatting, keyboard navigation, native clipboard, "
          "move/resize, glyph contrast in both themes, undo/redo, legacy/v6 save/reopen, draft restoration, "
          "narrow layout and touch/pinch input.", fills)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview", type=Path)
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=str(local_browser(pw.chromium)), headless=True, chromium_sandbox=True,
                                     args=["--disable-background-networking"], timeout=15000)
        try:
            context = professional_context(browser, viewport={"width": 1280, "height": 820}, device_scale_factor=1, accept_downloads=True)
            check(context.new_page(), context, args.preview.resolve(), args.screenshots)
        finally:
            browser.close()
