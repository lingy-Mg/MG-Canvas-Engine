"""Run after npm run build. Check the production editor, with isolated browser profiles."""
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import canvas_status, professional_context
from workspace_preview import ROOT, serve


def mixed():
    # The tall table forces virtual scrolling. Only a confirmed hit may move the cell editor.
    table = {"id": "tickets", "kind": "table", "at": {"x": 550, "y": 74}, "rotation": 0.055,
             "width": 1080, "height": 1620, "cells": [
                 [{"text": "展位 " + chr(65 + c) + str(r + 1)} for c in range(6)] for r in range(24)]}
    table["cells"][2][1]["text"] += " 纸质书券"
    note = {"id": "notice", "kind": "shape", "shape": "rect", "at": {"x": 10, "y": 410},
            "width": 484, "height": 165, "rotation": 0, "cornerRadius": 3, "fill": "#fff1b6",
            "stroke": "#be9b50", "strokeWidth": 1, "label": "换班提醒\n备用书券在蓝色文件夹里。",
            "content": {"kind": "sticky", "fontSize": 19}}
    doc = {"id": "handover", "theme": "paper", "schemaVersion": 8, "assets": {},
           "layerLocks": {"baseVersion": 6, "ids": ["notice"]},
           "order": ["tickets", "notice"], "objects": {"tickets": table, "notice": note}}
    return json.dumps({"format": "mg-canvas.project", "version": 1, "document": doc, "assets": {}}).encode()


def load(page, name, content=None):
    file = Path(name + ".mgcanvas")
    page.locator("#project-picker").set_input_files({
        "name": file.name, "mimeType": "application/octet-stream",
        "buffer": content or (ROOT / "docs/fixtures" / file).read_bytes(),
    })
    page.wait_for_function("() => !!window.mgCanvasTools")
    page.locator("#canvas").focus()


def accept_dialog(dialog):
    dialog.accept()


def settle(page):
    page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))")


def search(page, term):
    page.keyboard.press("Control+f")
    field = page.locator("#board-search-input")
    expect(field).to_be_focused()
    field.fill(term)
    return field


