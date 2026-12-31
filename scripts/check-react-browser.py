"""Open the shipped React editor in an isolated Chrome profile."""

import argparse
import base64
from io import BytesIO
import json
import os
import re
from workspace_browser_controls import check_canvas_targets, export_action, history_action, mind_action, open_mind_layout, professional_context
from pathlib import Path
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET
import zipfile

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_menu_group, open_object_menu, open_object_section, toolbar_action
from project_test_utils import project_payload
from markdown_math_browser import verify_latex_switches, verify_markdown_math
from shared_workspace_browser import verify_shared_workbench
from animated_images_browser import verify_desktop_animation, verify_startup_media, wait_media
from inline_board_browser import verify_inline_board
from context_menu_browser import verify_context_menus
from node_editing_browser import check_node_editing


TEXT_START = "Meta+ArrowUp" if sys.platform == "darwin" else "Control+Home"
TEXT_END = "Meta+ArrowDown" if sys.platform == "darwin" else "Control+End"

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas"

def png_size(data):
    assert data.startswith(b"\x89PNG\r\n\x1a\n") and data[12:16] == b"IHDR"
    return struct.unpack_from(">II", data, 16)


def verify_calendar(context, url):
    page = context.new_page()
    page.set_viewport_size({"width": 1500, "height": 960})
    page.on("dialog", lambda d: d.accept())
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)

    def reopen(data):
        page.locator("#project-picker").set_input_files({
            "name": "calendar.mgcanvas", "mimeType": "application/octet-stream", "buffer": data})
        expect(page.locator("#status")).to_contain_text("项目已打开")

    def current():
        result = page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail:'full', kind:'calendar'})).structuredContent""")
        return result["objects"][0]["object"]

    reopen(json.dumps({"format": "mg-canvas.project", "version": 3, "id": "calendar-qa", "objects": []}).encode())
    page.locator("#table-picker").click()
    page.locator("#tool-calendar").click()
    x, y = 235, 160
    page.mouse.click(x, y)
    expect(page.locator("#mind-quick-panel")).to_be_visible()
    page.locator('[name="calendar-month"]').fill("2024-02")
    page.locator('[name="calendar-week-start"]').select_option("0")
    page.locator('[name="calendar-weekends"]').click()
    page.locator('[name="calendar-accent"]').fill("#507dcf")
    page.mouse.click(1150, 510)
    cal = current()
    assert cal["month"] == "2024-02" and cal["weekStart"] == 0 and not cal["weekends"]
    assert cal["accent"] == "#507dcf"
    # Sunday first, February 29 falls on Thursday in row five.
    day = (x + round(cal["width"] * 4.5 / 7), y + cal["height"] - 56)
    page.mouse.click(*day)
    panel = page.locator("#calendar-editor")
    field = panel.locator("textarea")
    expect(panel.locator("[data-add-note]")).to_be_visible()
    panel.locator('[data-mode="write"]').click()
    expect(field).to_be_focused()
    expect(page.locator("#calendar-edit-day")).to_contain_text("2月29日")
    field.fill("上午评审\n核对名单\n打印桌签")
    field.press("Escape")
    entries = {"2024-02-29": "上午评审\n核对名单\n打印桌签"}
    assert current()["entries"] == entries
    page.keyboard.press("Control+z")
    assert not current()["entries"]
    page.keyboard.press("Control+y")
    page.mouse.click(x + cal["width"] - 20, y + 24)
    assert current()["month"] == "2024-03"
    page.mouse.click(x + cal["width"] - 60, y + 24)
    # A visible strip edits only one note. Clicking a date shows the whole checklist.
    strip = (day[0], y + cal["height"] - 68)
    page.mouse.move(*strip)
    expect(page.locator("#canvas")).to_have_attribute("title", "上午评审")
    page.mouse.click(*strip)
    quick = panel.get_by_role("textbox", name="单条日程")
    expect(quick).to_have_value("上午评审")
    quick.fill("评审新稿")
    quick.press("Enter")
    expect(quick).to_be_focused()
    expect(quick).to_have_value("")
    assert current()["entries"] == {"2024-02-29":"评审新稿\n核对名单\n打印桌签"}
    quick.fill("连续添加")
    quick.press("Enter")
    assert current()["entries"]["2024-02-29"].endswith("\n连续添加")
    panel.locator("[data-undo-note]").click()
    panel.locator("[data-save]").click()
    page.keyboard.press("Control+z")
    assert current()["entries"] == entries
    page.mouse.dblclick(day[0], y + cal["height"] - 14)
    expect(quick).to_be_focused()
    quick.press("Escape")
    panel.locator("[data-save]").click()
    # Dragging a strip must not move the whole calendar, and a cancelled drag must be inert.
    for cancel in (True, False):
        page.mouse.move(*strip)
        page.mouse.down()
        page.mouse.move(strip[0]-120,strip[1], steps=5)
        if cancel:
            page.keyboard.press("Escape")
        page.mouse.up()
        assert current()["at"] == cal["at"]
        if cancel:
            assert current()["entries"] == entries
        else:
            assert current()["entries"] == {"2024-02-28":"上午评审","2024-02-29":"核对名单\n打印桌签"}
            panel.locator("[data-undo-note]").click()
            assert current()["entries"] == entries
            panel.locator("[data-save]").click()
    page.mouse.click(day[0],y + cal["height"] - 94)
    expect(panel.locator(".day-list")).to_be_visible()
    panel.locator('[data-mode="write"]').click()
    expect(field).to_have_value(entries["2024-02-29"])
    field.fill("取消编辑")
    page.locator("#calendar-editor [data-cancel]").click()
    assert current()["entries"] == entries
    page.get_by_role("button", name="编辑日程", exact=True).click()
    expect(field).to_have_value(entries["2024-02-29"])
    panel.locator("[data-next]").click()
    expect(page.locator("#calendar-edit-day")).to_contain_text("3月1日")
    field.fill("已有日程")
    panel.locator("[data-prev]").click()
    field.press(TEXT_START)
    page.keyboard.insert_text("甲" * 4001)
    expect(field).to_have_value(entries["2024-02-29"])
    expect(panel.locator("output")).to_contain_text("已保留原文")
    field.evaluate("""field => {
      field.dispatchEvent(new CompositionEvent('compositionstart', {bubbles:true}));
      field.value += '乙'.repeat(4001);
      field.dispatchEvent(new InputEvent('input', {bubbles:true, isComposing:true}));
      field.dispatchEvent(new KeyboardEvent('keydown', {bubbles:true, key:'Escape', isComposing:true}));
      field.dispatchEvent(new CompositionEvent('compositionend', {bubbles:true}));
    }""")
    expect(field).to_be_focused()
    expect(field).to_have_value(entries["2024-02-29"])
    panel.locator('[data-mode="list"]').click()
    panel.locator('input[type=checkbox]').first.check()
    panel.locator("select").first.select_option("🔵")
    panel.locator(".day-reschedule").first.click()
    expect(panel.locator("[data-save]")).to_be_hidden()
    expect(panel.locator("[data-move]")).to_have_text("移至 3月1日")
    page.mouse.click(day[0]-120,day[1])
    expect(panel.locator("[data-move]")).to_have_text("移至 2月28日")
    panel.locator('[data-offset="1"]').click()
    panel.locator("[data-move]").click()
    panel.locator("[data-save]").click()
    marked = "✓ 🔵 上午评审"
    assert current()["entries"] == {"2024-02-29":"核对名单\n打印桌签","2024-03-01":"已有日程\n" + marked}
    page.keyboard.press("Control+z")
    assert current()["entries"] == {**entries,"2024-03-01":"已有日程"}
    # Open the overflow caption and copy just one line.
    page.mouse.click(day[0], y + cal["height"] - 27)
    expect(panel.locator(".day-list")).to_be_visible()
    panel.locator(".day-reschedule").last.click()
    panel.locator("[data-copy]").click()
    panel.locator('[data-mode="search"]').click()
    panel.locator('input[type=search]').fill("打印")
    expect(panel.locator(".day-results button")).to_have_count(2)
    panel.locator(".day-results button").first.click()
    expect(field).to_have_value(entries["2024-02-29"])
    assert field.evaluate("f=>f.value.slice(f.selectionStart,f.selectionEnd)") == "打印桌签"
    panel.locator('[data-mode="search"]').click()
    expect(panel.locator('input[type=search]')).to_have_value("打印")
    panel.locator(".day-results button").first.click()
    panel.locator("#calendar-edit-day").click()
    panel.locator(".day-jump input").fill("2024-03-01")
    panel.locator("[data-go]").click()
    expect(field).to_have_value("已有日程\n打印桌签")
    field.fill("")
    panel.locator("[data-prev]").click()
    panel.locator("[data-save]").click()
    assert current()["entries"] == entries
    page.mouse.click(day[0],y + cal["height"] - 94)
    panel.locator('[data-mode="write"]').click()
    field.fill("现场复核")
    page.mouse.click(105, 510)
    before = current()
    assert before["entries"] == {"2024-02-29": "现场复核"}
    # The same spot opens the schedule until a date label has been entered.
    label_pos = (x + cal["width"] - 21, y + 200)
    page.mouse.click(*label_pos)
    holiday = panel.get_by_role("textbox", name="日期标注")
    clear_label = panel.locator("[data-reset-holiday]")
    expect(panel.locator("#calendar-holiday")).to_be_hidden()
    panel.locator("[data-label]").click()
    expect(holiday).to_have_value("")
    expect(clear_label).to_be_disabled()
    holiday.fill("新春")
    panel.locator("[data-save]").click()
    assert current()["holidays"] == {"2024-02-10":"新春"}
    page.mouse.click(*label_pos)
    expect(holiday).to_be_focused()
    expect(holiday).to_have_value("新春")
    clear_label.click()
    expect(holiday).to_have_value("")
    expect(clear_label).to_be_disabled()
    panel.locator("[data-save]").click()
    assert "holidays" not in current()
    assert current()["entries"] == before["entries"]
    page.keyboard.press("Control+z")
    assert current()["holidays"] == {"2024-02-10":"新春"}
    updated = page.evaluate("""async id => {
        const baseRevision=(await mgCanvasTools.callTool("canvas_read",{detail:"status"})).structuredContent.revision;
        return (await mgCanvasTools.callTool("canvas_edit",{baseRevision,operationId:"holiday-label",
            operations:[{op:"update",id,fields:{holidays:{"2024-02-29":"纪念日"}}}]})).structuredContent;
    }""", cal["id"])
    assert updated["ok"], updated
    page.mouse.click(*day)
    panel.locator("[data-label]").click()
    expect(holiday).to_have_value("纪念日")
    expect(field).to_have_value("现场复核")
    holiday.fill("取消的名称")
    panel.locator("[data-cancel]").click()
    assert current()["entries"] == before["entries"]
    before = current()
    assert before["holidays"] == {"2024-02-10":"新春","2024-02-29":"纪念日"}
    with page.expect_download() as exported:
        export_action(page, "project-export").click()
    reopen(exported.value.path().read_bytes())
    assert current() == before
    export_action(page, "project-export-png").click()
    dialog = page.get_by_role("dialog", name="导出画板为 PNG")
    dialog.get_by_role("combobox", name="导出倍率").select_option("1")
    with page.expect_download() as png:
        dialog.get_by_role("button", name="导出…").click()
    w, h = png_size(png.value.path().read_bytes())
    assert w >= cal["width"] and h >= cal["height"]
    page.set_viewport_size({"width": 420, "height": 735})
    page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    if not page.locator("#tool-table").is_visible():
        page.locator("#toggle-creation").click()
    page.locator("#tool-table").click()
    page.locator("#tool-calendar").click()
    expect(page.locator("#tool-calendar")).to_have_attribute("aria-pressed", "true")
    page.mouse.click(110, 235)
    page.keyboard.press("F2")
    expect(field).to_be_focused()
    field.fill("尚未确认的日程")
    panel.locator("[data-label]").click()
    holiday.fill("标注草稿")
    expect(page.locator("#status")).to_contain_text("日程草稿已暂存")
    page.reload()
    expect(field).to_have_value("尚未确认的日程")
    expect(holiday).to_have_value("标注草稿")
    assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth")
    field.press(TEXT_END)
    page.keyboard.insert_text("，立即刷新")
    page.reload()
    expect(field).to_have_value("尚未确认的日程，立即刷新")
    expect(holiday).to_have_value("标注草稿")
    panel.locator("[data-cancel]").click()
    page.reload()
    expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
    expect(panel).to_be_hidden()
    assert not errors, errors
    page.close()


def verify_element_notes(context, url):
    page = context.new_page()
    page.set_viewport_size({"width": 1920, "height": 1080})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    topics = [{"id": "root", "text": "交付总览"}, {"id": "fold", "parentId": "root", "text": "复核组",
              "collapsed": True, "branchStructure": {"layout": "grid", "options": {"gridColumns": 6}}}]
    topics += [{"id": f"review-{i}", "parentId": "fold", "text": "复核", "note": f"材料记录 {i:02}"} for i in range(72)]
    project = {"format": "mg-canvas.project", "version": 3, "id": "note-qa", "objects": [
        {"id": "map", "kind": "mindmap", "origin": {"x": 560, "y": 280}, "layout": "right", "topics": topics},
        {"id": "send", "kind": "shape", "at": {"x": 0, "y": 0}, "label": "提交"},
        {"id": "review", "kind": "shape", "at": {"x": 152, "y": 75}, "label": "复核"},
        {"id": "wire", "kind": "connector", "from": "send", "to": "review"},
    ]}

    def reopen(data):
        page.locator("#project-picker").set_input_files({"name": "notes.mgcanvas", "mimeType": "application/octet-stream", "buffer": data})
        expect(page.locator("#status")).to_contain_text("项目已打开")

    def objects():
        return page.evaluate("""async () => Object.fromEntries((await mgCanvasTools.callTool('canvas_read',
            {detail: 'full', ids: ['map', 'send', 'wire']})).structuredContent.objects.map(row => [row.object.id, row.object]))""")

    reopen(json.dumps(project).encode())
    before = objects()
    notes = page.locator("#element-notes")
    inline = page.locator("#viewport #element-note-editor")
    field = inline.get_by_role("textbox", name="备注内容")
    tool = page.locator("#tool-element-notes")
    confirm = inline.get_by_role("button", name="保存备注")
    close = inline.get_by_role("button", name="取消", exact=True)
    more = inline.get_by_role("button", name="更多", exact=True)
    expect(tool).to_be_disabled()
    tool.hover()
    hint = page.locator("#dock-hint")
    expect(hint).to_be_visible()
    expect(hint).to_contain_text("请先单选")
    tool.evaluate("button => button.click()")
    expect(notes).to_be_hidden()
    expect(inline).to_be_hidden()
    send = page.locator('#layers [data-id="send"]')
    wire = page.locator('#layers [data-id="wire"]')
    canvas = page.locator("#canvas")
    camera = page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent.viewport")
    canvas.click(position={"x": camera["offset"]["x"] + before["send"]["width"] * camera["zoom"] / 2,
                           "y": camera["offset"]["y"] + before["send"]["height"] * camera["zoom"] / 2})
    expect(tool).to_be_enabled()
    if not send.is_visible():
        page.locator("#toggle-layers").click()
    wire.click(modifiers=["Shift"])
    expect(tool).to_be_disabled()
    send.click()
    page.locator("#layer-lock").click()
    expect(tool).to_be_disabled()
    page.locator("#layer-unlock").click()
    expect(tool).to_be_enabled()
    tool.hover()
    expect(hint).to_be_visible()
    expect(hint).to_contain_text("在画布上添加备注")
    tool.click()
    expect(hint).to_be_hidden()
    expect(notes).to_be_hidden()
    expect(field).to_be_focused()
    expect(tool).to_have_attribute("aria-expanded", "true")
    expect(page.locator("#flow-help")).to_contain_text("Esc 取消")
    expect(page.locator("#viewport")).to_have_attribute("data-note-style", "margin")
    expect(inline.locator(".element-note-entry > svg")).to_be_hidden()
    assert inline.evaluate("el => getComputedStyle(el).boxShadow === 'none'")
    expect(more).to_have_attribute("aria-expanded", "false")
    expect(inline.locator("#element-note-options")).to_be_hidden()
    assert inline.get_attribute("data-tail") in {"left", "right", "top", "bottom"}
    field.fill("准备复核")
    field.press("Enter")
    page.keyboard.insert_text("第二行")
    expect(field).to_have_value("准备复核\n第二行")
    field.dispatch_event("compositionstart")
    field.press("Escape")
    field.press("Control+Enter")
    expect(field).to_be_focused()
    field.dispatch_event("compositionend")
    wire.click()
    expect(inline).to_be_hidden()
    assert objects()["send"]["note"] == "准备复核\n第二行" and objects()["wire"] == before["wire"]
    page.locator("#desktop-history [data-workbench-command=undo]").click()
    assert objects() == before
    menu = open_object_menu(page, source=send)
    menu.get_by_role("menuitem", name="添加备注…").click()
    expect(field).to_be_focused()
    field.fill("补充凭据\n三天内回传")
    confirm.click()
    expect(inline).to_be_hidden()
    expect(tool).to_have_attribute("data-has-note", "true")
    expect(tool).to_have_accessible_name("在画布上编辑备注")
    page.locator("#layer-lock").click()
    tool.click()
    expect(field).to_have_attribute("readonly", "")
    expect(confirm).to_have_count(0)
    field.press("Escape")
    page.locator("#layer-unlock").click()
    assert objects()["send"] == {**before["send"], "note": "补充凭据\n三天内回传"}
    canvas_notes = page.get_by_role("group", name="画布元素备注")
    short_bubble = canvas_notes.get_by_role("button", name="提交，查看备注 · 补充凭据 三天内回传")
    expect(short_bubble).to_be_visible()
    expect(short_bubble).to_have_text("补充凭据…")
    expect(short_bubble.locator("svg")).to_be_hidden()
    assert short_bubble.evaluate("el => getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)'")
    assert short_bubble.get_attribute("data-tail") in {"left", "right", "top", "bottom"}
    assert short_bubble.evaluate("el => parseFloat(getComputedStyle(el, '::before').width) <= 3")
    peek = canvas_notes.locator(".element-note-peek")
    short_bubble.hover()
    expect(peek).to_have_text("补充凭据\n三天内回传")
    expect(peek.locator("svg")).to_be_hidden()
    assert peek.evaluate("el => getComputedStyle(el).boxShadow === 'none'")
    expect(inline).to_be_hidden()
    assert peek.bounding_box()["width"] <= 204
    peek.hover()
    expect(peek).to_be_visible()
    page.mouse.move(5, 5)
    expect(peek).to_have_count(0)
    assert objects()["send"]["note"] == "补充凭据\n三天内回传"
    short_bubble.click()
    expect(field).to_be_focused()
    expect(peek).to_have_count(0)
    expect(field).to_have_value("补充凭据\n三天内回传")
    expect(short_bubble).to_be_hidden()
    expect(notes).to_be_hidden()
    close.click()
    short_bubble.press("Enter")
    expect(field).to_be_focused()
    field.press("Escape")
    page.locator("#desktop-history [data-workbench-command=undo]").click()
    assert objects()["send"] == before["send"]
    expect(short_bubble).to_have_count(0)
    page.locator("#desktop-history [data-workbench-command=redo]").click()
    assert objects()["send"]["note"] == "补充凭据\n三天内回传"

    open_object_menu(page, source=wire).get_by_role("menuitem", name="添加备注…").click()
    wire_note = "超时走人工审批。请复核发出的通知、提交的文件及各项检查结果，并在下周工作排期前补齐记录。\n" * 5
    wire_note = wire_note.strip()
    field.fill(wire_note)
    field.press("Control+Enter")
    expect(page.locator("#canvas")).to_be_focused()
    assert objects()["wire"] == {**before["wire"], "note": wire_note}
    long_bubble = canvas_notes.get_by_role("button", name="连接线，查看备注", exact=False)
    expect(long_bubble).to_contain_text("…")
    expect(long_bubble).not_to_contain_text("补齐记录")
    short_bubble.click(modifiers=["Control"])
    long_bubble.click(modifiers=["Shift"])
    expect(canvas_notes.locator("[data-selected]")).to_have_count(2)
    short_bubble.click(modifiers=["Control"])
    expect(short_bubble).to_have_attribute("aria-pressed", "false")
    short_bubble.click(modifiers=["Control"])
    expect(canvas_notes.locator("[data-selected]")).to_have_count(2)
    page.keyboard.press("Delete")
    expect(canvas_notes.locator("[data-selected]")).to_have_count(0)
    assert objects() == before
    page.keyboard.press("Control+z")
    assert objects()["send"]["note"] == "补充凭据\n三天内回传"
    assert objects()["wire"]["note"] == wire_note
    long_bubble.hover()
    expect(peek).to_have_text(wire_note)
    assert peek.evaluate("el => el.scrollHeight > el.clientHeight && el.clientHeight <= 150")
    peek.hover()
    page.mouse.wheel(0, 100)
    page.wait_for_function("document.querySelector('.element-note-peek')?.scrollTop > 0")
    peek.click()
    expect(field).to_have_value(wire_note)
    tool.click()
    expect(inline).to_be_hidden()
    expect(tool).to_have_attribute("aria-expanded", "false")
    tool.click()
    field.fill("草稿")
    field.press("Escape")
    expect(inline).to_be_hidden()
    expect(page.locator("#canvas")).to_be_focused()
    expect(notes).to_be_hidden()
    assert objects()["wire"]["note"] == wire_note

    page.set_viewport_size({"width": 360, "height": 640})
    # Wait for the compact dock to move Notes into the toolbox after resize.
    expect(page.locator("#creation-tools #tool-element-notes")).to_be_attached()
    page.locator("#toggle-creation").click()
    tool.click()
    expect(field).to_have_value(wire_note)
    assert inline.evaluate("el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth")
    more.click()
    inline.get_by_role("button", name="全部备注").click()
    search = notes.get_by_role("searchbox", name="搜索备注")
    expect(search).to_be_focused()
    expect(notes.get_by_role("button", name="再显示 14 条")).to_be_visible()
    search.fill("材料记录 71")
    row = notes.get_by_role("listitem")
    expect(row).to_have_count(1)
    row.get_by_role("button").click()
    expect(field).to_have_value("材料记录 71")
    expect(notes).to_be_hidden()
    more.click()
    inline.get_by_role("button", name="全部备注").click()
    expect(search).to_have_value("材料记录 71")
    assert notes.evaluate("el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth")
    row.get_by_role("button").click()
    more.click()
    inline.get_by_role("button", name="定位元素").click()
    expect(inline).to_be_hidden()
    state = page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read', {})).structuredContent""")
    assert state["selection"]["focusedTopic"] == {"mapId": "map", "topicId": "review-71"}
    assert objects()["map"] == before["map"], "Finding a hidden topic should not change its saved layout or folds"

    page.set_viewport_size({"width": 1200, "height": 800})
    expect(canvas_notes.locator("[data-anchor-selected]")).to_have_accessible_name("复核，查看备注 · 材料记录 71")
    menu = open_object_menu(page)
    menu.locator('[data-menu-key="object-actions"]').click()
    page.locator("#arrange-submenu").get_by_role("menuitem", name="查看备注…").click()
    expect(field).to_have_value("材料记录 71")
    close.click()
    page.get_by_role("button", name="大纲", exact=True).click()
    outline = page.locator("#mind-workbench")
    expect(outline.locator('[data-outline-topic="review-71"]')).to_have_attribute("aria-label", "复核 · 有备注")
    outline.locator('[data-outline-topic="review-71"] .mind-outline-note').click()
    expect(field).to_have_value("材料记录 71")
    more.click()
    inline.get_by_role("button", name="删除备注").click()
    expect(inline).to_be_hidden()
    assert "note" not in objects()["map"]["topics"]["review-71"]
    outline.get_by_role("button", name="撤销", exact=True).click()
    outline.locator('[data-outline-topic="review-71"] .mind-outline-note').click()
    expect(field).to_have_value("材料记录 71")
    close.click()
    outline.get_by_role("button", name="脑图", exact=True).click()
    with page.expect_download() as exported:
        export_action(page, "project-export").click()
    saved = exported.value.path().read_bytes()
    reopen(saved)
    reopened = objects()
    assert reopened["map"] == before["map"]
    assert reopened["send"]["note"] == "补充凭据\n三天内回传"
    assert reopened["wire"]["note"] == wire_note

    expect(tool).to_be_disabled()
    menu = open_object_menu(page)
    expect(menu.get_by_role("menuitem", name="复制整张画布为 Markdown")).to_be_visible()
    expect(menu.get_by_role("menuitem", name="画板备注…")).to_have_count(0)
    page.keyboard.press("Escape")
    short_bubble.click()
    page.set_viewport_size({"width": 360, "height": 640})
    more.click()
    inline.get_by_role("button", name="全部备注").click()
    expect(search).to_be_focused()
    search.fill("材料记录")
    expect(notes.get_by_role("listitem")).to_have_count(60)
    notes.get_by_role("checkbox", name="全选结果").check()
    expect(notes.get_by_role("button", name="删除所选备注（72）")).to_be_enabled()
    keep = notes.get_by_role("listitem").filter(has_text="材料记录 00")
    keep.get_by_role("checkbox").uncheck()
    notes.get_by_role("button", name="删除所选备注（71）").click()
    expect(search).to_have_value("材料记录")
    expect(notes.get_by_role("listitem")).to_have_count(1)
    expect(keep).to_be_visible()
    remaining = objects()
    assert remaining["send"] == reopened["send"] and remaining["wire"] == reopened["wire"]
    assert remaining["map"]["topics"] == {
        topic_id: topic if topic_id == "review-0" else {k: v for k, v in topic.items() if k != "note"}
        for topic_id, topic in reopened["map"]["topics"].items()
    }
    notes.get_by_role("button", name="关闭备注").click()
    page.set_viewport_size({"width": 1200, "height": 800})
    page.locator("#desktop-history [data-workbench-command=undo]").click()
    assert objects() == reopened
    # Switching the workspace preference keeps both the note and its position through editing.
    reopen(json.dumps({"format": "mg-canvas.project", "version": 3, "id": "note-styles", "objects": [
        {"id": "send", "kind": "shape", "at": {"x": 0, "y": 0}, "label": "提交", "note": "补充凭据\n三天内回传"}
    ]}).encode())
    for style in ("card", "margin"):
        page.locator("#desktop-settings-open").click()
        choices = page.get_by_role("radiogroup", name="备注样式")
        expect(choices.get_by_role("radio", name="无框旁注")).to_be_checked(checked=style == "card")
        choices.get_by_role("radio", name="悬浮卡片" if style == "card" else "无框旁注").check()
        page.locator("#desktop-settings .settings-close button").click()
        expect(page.locator("#viewport")).to_have_attribute("data-note-style", style)
        assert page.evaluate("localStorage.getItem('mg-canvas:workspace-note-style')") == style
        expect(short_bubble.locator("svg")).to_be_visible(visible=style == "card")
        assert short_bubble.evaluate("el => getComputedStyle(el).boxShadow !== 'none'") == (style == "card")
        start = short_bubble.locator(":scope > span").bounding_box()
        short_bubble.hover()
        expect(peek.locator("svg")).to_be_visible(visible=style == "card")
        expanded = peek.locator("span").bounding_box()
        peek.click()
        expect(field).to_have_value("补充凭据\n三天内回传")
        expect(inline.locator(".element-note-entry > svg")).to_be_visible(visible=style == "card")
        assert inline.evaluate("el => getComputedStyle(el).boxShadow !== 'none'") == (style == "card")
        if style == "card":
            assert inline.bounding_box()["width"] <= 204
        for box in (expanded, field.bounding_box()):
            assert all(abs(box[axis] - start[axis]) < 1.5 for axis in ("x", "y")), (style, start, box)
        field.fill("试写")
        field.press("Escape")
        page.mouse.move(5, 5)
        expect(short_bubble).to_have_text("补充凭据…")
        expect(page.locator("#desktop-history [data-workbench-command=undo]")).to_be_disabled()
    assert not errors, errors
    page.close()


def verify_flow_images(context, url):
    page = context.new_page()
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    canvas = page.locator("#canvas")
    seed = {"format": "mg-canvas.project", "version": 3, "id": "picture-flow-qa", "objects": [
        {"id": "send", "kind": "shape", "at": {"x": 0, "y": 0}, "width": 160, "height": 100, "label": "提交"},
        {"id": "review", "kind": "shape", "at": {"x": 260, "y": 20}, "label": "审核"},
        {"id": "link", "kind": "connector", "from": "send", "to": "review"},
    ]}
    def reopen(data):
        page.locator("#project-picker").set_input_files({"name": "flow.mgcanvas", "mimeType": "application/json", "buffer": data})
        expect(page.locator("#status")).to_contain_text("项目已打开")

    def selection():
        return page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {detail: 'full', ids: ['send', 'link']})).structuredContent.objects.map(row => row.object)""")

    reopen(json.dumps(seed).encode())
    layer = page.locator('#layers [data-id="send"]')
    if not layer.is_visible():
        page.locator("#toggle-layers").click()
    original, link = selection()
    open_object_menu(page, source=layer)
    menu = open_menu_group(page, "文字与图片")
    expect(menu).to_be_visible()
    svg = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 40"><rect width="80" height="40" fill="#d21f57"/></svg>'
    with page.expect_file_chooser() as chooser:
        menu.get_by_role("menuitem", name="添加节点图片…", exact=True).click()
    chooser.value.set_files({"name": "badge.svg", "mimeType": "image/svg+xml", "buffer": svg})
    expect(page.locator("#status")).to_contain_text("节点图片已更新")
    node, attached_link = selection()
    assert node.pop("assetId") and node.pop("imageSettings") == {} and node == original and attached_link == link
    page.wait_for_function("""() => {
      const canvas = document.querySelector('#canvas'), ctx = canvas.getContext('2d');
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i=0; i<data.length; i+=4) if(data[i]===210 && data[i+1]===31 && data[i+2]===87) return true;
      return false;
    }""")
    with page.expect_download() as export:
        export_action(page, "project-export-editable").click()
    saved = export.value.path().read_bytes()
    reopened = json.loads(saved)
    assert base64.b64decode(reopened["assets"][0]["base64"]) == svg
    reopen(saved)
    assert selection()[0].get("assetId")
    layer.click(button="right")
    open_menu_group(page, "文字与图片")
    page.get_by_role("menuitem", name="移除节点图片").click()
    assert selection() == [original, link]
    canvas.press("Control+z")
    assert selection()[0].get("assetId")
    export_action(page, "project-export-png").click()
    dialog = page.get_by_role("dialog", name="导出画板为 PNG")
    dialog.get_by_role("combobox", name="导出倍率").select_option("4")
    with page.expect_download() as export:
        dialog.get_by_role("button", name="导出…").click()
    assert png_size(export.value.path().read_bytes())[0] > 1600
    page.close()


def verify_html_export(browser, url):
    fixture = json.loads((FIXTURE.parent / "M5R-Vector-Paths.mgcanvas").read_bytes())
    doc = fixture["document"]
    shape = doc["objects"]["flow-submit"]
    shape["label"] = "中文 </script><p id=unexpected>"
    hidden = shape | {"id": "hidden", "at": {"x": 9600, "y": 0}, "label": "仅编辑者可见"}
    distant = shape | {"id": "distant", "at": {"x": 1600, "y": 0}}
    doc["objects"].update(hidden=hidden, distant=distant)
    doc["order"] += ["hidden", "distant"]
    topics = doc["objects"]["mind-booking"]["topics"]
    topics["topic-booking"].update(collapsed=True, childIds=["folded"])
    topics["folded"] = {"id": "folded", "text": "折叠内容", "childIds": [], "collapsed": False}

    with professional_context(browser, accept_downloads=True) as workbench, TemporaryDirectory() as temp:
        page = workbench.new_page()
        page.add_init_script("localStorage.setItem('mg-canvas:workspace-theme','dark')")
        page.goto(url)
        page.locator("#project-picker").set_input_files({
            "name": "只读示例.mgcanvas", "mimeType": "application/json",
            "buffer": json.dumps(fixture).encode(),
        })
        expect(page.locator("#status")).to_contain_text("项目已打开")
        page.locator("#desktop-settings-open").click()
        page.locator('[data-settings-page="canvas"]').click()
        choices = page.get_by_role("radiogroup", name="绘图风格")
        expect(choices.get_by_role("radio")).to_have_count(10)
        expect(choices.get_by_role("radio", name="默认")).to_be_checked()
        choices.get_by_role("radio", name="手绘").check()
        expect(page.locator("#theme-dark")).to_be_checked()
        page.keyboard.press("Escape")
        page.locator("#desktop-history [data-workbench-command=undo]").click()
        page.locator("#desktop-settings-open").click()
        page.locator('[data-settings-page="canvas"]').click()
        expect(page.locator("#drawing-theme-paper")).to_be_checked()
        page.keyboard.press("Escape")
        page.locator("#desktop-history [data-workbench-command=redo]").click()
        page.locator("#desktop-settings-open").click()
        page.locator('[data-settings-page="canvas"]').click()
        expect(page.locator("#drawing-theme-sketch")).to_be_checked()
        for style in ["轻线白板", "蓝墨手稿", "黑白印刷", "彩色直角", "柔雾彩色", "钢笔淡彩", "荧光手账", "工程蓝图"]:
            option = choices.get_by_role("radio", name=style)
            option.check()
            expect(option).to_be_checked()
        page.wait_for_function("""() => ['MG Notes', 'MG Draft', 'MG Journal', 'MG Brush', 'MG Script', 'MG Fineline'].every(name =>
            [...document.fonts].some(face => face.family === name && face.status === 'loaded'))""")
        expect(page.locator("#theme-dark")).to_be_checked()
        page.keyboard.press("Escape")
        doc["theme"] = "blueprint"
        with page.expect_download() as result:
            export_action(page, "project-export").click()
        saved = project_payload(result.value.path().read_bytes())
        assert saved["document"] == doc
        layer = page.locator('#layers [data-id="hidden"]')
        if not layer.is_visible():
            page.locator("#toggle-layers").click()
        layer.click(button="right")
        open_menu_group(page, "图层与排列")
        page.get_by_role("menuitem", name="隐藏此层").click()
        with page.expect_download() as result:
            export_action(page, "project-export-html").click()
        assert result.value.suggested_filename == "只读示例.html"
        html = Path(temp) / result.value.suggested_filename
        result.value.save_as(html)
        content = html.read_text(encoding="utf-8")
        assert "仅编辑者可见" not in content and "折叠内容" not in content

        with professional_context(browser, offline=True, has_touch=True, viewport={"width": 1100, "height": 750}) as offline:
            viewer = offline.new_page()
            errors, requests = [], []
            viewer.on("pageerror", lambda error: errors.append(str(error)))
            viewer.on("request", lambda request: requests.append(request.url))
            viewer.goto(html.as_uri())
            navigation = viewer.get_by_role("group", name="画布导航")
            fit = navigation.get_by_role("button", name="适配画布")
            expect(fit).to_be_enabled()
            assert viewer.title() == "只读示例"
            brand = viewer.locator('link[rel="icon"]').evaluate(
                "async link => {const img = new Image(); img.src = link.href; await img.decode(); return img.naturalWidth}")
            assert brand == 128
            expect(viewer.locator("html")).to_have_attribute("data-workspace-theme", "dark")
            expect(viewer.locator("footer, #unexpected, input, textarea, [contenteditable]")).to_have_count(0)
            icon_url = viewer.locator('link[rel="icon"]').get_attribute("href")
            assert icon_url.startswith("blob:")
            assert [url for url in requests if url != icon_url] == [html.as_uri()] and not errors, (requests, errors)
            canvas, scale = viewer.locator("#board"), navigation.locator("#zoom-read")
            frame = lambda: canvas.evaluate("canvas => canvas.toDataURL()")
            full = frame()
            fit_scale = int(scale.inner_text().rstrip("%"))
            assert 0 < fit_scale < 100
            size = canvas.bounding_box()
            assert size == {"x": 0, "y": 0, **viewer.viewport_size}
            controls = navigation.bounding_box()
            assert controls["y"] == 16 and controls["x"] + controls["width"] == size["width"] - 16
            assert navigation.locator("button").evaluate_all("buttons => buttons.map(button => button.id)") == [
                "viewer-wheel", "fit", "zoom-out", "zoom-reset", "zoom-in",
            ]
            doc["order"].remove("hidden")
            # Render directly from the source document at the same fit and device scale.
            reference = page.evaluate("""async ({doc,assets,width,height}) => {
                const {buildScene,groupBounds,fitBounds} = await import('/scene/board.js');
                const {CanvasView} = await import('/renderers/canvas2d/canvas.js');
                const scene = buildScene(doc);
                const canvas = document.createElement('canvas');
                const view = new CanvasView(canvas,{cardPlaceholders:true,overviewDetail:true});
                view.setTheme('dark');
                view.setDrawingTheme(doc.theme);
                view.size(width,height,devicePixelRatio);
                const bitmaps = new Map();
                for (const [id,data] of Object.entries(assets)) {
                    const bytes = Uint8Array.from(atob(data), byte => byte.charCodeAt(0));
                    bitmaps.set(id,await createImageBitmap(new Blob([bytes],{type:doc.assets[id].mime})));
                }
                const camera = fitBounds(groupBounds(scene),width,height);
                view.draw(scene,camera,[],undefined,id=>bitmaps.get(id));
                return canvas.toDataURL();
            }""", {"doc": doc, "assets": fixture["assets"], "width": size["width"], "height": size["height"]})
            assert full == reference, "HTML fit should match the original canvas pixels"

            viewer.get_by_role("button", name="放大", exact=True).click()
            expect(scale).not_to_have_text(f"{fit_scale}%")
            assert frame() != full
            viewer.get_by_role("button", name="缩小", exact=True).click()
            expect(scale).to_have_text(f"{fit_scale}%")
            navigation.get_by_role("button", name="缩放比例，恢复 100%").click()
            expect(scale).to_have_text("100%")
            scale.hover()
            viewer.mouse.wheel(0, -100)
            expect(scale).not_to_have_text("100%")
            assert int(scale.inner_text().rstrip("%")) > 100
            expect(viewer.locator("#viewer-wheel")).to_have_attribute("aria-pressed", "false")
            fit.click()
            expect(scale).to_have_text(f"{fit_scale}%")
            canvas.evaluate("""board => {
                board.dataset.suppressed = '';
                for (const type of ['contextmenu', 'mousedown', 'auxclick']) {
                    board.addEventListener(type, event => {
                        if (event.defaultPrevented) board.dataset.suppressed += type + ' ';
                    });
                }
            }""")
            for button in ("left", "right", "middle"):
                viewer.mouse.move(400, 260)
                viewer.mouse.down(button=button)
                assert canvas.get_attribute("data-panning") == "", button
                viewer.mouse.move(485, 310, steps=5)
                viewer.mouse.up(button=button)
                assert canvas.get_attribute("data-panning") is None, button
                viewer.wait_for_function("before => document.getElementById('board').toDataURL() !== before", arg=full)
                fit.click()
                viewer.wait_for_function("fit => document.getElementById('board').toDataURL() === fit", arg=full)
            assert set(canvas.get_attribute("data-suppressed").split()) == {"contextmenu", "mousedown", "auxclick"}

            viewer.mouse.move(485, 310)
            viewer.mouse.wheel(0, -150)
            viewer.wait_for_function("before => document.getElementById('board').toDataURL() !== before", arg=full)
            expect(scale).to_have_text(f"{fit_scale}%")
            fit.click()
            canvas.evaluate("""el=>el.dispatchEvent(new WheelEvent("wheel",{deltaMode:2,deltaX:1,deltaY:-1,cancelable:true}))""")
            viewer.wait_for_function("before => document.getElementById('board').toDataURL() !== before", arg=full)
            fit.click()
            viewer.locator("#viewer-wheel").click()
            viewer.mouse.move(485, 310)
            viewer.mouse.wheel(0, -150)
            expect(scale).not_to_have_text(f"{fit_scale}%")
            before_pinch = scale.inner_text()
            touch = offline.new_cdp_session(viewer)
            for kind, radius in (("touchStart", 25), ("touchMove", 60), ("touchEnd", 0)):
                points = [{"x": 500 + sign * radius, "y": 320, "id": i}
                          for i, sign in enumerate((-1, 1))] if radius else []
                touch.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
            expect(scale).not_to_have_text(before_pinch)
            canvas.press("0")
            expect(scale).to_have_text(f"{fit_scale}%")
            assert frame() == full
            canvas.dblclick(position={"x": 300, "y": 200})
            canvas.press("Delete")
            assert frame() == full and not errors
    print("Offline HTML export matches the original canvas and supports top-right zoom, touch pinch and all three mouse pan buttons.")


def verify_png_export(context, url):
    page = context.new_page()
    page.goto(url)
    seed = json.loads((FIXTURE.parent / "M5AF-Layer-Search.mgcanvas").read_bytes())
    shape = seed["document"]["objects"]["s-0"]
    shape.update(at={"x": -200, "y": -100}, label="中文细节")
    remote = shape | {"id": "far", "at": {"x": 9748, "y": 6869}, "label": "远处图层"}
    seed["document"].update(objects={"s-0": shape, "far": remote}, order=["s-0", "far"])
    page.locator("#project-picker").set_input_files({
        "name": "高清画板.mgcanvas", "mimeType": "application/json",
        "buffer": json.dumps(seed).encode(),
    })
    expect(page.locator("#status")).to_contain_text("项目已打开")
    dialog = page.get_by_role("dialog", name="导出画板为 PNG")
    scale = dialog.get_by_role("combobox", name="导出倍率")
    submit = dialog.get_by_role("button", name="导出…")

    def open_export():
        export_action(page, "project-export-png").click()
        expect(scale).to_be_focused()

    open_export()
    scale.select_option("4")
    expect(dialog.locator("#png-export-size")).to_have_text("40424 × 28276 像素")
    expect(submit).to_be_enabled()
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()

    open_export()
    expect(scale).to_have_value("1")
    expect(dialog.locator("#png-export-size")).to_have_text("10106 × 7069 像素")
    with page.expect_download() as result:
        submit.click()
    expect(dialog).to_be_hidden()
    assert png_size(result.value.path().read_bytes()) == (10106, 7069)

    layer = page.locator('#layers [data-id="far"]')
    if not layer.is_visible():
        page.locator("#toggle-layers").click()
    layer.click(button="right")
    open_menu_group(page, "图层与排列")
    page.get_by_role("menuitem", name="隐藏此层").click()
    page.locator("#canvas").focus()
    page.locator("#zoom-in").click()

    images = []
    for factor in (1, 4):
        open_export()
        expect(scale).to_have_value("1")
        scale.select_option(str(factor))
        expect(dialog.locator("#png-export-size")).to_have_text(f"{158 * factor} × {100 * factor} 像素")
        with page.expect_download() as result:
            submit.click()
        expect(dialog).to_be_hidden()
        assert result.value.suggested_filename == "高清画板.png"
        data = result.value.path().read_bytes()
        assert png_size(data) == (158 * factor, 100 * factor)
        images.append(base64.b64encode(data).decode("ascii"))

    # A 4x export has freshly rasterized glyph edges inside the shape.
    ink, changed = page.evaluate("""async ([small, large]) => {
        const decode = data => createImageBitmap(new Blob(
            [Uint8Array.from(atob(data), c => c.charCodeAt(0))], {type:'image/png'}));
        const [one, four] = await Promise.all([decode(small),decode(large)]);
        const c = new OffscreenCanvas(four.width,four.height).getContext('2d');
        const crop = () => c.getImageData(46*4,38*4,66*4,24*4).data;
        c.drawImage(four,0,0);
        const actual = crop();
        c.drawImage(one,0,0,four.width,four.height);
        const stretched = crop();
        let ink = 0, changed = 0;
        for (let i=0;i<actual.length;i+=4) {
            if (actual[i]<110) ink++;
            if (Math.abs(actual[i]-stretched[i])>24) changed++;
        }
        return [ink,changed];
    }""", images)
    assert ink > 500 and changed > 150, (ink, changed)
    page.close()


def verify_canvas_focus(page):
    canvas = page.locator("#canvas")
    canvas.press("h")
    expect(canvas).to_be_focused()
    expect(canvas).to_have_css("outline-style", "none")
    expect(page.locator("#tool-hand")).to_have_attribute("aria-pressed", "true")
    canvas.press("v")
    expect(page.locator("#tool-select")).to_have_attribute("aria-pressed", "true")


def verify_canvas_zoom(page):
    canvas, bar = page.locator("#canvas"), page.locator("#canvas-navigation")
    smaller, ratio, larger = (bar.locator("#zoom-" + key) for key in ("out", "reset", "in"))
    ratio.click()
    expect(canvas).to_be_focused()
    expect(ratio).to_have_text("100%")
    box = bar.bounding_box()
    assert box["width"] == 177 and box["height"] == 38, box
    larger.click()
    expect(canvas).to_be_focused()
    page.keyboard.press("Control+0")
    expect(ratio).to_have_text("100%")
    smaller.press("Enter")
    expect(ratio).to_have_text("80%")
    expect(smaller).to_be_focused()
    page.keyboard.press("Control+=")
    expect(ratio).to_have_text("100%")
    page.keyboard.press("Escape")
    expect(canvas).to_be_focused()
    for button, limit in ((larger, "1600%"), (smaller, "5%")):
        button.evaluate("el => {for(let i=0;i<16;i++) el.click()}")
        expect(ratio).to_have_text(limit)
        expect(button).to_be_disabled()
        assert bar.bounding_box() == box
        ratio.click()
        expect(ratio).to_have_text("100%")
        expect(button).to_be_enabled()


def verify_fullscreen(page, native=False):
    canvas, button = page.locator("#canvas"), page.locator("#fullscreen")
    zoom, keys = page.locator("#zoom-read"), page.locator("#shortcut-settings")
    expect(button).to_have_attribute("aria-label", "进入全屏")
    expect(button).to_have_attribute("aria-keyshortcuts", "F11")
    canvas.press("Control+0")
    canvas.press("Control+=")
    expect(zoom).to_have_text("125%")
    canvas.dispatch_event("keydown", {"key": "F11", "isComposing": True})
    expect(button).to_have_attribute("aria-pressed", "false")
    canvas.press("F11")
    expect(button).to_have_attribute("aria-label", "退出全屏")
    canvas.dispatch_event("keydown", {"key": "F11", "repeat": True})
    expect(button).to_have_attribute("aria-pressed", "true")
    expect(zoom).to_have_text("125%")
    expect(page.locator("#main-tools")).to_be_visible()
    if native:
        expect(page.locator(".desktop-window-controls")).to_be_hidden()
        assert page.evaluate("desktopTestFiles.fullscreen && !desktopTestFiles.maximized")
        page.evaluate("() => {desktopTestFiles.fullscreen=false; window.dispatchEvent(new Event('resize'))}")
    else:
        assert page.evaluate("document.fullscreenElement === document.documentElement")
        page.evaluate("document.exitFullscreen()")
    expect(button).to_have_attribute("aria-pressed", "false")
    expect(toolbar_action(page, "#fullscreen")).to_have_accessible_name("进入全屏")
    button.click()
    expect(button).to_have_attribute("aria-pressed", "true")
    expect(canvas).to_be_focused()
    canvas.press("Escape")
    expect(button).to_have_attribute("aria-pressed", "false")
    canvas.press("Control+-")
    expect(zoom).to_have_text("100%")
    canvas.press("Control+/")
    expect(keys.get_by_role("searchbox")).to_be_focused()
    page.keyboard.press("F11")
    expect(button).to_have_attribute("aria-pressed", "false")
    keys.get_by_role("searchbox").fill("全屏")
    row = keys.locator('[data-action="fullscreen"]')
    row.locator(".shortcut-key").click()
    page.keyboard.press("F8")
    expect(button).to_have_attribute("title", "进入全屏（F8）")
    page.keyboard.press("Escape")
    expect(canvas).to_be_focused()
    # Focus returns before the dialog close event releases its shortcut handler.
    expect(keys).to_have_count(0)
    canvas.press("F8")
    expect(button).to_have_attribute("aria-pressed", "true")
    expect(toolbar_action(page, "#fullscreen")).to_have_accessible_name("退出全屏")
    button.click()
    expect(button).to_have_attribute("aria-pressed", "false")
    canvas.press("Control+/")
    row.get_by_role("button", name="恢复切换全屏默认快捷键").click()
    page.keyboard.press("Escape")
    expect(button).to_have_attribute("aria-keyshortcuts", "F11")
    expect(canvas).to_be_focused()
    canvas.press("0")


def verify_zen(page, native=False):
    canvas, enter = page.locator("#canvas"), page.locator("#zen-mode")
    bar, menu = page.locator("#zen-toolbar"), page.locator("#zen-tools")
    exit_zen = bar.get_by_role("button", name="退出禅模式")
    fullscreen = page.locator("#fullscreen")
    window = page.viewport_size
    expect(enter).to_have_attribute("aria-keyshortcuts", "Shift+F11")
    canvas.dispatch_event("keydown", {"key": "F11", "shiftKey": True, "isComposing": True})
    expect(bar).to_be_hidden()
    if native:
        page.locator("#desktop-announcement-toggle").click()
        expect(page.locator("#desktop-announcement")).to_be_visible()
    else:
        page.locator("#toggle-layers").click()
        expect(page.locator("#layers-panel")).to_be_visible()
    canvas.press("Control+0")
    canvas.press("Control+=")
    canvas.press("Shift+F11")
    expect(bar).to_be_visible()
    expect(canvas).to_be_focused()
    expect(page.locator("#zoom-read")).to_have_text("125%")
    for selector in (".header", ".desktop-toolbar", "#desktop-announcement", "#layers-panel", "#main-tools",
                     "#canvas-controls", "#desktop-history", "#desktop-theme-toggle", "#frame-meter", "#flow-help"):
        expect(page.locator(selector)).to_be_hidden()
    assert bar.bounding_box()["height"] == 37
    expect(bar.get_by_role("button")).to_have_count(6 if native else 5)
    canvas.dispatch_event("keydown", {"key": "F11", "shiftKey": True, "repeat": True})
    expect(bar).to_be_visible()
    canvas.press("F11")
    expect(fullscreen).to_have_attribute("aria-pressed", "true")
    exit_zen.click()
    expect(fullscreen).to_have_attribute("aria-pressed", "true")
    if native:
        expect(page.locator("#desktop-announcement")).to_be_hidden()
    else:
        expect(page.locator("#layers-panel")).to_be_visible()
        page.locator("#toggle-layers").click()
    toolbar_action(page, "#zen-mode").click()
    canvas.press("Escape")
    expect(fullscreen).to_have_attribute("aria-pressed", "false")
    expect(bar).to_be_visible()
    page.set_viewport_size({"width": 320, "height": 400})
    expect(bar.get_by_role("button")).to_have_count(4 if native else 3)
    if native:
        expect(bar.get_by_role("button", name="设置", exact=True)).to_be_visible()
    # Dismiss in the same turn, before Chrome dispatches the popover toggle
    # event and focus moves from the trigger to the active tool.
    page.locator("#zen-tool-picker").evaluate("""picker=>{
        picker.focus();picker.click();
        if(!document.querySelector('#zen-tools').getClientRects().length)throw Error('Menu did not open');
        picker.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));
    }""")
    expect(menu).to_be_hidden()
    expect(bar).to_be_visible()
    expect(canvas).to_be_focused()
    page.locator("#zen-tool-picker").click()
    for name in ("选择", "平移", "文字", "撤销", "重做", "保存"):
        expect(menu.get_by_role("button", name=name, exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    expect(menu).to_be_hidden()
    expect(bar).to_be_visible()
    expect(canvas).to_be_focused()
    page.set_viewport_size(window)
    canvas.press("Escape")
    expect(page.locator("#desktop-more:visible, #zen-mode:visible")).to_be_visible()
    expect(page.locator("#zoom-read")).to_have_text("125%")
    canvas.press("0")


def verify_shape_default(page):
    tool = page.locator("#tool-shapes")
    palette = page.locator("#shape-palette")
    tool.click()
    expect(palette).to_be_visible()
    expect(page.locator("#shape-process")).to_have_attribute("aria-pressed", "true")
    page.locator("#canvas").click(position={"x": 510, "y": 250})
    expect(palette).to_be_hidden()
    placed, = page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
        {scope: 'selection', detail: 'full'})).structuredContent.objects""")
    assert placed["object"]["shape"] == "rect"
    history_action(page, "undo")
    tool.click()
    page.locator("#shape-decision").click()
    expect(page.locator("#shape-decision")).to_have_attribute("aria-pressed", "true")
    tool.click()
    expect(palette).to_be_hidden()
    expect(page.locator("#tool-select")).to_have_attribute("aria-pressed", "true")


def verify_right_pan(page):
    seed = {"format": "mg-canvas.project", "version": 3, "id": "right-pan-qa", "objects": [
        {"id": "node", "kind": "shape", "at": {"x": 0, "y": 0}, "width": 160, "height": 100, "label": "流程"},
        {"id": "peer", "kind": "shape", "at": {"x": 240, "y": 0}, "width": 160, "height": 100, "label": "下一步"},
    ]}
    page.locator("#project-picker").set_input_files({
        "name": "right-pan.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(seed).encode(),
    })
    expect(page.locator("#status")).to_contain_text("项目已打开")
    canvas = page.locator("#canvas")
    menu = page.locator("#arrange-menu")
    bounds = canvas.bounding_box()

    def read():
        return page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent")

    tool = page.locator("#tool-table")
    tool.click()
    page.locator("#place-table").click()
    expect(tool).to_have_attribute("aria-pressed", "true")
    before = read()
    camera = before["viewport"]
    x = round(bounds["x"] + camera["offset"]["x"] + 80 * camera["zoom"])
    y = round(bounds["y"] + camera["offset"]["y"] + 50 * camera["zoom"])
    page.mouse.move(x, y)
    canvas.evaluate("""el => el.addEventListener('pointerdown', event => {
        el.dispatchEvent(new PointerEvent('contextmenu', {pointerId: event.pointerId,
            pointerType: event.pointerType, button: 2, clientX: event.clientX, clientY: event.clientY,
            bubbles: true, cancelable: true}));
    }, {once: true})""")
    page.mouse.down(button="right")
    expect(menu).to_be_hidden()
    page.mouse.move(x + 44, y - 28)
    drag = read()
    assert drag["viewport"]["offset"] == {"x": camera["offset"]["x"] + 44, "y": camera["offset"]["y"] - 28}
    page.mouse.move(x, y)
    page.mouse.up(button="right")
    expect(menu).to_be_hidden()
    assert read()["viewport"] == camera

    page.mouse.down(button="right")
    page.mouse.move(x + 60, y + 38)
    page.mouse.up(button="right")
    expect(menu).to_be_hidden()
    expect(tool).to_have_attribute("aria-pressed", "true")
    after = read()
    assert after["viewport"]["offset"] == {"x": camera["offset"]["x"] + 60, "y": camera["offset"]["y"] + 38}
    for key in ("selection", "revision", "objects"):
        assert after[key] == before[key]

    # On release, contextmenu can hit the newly opened menu instead of the canvas.
    def check_native_menu_blocked(item):
        assert item.evaluate("""el => !el.dispatchEvent(new PointerEvent('contextmenu', {
            pointerType: 'mouse', button: 2, bubbles: true, cancelable: true
        }))""")

    canvas.press("v")
    page.mouse.click(x + 60, y + 38, button="right")
    layers = menu.get_by_role("menuitem", name="图层与排列", exact=True)
    check_native_menu_blocked(layers)
    layers.focus()
    page.keyboard.press("ArrowRight")
    submenu = page.locator("#arrange-submenu")
    top = submenu.get_by_role("menuitem", name="置于顶层")
    expect(top).to_be_visible()
    check_native_menu_blocked(top)
    expect(submenu.get_by_role("menuitem", name="置于底层")).to_have_count(1)
    expect(menu).to_be_visible()
    page.keyboard.press("Escape")
    expect(layers).to_be_focused()
    open_menu_group(page, "文字与图片")
    expect(submenu.get_by_role("menuitem", name="返回", exact=True)).to_be_hidden()
    expect(submenu.get_by_role("menuitem", name="删除节点")).to_have_count(0)
    expect(menu.get_by_role("menuitem").last).to_have_accessible_name("删除节点")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    expect(menu).to_be_hidden()

    # Selecting a node can open the desktop inspector and change the usable bounds.
    after = read()
    blank = (round(bounds["x"] + bounds["width"] / 4), round(bounds["y"] + bounds["height"] / 4))
    page.mouse.move(*blank)
    page.mouse.down(button="right")
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    page.mouse.move(blank[0] + 20, blank[1])
    page.mouse.up(button="right")
    expect(menu).to_be_hidden()
    assert read()["viewport"] == after["viewport"]

    page.mouse.move(*blank)
    page.mouse.down(button="right")
    expect(menu).to_be_hidden()
    page.mouse.move(blank[0] + 1, blank[1])
    page.mouse.up(button="right")
    expect(open_menu_group(page, "在此添加").get_by_role("menuitem", name="添加流程节点")).to_be_visible()
    assert read()["viewport"] == after["viewport"]
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")


def verify_sticky_links(page, native=False):
    # Exercise real pointer events without touching the system clipboard or opening a browser.
    page.evaluate("""() => {
        const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard'), open = window.open;
        window.linkTest = {copies: [], tabs: [], restore() {
            window.open = open;
            if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
            else delete navigator.clipboard;
        }};
        Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{
            writeText: async text => { linkTest.copies.push(text); }
        }});
        window.open = (...args) => linkTest.tabs.push(args);
    }""")
    canvas = page.locator("#canvas")
    field = page.get_by_role("textbox", name="便签内容", exact=True)
    link = "www.example.org/long-path/abcdefghijklmnopqrstuvwxyz?q=2#part"
    canvas.press("t")
    canvas.click(position={"x": 510, "y": 250})
    expect(field).to_be_focused()
    field.fill(link + "。")
    box = field.bounding_box()
    x, y = box["x"] + 14, box["y"] + 12
    field.press("Escape")
    expect(canvas).to_be_focused()
    page.mouse.move(x, y)
    expect(canvas).to_have_css("cursor", "pointer")
    assert link in canvas.get_attribute("title")
    page.mouse.click(x, y)
    assert page.evaluate("linkTest.copies") == [link]
    assert page.evaluate("linkTest.tabs") == []
    if native:
        assert not page.evaluate("desktopTestFiles.stickyLinks")
    page.keyboard.down("Control")
    page.mouse.click(x, y)
    page.keyboard.up("Control")
    assert page.evaluate("linkTest.copies") == [link]
    href = "https://" + link
    if native:
        assert page.evaluate("desktopTestFiles.stickyLinks") == [{"url": href}]
        assert page.evaluate("linkTest.tabs") == []
    else:
        assert page.evaluate("linkTest.tabs") == [[href, "_blank", "noopener,noreferrer"]]
    canvas.press("F2")
    expect(field).to_have_value(link + "。")
    field.click(position={"x": 12, "y": 8}, modifiers=["Control"])
    field.press("Escape")
    page.mouse.move(x, y)
    if native:
        page.keyboard.down("Control")
    page.mouse.down()
    page.mouse.move(x + 64, y + 42, steps=6)
    page.mouse.up()
    if native:
        page.keyboard.up("Control")
    assert page.evaluate("linkTest.copies") == [link]
    assert page.evaluate("linkTest.tabs.length") == int(not native)
    if native:
        assert page.evaluate("desktopTestFiles.stickyLinks") == [{"url": href}]
    canvas.press("Control+z")
    canvas.press("Control+z")
    page.evaluate("linkTest.restore()")


def verify_card_edges(page):
    canvas, frame = page.locator("#canvas"), page.locator('.card-editor[data-kind="sticky"]')
    field = page.get_by_role("textbox", name="便签内容", exact=True)
    text = "确认会议室时间，通知参会人\n发送日程"
    canvas.press("t")
    # Start in the bottom gutter between the history buttons and the drawing tools.
    x = 174 if page.locator("#desktop-history").count() else 108
    canvas.click(position={"x": x, "y": canvas.bounding_box()["height"] - 35})
    expect(field).to_be_focused()
    field.fill(text)
    assert frame.evaluate("e => e.offsetWidth === 220 && e.offsetHeight === 198")
    assert field.evaluate("e => e.scrollHeight <= e.clientHeight + 1 && e.scrollTop === 0")
    paper = frame.bounding_box()
    assert paper["y"] + paper["height"] <= page.locator("#main-tools").bounding_box()["y"]
    field.press("Escape")
    # The second click can land on a resize grip. Another double click in the padding
    # must still route keyboard input to the note, even after selecting all text.
    for u, v in ((.5, 1), (1, 1)):
        page.mouse.dblclick(paper["x"] + paper["width"] * u - 1, paper["y"] + paper["height"] * v - 1)
        expect(field).to_be_focused()
        field.press("Control+a")
        frame.dblclick(position={"x": 3, "y": paper["height"] - 4})
        expect(field).to_be_focused()
        page.keyboard.insert_text("完成")
        expect(field).to_have_value(text + "完成")
        field.press("Control+z")
        expect(field).to_have_value(text)
        field.press(TEXT_START)
        field.press("ArrowRight")
        page.keyboard.insert_text("新")
        field.press("Control+z")
        assert field.evaluate("e=>e.selectionStart===1 && e.selectionEnd===1")
        field.press("Escape")
    canvas.press("Control+z")

    page.locator("#tool-document").click()
    view = canvas.bounding_box()
    canvas.click(position={"x": view["width"] - 135, "y": view["height"] - 104})
    rich = page.locator(".markdown-field")
    doc = page.locator('.card-editor[data-kind="markdown"]')
    expect(rich).to_be_focused()
    page.keyboard.insert_text("会议记录")
    assert doc.evaluate("e=>e.offsetWidth===462 && e.offsetHeight===242")
    paper = doc.bounding_box()
    assert paper["x"] + paper["width"] <= view["x"] + view["width"]
    assert paper["y"] + paper["height"] <= page.locator("#main-tools").bounding_box()["y"]
    rich.press("Escape")
    page.mouse.dblclick(paper["x"]+paper["width"]-1, paper["y"]+paper["height"]-1)
    expect(rich).to_be_focused()
    doc.dblclick(position={"x": 4, "y": paper["height"] - 5})
    expect(rich).to_be_focused()
    page.keyboard.insert_text("完成")
    expect(rich).to_have_text("会议记录完成")
    rich.press("Control+z")
    expect(rich).to_have_text("会议记录")
    rich.press("Escape")
    canvas.press("Control+z")


def verify_sticky_placement(page):
    canvas, ghost = page.locator("#canvas"), page.locator("#placement-preview")
    field = page.get_by_role("textbox", name="便签内容", exact=True)
    def read():
        return page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {scope:'selection',detail:'full'})).structuredContent""")

    initial = read()["board"]["objectCount"]
    origin = canvas.bounding_box()
    a, b = (origin["x"] + 325, origin["y"] + 158), (origin["x"] + 648, origin["y"] + 332)
    for reverse in (False, True):
        if reverse:
            page.locator("#tool-sticky").click()
            page.locator("#paper-transparent").click()
        else:
            canvas.press("t")
            expect(page.locator("#paper-f9e7a6")).to_be_checked()
        start, end = (b, a) if reverse else (a, b)
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(*end, steps=5)
        expect(ghost).to_be_visible()
        preview = ghost.bounding_box()
        assert read()["board"]["objectCount"] == initial
        page.mouse.up()
        expect(field).to_be_focused()
        field.fill("指定大小")
        field.press("Escape")
        result = read()
        item, view = result["objects"][0]["object"], result["viewport"]
        assert item["label"] == "指定大小" and item["fill"] == ("transparent" if reverse else "#f9e7a6")
        for axis, size, i in (("x","width",0), ("y","height",1)):
            assert abs(preview[axis] - a[i]) <= view["zoom"] + 1
            assert abs(preview[size] - (b[i] - a[i])) <= view["zoom"] + 1
            assert abs(preview[axis] - origin[axis] - view["offset"][axis] - item["at"][axis]*view["zoom"]) < 1
            assert abs(preview[size] - item[size]*view["zoom"]) < 1
        canvas.press("Control+z")
        assert read()["board"]["objectCount"] == initial

    canvas.press("t")
    expect(page.locator("#paper-f9e7a6")).to_be_checked()
    page.mouse.move(*a)
    page.mouse.down()
    page.mouse.move(*b, steps=3)
    page.keyboard.press("Escape")
    page.mouse.up()
    expect(ghost).to_be_hidden()
    assert read()["board"]["objectCount"] == initial
    page.locator("#tool-sticky").click()
    page.mouse.click(*a)
    expect(field).to_be_focused()
    assert read()["board"]["objectCount"] == initial
    field.fill("默认大小")
    item = read()["objects"][0]["object"]
    assert (item["fill"], item["width"], item["height"]) == ("#f9e7a6", 220, 198)
    field.press("Escape")
    canvas.press("Control+z")
    assert read()["board"]["objectCount"] == initial


def verify_dock_layouts(page):
    dock = page.locator("#main-tools")
    opener = dock.locator("#customize-dock")
    dialog = page.locator("#dock-settings")
    preview = dialog.locator(".dock-preview button[data-tool]")
    image = dialog.locator(".dock-preview button[data-tool=image]")
    document = dialog.locator(".dock-preview button[data-tool=document]")
    personal = dialog.locator("[data-library=personal]")
    layout = dialog.locator('[data-layout="图片速记"]')
    apply = dialog.get_by_role("button", name="应用", exact=True)
    tools = dock.locator("#creation-tools button[id^=tool-]:visible > span")
    original = dock.locator("#table-picker, #tool-interactions").element_handles()
    assert len(original) == 2

    def move_to(target):
        box = target.bounding_box()
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)

    def image_at(index):
        expect(preview.nth(index)).to_have_attribute("data-tool", "image")

    opener.click()
    dialog.locator("[data-dock-tab=layouts]").click()
    dialog.locator("[data-preset=notes]").click()
    image_at(4)
    for cancel in (True, False):
        move_to(image)
        page.mouse.down()
        move_to(document)
        expect(document).to_have_attribute("data-drop", "before")
        if cancel:
            move_to(dialog.locator("#dock-title"))
        page.mouse.up()
        image_at(4 if cancel else 0)
    for key, index in (("Control+z", 4), ("Control+Shift+z", 0), ("End", 4),
                       ("ArrowLeft", 3), ("ArrowRight", 4), ("Home", 0)):
        image.press(key)
        image_at(index)

    dialog.locator("[data-dock-tab=layouts]").click()
    dialog.locator("[data-save-layout]").click()
    name = dialog.locator('input[aria-label="方案名称"]')
    name.fill("  图片速记  ")
    name.dispatch_event("keydown", {"key": "Enter", "keyCode": 229, "isComposing": True})
    expect(name).to_be_visible()
    name.press("Enter")
    expect(layout).to_be_visible()
    dialog.locator("[data-dock-tab=layouts]").click()
    dialog.locator("[data-save-layout]").click()
    name.fill("图片速记")
    expect(dialog.get_by_role("alert")).to_be_visible()
    expect(dialog.get_by_role("button", name="保存", exact=True)).to_be_disabled()
    name.press("Escape")
    expect(layout).to_be_visible()
    apply.click()
    ordered = ["图片", "文档", "便签", "工具箱", "手写"]
    expect(tools).to_have_text(ordered)
    assert all(button.evaluate("el => el.isConnected") for button in original)
    page.reload()
    expect(tools).to_have_text(ordered)

    opener.click()
    dialog.locator("[data-dock-tab=layouts]").click()
    dialog.locator("[data-preset=flow]").click()
    expect(dialog.locator("[data-option=shapes]")).to_be_checked()
    dialog.locator("[data-dock-tab=layouts]").click()
    personal.click()
    layout.click()
    expect(dialog.locator("[data-option=shapes]")).not_to_be_checked()
    image_at(0)
    keys = dialog.locator("[data-option=keys]")
    dialog.locator("[data-dock-tab=display]").click()
    expect(keys).not_to_be_checked()
    keys.click()
    dialog.locator("[data-dock-tab=layouts]").click()
    dialog.locator('[data-edit-layout="图片速记"]').click()
    name.fill("素材整理")
    dialog.get_by_role("checkbox").check()
    name.press("Enter")
    updated = dialog.locator('[data-layout="素材整理"]')
    expect(updated).to_have_attribute("aria-pressed", "true")
    dialog.get_by_role("button", name="恢复默认", exact=True).click()
    expect(keys).not_to_be_checked()
    dialog.locator("[data-dock-tab=layouts]").click()
    updated.click()
    image_at(0)
    expect(keys).to_be_checked()
    dialog.locator("[data-dock-tab=layouts]").click()
    dialog.locator('[data-edit-layout="素材整理"]').click()
    dialog.locator("[data-delete-layout]").click()
    expect(updated).to_be_hidden()
    personal.press("Control+z")
    expect(updated).to_be_visible()
    personal.press("Control+Shift+z")
    expect(updated).to_be_hidden()
    dialog.locator("[data-library=builtin]").click()
    dialog.get_by_role("button", name="恢复默认", exact=True).click()
    apply.click()
    expect(tools.first).to_have_text("图形")
    expect(tools).to_have_count(11)
    assert not page.evaluate("JSON.parse(localStorage.getItem('mg-canvas:workspace-dock'))?.layouts?.length")


def verify_dock_customization(context, url):
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    if page.locator("#workspace.windows-workspace").count():
        # The browser now uses the same layout editor and local presets as the desktop.
        import importlib
        layout = importlib.import_module("check-desktop-layout")
        peer = context.new_page()
        peer.goto(url)
        layout.verify_cancel(page, peer)
        layout.open_settings(page)
        layout.position(page, "theme", "topLeft")
        layout.apply(page)
        for current in (page, peer):
            expect(layout.item(layout.zone(current, "topLeft"), "theme")).to_be_visible()
        page.reload()
        expect(layout.item(layout.zone(page, "topLeft"), "theme")).to_be_visible()
        layout.open_settings(page)
        layout.reset(page)
        expect(peer.locator("[data-layout-zone]")).to_have_count(0)
        peer.close()
        assert not errors, errors
        page.close()
        return
    dock = page.locator("#main-tools")
    opener = dock.locator("#customize-dock")
    dialog = page.locator("#dock-settings")
    shapes = dock.locator("#tool-shapes")
    preview = dialog.locator(".dock-preview [data-tool=shapes]")
    apply = dialog.get_by_role("button", name="应用", exact=True)

    def option(name):
        return dialog.locator(f"[role=switch][data-option={name}]")

    # The draft updates the preview only. Esc restores keyboard focus to the dock.
    opener.press("Enter")
    expect(preview).to_be_visible()
    dialog.locator("[data-dock-tab=display]").click()
    option("shapes").press("Space")
    expect(option("shapes")).not_to_be_checked()
    dialog.locator("[data-dock-tab=organize]").click()
    expect(preview).to_be_hidden()
    expect(shapes).to_be_visible()
    page.keyboard.press("Escape")
    expect(opener).to_be_focused()
    opener.click()
    expect(option("shapes")).to_be_checked()
    dialog.locator("[data-dock-tab=layouts]").click()
    dialog.locator("[data-preset=notes]").click()
    expect(option("shapes")).not_to_be_checked()
    expect(option("sticky")).to_be_checked()
    dialog.get_by_role("button", name="取消", exact=True).click()

    peer = context.new_page()
    peer.goto(url)
    peer.locator("#customize-dock").click()
    peer.locator("#dock-settings [data-dock-tab=display]").click()
    peer.locator("#dock-settings [data-option=ink]").click()
    page.bring_to_front()
    opener.click()
    dialog.locator("[data-dock-tab=display]").click()
    for name in ("shapes", "table", "hand", "history"):
        expect(option(name)).to_be_checked()
        option(name).click()
    for name in ("keys", "labels"):
        expect(option(name)).not_to_be_checked()
        option(name).click()
    expect(peer.locator("#tool-shapes")).to_be_visible()
    apply.click()
    expect(dialog).to_be_hidden()
    expect(shapes).to_be_hidden()
    expect(peer.locator("#tool-shapes")).to_be_hidden()
    # An open draft must not silently replace the other window's changes.
    peer_dialog = peer.locator("#dock-settings")
    expect(peer_dialog.get_by_role("alert")).to_be_visible()
    expect(peer_dialog.get_by_role("button", name="应用", exact=True)).to_be_disabled()
    peer_dialog.get_by_role("button", name="载入最新设置").click()
    expect(peer_dialog.locator("[data-option=ink]")).to_be_checked()
    expect(peer_dialog.locator("[data-option=shapes]")).not_to_be_checked()
    peer.close()
    page.reload()
    expect(dock.locator("#tool-select")).to_be_visible()
    hidden = ("#tool-shapes", "#tool-table", "#table-picker", "#tool-hand", "#undo", "#redo")
    for selector in hidden:
        expect(dock.locator(selector)).to_be_hidden()
    expect(dock.locator("#tool-select .dock-key")).to_be_visible()
    expect(dock.locator("#tool-select > span")).to_have_css("clip-path", "none")

    # A hidden command remains usable from the canvas until the tool exits.
    canvas = page.locator("#canvas")
    canvas.press("r")
    expect(shapes).to_be_visible()
    expect(shapes).to_have_attribute("aria-pressed", "true")
    canvas.press("v")
    expect(shapes).to_be_hidden()
    page.set_viewport_size({"width": 390, "height": 740})
    # Let the rail finish moving the overflow buttons before sending Enter.
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    toggle = dock.locator("#toggle-creation")
    toggle.press("Enter")
    expect(dock.locator("#tool-connect")).to_be_visible()
    expect(dock.locator("#creation-tools button:enabled:visible").first).to_be_focused()
    page.keyboard.press("Escape")
    expect(toggle).to_be_focused()

    page.set_viewport_size({"width": 1280, "height": 760})
    page.locator("#desktop-settings-open").click()
    page.locator("#desktop-settings").get_by_role("searchbox").fill("工具栏")
    page.locator(".settings-field[data-setting=dock] button").click()
    expect(option("labels")).to_be_checked()
    dialog.get_by_role("button", name="恢复默认", exact=True).click()
    expect(preview).to_be_visible()
    apply.click()
    for selector in hidden:
        expect(dock.locator(selector)).to_be_visible()
    expect(dock.locator("#tool-select .dock-key")).to_be_hidden()
    expect(dock.locator("#tool-select > span")).to_have_css("clip-path", "inset(50%)")

    verify_dock_layouts(page)

    page.evaluate("""() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
            if (key === 'mg-canvas:workspace-dock') throw new Error('blocked');
            return write.call(this, key, value);
        };
    }""")
    opener.click()
    dialog.locator("[data-dock-tab=layouts]").click()
    dialog.locator("[data-preset=notes]").click()
    apply.click()
    expect(dialog.get_by_role("alert")).to_be_visible()
    dialog.get_by_role("button", name="仅本次应用").click()
    expect(shapes).to_be_hidden()
    page.reload()
    expect(shapes).to_be_visible()
    assert not errors, errors
    page.close()


def verify_creation_settings(context, url):
    page = context.new_page()
    page.goto(url)
    canvas = page.locator("#canvas")
    field = page.locator("textarea.card-input")
    point = {"x": 276, "y": 122}
    settings = page.locator("#desktop-settings-open")
    choice = page.locator("#canvas-double-click")
    keep = page.locator("#keep-empty-text")
    def read():
        return page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {scope:'selection',detail:'full'})).structuredContent""")
    def selected():
        return read()["objects"][0]["object"]
    def close_settings():
        page.locator("#desktop-settings .settings-close button").click()
    expect(canvas).to_be_visible()
    expect(page.locator("#desktop-settings [data-setting]")).to_have_count(0)
    page.wait_for_function("() => !!window.mgCanvasTools?.callTool")
    original = read()
    canvas.dblclick(position=point)
    expect(field).to_be_focused()
    expect(page.locator(".card-editor")).to_have_css("background-color", "rgba(0, 0, 0, 0)")
    field.press("Escape")
    canvas.press("t")
    canvas.click(position=point)
    expect(field).to_be_focused()
    canvas.click(position={"x": 85, "y": 190})
    assert read()["revision"] == original["revision"]
    canvas.dblclick(position=point)
    field.fill("文字（T）")
    field.press("Escape")
    note = selected()
    assert note["fill"] == "transparent" and note["label"] == "文字（T）"
    canvas.press("Control+z")
    canvas.dblclick(position=point)
    field.press("Escape")
    canvas.press("Control+y")
    assert read()["board"]["objectCount"] == original["board"]["objectCount"] + 1
    canvas.press("Control+z")
    settings.click()
    page.locator("#desktop-settings").get_by_role("button", name="创作与输入").click()
    expect(choice).to_have_value("text")
    expect(keep).to_have_attribute("aria-checked", "false")
    choice.select_option("sticky")
    keep.click()
    close_settings()
    canvas.dblclick(position=point)
    expect(field).to_be_focused()
    field.press("Escape")
    assert selected()["label"] == "" and selected()["fill"] == "#f9e7a6"
    canvas.press("Control+z")
    canvas.press("t")
    page.locator("#paper-cde5fd").click()
    canvas.click(position=point)
    field.fill("样式来源")
    field.press("Escape")
    source = selected()
    settings.click()
    page.locator("#desktop-settings").get_by_role("button", name="创作与输入").click()
    page.locator(".creation-styles summary").click()
    page.locator("#save-creation-style").click()
    expect(page.locator("#reset-style-sticky")).to_be_visible()
    close_settings()
    assert selected() == source
    # A separate canvas inherits local preferences without copying any content.
    page.close()
    page = context.new_page()
    page.goto(url)
    canvas = page.locator("#canvas")
    field = page.locator("textarea.card-input")
    page.locator("#desktop-settings-open").click()
    page.locator("#desktop-settings").get_by_role("button", name="创作与输入").click()
    expect(page.locator("#canvas-double-click")).to_have_value("sticky")
    expect(page.locator("#keep-empty-text")).to_have_attribute("aria-checked", "true")
    close_settings()
    canvas.dblclick(position=point)
    expect(field).to_have_value("")
    field.fill("新便签")
    field.press("Escape")
    note = selected()
    assert note["fill"] == "#cde5fd" and note["label"] == "新便签" and note["id"] != source["id"]
    # Sticky notes have no ports. Each edge midpoint resizes on one axis.
    view, bounds = read()["viewport"], canvas.bounding_box()
    z = view["zoom"]
    x, y = [bounds[k]+view["offset"][k]+note["at"][k]*z for k in ("x", "y")]
    for side, dx, dy in (("e", 42, 18), ("s", 22, 36)):
        sx = x + note["width"]*z*(1 if side=="e" else .5)
        sy = y + note["height"]*z*(.5 if side=="e" else 1)
        page.mouse.move(sx, sy)
        expect(canvas).to_have_css("cursor", "ew-resize" if side=="e" else "ns-resize")
        page.mouse.down()
        page.mouse.move(sx+dx, sy+dy, steps=4)
        page.mouse.up()
        changed = selected()
        assert changed["at"] == note["at"]
        assert changed["width"] == note["width"] + (round(dx/z) if side=="e" else 0)
        assert changed["height"] == note["height"] + (0 if side=="e" else round(dy/z))
        canvas.press("Control+z")
        assert selected() == note
    page.locator("#desktop-settings-open").click()
    page.locator("#desktop-settings").get_by_role("button", name="创作与输入").click()
    page.locator(".creation-styles summary").click()
    page.locator("#reset-style-sticky").click()
    close_settings()
    assert selected() == note
    canvas.press("t")
    expect(page.locator("#paper-f9e7a6")).to_be_checked()
    page.close()


def verify_sticky_escape(page):
    canvas = page.locator("#canvas")
    field = page.get_by_role("textbox", name="便签内容", exact=True)
    def count():
        return page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent.board.objectCount")

    before = count()
    original = "预约会议\n写到一半"
    revised = original + "，继续补充"
    expect(page.locator("#tool-text, #phone-text")).to_have_count(0)
    canvas.press("t")
    expect(page.locator("#tool-sticky")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#tool-sticky .dock-key")).to_have_text("T")
    paper = page.locator("#sticky-palette")
    yellow = paper.get_by_role("radio", name="浅黄", exact=True)
    expect(yellow).to_be_checked()
    paper.get_by_role("radio", name="天蓝", exact=True).click()
    canvas.press("Escape")
    page.locator("#tool-sticky").click()
    expect(yellow).to_be_checked()
    paper.get_by_role("radio", name="无底色", exact=True).click()
    expect(canvas).to_be_focused()
    canvas.hover(position={"x": 510, "y": 250})
    ghost = page.locator("#placement-preview")
    expect(ghost).to_have_css("stroke", "none")
    expect(ghost).to_have_css("background-color", "rgba(0, 0, 0, 0)")
    canvas.click(position={"x": 510, "y": 250})
    expect(field).to_be_focused()
    expect(page.locator(".card-editor")).to_have_css("background-color", "rgba(0, 0, 0, 0)")
    bar = page.locator("#text-format-bar")
    title_prefix, aria_prefix = ("⌘", "Meta+") if sys.platform == "darwin" else ("Ctrl+", "Control+")
    for label, key in (("粗体", "B"), ("斜体", "I")):
        button = bar.get_by_role("button", name=label, exact=True)
        expect(button).to_have_attribute("title", f"{label}（{title_prefix}{key}）")
        expect(button).to_have_attribute("aria-keyshortcuts", f"{aria_prefix}{key}")
    bar.get_by_role("button", name="便签纸色 · 天蓝").click()
    expect(page.locator(".card-editor")).to_have_css("background-color", "rgb(205, 229, 253)")
    bar.get_by_role("button", name="便签纸色 · 无底色").click()
    bar.get_by_role("button", name="字色 · 蓝色", exact=True).click()
    expect(field).to_have_css("color", "rgb(53, 103, 189)")
    field.fill(original)
    field.dispatch_event("compositionstart")
    field.press("Escape")
    expect(field).to_be_focused()
    field.evaluate("""el => {
        el.dispatchEvent(new CompositionEvent('compositionend', {bubbles: true}));
        el.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    }""")
    expect(field).to_be_focused()
    page.wait_for_timeout(60)
    field.press("Escape")
    expect(canvas).to_be_focused()
    note = page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
        {scope:'selection',detail:'full'})).structuredContent.objects[0].object""")
    assert note["content"]["kind"] == "sticky" and note["label"] == original
    assert note["fill"] == "transparent" and note["strokeWidth"] == 0 and note["content"]["color"] == "#3567bd"
    canvas.press("F2")
    expect(field).to_have_value(original)
    field.fill(revised)
    field.press("Escape")
    expect(canvas).to_be_focused()
    canvas.press("Control+z")
    canvas.press("F2")
    expect(field).to_have_value(original)
    field.press("Escape")
    canvas.press("Control+y")
    canvas.press("F2")
    expect(field).to_have_value(revised)
    field.press("Escape")
    canvas.press("Control+z")
    canvas.press("Control+z")
    assert count() == before


def verify_group_isolation(context, url):
    page = context.new_page()
    page.goto(url)
    canvas = page.locator("#canvas")
    page.locator("#project-picker").set_input_files(ROOT / "docs/fixtures/M5X-Flow-Groups.mgcanvas")
    expect(page.locator("#status")).to_contain_text("项目已打开")
    path = page.locator(".isolation-path")

    def read():
        return page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent")

    def selection(*ids):
        assert set(read()["selection"]["ids"]) == set(ids)

    initial = read()
    view = initial["viewport"]

    def point(x, y):
        return {"x": view["offset"]["x"] + x * view["zoom"], "y": view["offset"]["y"] + y * view["zoom"]}

    a, b, outside, blank = point(64, 67), point(198, 67), point(394, 64), point(394, 125)
    group = ("a", "b", "target", "internal")
    canvas.click(position=a)
    selection(*group)
    page.locator("#selection-enter").click()
    expect(path).to_be_visible()
    selection("a")
    current = read()["viewport"]
    assert (current["offset"], current["zoom"]) == (view["offset"], view["zoom"])
    canvas.press("F2")
    field = page.locator("textarea.inline-text")
    expect(field).to_be_focused()
    field.press("Escape")
    expect(path).to_be_visible()
    canvas.dispatch_event("keydown", {"key": "Escape", "code": "Escape", "isComposing": True})
    expect(path).to_be_visible()
    expect(page.locator('.layer[data-id="standalone"]')).to_be_disabled()
    canvas.click(position=b, modifiers=["Shift"])
    selection("a", "b")
    canvas.click(position=blank)
    selection()
    canvas.dblclick(position=outside)
    selection()
    expect(path).to_be_visible()
    canvas.press("Control+a")
    selection(*group)
    canvas.dblclick(position=blank)
    expect(path).to_have_count(0)
    selection(*group)
    canvas.click(position=outside, modifiers=["Shift"])
    canvas.press("Control+g")
    canvas.dblclick(position=a)
    selection(*group)
    canvas.dblclick(position=b)
    selection("b")
    expect(path.locator("div button")).to_have_count(2)
    path.locator("div button").first.click()
    selection(*group)
    canvas.press("Enter")
    expect(path.locator("div button")).to_have_count(2)
    canvas.press("Escape")
    selection(*group)
    path.get_by_role("button", name="画布", exact=True).click()
    selection(*group, "standalone")
    page.locator("#desktop-settings-open").click()
    page.locator('[data-settings-page="selection"]').click()
    expect(page.locator("#group-outside-opacity")).to_have_value("25")
    page.locator("#group-outside-opacity").press("End")
    expect(page.locator("#group-outside-opacity-readout")).to_have_text("100%")
    page.locator("#group-double-click").select_option("direct")
    page.locator("#desktop-settings .settings-close button").click()
    canvas.dblclick(position=b)
    selection("b")
    expect(path).to_have_count(0)
    before = read()["objects"]
    canvas.press("ArrowRight")
    assert [obj["id"] for obj, old in zip(read()["objects"], before) if obj != old and obj["kind"] == "shape"] == ["b"]
    canvas.press("Control+z")
    selection("b")
    canvas.click(position=a)
    canvas.press("Enter")
    canvas.dblclick(position=point(390, 191))
    expect(path).to_be_visible()
    selection()
    page.close()


def verify(context, url):
    page = context.new_page()
    errors = []

    def page_error(error):
        message = str(error)
        errors.append(message)
        print(message, file=sys.stderr)

    page.on("pageerror", page_error)
    page.goto(url)
    expect(page.locator("#root #canvas")).to_be_visible()
    desktop_layout = page.locator("#desktop-file").count() > 0
    expect(page.locator("#desktop-file" if desktop_layout else "#project-open")).to_be_enabled()

    def label_section(name):
        if not desktop_layout:
            open_object_section(page, name)
            return
        panel = page.locator("#mind-quick-panel")
        panel.locator('[data-scope="label"]').click()
        custom = panel.locator('[data-custom="node-type"]:not([open]) > summary')
        if custom.is_visible():
            custom.click()
    verify_canvas_focus(page)
    verify_canvas_zoom(page)
    verify_fullscreen(page)
    verify_zen(page, native=desktop_layout)
    verify_right_pan(page)
    page.locator("#project-picker").set_input_files(FIXTURE)
    expected = json.loads(FIXTURE.read_bytes())
    # The previous board can still report a successful open while the new file is being read.
    expect(page.locator("#project-title")).to_have_text(expected.get("title", FIXTURE.stem))
    expect(page.locator("#status")).to_contain_text("项目已打开")
    actual = page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent")
    assert actual["board"]["id"] == expected["document"]["id"]
    unsupported = expected | {"version": 999}
    page.locator("#project-picker").set_input_files({
        "name": "unsupported.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(unsupported).encode(),
    })
    expect(page.locator("#status")).to_contain_text("不支持此项目格式")
    after = page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent")
    assert (after["revision"], after["board"], after["objects"]) == (actual["revision"], actual["board"], actual["objects"])
    page.locator("#fit").click()
    layer = page.locator('#layers [data-id="flow-submit"]')
    if not layer.is_visible():
        page.locator("#toggle-layers").click()
    search = page.get_by_role("searchbox", name="按名称搜索图层")
    search.fill("提交预约")
    expect(page.locator("#layers .layer")).to_have_count(1)
    page.get_by_role("button", name="清空图层搜索").click()
    expect(page.locator("#layers .layer")).to_have_count(len(expected["document"]["objects"]))
    layer.click()
    label_section("节点文字")
    direction = page.locator('input[name="flow-label-direction"]:checked' if desktop_layout else 'select[name="flow-label-direction"]')
    expect(direction).to_have_value("horizontal")
    expect(page.get_by_role("spinbutton", name="字号", exact=True)).to_have_value("13")
    expect(page.get_by_role("combobox", name="字重", exact=True)).to_have_value("")
    if desktop_layout:
        page.locator('input[name="flow-label-direction"][value="vertical"]').check()
    else:
        direction.select_option("vertical")
    expect(direction).to_have_value("vertical")
    result = page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
        {detail: 'full', ids: ['flow-submit']})).structuredContent""")
    assert result["objects"][0]["object"]["labelDirection"] == "vertical", result
    history_action(page, "undo")
    if not direction.is_visible():
        label_section("节点文字")
    expect(direction).to_have_value("horizontal")
    label = page.get_by_role("textbox", name="节点文字", exact=True)
    label.fill("React QA")
    label.press("Enter")
    expect(layer).to_contain_text("React QA")
    history_action(page, "undo")
    expect(layer).to_contain_text(expected["document"]["objects"]["flow-submit"]["label"])
    with page.expect_download() as downloaded:
        export_action(page, "project-export").click()
    archive = downloaded.value.path().read_bytes()
    assert archive.startswith(b"PK\x03\x04")
    saved = project_payload(archive)
    assert saved["version"] == 1
    assert saved["document"] == expected["document"] and saved["assets"] == expected["assets"]
    with page.expect_download() as downloaded:
        export_action(page, "project-export-editable").click()
    editable = json.loads(downloaded.value.path().read_bytes())
    assert editable["version"] == 3 and [item["id"] for item in editable["objects"]] == expected["document"]["order"]
    assert editable["assets"][0]["base64"] == expected["assets"]["asset-1"]
    device = next(item for item in editable["objects"] if item["id"] == "flow-submit")
    device["label"] = "接入交换机\n话务席\n端口 26"
    page.on("dialog", lambda dialog: dialog.accept())
    page.locator("#project-picker").set_input_files({
        "name": "editable.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(editable).encode(),
    })
    expect(page.locator("#status")).to_contain_text("项目已打开")
    expect(layer).to_contain_text("接入交换机")
    layer.click()
    page.locator("#canvas").press("F2")
    inline = page.get_by_role("textbox", name="流程节点名称", exact=True)
    expect(inline).to_have_value(device["label"])
    inline.evaluate("el => { const n = el.value.indexOf('\\n'); el.setSelectionRange(n, n + 1) }")
    inline.press("Shift+Enter")
    expect(inline).to_have_value(device["label"])
    inline.press(TEXT_END)
    inline.press("Backspace")
    inline.press("7")
    inline.press("Enter")
    expect(inline).to_be_hidden()
    label_section("节点文字")
    expect(label).to_have_value(device["label"].replace("26", "27"))
    label.press(TEXT_END)
    label.press("Backspace")
    label.press("8")
    label.press("Enter")
    device["label"] = device["label"].replace("26", "28")
    size = page.get_by_role("spinbutton", name="字号", exact=True)
    weight = page.get_by_role("combobox", name="字重", exact=True)
    size.fill("73")
    expect(size).to_have_attribute("aria-invalid", "true")
    size.fill("24")
    size.press("Enter")
    weight.select_option("400")
    weight.select_option("")
    expect(weight).to_have_value("")
    weight.select_option("400")
    device.update(labelFontSize=24, labelFontWeight=400)
    page.locator("#canvas").press("F2")
    expect(inline).to_have_css("font-weight", "400")
    inline.press("Escape")

    edge = next(item for item in editable["objects"] if item["id"] == "flow-first")
    edge_layer = page.locator('#layers [data-id="flow-first"]')
    if not edge_layer.is_visible():
        page.locator("#toggle-layers").click()
    edge_layer.click()
    label_section("标签")
    caption = page.get_by_role("textbox", name="连线标签", exact=True)
    caption.fill("通过")
    caption.press("Enter")
    size.fill("20")
    size.press("Enter")
    weight.select_option("700")
    edge.update(label="通过", labelFontSize=20, labelFontWeight=700)
    with page.expect_download() as downloaded:
        export_action(page, "project-export-editable").click()
    exported = downloaded.value.path().read_bytes()
    assert json.loads(exported) == editable
    page.locator("#project-picker").set_input_files({
        "name": "reopened.mgcanvas", "mimeType": "application/json", "buffer": exported,
    })
    expect(page.locator("#project-title")).to_have_text("reopened")
    reopened = page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
        {detail: 'full', ids: ['flow-submit', 'flow-first']})).structuredContent""")
    rows = {row["id"]: row["object"] for row in reopened["objects"]}
    for item in (device, edge):
        assert all(rows[item["id"]][field] == item[field] for field in ("label", "labelFontSize", "labelFontWeight"))

    drawings = ROOT / "docs/fixtures/M5R-Vector-Paths.mgcanvas"
    page.locator("#project-picker").set_input_files(drawings)
    expect(page.locator("#project-title")).to_have_text(drawings.stem)
    with page.expect_download() as downloaded:
        export_action(page, "project-export-markdown").click()
    assert downloaded.value.suggested_filename == drawings.stem + ".md"
    markdown = downloaded.value.path().read_text(encoding="utf-8")
    assert markdown.startswith(f"# {drawings.stem}\n")
    assert "### 会议室预约" in markdown and "- 提交预约 → 审核" in markdown
    assert "触摸验收：审核 → 显示预约待连接" in markdown
    assert "手写笔迹 1 条" in markdown and "矢量路径 2 条" in markdown
    payloads = [line.split("base64,", 1)[1] for line in markdown.splitlines() if "]: data:image/" in line]
    assert len(payloads) == 2
    assert payloads[0] == expected["assets"]["asset-1"]
    assert base64.b64decode(payloads[1]).startswith(b"\x89PNG\r\n\x1a\n")
    verify_sticky_escape(page)
    verify_sticky_placement(page)
    verify_sticky_links(page)
    verify_shape_default(page)
    verify_card_edges(page)
    assert not errors, errors
    page.close()


def verify_startup_prompts(context, url, invoke_on):
    page = context.new_page()
    page.goto(url + "?window=project-open-first-frame")
    page.evaluate("""() => {
        const files=desktopTestFiles, bridge=window.__TAURI_INTERNALS__, invoke=bridge.invoke;
        files.prompts=[];
        bridge.invoke=(command,args,options)=>{
            if(command==="desktop_show_project_recovery"){
                const dialog=document.querySelector("dialog[open]");
                files.prompts.push(dialog?.id || dialog?.className);
                return Promise.resolve();
            }
            return invoke(command,args,options);
        };
    }""")
    start = "args => { window.opening = desktopTest(['open', args]); }"
    args = dict(fileId="startup-recovery", fileName=FIXTURE.name, firstFrame=True, restoreLast=True,
                placementKey="b"*64)
    page.evaluate(start, dict(args, encrypted=True))
    wait_media(page, "desktopTestFiles.prompts.length===1")
    assert page.evaluate("desktopTestFiles.prompts[0]") == "board-security"
    page.locator("dialog.board-security").evaluate("dialog=>dialog.close()")
    assert page.evaluate("window.opening")["code"] == "CANCELLED"
    assert not page.evaluate("desktopTestFiles.bindings.length")
    # A syntactically broken main file can still have a valid autosave.
    page.evaluate(start, dict(args, encoded="{}", recovery=dict(encoded=FIXTURE.read_text(encoding="utf-8"), copyOnly=False)))
    wait_media(page, "desktopTestFiles.prompts.length===2")
    assert page.evaluate("desktopTestFiles.prompts[1]") == "desktop-project-recovery"
    assert page.evaluate("document.querySelector('#open-original-project').hidden")
    page.locator("#restore-project").evaluate("button=>button.click()")
    assert page.evaluate("window.opening")["ok"]
    assert page.evaluate("desktopTestFiles.bindings.length===1 && !desktopTestFiles.bindings[0].fileId")
    assert project_payload(invoke_on(page, "snapshot")["encoded"])["document"]["id"] == json.loads(FIXTURE.read_bytes())["document"]["id"]
    page.close()


def verify_failed_view_switch(context, url, invoke_on):
    page = context.new_page()
    page.emulate_media(reduced_motion="reduce")
    page.goto(url)
    key = "mgcanvas.restore.v1.boardView"
    page.evaluate("""key => {
        const bridge=window.__TAURI_INTERNALS__, invoke=bridge.invoke, id="c".repeat(64);
        window.memoryKey="mgcanvas.restore.v1."+id;
        localStorage.setItem(memoryKey,JSON.stringify({view:{center:{x:10,y:20},zoom:1.25}}));
        localStorage.setItem(key,JSON.stringify("file"));
        bridge.invoke=async(command,args,options)=>{
            const result=await invoke(command,args,options);
            return command==="desktop_placement"?{...result,key:id}:result;
        };
    }""", key)
    source = dict(fileName=FIXTURE.name, encoded=FIXTURE.read_text(encoding="utf-8"))
    assert invoke_on(page, "open", **source, fileId="first-view")["ok"]
    page.locator("#zoom-in").evaluate("button => button.click()")
    page.evaluate("""source => {
        window.switching = desktopTest(["open", {...source, fileId:"next-view"}])
    }""", source)
    page.wait_for_function("() => desktopTestFiles.saves.length === 1", timeout=5000)
    page.evaluate("desktopTestFiles.finish(null, 'volume unavailable')")
    reply = page.evaluate("window.switching")
    assert not reply["ok"] and "volume unavailable" in reply["message"], reply
    assert page.evaluate("desktopTestFiles.bindings.map(b => b.fileId)") == ["first-view"]
    assert page.evaluate("JSON.parse(localStorage.getItem(memoryKey)).view.zoom") == 1.25
    page.evaluate("key => { localStorage.removeItem(key); localStorage.removeItem(memoryKey); }", key)
    page.close()


def verify_stalled_desktop_close(context, url, invoke_on):
    page = context.new_page()
    page.clock.install()
    page.goto(url)
    opened = invoke_on(page, "open", fileName=FIXTURE.name, encoded=FIXTURE.read_text(encoding="utf-8"), fileId="slow-file")
    assert opened["ok"], opened
    edit = invoke_on(page, "call", name="canvas_edit", arguments={
        "baseRevision": opened["revision"], "operationId": "slow-close",
        "operations": [{"op": "update", "id": "flow-submit", "fields": {"label": "等待保存"}}],
    })
    assert edit["ok"]
    prompt = page.locator("#desktop-close-wait")
    page.locator("#desktop-close").click()
    page.wait_for_function("() => desktopTestFiles.saves.length === 1")
    page.clock.fast_forward(11000)
    expect(prompt.get_by_role("button", name="取消退出")).to_be_focused()
    page.keyboard.press("Escape")
    expect(page.locator("#workspace")).not_to_have_attribute("inert", "")
    assert page.evaluate("desktopTestFiles.closeRequests") == 0
    page.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
    page.clock.fast_forward(11000)
    # A forced close must not wait on the same blocked disk to record geometry.
    page.evaluate("desktopTestFiles.stallPlacement = true")
    prompt.get_by_role("button", name="仍然关闭").click()
    page.wait_for_function("() => desktopTestFiles.closeRequests === 1", timeout=3000)
    assert page.evaluate("desktopTestFiles.keptDraft && desktopTestFiles.saves.length === 1")
    page.evaluate("desktopTestFiles.finish(null, 'late failure')")
    assert page.evaluate("desktopTestFiles.closeRequests") == 1
    page.close()


def toggle_thumbnails(page, enabled):
    toolbar_action(page).click()
    settings = page.get_by_role("dialog", name="设置")
    settings.get_by_role("button", name="工程与启动").click()
    switch = settings.get_by_role("switch", name="显示画板缩略图")
    switch.click()
    expect(switch).to_be_checked(checked=enabled)
    settings.get_by_role("button", name="关闭设置").click()


def thumbnail(encoded):
    with zipfile.ZipFile(BytesIO(base64.b64decode(encoded.split("\n")[1]))) as board:
        if not board.comment:
            return None
        assert board.comment.startswith(b"MGCANVAS-PNG/1:")
        png = base64.b64decode(board.comment.split(b":", 1)[1], validate=True)
        assert max(png_size(png)) == 256
        return png


def verify_autosave_thumbnails(context, url, invoke_on):
    page = context.new_page()
    page.goto(url + "?window=project-previews")
    binding = dict(fileId="preview-file", fileName=FIXTURE.name, tailSave=True)
    opened = invoke_on(page, "open", encoded=FIXTURE.read_text(encoding="utf-8"), **binding)
    assert opened["ok"]
    toggle_thumbnails(page, True)

    def published(count):
        page.wait_for_function("n => desktopTestFiles.saves.length === n", arg=count, timeout=12000)
        save = page.evaluate("desktopTestFiles.saves.at(-1)")
        assert save["checkpoint"] and save["mode"] == "current"
        # Full archives carry the versioned assets as well as the preview.
        checkpoint = page.evaluate("desktopTestFiles.checkpoints.at(-1)")
        assert not checkpoint.get("manifest") and save["encoded"] == checkpoint["encoded"]
        with zipfile.ZipFile(BytesIO(base64.b64decode(save["encoded"].split("\n", 1)[1]))) as archive:
            assert archive.read("history/0.json") == archive.read("board.json")
        return save["encoded"]

    initial = thumbnail(published(1))
    assert initial and invoke_on(page, "snapshot")["revision"] == opened["revision"]
    page.evaluate("result=>desktopTestFiles.finish(result)", binding)
    expect(page.locator("#status")).to_have_text("已保存到工程文件")
    edit = invoke_on(page, "call", name="canvas_edit", arguments={
        "baseRevision": opened["revision"], "operationId": "preview-edit",
        "operations": [{"op":"update","id":"flow-submit","fields":{"label":"修改后的流程节点","fill":"#f52c38"}}],
    })
    assert edit["ok"], edit
    updated = published(2)
    assert thumbnail(updated) not in (None, initial)
    # Switching off during a write must schedule a new checkpoint, even without another edit.
    toggle_thumbnails(page, False)
    page.evaluate("result=>desktopTestFiles.finish(result)", binding)
    assert thumbnail(published(3)) is None
    page.evaluate("result=>desktopTestFiles.finish(result)", binding)
    expect(page.locator("#status")).to_have_text("已保存到工程文件")
    page.close()


def verify_desktop_version_fallback(context, url, invoke_on):
    copy = context.new_page()
    copy.goto(url)
    bad = json.loads(FIXTURE.read_bytes())
    bad["document"]["objects"]["flow-submit"]["width"] = -20
    opened = invoke_on(copy, "open", fileName="bad.mgcanvas", fileId="bad-original", encoded=json.dumps(bad))
    assert opened["ok"], opened
    expect(copy.locator('[data-rescue-id="flow-submit"]')).to_be_visible()
    assert copy.evaluate("desktopTestFiles.bindings.at(-1).fileId == null")
    native_menu(copy, "save")
    copy.wait_for_function("() => desktopTestFiles.saves.length === 1")
    save = copy.evaluate("desktopTestFiles.saves[0]")
    assert save["mode"] == "choose" and not save.get("fileId"), save["mode"]
    assert project_payload(save["encoded"])["document"]["objects"]["flow-submit"]["width"] > 0
    copy.evaluate("desktopTestFiles.finish({fileId:'safe-copy',fileName:'safe.mgcanvas'})")
    expect(copy.locator("#status")).to_have_text("已保存到工程文件")
    copy.close()
    page = context.new_page()
    page.goto(url)
    invoke_on(page, "snapshot")
    page.evaluate("""encoded => {
        const host = window.__TAURI_INTERNALS__, invoke = host.invoke;
        window.versionReads = [];
        host.invoke = (command, args, options) => {
            if (command !== "desktop_versions") return invoke(command, args, options);
            versionReads.push(JSON.parse(JSON.stringify(args)));
            if (!args.id) return Promise.resolve(["torn", "healthy"].map(id => ({
                id, boardId:"local", fileName:"example.mgcanvas", encrypted:false, time:12345, size:encoded.length
            })));
            return Promise.resolve(new TextEncoder().encode(args.id === "torn" ? "{" : encoded).buffer);
        };
    }""", FIXTURE.read_text(encoding="utf-8"))
    # An unreadable primary, invalid inner journal and torn newest local file
    # must not hide an earlier valid copy or bind it to the original.
    opened = invoke_on(page, "open", fileName="example.mgcanvas", fileId="damaged", encoded="{}",
                       recovery=dict(encoded="{", copyOnly=False))
    assert opened["ok"], opened
    assert page.evaluate("versionReads") == [{"fileId": "damaged"},
        {"fileId": "damaged", "id": "torn"}, {"fileId": "damaged", "id": "healthy"}]
    assert page.evaluate("desktopTestFiles.bindings.at(-1).fileId == null && !desktopTestFiles.saves.length")
    assert "flow-submit" in project_payload(invoke_on(page, "snapshot")["encoded"])["document"]["order"]
    page.locator("#desktop-file").click()
    page.locator('[data-workbench-command="board-versions"]').click()
    toggle = page.locator("dialog.board-versions input[type=checkbox]")
    expect(toggle).not_to_be_checked()
    toggle.check()
    expect(toggle).to_be_enabled()
    expect(toggle).to_be_checked()
    page.close()


def verify_editable_desktop_save(context, url, invoke_on):
    page = context.new_page()
    page.goto(url)
    fixture = ROOT / "docs/fixtures/Editable-Project.mgcanvas"
    view = dict(center=dict(x=120, y=65), zoom=.8)
    source = dict(json.loads(fixture.read_bytes()), view=view)
    opened = invoke_on(page, "open", fileName=fixture.name, encoded=json.dumps(source), fileId="editable-file")
    assert opened["ok"], opened
    result = invoke_on(page, "call", name="canvas_edit", arguments={
        "baseRevision": opened["revision"], "operationId": "edit-readable-file",
        "operations": [{"op": "update", "id": "request", "fields": {"label": "保存新版工程"}}],
    })
    assert result["ok"], result
    native_menu(page, "save")
    page.wait_for_function("() => desktopTestFiles.saves.length === 1")
    save = page.evaluate("desktopTestFiles.saves[0]")
    assert save["fileId"] == "editable-file" and save["mode"] == "current"
    assert save["encoded"].startswith("MG-CANVAS-ZIP/1\n")
    data = project_payload(save["encoded"])
    assert data["document"]["objects"]["request"]["label"] == "保存新版工程"
    assert data["view"] == view
    page.evaluate("fileName => desktopTestFiles.finish({fileId: 'editable-file', fileName})", fixture.name)
    expect(page.locator("#status")).to_have_text("已保存到工程文件")

    # Keep the first idle write in flight while a live edit arrives. Only the second can mark the board saved.
    for index, label in enumerate(["空闲写回", "写回期间的新编辑"], start=1):
        result = invoke_on(page, "call", name="canvas_edit", arguments={
            "baseRevision": result["revision"], "operationId": f"idle-edit-{index}",
            "operations": [{"op": "update", "id": "request", "fields": {"label": label}}],
        })
        assert result["ok"], result
        if index == 2:
            page.evaluate("fileName => desktopTestFiles.finish({fileId: 'editable-file', fileName})", fixture.name)
        expect(page.locator("#status")).to_have_text("已自动保存恢复文件")
        page.wait_for_function("n => desktopTestFiles.saves.length === n", arg=index + 1)
        idle = page.evaluate("desktopTestFiles.saves.at(-1)")
        assert idle["fileId"] == "editable-file" and idle["mode"] == "current" and idle["checkpoint"]
        assert project_payload(idle["encoded"])["document"]["objects"]["request"]["label"] == label
    # A queued edit must use the just-acknowledged checkpoint as its parent.
    with zipfile.ZipFile(BytesIO(base64.b64decode(idle["encoded"].split("\n", 1)[1]))) as archive:
        assert archive.read("board.json") == archive.read("history/0.json")
        assert [json.loads(archive.read(f"history/{i}.json"))["document"]["objects"]["request"]["label"]
                for i in range(3)] == ["写回期间的新编辑", "空闲写回", "保存新版工程"]
    page.evaluate("fileName => desktopTestFiles.finish({fileId: 'editable-file', fileName})", fixture.name)
    expect(page.locator("#status")).to_have_text("已保存到工程文件")
    assert invoke_on(page, "snapshot")["revision"] == result["revision"]
    page.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
    page.wait_for_function("() => desktopTestFiles.closeRequests === 1")
    assert page.evaluate("desktopTestFiles.saves.length") == 3
    page.close()

    # Save As must still stage a complete ZIP. Cancelling it leaves the
    # confirmed checkpoint available for the next current-file save.
    copy = context.new_page()
    copy.goto(url)
    original = invoke_on(copy, "open", fileName=fixture.name, encoded=json.dumps(source), fileId="saved-copy")
    assert original["ok"], original
    changed = invoke_on(copy, "call", name="canvas_edit", arguments={
        "baseRevision": original["revision"], "operationId": "copy-edit",
        "operations": [{"op": "update", "id": "request", "fields": {"label": "另存同一份检查点"}}],
    })
    assert changed["ok"], changed
    expect(copy.locator("#status")).to_have_text("已自动保存恢复文件")
    before = copy.evaluate("desktopTestFiles.checkpoints.at(-1).encoded")
    native_menu(copy, "desktop-save-as")
    copy.wait_for_function("() => desktopTestFiles.saves.length === 1")
    chosen = copy.evaluate("desktopTestFiles.saves[0]")
    assert chosen["mode"] == "choose" and not chosen.get("checkpoint") and chosen["encoded"] == before
    copy.evaluate("desktopTestFiles.finish(null)")
    expect(copy.locator("#status")).to_contain_text("已取消选择保存位置")
    native_menu(copy, "save")
    copy.wait_for_function("() => desktopTestFiles.saves.length === 2")
    current = copy.evaluate("desktopTestFiles.saves[1]")
    assert current["mode"] == "current" and current.get("checkpoint") and current["encoded"] == before
    copy.evaluate("desktopTestFiles.finish({fileId:'saved-copy',fileName:'copy.mgcanvas'})")
    expect(copy.locator("#status")).to_have_text("已保存到工程文件")

    # A full manual save can update the journal before the disk replacement
    # fails. Undo must re-upload A, never attach the receipt for B to A.
    for step in ("A", "B"):
        changed = invoke_on(copy, "call", name="canvas_edit", arguments={
            "baseRevision": changed["revision"], "operationId": "failed-save-" + step,
            "operations": [{"op": "update", "id": "request", "fields": {"label": step}}],
        })
        assert changed["ok"], changed
        if step == "A":
            expect(copy.locator("#status")).to_have_text("已自动保存恢复文件")
    native_menu(copy, "save")
    copy.wait_for_function("() => desktopTestFiles.saves.length === 3")
    attempt = copy.evaluate("desktopTestFiles.saves.at(-1)")
    assert not attempt.get("checkpoint") and project_payload(attempt["encoded"])["document"]["objects"]["request"]["label"] == "B"
    count = copy.evaluate("desktopTestFiles.checkpoints.length")
    copy.evaluate("desktopTestFiles.finish(null,'journal written, replace failed')")
    native_menu(copy, "undo")
    copy.wait_for_function("n => desktopTestFiles.checkpoints.length > n", arg=count)
    restored = copy.evaluate("desktopTestFiles.checkpoints.at(-1)")
    assert project_payload(restored["encoded"])["document"]["objects"]["request"]["label"] == "A"
    native_menu(copy, "save")
    copy.wait_for_function("() => desktopTestFiles.saves.length === 4")
    assert copy.evaluate("desktopTestFiles.saves.at(-1).encoded") == restored["encoded"]
    copy.evaluate("desktopTestFiles.finish({fileId:'saved-copy',fileName:'copy.mgcanvas'})")
    expect(copy.locator("#status")).to_have_text("已保存到工程文件")

    # Complete an export while a checkpoint is in flight. The first
    # receipt has the old ZIP parent and must be superseded before idle save.
    copy.evaluate("""() => {
        const bridge=window.__TAURI_INTERNALS__, invoke=bridge.invoke;
        bridge.invoke=function(command, ...args) {
            const result=invoke.call(this, command, ...args);
            if (command !== "desktop_checkpoint") return result;
            bridge.invoke=invoke;
            return new Promise(resolve => {window.acknowledge=()=>resolve(result);});
        };
    }""")
    changed = invoke_on(copy, "call", name="canvas_edit", arguments={
        "baseRevision": invoke_on(copy, "snapshot")["revision"], "operationId": "export-during-checkpoint",
        "operations": [{"op": "update", "id": "request", "fields": {"label": "并发导出"}}],
    })
    assert changed["ok"], changed
    copy.wait_for_function("() => typeof window.acknowledge === 'function'")
    count = copy.evaluate("desktopTestFiles.checkpoints.length")
    export_action(copy, "project-export").click()
    copy.wait_for_function("() => !!desktopTestFiles.exports.mgcanvas")
    copy.evaluate("window.acknowledge()")
    copy.wait_for_function("n => desktopTestFiles.checkpoints.length > n", arg=count)
    copy.wait_for_function("() => desktopTestFiles.saves.length === 5", timeout=12000)
    rebased = copy.evaluate("desktopTestFiles.saves.at(-1)")
    assert rebased["checkpoint"] == str(count+1)
    assert project_payload(rebased["encoded"])["document"]["objects"]["request"]["label"] == "并发导出"
    copy.evaluate("desktopTestFiles.finish({fileId:'saved-copy',fileName:'copy.mgcanvas'})")
    expect(copy.locator("#status")).to_have_text("已保存到工程文件")
    copy.close()


def preview_file():
    name = subprocess.check_output(["node", "--input-type=module", "-e",
        "import {previewFile} from './scripts/release.mjs'; console.log(previewFile)"],
        cwd=ROOT, text=True).strip()
    return ROOT / "dist" / name


def verify_object_snap(context, url):
    page = context.new_page()
    page.goto(url)
    fixture = {"format": "mg-canvas.project", "version": 3, "id": "snap-qa", "objects": [
        {"id": "note", "kind": "shape", "at": {"x": 0, "y": 0}, "content": {"kind": "sticky"},
         "label": "说明", "width": 200, "height": 160},
        {"id": "grid", "kind": "table", "at": {"x": 480, "y": 0}, "width": 240, "height": 160,
         "cells": [["甲", "乙"], ["丙", "丁"]]},
    ]}
    page.locator("#project-picker").set_input_files({"name": "snap.mgcanvas", "mimeType": "application/json",
                                                    "buffer": json.dumps(fixture).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.locator("#fit").click()
    canvas = page.locator("#canvas")
    bounds = canvas.bounding_box()

    def read():
        return page.evaluate("""async ()=>(await mgCanvasTools.callTool('canvas_read',{detail:'full'})).structuredContent""")

    camera = read()["viewport"]
    zoom = camera["zoom"]

    def drag(start, end):
        def move(x, y):
            page.mouse.move(bounds["x"]+camera["offset"]["x"]+x*zoom, bounds["y"]+camera["offset"]["y"]+y*zoom, steps=5)
        move(*start)
        page.mouse.down()
        move(*end)
        page.mouse.up()

    def objects():
        return {row["object"]["kind"]: row["object"] for row in read()["objects"]}

    canvas.press("c")
    expect(page.locator("#connect-snap")).to_have_attribute("aria-pressed", "true")
    # Drag from an interior point to the table away from the midpoint.
    drag((130, 105), (480-4/zoom, 40))
    line = objects()["connector"]
    assert line["from"]["objectId"] == "note" and line["to"]["objectId"] == "grid", line
    assert abs(line["from"]["relative"]["x"]-.65) < .01 and abs(line["from"]["relative"]["y"]-105/160) < .01
    assert line["to"]["relative"]["x"] == 0 and abs(line["to"]["relative"]["y"]-.25) < .01
    canvas.press("Escape")
    drag((480, 40), (240, 80))
    assert objects()["connector"]["to"]["kind"] == "free"
    canvas.press("Control+z")
    assert objects()["connector"] == line
    drag((60, 60), (100, 90))
    moved = objects()
    assert moved["connector"] == line and abs(moved["shape"]["at"]["x"]-40) <= 1, moved
    canvas.press("Control+z")
    assert objects()["shape"]["at"] == {"x": 0, "y": 0}
    page.close()


def verify_grid_snap(context, url):
    page = context.new_page()
    imports = []
    page.on("request", lambda req: imports.append(req.url) if req.url.endswith("/avoidance.js") else None)
    page.set_viewport_size({"width": 1280, "height": 900})
    page.goto(url)
    shots = ROOT / "dist/qa/grid"
    shots.mkdir(parents=True, exist_ok=True)
    settings, close = page.locator("#desktop-settings-open"), page.locator("#desktop-settings .settings-close button")
    toggle = page.get_by_role("switch", name="网格对齐")
    settings.click()
    styles = page.locator('[data-settings-page="canvas"]')
    controls = page.locator('[data-settings-page="interaction"]')
    styles.click()
    expect(toggle).not_to_be_checked()
    controls.click()
    avoidance = page.get_by_role("switch", name="对象自动避让")
    expect(avoidance).not_to_be_checked()
    assert not imports, imports
    with page.expect_response("**/avoidance.js") as loaded:
        avoidance.click()
    assert loaded.value.ok and len(imports) == 1, imports
    expect(avoidance).to_be_checked()
    styles.click()
    toggle.click()
    expect(toggle).to_be_checked()
    controls.click()
    expect(page.locator("#settings-drag-snap")).not_to_be_checked()
    page.screenshot(path=shots / "settings.png")
    page.reload()
    settings.click()
    styles.click()
    expect(toggle).to_be_checked()
    controls.click()
    expect(avoidance).to_be_checked()
    avoidance.click()
    expect(avoidance).not_to_be_checked()
    close.click()
    fixture = {"format": "mg-canvas.project", "version": 3, "id": "grid-snap-qa", "objects": [
        {"id": "a", "kind": "shape", "at": {"x": 3, "y": 5}, "width": 220, "height": 110, "label": "流程步骤"}]}
    page.locator("#project-picker").set_input_files({"name": "grid.mgcanvas", "mimeType": "application/json",
                                                    "buffer": json.dumps(fixture).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.locator("#fit").click()
    canvas, hint = page.locator("#canvas"), page.locator("#flow-help")
    bounds = canvas.bounding_box()

    def read():
        return page.evaluate("""async ()=>(await mgCanvasTools.callTool('canvas_read',{detail:'full'})).structuredContent""")

    def geometry():
        obj = read()["objects"][-1]["object"]
        return (obj["at"]["x"], obj["at"]["y"], obj["width"], obj["height"])

    def xy(x, y):
        return tuple(bounds[k]+view["offset"][k]+n*view["zoom"] for k, n in (("x", x), ("y", y)))

    view = read()["viewport"]
    assert view["zoom"] >= 1
    for pattern, expected in (("dots", (66, 44)), ("cross", (66, 44)), ("isometric", (66, 39)),
                              ("lines", (63, 44)), ("none", (63, 35)), ("grid", (66, 44))):
        settings.click()
        styles.click()
        page.locator("#background-"+pattern).check()
        expect(toggle).to_be_checked()
        close.click()
        page.mouse.move(*xy(100, 60))
        page.mouse.down()
        page.mouse.move(*xy(160, 90))
        if pattern != "none":
            expect(hint).to_contain_text("格距 22")
        if pattern == "grid":
            page.keyboard.down("Alt")
            expect(hint).to_contain_text("吸附已暂停")
            page.keyboard.up("Alt")
            expect(hint).to_contain_text("网格对齐")
        if pattern in ("isometric", "grid"):
            page.screenshot(path=shots / (pattern+".png"))
        page.mouse.up()
        assert geometry() == (*expected, 220, 110), (pattern, geometry())
        if pattern != "grid":
            canvas.press("Control+z")
            assert geometry() == (3, 5, 220, 110)
    page.mouse.move(*xy(286, 154))
    page.mouse.down()
    page.mouse.move(*xy(323, 181))
    expect(hint).to_contain_text("宽 264 · 高 132")
    page.mouse.up()
    assert geometry() == (66, 44, 264, 132)
    for _ in range(12):
        if view["zoom"] < .63:
            break
        page.locator("#zoom-out").click()
        view = read()["viewport"]
    assert .5 <= view["zoom"] < .63
    page.locator("#tool-shapes").click()
    page.mouse.move(*xy(-170, -80))
    page.mouse.down()
    page.mouse.move(*xy(53, 55))
    page.mouse.up()
    assert geometry() == (-176, -88, 220, 132), geometry()
    page.close()
    print("Verified independent grid snapping, six backgrounds, Alt, resizing and zoomed placement.")


def verify_layout_guides(context, url):
    page = context.new_page()
    page.set_viewport_size({"width": 1280, "height": 900})
    page.goto(url)
    shots = ROOT / "dist/qa/align"
    shots.mkdir(parents=True, exist_ok=True)
    shape = dict(kind="shape", shape="rect", width=300, height=100, rotation=0,
                 cornerRadius=10, fill="#dee9fd", stroke="#627ba8")
    nodes = [dict(shape, id="a", label="提交申请", at={"x": 0, "y": 0}),
             dict(shape, id="b", label="复核资料", at={"x": 0, "y": 144}),
             dict(shape, id="c", label="通知结果", at={"x": 80, "y": 346}, width=252, height=74)]
    fixture = dict(format="mg-canvas.project", version=1, assets={}, document=dict(
        id="alignment-qa", schemaVersion=1, theme="paper", assets={}, order=list("abc"),
        objects={obj["id"]: obj for obj in nodes}))
    page.locator("#project-picker").set_input_files({"name": "align.mgcanvas", "mimeType": "application/json",
                                                    "buffer": json.dumps(fixture).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.locator("#fit").click()
    page.locator("#desktop-settings-open").click()
    page.locator('[data-settings-page="interaction"]').click()
    snap = page.locator("#settings-drag-snap")
    if not snap.is_checked():
        snap.click()
    page.keyboard.press("Escape")
    canvas, hint = page.locator("#canvas"), page.locator("#flow-help")

    def read():
        return page.evaluate("""async ()=>(await mgCanvasTools.callTool('canvas_read',{detail:'full'})).structuredContent""")

    def geometry():
        return [(o["at"]["x"], o["at"]["y"], o["width"], o["height"])
                for o in sorted([r["object"] for r in read()["objects"]], key=lambda o: o["id"])]

    view, bounds = read()["viewport"], canvas.bounding_box()
    zoom = view["zoom"]

    def xy(x, y):
        return tuple(bounds[k] + view["offset"][k] + n * zoom for k, n in (("x", x), ("y", y)))

    original = geometry()
    page.mouse.click(*xy(155, 380))
    page.mouse.move(*xy(332, 420))
    page.mouse.down()
    page.mouse.move(*xy(380-4/zoom, 446-4/zoom))
    expect(hint).to_contain_text("等宽 300 · 等高 100")
    page.screenshot(path=shots / "sizes.png")
    page.keyboard.down("Alt")
    expect(hint).to_contain_text("吸附已暂停")
    page.keyboard.up("Alt")
    expect(hint).to_contain_text("等宽 300 · 等高 100")
    page.mouse.up()
    assert geometry()[-1] == (80, 346, 300, 100)
    page.mouse.move(*xy(155, 380))
    page.mouse.down()
    page.mouse.move(*xy(75+3/zoom, 322+2/zoom))
    expect(hint).to_contain_text("3 个元素左右边对齐")
    expect(hint).to_contain_text("垂直间距 44")
    # Check the painted edge runs in both gutters. Text alone used to pass
    # even when a covering section or a ruler consumed an entire guide.
    page.wait_for_function("""({zoom, offset}) => {
        const canvas=document.querySelector('#canvas'), ctx=canvas.getContext('2d');
        const r=canvas.width/canvas.clientWidth;
        return [0,300].every(x=>[100,244].every(y=>{
            const start=Math.round((offset.x+x*zoom)*r)-2;
            const top=Math.round((offset.y+(y+8)*zoom)*r);
            const data=ctx.getImageData(start,top,5,Math.round(28*zoom*r)).data;
            let pixels=0;
            for(let i=0;i<data.length;i+=4)if(data[i]>data[i+1]+38 && data[i+2]>data[i+1]+20)pixels++;
            return pixels>=4;
        }));
    }""", arg=view)
    page.screenshot(path=shots / "column.png")
    page.mouse.up()
    assert geometry()[-1] == (0, 288, 300, 100)
    canvas.press("Control+z")
    canvas.press("Control+z")
    assert geometry() == original
    canvas.press("Control+a")
    open_object_menu(page)
    submenu = open_menu_group(page, "尺寸与排布")
    submenu.locator('[data-arrange="stack-y"]').click()
    assert geometry() == [(0, 0, 300, 100), (0, 173, 300, 100), (0, 346, 300, 100)]
    canvas.press("Control+z")
    assert geometry() == original
    page.close()
    print("Verified matching dimensions, Alt bypass, both column edges, equal gaps and one-step column layout.")


def verify_scoped_snap(context, url):
    def section(key, x):
        return dict(id=key, kind="section", at=dict(x=x, y=0), width=460, height=500, rotation=0,
                    title=key, description="", color="blue", transparent=True)

    def note(key, x, y, width=120, height=80):
        return dict(id=key, kind="shape", shape="rect", at=dict(x=x, y=y), width=width, height=height,
                    rotation=0, cornerRadius=3, fill="#f9e7a6", stroke="#be9b50", label=key,
                    content=dict(kind="sticky", fontSize=19))

    nodes = [section("west", 0), section("east", 500), note("a", 30, 180),
             note("b", 760, 194), note("c", 80, 330)]
    for isolate in (False, True):
        page = context.new_page()
        page.set_viewport_size({"width": 1360, "height": 900})
        page.add_init_script("localStorage.setItem('mg-canvas:workspace-drag-snap','on')")
        page.goto(url)
        expect(page.locator("#status")).to_have_attribute("data-workspace", re.compile("^(ready|saved)$"))
        items = nodes + ([note("other", 275, 350, 180, 120)] if isolate else [])
        doc = dict(id="regions", schemaVersion=7, theme="paper", assets={},
                   order=[obj["id"] for obj in items], objects={obj["id"]: obj for obj in items})
        if isolate:
            doc["flowGroups"] = dict(baseVersion=7, members=dict(team=["a", "c"]))
        data = dict(format="mg-canvas.project", version=1, assets={}, document=doc,
                    view=dict(zoom=1, center=dict(x=480, y=250)))
        page.locator("#project-picker").set_input_files({"name": "regions.mgcanvas", "mimeType": "application/json",
                                                        "buffer": json.dumps(data).encode()})
        expect(page.locator("#status")).to_contain_text("项目已打开")
        canvas, hint = page.locator("#canvas"), page.locator("#flow-help")

        def read():
            return page.evaluate("""async ()=>(await mgCanvasTools.callTool('canvas_read',
              {detail:'full',ids:['c']})).structuredContent""")

        view, bounds = read()["viewport"], canvas.bounding_box()

        def xy(x, y):
            return tuple(bounds[k] + view["offset"][k] + n * view["zoom"] for k, n in (("x", x), ("y", y)))

        if isolate:
            page.mouse.dblclick(*xy(122, 375))
            expect(page.locator(".isolation-path")).to_be_visible()
            page.mouse.move(*xy(200, 410))
            page.mouse.down()
            page.mouse.move(*xy(255, 445))
            expect(hint).to_contain_text("宽 175 · 高 115")
            page.keyboard.press("Escape")
            page.mouse.up()
        page.mouse.move(*xy(122, 375))
        page.mouse.down()
        for x, y, label in [(260, 184, "上下边对齐"), (380, 190, "未吸附"),
                            (565, 191, "未吸附" if isolate else "上下边对齐")]:
            page.mouse.move(*xy(x+42, y+45))
            expect(hint).to_contain_text(label)
        page.mouse.up()
        assert read()["objects"][0]["object"]["at"] == dict(x=565, y=191 if isolate else 194)
        canvas.press("Control+z")
        assert read()["objects"][0]["object"]["at"] == dict(x=80, y=330)
        page.close()
    print("Verified cross-section snapping, isolated member drag and resize, and undo.")


def verify_grid_spacing(context, url):
    page = context.new_page()
    page.set_viewport_size({"width": 1360, "height": 900})
    page.add_init_script("""for (const [key,value] of Object.entries({
        'drag-snap':'on','grid-snap':'on','grid':'grid','theme':'light'
    })) localStorage.setItem('mg-canvas:workspace-'+key,value)""")
    page.goto(url)
    nodes = [dict(id=key, kind="shape", label="流程步骤", width=132, height=66, at=dict(x=0, y=i*88))
             for i, key in enumerate("abcd")]
    source = dict(nodes[0], id="root", at=dict(x=-264, y=132))
    wires = [{"kind": "connector", "id": "wire-"+key, "routing": "curve", "from": "root", "to": key}
             for key in "abcd"]
    data = dict(format="mg-canvas.project", version=3, id="grid-spacing", objects=[source, *nodes, *wires],
                view=dict(zoom=1.6, center=dict(x=-66, y=165)))
    page.locator("#project-picker").set_input_files({"name": "spacing.mgcanvas", "mimeType": "application/json",
                                                    "buffer": json.dumps(data).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    canvas, hint = page.locator("#canvas"), page.locator("#flow-help")

    def read():
        return page.evaluate("""async ()=>(await mgCanvasTools.callTool('canvas_read',{detail:'full'})).structuredContent""")

    initial, bounds = read(), canvas.bounding_box()
    view = initial["viewport"]
    # Record the world-space midpoint of each painted number, even if a frame is drawn twice.
    canvas.evaluate("""(canvas, {offset, zoom}) => {
        const ctx=canvas.getContext('2d'), fill=ctx.fillText;
        canvas.gaps=new Set();
        ctx.fillText=function(text,x,y,...rest){
            if(text==='22') canvas.gaps.add(Math.round((y-offset.y)/zoom));
            return fill.call(this,text,x,y,...rest);
        };
    }""", view)

    def painted_gaps():
        return sorted(canvas.evaluate("""el => new Promise(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve([...el.gaps]))))"""))

    zoom = view["zoom"]
    x, y = (bounds[k]+view["offset"][k]+n*zoom for k, n in (("x", 66), ("y", 33)))
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+22*zoom, y)
    expect(hint).to_contain_text("格距 22")
    expect(hint).not_to_contain_text("垂直间距")
    assert painted_gaps() == []
    # Still dragging, but snapped back into the original grid cell.
    page.mouse.move(x+4*zoom, y)
    expect(hint).to_contain_text("垂直间距 22")
    assert painted_gaps() == [77, 165, 253]
    page.keyboard.down("Shift")
    expect(hint).to_contain_text("竖直中线对齐")
    expect(hint).not_to_contain_text("垂直间距")
    page.keyboard.up("Shift")
    expect(hint).to_contain_text("垂直间距 22")
    page.mouse.up()
    # The same return gesture on the corner grip should restore both size guides.
    right, bottom = x+66*zoom, y+33*zoom
    page.mouse.move(right, bottom)
    page.mouse.down()
    page.mouse.move(right+22*zoom, bottom+22*zoom)
    expect(hint).to_contain_text("宽 154 · 高 88")
    page.mouse.move(right+4*zoom, bottom+4*zoom)
    expect(hint).to_contain_text("等宽 132 · 等高 66")
    page.mouse.up()
    final = read()
    assert final["revision"] == initial["revision"] and final["objects"] == initial["objects"]
    page.close()
    print("Verified equal gaps, Shift centers and size guides at the original grid cell without a document edit.")


def verify_snap_feedback(context, url):
    # Check rendered pixels as well as the final coordinates. The orange grips
    # used to stay on the locked card while the solver moved the selected one.
    for locked in (True, False):
        page = context.new_page()
        page.set_viewport_size({"width": 1360, "height": 900})
        page.add_init_script("""for (const [key,value] of Object.entries({
            'drag-snap':'on','grid-snap':'off','object-avoidance':%s,'theme':'light'
        })) localStorage.setItem('mg-canvas:workspace-'+key,value)""" % ("'on'" if locked else "'off'"))
        page.goto(url)
        expect(page.locator("#status")).to_have_attribute("data-workspace", re.compile("^(ready|saved)$"))

        def note(key, x, y):
            return dict(id=key, kind="shape", shape="rect", at=dict(x=x, y=y), width=260 if locked else 638,
                        height=120 if locked else 154, rotation=0, cornerRadius=3, fill="#f9e7a6",
                        stroke="#be9b50", label=key, content=dict(kind="sticky", fontSize=19))

        nodes = [note("a", 460, 80), note("c", 50, 80)] if locked else [
            note("a", 220, 0), note("b", 220, 172), note("c", 550, 556)]
        doc = dict(id="snap-feedback", schemaVersion=8 if locked else 1, theme="paper", assets={},
                   order=[obj["id"] for obj in nodes], objects={obj["id"]: obj for obj in nodes})
        if locked:
            doc["layerLocks"] = dict(baseVersion=1, ids=["a"])
        data = dict(format="mg-canvas.project", version=1, assets={}, document=doc,
                    view=dict(zoom=1 if locked else .66, center=dict(x=560, y=320)))
        page.locator("#project-picker").set_input_files({"name": "snap.mgcanvas", "mimeType": "application/json",
                                                        "buffer": json.dumps(data).encode()})
        expect(page.locator("#status")).to_contain_text("项目已打开")
        canvas, hint = page.locator("#canvas"), page.locator("#flow-help")

        def read():
            return page.evaluate("""async ()=>(await mgCanvasTools.callTool('canvas_read',
              {detail:'full',ids:['c']})).structuredContent""")

        view, bounds = read()["viewport"], canvas.bounding_box()
        start = nodes[-1]["at"]

        def grab(x, y):
            return tuple(bounds[k] + view["offset"][k] + n * view["zoom"] for k, n in (("x", x+80), ("y", y+72)))

        page.mouse.move(*grab(**start))
        page.mouse.down()
        page.mouse.move(*grab(457, 80) if locked else grab(220, 344))
        expect(hint).to_contain_text("已避让" if locked else "垂直间距 18")
        if locked:
            expect(hint).not_to_contain_text("左右边对齐")
        page.wait_for_function("""({locked,view:{offset,zoom}}) => {
          const canvas=document.querySelector('#canvas'),ctx=canvas.getContext('2d'),r=canvas.width/canvas.clientWidth;
          function count(x,y,dx,dy,radius,orange) {
            const px=Math.round((offset.x+x*zoom+dx)*r),py=Math.round((offset.y+y*zoom+dy)*r);
            const d=Math.ceil(radius*r),bytes=ctx.getImageData(px-d,py-d,2*d,2*d).data;
            let total=0;
            for(let i=0;i<bytes.length;i+=4) {
              if(orange ? bytes[i]>bytes[i+1]+65 && bytes[i+2]<85 :
                 bytes[i]<120 && bytes[i+1]<120 && bytes[i+2]<145)total++;
            }
            return total/(r*r);
          }
          // Keep the sample clear of the opposite grip across the 12px gap,
          // even when a fractional device scale rounds the sample outwards.
          if(locked)return count(188,80,0,0,6,true)>12 && count(460,80,0,0,6,true)<4;
          // Both 18-unit gaps need a badge at the same horizontal offset.
          return [163,335].every(y=>count(858,y,24,0,10,false)>125);
        }""", arg={"locked": locked, "view": view})
        page.mouse.up()
        assert read()["objects"][0]["object"]["at"] == (dict(x=188, y=80) if locked else dict(x=220, y=344))
        canvas.press("Control+z")
        assert read()["objects"][0]["object"]["at"] == start
        page.close()
    print("Verified grips on constrained drag, both external tiny-gap labels and matching drop/undo.")


def verify_property_transitions(context, url):
    page = context.new_page()
    page.set_viewport_size({"width": 1740, "height": 1135})
    page.goto(url)
    project = dict(format="mg-canvas.project", version=3, id="property-transitions", objects=[
        dict(id="chart", kind="gantt", at=dict(x=0, y=0), width=920, height=228, title="排期", tasks=[
            dict(id="draft", text="书稿", date="2027-03-01", endDate="2027-03-03"),
            dict(id="delivery", text="交稿", date="2027-03-05")]),
        dict(id="table", kind="table", at=dict(x=0, y=265), width=300, height=132, cells=[["A", "B"], ["C", "D"]]),
        dict(id="node", kind="shape", at=dict(x=0, y=458), width=145, height=64, label="流程"),
        dict(id="button", kind="shape", at=dict(x=213, y=458), width=164, height=48, label="按钮",
             interaction=dict(version=1, kind="button", value="false")),
        {"id": "line", "kind": "connector", "routing": "orthogonal", "waypoints": [dict(x=168, y=555)],
         "from": dict(kind="free", point=dict(x=0, y=586)), "to": dict(kind="free", point=dict(x=350, y=586))},
        dict(id="calendar", kind="calendar", at=dict(x=462, y=252), width=560, height=418,
             month="2027-03", entries={"2027-03-01": "会议"}),
        dict(id="calc", kind="shape", at=dict(x=0, y=724), width=238, height=132,
             content=dict(kind="calculator", title="计算"), label="1+2")])
    page.locator("#project-picker").set_input_files({
        "name": "properties.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(project).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.locator("#fit").click()
    panel = page.locator("#mind-quick-panel")
    title = panel.locator("#mind-panel-title")
    day = panel.locator("#property-day-slot #calendar-editor")

    def read():
        return page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read',{detail:'full'})).structuredContent")

    def move(x, y):
        view, bounds = read()["viewport"], page.locator("#canvas").bounding_box()
        page.mouse.move(bounds["x"] + view["offset"]["x"] + x * view["zoom"],
                        bounds["y"] + view["offset"]["y"] + y * view["zoom"])

    # Hold through a painted frame. Checking the final click misses a transient parent or an empty day slot.
    def press(held):
        page.mouse.down()
        page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
        if held is None:
            assert not panel.is_visible()
            return
        visible = day if held in ("日期", "日程") else title
        assert visible.is_visible() and title.inner_text() == held, (held, title.inner_text())

    def pick(x, y, final, held=None):
        move(x, y)
        if held:
            press(held)
        else:
            page.mouse.down()
        page.mouse.up()
        expect(title).to_have_text(final)

    pick(825, 127, "甘特图任务", "甘特图任务")
    pick(85, 165, "里程碑", "甘特图任务")
    page.locator("#gantt-cell-editor").fill("交付")
    pick(95, 290, "单元格", "里程碑")
    pick(224, 355, "单元格", "单元格")
    expect(panel.locator("#mind-panel-topic")).to_contain_text("B2")
    pick(52, 493, "流程节点属性")
    panel.locator('[data-scope="label"]').click()
    pick(168, 555, "连接线属性", "节点文字")
    panel.locator('[data-scope="ends"]').click()
    pick(52, 493, "流程节点属性", "端点与拐点")
    pick(52, 493, "节点文字")
    page.locator(".inline-text").fill("更新节点")
    move(85, 790)
    press("节点文字")
    page.mouse.up()
    expect(page.get_by_role("textbox", name="计算卡片算式")).to_be_focused()
    expect(panel).to_be_hidden()
    move(95, 290)
    press(None)
    page.mouse.up()
    expect(title).to_be_visible()
    expect(title).to_have_text("单元格")

    pick(510, 355, "日程")
    day.get_by_role("textbox", name="单条日程").fill("会议改期")
    pick(564, 344, "日期", "日程")
    pick(648, 344, "日期", "日期")
    expect(panel.locator("#mind-panel-topic")).to_have_text("2027-03-03")
    page.locator(".mc-widget[data-id=button] .mc-grip").hover()
    press("日期")
    page.mouse.up()
    expect(page.locator(".mc-panel")).to_be_visible()
    expect(panel).to_be_hidden()
    objects = {row["id"]: row["object"] for row in read()["objects"]}
    assert objects["chart"]["tasks"][1]["text"] == "交付"
    assert objects["calendar"]["entries"]["2027-03-01"] == "会议改期"
    assert objects["node"]["label"] == "更新节点"

    pick(564, 344, "日期")
    move(648, 344)
    press("日期")
    page.locator("#canvas").dispatch_event("pointercancel", {"pointerId": 1, "pointerType": "mouse"})
    expect(title).to_have_text("日历")
    expect(day).to_be_hidden()
    page.mouse.up()
    pick(95, 290, "单元格")
    move(825, 127)
    press("甘特图任务")
    move(860, 127)
    page.mouse.up()
    expect(title).to_have_text("甘特图")
    chart = next(row["object"] for row in read()["objects"] if row["id"] == "chart")
    assert chart["tasks"][0]["date"] != "2027-03-01"
    page.close()


def verify_topic_wrapping(context, url):
    page = context.new_page()
    page.set_viewport_size({"width": 1000, "height": 800})
    page.goto(url)
    topics = [{"id": "root", "text": "计划"}]
    topics.extend({"id": side, "parentId": "root", "text": side, "side": side} for side in ("left", "right"))
    project = {"format": "mg-canvas.project", "version": 3, "id": "topic-wrap", "objects": [
        {"id": "map", "kind": "mindmap", "layout": "balanced", "origin": {"x": 0, "y": 0}, "topics": topics}]}
    page.locator("#project-picker").set_input_files({
        "name": "topic-wrap.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(project).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    canvas = page.locator("#canvas")
    field = page.get_by_role("textbox", name="脑图主题内容", exact=True)
    read = """async () => (await mgCanvasTools.callTool('canvas_read',
        {detail:'full', ids:['map']})).structuredContent"""
    title = "发布前确认各部门的审核记录和反馈意见。" * 3 + "\n" + "1" * 120

    def inward_edge(side):
        camera = page.evaluate(read)["viewport"]
        box = field.bounding_box()
        edge = box["x"] + (box["width"] if side == "left" else 0)
        return (edge - canvas.bounding_box()["x"] - camera["offset"]["x"]) / camera["zoom"]

    def press_root():
        origin = page.evaluate(read)["viewport"]["offset"]
        bounds = canvas.bounding_box()
        x, y = bounds["x"] + origin["x"], bounds["y"] + origin["y"]
        page.mouse.move(x, y)
        page.mouse.down()
        return x, y

    page.locator("#fit").click()
    panel = page.locator("#mind-quick-panel")
    heading = panel.locator("#mind-panel-title")
    x, y = press_root()
    # A completed click alone misses a whole-map inspector shown only while pressed.
    expect(heading).to_have_text("脑图主题")
    expect(panel.locator("#mind-panel-topic")).to_have_text("中心 · 计划")
    expect(panel.locator('[name="mindLayout"]')).to_have_count(0)
    page.mouse.up()
    expect(heading).to_have_text("脑图主题")
    expect(field).to_be_hidden()
    page.mouse.click(x, y)
    expect(field).to_have_value("计划")
    field.press("Escape")

    canvas.click(position={"x": 100, "y": 140})
    x, y = press_root()
    page.mouse.move(x + 80, y + 30, steps=4)
    page.mouse.up()
    expect(heading).to_have_text("脑图")
    assert page.evaluate(read)["objects"][0]["object"]["origin"] != {"x": 0, "y": 0}
    canvas.press("Control+z")
    assert page.evaluate(read)["objects"][0]["object"]["origin"] == {"x": 0, "y": 0}

    for side in ("left", "right"):
        page.locator("#fit").click()
        canvas.click(position=page.evaluate(read)["viewport"]["offset"])
        canvas.press("Arrow" + side.capitalize())
        canvas.press("F2")
        expect(field).to_have_value(side)
        before = inward_edge(side)
        field.fill(title)
        assert field.evaluate("""async e => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const line = parseFloat(getComputedStyle(e).lineHeight);
          return e.scrollWidth <= e.clientWidth + 1 && e.clientHeight >= line * 5;
        }""")
        assert abs(inward_edge(side) - before) < 1
        field.press("Enter")
        topic = page.evaluate(read)["objects"][0]["object"]["topics"][side]
        assert topic["text"] == title and "width" not in topic.get("appearance", {})
        canvas.press("Control+z")
        assert page.evaluate(read)["objects"][0]["object"]["topics"][side]["text"] == side
    page.close()


def verify_topic_connect(context, url):
    page = context.new_page()
    page.goto(url)
    topics = {
        name: {"id": name, "text": name, "childIds": children, "collapsed": False,
               "appearance": {"width": width}}
        for name, children, width in (("root", ["branch"], 126), ("branch", ["group"], 84),
                                      ("group", ["leaf"], 74), ("leaf", [], 110))
    }
    mind = {"id": "map", "kind": "mindmap", "origin": {"x": 0, "y": 0}, "rootId": "root", "layout": "right", "topics": topics}
    shape = {"id": "step", "kind": "shape", "shape": "rect", "at": {"x": 785, "y": -10},
             "width": 120, "height": 60, "rotation": 0, "cornerRadius": 8, "fill": "#dee9fd", "stroke": "#627ba8", "label": "流程步骤"}
    fixture = {"format": "mg-canvas.project", "version": 1, "assets": {}, "document": {
        "schemaVersion": 1, "id": "topic-connect", "theme": "paper", "assets": {},
        "order": ["map", "step"], "objects": {"map": mind, "step": shape},
    }}
    picker = page.locator("#project-picker")
    picker.set_input_files({"name": "topic-connect.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(fixture).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.locator("#fit").click()
    read = """async kind => (await mgCanvasTools.callTool('canvas_read', kind ? {kind} : {})).structuredContent"""
    camera = page.evaluate(read)["viewport"]
    canvas = page.locator("#canvas")
    bounds = canvas.bounding_box()

    def local(x, y):
        return [camera["offset"]["x"] + x * camera["zoom"], camera["offset"]["y"] + y * camera["zoom"]]

    def drag(source, target):
        page.mouse.move(source[0] + bounds["x"], source[1] + bounds["y"])
        page.mouse.down()
        page.mouse.move(target[0] + bounds["x"], target[1] + bounds["y"])
        page.mouse.up()

    # Fixed topic widths plus the three parent-to-child gaps give the outer underline tip.
    branch_left = 63 + 5 * 22
    leaf = local(branch_left + 84 + 2 * 22 + 74 + 2 * 22 + 110, 22)
    marker = """(point) => {
        const canvas = document.querySelector('#canvas'), r = canvas.width / canvas.clientWidth;
        const [x, y] = point;
        const pixels = canvas.getContext('2d').getImageData(Math.round((x + 1) * r), Math.round((y - 3) * r),
            Math.ceil(6 * r), Math.ceil(6 * r)).data;
        const accent = parseInt(getComputedStyle(canvas).getPropertyValue('--focus').trim().slice(1), 16);
        for (let i = 0; i < pixels.length; i += 4) {
            if (((pixels[i] << 16) | (pixels[i+1] << 8) | pixels[i+2]) === accent) return true;
        }
        return false;
    }"""
    assert not page.evaluate(marker, leaf)
    page.locator("#tool-connect").click()
    page.wait_for_function(marker, arg=leaf)
    step = local(785, 20)
    drag(leaf, step)
    first, = page.evaluate(read, "connector")["objects"]
    topic_anchor = {"kind": "anchor", "objectId": "map", "topicId": "leaf", "portId": "east"}
    step_anchor = {"kind": "anchor", "objectId": "step", "portId": "west"}
    assert first["from"] == topic_anchor and first["to"] == step_anchor
    drag(step, local(branch_left, 0))
    first, second = page.evaluate(read, "connector")["objects"]
    assert second["from"] == step_anchor
    assert second["to"] == {**topic_anchor, "topicId": "branch", "portId": "west"}
    page.locator("#desktop-history [data-workbench-command=undo]").click()
    assert [line["id"] for line in page.evaluate(read, "connector")["objects"]] == [first["id"]]
    with page.expect_download() as download:
        export_action(page, "project-export").click()
    saved = download.value.path().read_bytes()
    page.once("dialog", lambda dialog: dialog.accept())
    picker.set_input_files({"name": "topic-reopen.mgcanvas", "mimeType": "application/json", "buffer": saved})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    reopened, = page.evaluate(read, "connector")["objects"]
    assert reopened["from"] == topic_anchor and reopened["to"] == step_anchor

    page.locator("#fit").click()
    camera = page.evaluate(read)["viewport"]
    root_x, root_y = local(0, 0)
    root = {"x": root_x, "y": root_y}

    def toggle_connected_lines(enabled):
        page.locator("#desktop-settings-open").click()
        settings = page.locator("#desktop-settings")
        settings.get_by_role("button", name="操作与性能").click()
        switch = settings.get_by_role("switch", name="删除对象时一并删除连线")
        expect(switch).to_have_attribute("aria-checked", "false" if enabled else "true")
        switch.click()
        expect(switch).to_have_attribute("aria-checked", "true" if enabled else "false")
        settings.locator(".settings-close button").click()

    for key, follow in (("Delete", True), ("Backspace", True), (None, True), ("Delete", False)):
        if not follow:
            toggle_connected_lines(False)
        canvas.click(position=root, button="left" if key else "right")
        if key:
            page.keyboard.press(key)
            # Delete on the central topic first promotes selection to the whole map.
            assert page.evaluate(read, "mindmap")["objects"][0]["id"] == "map"
            page.keyboard.press(key)
        else:
            page.get_by_role("menuitem", name="选择整图", exact=True).click()
            canvas.press("Shift+F10")
            page.get_by_role("menuitem", name="删除整张脑图", exact=True).click()
        assert page.evaluate(read, "mindmap")["objects"] == []
        step, = page.evaluate(read, "shape")["objects"]
        assert step["id"] == "step"
        lines = page.evaluate(read, "connector")["objects"]
        if follow:
            assert lines == []
        else:
            detached, = lines
            assert detached["id"] == reopened["id"]
            assert detached["from"]["kind"] == "free" and detached["to"] == step_anchor
        expect(canvas).to_be_focused()
        page.keyboard.press("Control+z")
        restored, = page.evaluate(read, "mindmap")["objects"]
        assert restored["id"] == "map"
        assert page.evaluate(read, "connector")["objects"] == [reopened]
    toggle_connected_lines(True)
    page.close()


def native_menu(page, action):
    page.evaluate("action => window.dispatchEvent(new CustomEvent('mgcanvas-menu', {detail: action}))", action)


def verify_dock_keys(page, strip, labels):
    if strip == "main-tools":
        # The main rail keeps shortcut bindings accessible without permanent keycaps.
        keys = page.locator("#main-tools button.tool:visible > .dock-key")
        expect(keys).to_have_text(labels)
        for key in keys.all():
            assert key.evaluate("""key => {
                const button = key.closest("button");
                return key.getAttribute("aria-hidden") === "true" &&
                    button.getAttribute("aria-keyshortcuts").split(" ")[0] === key.textContent &&
                    button.dataset.dockHint.includes(key.textContent) && !button.title;
            }"""), (key.text_content(), page.viewport_size)
        expect(page.locator("#main-tools button:not(#creation-tools[data-open] button) > .dock-key:visible")).to_have_count(0)
        return
    keys = page.locator(f"#{strip} .dock-key:visible")
    expect(keys).to_have_text(labels)
    # A visible DOM node can still sit outside a scrolled toolbar or cover its icon or caption.
    for key in keys.all():
        assert key.evaluate("""key => {
            const button = key.closest('button'), box = button.getBoundingClientRect(), k = key.getBoundingClientRect();
            const hit = document.elementFromPoint(k.x + k.width/2, k.y + k.height/2);
            const separate = el => {
                const r = el.getBoundingClientRect();
                return r.right <= k.left || r.left >= k.right || r.bottom <= k.top || r.top >= k.bottom;
            };
            return button.contains(hit) && k.left >= box.left && k.right <= box.right && k.top >= box.top && k.bottom <= box.bottom
                && [...button.querySelectorAll('svg, span, i')].every(separate)
                && key.getAttribute('aria-hidden') === 'true'
                && button.getAttribute('aria-keyshortcuts').split(' ')[0].replace('Escape', 'Esc') === key.textContent;
        }"""), (strip, key.text_content(), page.viewport_size)


def verify_announcement_history(panel, compact=False):
    data = json.loads((ROOT / "app/announcements.json").read_bytes())
    log = panel.get_by_role("region", name="更新日志")
    entries = log.locator("details")
    search = log.get_by_role("searchbox", name="搜索更新日志")
    oldest = data["history"][-1]
    search.fill(oldest["version"])
    search.press("Enter")
    expect(search).to_be_focused()
    expect(entries).to_have_count(1)
    expect(entries.first.locator("summary")).to_contain_text(oldest["title"])
    search.fill("随桌面版提供命令行制图工具")
    expect(entries).to_have_count(1)
    expect(entries.first.locator("li")).to_have_text(oldest["changes"])
    search.fill("no-matching-release")
    expect(entries).to_have_count(0)
    expect(log).to_contain_text("没有匹配的更新")
    search.fill("")
    expect(entries).to_have_count(len(data["history"]) + bool(data["pending"]))
    expect(entries.first.locator("li").first).to_be_visible()
    expect(entries.first.locator("li")).to_have_text(data["pending"] or data["history"][0]["changes"])
    entries.first.locator("summary").click()
    expect(entries.first.locator("ul")).to_be_hidden()
    expect(entries.nth(1).locator("ul")).to_be_hidden()
    entries.nth(1).locator("summary").press("Enter")
    expect(entries.nth(1).locator("ul")).to_be_visible()
    entries.first.locator("summary").click()
    expect(entries.first.locator("ul")).to_be_visible()
    expect(entries.nth(1).locator("ul")).to_be_visible()
    links = panel.get_by_role("group", name="项目链接")
    top = links.bounding_box()
    last = entries.last
    last.locator("summary").click()
    expect(last.locator("li")).to_have_text(data["history"][-1]["changes"])
    last.locator("li").last.scroll_into_view_if_needed()
    expect(last.locator("li").last).to_be_in_viewport()
    if compact:
        links.scroll_into_view_if_needed()
    else:
        assert log.locator(".announcement-entries").evaluate(
            "e => e.scrollTop > 0 && e.clientHeight >= 80 && e.scrollWidth <= e.clientWidth")
        assert links.bounding_box() == top
    expect(panel.get_by_role("button", name="使用指南", exact=True)).to_be_in_viewport()


def verify_windows_announcement(page):
    toggle = page.get_by_role("button", name="公告", exact=True)
    panel = page.get_by_role("region", name="公告", exact=True)
    close = panel.get_by_role("button", name="关闭公告")
    wechat = panel.get_by_role("img", name="软件交流群微信加群二维码")
    qq = panel.get_by_role("img", name="软件交流群 QQ 加群二维码")
    expect(toggle).to_have_attribute("aria-expanded", "false")
    expect(panel).to_be_hidden()
    invite = json.loads((ROOT / "app/wechat-invite.json").read_bytes())
    deadline = page.evaluate("day => Date.parse(day + 'T00:00:00+08:00')", invite["expiresOn"])
    real_now = page.evaluate_handle("() => Date.now")
    try:
        page.evaluate("now => { Date.now = () => now; }", deadline - 60000)
        toggle.press("Enter")
        expect(toggle).to_have_attribute("aria-expanded", "true")
        expect(wechat).to_be_in_viewport(ratio=1)
        expect(qq).to_be_in_viewport(ratio=1)
        left, right = wechat.bounding_box(), qq.bounding_box()
        assert left["x"] + left["width"] < right["x"]
        assert abs(left["y"] - right["y"]) < min(left["height"], right["height"]) / 2
        page.keyboard.press("Tab")
        expect(close).to_be_focused()
        page.keyboard.press("Escape")
        expect(panel).to_be_hidden()
        expect(toggle).to_be_focused()

        toggle.click()
        wide = page.viewport_size
        page.set_viewport_size({"width": 375, "height": 760})
        expect(qq).to_be_in_viewport(ratio=1)
        expect(wechat).to_be_in_viewport(ratio=1)
        upper, lower = wechat.bounding_box(), qq.bounding_box()
        assert upper["y"] + upper["height"] < lower["y"]
        page.set_viewport_size(wide)
        for label, code, other in (("放大微信二维码", wechat, qq), ("放大 QQ 二维码", qq, wechat)):
            width = code.bounding_box()["width"]
            panel.get_by_role("button", name=label, exact=True).click()
            expect(other).to_be_hidden()
            expect(code).to_be_in_viewport(ratio=1)
            assert code.bounding_box()["width"] > width
            panel.get_by_role("button", name="返回更新日志").click()
            expect(panel.get_by_role("button", name=label, exact=True)).to_be_focused()
            expect(other).to_be_visible()
            expect(code).to_be_visible()
            expect(panel.get_by_role("region", name="更新日志")).to_be_visible()
        page.evaluate("now => { Date.now = () => now; document.dispatchEvent(new Event('visibilitychange')); }", deadline)
        expect(wechat).to_be_hidden()
        expect(qq).to_be_visible()
        close.click()
        expect(panel).to_be_hidden()

        toggle.click()
        expect(panel).to_contain_text("微信二维码已过期")
        expect(wechat).to_be_hidden()
        expect(qq).to_be_visible()
        expect(panel).to_contain_text("1128143826")
    finally:
        page.evaluate("now => { Date.now = now; }", real_now)
        real_now.dispose()

    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{
        async writeText(value) { desktopTestFiles.copied = value; }
    }})""")
    group = panel.get_by_role("button", name="复制群号")
    group.click()
    expect(group).to_have_text("已复制")
    assert page.evaluate("desktopTestFiles.copied") == "1128143826"
    repo = "https://github.com/lingy-Mg/MG-Canvas-Engine"
    for key, label, suffix in (("home", "GitHub 项目主页", ""), ("releases", "版本下载", "/releases"),
                               ("guide", "使用指南", "/blob/main/docs/Editing.md")):
        link = panel.get_by_role("button", name=label, exact=True)
        expect(link).to_have_attribute("title", repo + suffix)
        link.click()
        assert page.evaluate("desktopTestFiles.link") == {"resource": key}
        panel.get_by_role("button", name=f"复制{label}链接", exact=True).click()
        assert page.evaluate("desktopTestFiles.copied") == repo + suffix
    page.evaluate("() => {navigator.clipboard.writeText = async () => { throw Error('denied') }}")
    group.click()
    expect(panel.get_by_role("alert")).to_contain_text("请手动复制 1128143826")
    page.evaluate("delete navigator.clipboard")
    page.evaluate("desktopTestFiles.failLink = true")
    panel.get_by_role("button", name="版本下载", exact=True).click()
    expect(panel.get_by_role("alert")).to_contain_text(repo + "/releases")
    page.evaluate("delete desktopTestFiles.failLink")
    verify_announcement_history(panel)
    close.click()
    expect(toggle).to_be_focused()
    toggle.click()
    expect(panel.get_by_role("alert")).to_be_empty()
    expect(panel.locator("details").first.locator("summary")).to_be_in_viewport()
    expect(panel.locator("details").last.locator("ul")).to_be_hidden()
    page.locator("#canvas").click(position={"x": 550, "y": 100})
    expect(panel).to_be_hidden()


def verify_bottom_corners(page, size=38):
    width = page.viewport_size["width"]
    dock = page.locator("#main-tools").bounding_box()
    boxes = []
    for name, threshold in (("desktop-announcement-toggle", 840), ("desktop-history", 924),
                            ("main-tools", 0), ("desktop-theme-toggle", 840)):
        box = page.locator("#" + name).bounding_box()
        assert (box is not None) == (width >= threshold), (width, name, box)
        if box:
            if name != "main-tools":
                assert box["height"] == size, (width, name, box)
            boxes.append(box)
    assert len({b["y"] + b["height"] / 2 for b in boxes}) == 1, (width, boxes)
    assert all(a["x"] + a["width"] + 4 <= b["x"] for a, b in zip(boxes, boxes[1:])), (width, boxes)
    assert boxes[0]["x"] >= 0 and boxes[-1]["x"] + boxes[-1]["width"] <= width
    if width < 924:
        assert abs(dock["x"] * 2 + dock["width"] - width) < 1, (width, dock)
    else:
        assert boxes[0]["x"] + boxes[0]["width"] + max(8, 44 - size) == boxes[1]["x"]
    return dock


def verify_native_shell(page):
    expect(page.locator(".native-workspace #viewport")).to_be_visible()
    expect(page.locator(".header, #layers-panel, #toggle-layers, #save")).to_have_count(0)
    expect(page.get_by_role("banner", name="工作台菜单")).to_be_visible()
    verify_canvas_focus(page)
    verify_fullscreen(page, native=True)
    verify_zen(page, native=True)
    window = page.viewport_size
    canvas = page.locator("#canvas")
    navigation = page.locator("#canvas-navigation")
    zoom = navigation.get_by_role("group", name="缩放", exact=True)
    zoom_out, reset, zoom_in = (zoom.locator(selector) for selector in ("#zoom-out", "#zoom-reset", "#zoom-in"))
    ratio = reset.locator("#zoom-read")
    fit = navigation.locator("#fit")
    main_keys = ["V", "H", "R", "C", "M", "T", "P"]
    for width in (1280, 801, 800, 700, 650, 480, 400, 320):
        page.set_viewport_size({"width": width, "height": 420 if width <= 480 else window["height"]})
        visible_keys = {320: main_keys[:5], 400: main_keys[:6]}.get(width, main_keys)
        verify_dock_keys(page, "main-tools", visible_keys)
        if width >= 700:
            expect(page.locator("#main-tools .tool:visible")).to_have_count(15)
            expect(page.locator("#customize-dock")).to_be_visible()
            expect(page.locator("#main-tools .dock-history")).to_be_hidden()
        board = canvas.bounding_box()
        nav = navigation.bounding_box()
        assert 0 < nav["y"] - board["y"] <= 16, (width, board, nav)
        assert 0 < board["x"] + board["width"] - nav["x"] - nav["width"] <= 16, (width, board, nav)
        expect(page.locator("#timer-toggle")).to_have_count(0)
        gap = [(board["x"] + nav["x"]) / 2, nav["y"] + nav["height"] / 2]
        assert canvas.evaluate("(el, [x, y]) => document.elementFromPoint(x, y) === el", gap), width
        minus, percent, plus = (button.bounding_box() for button in (zoom_out, reset, zoom_in))
        assert minus["x"] + minus["width"] == percent["x"]
        assert percent["x"] + percent["width"] == plus["x"]
        dock = page.locator(".main-tools").bounding_box()
        assert 0 < board["y"] + board["height"] - dock["y"] - dock["height"] <= 16, (width, board, dock)
        for button in (fit, zoom_out, reset, zoom_in, page.locator("#tool-select")):
            point = button.bounding_box()
            x, y = point["x"] + point["width"] / 2, point["y"] + point["height"] / 2
            assert button.evaluate("(el, [x, y]) => el.contains(document.elementFromPoint(x, y))", [x, y]), width
    page.locator("#toggle-creation").click()
    expect(page.locator("#creation-tools")).to_be_visible()
    creation = page.locator("#creation-tools").bounding_box()
    assert creation["y"] + creation["height"] <= dock["y"], (creation, dock)
    verify_dock_keys(page, "main-tools", main_keys)
    page.locator("#tool-shapes").click()
    expect(canvas).to_be_focused()
    verify_dock_keys(page, "shape-palette", ["R", "L"])
    expect(page.locator("#shape-process")).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("Escape")
    page.keyboard.press("r")
    expect(page.locator("#shape-process")).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("l")
    expect(page.locator("#flow-help")).to_contain_text("自由直线")
    page.keyboard.press("Escape")
    page.set_viewport_size(window)
    page.locator("#tool-hand").click()
    page.keyboard.press("p")
    expect(page.locator("#ink-main-color")).to_be_visible()
    verify_dock_keys(page, "main-tools", main_keys)
    page.keyboard.press("v")
    page.locator("#tool-select").press("Enter")
    page.keyboard.press("Tab")
    expect(page.locator("#tool-hand")).to_be_focused()
    expect(page.locator("#dock-hint strong")).to_have_text("平移")
    expect(page.locator("#dock-hint kbd")).to_have_text("H")

    reset.click()
    expect(ratio).to_have_text("100%")
    zoom_out.hover()
    expect(navigation).to_have_css("opacity", "1")
    zoom_out.click()
    expect(ratio).to_have_text("80%")
    page.mouse.move(window["width"] / 2, window["height"] / 2)
    expect(navigation).to_have_css("opacity", "1")
    fit.press("Tab")
    expect(zoom_out).to_be_focused()
    expect(navigation).to_have_css("opacity", "1")
    zoom_in.click()
    expect(ratio).to_have_text("100%")
    native_menu(page, "zoom-in")
    expect(ratio).to_have_text("125%")
    reset.click()
    expect(ratio).to_have_text("100%")
    zoom_in.click()
    fit.click()
    expect(ratio).to_have_text("100%")
    zoom_out.click()
    canvas.press("0")
    expect(ratio).to_have_text("100%")

    expect(page.locator('#diagnostics, #view-settings, [data-workbench-command="view-options"]')).to_have_count(0)
    theme = page.locator("#desktop-theme-toggle")
    verify_windows_announcement(page)
    expect(theme).to_have_accessible_name("切换到浅色模式")
    assert page.evaluate("desktopTestFiles.themes.at(-1)") == "dark"
    theme.click()
    expect(theme).to_have_accessible_name("切换到深色模式")
    theme.press("Space")
    expect(page.locator("html")).to_have_attribute("data-workspace-theme", "dark")
    theme.click()
    expect(page.locator("html")).to_have_attribute("data-workspace-theme", "light")
    assert page.evaluate("localStorage.getItem('mg-canvas:workspace-theme')") == "light"
    assert page.evaluate("desktopTestFiles.themes.at(-1)") == "light"
    page.emulate_media(forced_colors="active")
    page.wait_for_function("() => desktopTestFiles.themes.at(-1) === null")
    page.emulate_media(forced_colors="none")
    page.wait_for_function("() => desktopTestFiles.themes.at(-1) === 'light'")
    more = page.locator("#desktop-more")
    settings = page.get_by_role("dialog", name="设置")
    expect(page.locator("#desktop-settings [data-setting]")).to_have_count(0)
    reads = page.evaluate("[desktopTestFiles.settingsReads, desktopTestFiles.draftReads.length]")
    toolbar_action(page).click()
    nav = settings.get_by_role("navigation", name="设置分类")
    expect(nav.get_by_role("button")).to_have_count(8)
    appearance = nav.get_by_role("button", name="常用设置", exact=True)
    controls = nav.get_by_role("button", name="操作与性能", exact=True)
    expect(appearance).to_have_attribute("aria-current", "page")
    expect(settings.locator("#theme-light")).to_be_checked()
    expect(settings.locator("#canvas-double-click, #share-default-name, .file-icons")).to_have_count(0)
    appearance.press("ArrowDown")
    expect(nav.get_by_role("button", name="画布样式")).to_be_focused()
    background = settings.get_by_role("radiogroup", name="画布背景")
    expect(background.get_by_role("radio")).to_have_count(6)
    expect(background.get_by_role("radio", name="点阵")).to_be_checked()
    background.get_by_role("radio", name="空白").check()
    expect(settings.locator(".theme-preview .background-pattern")).to_have_count(0)
    background.get_by_role("radio", name="方格").check()
    expect(settings.locator(".theme-preview .background-pattern")).to_have_count(3)
    background.get_by_role("radio", name="点阵").check()
    controls.click()
    expect(settings.get_by_role("switch", name="减少编辑动效")).not_to_be_checked()
    controls.press("ArrowDown")
    selection = nav.get_by_role("button", name="选择与分组")
    expect(selection).to_be_focused()
    selection.press("ArrowDown")
    expect(nav.get_by_role("button", name="创作与输入")).to_be_focused()
    canvas_settings = settings.get_by_role("region", name="创作与输入")
    expect(canvas_settings.locator("#canvas-double-click")).to_have_value("text")
    expect(canvas_settings.get_by_role("switch", name="保留空白文本框")).not_to_be_checked()
    expect(canvas_settings.locator(".creation-styles summary")).to_be_visible()
    canvas_settings.locator(".latex-entry").click()
    expect(page.locator("#latex-enabled")).not_to_be_checked()
    page.keyboard.press("Escape")
    expect(settings).to_be_visible()
    expect(canvas_settings.locator(".latex-entry")).to_be_focused()
    search = settings.get_by_role("searchbox", name="搜索设置")
    page.keyboard.press("Control+f")
    expect(search).to_be_focused()
    search.fill("默认")
    expect(settings.locator(".creation-styles summary")).to_be_visible()
    name = settings.locator("#share-default-name")
    name.fill("小林")
    expect(settings.locator(".settings-name-preview")).to_have_text("小林")
    search.fill("不存在的设置")
    expect(settings.get_by_text("没有找到匹配的设置")).to_be_visible()
    expect(name).to_be_hidden()
    settings.get_by_role("button", name="清空搜索").click()
    expect(search).to_be_focused()
    expect(canvas_settings).to_be_visible()
    nav.get_by_role("button", name="共享").click()
    expect(name).to_have_value("小林")
    name.fill("")
    search.fill("笔压")
    assert page.evaluate("[desktopTestFiles.settingsReads, desktopTestFiles.draftReads.length]") == reads
    search.dispatch_event("keydown", {"key": "Escape", "isComposing": True})
    expect(search).to_have_value("笔压")
    search.press("Enter")
    expect(settings.locator(".pressure-entry")).to_be_focused()
    page.keyboard.press("Enter")
    expect(page.locator("#pressure-settings")).to_be_visible()
    page.keyboard.press("Escape")
    expect(settings.locator(".pressure-entry")).to_be_focused()
    expect(search).to_have_value("笔压")
    page.keyboard.press("Escape")
    expect(search).to_have_value("")
    expect(search).to_be_focused()
    search.fill("恢复草稿")
    expect(settings.locator(".settings-no-drafts")).to_have_text("暂无可恢复的草稿")
    search.fill("缩略图")
    expect(settings.get_by_role("switch", name="显示画板缩略图")).to_be_visible()
    search.fill("草稿")
    expect(settings.locator(".settings-no-drafts")).to_be_visible()
    assert page.evaluate("[desktopTestFiles.settingsReads, desktopTestFiles.draftReads.length]") == [n + 1 for n in reads]
    search.fill("后台预热")
    warm = settings.get_by_role("switch", name="后台预热")
    expect(warm).to_have_attribute("aria-checked", "false")
    search.fill("开机自启")
    login = settings.get_by_role("switch", name="开机自动预热")
    expect(login).to_be_disabled()
    expect(warm).to_be_enabled()
    warm.click()
    expect(warm).to_have_attribute("aria-checked", "true")
    expect(settings.locator("#desktop-prewarm-hint")).to_contain_text("托盘图标已启用")
    expect(login).to_have_attribute("aria-checked", "false")
    login.click()
    expect(login).to_have_attribute("aria-checked", "true")
    expect(settings.locator("#desktop-login-hint")).to_contain_text("已登记")
    warm.click()
    expect(warm).to_have_attribute("aria-checked", "false")
    expect(login).to_be_disabled()
    expect(login).to_have_attribute("aria-checked", "false")
    appearance.click()
    settings.get_by_role("radio", name="跟随系统").check()
    controls.click()
    frame_debug = settings.get_by_role("switch", name="帧率调试")
    cap, meter = settings.locator("#frame-rate"), page.locator("#viewport > #frame-meter")
    expect(frame_debug).not_to_be_checked()
    expect(cap).to_be_hidden()
    expect(meter).to_have_count(0)
    frame_debug.press("Space")
    expect(frame_debug).to_be_checked()
    expect(cap).to_be_in_viewport(ratio=.99)
    cap.select_option("60")
    assert page.evaluate("localStorage.getItem('mg-canvas:workspace-frame-rate')") == "60"
    page.emulate_media(color_scheme="dark")
    page.wait_for_function("() => desktopTestFiles.themes.at(-1) === 'dark'")
    page.emulate_media(color_scheme="light")
    page.wait_for_function("() => desktopTestFiles.themes.at(-1) === 'light'")
    snap = settings.get_by_role("switch", name="拖动吸附")
    expect(snap).not_to_be_checked()
    snap.press("Space")
    expect(snap).to_be_checked()
    expect(snap).to_be_focused()
    assert page.evaluate("localStorage.getItem('mg-canvas:workspace-drag-snap')") == "on"
    snap.press("Space")
    expect(snap).not_to_be_checked()
    settings.get_by_role("button", name="关闭设置").click()
    expect(settings).to_be_hidden()
    expect(more).to_be_focused()
    expect(meter).to_be_visible()
    expect(meter).to_have_css("pointer-events", "none")
    assert meter.evaluate("""meter => {
        const box=meter.getBoundingClientRect();
        return document.elementFromPoint(box.x+box.width/2, box.y+box.height/2)?.id === 'canvas';
    }""")
    toolbar_action(page).click()
    expect(settings.get_by_role("radio", name="跟随系统")).to_be_checked()
    controls.click()
    frame_debug.click()
    expect(cap).to_be_hidden()
    expect(meter).to_have_count(0)
    settings.get_by_role("button", name="关闭设置").click()
    tools = page.get_by_role("group", name="快捷操作")
    expect(tools.locator('[data-workbench-command="save"]')).to_have_count(0)
    export, = tools.get_by_role("button").all()
    expect(export).to_have_accessible_name("导出")
    expect(export).to_have_attribute("title", "导出")
    expect(export).to_have_text("")
    history = page.locator("#desktop-history")
    for button, (label, key) in zip(history.get_by_role("button").all(), (
        ("撤销", "Z"), ("重做", "Y"),
    ), strict=True):
        expect(button).to_have_accessible_name(label)
        expect(button).to_have_attribute("title", f"{label}（Ctrl+{key}）")
        expect(button).to_have_attribute("aria-keyshortcuts", f"Control+{key}")
    brand = page.locator("#desktop-start")
    for size in (window, {"width": 1121, "height": 720}, {"width": 960, "height": 600},
                 {"width": 761, "height": 420}, {"width": 760, "height": 420},
                 {"width": 561, "height": 420}, {"width": 521, "height": 420}, {"width": 520, "height": 420},
                 {"width": 441, "height": 420},
                 {"width": 400, "height": 420}, {"width": 320, "height": 400}):
        page.set_viewport_size(size)
        caption = page.get_by_role("group", name="窗口控制")
        expect(brand.locator(".brand-mark")).to_be_visible()
        expect(brand.locator(".brand-wordmark")).to_be_visible(visible=size["width"] > 760)
        order = [brand, page.get_by_role("navigation", name="主菜单"), *tools.get_by_role("button").all(),
                 page.locator(".desktop-toolbar-project"), more, caption]
        boxes = [item.bounding_box() for item in order]
        assert all(boxes), (size, boxes)
        assert all(left["x"] + left["width"] <= right["x"] for left, right in zip(boxes, boxes[1:])), (size, boxes)
        for label in ("最小化", "最大化", "关闭窗口"):
            box = caption.get_by_role("button", name=label).bounding_box()
            assert box and box["y"] == 0 and box["x"] + box["width"] <= size["width"], (size, label, boxes)
        dock = verify_bottom_corners(page)
        buttons = [page.locator("#toggle-mind-properties").bounding_box(), navigation.bounding_box()]
        find = page.locator("#board-find").bounding_box()
        if find:
            buttons.insert(1, find)
        assert all(b["height"] == 38 for b in buttons), (size, buttons)
        for left, right in zip(buttons, buttons[1:]):
            assert left["y"] == right["y"] and left["x"] + left["width"] + 8 == right["x"], (size, buttons)
        if size["width"] <= 400:
            # An already open announcement remains usable as its launcher disappears.
            page.set_viewport_size({"width": 960, "height": size["height"]})
            page.locator("#desktop-announcement-toggle").click()
            page.set_viewport_size(size)
            panel = page.locator("#desktop-announcement")
            expect(panel).to_be_visible()
            assert panel.evaluate("e => e.scrollWidth <= e.clientWidth")
            assert panel.bounding_box()["y"] >= 0
            qq = panel.get_by_role("img", name="软件交流群 QQ 加群二维码")
            qq.scroll_into_view_if_needed()
            expect(qq).to_be_in_viewport(ratio=1)
            panel.get_by_role("button", name="放大 QQ 二维码", exact=True).click()
            expect(qq).to_be_in_viewport()
            panel.get_by_role("button", name="返回更新日志").click()
            verify_announcement_history(panel, compact=True)
            page.keyboard.press("Escape")
            expect(panel).to_be_hidden()
            for mode in ("shapes", "sticky"):
                if not page.locator("#tool-" + mode).is_visible():
                    page.locator("#toggle-creation").click()
                page.locator("#tool-" + mode).click()
                palette = page.locator(".secondary-tools:visible").bounding_box()
                assert palette["y"] + palette["height"] + 4 <= dock["y"], (size, palette, dock)
                canvas.press("Escape")
        toolbar_action(page).click()
        expect(settings).to_be_visible()
        box = settings.bounding_box()
        assert box["y"] + box["height"] <= size["height"]
        assert settings.evaluate("e => e.scrollWidth <= e.clientWidth")
        assert 0 <= box["x"] and box["x"] + box["width"] <= size["width"], (size, box)
        for tab in nav.get_by_role("button").all():
            tab.click()
            assert settings.locator(".settings-content").evaluate("e => e.scrollWidth <= e.clientWidth")
        expect(name).to_have_value("")
        page.keyboard.press("Escape")
        expect(settings).to_be_hidden()
        expect(more).to_be_focused()
    page.set_viewport_size(window)
    more.press("Enter")
    page.locator("#desktop-settings-open").press("Enter")
    expect(settings).to_be_visible()
    settings.get_by_role("button", name="关闭设置").click()
    expect(settings).to_be_hidden()
    expect(more).to_be_focused()


def verify_windows_toolbar_commands(context, url, invoke_on, encoded):
    page = context.new_page()
    page.goto(url + "?window=project-toolbar")
    assert invoke_on(page, "open", fileName=FIXTURE.name, encoded=encoded, fileId="toolbar-file")["ok"]

    def read():
        return invoke_on(page, "call", name="canvas_read", arguments={"ids": ["flow-submit"]})

    tools = page.get_by_role("group", name="快捷操作")
    history = page.locator("#desktop-history")
    undo = history.get_by_role("button", name="撤销", exact=True)
    redo = history.get_by_role("button", name="重做", exact=True)
    expect(undo).to_be_disabled()
    expect(redo).to_be_disabled()
    initial = read()
    original = initial["objects"][0]["label"]
    label = "顶栏编辑"
    change = invoke_on(page, "call", name="canvas_edit", arguments={
        "baseRevision": initial["revision"], "operationId": "toolbar-edit", "operations": [
            {"op": "update", "id": "flow-submit", "fields": {"label": label}},
        ],
    })
    assert change["ok"], change
    expect(undo).to_be_enabled()
    expect(redo).to_be_disabled()
    undo.click()
    assert read()["objects"][0]["label"] == original
    expect(undo).to_be_disabled()
    expect(redo).to_be_enabled()
    redo.click()
    assert read()["objects"][0]["label"] == label
    expect(redo).to_be_disabled()
    canvas = page.locator("#canvas")
    canvas.press("Control+z")
    assert read()["objects"][0]["label"] == original
    canvas.press("Control+y")
    assert read()["objects"][0]["label"] == label

    view = invoke_on(page, "call", name="canvas_view", arguments={"action": "locate", "ids": ["flow-submit"]})["viewport"]
    node = initial["objects"][0]
    canvas.click(position={
        "x": view["offset"]["x"] + view["zoom"] * (node["at"]["x"] + node["width"] / 2),
        "y": view["offset"]["y"] + view["zoom"] * (node["at"]["y"] + node["height"] / 2),
    })
    canvas.press("F2")
    inline = page.locator(".node-editor textarea")
    expect(inline).to_be_focused()
    inline.press(TEXT_END)
    inline.press("x")
    expect(inline).to_have_value(label + "x")
    inline.press("ControlOrMeta+z")
    expect(inline).to_have_value(label)
    inline.press("Meta+Shift+z" if sys.platform == "darwin" else "Control+y")
    expect(inline).to_have_value(label + "x")
    inline.press("Escape")
    label += "x"
    assert read()["objects"][0]["label"] == label

    # With the inspector open the usable canvas center stays fixed during a toolbar zoom.
    expect(page.locator("#mind-quick-panel")).to_be_visible()
    before = read()
    view = before["viewport"]
    assert 0 < view["usableWidth"] < view["width"]
    page.locator("#zoom-in").click()
    after = read()
    assert after["revision"] == before["revision"] and after["selection"] == before["selection"]
    enlarged = after["viewport"]
    assert enlarged["zoom"] > view["zoom"]
    for axis, center in (("x", view["usableWidth"] / 2), ("y", view["height"] / 2)):
        anchor = (center - view["offset"][axis]) / view["zoom"]
        assert abs(anchor * enlarged["zoom"] + enlarged["offset"][axis] - center) < 1e-6
    page.locator("#zoom-out").click()

    page.locator("#desktop-file").click()
    manual = page.locator('#desktop-file-center [data-workbench-command="save"]')
    expect(manual).to_have_attribute("aria-keyshortcuts", "Control+S")
    manual.click()
    page.wait_for_function("() => desktopTestFiles.saves.length === 1")
    save = page.evaluate("desktopTestFiles.saves[0]")
    assert save["fileId"] == "toolbar-file" and save["mode"] == "current", save
    assert project_payload(save["encoded"])["document"]["objects"]["flow-submit"]["label"] == label
    page.evaluate("fileName => desktopTestFiles.finish({fileId: 'toolbar-file', fileName})", FIXTURE.name)
    expect(page.locator("#status")).to_have_text("已保存到工程文件")
    verify_zen_editing(page, read, label)
    page.close()
    print("Windows toolbar verified layouts, settings focus, save, and canvas and text history.")


def verify_zen_editing(page, read, label):
    bar, canvas = page.locator("#zen-toolbar"), page.locator("#canvas")
    panel = page.locator("#mind-quick-panel")
    expect(panel).to_be_visible()
    before = read()
    toolbar_action(page, "#zen-mode").click()
    expect(panel).to_be_hidden()
    assert read()["revision"] == before["revision"]
    canvas.press("F2")
    field = page.locator(".node-editor textarea")
    expect(field).to_be_focused()
    field.dispatch_event("compositionstart")
    field.press("Shift+F11")
    expect(bar).to_be_visible()
    field.dispatch_event("compositionend")
    field.fill("沉浸编辑")
    canvas.click(position={"x": 30, "y": 50})
    expect(page.locator("#text-format-bar")).to_be_hidden()
    assert read()["objects"][0]["label"] == "沉浸编辑"
    bar.get_by_role("button", name="撤销").click()
    assert read()["objects"][0]["label"] == label
    bar.get_by_role("button", name="重做").click()
    assert read()["objects"][0]["label"] == "沉浸编辑"
    expect(bar.locator(":scope > [data-zen-command=save]")).to_have_count(0)
    page.locator("#zen-tool-picker").click()
    bar.get_by_role("button", name="保存").click()
    page.wait_for_function("() => desktopTestFiles.saves.length === 2")
    saved = page.evaluate("desktopTestFiles.saves.at(-1).encoded")
    assert project_payload(saved)["document"]["objects"]["flow-submit"]["label"] == "沉浸编辑"
    page.evaluate("fileName => desktopTestFiles.finish({fileId: 'toolbar-file', fileName})", FIXTURE.name)
    expect(page.locator("#status")).to_have_text("已保存到工程文件")
    page.locator("#zen-tool-picker").click()
    page.locator("#zen-tools").get_by_role("button", name="图形", exact=True).click()
    expect(page.locator("#shape-palette")).to_be_hidden()
    expect(page.locator("#zen-tool-picker")).to_have_accessible_name("选择工具，当前为图形")
    box = canvas.bounding_box()
    page.mouse.move(box["width"] / 2, box["y"] + box["height"] - 34)
    page.mouse.down()
    page.keyboard.press("Shift+F11")
    expect(bar).to_be_visible()
    page.mouse.up()
    expect(panel).to_be_hidden()
    canvas.press("Shift+F11")
    expect(panel).to_be_visible()
    page.locator("#toggle-mind-properties").click()
    canvas.press("Shift+F11")
    canvas.press("Shift+F11")
    expect(panel).to_be_hidden()


def verify_windows_file_center(page):
    center = page.locator("#desktop-file-center")
    brand = page.get_by_role("button", name="图个明白，查看最近画板")
    brand.press("Enter")
    expect(center.get_by_role("heading", name="最近打开", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    expect(center).to_be_hidden()
    expect(brand).to_be_focused()

    trigger = page.locator("#desktop-file")
    trigger.press("Enter")
    expect(center.get_by_role("heading", name="最近打开", exact=True)).to_be_visible()
    expect(page.locator(".desktop-brand .brand-mark")).to_have_js_property("naturalWidth", 128)
    create = center.locator('[data-workbench-command="project-new"]')
    expect(create).to_have_css("background-color", "rgb(255, 96, 0)")
    expect(create).to_have_css("color", "rgb(23, 22, 20)")
    expect(center.get_by_text("版本 98.76.54", exact=True)).to_be_visible()
    assert page.evaluate("desktopTestFiles.versionReads") == 1
    expect(center.get_by_role("button", name="返回画板")).to_be_focused()
    expect(center.get_by_role("button", name="最近打开", exact=True)).to_have_attribute("aria-current", "page")
    expect(page.locator("#viewport")).to_have_attribute("inert", "")
    caption = page.get_by_role("group", name="窗口控制")
    caption.get_by_role("button", name="最小化").click()
    assert page.evaluate("desktopTestFiles.minimizeRequests") == 1
    caption.get_by_role("button", name="最大化").click()
    expect(caption.get_by_role("button", name="还原窗口")).to_be_visible()
    expect(center).to_be_visible()
    caption.get_by_role("button", name="还原窗口").click()
    expect(caption.get_by_role("button", name="最大化")).to_be_visible()
    for command in ("project-new", "open-project", "project-open", "mind-import-file"):
        expect(center.locator(f'[data-workbench-command="{command}"]')).to_be_visible()
    expect(center.locator(".desktop-projects strong")).to_have_text("最近使用的工程")
    expect(center.locator(".desktop-projects small")).to_have_text("C:/Boards")
    original_size = page.viewport_size
    for width in (1280, 760, 400, 320):
        page.set_viewport_size({"width": width, "height": 720})
        assert center.locator("#desktop-file-content").evaluate("node => node.scrollWidth === node.clientWidth")
    page.set_viewport_size(original_size)
    recent = "C:/Boards/最近使用的工程.mgcanvas"
    center.get_by_role("button", name="最近使用的工程.mgcanvas").click()
    expect(center).to_be_hidden()
    assert page.evaluate("desktopTestFiles.openCalls.at(-1).recent") == recent

    trigger.click()
    center.get_by_role("button", name="恢复", exact=True).click()
    expect(center.get_by_text("没有可恢复的未命名画板。")).to_be_visible()
    center.get_by_role("button", name="导出", exact=True).click()
    expect(center.get_by_role("heading", name="导出画板", exact=True)).to_be_visible()
    expect(center.get_by_role("button", name="PowerPoint")).to_be_visible()
    ai = center.get_by_role("navigation", name="文件操作").get_by_role("button", name="AI 使用指南", exact=True)
    ai.press("Enter")
    expect(ai).to_have_attribute("aria-current", "page")
    expect(center.get_by_role("heading", name="如何使用 AI", exact=True)).to_be_visible()
    expect(center.get_by_role("heading", name="导出画板", exact=True)).to_have_count(0)
    expect(center.get_by_role("heading", name="让 AI 操作当前画板")).to_be_visible()
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    center.get_by_role("button", name="复制 Codex 安装命令").click()
    expect(center.get_by_text("已复制", exact=True)).to_be_visible()
    assert page.evaluate("navigator.clipboard.readText()") == (
        "npx skills add lingy-Mg/MG-Canvas-Engine --skill mg-canvas-diagrams -a codex --copy"
    )
    center.get_by_role("button", name="复制 Claude Code 安装命令").click()
    expect(center.get_by_text("已复制", exact=True)).to_have_count(2)
    assert page.evaluate("navigator.clipboard.readText()") == (
        "npx skills add lingy-Mg/MG-Canvas-Engine --skill mg-canvas-diagrams -a claude-code --copy"
    )
    size = page.viewport_size
    page.set_viewport_size({"width": 320, "height": 400})
    content = center.locator("#desktop-file-content")
    assert content.evaluate("el => el.scrollWidth === el.clientWidth")
    expect(center.get_by_role("button", name="复制示例提示词")).to_be_enabled()
    center.get_by_role("button", name="复制对话画板提示词").click()
    prompt = page.evaluate("navigator.clipboard.readText()")
    assert "$mg-canvas-diagrams" in prompt and "另存为 .mgcanvas" in prompt
    center.get_by_role("button", name="复制建图提示词").click()
    assert "examples/review-ops.json" in page.evaluate("navigator.clipboard.readText()")
    center.get_by_role("button", name="复制素材提示词").click()
    assert "GIF 和 PDF" in page.evaluate("navigator.clipboard.readText()")
    center.get_by_role("button", name="复制完整指南链接").click()
    assert page.evaluate("navigator.clipboard.readText()").endswith("/docs/AI-CLI.md")
    page.set_viewport_size(size)
    page.keyboard.press("Escape")
    expect(center).to_be_hidden()
    expect(trigger).to_be_focused()
    expect(page.locator("#viewport")).not_to_have_attribute("inert", "")
    page.locator("#desktop-export").click()
    expect(center.get_by_role("heading", name="导出画板", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator("#desktop-export")).to_be_focused()

    page.keyboard.press("Control+o")
    assert page.evaluate("desktopTestFiles.openCalls.at(-1).recent ?? null") is None


def verify_windows_canvas_menus(page, invoke):
    shots = ROOT / "dist/qa/desktop-menus"
    shots.mkdir(parents=True, exist_ok=True)
    nav = page.get_by_role("navigation", name="主菜单")
    canvas = page.locator("#canvas")
    edit, arrange = (nav.get_by_text(label, exact=True) for label in ("编辑", "排列"))
    expect(nav.locator("summary")).to_have_text(["编辑", "排列"])

    def command(key):
        return nav.locator(f'[data-workbench-command="{key}"]')

    def run(trigger, key):
        trigger.click()
        command(key).click()
        expect(nav.locator("details[open]")).to_have_count(0)
        expect(canvas).to_be_focused()

    def snapshot():
        return project_payload(invoke("snapshot")["encoded"])["document"]

    page.evaluate("""() => { Object.defineProperty(navigator, "clipboard", {value:{
        async write(items) { if(window.rejectCut) throw Error("denied"); window.copied = items; },
        async read() { return window.copied; }
    }}); }""")
    edit.press("ArrowDown")
    expect(command("paste")).to_be_focused()
    for key in ("undo", "redo"):
        expect(command(key)).to_have_count(0)
    for key in ("copy", "cut", "delete", "duplicate", "select-all"):
        expect(command(key)).to_be_disabled()
    page.keyboard.press("ArrowRight")
    expect(command("front")).to_be_disabled()
    page.keyboard.press("Escape")
    expect(arrange).to_be_focused()
    for width in (320, 480, 520):
        page.set_viewport_size({"width": width, "height": 380})
        for trigger in (edit, arrange):
            trigger.click()
            popup = nav.locator("details[open] .header-popover")
            expect(popup.locator("button").first).to_be_visible()
            box = popup.bounding_box()
            assert 0 <= box["x"] and box["x"] + box["width"] <= width and box["y"] + box["height"] <= 380
            assert popup.evaluate("e => e.scrollWidth <= e.clientWidth")
            page.keyboard.press("Escape")
            expect(trigger).to_be_focused()
    page.set_viewport_size({"width": 1280, "height": 800})
    project = {"format": "mg-canvas.project", "version": 3, "id": "menu-test", "objects": [
        {"id": key, "kind": "shape", "at": {"x": x, "y": y}, "width": 140, "height": 64, "label": label}
        for key, x, y, label in (("a", 0, 0, "提交需求"), ("b", 176, 85, "确认方案"), ("c", 448, 30, "安排开发"))
    ]}
    result = invoke("open", fileName="需求评审.mgcanvas", encoded=json.dumps(project), fileId="canvas-menus")
    assert result["ok"], result
    initial = snapshot()
    view = invoke("call", name="canvas_read")["viewport"]
    canvas.click(position={k: view["offset"][k] + n * view["zoom"] for k, n in (("x", 70), ("y", 32))})
    arrange.click()
    expect(command("back")).to_be_disabled()
    expect(command("left")).to_be_disabled()
    command("front").click()
    assert snapshot()["order"] == ["b", "c", "a"]
    canvas.press("Control+z")
    run(edit, "select-all")
    page.locator("#toggle-mind-properties").click()
    page.locator("#zoom-reset").click()
    page.mouse.move(640, 500)
    page.mouse.down(button="right")
    page.mouse.move(875, 610, steps=6)
    page.mouse.up(button="right")
    arrange.click()
    for key in ("zoom-in", "zoom-out", "zoom-reset", "fit"):
        expect(command(key)).to_have_count(0)
    expect(command("distribute-x")).to_be_enabled()
    expect(command("same-size")).to_be_enabled()
    expect(command("stack-y")).to_be_enabled()
    command("middle").hover()
    page.screenshot(path=shots / "arrange.png")
    command("middle").click()
    assert len({obj["at"]["y"] for obj in snapshot()["objects"].values()}) == 1
    run(arrange, "distribute-x")
    assert snapshot()["objects"]["b"]["at"]["x"] == 224
    canvas.press("Control+z")
    canvas.press("Control+z")
    assert snapshot() == initial
    page.locator("#desktop-theme-toggle").click()
    edit.click()
    expect(command("copy")).to_have_attribute("aria-keyshortcuts", "Control+C")
    command("copy").hover()
    page.screenshot(path=shots / "edit.png")
    command("copy").click()
    page.wait_for_function("() => !!window.copied")
    run(edit, "paste")
    expect(page.locator("#status")).to_contain_text("已粘贴画布对象")
    assert len(snapshot()["order"]) == 6
    page.evaluate("window.rejectCut = true")
    run(edit, "cut")
    expect(page.locator("#canvas-notice")).to_contain_text("未删除对象")
    assert len(snapshot()["order"]) == 6
    page.evaluate("window.rejectCut = false")
    run(edit, "cut")
    expect(page.locator("#status")).to_contain_text("已剪切所选对象")
    assert snapshot() == initial
    run(edit, "select-all")
    run(edit, "duplicate")
    assert len(snapshot()["order"]) == 6
    run(edit, "delete")
    assert snapshot() == initial
    canvas.press("Control+z")
    assert len(snapshot()["order"]) == 6
    canvas.press("Control+z")
    run(edit, "select-all")
    run(arrange, "group")
    assert len(snapshot()["flowGroups"]["members"]) == 1
    run(arrange, "ungroup")
    assert not snapshot().get("flowGroups", {}).get("members")
    run(edit, "select-all")
    arrange.click()
    command("wrap-section").click()
    assert any(item["kind"] == "section" for item in snapshot()["objects"].values())
    print("Windows menus verified selection, ordering, alignment, clipboard, undo, focus and narrow layouts.")


def verify_desktop_onboarding(page, url, invoke_on):
    shots = ROOT / "dist/qa/onboarding"
    shots.mkdir(parents=True, exist_ok=True)
    expect(page.locator(".practice-welcome")).to_be_visible()
    # Onboarding shares the initial preferences read. The menu mounts on first use.
    expect(page.locator("#desktop-file-center")).to_have_count(1)
    expect(page.locator("#desktop-file-return")).to_have_count(0)
    assert page.evaluate("[desktopTestFiles.settingsReads, desktopTestFiles.versionReads]") == [1, 0]
    expect(page.locator(".practice-welcome .brand-mark")).to_have_js_property("naturalWidth", 128)
    expect(page.locator(".practice-welcome .practice-art svg")).to_be_visible()
    page.screenshot(path=shots / "welcome.png")
    with page.expect_popup() as popup:
        page.get_by_role("button", name="开始练习").click()
    practice = popup.value
    guide = practice.locator(".practice-guide")
    expect(guide).to_have_attribute("data-practice-step", "select")
    expect(guide).to_contain_text("第 1 步，共 3 步")
    expect(page.locator(".practice-welcome")).to_have_count(0)
    target = practice.locator("#practice-target")
    expect(target).to_be_visible()
    expect(guide.locator("li")).to_have_count(3)
    expect(guide.locator("[aria-current=step]")).to_contain_text("选中「人手」分支")
    assert guide.evaluate("el => el.scrollHeight <= el.clientHeight")
    edge = guide.bounding_box()["x"] + guide.bounding_box()["width"]
    assert edge < target.bounding_box()["x"]
    practice.screenshot(path=shots / "select-people.png")
    box = target.bounding_box()
    practice.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    expect(guide).to_have_attribute("data-practice-step", "add")
    expect(guide).to_contain_text("第 2 步，共 3 步")
    expect(guide.locator("[data-complete]")).to_have_count(1)
    expect(guide.locator("kbd")).to_have_text("Tab")
    assert edge < practice.locator("#topic-quick-child").bounding_box()["x"]
    practice.screenshot(path=shots / "add-child.png")
    practice.locator("#topic-quick-child").click()
    field = practice.locator("textarea.inline-text")
    expect(guide).to_have_attribute("data-practice-step", "write")
    expect(guide.locator("[aria-current=step] kbd")).to_have_text("Enter")
    expect(field).to_be_focused()
    assert edge < field.bounding_box()["x"]
    field.dispatch_event("compositionstart")
    field.fill("补充书券")
    field.press("Enter")
    expect(guide).to_have_attribute("data-practice-step", "write")
    field.dispatch_event("compositionend")
    practice.wait_for_timeout(70)  # The candidate-confirmation Enter belongs to the IME.
    field.press("Enter")
    expect(guide).to_have_attribute("data-practice-step", "save")
    expect(guide).to_contain_text("第 3 步，共 3 步")
    expect(practice.locator("#flow-help")).to_be_hidden()
    expect(guide.locator("[data-complete]")).to_have_count(2)
    expect(guide.locator(".practice-seal")).to_have_count(0)
    page.evaluate("localStorage.setItem('mg-canvas:workspace-theme', 'light')")
    expect(practice.locator("html")).to_have_attribute("data-workspace-theme", "light")
    practice.screenshot(path=shots / "save-practice.png")
    page.evaluate("localStorage.removeItem('mg-canvas:workspace-theme')")
    practice.wait_for_function("() => desktopTestFiles.checkpoints.length > 0")
    assert practice.evaluate("desktopTestFiles.saves.length") == 0
    save = guide.get_by_role("button", name="保存练习", exact=True)
    save.click()
    practice.wait_for_function("() => desktopTestFiles.saves.length === 1")
    assert practice.evaluate("desktopTestFiles.saves[0].mode") == "choose"
    practice.evaluate("desktopTestFiles.finish(null)")
    expect(guide).to_have_attribute("data-practice-step", "save")
    expect(guide.locator(".practice-seal")).to_have_count(0)
    expect(save).to_be_enabled()
    practice.keyboard.press("Control+s")
    practice.wait_for_function("() => desktopTestFiles.saves.length === 2")
    encoded = practice.evaluate("desktopTestFiles.saves[1].encoded")
    path = "C:/Boards/换书日练习.mgcanvas"
    practice.evaluate("path => desktopTestFiles.finish({fileId:'practice-file',fileName:'换书日练习.mgcanvas',filePath:path})", path)
    expect(guide).to_have_attribute("data-practice-step", "done")
    expect(guide).to_contain_text(path)
    expect(guide.locator(".practice-seal")).to_be_visible()
    practice.screenshot(path=shots / "practice-complete.png")
    with practice.expect_popup() as popup:
        practice.get_by_role("button", name="新建自己的画板").click()
    blank = popup.value
    expect(blank.locator("#canvas")).to_be_visible()
    expect(blank.locator(".practice-welcome, .practice-guide")).to_have_count(0)
    expect(guide).to_have_count(0)
    opened = invoke_on(blank, "open", fileId="reopened", fileName="换书日练习.mgcanvas", encoded=encoded)
    assert opened["ok"], opened
    board = project_payload(invoke_on(blank, "snapshot")["encoded"])["document"]
    topics = board["objects"]["prep"]["topics"]
    assert any(topics[id]["text"].strip() == "补充书券" for id in topics["people"]["childIds"])
    blank.locator("#desktop-file").click()
    with blank.expect_popup() as popup:
        blank.get_by_role("button", name="入门练习").click()
    replay = popup.value
    guide = replay.locator(".practice-guide")
    expect(guide).to_have_attribute("data-practice-step", "select")
    replay.set_viewport_size({"width": 400, "height": 500})
    replay.wait_for_function("""() => {
        const target = document.querySelector('#practice-target').getBoundingClientRect();
        const guide = document.querySelector('.practice-guide').getBoundingClientRect();
        return target.top > guide.bottom && target.left >= 0 && target.right <= innerWidth &&
          guide.bottom <= document.querySelector('#viewport').getBoundingClientRect().top;
    }""")
    expect(guide.locator("li:visible")).to_have_count(1)
    replay.get_by_role("button", name="定位到人手").click()
    expect(guide).to_have_attribute("data-practice-step", "add")
    replay.screenshot(path=shots / "narrow-guide.png")
    replay.locator("#canvas").press("Tab")
    expect(guide).to_have_attribute("data-practice-step", "write")
    replay.locator("textarea.inline-text").press("Escape")
    expect(guide).to_have_attribute("data-practice-step", "add")
    guide.get_by_role("button", name="新增子主题").click()
    expect(guide).to_have_attribute("data-practice-step", "write")
    replay.locator("textarea.inline-text").fill("放弃练习的修改")
    replay.locator("textarea.inline-text").press("Enter")
    expect(guide).to_have_attribute("data-practice-step", "save")
    replay.get_by_role("button", name="退出引导").click()
    expect(replay.locator(".practice-guide")).to_have_count(0)
    replay.locator("#desktop-close").click()
    close_dialog = replay.get_by_role("dialog", name="保存当前画板？")
    close_dialog.get_by_role("button", name="不保存", exact=True).click()
    replay.wait_for_function("() => desktopTestFiles.closeRequests === 1")
    assert replay.evaluate("desktopTestFiles.saves.length") == 0
    assert project_payload(invoke_on(blank, "snapshot")["encoded"])["document"] == board
    for window in (replay, blank, practice):
        window.close()
    # A file-window launch must leave the first blank launch eligible.
    page.evaluate("localStorage.removeItem('mg-canvas:book-swap-welcome-v1')")
    direct = page.context.new_page()
    direct.goto(url + "?window=project-from-file")
    invoke_on(direct, "snapshot")
    expect(direct.locator(".practice-welcome")).to_have_count(0)
    direct.goto(url + "?window=project-blank-direct")
    direct.get_by_role("button", name="直接使用空白画板").click()
    expect(direct.locator("#canvas")).to_be_focused()
    direct.reload()
    invoke_on(direct, "snapshot")
    expect(direct.locator(".practice-welcome")).to_have_count(0)
    direct.close()

    page.evaluate("localStorage.removeItem('mg-canvas:book-swap-welcome-v1')")
    opted_out = page.context.new_page()
    opted_out.goto(url + "?window=project-blank-opt-out")
    opted_out.get_by_role("button", name="不再显示").press("Enter")
    expect(opted_out.locator("#canvas")).to_be_focused()
    expect(opted_out.locator(".practice-welcome")).to_have_count(0)
    # The explicit preference also suppresses a future welcome with a fresh seen marker.
    opted_out.evaluate("localStorage.removeItem('mg-canvas:book-swap-welcome-v1')")
    opted_out.close()
    later = page.context.new_page()
    later.goto(url + "?window=project-blank-later")
    invoke_on(later, "snapshot")
    expect(later.locator(".practice-welcome")).to_have_count(0)
    later.locator("#desktop-file").click()
    with later.expect_popup() as popup:
        later.get_by_role("button", name="入门练习").click()
    expect(popup.value.locator(".practice-guide")).to_have_attribute("data-practice-step", "select")
    popup.value.close()
    later.close()


def install_windows_bridge(context):
    # Exercise the official Tauri JS wrapper against a queue in this isolated context.
    context.add_init_script("""{
      // Match the mocked Windows host even when Chrome runs on macOS.
      Object.defineProperty(navigator, 'platform', {value: 'Win32'});
      Object.defineProperty(navigator, 'userAgentData', {value: {platform: 'Windows'}});
      const state = {next: null, serial: 0, jobs: [], replies: new Map(), recovery: new Map(),
        preferences: {openMode: "newWindow", startup: "blank", prewarm: false, pinStartAtLogin:false, fileIcon:"branch", thumbnails:false,
          fileDisplayInstalled:true, recentProjects: ["C:/Boards/最近使用的工程.mgcanvas"]}};
      const currentView = () => ({label: new URLSearchParams(location.search).get("window") || "main"});
      const files = window.desktopTestFiles = {
        saves: [], checkpoints: [], bindings: [], draftReads: [], settingsReads: 0, versionReads: 0, exports: {}, themes: [], openCalls: [], closeRequests: 0,
        maximized: false, fullscreen: false, alwaysOnTop: false, minimizeRequests: 0,
        finish(result, error) {
          const save = state.save;
          state.save = undefined;
          if (error) save.reject(error);
          else save.resolve(result && {filePath: "C:/Boards/" + result.fileName, ...result});
        },
      };
      if (currentView().label === "project-open-first-frame") {
        // A hidden WebView2 can suppress animation frames while the project is opening.
        Object.defineProperty(document, "hidden", {value: true, configurable:true});
        const raf=window.requestAnimationFrame, pending=[];
        window.requestAnimationFrame = callback => pending.push(callback);
        files.show = () => {
          window.requestAnimationFrame=raf;
          delete document.hidden;
          pending.splice(0).forEach(callback=>requestAnimationFrame(callback));
          document.dispatchEvent(new Event("visibilitychange"));
          window.dispatchEvent(new Event("focus"));
        };
        const decode=window.createImageBitmap;
        files.decodes=0;
        window.createImageBitmap=(...args)=>{files.decodes++;return decode(...args);};
        const drawImage = CanvasRenderingContext2D.prototype.drawImage;
        // Count completed bitmap decodes in the PNG preview worker too.
        const send = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function(data,...rest){
          if(data?.source instanceof Blob && data.source.type==="image/png"){
            this.addEventListener("message",({data})=>{
              if(data instanceof ImageBitmap || data?.bitmap instanceof ImageBitmap)files.decodes++;
            },{once:true});
          }
          return send.call(this,data,...rest);
        };
        files.paintedImages = 0;
        CanvasRenderingContext2D.prototype.drawImage = function (...args) {
          drawImage.apply(this, args);
          if (this.canvas.id === "canvas") files.paintedImages++;
        };
      }
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: {get currentWebview() { return currentView(); }, get currentWindow() { return currentView(); }},
        invoke: (command, args, options) => {
        if (command === "plugin:app|version") {
          files.versionReads++;
          return Promise.resolve("98.76.54");
        }
        if (command === "plugin:window|is_always_on_top") return Promise.resolve(files.alwaysOnTop);
        if (command === "plugin:window|set_always_on_top") {
          files.alwaysOnTop = args.value;
          return Promise.resolve();
        }
        if (command === "plugin:window|is_maximized") return Promise.resolve(files.maximized);
        if (command === "plugin:window|is_fullscreen") return Promise.resolve(files.fullscreen);
        if (command === "plugin:window|set_fullscreen") {
          files.fullscreen = args.value;
          return Promise.resolve();
        }
        if (command === "plugin:window|minimize") {
          files.minimizeRequests++;
          return Promise.resolve();
        }
        if (command === "plugin:window|toggle_maximize") {
          files.maximized = !files.maximized;
          return Promise.resolve();
        }
        if (command === "plugin:window|set_theme") {
          files.themes.push(args.value);
          return Promise.resolve();
        }
        if (command === "desktop_pins") return window.desktopPinTest?.(args) ?? Promise.resolve([]);
        if (command === "desktop_share") return window.shareTest?.(args.action) ?? Promise.resolve(null);
        if (command === "open_sticky_link") {
          (files.stickyLinks ??= []).push(args);
          return Promise.resolve();
        }
        if (command === "desktop_open_link") {
          if (files.failLink) return Promise.reject(Error("No browser"));
          files.link = args;
          return Promise.resolve();
        }
        if (command === "desktop_new_project") {
          const prefix = args.practice ? "project-practice-" : "project-blank-";
          window.open("/index.html?window=" + prefix + crypto.randomUUID(), "_blank");
          return Promise.resolve();
        }
        if (command === "desktop_open_project") {
          files.openCalls.push(args);
          return Promise.resolve(args.copy ? files.imported : {ok: false, code: "CANCELLED"});
        }
        if (command === "desktop_placement") {
          if (files.stallPlacement && !args.check) return new Promise(() => {});
          return Promise.resolve({bounds: {x: 20, y: 30, width: 980, height: 720, maximized: false}});
        }
        if (command === "desktop_close_project") {
          files.closeRequests++;
          files.keptDraft = args.keepDraft;
          return Promise.resolve();
        }
        if (command === "desktop_project_settings") {
          files.settingsReads++;
          if (args.change) state.preferences[args.change.key] = args.change.value;
          if (!state.preferences.prewarm) state.preferences.startAtLogin = false;
          return Promise.resolve({...state.preferences, trayActive:state.preferences.prewarm,
            blankStart: currentView().label === "main" || currentView().label.startsWith("project-blank-")});
        }
        if ((command === "desktop_save_project" || command === "desktop_checkpoint") && args instanceof ArrayBuffer) {
          const offset = 4 + new DataView(args).getUint32(0, true);
          const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(args, 4, offset - 4)));
          const bytes = new Uint8Array(args, offset);
          if (bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4) throw Error("Expected raw ZIP project bytes");
          args = {...meta, encoded: "MG-CANVAS-ZIP/1" + String.fromCharCode(10) + bytes.toBase64()};
        }
        if (command === "desktop_save_project") {
          if (state.save) throw Error("Overlapping desktop saves");
          if (args.checkpoint) {
            const saved = state.recovery.get(args.fileId);
            if (args.encoded || saved?.receipt !== args.checkpoint) throw Error("Expected a current checkpoint receipt without an archive");
            args = {...args, encoded:saved.encoded};
          } else if (args.fileId && args.mode === "current" && args.encoded) {
            state.recovery.set(args.fileId, {receipt:null, encoded:args.encoded});
          }
          files.saves.push(args);
          return new Promise((resolve, reject) => { state.save = {resolve, reject}; });
        }
        if (command === "desktop_export_document") {
          const format = options.headers['x-mgcanvas-format'];
          if (files.cancelNextExport) {
            files.cancelNextExport = false;
            return Promise.resolve(null);
          }
          files.exports[format] = Array.from(args);
          const title = decodeURIComponent(options.headers['x-mgcanvas-title']);
          const extension = format === "mgcanvas-editable" ? "mgcanvas" : format;
          return Promise.resolve(`${title}.${extension}`);
        }
        if (command === "desktop_checkpoint") {
          files.checkpoints.push(args);
          const receipt = args.fileId && !args.draft ? String(files.checkpoints.length) : null;
          if (args.fileId) state.recovery.set(args.fileId, {receipt, encoded:args.encoded ?? state.recovery.get(args.fileId)?.encoded});
          return Promise.resolve({warning:null,checkpoint:receipt});
        }
        if (command === "desktop_bind_project") {
          files.bindings.push(args);
          return Promise.resolve();
        }
        if (command === "desktop_drafts") {
          if (args?.action === "trash") return Promise.resolve([]);
          files.draftReads.push(args?.draftId ?? null);
          return Promise.resolve([]);
        }
        if (command === "desktop_project_update") return {kind: "current"};
        if (command === "desktop_project_data") {
          const incoming = files.projectData?.[args.fileId];
          if (!incoming) throw Error("Unexpected project data request");
          delete files.projectData[args.fileId];
          return new TextEncoder().encode(incoming).buffer;
        }
        if (command === "desktop_next") {
          if (state.next) throw Error("Overlapping desktop polls");
          return state.jobs.length ? state.jobs.shift() : new Promise(resolve => { state.next = resolve; });
        }
        if (command !== "desktop_complete") throw Error(command);
        const reply = state.replies.get(args.id);
        if (!reply) throw Error("Unexpected completion: " + args.id);
        state.replies.delete(args.id);
        reply(args.result);
      }};
      window.desktopTest = ([action, args]) => new Promise(resolve => {
        const id = String(++state.serial);
        const job = {id, action, args};
        state.replies.set(id, resolve);
        if (state.next) {
          const next = state.next;
          state.next = null;
          next(job);
        } else state.jobs.push(job);
      });
    }""")


def verify_desktop_bridge(context, url):
    install_windows_bridge(context)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    dialogs = []
    page.on("dialog", lambda dialog: (dialogs.append(dialog.message), dialog.dismiss()))
    page.goto(url)

    def invoke_on(target, action, **args):
        return target.evaluate("""request => Promise.race([
          window.desktopTest(request),
          new Promise((_, reject) => setTimeout(() => reject(Error("Desktop request timed out: " + request[0])), 10000))
        ])""", [action, args])

    def invoke(action, **args):
        return invoke_on(page, action, **args)

    verify_desktop_version_fallback(context, url, invoke_on)
    verify_desktop_onboarding(page, url, invoke_on)
    first_frame = context.new_page()
    first_frame.goto(url + "?window=project-open-first-frame")
    picture = ROOT / "docs/fixtures/M5AE-Image-Cache.mgcanvas"
    first_frame.evaluate("text => { desktopTestFiles.projectData = {'first-frame-file': text}; }", picture.read_text(encoding="utf-8"))
    result = invoke_on(first_frame, "open", fileName=picture.name, hasData=True,
                       fileId="first-frame-file", firstFrame=True)
    assert result["ok"], result
    assert first_frame.evaluate("desktopTestFiles.decodes === 0 && desktopTestFiles.paintedImages === 0")
    # The camera can change before the first visible rAF. Only the new viewport needs pixels.
    assert invoke_on(first_frame, "call", name="canvas_view", arguments={"action": "fit", "ids": ["isolated"]})["ok"]
    first_frame.evaluate("desktopTestFiles.show()")
    # A cached viewport can be drawn before the first image finishes decoding.
    wait_media(first_frame, "desktopTestFiles.paintedImages > 0 && desktopTestFiles.decodes > 0")
    assert first_frame.evaluate("desktopTestFiles.decodes") == 1, first_frame.evaluate("[desktopTestFiles.decodes,desktopTestFiles.paintedImages]")
    assert invoke_on(first_frame, "call", name="canvas_view", arguments={"action": "fit", "ids": ["remote"]})["ok"]
    wait_media(first_frame, "desktopTestFiles.decodes === 2")
    first_frame.close()
    verify_startup_media(context, url)
    verify_startup_prompts(context, url, invoke_on)

    encoded = FIXTURE.read_text(encoding="utf-8")
    expected = json.loads(encoded)
    original = expected["document"]["objects"]["flow-submit"]["label"]
    assert not project_payload(invoke("snapshot")["encoded"])["document"]["order"]
    assert page.evaluate("desktopTestFiles.draftReads") == [None]
    verify_native_shell(page)
    assert page.evaluate("desktopTestFiles.draftReads") != []
    verify_windows_file_center(page)
    verify_windows_toolbar_commands(context, url, invoke_on, encoded)
    verify_shared_workbench(context, url, invoke_on, encoded)
    menus = context.new_page()
    menus.emulate_media(reduced_motion="reduce")
    menus.on("pageerror", lambda error: errors.append(str(error)))
    menus.goto(url + "?window=project-menus")
    invoke_on(menus, "snapshot")
    verify_sticky_links(menus, native=True)
    verify_card_edges(menus)
    verify_windows_canvas_menus(menus, lambda action, **args: invoke_on(menus, action, **args))
    verify_desktop_animation(menus, lambda action, **args: invoke_on(menus, action, **args))
    menus.close()
    # Return to the main editor after the multi-window checks. Canvas encoding
    # and recovery writes may otherwise be throttled in a background tab.
    page.bring_to_front()
    opened = invoke("open", fileName=FIXTURE.name, encoded="\ufeff" + encoded, fileId="original-file")
    assert opened["ok"], opened
    expect(page.locator("#status")).to_contain_text("项目已打开")
    expect(page.locator("#canvas")).to_be_focused()
    expect(page.locator("#project-title")).to_have_text(expected.get("title", FIXTURE.stem))
    native_menu(page, "save")
    expect(page.locator("#status")).to_have_text("保存中…")
    page.wait_for_function("() => desktopTestFiles.saves.length === 1")
    assert page.evaluate("desktopTestFiles.saves[0].fileId") == "original-file"
    page.evaluate("fileName => desktopTestFiles.finish({fileId: 'original-file', fileName})", FIXTURE.name)
    expect(page.locator("#status")).to_have_text("已保存到工程文件")
    assert {tool["name"] for tool in invoke("tools")["tools"]} == {
        "canvas_read", "canvas_edit", "canvas_draw_flow", "canvas_history", "canvas_view",
        "canvas_snapshot", "canvas_audit", "canvas_media", "canvas_plan"}

    def snapshot():
        reply = invoke("snapshot")
        assert reply["ok"] and reply["fileName"] == FIXTURE.name, reply
        project = project_payload(reply["encoded"])
        # The archive writer timestamps each new export of the same revision.
        project.pop("savedAt", None)
        return reply["revision"], project

    def read():
        return invoke("call", name="canvas_read", arguments={"ids": ["flow-submit", "flow-first", "mind-booking", "qa-picture"]})

    revision, project = snapshot()
    assert revision == opened["revision"] == read()["revision"]
    assert project["document"] == expected["document"] and project["assets"] == expected["assets"]
    assert {item["kind"] for item in read()["objects"]} == {"shape", "connector", "mindmap", "image"}
    page.evaluate("localStorage.setItem('mg-canvas:untitled-close','desktop')")
    verify_auto_named_desktop(page, invoke_on)
    page.evaluate("localStorage.removeItem('mg-canvas:untitled-close')")
    verify_calendar_desktop(context, url)
    verify_new_desktop_project(page, invoke_on)
    verify_editable_desktop_save(context, url, invoke_on)
    verify_autosave_thumbnails(context, url, invoke_on)
    assert snapshot() == (revision, project)
    assert invoke("open", fileName="invalid.mgcanvas", encoded="{}")["code"] == "INVALID"
    # Preserve PNG container framing but corrupt its compressed image payload.
    corrupt = json.loads(encoded)
    asset_id, image = next(iter(corrupt["assets"].items()))
    damaged = bytearray(base64.b64decode(image))
    start = damaged.index(b"IDAT") + 4
    damaged[start:start+2] = b"\x00\x00"
    corrupt["assets"][asset_id] = base64.b64encode(damaged).decode()
    # A damaged image is recoverable. Open a detached copy and retain the
    # original bytes without ever binding the damaged file for autosave.
    rescued = context.new_page()
    rescued.goto(url + "?window=project-rescue")
    result = invoke_on(rescued, "open", fileName="invalid-image.mgcanvas", encoded=json.dumps(corrupt), fileId="invalid-image")
    assert result["ok"] and "恢复副本" in result["fileName"], result
    assert rescued.evaluate("desktopTestFiles.bindings.at(-1).fileId") is None
    assert project_payload(invoke_on(rescued, "snapshot")["encoded"])["assets"] == corrupt["assets"]
    rescued.close()
    page.bring_to_front()
    assert snapshot() == (revision, project)

    ops = [{"op": "update", "id": "flow-submit", "fields": {"label": "桌面 API 修改"}}]
    batch = {"baseRevision": revision, "operationId": "desktop-edit", "operations": ops}
    remote = invoke("call", name="canvas_edit", arguments=batch)
    assert remote["ok"] and not remote["replayed"], remote
    assert read()["objects"][0]["label"] == "桌面 API 修改"
    stale = invoke("call", name="canvas_edit", arguments={**batch, "operationId": "desktop-stale"})
    assert stale["code"] == "STALE", stale

    view = invoke("call", name="canvas_view", arguments={"action": "locate", "ids": ["flow-submit"]})["viewport"]
    node = project["document"]["objects"]["flow-submit"]
    page.locator("#canvas").click(position={
        "x": view["offset"]["x"] + view["zoom"] * (node["at"]["x"] + node["width"] / 2),
        "y": view["offset"]["y"] + view["zoom"] * (node["at"]["y"] + node["height"] / 2),
    })
    open_object_section(page, "节点文字")
    label = page.get_by_role("textbox", name="节点文字", exact=True)
    current_project = json.dumps(snapshot()[1])
    label.focus()
    label.dispatch_event("compositionstart")
    label.fill("桌面手动草稿")
    busy = invoke("open", fileName=FIXTURE.name, encoded=current_project, fileId="busy-file")
    assert busy["code"] == "BUSY" and "INSPECTOR_DRAFT" in busy["blockingReasons"], busy
    assert snapshot()[1]["document"]["objects"]["flow-submit"]["label"] == "桌面 API 修改"
    label.dispatch_event("compositionend")
    label.press("Enter")
    assert read()["objects"][0]["label"] == "桌面手动草稿"
    current = read()["revision"]
    replay = invoke("call", name="canvas_edit", arguments=batch)
    assert replay["replayed"] and replay["revision"] == current and replay["appliedRevision"] == remote["appliedRevision"]
    page.locator("#canvas").focus()
    assert read()["objects"][0]["label"] == "桌面手动草稿"
    history = invoke("call", name="canvas_history", arguments={
        "baseRevision": current, "operationId": "desktop-undo", "action": "undo"})
    assert history["ok"], history
    assert read()["objects"][0]["label"] == "桌面 API 修改"
    native_menu(page, "undo")
    assert read()["objects"][0]["label"] == original
    native_menu(page, "redo")
    assert read()["objects"][0]["label"] == "桌面 API 修改"
    # Check recovery while it is current. Exports can exceed the idle-save
    # delay, at which point this bridge deliberately holds the next disk write.
    expect(page.locator("#status")).to_contain_text("已自动保存恢复文件")
    checkpoint = page.evaluate("desktopTestFiles.checkpoints.findLast(item => item.fileId === 'original-file' && item.encoded)")
    assert checkpoint, "The project did not write a full recovery checkpoint."
    downloads = []
    page.on("download", lambda download: downloads.append(download.suggested_filename))
    page.evaluate("desktopTestFiles.cancelNextExport = true")
    native_menu(page, "project-export")
    page.wait_for_function("() => desktopTestFiles.cancelNextExport === false")
    assert not page.evaluate("desktopTestFiles.exports.mgcanvas")
    native_menu(page, "project-export")
    expect(page.locator("#canvas-notice")).to_have_text("已导出工程 · " + FIXTURE.name)
    saved = project_payload(bytes(page.evaluate("desktopTestFiles.exports.mgcanvas")))
    latest_revision, latest = snapshot()
    assert latest_revision == read()["revision"]
    assert latest["document"] == saved["document"]
    assert latest["assets"] == saved["assets"] == expected["assets"]
    native_menu(page, "project-export-editable")
    page.wait_for_function("() => Array.isArray(desktopTestFiles.exports['mgcanvas-editable'])")
    editable = json.loads(bytes(page.evaluate("desktopTestFiles.exports['mgcanvas-editable']")))
    assert editable["format"] == "mg-canvas.project" and editable["id"] == saved["document"]["id"]
    assert {obj["id"] for obj in editable["objects"]} == set(saved["document"]["objects"])
    native_menu(page, "project-export-markdown")
    expect(page.locator("#canvas-notice")).to_have_text("已导出 Markdown · " + FIXTURE.stem + ".md")
    markdown = bytes(page.evaluate("desktopTestFiles.exports.md")).decode("utf-8")
    assert markdown.startswith(f"# {FIXTURE.stem}\n")
    assert "- 桌面 API 修改 → 审核" in markdown and "### 会议室预约" in markdown
    assert expected["assets"]["asset-1"] in markdown
    native_menu(page, "project-export-png")
    png = page.get_by_role("dialog", name="导出画板为 PNG")
    expect(png).to_be_visible()
    width, height = map(int, png.locator("#png-export-size").inner_text().removesuffix(" 像素").split(" × "))
    png.get_by_role("combobox", name="导出倍率").select_option("2")
    png.get_by_role("button", name="导出…").click()
    expect(page.locator("#canvas-notice")).to_have_text("已导出 PNG · " + FIXTURE.stem + ".png")
    assert png_size(bytes(page.evaluate("desktopTestFiles.exports.png"))) == (2 * width, 2 * height)
    native_menu(page, "project-export-html")
    expect(page.locator("#canvas-notice")).to_have_text("已导出 HTML · " + FIXTURE.stem + ".html")
    html = bytes(page.evaluate("desktopTestFiles.exports.html")).decode("utf-8")
    assert html.startswith("<!doctype html>") and expected["assets"]["asset-1"] in html
    assert not downloads, downloads
    assert latest_revision == read()["revision"]
    recovered = project_payload(checkpoint["encoded"])
    assert recovered["document"] == latest["document"] and recovered["assets"] == latest["assets"]
    page.evaluate("bytes => localStorage.setItem('mg-canvas-engine:m1:board', bytes)", encoded)
    page.reload()
    assert not project_payload(invoke("snapshot")["encoded"])["document"]["order"]

    draft_value = "正在编辑的草稿"
    args = {"fileName":FIXTURE.name, "encoded":encoded, "fileId":"resumed-file",
            "recovery":{"encoded":json.dumps(latest), "copyOnly":False,
                        "draft":{"target":{"kind":"label", "id":"flow-submit"},
                                 "value":draft_value, "start":2, "end":5}}}
    start_open = "args => { window.recoveryOpen = desktopTest(['open', args]); }"
    page.evaluate(start_open, args)
    dialog = page.get_by_role("dialog", name="发现工程恢复文件")
    expect(dialog).to_be_visible()
    dialog.get_by_role("button", name="取消").click()
    assert page.evaluate("window.recoveryOpen")["code"] == "CANCELLED"
    page.evaluate("""() => {
      document.addEventListener('focusin', event => {
        const field = event.target;
        if (field instanceof HTMLTextAreaElement && field.getAttribute('aria-label') === '流程节点名称') {
          window.draftAtFirstFocus ??= [field.value, field.selectionStart, field.selectionEnd, event.isTrusted];
        }
      }, true);
    }""")
    page.evaluate(start_open, args)
    dialog.get_by_role("button", name="恢复编辑").click()
    restored = page.evaluate("window.recoveryOpen")
    assert restored["ok"] and read()["objects"][0]["label"] == "桌面 API 修改"
    draft = page.get_by_role("textbox", name="流程节点名称")
    expect(draft).to_have_value(draft_value)
    expect(draft).to_be_focused()
    first_focus = page.evaluate("window.draftAtFirstFocus")
    assert first_focus == [draft_value, 2, 5, True], first_focus
    page.keyboard.press("ControlOrMeta+a")
    assert draft.evaluate("field => [field.selectionStart, field.selectionEnd]") == [0, len(draft_value)]
    assert snapshot()[1]["assets"] == expected["assets"]
    page.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
    expect(page.locator("#status")).to_have_text("保存中…")
    page.wait_for_function("() => desktopTestFiles.saves.length === 1")
    assert page.evaluate("desktopTestFiles.saves[0].mode") == "current"
    saved_label = project_payload(page.evaluate("desktopTestFiles.saves[0].encoded"))["document"]["objects"]["flow-submit"]["label"]
    assert saved_label == draft_value
    page.evaluate("fileName => desktopTestFiles.finish({fileId: 'resumed-file', fileName})", FIXTURE.name)
    page.wait_for_function("() => desktopTestFiles.closeRequests === 1")
    assert invoke("call", name="canvas_edit", arguments=batch)["code"] == "STALE"
    assert not errors and not dialogs, (errors, dialogs)
    page.close()

    legacy = context.new_page()
    legacy.goto(url)
    assert not project_payload(invoke_on(legacy, "snapshot")["encoded"])["document"]["order"]
    native_menu(legacy, "desktop-legacy-open")
    expect(legacy.locator("#status")).to_contain_text("项目已打开")
    assert project_payload(invoke_on(legacy, "snapshot")["encoded"])["document"] == expected["document"]
    assert legacy.evaluate("localStorage.getItem('mg-canvas-engine:m1:board')") == encoded
    legacy.evaluate("encoded => { desktopTestFiles.imported = {ok: true, fileName: '导入副本.mgcanvas', encoded}; }", encoded)
    native_menu(legacy, "project-open")
    legacy.wait_for_function("() => desktopTestFiles.bindings.length === 2")
    copied = invoke_on(legacy, "snapshot")
    assert copied["fileName"] == "导入副本.mgcanvas" and project_payload(copied["encoded"])["document"] == expected["document"]
    assert legacy.evaluate("desktopTestFiles.bindings.at(-1).fileId") is None
    legacy.close()


    layers = context.new_page()
    layers.emulate_media(reduced_motion="reduce")
    layers.on("pageerror", lambda error: errors.append(str(error)))
    layers.goto(url)
    verify_layer_order(layers, lambda action, **args: invoke_on(layers, action, **args))
    layers.close()

    mixed = context.new_page()
    mixed.emulate_media(reduced_motion="reduce")
    mixed.on("pageerror", lambda error: errors.append(str(error)))
    mixed.goto(url)
    verify_mixed_tools(mixed, lambda action, **args: invoke_on(mixed, action, **args))
    mixed.reload()
    verify_gantt_selection(mixed, lambda action, **args: invoke_on(mixed, action, **args))
    mixed.reload()
    verify_grouped_cells(mixed, lambda action, **args: invoke_on(mixed, action, **args))
    mixed.close()

    flow = context.new_page()
    flow.emulate_media(reduced_motion="reduce")
    flow.on("pageerror", lambda error: errors.append(str(error)))
    flow.goto(url)
    verify_flow_properties(flow, lambda action, **args: invoke_on(flow, action, **args))
    flow.close()

    completion = context.new_page()
    completion.emulate_media(reduced_motion="reduce")
    completion.on("pageerror", lambda error: errors.append(str(error)))
    completion.goto(url)
    verify_mindmap_completion(completion, lambda action, **args: invoke_on(completion, action, **args))
    assert not errors, errors
    completion.close()
    verify_failed_view_switch(context, url, invoke_on)
    # Playwright's clock replaces performance timing throughout this context.
    # Install it only after the real resource timing checks have finished.
    verify_stalled_desktop_close(context, url, invoke_on)


def verify_layer_order(page, invoke):
    source = project_payload(FIXTURE.read_bytes())
    doc = source["document"]
    shape = dict(doc["objects"]["flow-submit"], shape="rect", width=235, height=160)
    memo = dict(shape, id="memo", at={"x": -110, "y": 35}, label="待办", fill="#F9E7A6",
                content={"kind": "sticky", "fontSize": 19})
    card = dict(shape, id="guide", at={"x": 45, "y": 62}, label="## 说明", fill="#FCFDFF",
                content={"kind": "markdown", "fontSize": 16})
    picture = dict(doc["objects"]["qa-picture"], id="picture", at={"x": 0, "y": 0}, width=210, height=155)
    initial = ["memo", "picture", "guide"]
    project = {**source, "document": {**doc, "order": initial, "objects": {o["id"]: o for o in (memo, card, picture)}}}
    filename = "图层顺序.mgcanvas"

    def open_project(data):
        result = invoke("open", fileName=filename, encoded=data, fileId="layer-order-file")
        assert result["ok"], result

    def check_order(*ids):
        snapshot = project_payload(invoke("snapshot")["encoded"])
        assert snapshot["document"]["order"] == list(ids)
        return snapshot

    canvas = page.locator("#canvas")
    menu = page.locator("#arrange-menu")
    trigger = page.get_by_role("button", name="图层顺序", exact=True)
    submenu = page.locator("#arrange-submenu")
    layer_order = menu.get_by_role("menuitem", name="图层顺序", exact=True)

    def right_click(x, y):
        view = invoke("call", name="canvas_read")["viewport"]
        canvas.click(button="right", position={"x": view["offset"]["x"] + x * view["zoom"],
                                               "y": view["offset"]["y"] + y * view["zoom"]})

    open_project(json.dumps(project))
    expect(page.locator("#layers")).to_have_count(0)
    before = check_order(*initial)
    right_click(-75, 120)
    expect(trigger).to_have_count(0)
    expect(page.locator("#mind-panel-title")).to_have_text("便签属性")
    expect(menu.get_by_text("变换…", exact=True)).to_have_count(0)
    shadow = page.locator("#text-format-bar").get_by_role("button", name="阴影", exact=True)
    expect(shadow).to_be_hidden()
    layer_order.click()
    expect(submenu.locator("[data-arrange]:visible")).to_have_count(4)
    expect(submenu.get_by_role("menuitem", name="置于底层")).to_be_disabled()
    submenu.get_by_role("menuitem", name="上移一层").click()
    check_order("picture", "memo", "guide")

    canvas.press("Shift+F10")
    layer_order.press("ArrowRight")
    expect(layer_order).to_have_attribute("aria-expanded", "true")
    page.keyboard.press("Escape")
    expect(layer_order).to_be_focused()
    layer_order.press("Enter")
    submenu.get_by_role("menuitem", name="置于顶层").click()
    check_order("picture", "guide", "memo")

    right_click(92, 120)
    layer_order.click()
    expect(submenu.get_by_role("menuitem", name="置于顶层")).to_be_disabled()
    submenu.get_by_role("menuitem", name="下移一层").click()
    check_order("picture", "memo", "guide")
    canvas.press("Control+z")
    check_order("picture", "guide", "memo")
    canvas.press("Control+Shift+z")
    check_order("picture", "memo", "guide")

    right_click(22, 20)
    expect(trigger).to_have_count(0)
    panel = page.locator("#mind-quick-panel")
    expect(panel.locator("#mind-panel-title")).to_have_text("独立图片属性")
    expect(panel.locator("[data-scope]")).to_have_count(0)
    expect(menu.get_by_text("变换…", exact=True)).to_have_count(0)
    expect(menu.get_by_role("menuitem", name="图层顺序", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    enabled = picture.get("shadow", True)
    toolbar = page.locator("#text-format-bar")
    toggle = page.locator("#toggle-mind-properties")
    expect(toolbar).to_be_hidden()
    assert panel.locator('[name="imageShadow"]').is_checked() == enabled
    ratio = panel.locator('.geometry-fields [aria-label="锁定比例"]')
    width, height = panel.locator('[name="geometry-width"]'), panel.locator('[name="geometry-height"]')
    expect(width).to_be_hidden()
    panel.get_by_role("button", name="原图比例 100%").click()
    expect(ratio).to_have_attribute("aria-pressed", "true")
    canvas.press("Control+z")
    panel.locator("#property-geometry").click()
    expect(ratio).to_have_attribute("aria-pressed", "true")
    width.fill("420")
    expect(height).to_have_value("310")
    expect(panel.locator("#mind-panel-topic")).to_have_text("420 × 310")
    width.press("Control+z")
    expect(width).to_have_value("210")
    expect(height).to_have_value("155")
    ratio.click()
    toggle.click()
    expect(toolbar.get_by_role("button", name="锁定比例")).to_have_attribute("aria-pressed", "false")
    toggle.click()
    expect(toolbar).to_be_hidden()
    height.fill("100")
    expect(width).to_have_value("210")
    height.press("Control+z")
    canvas.press("Control+z")
    expect(ratio).to_have_attribute("aria-pressed", "true")
    toggle.click()
    expect(shadow).to_have_attribute("aria-pressed", str(enabled).lower())
    shadow.click()
    expect(shadow).to_have_attribute("aria-pressed", str(not enabled).lower())
    assert panel.locator('[name="imageShadow"]').is_checked() != enabled
    assert check_order("picture", "memo", "guide")["document"]["objects"]["picture"].get("shadow", True) != enabled
    canvas.press("Control+z")
    expect(shadow).to_have_attribute("aria-pressed", str(enabled).lower())
    toggle.click()
    expect(toolbar).to_be_hidden()
    panel.get_by_role("button", name="顺时针旋转 90°", exact=True).click()
    rotated = check_order("picture", "memo", "guide")["document"]["objects"]["picture"]
    assert abs(rotated["rotation"] - picture["rotation"] - 1.5707963268) < 1e-6
    canvas.press("Control+z")
    canvas.press("Shift+BracketRight")
    check_order("memo", "guide", "picture")
    right_click(92, 120)
    open_menu_group(page, "图层顺序")
    page.locator("#arrange-submenu").get_by_role("menuitem", name="置于底层").click()
    after = check_order("picture", "memo", "guide")
    assert after["document"]["objects"] == before["document"]["objects"]
    assert after["assets"] == before["assets"]

    native_menu(page, "save")
    page.wait_for_function("() => desktopTestFiles.saves.length === 1")
    saved = page.evaluate("desktopTestFiles.saves[0].encoded")
    page.evaluate("fileName => desktopTestFiles.finish({fileId: 'layer-order-file', fileName})", filename)
    expect(page.locator("#status")).to_have_text("已保存到工程文件")
    open_project(saved)
    assert check_order("picture", "memo", "guide")["document"] == after["document"]


def verify_inspector_steps(page, panel, read):
    toggle = panel.locator("header #property-geometry")
    fields = panel.locator("#property-geometry-fields")
    font = panel.locator(".font-picker")
    x, y, width, height, angle = [fields.locator(f"[name=geometry-{key}]")
                                  for key in ("x", "y", "width", "height", "rotation")]
    expect(toggle).to_have_attribute("aria-expanded", "false")
    expect(fields).to_be_hidden()
    expect(font).to_be_hidden()
    panel.locator('[data-scope="label"]').click()
    expect(font).to_be_visible()
    expect(toggle).to_have_count(0)
    expect(panel.locator("#property-lock")).to_be_hidden()
    expect(panel.locator("#mind-panel-title")).to_have_text("节点文字")
    panel.locator("#property-parent").click()
    toggle.click()
    expect(fields).to_be_visible()
    expect(toggle).to_have_attribute("aria-expanded", "true")
    expect(panel.locator('[data-scope="outline"]')).to_have_attribute("aria-pressed", "true")
    # A wheel burst over an unfocused input changes one field and undoes once.
    width.hover()
    page.mouse.wheel(0, -100)
    page.mouse.wheel(0, -100)
    expect(width).to_have_value("138")
    assert read()["a"]["width"] == 138
    width.press("Control+z")
    expect(width).to_have_value("136")
    expect(width).to_be_focused()
    y.press("Shift+ArrowDown")
    expect(y).to_have_value("-10")
    y.press("Control+z")

    def snap(enabled):
        toolbar_action(page).click()
        settings = page.get_by_role("dialog", name="设置")
        settings.get_by_role("navigation", name="设置分类").get_by_role("button", name="画布样式", exact=True).click()
        switch = settings.get_by_role("switch", name="网格对齐")
        if switch.is_checked() != enabled:
            switch.click()
        page.keyboard.press("Escape")

    snap(True)
    x.press("ArrowDown")
    expect(x).to_have_value("-22")
    x.press("Alt+ArrowUp")
    expect(x).to_have_value("-21")
    x.press("ArrowUp")
    expect(x).to_have_value("0")
    width.focus()
    width.hover()
    page.mouse.wheel(0, 100)
    expect(width).to_have_value("132")
    height.press("ArrowUp")
    expect(height).to_have_value("66")
    angle.press("ArrowUp")
    expect(angle).to_have_value("1")
    assert read()["a"]["height"] == 66
    for _ in range(6):
        angle.press("Control+z")
    assert (x.input_value(), width.input_value(), height.input_value(), angle.input_value()) == ("0", "136", "64", "0")
    snap(False)
    toggle.click()
    expect(fields).to_be_hidden()
    panel.locator('[data-scope="label"]').click()
    expect(font).to_be_visible()
    panel.locator('[data-scope="outline"]').click()
    expect(font).to_be_hidden()


def verify_flow_properties(page, invoke):
    page.set_viewport_size({"width": 1360, "height": 840})
    canvas, panel = page.locator("#canvas"), page.locator("#mind-quick-panel")
    first = dict(kind="shape", id="a", shape="rect", at={"x": 0, "y": 0}, width=136, height=64, rotation=0,
                 fill="#dee9fd", stroke="#627ba8", cornerRadius=9, label="提交申请")
    objects = [first, dict(first, id="b", label="复核资料", at={"x": 181, "y": 100}),
               dict(first, id="c", label="通知结果", at={"x": 492, "y": 250})]
    for start, end in (("a", "b"), ("b", "c")):
        objects.append({"kind": "connector", "id": start + end, "routing": "orthogonal", "waypoints": [], "label": "",
                        "from": {"kind": "anchor", "objectId": start, "portId": "east"},
                        "to": {"kind": "anchor", "objectId": end, "portId": "west"}, "arrow": "end", "stroke": "#7a91ab"})
    doc = dict(schemaVersion=1, id="alignment", theme="paper", order=[o["id"] for o in objects], objects={o["id"]: o for o in objects}, assets={})
    initial = dict(format="mg-canvas.project", version=1, assets={}, document=doc)
    assert invoke("open", fileName="流程.mgcanvas", encoded=json.dumps(initial), fileId="flow-properties")["ok"]

    def click(i):
        v = invoke("call", name="canvas_read")["viewport"]
        canvas.click(modifiers=["Shift"] if i else [],
                     position={k: v["offset"][k] + (objects[i]["at"][k] + 32) * v["zoom"] for k in ("x", "y")})

    def read():
        snapshot = project_payload(invoke("snapshot")["encoded"])["document"]["objects"]
        for line in objects[3:]:
            assert snapshot[line["id"]] == line
        return {key: snapshot[key] for key in "abc"}

    def tab(key):
        panel.locator('[data-scope="' + key + '"]').click()

    click(0)
    verify_inspector_steps(page, panel, read)
    expect(panel.locator('[data-arrange="left"]')).to_be_disabled()
    expect(panel.locator('[name="radius"]')).to_be_hidden()
    panel.get_by_role("button", name="薄荷", exact=True).click()
    assert read()["a"]["nodeStyle"]["keepFill"]
    panel.locator('[data-custom="node-paint"] summary').click()
    panel.locator('[name="radius"]').fill("23")
    panel.locator(".save-paint").click()
    expect(panel.locator(".node-preset")).to_have_count(7)
    panel.locator('[data-custom="node-paint"] summary').click()
    panel.locator("#property-geometry").click()
    width = panel.locator('[name="geometry-width"]')
    width.fill("166")
    assert read()["a"]["width"] == 166
    panel.locator('[name="geometry-height"]').fill("88")
    click(1)
    for action, size in (("same-width", (166, 64)), ("same-height", (136, 88)), ("same-size", (166, 88))):
        panel.locator(f'[data-arrange="{action}"]').click()
        b = read()["b"]
        assert (b["width"], b["height"]) == size and b["at"] == objects[1]["at"]
        canvas.press("Control+z")
    click(0)
    if not width.is_visible():
        panel.locator("#property-geometry").click()
    canvas.press("Control+z")
    expect(width).to_have_value("166")
    width.press("Control+z")
    expect(width).to_have_value("136")
    expect(width).to_be_visible()
    tab("label")
    panel.locator('[name="nodeAlign"][value="right"]').check()
    panel.locator('[name="nodeVerticalAlign"][value="bottom"]').check()
    expect(panel.locator('[name="flow-label-size"]')).to_be_hidden()
    panel.locator('[data-custom="node-type"] summary').click()
    panel.locator('[name="nodeTextColor"]').fill("#6b2b65")
    panel.locator('[name="nodeTextColor"]').press("Tab")
    assert read()["a"]["nodeStyle"] == {"align": "right", "verticalAlign": "bottom", "textColor": "#6b2b65", "keepFill": True}
    canvas.press("F2")
    expect(page.locator(".node-editor textarea")).to_have_css("text-align", "right")
    page.keyboard.press("Escape")
    click(1)
    expect(panel.locator('[data-arrange="left"]')).to_be_enabled()
    expect(panel.locator('[data-arrange="distribute-x"]')).to_be_disabled()
    click(2)
    expect(panel.locator('[data-arrange="distribute-x"]')).to_be_enabled()
    page.screenshot(path=ROOT / "dist/qa/align/panel.png")
    before = read()
    panel.locator('[data-arrange="stack-y"]').click()
    stacked = read()
    assert max(s["at"]["x"] for s in stacked.values()) - min(s["at"]["x"] for s in stacked.values()) <= 1
    assert abs(stacked["b"]["at"]["y"] - 125) <= 1
    canvas.press("Control+z")
    assert read() == before
    panel.locator('[data-custom="spacing"] summary').click()
    gap = panel.locator('[name="arrangeGap"]')
    gap.fill("40")
    panel.get_by_role("button", name="水平应用").click()
    # Alignment uses projected bounds. The first node's 1.5 stroke extends .75 units past its right edge.
    spaced = read()
    assert [spaced[key]["at"]["x"] for key in "abc"] == [0, 177, 353]
    expect(gap).to_have_value("40")
    canvas.press("Control+z")
    panel.get_by_role("button", name="样式 1", exact=True).click()
    assert all(s["cornerRadius"] == 23 for s in read().values())
    panel.get_by_role("button", name="删除预设 样式 1").click()
    expect(panel.locator(".node-preset")).to_have_count(6)
    assert all(s["cornerRadius"] == 23 for s in read().values())
    tab("label")
    expect(panel.locator('[name="nodeAlign"]:checked')).to_have_count(0)
    panel.locator('[name="nodeAlign"][value="left"]').check()
    assert all(s["nodeStyle"]["align"] == "left" for s in read().values())
    canvas.press("Control+z")
    expect(panel.locator('[name="nodeAlign"]:checked')).to_have_count(0)
    tab("outline")
    before = read()
    for command, axis, target in (("left", "x", 0), ("center", "x", 246), ("right", "x", 492),
                                  ("top", "y", 0), ("middle", "y", 125), ("bottom", "y", 250),
                                  ("distribute-x", "x", 246), ("distribute-y", "y", 125)):
        panel.locator('[data-arrange="' + command + '"]').click()
        after = read()
        assert after["b"]["at"][axis] == target, (command, after)
        if command.startswith("distribute"):
            assert after["a"] == before["a"] and after["c"] == before["c"]
        else:
            assert all(s["at"][axis] == target for s in after.values())
        canvas.press("Control+z")
        assert read() == before
    canvas.press("Control+a")
    expect(panel.locator('[data-arrange="top"]')).to_be_enabled()
    expect(panel.locator('[data-scope="common"]')).to_be_visible()
    tab("common")
    expect(panel.locator(".font-picker")).to_be_hidden()
    tab("label")
    picker = panel.locator(".font-picker")
    picker.locator("summary").click()
    picker.get_by_role("radio", name="楷体").check()
    assert all(s["fontFamily"] == "kaiti" for s in read().values())
    canvas.press("Control+z")
    assert read() == before
    panel.locator('[name="nodeVerticalAlign"][value="top"]').check()
    assert all(s["nodeStyle"]["verticalAlign"] == "top" for s in read().values())
    canvas.press("Control+z")
    assert read() == before
    page.set_viewport_size({"width": 360, "height": 645})
    if not panel.is_visible():
        page.locator("#toggle-mind-properties").click()
    assert panel.locator("#mind-panel-fields").evaluate("e => e.scrollWidth <= e.clientWidth")
    print("Verified node presets, precision edits, multi-selection, text alignment, size matching and distribution.")


def check_tool_spacing(page):
    page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    boxes = page.evaluate("""() => [...document.querySelectorAll(
        '#canvas-navigation,#board-find,#mind-workbench:not([data-open]),#text-format-bar,#mind-tools,#ink-tools,#path-tools,' +
        '#mind-quick-panel,#main-tools,#desktop-theme-toggle,#desktop-announcement-toggle,#desktop-history,#toggle-mind-properties,' +
        '#flow-help,.card-editor'
    )].filter(e => e.checkVisibility()).map(e => {
        const {left,top,right,bottom} = e.getBoundingClientRect();
        return {id:e.id,left,top,right,bottom};
    })""")
    for i, a in enumerate(boxes):
        for b in boxes[:i]:
            assert max(a["left"]-b["right"], b["left"]-a["right"],
                       a["top"]-b["bottom"], b["top"]-a["bottom"]) >= 4, (page.viewport_size, a, b)


def verify_grouped_cells(page, invoke):
    grid = dict(kind="table",id="grid",at={"x":0,"y":0},width=320,height=160,rotation=0,
                cells=[[{"text":"甲"},{"text":"乙"}],[{"text":"丙"},{"text":"丁"}]])
    node = dict(kind="shape",id="node",shape="rect",at={"x":60,"y":220},width=160,height=60,rotation=0,
                cornerRadius=8,fill="#dee9fd",stroke="#627ba8",label="登记")
    doc = dict(schemaVersion=6,id="grouped",theme="paper",order=["grid","node"],objects={"grid":grid,"node":node},assets={})
    encoded = json.dumps(dict(format="mg-canvas.project",version=1,assets={},document=doc))
    opened = invoke("open",fileName="分组表格.mgcanvas",encoded=encoded,fileId="grouped")
    assert opened["ok"],opened
    canvas,panel = page.locator("#canvas"),page.locator("#mind-quick-panel")
    view = invoke("call",name="canvas_read")["viewport"]
    def point(x,y):
        return {k:view["offset"][k]+n*view["zoom"] for k,n in (("x",x),("y",y))}
    cell = point(225,110)
    canvas.click(position=cell)
    panel.locator("#property-parent").click()
    canvas.click(position=point(120,245),modifiers=["Shift"])
    canvas.press("Control+g")
    expect(page.locator("#selection-enter")).to_be_visible()
    canvas.dblclick(position=cell)
    expect(page.locator(".isolation-path")).to_be_visible()
    expect(panel.locator("#property-geometry")).to_be_visible()
    canvas.click(position=cell)
    expect(panel.locator("#mind-panel-topic")).to_contain_text("B2")
    expect(panel.locator("#property-geometry")).to_have_count(0)
    panel.locator('[name="cellText"]').fill("周会")
    panel.locator("#property-parent").click()
    expect(page.locator(".isolation-path")).to_be_visible()
    expect(panel.locator("#property-geometry")).to_be_visible()
    def current():
        return project_payload(invoke("snapshot")["encoded"])["document"]["objects"]["grid"]
    assert current()["cells"][1][1]["text"] == "周会"
    canvas.press("Control+z")
    assert current() == grid
    canvas.press("Control+y")
    assert current()["at"] == grid["at"] and current()["cells"][1][1]["text"] == "周会"


def verify_gantt_selection(page, invoke):
    chart = dict(kind="shape",shape="rect",id="chart",at={"x":0,"y":0},width=616,height=286,
                 label="排期",rotation=0,cornerRadius=10,fill="#ffffff",stroke="#aba9a5",interaction={"kind":"gantt","version":1})
    source = dict(kind="mindmap",id="plan",origin={"x":120,"y":365},rootId="root",layout="right",topics={
        "root":dict(id="root",text="春日市集",childIds=["start"],collapsed=False),
        "start":dict(id="start",text="开幕",date="2027-04-12",childIds=[],collapsed=False)})
    doc = dict(schemaVersion=9,id="tasks",theme="paper",order=["plan","chart"],objects={"plan":source,"chart":chart},assets={})
    encoded = json.dumps(dict(format="mg-canvas.project",version=1,assets={},document=doc))
    opened = invoke("open",fileName="排期.mgcanvas",encoded=encoded,fileId="tasks")
    assert opened["ok"],opened
    canvas,panel = page.locator("#canvas"),page.locator("#mind-quick-panel")
    view = invoke("call",name="canvas_read")["viewport"]
    # An older 616 × 286 board view uses the same two rows and five columns as a project chart.
    position = {k:view["offset"][k]+n*view["zoom"] for k,n in (("x",90),("y",207))}
    canvas.click(position=position)
    field = page.locator("#gantt-cell-editor")
    expect(field).to_have_value("开幕")
    field.press("Escape")
    expect(panel.locator("#mind-panel-title")).to_have_text("里程碑")
    expect(panel.locator("#mind-panel-topic")).to_have_text("开幕")
    expect(panel.locator("#property-geometry,[name=gantt-title]")).to_have_count(0)
    canvas.press("Delete")
    canvas.press("ArrowLeft")
    assert project_payload(invoke("snapshot")["encoded"])["document"]["objects"]["chart"]["at"] == chart["at"]
    panel.get_by_role("button",name="编辑排期").click()
    dialog = page.locator("#mind-gantt-dialog")
    expect(dialog.locator('.gantt-row[data-active="true"]')).to_contain_text("开幕")
    page.keyboard.press("Escape")
    panel.locator("#property-parent").click()
    expect(panel.locator("#mind-panel-title")).to_have_text("甘特图")
    expect(panel.locator("#property-geometry")).to_be_visible()
    expect(panel.locator('[name="gantt-title"]')).to_have_value("排期")
    expect(panel.get_by_text("全板任务", exact=True)).to_be_visible()
    expect(panel.get_by_role("button",name="任务范围",exact=True)).to_be_visible()


def verify_mixed_tools(page, invoke):
    page.set_viewport_size({"width": 1280, "height": 800})
    shape = dict(project_payload(FIXTURE.read_bytes())["document"]["objects"]["flow-submit"], id="step",
                 shape="rect", at={"x": 15, "y": 345}, width=170, height=76, label="登记")
    note = dict(shape, id="note", at={"x": 397, "y": 250}, width=228, height=143, label="待办",
                fill="#F9E7A6", content={"kind": "sticky", "fontSize": 19})
    card = dict(shape, id="doc", at={"x": 10, "y": 40}, label="## 换书日\n\n- 核对场地和时间",
                width=340, height=270, fill="#fcfdff", content={"kind": "markdown", "fontSize": 17})
    grid = dict(kind="table", id="grid", at={"x": 383, "y": 40}, width=312, height=162, rotation=0,
                cells=[[dict(text=t) for t in row] for row in [["人员", "职责"], ["小张", "登记"], ["小李", "整理"]]])
    text = dict(kind="text", id="title", at={"x": 204, "y": 362}, width=140, height=40, rotation=0,
                text="活动计划", fontSize=24, color="#334155", align="left")
    subtitle = dict(text, id="subtitle", at={"x": 204, "y": 318}, text="换书日", fontSize=18, colorMode="auto")
    wire = {"kind": "connector", "id": "wire", "routing": "straight", "waypoints": [], "label": "",
            "from": {"kind": "free", "point": {"x": 400, "y": 435}},
            "to": {"kind": "free", "point": {"x": 620, "y": 435}}, "arrow": "end", "stroke": "#334155"}
    objects = {o["id"]: o for o in (shape, note, card, grid, text, subtitle, wire)}
    doc = dict(schemaVersion=6, id="mixed", theme="paper", order=list(objects), objects=objects, assets={})
    initial = dict(format="mg-canvas.project", version=1, assets={}, document=doc)
    opened = invoke("open", fileName="活动计划.mgcanvas", encoded=json.dumps(initial), fileId="mixed-tools")
    assert opened["ok"], opened
    canvas, panel, bar = (page.locator(s) for s in ("#canvas", "#mind-quick-panel", "#text-format-bar"))

    def item(key):
        return project_payload(invoke("snapshot")["encoded"])["document"]["objects"][key]

    def select(x, y, label):
        view = invoke("call", name="canvas_read")["viewport"]
        canvas.click(position={k: view["offset"][k] + n * view["zoom"] for k, n in (("x", x), ("y", y))})
        expect(panel.locator("#mind-panel-title")).to_have_text("单元格" if label == "表格" else label + "属性")
        expect(page.locator('#layer-order,#mind-layer-order,[data-scope="geometry"]')).to_have_count(0)
        expect(panel.locator('[data-custom="geometry"]')).to_have_count(0 if label == "表格" else 1)
        if label in ("便签", "文档", "独立文字"):
            expect(panel.locator("[data-scope]")).to_have_count(0)
        assert panel.evaluate("e => e.scrollWidth <= e.clientWidth")
        assert panel.locator("#mind-panel-fields").evaluate("e => e.scrollWidth <= e.clientWidth")

    toggle = page.locator("#toggle-mind-properties")
    def actions_only(*labels):
        expect(panel).to_be_visible()
        expect(bar.locator(".format-strip button:visible")).to_have_text(list(labels))
        expect(bar.locator("[data-format-group]")).to_have_count(0)

    # Default responsive mode, including a still-open palette as the inspector returns.
    select(443, 302, "便签")
    geometry = panel.locator('[data-custom="geometry"]')
    gx, gy = geometry.locator('[name="geometry-x"]'), geometry.locator('[name="geometry-y"]')
    expect(gx).to_be_hidden()
    panel.locator("#property-geometry").click()
    expect(gx).to_have_value("397")
    expect(gy).to_have_value("250")
    gx.fill("-16")
    gx.press("Shift+ArrowUp")
    assert item("note")["at"] == {"x": -6, "y": 250}
    gx.press("Control+z")
    expect(gx).to_have_value("397")
    expect(gx).to_be_visible()
    panel.locator("#property-geometry").click()
    page.set_viewport_size({"width": 860, "height": 737})
    expect(panel).to_be_hidden()
    page.locator("#fit").click()
    bar.get_by_role("button", name="更多纸色").click()
    page.set_viewport_size({"width": 954, "height": 737})
    actions_only("编辑便签")
    expect(page.locator("#format-options")).to_be_hidden()
    check_tool_spacing(page)
    toggle.click()
    toggle.click()
    for w, h in [(860, 650), (740, 650), (400, 420), (360, 645)]:
        page.set_viewport_size({"width": w, "height": h})
        page.locator("#fit").click()
        actions_only("编辑便签")
        check_tool_spacing(page)
    bar.get_by_role("button", name="编辑便签").click()
    expect(panel).to_be_hidden()
    expect(page.locator(".card-input")).to_be_focused()
    expect(bar.locator('[data-format-group="size"]')).to_be_visible()
    page.keyboard.press("Escape")
    actions_only("编辑便签")
    page.set_viewport_size({"width": 1280, "height": 800})
    page.locator("#fit").click()
    select(90, 110, "文档")
    expect(gy).to_be_hidden()
    panel.locator("#property-geometry").click()
    gy.fill("67")
    assert item("doc")["at"] == {"x": 10, "y": 67}
    gy.press("Control+z")
    expect(gy).to_have_value("40")
    panel.locator("#property-geometry").click()
    page.locator("#fit").click()
    actions_only("编辑文档")
    expect(bar.locator('[data-format-group="block"]')).to_have_count(0)
    expect(panel.locator('[name="contentSize"]')).to_be_hidden()
    panel.locator('[data-custom="content-type"] > summary').click()
    panel.locator('[name="contentSize"]').fill("20")
    toggle.click()
    expect(bar.get_by_role("button", name="20 像素")).to_have_attribute("aria-pressed", "true")
    toggle.click()
    actions_only("编辑文档")
    assert item("doc")["content"]["fontSize"] == 20
    panel.get_by_role("button", name="增大字号").click()
    assert item("doc")["content"]["fontSize"] == 21
    canvas.press("Control+z")
    expect(panel.locator('[name="contentSize"]')).to_have_value("20")
    panel.locator('[name="contentUnderline"]').check()
    assert item("doc")["content"]["underline"]
    canvas.press("Control+z")
    bar.get_by_role("button", name="编辑文档").click()
    expect(bar.locator('[data-format-group="block"]')).to_be_visible()
    expect(bar.locator('[data-format-group="inline"]')).to_be_visible()
    expect(bar.locator('[data-format-group="size"],[data-quick-paint],[data-menu="paper"]')).to_have_count(0)
    expect(page.locator(".markdown-field")).to_contain_text("换书日")
    page.set_viewport_size({"width": 400, "height": 420})
    expect(panel).to_be_hidden()
    page.locator("#fit").click()
    check_tool_spacing(page)
    page.set_viewport_size({"width": 1280, "height": 800})
    expect(panel).to_be_visible()
    page.locator("#fit").click()
    page.keyboard.press(TEXT_END)
    page.keyboard.insert_text("物资")
    theme = page.locator("#desktop-theme-toggle")
    theme.click()
    expect(page.locator(".markdown-field")).to_be_focused()
    expect(page.locator(".markdown-field")).to_contain_text("物资")
    theme.click()
    page.keyboard.press("Escape")
    assert "物资" in item("doc")["label"]
    canvas.press("Control+z")
    assert item("doc")["label"] == card["label"]
    bar.get_by_role("button", name="编辑文档").click()
    page.keyboard.press(TEXT_END)
    page.keyboard.insert_text("确认")
    panel.get_by_role("heading", name="整篇文字").click()
    expect(page.locator(".markdown-field")).to_be_hidden()
    assert "确认" in item("doc")["label"]
    canvas.press("Control+z")
    assert item("doc")["label"] == card["label"]
    select(450, 130, "表格")
    expect(panel.locator("#mind-panel-topic")).to_have_text("A2 · 第 2 行第 1 列")
    before = item("grid")
    view = invoke("call", name="canvas_read")["viewport"]
    rect = canvas.bounding_box()
    def grid_point(x, y):
        return [rect[k] + view["offset"][k] + n*view["zoom"] for k,n in (("x",x),("y",y))]
    page.mouse.move(*grid_point(450, 65))
    page.mouse.down()
    page.mouse.move(*grid_point(610, 175), steps=12)
    page.mouse.up()
    expect(panel.locator("#mind-panel-topic")).to_have_text("A1:B3 · 6 格")
    expect(panel.locator('[name="cellText"], #property-geometry')).to_have_count(0)
    # Printable shortcuts type into the focused cell. Finishing and undoing must never reorder the table.
    canvas.press("]")
    page.keyboard.press("Escape")
    expect(panel.locator("#property-geometry")).to_have_count(0)
    assert item("grid")["cells"][2][1]["text"] == "]"
    canvas.press("Control+z")
    assert item("grid") == before
    assert project_payload(invoke("snapshot")["encoded"])["document"]["order"] == doc["order"]
    canvas.press("Escape")
    expect(panel.locator("#property-geometry")).to_be_visible()
    select(450, 130, "表格")
    canvas.press("ArrowRight")
    expect(panel.locator("#mind-panel-topic")).to_contain_text("B2")
    canvas.press("ArrowLeft")
    assert item("grid") == before
    expect(panel.locator("#property-lock")).to_be_hidden()
    expect(panel.locator('[name="cellText"]')).to_have_value("小张")
    page.mouse.click(*grid_point(450, 130), button="right")
    expect(page.get_by_role("menuitem", name="选择整表")).to_be_visible()
    expect(page.locator('[role="menu"] [data-menu-key="lock"],[role="menu"] [data-menu-key="delete-selection"]')).to_have_count(0)
    page.keyboard.press("Escape")
    handle = page.locator(".table-whole").bounding_box()
    x, y = handle["x"] + handle["width"]/2, handle["y"] + handle["height"]/2
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+48, y+32, steps=8)
    page.mouse.up()
    assert item("grid")["at"] != before["at"]
    canvas.press("Control+z")
    assert item("grid") == before
    select(450, 130, "表格")
    expect(panel.locator('[name="bandSize"]')).to_have_count(0)
    expect(panel.locator('[data-scope="structure"]')).to_have_count(0)
    actions_only("编辑单元格", "选择整表")
    bar.get_by_role("button", name="编辑单元格").click()
    expect(bar).to_be_hidden()
    page.keyboard.press("Control+b")
    expect(panel.locator('[name="contentBold"]')).to_be_checked()
    page.keyboard.press("Control+b")
    page.keyboard.press("Escape")
    panel.locator('[name="contentBold"]').check()
    panel.locator('[data-custom="paper"] summary').click()
    panel.locator('[name="contentBackground"]').fill("#cceee1")
    cells = item("grid")["cells"]
    assert cells[1][0]["style"] == {"fontWeight": 700, "background": "#cceee1"}
    assert all("style" not in c for row in cells for c in row if c["text"] != "小张")
    bar.get_by_role("button", name="选择整表").click()
    actions_only("编辑单元格")
    expect(panel.locator("#mind-panel-topic")).to_have_text("3 行 × 2 列")
    expect(panel.locator("#mind-panel-title")).to_have_text("表格")
    expect(panel.locator('[name="cellText"]')).to_have_count(0)
    panel.locator("#property-geometry").click()
    assert panel.locator('[name="contentBold"]').evaluate("e => e.indeterminate")
    expect(panel.locator('[name="contentBackground"]')).to_have_value("")
    expect(panel.locator('[name="contentBackground"]')).to_have_attribute("placeholder", "不同值")
    panel.locator('[name="contentItalic"]').check()
    assert item("grid")["style"]["italic"] and item("grid")["cells"] == cells
    canvas.press("Control+z")
    select(450, 130, "表格")
    edit = page.locator('[data-desktop-menu="edit"]')
    page.evaluate("""() => { Object.defineProperty(navigator, "clipboard", {value:{
        async write(items) { window.cells = items; }, async read() { return window.cells; }
    }}); }""")
    edit.locator("summary").click()
    expect(edit.get_by_role("button", name="清空单元格")).to_be_enabled()
    edit.get_by_role("button", name="剪切").click()
    expect(page.locator("#status")).to_contain_text("已剪切单元格")
    assert item("grid")["cells"][1][0]["text"] == ""
    edit.locator("summary").click()
    edit.get_by_role("button", name="粘贴").click()
    expect(page.locator("#status")).not_to_contain_text("已剪切单元格")
    pasted = item("grid")["cells"]
    # Pasting includes the effective defaults as well as the cell's explicit styles.
    assert pasted[1][0]["text"] == "小张" and cells[1][0]["style"].items() <= pasted[1][0]["style"].items(), pasted
    assert pasted[0] == cells[0] and pasted[2] == cells[2] and pasted[1][1] == cells[1][1]
    panel.get_by_role("button", name="选择所在列").click()
    expect(panel.locator("#mind-panel-title")).to_have_text("表格列")
    expect(panel.locator("#property-geometry")).to_have_count(0)
    panel.locator('[data-scope="structure"]').click()
    expect(panel.locator('[name="bandSize"]')).to_be_visible()
    expect(panel.get_by_role("button", name="在下方插入行")).to_have_count(0)
    expect(panel.locator(".font-picker")).to_be_hidden()
    expect(panel.get_by_role("heading", name="A 列排序 · 移动整行")).to_be_visible()
    assert panel.locator("#mind-panel-fields").evaluate("e => e.scrollWidth <= e.clientWidth")
    panel.get_by_role("button", name="升序 · 保留首行").click()
    assert item("grid")["cells"] == [pasted[0], pasted[2], pasted[1]]
    canvas.press("Control+z")
    assert item("grid")["cells"] == pasted
    panel.get_by_role("button", name="适应列宽").click()
    assert item("grid")["width"] < grid["width"]
    canvas.press("Control+z")
    assert item("grid")["width"] == grid["width"]
    select(450, 130, "表格")
    panel.get_by_role("button", name="选择所在行").click()
    expect(panel.locator("#mind-panel-title")).to_have_text("表格行")
    panel.locator('[data-scope="structure"]').click()
    expect(panel.locator('[name="bandSize"]')).to_be_visible()
    expect(panel.get_by_role("button", name="适应列宽")).to_have_count(0)
    panel.get_by_role("button", name="在下方插入行").click()
    assert len(item("grid")["cells"]) == 4
    canvas.press("Control+z")
    assert len(item("grid")["cells"]) == 3
    select(443, 302, "便签")
    original_note = item("note")
    panel.get_by_role("button", name="便签纸色 · 无底色", exact=True).click()
    assert item("note") == dict(original_note, fill="transparent", strokeWidth=0)
    toggle.click()
    expect(bar.locator('[data-paint-value="transparent"]')).to_have_attribute("aria-pressed", "true")
    toggle.click()
    panel.locator('[data-custom="content-type"] > summary').click()
    panel.locator('[data-text-color="#3567bd"]').click()
    assert item("note")["content"]["color"] == "#3567bd"
    toggle.click()
    expect(bar.get_by_role("button", name="字色 · 蓝色", exact=True)).to_have_attribute("aria-pressed", "true")
    toggle.click()
    canvas.press("Control+z")
    canvas.press("Control+z")
    assert item("note") == original_note
    actions_only("编辑便签")
    panel.locator('[data-paint-value="#cde5fd"]').click()
    toggle.click()
    expect(bar.locator('[data-paint-value="#cde5fd"]')).to_have_attribute("aria-pressed", "true")
    expect(bar.locator('[data-format-group="size"] input')).to_have_value("19")
    bar.get_by_role("button", name="更多纸色").click()
    expect(page.locator("#format-options")).to_be_visible()
    canvas.press("Alt+F10")
    actions_only("编辑便签")
    expect(page.locator("#format-options")).to_be_hidden()
    canvas.press("Control+b")
    expect(panel.locator('[name="contentBold"]')).to_be_checked()
    canvas.press("Control+z")
    bar.get_by_role("button", name="编辑便签").click()
    expect(bar).to_be_hidden()
    page.keyboard.press("Control+b")
    expect(panel.locator('[name="contentBold"]')).to_be_checked()
    expect(page.locator(".card-input")).to_be_focused()
    page.keyboard.press("Escape")
    assert item("note")["content"]["fontWeight"] == 700
    canvas.press("Control+z")
    actions_only("编辑便签")
    panel.locator('[name="contentAlign"][value="center"]').check()
    assert item("note")["fill"] == "#cde5fd" and item("note")["content"]["align"] == "center"
    panel.locator('[name="contentStrike"]').check()
    assert item("note")["content"]["strike"]
    canvas.press("Control+z")
    select(230, 375, "独立文字")
    actions_only("编辑文字")
    panel.locator('[data-custom="text-type"] > summary').click()
    expect(panel.locator('[name="textSize"]')).to_be_visible()
    expect(panel.locator('[name="contentSize"]')).to_have_count(0)
    expect(geometry.locator('[name="geometry-height"]')).to_be_hidden()
    panel.locator('[name="textHeightMode"][value="fixed"]').check()
    panel.locator("#property-geometry").click()
    geometry.locator('[name="geometry-height"]').fill("84")
    assert item("title")["height"] == 84
    canvas.press("Control+z")
    canvas.press("Control+z")
    expect(panel.locator('[name="textHeightMode"][value="fit"]')).to_be_checked()
    view = invoke("call", name="canvas_read")["viewport"]
    canvas.click(modifiers=["Shift"], position={k: view["offset"][k] + n * view["zoom"] for k, n in (("x", 222), ("y", 328))})
    expect(panel.locator('[name="fontSize"]')).to_have_attribute("placeholder", "不同值")
    expect(panel.locator('[name="textColor"]')).to_have_value("")
    panel.get_by_role("button", name="自动字色", exact=True).click()
    assert item("title")["colorMode"] == "auto"
    expect(panel.locator('[name="textColor"]')).not_to_have_value("")
    canvas.press("Control+z")
    expect(panel.locator('[name="textColor"]')).to_have_value("")
    select(230, 375, "独立文字")
    bar.get_by_role("button", name="编辑文字").click()
    expect(bar).to_be_hidden()
    page.keyboard.press("Control+b")
    expect(panel.locator('[name="textWeight"][value="700"]')).to_be_checked()
    page.keyboard.press("Escape")
    select(480, 435, "连接线")
    actions_only("编辑标签")
    expect(panel.locator(".font-picker")).to_be_hidden()
    panel.locator('[data-scope="label"]').click()
    expect(panel.locator(".font-picker")).to_be_visible()
    expect(panel.locator("#mind-panel-title")).to_have_text("连线标签")
    expect(panel.locator("#property-geometry")).to_have_count(0)
    panel.locator('[data-scope="line"]').click()
    panel.locator('[data-custom="line"] summary').click()
    for name, value, key in (("connectorPattern", "dashDot", "linePattern"), ("connectorArrow", "both", "arrow"),
                             ("connectorHead", "stealth", "arrowhead")):
        panel.locator(f'[name="{name}"][value="{value}"]').check()
        assert item("wire")[key] == value
    panel.locator('[name="connectorArrow"][value="none"]').check()
    expect(panel.locator('[name="connectorHead"][value="stealth"]')).to_be_disabled()
    canvas.press("Control+z")
    assert item("wire")["arrow"] == "both"
    expect(panel.locator('[name="connectorHead"][value="stealth"]')).to_be_enabled()
    point = bar.get_by_role("button", name="添加拐点")
    expect(point).to_be_hidden()
    panel.locator('[name="connectorRoute"][value="orthogonal"]').check()
    expect(point).to_be_visible()
    point.click()
    assert len(item("wire")["waypoints"]) == 1
    panel.locator('[data-scope="ends"]').click()
    expect(panel.locator(".font-picker")).to_be_hidden()
    expect(panel.get_by_role("button", name="添加拐点")).to_have_count(0)
    expect(panel.get_by_role("heading", name="手动拐点")).to_be_visible()
    pin = item("wire")["waypoints"][0]
    view = invoke("call", name="canvas_read")["viewport"]
    canvas.click(position={k: view["offset"][k] + pin[k]*view["zoom"] for k in ("x","y")})
    expect(panel.locator("#mind-panel-title")).to_have_text("手动拐点")
    expect(panel.locator("#property-geometry")).to_have_count(0)
    field = panel.locator('[name="pin0x"]')
    field.fill(str(pin["x"] + 15))
    field.press("Enter")
    assert item("wire")["waypoints"][0]["x"] == pin["x"] + 15
    expect(panel.locator("#mind-panel-title")).to_have_text("手动拐点")
    canvas.press("Delete")
    assert not item("wire")["waypoints"]
    canvas.press("Control+z")
    assert item("wire")["waypoints"]
    panel.locator('[data-scope="ends"]').click()
    panel.locator('[data-scope="line"]').click()
    panel.locator('[name="connectorRoute"][value="straight"]').check()
    expect(point).to_be_hidden()
    panel.locator('[data-scope="ends"]').click()
    expect(panel.get_by_role("heading", name="手动拐点")).to_be_hidden()
    select(55, 370, "流程节点")
    actions_only("编辑文字", "连接")
    expect(panel.locator("[data-scope]")).to_have_text(["外观", "节点文字"])
    radius = panel.locator('[name="radius"]')
    expect(radius).to_be_hidden()
    panel.locator('[data-custom="node-paint"] summary').click()
    expect(radius).to_be_visible()
    radius.press("Shift+ArrowUp")
    assert item("step")["cornerRadius"] == shape["cornerRadius"] + 10
    radius.press("Control+z")
    expect(radius).to_have_value(str(shape["cornerRadius"]))
    assert item("step")["cornerRadius"] == shape["cornerRadius"]
    panel.locator('[data-scope="outline"]').press("ArrowRight")
    expect(panel.locator('[data-scope="label"]')).to_be_focused()
    expect(panel.locator("#flow-label")).to_be_visible()
    panel.locator("#flow-label").fill("登记新书")
    expect(panel.locator("#mind-panel-topic")).to_have_text("登记新书")
    panel.locator("#flow-label").press("Control+z")
    expect(panel.locator("#mind-panel-topic")).to_have_text("登记")
    panel.locator('[data-scope="outline"]').click()
    panel.locator('[data-shape-stroke="#457ada"]').click()
    assert item("step")["stroke"] == "#457ada"
    page.locator("#tool-shapes").click()
    expect(page.locator("#tool-select")).to_have_attribute("aria-pressed", "false")
    expect(bar).to_be_hidden()
    expect(panel).to_be_hidden()
    page.locator("#shape-decision").click()
    expect(page.locator("#shape-decision")).to_have_attribute("aria-pressed", "true")
    canvas.press("Escape")
    expect(panel.locator("#mind-panel-title")).to_have_text("流程节点属性")
    expect(panel).to_be_visible()
    for tool in ("sticky", "document", "table", "connect", "ink", "path"):
        page.locator("#tool-" + tool).click()
        if tool == "table":
            page.locator("#table-options #place-table").click()
            expect(page.locator("#place-table")).to_have_attribute("aria-pressed", "true")
        expect(panel).to_be_hidden()
        expect(bar).to_be_hidden()
        expect(page.locator("#main-tools .tool[aria-pressed=true]")).to_have_count(1)
        expect(page.locator(".secondary-tools:visible")).to_have_count(int(tool in ("sticky", "document", "connect", "ink", "path")))
    canvas.press("Escape")
    expect(page.locator("#tool-select")).to_have_attribute("aria-pressed", "true")
    page.locator("#tool-path").click()
    verify_dock_keys(page, "path-tools", ["Enter", "Esc"])
    for x, y in ((190, 145), (290, 222), (375, 160)):
        canvas.click(position={"x": x, "y": y})
    page.locator("#path-finish").click()
    bar.get_by_role("button", name="编辑顶点").click()
    expect(panel.locator('[data-scope="geometry"]')).to_have_count(0)
    expect(panel.locator("#mind-panel-title")).to_have_text("路径线段")
    expect(panel.locator("#property-geometry")).to_have_count(0)
    expect(panel.locator('[name="pathStroke"]')).to_have_count(0)
    panel.get_by_role("button", name="下一段").click()
    expect(panel.locator("#mind-panel-topic")).to_have_text("2 / 2")
    panel.get_by_role("button", name="转为曲线").click()
    panel.get_by_role("button", name="起点柄").click()
    expect(page.locator("#path-part")).to_have_value("out")
    panel.get_by_role("button", name="选择起点").click()
    expect(panel.locator("#mind-panel-title")).to_have_text("路径顶点")
    expect(panel.locator("#property-geometry")).to_have_count(0)
    vertex = panel.locator('[name="vertex-x"]')
    vertex.fill(str(float(vertex.input_value()) + 10))
    vertex.press("Enter")
    expect(panel.locator("#mind-panel-title")).to_have_text("路径顶点")
    panel.get_by_role("button", name="删除此顶点").click()
    expect(panel.locator("#mind-panel-topic")).to_have_text("1 / 1")
    canvas.press("Control+z")
    expect(panel.locator("#mind-panel-topic")).to_contain_text(" / 2")
    page.locator("#path-finish").click()
    expect(panel.locator("#property-geometry")).to_be_visible()
    panel.locator('[data-shape-stroke="#457ada"]').click()
    expect(panel.locator('[name="pathStroke"]')).to_have_value("#457ada")
    expect(panel.locator("[data-scope]")).to_have_count(0)
    expect(bar.get_by_role("button", name="编辑顶点")).to_be_visible()
    page.locator("#tool-ink").click()
    page.mouse.move(300, 335)
    page.mouse.down()
    page.mouse.move(390, 365, steps=14)
    page.mouse.move(501, 320, steps=12)
    page.mouse.up()
    page.locator("#tool-select").click()
    page.mouse.click(342, 349)
    expect(panel.locator("#mind-panel-title")).to_have_text("手写笔迹属性")
    expect(panel.locator('[data-action="delete"]')).to_be_hidden()
    expect(panel.locator('[name="selectedInkColor"]')).to_have_value("#e34935")
    panel.locator('[data-paint-value="#697d99"]').click()
    expect(panel.locator('[name="selectedInkColor"]')).to_have_value("#697d99")
    expect(panel.locator("[data-scope]")).to_have_count(0)
    expect(bar).to_be_hidden()
    canvas.press("Shift+F10")
    menu = page.locator("#arrange-menu")
    expect(menu.get_by_role("menuitem", name="创建副本")).to_be_enabled()
    expect(menu.get_by_role("menuitem", name="删除笔迹")).to_be_enabled()
    page.keyboard.press("Escape")


def verify_mindmap_fonts(page, invoke, click_topic):
    panel = page.locator("#mind-quick-panel")
    picker = panel.locator(".font-picker:visible")
    summary = picker.locator("summary")
    canvas = page.locator("#canvas")

    def check_fonts(root, branch, first, second, leaf):
        objects = project_payload(invoke("snapshot")["encoded"])["document"]["objects"]
        topics = objects["map"]["topics"]
        assert topics["branch"]["collapsed"] and "fontFamily" not in objects["note"]
        actual = {key: topic.get("appearance", {}).get("fontFamily") for key, topic in topics.items()}
        assert actual == dict(root=root, branch=branch, first=first, second=second, leaf=leaf), actual

    def choose(family):
        summary.click()
        if family:
            picker.locator(f'.font-quick input[value="{family}"]').check()
        else:
            picker.locator(".font-default").click()
        summary.click()

    click_topic(0, 0)
    expect(panel.locator("#mind-panel-title")).to_have_text("脑图主题")
    expect(panel.locator("#property-geometry")).to_have_count(0)
    expect(panel.locator('[name="mindLayout"]')).to_have_count(0)
    panel.locator("#property-parent").click()
    expect(panel.locator("#mind-panel-title")).to_have_text("脑图")
    expect(panel.locator("#property-geometry")).to_be_visible()
    expect(summary.locator("span").first).to_have_text("整图字体")
    choose("simhei")
    check_fonts(*(["simhei"] * 5))
    click_topic(216, -28.5)
    tab = panel.get_by_role("button", name="本主题", exact=True)
    tab.click()
    expect(summary.locator("span").first).to_have_text("本主题字体")
    choose("kaiti")
    check_fonts("simhei", "kaiti", "simhei", "simhei", "simhei")
    tab.press("ArrowRight")
    expect(panel.locator("#mind-panel-title")).to_have_text("整个分支")
    expect(panel.locator("#mind-panel-topic")).to_contain_text("3 个主题")
    expect(panel.locator('[name="topicText"]')).to_be_hidden()
    expect(summary.locator("span").first).to_have_text("分支字体")
    expect(summary.locator("strong")).to_have_text("不同字体")
    choose("kaiti")  # The parent already uses this family, its hidden children do not.
    check_fonts("simhei", "kaiti", "kaiti", "kaiti", "simhei")
    canvas.press("Control+z")
    check_fonts("simhei", "kaiti", "simhei", "simhei", "simhei")
    expect(summary.locator("strong")).to_have_text("不同字体")
    canvas.press("Control+y")
    expect(summary.locator("strong")).to_have_text("楷体")
    panel.locator("#property-parent").click()
    expect(summary.locator("strong")).to_have_text("不同字体")
    choose("simsun")
    check_fonts(*(["simsun"] * 5))
    click_topic(216, -28.5)
    panel.locator('[data-scope="structure"]').click()
    choose(None)
    check_fonts("simsun", None, None, None, "simsun")
    for _ in range(5):
        canvas.press("Control+z")
    check_fonts(*([None] * 5))


def verify_mindmap_completion(page, invoke):
    def loaded_export_modules():
        return page.evaluate("""() => performance.getEntriesByType('resource')
            .map(entry => new URL(entry.name).pathname)
            .filter(path => path === '/app/mindmap-pdf.js' || path === '/app/mindmap-pptx.js')""")

    assert loaded_export_modules() == []

    def topic(topic_id, text, children=(), collapsed=False, **style):
        return {"id": topic_id, "text": text, "childIds": list(children), "collapsed": collapsed, **style}

    root = topic("root", "完成计划", ["branch", "leaf"], appearance={"fill": "#ffffff", "textColor": "#307755"})
    branch = topic("branch", "现场准备", ["first", "second"], collapsed=True)
    topics = {item["id"]: item for item in [root, branch, topic("first", "清点设备"), topic("second", "确认时间"), topic("leaf", "随访")]}
    mindmap = {"kind": "mindmap", "id": "map", "origin": {"x": 0, "y": 0}, "rootId": "root", "layout": "right", "topics": topics}
    note = {"kind": "text", "id": "note", "at": {"x": 0, "y": 160}, "width": 120, "height": 36, "rotation": 0,
            "text": "整理记录", "fontSize": 16, "color": "#334155", "align": "left"}
    initial = {"format": "mg-canvas.project", "version": 1, "assets": {}, "document": {
        "schemaVersion": 1, "id": "mind-completion", "theme": "paper", "order": ["map", "note"],
        "objects": {"map": mindmap, "note": note}, "assets": {}}}
    filename = "完成计划.mgcanvas"

    def open_project(encoded):
        opened = invoke("open", fileName=filename, encoded=encoded, fileId="completion-file")
        assert opened["ok"], opened
        return invoke("call", name="canvas_view", arguments={"action": "locate", "ids": ["map"]})["viewport"]

    def saved_flags():
        snapshot = project_payload(invoke("snapshot")["encoded"])
        return {topic_id: topic["completed"] for topic_id, topic in snapshot["document"]["objects"]["map"]["topics"].items()
                if "completed" in topic}

    canvas = page.locator("#canvas")
    open_project(json.dumps(initial))

    def screen(x, y):
        page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
        camera = invoke("call", name="canvas_read", arguments={"scope": "viewport"})["viewport"]
        return camera["offset"]["x"] + x * camera["zoom"], camera["offset"]["y"] + y * camera["zoom"]

    def click_topic(x, y, button="left"):
        sx, sy = screen(x, y)
        canvas.click(position={"x": sx, "y": sy}, button=button)

    def command(section, name):
        panel = page.locator("#mind-quick-panel")
        expect(panel).to_be_visible()
        if section == "脑图操作":
            panel.locator("#property-parent").click()
        mind_action(panel.get_by_role("region", name=section, exact=True), name).click()
        expect(canvas).to_be_focused()

    def context_action(x, y, label):
        click_topic(x, y, button="right")
        item = page.get_by_role("menuitem", name=label, exact=True)
        if not item.is_visible():
            item = open_menu_group(page, "更多操作").get_by_role("menuitem", name=label, exact=True)
        expect(item.locator("kbd")).to_have_text("Ctrl+Enter")
        item.click()
        expect(canvas).to_be_focused()

    def marquee(left, right):
        bounds = canvas.bounding_box()
        x1, y1 = screen(left, -84)
        x2, y2 = screen(right, 84)
        page.mouse.move(bounds["x"] + x1, bounds["y"] + y1)
        page.mouse.down()
        page.mouse.move(bounds["x"] + x2, bounds["y"] + y2, steps=6)
        page.mouse.up()

    # The collapsed branch has two hidden children. Only the visible map needs to fit.
    panel = page.locator("#mind-quick-panel")
    marquee(124, 312)
    expect(panel.locator("#mind-panel-title")).to_have_text("主题选区")
    expect(panel.locator("#mind-panel-topic")).to_have_text("2 个主题")
    expect(panel.locator("#property-geometry")).to_have_count(0)
    # The same fields edit a topic selection. A single undo restores both topics.
    click_topic(216, 28.5)
    panel.locator('[data-paint-value="#ffedb8"]').click()
    marquee(124, 312)
    expect(panel.locator('[name="topicFill"]')).to_have_attribute("placeholder", "不同值")
    panel.locator('[data-paint-value="#dbeafe"]').click()
    painted = project_payload(invoke("snapshot")["encoded"])["document"]["objects"]["map"]["topics"]
    assert {key for key, value in painted.items() if value.get("appearance", {}).get("fill") == "#dbeafe"} == {"branch", "leaf"}
    canvas.press("Control+z")
    expect(panel.locator('[name="topicFill"]')).to_have_attribute("placeholder", "不同值")
    canvas.press("Control+z")
    assert project_payload(invoke("snapshot")["encoded"])["document"]["objects"]["map"] == mindmap
    bounds = invoke("call", name="canvas_read", arguments={"scope": "selection"})["objects"][0]["bounds"]
    marquee(bounds["min"]["x"] - 10, bounds["max"]["x"] + 10)
    expect(panel.locator("#mind-panel-title")).to_have_text("脑图")
    expect(panel.locator("#mind-panel-topic")).to_contain_text("5 个主题")
    expect(panel.locator("#property-parent")).to_be_hidden()
    expect(panel.locator("#property-geometry")).to_be_visible()
    expect(panel.locator('input[name="mindLayout"]')).to_have_count(10)
    expect(panel.locator('input[name="mindSkin"]')).to_have_count(3)
    expect(panel.locator('input[name="mindPalette"]')).to_have_count(4)
    mind_action(panel, "折叠脑图").click()
    expect(mind_action(panel, "展开脑图")).to_be_enabled()
    canvas.press("Control+z")
    panel.locator('[name="mindSkin"][value="capsule"]').check()
    mint = panel.locator('[name="mindPalette"][value="mint"]')
    mint.check()
    mint.press("ArrowRight")
    expect(panel.locator('[name="mindPalette"][value="warm"]')).to_be_checked()
    canvas.press("Control+z")
    expect(mint).to_be_checked()
    expect(panel.locator('[name="mindSkin"][value="capsule"]')).to_be_checked()
    canvas.press("Control+z")
    canvas.press("Control+z")
    assert project_payload(invoke("snapshot")["encoded"])["document"]["objects"]["map"] == mindmap
    verify_mindmap_fonts(page, invoke, click_topic)
    click_topic(216, 28.5, button="right")
    expect(page.get_by_role("menuitem", name="整张脑图的图层")).to_have_count(0)
    page.keyboard.press("Escape")
    canvas.press("]")
    assert project_payload(invoke("snapshot")["encoded"])["document"]["order"] == ["map", "note"]
    page.locator("#property-parent").click()
    canvas.press("]")
    reordered = project_payload(invoke("snapshot")["encoded"])["document"]
    assert reordered["order"] == ["note", "map"]
    assert reordered["objects"]["map"]["topics"] == topics
    canvas.press("[")
    assert project_payload(invoke("snapshot")["encoded"])["document"]["order"] == ["map", "note"]
    click_topic(216, 28.5)

    assert saved_flags() == {}
    panel = page.locator("#mind-quick-panel")
    expect(page.locator("#tool-select")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#tool-mind")).to_have_attribute("aria-pressed", "false")
    verify_dock_keys(page, "mind-tools", ["Tab", "Enter", "F2", "Esc"])
    check_tool_spacing(page)
    expect(panel.locator("#mind-panel-topic")).to_contain_text("随访")
    expect(panel.locator('[data-custom="geometry"]')).to_have_count(0)
    expect(panel.locator("[data-scope]")).to_have_count(0)
    expect(panel.locator("#mind-panel-title")).to_have_text("脑图主题")
    canvas.press("Control+Enter")
    assert saved_flags() == {"leaf": True}
    canvas.press("Control+NumpadEnter")
    assert saved_flags() == {}
    arrange = page.locator('[data-desktop-menu="arrange"]')
    trigger = arrange.locator("summary")
    align = arrange.get_by_role("group", name="主题文字对齐")
    center = panel.locator('[name="topicAlign"][value="center"]')
    expect(center).to_be_checked()
    width = panel.locator('[name="topicWidth"]')
    expect(width).to_be_visible()
    expect(panel.locator('[data-custom="topic"]')).to_have_count(0)
    panel.get_by_role("button", name="换行宽度 144", exact=True).click()
    expect(width).to_have_value("144")
    width.fill("125")
    width.press("Escape")
    expect(width).to_have_value("144")
    width.fill("240")
    width.press("Tab")
    expect(width).to_have_value("144")
    stroke = panel.locator('[name="topicStrokeWidth"]')
    stroke.fill("2.5")
    stroke.press("Enter")
    expect(stroke).to_have_value("2.5")
    panel.get_by_role("button", name="恢复自动宽度", exact=True).click()
    expect(width).to_have_value("")
    expect(stroke).to_have_value("2.5")
    fill = panel.locator('[name="topicFill"]')
    fill.fill("#35445c")
    fill.press("Enter")
    expect(fill).to_have_value("#35445c")
    fill.fill("#abcdef")
    fill.press("Escape")
    expect(fill).to_have_value("#35445c")
    panel.get_by_role("button", name="继承脑图样式", exact=True).click()
    expect(stroke).to_have_value("")
    expect(fill).to_have_value("")
    canvas.press("Control+z")
    expect(stroke).to_have_value("2.5")
    expect(fill).to_have_value("#35445c")
    canvas.press("Control+y")
    assert project_payload(invoke("snapshot")["encoded"])["document"]["objects"]["map"] == mindmap
    trigger.click()
    expect(align.get_by_role("button")).to_have_text(["左对齐", "居中", "右对齐"])
    expect(align.get_by_role("button", name="居中")).to_have_attribute("aria-pressed", "true")
    expect(arrange.locator('[data-workbench-command="distribute-x"]')).to_have_count(0)
    align.get_by_role("button", name="左对齐").click()
    expect(canvas).to_be_focused()
    expect(panel.locator('[name="topicAlign"][value="left"]')).to_be_checked()
    canvas.press("F2")
    field = page.locator(".node-editor textarea")
    expect(field).to_have_css("text-align", "left")
    field.press("Escape")
    panel.locator('[name="topicAlign"][value="right"]').check()
    trigger.click()
    expect(align.get_by_role("button", name="右对齐")).to_have_attribute("aria-pressed", "true")
    align.get_by_role("button", name="居中").click()
    expect(center).to_be_checked()
    assert project_payload(invoke("snapshot")["encoded"])["document"]["objects"]["map"] == mindmap
    panel.locator("#property-parent").click()
    expect(panel.locator('[name="mindLayout"][value="right"]')).to_be_checked()
    open_mind_layout(panel)
    panel.locator('[name="mindLayout"][value="grid"]').check()
    expect(panel.locator('[name="mindDensity"]')).to_have_count(0)
    expect(panel.locator('[name="gridColumns"]')).to_be_visible()
    expect(page.locator("#mind-grid-columns")).to_be_hidden()
    panel.locator("#close-mind-properties").click()
    expect(page.locator("#mind-grid-columns")).to_be_visible()
    canvas.press("Alt+F10")
    for w, h in [(820, 720), (740, 620), (400, 420), (380, 720), (320, 720), (1280, 800)]:
        page.set_viewport_size({"width": w, "height": h})
        check_tool_spacing(page)
        assert panel.locator("#mind-panel-fields").evaluate("e => e.clientHeight >= 44 && e.scrollWidth <= e.clientWidth")
    canvas.press("Control+z")
    expect(panel.locator('[name="mindLayout"][value="right"]')).to_be_checked()
    spacing = panel.locator('[name="mindSpacing"]')
    scale = panel.locator('[name="mindScale"]')
    expect(spacing).to_be_visible()
    expect(scale).to_be_visible()
    compact = panel.locator('[name="mindDensity"][value="compact"]')
    compact.check()
    expect(spacing).to_have_value("10")
    spacing.fill("12")
    spacing.press("Enter")
    panel.locator('[name="mindDensity"][value="loose"]').check()
    expect(spacing).to_have_value("26")
    compact.check()
    expect(spacing).to_have_value("12")
    scale.fill("130")
    scale.press("Escape")
    expect(scale).to_have_value("100")
    panel.get_by_role("button", name="恢复本档间距 (10)").click()
    expect(spacing).to_have_value("10")
    panel.locator('[name="mindDensity"][value="default"]').check()
    expect(spacing).to_have_value("17")
    assert project_payload(invoke("snapshot")["encoded"])["document"]["objects"]["map"] == mindmap
    open_mind_layout(panel)
    fields = panel.locator("#mind-panel-fields")
    fields.evaluate("e => e.scrollTop = e.scrollHeight")
    offset = fields.evaluate("e => e.scrollTop")
    assert offset > 0
    click_topic(216, 28.5)
    expect(panel.locator('[name="mindLayout"]')).to_have_count(0)
    assert fields.evaluate("e => e.scrollTop") == 0
    switch = page.locator(".mind-view-switch")
    switch.get_by_role("button", name="大纲", exact=True).click()
    expect(page.locator('[data-outline-topic="leaf"]')).to_have_attribute("aria-selected", "true")
    expect(panel.locator("#mind-panel-title")).to_have_text("脑图主题")
    outline = page.locator("#mind-workbench")
    for label in ("属性面板", "撤销", "重做"):
        expect(outline.get_by_role("button", name=label, exact=True)).to_be_visible()
    for selector in (".mind-workbench-bar", ".mind-outline-nav", ".mind-outline-document"):
        bounds = outline.locator(selector).bounding_box()
        assert bounds["x"] + bounds["width"] < panel.bounding_box()["x"]
    page.keyboard.press("Control+f")
    search = outline.get_by_role("searchbox", name="查找主题和备注")
    search.fill("清点设备")
    expect(outline.locator('[data-outline-topic="first"]')).to_have_attribute("aria-selected", "true")
    expect(panel.locator("#mind-panel-topic")).to_contain_text("随访")
    search.press("Enter")
    expect(panel.locator("#mind-panel-topic")).to_contain_text("清点设备")
    expect(panel.locator("#mind-panel-title")).to_have_text("脑图主题")
    expect(outline.locator('[data-outline-topic="first"]')).to_be_focused()
    outline.get_by_role("button", name="聚焦分支").click()
    expect(outline.locator('[data-outline-topic="branch"]')).to_have_attribute("aria-level", "1")
    page.keyboard.press("Escape")
    expect(outline.locator('[data-outline-topic="root"]')).to_be_visible()
    panel.locator("#close-mind-properties").click()
    page.keyboard.press("End")
    expect(outline.locator('[data-outline-topic="leaf"]')).to_be_focused()
    page.locator("#toggle-mind-properties").click()
    expect(panel.locator("#mind-panel-topic")).to_contain_text("随访")
    expect(panel.locator("#mind-panel-title")).to_have_text("脑图主题")
    assert project_payload(invoke("snapshot")["encoded"])["document"]["objects"]["map"] == mindmap
    switch.get_by_role("button", name="脑图", exact=True).click()
    expect(panel.locator("#mind-panel-topic")).to_contain_text("随访")
    panel.locator("#close-mind-properties").click()
    expect(panel).to_be_hidden()
    canvas.press("Alt+F10")
    expect(page.locator("#toggle-mind-properties")).to_have_attribute("aria-expanded", "true")
    expect(panel.locator(":focus")).to_have_count(1)
    command("快捷操作", "标记完成")
    assert saved_flags() == {"leaf": True}
    context_action(216, 28.5, "取消完成")
    assert saved_flags() == {}
    canvas.click(position={"x": 20, "y": 150})
    context_action(216, -28.5, "完成整个分支")
    hidden_leaves = {"first": True, "second": True}
    assert saved_flags() == hidden_leaves
    context_action(216, -28.5, "重开整个分支")
    assert saved_flags() == {}
    native_menu(page, "undo")
    assert saved_flags() == hidden_leaves
    click_topic(0, 0)
    command("脑图操作", "完成整张脑图")
    all_leaves = hidden_leaves | {"leaf": True}
    assert saved_flags() == all_leaves
    expect(panel.locator('details[data-mi-fold="actions"] > summary')).to_contain_text("已完成 5 / 5")

    exports = {}
    for kind, modules in (("svg", []), ("pdf", ["/app/mindmap-pdf.js"]),
                          ("pptx", ["/app/mindmap-pdf.js", "/app/mindmap-pptx.js"])):
        native_menu(page, "mind-export-" + kind)
        # Autosave can replace the status line while the export notice is still visible.
        expect(page.locator("#canvas-notice")).to_have_text("已导出脑图 · 完成计划." + kind, timeout=12000)
        assert loaded_export_modules() == modules
        exports[kind] = bytes(page.evaluate("kind => desktopTestFiles.exports[kind]", kind))
    svg = ET.fromstring(exports["svg"])
    ns = {"svg": "http://www.w3.org/2000/svg"}
    assert ["".join(label.itertext()) for label in svg.findall(".//svg:text", ns)] == ["完成计划", "现场准备", "+2", "随访"]
    checks = svg.findall(".//svg:polyline", ns)
    assert len(checks) == 3
    root_mark = checks[0]
    assert root_mark.attrib["stroke"] == "#307755"
    _, _, x, y, _, _ = map(float, root_mark.attrib["points"].split())
    sx, sy = screen(x, y)
    pixels = canvas.evaluate("""(canvas, [x,y]) => {
      const px = Math.floor(x * canvas.width / canvas.clientWidth), py = Math.floor(y * canvas.height / canvas.clientHeight);
      return [...canvas.getContext('2d').getImageData(px-1, py-1, 3, 3).data];
    }""", [sx, sy])

    def mark_pixels(rgba):
        return any(sum(abs(a - b) for a, b in zip(rgba[i:i+3], [48, 119, 85])) < 40 for i in range(0, len(rgba), 4))

    assert mark_pixels(pixels), pixels
    assert exports["pdf"].startswith(b"%PDF-") and b"/Subtype /Image" in exports["pdf"]
    with zipfile.ZipFile(BytesIO(exports["pptx"])) as deck:
        image = next(name for name in deck.namelist() if name.startswith("ppt/media/") and name.endswith(".png"))
        png = base64.b64encode(deck.read(image)).decode("ascii")
    left, top, width, _ = map(float, svg.attrib["viewBox"].split())
    raster = page.evaluate("""async ([png, x, y, width]) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(png), c=>c.charCodeAt(0))], {type:'image/png'}));
      const canvas = new OffscreenCanvas(image.width, image.height), c = canvas.getContext('2d');
      c.drawImage(image, 0, 0); image.close();
      const scale = canvas.width / width;
      return [...c.getImageData(Math.floor(x * scale)-1, Math.floor(y * scale)-1, 3, 3).data];
    }""", [png, x - left, y - top, width])
    assert mark_pixels(raster), raster

    saves = page.evaluate("desktopTestFiles.saves.length")
    native_menu(page, "save")
    expect(page.locator("#status")).to_have_text("保存中…")
    page.wait_for_function("count => desktopTestFiles.saves.length === count", arg=saves + 1)
    saved = page.evaluate("desktopTestFiles.saves.at(-1).encoded")
    page.evaluate("fileName => desktopTestFiles.finish({fileId:'completion-file', fileName})", filename)
    expect(page.locator("#status")).to_have_text("已保存到工程文件")
    page.reload()
    camera = open_project(saved)
    assert saved_flags() == all_leaves
    click_topic(0, 0, button="right")
    expect(page.get_by_role("menuitem", name="删除整张脑图")).to_have_count(0)
    page.get_by_role("menuitem", name="选择整图").click()
    mind_action(panel, "重开整张脑图").click()
    assert saved_flags() == {}
    native_menu(page, "undo")
    assert saved_flags() == all_leaves

    # Changing the layout requires a real map selection.
    click_topic(216, 28.5)
    panel.locator("#property-parent").click()
    choices = panel.locator('input[name="mindLayout"]')
    expect(choices).to_have_count(10)
    layouts = choices.evaluate_all("inputs => inputs.map(input => input.value)")
    assert set(layouts) == {"left","right","balanced","tree","logic","org","bracket","grid","fishbone","timeline"}
    open_mind_layout(panel)
    for layout in layouts:
        choice = panel.locator(f'input[name="mindLayout"][value="{layout}"]')
        choice.check()
        expect(choice).to_be_checked()
        expect(panel.locator("#mind-panel-title")).to_have_text("脑图")
        expect(panel.locator("#mind-panel-topic")).to_contain_text("完成计划")
        state = project_payload(invoke("snapshot")["encoded"])["document"]
        assert state["objects"]["map"]["layout"] == layout
        assert saved_flags() == all_leaves
    assert panel.evaluate("e => e.scrollWidth <= e.clientWidth")
    canvas.press("Control+z")
    expect(panel.locator(f'input[name="mindLayout"][value="{layouts[-2]}"]')).to_be_checked()


def verify_calendar_desktop(context, url):
    page = context.new_page()
    page.goto(url)
    encoded = json.dumps({"format":"mg-canvas.project","version":3,"id":"desk-cal","objects":[
        {"kind":"calendar","id":"schedule","at":{"x":0,"y":0},"month":"2027-01","entries":{"2027-01-01":"原文"}}]})
    # A previous release filled a default label without storing it in the project.
    draft = {"target":{"kind":"calendar","id":"schedule","day":"2027-01-01","before":"原文",
                       "beforeHoliday":"元旦","holiday":"家庭聚会"},
             "value":"原文\n草稿","start":3,"end":5}
    page.evaluate("args=>{window.resumeCalendar=desktopTest(['open',args])}", {
        "fileName":"calendar.mgcanvas","fileId":"cal-file","encoded":encoded,
        "recovery":{"encoded":encoded,"copyOnly":False,"draft":draft}})
    page.get_by_role("dialog", name="发现工程恢复文件").get_by_role("button", name="恢复编辑").click()
    assert page.evaluate("resumeCalendar")["ok"]
    field = page.locator("#calendar-editor textarea")
    expect(field).to_have_value(draft["value"])
    expect(page.get_by_role("textbox", name="日期标注")).to_have_value("家庭聚会")
    assert field.evaluate("f=>[f.selectionStart,f.selectionEnd]") == [3, 5]
    field.fill("明年安排")
    page.wait_for_function("()=>desktopTestFiles.checkpoints.at(-1)?.draft?.value==='明年安排'")
    assert page.evaluate("desktopTestFiles.checkpoints.at(-1).draft.target") == {**draft["target"], "beforeHoliday":""}
    expect(page.locator("#status")).to_contain_text("日程草稿已暂存")
    field.press("Escape")
    page.wait_for_function("()=>!desktopTestFiles.checkpoints.at(-1).draft")
    if page.locator("#property-parent").is_visible():
        page.locator("#property-parent").click()
    if not page.locator("#mind-quick-panel").is_visible():
        page.locator("#toggle-mind-properties").click()
    page.locator("#canvas").press("F2")
    day = page.locator("#property-day-slot #calendar-editor")
    expect(day).to_have_attribute("data-part", "date")
    expect(page.locator("#property-geometry")).to_have_count(0)
    day.locator('[data-mode="list"]').click()
    day.locator("[data-add-note]").click()
    expect(day).to_have_attribute("data-part", "event")
    expect(day.locator(".day-modes")).to_be_hidden()
    day.locator(".day-quick input[type=text]").fill("确认时间")
    day.locator("[data-quick-done]").check()
    day.locator("[data-quick-color]").select_option(index=1)
    day.locator("[data-submit-note]").click()
    expect(day).to_have_attribute("data-part", "date")
    expect(day.locator(".day-list")).to_contain_text("确认时间")
    day.locator("[data-calendar-parent]").click()
    expect(page.locator("#calendar-editor")).to_have_count(1)
    expect(page.locator("#calendar-editor")).to_be_hidden()
    expect(page.locator("#property-geometry")).to_be_visible()
    expect(page.locator("#mind-panel-title")).to_have_text("日历")
    page.close()


def verify_temporary_notes(browser):
    request, url = desktop_route()
    errors = []
    with professional_context(browser) as context:
        context.route("**/*", request)
        install_windows_bridge(context)
        context.add_init_script("""{
          localStorage.setItem("mg-canvas:book-swap-welcome-v1","seen");
          const old=window.__TAURI_INTERNALS__.invoke;
          window.__TAURI_INTERNALS__.invoke=async (cmd,args={},opt)=>{
            if(cmd==="desktop_project_settings"){
              const result=await old(cmd,args,opt);
              if(args.recoveryLocation==="choose"){
                if(window.pickLocation==="error")throw Error("空间不足");
                if(window.pickLocation)localStorage.setItem("test-directory",window.pickLocation+"/MG-Canvas-Recovery");
              }
              if(args.recoveryLocation==="default")localStorage.removeItem("test-directory");
              const path=localStorage.getItem("test-directory");
              return {...result,recoveryDirectory:path||"AppData/recovery",customRecovery:!!path};
            }
            if(cmd!=="desktop_drafts")return old(cmd,args,opt);
            const note=JSON.parse(localStorage.getItem("test-note")||"null");
            if(!note)return [];
            const entry={id:note.draftId,modified:1700000000000,deleted:note.deleted};
            if(args.action==="move"){
              note.deleted=args.deleted?undefined:Date.now();
              localStorage.setItem("test-note",JSON.stringify(note));
              return true;
            }
            if(args.action==="trash")return entry.deleted?[entry]:[];
            if(!args.draftId)return entry.deleted?[]:[entry];
            const meta=new TextEncoder().encode(JSON.stringify({draft:note.draft,copyOnly:true}));
            const bytes=Uint8Array.fromBase64(note.encoded.split(String.fromCharCode(10))[1]);
            const result=new Uint8Array(4+meta.length+bytes.length);
            new DataView(result.buffer).setUint32(0,meta.length,true);
            result.set(meta,4);result.set(bytes,4+meta.length);return result.buffer;
          };
        }""")

        def start(suffix=""):
            page = context.new_page()
            page.set_default_timeout(8000)
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(url+suffix)
            expect(page.locator("#canvas")).to_be_visible()
            return page

        def call(page, action, **args):
            return page.evaluate("req=>desktopTest(req)", [action,args])

        page = start()
        toolbar_action(page).click()
        settings=page.locator("#desktop-settings")
        settings.get_by_role("button",name="保存与恢复").click()
        expect(settings.locator("#close-to-local")).to_be_checked()
        expect(settings.locator("#desktop-clear-protect")).to_have_attribute("aria-checked","true")
        expect(settings.locator("#desktop-zip-history")).to_have_attribute("aria-checked","true")
        path = settings.locator("#desktop-recovery-path")
        choose = settings.locator("#desktop-recovery-choose")
        reset = settings.locator("#desktop-recovery-default")
        expect(path).to_contain_text("AppData/recovery")
        expect(reset).to_be_disabled()
        choose.click()  # Cancel the native folder picker.
        expect(path).to_contain_text("AppData/recovery")
        page.evaluate("window.pickLocation='D:/个人 笔记'")
        choose.click()
        expect(path).to_have_text("D:/个人 笔记/MG-Canvas-Recovery")
        expect(reset).to_be_enabled()
        page.evaluate("window.pickLocation='error'")
        choose.click()
        expect(settings.locator("#desktop-recovery-status")).to_contain_text("空间不足")
        expect(path).to_have_text("D:/个人 笔记/MG-Canvas-Recovery")
        page.reload()
        toolbar_action(page).click()
        settings.get_by_role("button", name="保存与恢复").click()
        expect(path).to_have_text("D:/个人 笔记/MG-Canvas-Recovery")
        reset.click()
        expect(path).to_contain_text("应用数据目录（默认）")
        expect(reset).to_be_disabled()
        settings.locator("#desktop-save-interval").select_option("10")
        assert page.evaluate("localStorage.getItem('mg-canvas:desktop-save-interval')")== "10"
        settings.locator("#desktop-save-interval").select_option("5")
        settings.get_by_role("button",name="关闭设置").click()
        initial = call(page, "snapshot")
        result = call(page, "call", name="canvas_edit", arguments={
            "baseRevision":initial["revision"],"operationId":"note",
            "operations":[{"op":"node","id":"note","label":"临时会议记录","x":0,"y":0}]})
        assert result["ok"], result
        page.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
        page.wait_for_function("() => desktopTestFiles.closeRequests===1")
        assert page.evaluate("desktopTestFiles.keptDraft && !desktopTestFiles.saves.length")
        page.evaluate("localStorage.setItem('test-note',JSON.stringify(desktopTestFiles.checkpoints.at(-1)))")
        page.close()
        page = start("?window=project-blank-second")
        assert not project_payload(call(page,"snapshot")["encoded"])["document"]["order"]
        page.locator("#desktop-file").click()
        expect(page.locator(".desktop-notes strong")).to_have_text("临时会议记录")
        expect(page.locator(".desktop-notes img")).to_have_count(1)
        page.get_by_role("button",name="移入回收站").click()
        page.get_by_role("button",name="恢复",exact=True).click()
        page.get_by_role("button",name="还原",exact=True).click()
        expect(page.locator(".desktop-notes strong")).to_have_text("临时会议记录")
        page.evaluate("""() => {
            const note=JSON.parse(localStorage.getItem('test-note'));
            note.draft={target:{kind:"label",id:"note"},value:"还没确认的文字",start:1,end:3};
            localStorage.setItem('test-note',JSON.stringify(note));
        }""")
        page.close()
        page = start()
        page.wait_for_function("() => desktopTestFiles.bindings.some(x=>x.draftId?.startsWith('draft-note-'))")
        field = page.get_by_role("textbox",name="流程节点名称")
        expect(field).to_have_value("还没确认的文字")
        expect(field).to_be_focused()
        assert field.evaluate("e => [e.selectionStart,e.selectionEnd]") == [1,3]
        field.press("Enter")
        assert project_payload(call(page,"snapshot")["encoded"])["document"]["order"]==["note"]
        page.locator("#canvas").press("Control+s")
        page.wait_for_function("() => desktopTestFiles.saves.length===1")
        assert page.evaluate("desktopTestFiles.saves[0].mode==='choose'")
        page.evaluate("desktopTestFiles.finish(null)")
        expect(page.locator("#status")).to_contain_text("已取消选择保存位置")
        assert page.evaluate("desktopTestFiles.checkpoints.at(-1).draftId===desktopTestFiles.bindings.at(-1).draftId")
        page.locator("#canvas").press("Control+s")
        page.wait_for_function("() => desktopTestFiles.saves.length===2")
        assert project_payload(page.evaluate("desktopTestFiles.saves[1].encoded"))["document"]["objects"]["note"]["label"] == "还没确认的文字"
        page.evaluate("desktopTestFiles.finish({fileId:'named',fileName:'会议.mgcanvas'})")
        expect(page.locator("#status")).to_have_text("已保存到工程文件")
        canvas = page.locator("#canvas")
        canvas.press("Control+a")
        canvas.press("Delete")
        page.wait_for_function("() => desktopTestFiles.checkpoints.at(-1)?.fileId==='named'")
        expect(page.locator("#desktop-confirm-clear")).to_be_visible(timeout=8000)
        assert page.evaluate("desktopTestFiles.saves.length") == 2
        # The dialog hides before its queued close event releases the save guard.
        page.locator("#desktop-confirm-clear").evaluate("""dialog => {
            dialog.addEventListener("close", () => { dialog.dataset.cancelled = dialog.returnValue }, {once:true})
        }""")
        page.get_by_role("button",name="取消",exact=True).click()
        expect(page.locator("#desktop-confirm-clear")).to_have_attribute("data-cancelled", "cancel")
        page.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
        page.get_by_role("button",name="恢复上次内容").click()
        expect(page.locator("#workspace")).not_to_have_attribute("inert","")
        assert project_payload(call(page,"snapshot")["encoded"])["document"]["order"]==["note"]
        assert page.evaluate("!desktopTestFiles.closeRequests")
        canvas.press("Control+a")
        canvas.press("Delete")
        canvas.press("Control+s")
        page.get_by_role("button",name="确认清空").click()
        page.wait_for_function("() => desktopTestFiles.saves.length===3")
        assert page.evaluate("desktopTestFiles.saves[2].emptyBoard")
        page.evaluate("desktopTestFiles.finish({fileId:'named',fileName:'会议.mgcanvas'})")
        expect(page.locator("#status")).to_have_text("已保存到工程文件")
        assert not errors, errors
        print("Verified custom recovery folders, reset, local notes, close, trash, restore, restart, Save As and blank overwrite protection.")


def verify_auto_named_desktop(main, invoke):
    with main.expect_popup() as opened:
        native_menu(main, "project-new")
    project = opened.value
    canvas = project.locator("#canvas")
    title, status = project.locator("#project-title"), project.locator("#status")
    expect(canvas).to_be_visible()
    toggle_thumbnails(project, True)
    if not project.locator("#tool-mind").is_visible():
        project.locator("#toggle-creation").click()
    project.locator("#tool-mind").click()
    canvas.click(position={"x": 320, "y": 220})
    topic = project.get_by_role("textbox", name="脑图主题内容")
    topic.fill("会议室预约")
    project.wait_for_function("() => desktopTestFiles.checkpoints.at(-1)?.draft?.value === '会议室预约'")
    assert project.evaluate("desktopTestFiles.saves.length") == 0
    topic.press("Enter")
    project.wait_for_function("() => desktopTestFiles.saves.length === 1")
    initial = project.evaluate("desktopTestFiles.saves[0]")
    assert initial["mode"] == "automatic" and initial["suggestedName"] == "会议室预约"
    assert thumbnail(initial["encoded"])
    assert initial.get("fileId") is None
    document = project_payload(initial["encoded"])["document"]
    mind = document["objects"][document["order"][0]]
    assert mind["topics"][mind["rootId"]]["text"] == "会议室预约"
    project.evaluate("desktopTestFiles.finish({fileId: 'auto-file', fileName: '会议室预约 (2).mgcanvas'})")
    expect(title).to_have_text("会议室预约 (2)")
    expect(status).to_have_text("已保存到工程文件")

    canvas.press("F2")
    topic.fill("门禁管理")
    project.wait_for_function("() => desktopTestFiles.checkpoints.at(-1)?.draft?.value === '门禁管理'")
    assert project.evaluate("desktopTestFiles.saves.length") == 1
    topic.fill("门禁管理草稿")
    project.wait_for_function("() => desktopTestFiles.checkpoints.at(-1)?.draft?.value === '门禁管理草稿'")
    assert project.evaluate("desktopTestFiles.checkpoints.at(-1).encoded === undefined")
    topic.fill("门禁管理")
    topic.press("Enter")
    project.wait_for_function("() => desktopTestFiles.saves.length === 2")
    rename = project.evaluate("desktopTestFiles.saves[1]")
    assert rename["mode"] == "automatic" and rename["fileId"] == "auto-file"
    assert rename["suggestedName"] == "门禁管理"
    old_path = "C:/isolated/会议室预约 (2).mgcanvas"
    project.evaluate("filePath => desktopTestFiles.finish({fileId: 'auto-file', fileName: '会议室预约 (2).mgcanvas', filePath, renameError:'目标已存在'})", old_path)
    expect(title).to_have_text("会议室预约 (2)")
    expect(status).to_contain_text(f"已保存到 {old_path} · 自动改名失败 · 目标已存在")
    assert invoke(project, "snapshot")["fileName"] == "会议室预约 (2).mgcanvas"
    native_menu(project, "save")
    project.wait_for_function("() => desktopTestFiles.saves.length === 3")
    retry = project.evaluate("desktopTestFiles.saves.at(-1)")
    assert retry["mode"] == "automatic" and retry["fileId"] == "auto-file"
    assert retry["suggestedName"] == "门禁管理" and retry.get("encoded") is None
    project.evaluate("desktopTestFiles.finish({fileId: 'auto-file', fileName: '门禁管理.mgcanvas'})")
    expect(title).to_have_text("门禁管理")
    expect(status).to_have_text("已保存到工程文件")
    assert invoke(project, "snapshot")["fileName"] == "门禁管理.mgcanvas"
    button = project.locator("button.desktop-file-name")
    field = project.get_by_role("textbox", name="文件名", exact=True)
    button.click()
    expect(field).to_be_focused()
    assert field.evaluate("el => el.selectionStart === 0 && el.selectionEnd === el.value.length")
    field.fill("取消更名")
    field.press("Escape")
    expect(canvas).to_be_focused()
    expect(button).to_have_text("门禁管理")
    button.click()
    field.fill("新文件.mgcanvas")
    field.dispatch_event("keydown", {"key": "Enter", "isComposing": True})
    expect(field).to_be_focused()
    field.press("Enter")
    project.wait_for_function("() => desktopTestFiles.saves.length === 4")
    change = project.evaluate("desktopTestFiles.saves.at(-1)")
    assert change["mode"] == "rename" and change["fileId"] == "auto-file"
    assert change["suggestedName"] == "新文件" and change.get("encoded") is None
    project.evaluate("desktopTestFiles.finish({fileId:'auto-file',fileName:'门禁管理.mgcanvas',renameError:'文件被占用'})")
    expect(status).to_contain_text("改名失败 · 文件被占用")
    expect(button).to_have_text("门禁管理")
    button.click()
    field.fill("新文件")
    field.press("Tab")
    project.wait_for_function("() => desktopTestFiles.saves.length === 5")
    project.evaluate("desktopTestFiles.finish({fileId:'auto-file',fileName:'新文件 (2).mgcanvas'})")
    expect(button).to_have_text("新文件 (2)")
    assert invoke(project, "snapshot")["fileName"] == "新文件 (2).mgcanvas"
    canvas.press("F2")
    topic.fill("新的根主题")
    topic.press("Enter")
    expect(status).to_have_text("已自动保存恢复文件")
    native_menu(project, "save")
    project.wait_for_function("() => desktopTestFiles.saves.length === 6")
    assert project.evaluate("desktopTestFiles.saves.at(-1).mode") == "current"
    project.evaluate("desktopTestFiles.finish({fileId:'auto-file',fileName:'新文件 (2).mgcanvas'})")
    expect(status).to_have_text("已保存到工程文件")
    project.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
    project.wait_for_function("() => desktopTestFiles.closeRequests === 1")
    assert project.evaluate("desktopTestFiles.saves.length") == 6
    project.close()


def verify_new_desktop_project(main, invoke):
    with main.expect_popup() as opened:
        native_menu(main, "project-new")
    project = opened.value
    title, status = project.locator("#project-title"), project.locator("#status")
    expect(title).to_have_text("未命名")
    expect(status).to_have_text("新建画板")
    initial = invoke(project, "snapshot")
    empty = project_payload(initial["encoded"])
    assert not empty["document"]["order"] and not empty["assets"], initial
    assert empty["document"]["id"] != project_payload(invoke(main, "snapshot")["encoded"])["document"]["id"]

    with project.expect_popup() as opened:
        project.keyboard.press("Control+n")
    another = opened.value
    expect(another.locator("#project-title")).to_have_text("未命名")
    other = project_payload(invoke(another, "snapshot")["encoded"])
    assert not other["document"]["order"] and other["document"]["id"] != empty["document"]["id"]
    another.set_viewport_size({"width": 1280, "height": 680})
    another.locator("button.desktop-file-name").click()
    field = another.locator("#desktop-filename")
    expect(field).to_be_focused()
    save_state = another.locator(".desktop-toolbar-project .desktop-save-state")
    expect(save_state).to_be_visible()
    expect(save_state).to_have_text("新建画板")
    # The focus outline must stay clear of the save label and surrounding commands.
    assert field.evaluate("""input => {
        const css = getComputedStyle(input), box = input.getBoundingClientRect()
        const width = parseFloat(css.outlineWidth)
        const state = input.closest(".desktop-toolbar-project").querySelector(".desktop-save-state")
        return width > 0 && width + parseFloat(css.outlineOffset) <= 0 && state.getBoundingClientRect().left - box.right >= 8
    }""")
    for width in (560, 415, 320):
        another.set_viewport_size({"width": width, "height": 680})
        expect(field).to_be_focused()
        expect(field).to_be_in_viewport(ratio=1)
        expect(save_state).to_be_hidden()
        assert field.evaluate("""input => {
            const box = input.getBoundingClientRect(), region = input.closest(".desktop-toolbar-project").getBoundingClientRect()
            const inside = box.left >= region.left && box.right <= region.right
            const below = box.top >= region.bottom && box.right < document.querySelector("#canvas-navigation").getBoundingClientRect().left
            return box.width >= 76 && (inside || below)
        }"""), width
    field.fill("空白画板")
    field.press("Enter")
    another.wait_for_function("() => desktopTestFiles.saves.length === 1")
    first = another.evaluate("desktopTestFiles.saves[0]")
    assert first["mode"] == "choose" and first["suggestedName"] == "空白画板" and first["encoded"]
    another.evaluate("desktopTestFiles.finish({fileId:'blank',fileName:'空白画板.mgcanvas'})")
    expect(another.locator("button.desktop-file-name")).to_have_text("空白画板")
    another.close()

    toolbar_action(project).click()
    settings = project.get_by_role("dialog", name="设置")
    expect(settings).to_be_visible()
    project_tab = settings.get_by_role("button", name="工程与启动")
    save_tab = settings.get_by_role("button", name="保存与恢复")
    save_tab.click()
    expect(settings.locator("#close-to-local")).to_be_checked()
    project_tab.click()
    expect(settings.get_by_role("radio", name="橙色分支")).to_be_checked()
    thumbnails = settings.get_by_role("switch", name="显示画板缩略图")
    expect(thumbnails).not_to_be_checked()
    evidence = ROOT / "dist/qa/file-icons"
    evidence.mkdir(parents=True, exist_ok=True)
    settings.screenshot(path=evidence / "settings.png")
    for label in ("品牌笑脸", "MG 文件签", "橙色分支"):
        icon = settings.get_by_role("radio", name=label)
        icon.click()
        expect(icon).to_be_checked()
    thumbnails.click()
    expect(thumbnails).to_be_checked()
    expect(settings.get_by_role("radio", name="橙色分支")).to_be_checked()
    assert settings.locator(".file-icons img").evaluate_all("imgs => imgs.length === 3 && imgs.every(i => i.naturalWidth > 0)")
    assert settings.evaluate("el => el.scrollWidth <= el.clientWidth")
    save_tab.click()
    settings.get_by_role("radio", name="自动保存到桌面").press("ArrowDown")
    expect(settings.get_by_role("radio", name="询问保存位置")).to_be_checked()
    settings.get_by_role("button", name="关闭设置").click()
    edited = invoke(project, "call", name="canvas_edit", arguments={
        "baseRevision": initial["revision"], "operationId": "new-shape",
        "operations": [{"op": "node", "id": "flow-submit", "label": "独立窗口草稿", "x": 0, "y": 0}],
    })
    assert edited["ok"], edited
    expect(status).to_have_text("已自动保存恢复文件")
    assert project.evaluate("desktopTestFiles.checkpoints[0].draftId.startsWith('draft-')")
    project.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
    close_dialog = project.get_by_role("dialog", name="保存当前画板？")
    expect(close_dialog.get_by_role("button", name="取消")).to_be_focused()
    close_dialog.get_by_role("button", name="取消").click()
    expect(close_dialog).to_be_hidden()
    assert project.evaluate("desktopTestFiles.saves.length + desktopTestFiles.closeRequests") == 0
    project.locator("#desktop-close").click()
    close_dialog.get_by_role("button", name="保存…", exact=True).click()
    expect(status).to_have_text("保存中…")
    project.wait_for_function("() => desktopTestFiles.saves.length === 1")
    calls = project.evaluate("desktopTestFiles.saves")
    assert calls[0].get("fileId") is None and calls[0]["suggestedName"] == "独立窗口草稿" and calls[0]["mode"] == "choose"
    assert project_payload(calls[0]["encoded"])["document"]["objects"]["flow-submit"]["label"] == "独立窗口草稿"
    assert thumbnail(calls[0]["encoded"])
    project.evaluate("desktopTestFiles.finish(null)")
    expect(status).to_contain_text("已取消选择保存位置")
    expect(title).to_have_text("未命名")
    assert project.evaluate("desktopTestFiles.closeRequests") == 0
    toolbar_action(project).click()
    save_tab.click()
    expect(settings.locator("#close-choose-path")).to_be_checked()
    project_tab.click()
    expect(thumbnails).to_be_checked()
    thumbnails.click()
    expect(thumbnails).not_to_be_checked()
    save_tab.click()
    settings.locator("#close-to-desktop").check()
    settings.get_by_role("button", name="关闭设置").click()
    project.wait_for_function("() => desktopTestFiles.saves.length === 2")
    assert project.evaluate("desktopTestFiles.saves.at(-1).mode") == "automatic"
    encoded = project.evaluate("desktopTestFiles.saves.at(-1).encoded")
    with zipfile.ZipFile(BytesIO(base64.b64decode(encoded.split("\n")[1]))) as board:
        assert not board.comment
    project.evaluate("desktopTestFiles.finish({fileId: 'first-save', fileName: '巡检 初稿.mgcanvas'})")
    expect(title).to_have_text("巡检 初稿")
    expect(status).to_have_text("已保存到工程文件")
    saved = invoke(project, "snapshot")
    assert saved["fileName"] == "巡检 初稿.mgcanvas" and saved["revision"] == edited["revision"]
    assert project_payload(saved["encoded"])["fileName"] == saved["fileName"]

    toolbar_action(project).click()
    save_tab.click()
    settings.locator("#close-choose-path").check()
    settings.get_by_role("button", name="关闭设置").click()
    edited_again = invoke(project, "call", name="canvas_edit", arguments={
        "baseRevision": saved["revision"], "operationId": "rename-shape",
        "operations": [{"op": "update", "id": "flow-submit", "fields": {"label": "再次编辑"}}],
    })
    assert edited_again["ok"], edited_again
    expect(status).to_have_text("已自动保存恢复文件")
    saves = project.evaluate("desktopTestFiles.saves.length")
    native_menu(project, "save")
    expect(status).to_have_text("保存中…")
    project.wait_for_function("count => desktopTestFiles.saves.length === count", arg=saves + 1)
    assert project.evaluate("desktopTestFiles.saves.at(-1).fileId") == "first-save"
    project.evaluate("desktopTestFiles.finish(null, '磁盘上的工程文件已更改')")
    expect(status).to_contain_text("保存失败 · 磁盘上的工程文件已更改")
    native_menu(project, "save")
    expect(status).to_have_text("保存中…")
    project.wait_for_function("count => desktopTestFiles.saves.length === count", arg=saves + 2)
    project.evaluate("desktopTestFiles.finish({fileId: 'first-save', fileName: '巡检 初稿.mgcanvas'})")
    expect(status).to_have_text("已保存到工程文件")
    project.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
    project.wait_for_function("() => desktopTestFiles.closeRequests === 1")
    project.evaluate("localStorage.removeItem('mg-canvas:untitled-close')")
    project.close()


def verify_macos_frontend(context, url):
    context.add_init_script("""{
      Object.defineProperty(navigator, 'platform', {value: 'MacIntel'});
      Object.defineProperty(navigator, 'userAgentData', {value: {platform: 'macOS'}});
      window.isTauri = true;
      const settings={openMode:"reuseWindow",startup:"blank",prewarm:false,startAtLogin:false,
        thumbnails:false,fileDisplayInstalled:true,watchExternalChanges:true,blankStart:false};
      const fileId="mac-board", fileName="中文 画板 #1.mgcanvas";
      window.macRead={text:"原生剪贴板"};
      window.__TAURI_INTERNALS__ = {
        metadata: {currentWindow: {label: 'project-macos-qa'}},
        async invoke(command,body,options) {
          if(command==="desktop_next")return new Promise(()=>{});
          if(command==="desktop_project_settings"){
            if(body.menu)return null;
            if(body.change)settings[body.change.key]=body.change.value;
            if(!settings.prewarm)settings.startAtLogin=false;
            return {...settings};
          }
          if(command==="desktop_placement")return {bounds:{x:20,y:30,width:980,height:720,maximized:false}};
          if(command==="desktop_open_project"){
            if(body.pending||body.release)return null;
            return {fileId,fileName,hasData:true};
          }
          if(command==="desktop_project_data"&&body.fileId===fileId)return Uint8Array.fromBase64(window.macSource).buffer;
          if(command==="desktop_bind_project"){window.macBound=body.fileId;return;}
          if(command==="desktop_project_update")return {kind:"current"};
          if(command==="desktop_checkpoint")return {warning:null,checkpoint:"mac-checkpoint"};
          if(command==="desktop_drafts")return [];
          if(command==="macos_clipboard"){
            if(!(body instanceof ArrayBuffer))return macRead;
            const parts=window.macParts={}, bytes=new Uint8Array(body);
            let offset=0;
            for(const [mime,size] of JSON.parse(options.headers["x-mgcanvas-parts"]))
              parts[mime]=bytes.slice(offset,offset+=size);
            if(offset!==bytes.length)throw Error("Invalid pasteboard lengths");
            window.macRead={text:new TextDecoder().decode(parts["text/plain"]),html:new TextDecoder().decode(parts["text/html"])};
            return null;
          }
          if(command==="macos_export"){
            window.macFile=JSON.parse(options.headers["x-mgcanvas-name"]);
            window.macSize=body.byteLength;
            window.macExport=new Uint8Array(body).toBase64();
            return macFile;
          }
          throw Error(command);
        },
      };
    }""")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    expect(page.locator("#project-title")).to_have_text("未命名")
    native_menu(page, "desktop-settings-open")
    expect(page.locator("#desktop-settings")).to_be_visible()
    settings = page.locator("#desktop-settings")
    expect(settings.get_by_role("button", name="保存与恢复")).to_be_visible()
    settings.get_by_role("button", name="工程与启动").click()
    expect(settings.locator(".file-icons")).to_have_count(0)
    resident = settings.get_by_role("switch", name="后台预热")
    login = settings.get_by_role("switch", name="登录时自动预热")
    expect(login).to_be_disabled()
    resident.click()
    expect(login).to_be_enabled()
    login.click()
    expect(login).to_be_checked()
    resident.click()
    expect(login).not_to_be_checked()
    expect(login).to_be_disabled()
    thumbnails = settings.get_by_role("switch", name="显示画板缩略图")
    expect(thumbnails).not_to_be_checked()
    thumbnails.click()
    expect(thumbnails).to_be_checked()
    page.keyboard.press("Escape")
    # The native panel returns a file ID. The editor fetches the bytes separately.
    page.evaluate("encoded => window.macSource = encoded", base64.b64encode(FIXTURE.read_bytes()).decode())
    native_menu(page, "open-project")
    page.wait_for_function("() => window.macBound === 'mac-board'")
    expect(page.locator("button.desktop-file-name")).to_have_text("中文 画板 #1")
    expect(page.locator("#status")).to_contain_text("项目已打开")
    canvas = page.locator("#canvas")
    canvas.press("Meta+v")
    expect(page.locator("#status")).to_contain_text("已粘贴")
    canvas.press("Meta+c")
    page.wait_for_function("() => !!window.macParts")
    assert set(page.evaluate("Object.keys(macParts)")) == {"text/plain","text/html","image/png","image/svg+xml"}
    assert page.evaluate("macRead.text") == "原生剪贴板"
    assert "data-mgcanvas-clipboard" in page.evaluate("macRead.html")
    canvas.press("Meta+v")
    expect(page.locator("#status")).to_contain_text("已粘贴画布对象")
    from animated_images_browser import fixtures
    original = fixtures()["animatedGif"]
    page.evaluate("data=>window.macRead={mime:'image/gif',data}", original)
    canvas.press("Meta+v")
    expect(page.locator("#status")).to_contain_text("图片已嵌入")
    canvas.press("Meta+c")
    page.wait_for_function("() => !!window.macParts['image/gif']")
    assert page.evaluate("btoa(String.fromCharCode(...macParts['image/gif']))") == original
    native_menu(page, "project-export")
    page.wait_for_function("() => window.macSize>0")
    assert page.evaluate("macFile.endsWith('.mgcanvas')")
    with zipfile.ZipFile(BytesIO(base64.b64decode(page.evaluate("macExport")))) as board:
        assert board.comment.startswith(b"MGCANVAS-PNG/1:")
        assert max(png_size(base64.b64decode(board.comment[15:], validate=True))) <= 256
    assert not errors, errors


def verify_project_worker(context, url, worker=True):
    if not worker:
        context.add_init_script("window.Worker = undefined")
    page = context.new_page()
    errors, workers = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("worker", lambda child: workers.append(child.url))
    page.goto(url)
    expect(page.locator("#root #canvas")).to_be_visible()
    assert page.evaluate("typeof Worker") == ("function" if worker else "undefined")
    order = [f"qa-worker-{i}" for i in range(2800)]
    objects = {id: {"id": id, "kind": "shape", "shape": "rect", "at": {"x": i % 40 * 100, "y": i // 40 * 72},
                    "width": 85, "height": 53, "rotation": 0, "cornerRadius": 5,
                    "fill": "#eaf2ff", "stroke": "#668cdd", "label": f"测试节点 {i}"}
               for i, id in enumerate(order)}
    picture = json.loads((ROOT / "docs/fixtures/M5AE-Image-Cache.mgcanvas").read_bytes())
    image = next(item for item in picture["document"]["objects"].values() if item["kind"] == "image")
    asset_id = image["assetId"]
    encoded = picture["assets"][asset_id]
    objects[image["id"]] = image
    order.append(image["id"])
    document = {"schemaVersion": 1, "id": "qa-project-worker", "theme": "paper", "objects": objects,
                "order": order, "assets": {asset_id: picture["document"]["assets"][asset_id]}}
    package = {"format": "mg-canvas.project", "version": 1, "document": document, "assets": {asset_id: encoded}}
    picker = page.locator("#project-picker")
    status = page.locator("#status")

    # A warm codec can serve more than one job. Count actual transfers
    # independently of the lifetime of the underlying browser worker.
    if worker:
        page.evaluate("""() => {
            const post = Worker.prototype.postMessage;
            window.codecJobs = [];
            Worker.prototype.postMessage = function(message, ...rest) {
                if (message.kind === 'read' || message.kind === 'write-start')
                    codecJobs.push(message.encoding || message.kind);
                return post.call(this, message, ...rest);
            };
        }""")

    def upload(name, data, caption):
        assert len(data.decode("utf-8")) >= 256 * 1024
        reads = page.evaluate("window.codecJobs?.filter(k => k==='read').length || 0")
        picker.set_input_files({"name": name + ".mgcanvas", "mimeType": "application/json", "buffer": data})
        expect(status).to_contain_text(caption, timeout=12000)
        if worker:
            assert page.evaluate("codecJobs.filter(k => k==='read').length") == reads + 1

    def board():
        return page.evaluate("""async () => (await mgCanvasTools.callTool("canvas_read",{limit:1})).structuredContent.board""")

    upload("worker-legacy", json.dumps(package, ensure_ascii=False).encode(), "项目已打开")
    assert board()["objectCount"] == len(order)
    export = export_action(page, "project-export-editable")
    with page.expect_download() as download:
        export.click()
    editable = download.value.path().read_bytes()
    assert json.loads(editable)["assets"][0]["base64"] == encoded
    codecs = page.evaluate("window.codecJobs || []")
    if worker:
        assert codecs[-1] == "editable"
    export = export_action(page, "project-export-editable")
    with page.expect_download() as repeat:
        export.click()
    assert repeat.value.url == download.value.url
    assert repeat.value.path().read_bytes() == editable
    assert page.evaluate("window.codecJobs || []") == codecs

    upload("worker-editable", editable, "项目已打开")
    adopted = board()
    assert adopted["id"] == "qa-project-worker" and adopted["objectCount"] == len(order)
    # A future schema must leave the currently published board intact.
    document["id"] = "qa-invalid-worker"
    document["schemaVersion"] = 999
    upload("worker-invalid", json.dumps(package, ensure_ascii=False).encode(), "打开失败")
    assert board() == adopted
    assert bool(workers) == worker and all(url.startswith("blob:") for url in workers)
    # A duplicate in the layer list is repairable. Keep the actual object
    # and its original bytes exactly once, through both codec entry points.
    document["schemaVersion"] = 1
    document["order"] = [*order, order[-1]]
    upload("worker-order", json.dumps(package, ensure_ascii=False).encode(), "已恢复编辑")
    assert board()["id"] == document["id"] and board()["objectCount"] == len(order)
    notice = page.locator(".rescue-notice")
    expect(notice.locator(":scope > button")).to_contain_text("重复")
    notice.locator(":scope > button").click()
    expect(notice.locator("ol")).to_contain_text("document.order")
    expect(notice.locator("ol button")).to_have_count(0)
    page.keyboard.press("Escape")
    with page.expect_download() as saved:
        export_action(page, "project-export").click()
    repaired = project_payload(saved.value.path().read_bytes())
    assert repaired["document"] == {**document, "order": order}
    assert repaired["assets"] == package["assets"]
    assert not errors, errors
    page.close()


def verify_windows_node_editing(browser):
    request, url = desktop_route()
    for touch in (False, True):
        with professional_context(browser, has_touch=touch, reduced_motion="reduce") as context:
            context.route("**/*", request)
            install_windows_bridge(context)
            page = context.new_page()
            page.goto(url)
            page.get_by_role("button", name="直接使用空白画板").click()
            check_node_editing(page, android=False)


def verify_windows_touch_controls(context, url):
    install_windows_bridge(context)
    page = context.new_page()
    page.goto(url)
    page.get_by_role("button", name="直接使用空白画板").click()
    page.locator("#desktop-more").tap()
    page.locator("#zen-mode").tap()
    assert page.locator("#zen-toolbar").bounding_box()["height"] == 49
    page.get_by_role("button", name="退出禅模式").tap()
    page.locator("#tool-mind").click()
    page.locator("#canvas").click(position={"x": 480, "y": 320})
    topic = page.get_by_role("textbox", name="脑图主题内容")
    topic.fill("触控布局")
    topic.press("Enter")
    expect(page.locator(".mind-view-switch")).to_be_visible()
    for width in (1280, 1221, 1121, 901, 880, 879, 800, 631, 560, 503, 502, 480, 452, 430, 400, 360, 320, 280):
        page.set_viewport_size({"width": width, "height": 720})
        check_tool_spacing(page)
        verify_bottom_corners(page)
        expect(page.locator("#board-find")).to_be_visible()
        expect(page.locator("#toggle-mind-properties")).to_be_visible()
        expect(page.locator("#canvas-navigation button")).to_have_count(4)
        check_canvas_targets(page, 38)
    page.close()


def desktop_route():
    config = json.loads((ROOT / "src-tauri/tauri.conf.json").read_bytes())
    csp = config["app"]["security"]["csp"]
    assets = ROOT / "dist/desktop"
    origin = "http://127.0.0.1:45199"
    content_types = {
        **{f"/app/latex/{module.name}": "text/javascript" for module in (assets / "app/latex").glob("*.js")},
        **{f"/board-{style}.ico": "image/x-icon" for style in ("branch","face","tag")},
        "/index.html": "text/html", "/brand-icon.png": "image/png", "/app/style.css": "text/css",
        "/pin.html": "text/html", "/app/pin.css": "text/css", "/app/pin.js": "text/javascript",
        "/app/main.js": "text/javascript", "/app/board-html.js": "text/javascript",
        "/app/mindmap-pdf.js": "text/javascript", "/app/mindmap-pptx.js": "text/javascript",
        "/app/announcements.js": "text/javascript", "/app/design-preview.js": "text/javascript", "/app/interactions.js": "text/javascript",
        "/app/atomic-markdown.js": "text/javascript", "/app/avoidance.js": "text/javascript", "/app/handwriting.js": "text/javascript",
        "/app/fineline.js": "text/javascript", "/app/manuscript.js": "text/javascript",
        "/app/sharing.js": "text/javascript", "/app/share.css": "text/css",
        "/app/layout-editor.js": "text/javascript", "/app/layout-editor.css": "text/css",
    }

    def request(route):
        path = route.request.url.removeprefix(origin).split("?", 1)[0]
        if path in content_types:
            route.fulfill(path=assets / path[1:], content_type=content_types[path],
                          headers={"Content-Security-Policy": csp})
        else:
            route.abort()

    return request, f"{origin}/index.html"


def verify_desktop(browser):
    verify_temporary_notes(browser)
    verify_windows_node_editing(browser)
    request, url = desktop_route()
    with browser.new_context(locale="zh-CN") as context:
        context.route("**/*", request)
        install_windows_bridge(context)
        verify_startup_media(context, url, file_view=True)
    with professional_context(browser, accept_downloads=True) as context:
        context.route("**/*", request)
        verify(context, url)
    with professional_context(browser, accept_downloads=True) as context:
        context.route("**/*", request)
        verify_latex_switches(context, url)
    with professional_context(browser, accept_downloads=True) as context:
        context.route("**/*", request)
        verify_project_worker(context, url)
    with professional_context(browser, accept_downloads=True) as context:
        context.route("**/*", request)
        verify_desktop_bridge(context, url)
    with professional_context(browser, has_touch=True, reduced_motion="reduce") as context:
        context.route("**/*", request)
        verify_windows_touch_controls(context, url)
    with professional_context(browser, user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)") as context:
        context.route("**/*", request)
        verify_macos_frontend(context, url)
    print("React desktop assets verified canvas controls, menu actions, separate workbenches, saves and round-trip in Chrome with the Tauri CSP.")


def verify_web(browser):
    verify_inline_board(browser)
    with subprocess.Popen(["node", "scripts/serve.mjs"], cwd=ROOT, text=True,
                          stdout=subprocess.PIPE, env={**os.environ, "PORT": "0"}) as server:
        try:
            address = server.stdout.readline().strip().removeprefix("Local preview ")
            assert address.startswith("http://127.0.0.1:")
            with professional_context(browser, reduced_motion="reduce") as context:
                verify_dock_customization(context, address)
            with professional_context(browser, reduced_motion="reduce") as context:
                verify_context_menus(context, address)
            with professional_context(browser, reduced_motion="reduce") as context:
                verify_group_isolation(context, address)
            with professional_context(browser, reduced_motion="reduce") as context:
                verify_creation_settings(context, address)
            with professional_context(browser, accept_downloads=True) as context:
                verify(context, address)
            with professional_context(browser, accept_downloads=True) as context:
                verify_latex_switches(context, address)
            with professional_context(browser, accept_downloads=True) as context:
                verify_png_export(context, address)
            verify_html_export(browser, address)
            with professional_context(browser, accept_downloads=True) as context:
                verify_flow_images(context, address)
            with professional_context(browser, accept_downloads=True) as context:
                verify_project_worker(context, address)
            # Import each independent fixture without restoring edits from a different test.
            for check in (verify_topic_wrapping, verify_topic_connect, verify_property_transitions,
                          verify_object_snap, verify_layout_guides, verify_scoped_snap, verify_grid_spacing, verify_snap_feedback):
                with professional_context(browser, accept_downloads=True, reduced_motion="reduce") as context:
                    check(context, address)
            with professional_context(browser, reduced_motion="reduce", device_scale_factor=1.5) as context:
                verify_grid_snap(context, address)
            with professional_context(browser, accept_downloads=True, reduced_motion="reduce") as context:
                verify_element_notes(context, address)
            with professional_context(browser, accept_downloads=True, reduced_motion="reduce") as context:
                verify_calendar(context, address)
        finally:
            server.terminate()
    with professional_context(browser, offline=True, accept_downloads=True) as context:
        verify_markdown_math(context, preview_file().as_uri())
    with professional_context(browser, offline=True, accept_downloads=True) as context:
        verify(context, preview_file().as_uri())
    with professional_context(browser, offline=True, accept_downloads=True) as context:
        verify_project_worker(context, preview_file().as_uri())
    with professional_context(browser, offline=True, accept_downloads=True) as context:
        verify_project_worker(context, preview_file().as_uri(), worker=False)
    print("React HTTP preview and offline HTML opened, edited, undid and round-tripped a project.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--desktop", action="store_true", help="verify the staged Tauri frontend in Chrome")
    modes.add_argument("--storage", action="store_true", help="run browser recovery against the built local preview")
    args = parser.parse_args()
    if args.storage:
        # The standalone editor starts blank. Browser recovery uses the sample
        # document, browser history and local copies from the development entry.
        with subprocess.Popen(["node", "scripts/serve.mjs"], cwd=ROOT, text=True,
                              stdout=subprocess.PIPE, env={**os.environ, "PORT": "0"}) as server:
            try:
                address = server.stdout.readline().strip().removeprefix("Local preview ")
                assert address.startswith("http://127.0.0.1:")
                subprocess.run([sys.executable, "scripts/check-recovery-browser.py", address], cwd=ROOT, check=True)
            finally:
                server.terminate()
    else:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="chrome", headless=True)
            try:
                (verify_desktop if args.desktop else verify_web)(browser)
            finally:
                browser.close()
