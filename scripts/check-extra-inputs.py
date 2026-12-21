"""Exercise extra text variants in the project-fed component library."""
import re

from playwright.sync_api import expect


def exercise(page):
    def face(key):
        return page.locator(f'.mc-widget[data-id="{key}"] .mc-face')

    def field(key):
        return face(key).locator("input").first

    def saved(key, value):
        page.wait_for_function("""async ([id,want])=>{
            const result=await mgCanvasTools.callTool('canvas_read',{detail:'full',ids:[id]});
            return (result.structuredContent.objects[0].object.interaction.value ?? '')===want;
        }""", arg=[key, value], polling=80)

    search = field("search")
    expect(search).to_have_attribute("type", "search")
    search.fill("交互验收")
    search.press("Enter")
    saved("search", "交互验收")
    face("search").locator(".mc-clear").click()
    saved("search", "")
    expect(search).to_be_focused()

    for key, value in [("email", "demo@example.com"), ("url", "https://example.org/boards"),
                       ("tel", "+1 202-555-0100"), ("time", "16:45"),
                       ("datetime", "2027-01-17T10:30"), ("month", "2027-04"), ("week", "2027-W06")]:
        entry = field(key)
        expect(entry).to_have_attribute("type", "datetime-local" if key == "datetime" else key)
        if key in ("email", "url"):
            entry.fill("not-an-address")
            assert not entry.evaluate("n=>n.validity.valid"), key
        entry.fill(value)
        entry.blur()
        saved(key, value)

    picker = face("color").locator('input[type="color"]')
    hex_field = face("color").locator('input[type="text"]')
    hex_field.fill("#25a")
    hex_field.press("Enter")
    saved("color", "#2255AA")
    expect(picker).to_have_value("#2255aa")
    picker.fill("#aabbcc")
    saved("color", "#AABBCC")
    expect(hex_field).to_have_value("#AABBCC")

    # Exercise a local example only, including leading zeroes and keyboard navigation.
    digits = face("otp").locator("input")
    expect(digits).to_have_count(6)
    digits.first.focus()
    page.keyboard.type("012")
    saved("otp", "")
    expect(digits.nth(3)).to_be_focused()
    page.keyboard.press("Backspace")
    expect(digits.nth(2)).to_be_focused()
    page.keyboard.type("2345")
    saved("otp", "012345")
    digits.last.press("ArrowLeft")
    expect(digits.nth(4)).to_be_focused()
    digits.nth(4).press("Home")
    expect(digits.first).to_be_focused()
    digits.first.click()
    page.keyboard.type("9")
    saved("otp", "912345")

    draft = field("tags")
    draft.fill("复核")
    draft.evaluate("""n=>n.dispatchEvent(new KeyboardEvent('keydown',
        {key:'Enter',isComposing:true,bubbles:true,cancelable:true}))""")
    expect(face("tags").locator(".mc-chip")).to_have_count(2)
    draft.press("Enter")
    saved("tags", "设计、开发、复核")
    expect(draft).to_be_focused()
    draft.fill("设计")
    draft.press("Enter")
    expect(face("tags").locator(".mc-chip")).to_have_count(3)
    draft.press("Backspace")
    saved("tags", "设计、开发")
    expect(face("tags").locator(".mc-chip")).to_have_count(2)
    draft.fill("交付")
    draft.blur()
    saved("tags", "设计、开发、交付")
    expect(face("tags").locator(".mc-chip")).to_have_count(3)
    draft.press("ArrowLeft")
    expect(face("tags").locator(".mc-chip button").last).to_be_focused()
    page.keyboard.press("Delete")
    saved("tags", "设计、开发")
    expect(face("tags").locator(".mc-chip")).to_have_count(2)

    text = face("count").locator("textarea")
    text.fill("图😀")
    expect(face("count").locator("small")).to_have_text(re.compile(r"^2\b"))
    text.press("Control+Enter")
    saved("count", "图😀")
    code = face("code").locator("textarea")
    expect(code).to_have_css("font-family", re.compile("monospace"))
    snippet = "let total = 3\n  // 仅示例"
    code.fill(snippet)
    code.press("Control+Enter")
    saved("code", snippet)
    print("Verified 13 extra input variants, composition, retention, deletion and focus")