def desktop(page):
    load(page, "Task-Links")
    expect(page.locator("#status")).to_contain_text("项目已打开")
    before = canvas_status(page)
    trigger = page.locator("#board-find")
    expect(trigger).to_be_hidden()
    page.keyboard.press("Control+f")
    expect(trigger).to_be_visible()
    field = page.locator("#board-search-input")
    expect(field).to_be_focused()
    expect(field).to_have_value("")
    field.fill("主视觉定稿")
    rows = page.locator(".find-result")
    expect(rows).to_have_count(4)
    assert rows.evaluate_all("els => els.map(el => el.dataset.kind)") == ["topic", "shape", "gantt", "calendar"]
    # Native Chinese composition cannot trigger locate or escape the panel.
    field.dispatch_event("compositionstart")
    field.fill("现场搭建 周然")
    for key in ("ArrowDown", "Enter", "Escape"):
        field.dispatch_event("keydown", {"key": key, "isComposing": True})
    expect(rows).to_have_count(4)
    field.dispatch_event("compositionend")
    expect(rows).to_have_count(3)
    field.fill("主视觉定稿")
    rows.last.click()
    settle(page)
    expect(page.locator("#board-search-go")).to_have_text("仅定位")
    page.mouse.move(320, 288)
    page.mouse.down()
    page.mouse.move(168, 344, steps=5)
    page.mouse.up()
    expect(field).to_be_focused()
    page.keyboard.press("Control+f")
    assert field.evaluate("el=>el.selectionStart===0 && el.selectionEnd===el.value.length")
    page.keyboard.press("Escape")
    expect(field).to_have_count(0)
    expect(trigger).to_be_hidden()
    expect(page.locator("#canvas")).to_be_focused()
    after = canvas_status(page)
    for prop in ("revision", "canUndo", "selection", "zoom"):
        assert before[prop] == after[prop], (prop, before, after)

    # Short numbers in dates used to light up almost every task on the board.
    pin = page.locator("#board-search-position")
    search(page, "1")
    expect(rows).to_have_count(0)
    expect(page.locator(".find-empty")).to_contain_text("短数字")
    page.locator("#board-search-dates").click()
    expect(page.locator("#board-search-status")).to_contain_text("21")
    page.keyboard.press("ArrowDown")
    expect(pin).to_contain_text("1 / 21")
    expect(pin).to_contain_text("脑图")
    expect(pin.locator("mark")).to_have_text("1")
    page.locator("#board-search-exact").click()
    expect(rows).to_have_count(0)
    expect(pin).to_have_count(0)
    page.keyboard.press("Escape")

    load(page, "M5AI-Topic-Tree")
    search(page, "复核")
    expect(rows).to_have_count(5)
    field.fill("现场 复核")
    expect(rows).to_have_count(2)
    expect(rows.last).to_contain_text("同名 2/2")
    page.keyboard.press("ArrowUp")
    settle(page)
    assert canvas_status(page)["selection"]["count"] == 0
    page.keyboard.press("Control+s")
    expect(field).to_be_focused()
    page.wait_for_function("async () => !(await mgCanvasTools.callTool('canvas_read', {detail:'status'})).structuredContent.dirty")
    page.keyboard.down("Enter")
    settle(page)
    expect(trigger).to_be_hidden()
    selected = canvas_status(page)
    assert selected["selection"]["focusedTopic"] == {"mapId": "booking-map", "topicId": "dup-same"}
    assert not selected["canUndo"] and not selected["dirty"]
    # Holding Enter across the focus change must not edit the topic or dismiss Return.
    expect(page.locator("#canvas")).to_be_focused()
    page.keyboard.down("Enter")
    page.keyboard.up("Enter")
    page.keyboard.press("Control")
    expect(page.locator("#canvas")).to_be_focused()
    expect(page.locator("#board-search-return")).to_be_visible()
    assert canvas_status(page)["selection"] == selected["selection"]
    page.locator("#board-search-return button").first.click()
    assert canvas_status(page)["selection"]["count"] == 0
    search(page, "CAFÉ")
    expect(rows).to_have_count(1)
    # Replacing the document drops the current query and any queued slices.
    load(page, "Handover", mixed())
    expect(field).to_have_count(0)
    expect(page.locator("#status")).to_contain_text("项目已打开")
    search(page, "展位")
    page.keyboard.press("ArrowUp")
    expect(page.locator("#board-search-status")).to_contain_text("144 / 144")
    active = page.locator('.find-result[aria-selected=true]')
    expect(active).to_contain_text("F24")
    expect(active).to_be_in_viewport()
    expect(pin).to_be_visible()
    expect(pin).to_contain_text("144 / 144")
    expect(pin).to_contain_text("F24")
    assert rows.count() < 30
    page.locator("#board-search-collapse").click()
    page.keyboard.press("ArrowDown")
    page.locator("#board-search-expand").click()
    expect(active).to_contain_text("A1")
    expect(pin).to_contain_text("1 / 144")
    expect(pin).to_contain_text("A1")
    field.fill("1")
    page.locator("#board-search-exact").click()
    expect(rows).to_have_count(6)
    page.locator("#board-search-exact").click()
    field.fill("书券")
    # A long picker must scroll without navigating the results or closing search.
    picker = page.locator("#board-search-filter")
    picker.click()
    page.keyboard.press("End")
    expect(picker.locator("option").last).to_be_in_viewport()
    page.keyboard.press("Escape")
    expect(picker).to_be_focused()
    expect(picker).to_have_value("")
    picker.click()
    picker.locator('option[value="cell"]').click()
    expect(rows).to_have_count(1)
    field.fill("蓝色文件夹")
    page.locator(".find-empty button").click()
    expect(page.locator("#board-search-go")).to_have_text("仅定位")
    field.fill("纸质书券")
    field.press("Enter")
    settle(page)
    assert canvas_status(page)["selection"]["ids"] == ["tickets"]
    expect(pin).to_contain_text("B3")
    expect(pin).to_be_visible()
    search(page, "蓝色文件夹").press("Enter")
    settle(page)
    assert not canvas_status(page)["selection"]["ids"]
    page.locator("#board-search-return button").first.click()
    page.keyboard.press("F2")
    editor = page.locator("textarea.inline-text")
    expect(editor).to_have_value("展位 B3 纸质书券")
    expect(page.locator("#board-search-return")).to_have_count(0)
    page.keyboard.press("Control+f")
    expect(field).to_have_count(0)
    expect(editor).to_be_focused()


def mobile(page):
    load(page, "Task-Links")
    page.locator("#board-find").tap()
    field = page.locator("#board-search-input")
    expect(field).to_be_focused()
    field.fill("主视觉定稿")
    before = canvas_status(page)
    rows = page.locator(".find-result")
    expect(rows).to_have_count(4)
    top = field.bounding_box()["y"]
    for term in ("志愿者培训", "不在这里", "", "主视觉定稿"):
        field.fill(term)
        settle(page)
        assert abs(top - field.bounding_box()["y"]) < 1
    page.set_viewport_size({"width": 390, "height": 534})
    rows.nth(2).tap()
    expect(page.locator("#board-search-expand")).to_be_visible()
    expect(page.locator("#board-search-go")).to_have_text("Go to")
    page.set_viewport_size({"width": 390, "height": 844})
    settle(page)
    page.keyboard.press("Escape")
    expect(field).to_have_count(0)
    assert canvas_status(page)["zoom"] == before["zoom"]
    # Confirm directly with the soft keyboard open. Its removal is a resize, not a pan.
    field = search(page, "主视觉定稿")
    page.set_viewport_size({"width": 390, "height": 534})
    field.press("Enter")
    settle(page)
    page.set_viewport_size({"width": 390, "height": 844})
    settle(page)
    page.locator("#board-search-return button").first.tap()
    assert canvas_status(page)["zoom"] == before["zoom"]


def main():
    errors = []
    with serve() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for check in (desktop, mobile):
            ctx = professional_context(browser) if check == desktop else browser.new_context(
                locale="en-US", viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
            page = ctx.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("dialog", accept_dialog)
            page.goto(url)
            check(page)
            assert not errors, errors
            ctx.close()
            print(check.__name__, "board search passed")
        browser.close()


if __name__ == "__main__":
    main()
