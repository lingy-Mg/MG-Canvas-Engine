"""Regression for number, range, progress and display variants on the component library board."""
from playwright.sync_api import expect


def exercise(page):
    def face(key):
        return page.locator(f'.mc-widget[data-id="{key}"] .mc-face')

    def saved(key, value):
        page.wait_for_function("""async ([id, expected]) => {
            const result = await mgCanvasTools.callTool('canvas_read', {detail: 'full', ids: [id]});
            return result.structuredContent.objects[0].object.interaction.value === expected;
        }""", arg=[key, str(value)], polling=80)

    for kind in ("rating", "hearts"):
        scores = face(kind).get_by_role("radio")
        expect(scores).to_have_count(5)
        expect(scores.nth(2)).to_be_checked()
        scores.last.click()
        saved(kind, 5)
        expect(scores.last).to_be_checked()
        scores.last.press("ArrowLeft")
        saved(kind, 4)
        expect(scores.nth(3)).to_be_checked()
        scores.nth(2).click()
        saved(kind, 3)
        expect(scores.nth(2)).to_be_checked()
        scores.nth(2).click()
        saved(kind, 0)
        expect(face(kind).locator("input:checked")).to_have_count(0)
        scores.nth(2).click()
        saved(kind, 3)

    pages = face("pagination")
    current = pages.locator('[aria-current="page"]')
    expect(current).to_have_text("3")
    pages.get_by_role("button", name="下一页").click()
    expect(current).to_have_text("4")
    current.press("End")
    saved("pagination", 12)
    expect(current).to_have_text("12")
    expect(pages.get_by_role("button", name="下一页")).to_be_disabled()
    current.press("Home")
    expect(pages.get_by_role("button", name="上一页")).to_be_disabled()
    pages.get_by_role("button", name="第 3 页", exact=True).click()
    expect(current).to_have_text("3")

    pager = face("pager")
    field = pager.get_by_role("spinbutton")
    field.fill("12")
    field.press("Enter")
    saved("pager", 12)
    expect(pager.get_by_role("button", name="下一页")).to_be_disabled()
    pager.get_by_role("button", name="上一页").click()
    expect(field).to_have_value("11")
    field.fill("3")
    field.press("Enter")
    expect(field).to_have_value("3")

    marked = face("ticks")
    marked.locator(".mc-marks button").last.click()
    saved("ticks", 100)
    expect(marked.get_by_role("slider")).to_have_value("100")
    expect(marked.locator("output")).to_contain_text("100")
    vertical = face("vertical").get_by_role("slider")
    expect(vertical).to_have_attribute("aria-orientation", "vertical")
    rect = vertical.bounding_box()
    assert rect["height"] > rect["width"] * 2, rect
    vertical.press("End")
    saved("vertical", 100)
    expect(vertical).to_have_value("100")
    vertical.press("ArrowDown")
    saved("vertical", 99)
    vertical.press("ArrowUp")
    expect(vertical).to_have_value("100")

    for kind in ("dashboard", "striped"):
        expect(face(kind).locator("progress")).to_have_attribute("value", "68")
        expect(face(kind).locator(".mc-amount")).to_have_text("68%")
    expect(face("dashboard").locator(".mc-gauge path")).to_have_count(2)
    expect(face("badge").locator(".mc-indicator-text")).to_be_visible()
    expect(face("alert").get_by_role("status")).to_be_visible()
    expect(face("avatar").locator(".mc-avatar")).to_be_visible()
    expect(face("spinner").locator(".mc-spinner")).to_be_visible()
    expect(face("skeleton").locator(".mc-bones i")).to_have_count(3)
    expect(face("statistic").locator(".mc-indicator-text")).to_be_visible()

    disclosure = face("collapse").locator("button[aria-expanded]")
    content = face("collapse").locator(".mc-indicator-text")
    expect(content).to_be_hidden()
    disclosure.click()
    expect(content).to_be_visible()
    expect(disclosure).to_have_attribute("aria-expanded", "true")
    disclosure.press("Enter")
    expect(content).to_be_hidden()
