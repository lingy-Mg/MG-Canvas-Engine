"""Exercise rich Markdown and the two offline canvas export paths in Chrome."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect
from project_test_utils import project_payload
from workspace_browser_controls import open_header_disclosure

ROOT = Path(__file__).resolve().parents[1]


def verify_markdown_math(context, url, shots=None):
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    page.set_default_timeout(7000)
    sample = ROOT / "docs/fixtures/Markdown-Math.md"
    source = sample.read_text(encoding="utf-8")
    page.locator("#markdown-picker").set_input_files(sample)
    expect(page.locator("#status")).to_contain_text("已导入")
    page.locator("#canvas").press("F2")
    rich = page.locator(".markdown-field")
    formulas = rich.locator(".markdown-math svg")
    expect(formulas).to_have_count(8)
    expect(rich.locator('[data-block="math"] svg')).to_have_count(3)
    expect(rich.locator(".math-error")).to_have_count(0)
    assert formulas.nth(1).locator("path").count() >= 5
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
        page.locator(".card-editor").screenshot(path=shots/"editor.png")
    formulas.nth(1).click()
    assert page.evaluate("getSelection().toString()") == r"S=\pi r^2"
    page.keyboard.insert_text(r"A=\pi r^2")
    expect(formulas).to_have_count(8)
    expect(rich.locator(".math-source").nth(1)).to_have_text(r"$A=\pi r^2$")
    page.keyboard.press("Control+z")
    formulas.nth(5).click()
    assert page.evaluate("getSelection().toString()") == r"x=\frac{-b\pm\sqrt{b^2-4ac}}{2a}"
    page.keyboard.insert_text("x_1")
    assert rich.locator(".math-source").nth(5).text_content() == "$$\nx_1\n$$"
    page.keyboard.press("Control+z")
    switch = page.locator(".card-source-switch")
    switch.click()
    field = page.locator(".card-input")
    expect(field).to_have_value(source)
    field.fill(source + "\n$\\unknown{X}$\n" + "`$x$`\n$5 到 $10")
    switch.click()
    expect(rich.locator(".math-error")).to_have_text(r"$\unknown{X}$")
    expect(formulas).to_have_count(8)
    page.keyboard.press("Control+z")
    expect(rich.locator(".math-error")).to_have_count(0)
    page.keyboard.press("Control+a")
    page.keyboard.press("Backspace")
    typed = r"start $x_i$ and \(y^2\) end"
    page.keyboard.type(typed)
    expect(formulas).to_have_count(2)
    switch.click()
    expect(field).to_have_value(typed)
    field.fill(source)
    switch.click()
    page.keyboard.press("Control+Enter")
    expect(rich).to_be_hidden()

    def download(button):
        open_header_disclosure(page, "file-history")
        with page.expect_download() as result:
            page.locator(button).click()
        return result.value.path().read_bytes()

    wire = download("#project-export-editable")
    project = project_payload(wire)
    objects = project["document"]["objects"].values() if "document" in project else project["objects"]
    card = next(obj for obj in objects if obj.get("label") == source)
    page.locator("#project-picker").set_input_files({"name": "math.mgcanvas", "mimeType": "application/json", "buffer": wire})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    html = download("#project-export-html")
    with TemporaryDirectory() as temp, context.browser.new_context(offline=True) as offline:
        viewer = offline.new_page()
        viewer.on("pageerror", lambda error: errors.append(str(error)))
        path = Path(temp)/"math.html"
        path.write_bytes(html)
        viewer.goto(path.as_uri())
        expect(viewer.locator("#fit")).to_be_enabled()
        data = json.loads(viewer.locator("#board-data").text_content())
        group = next(g for g in data["scene"] if g["id"] == card["id"])
        layout = next(item["layout"] for item in group["items"] if item["kind"] == "cardText")
        math = [g for g in layout["glyphs"] if "formula" in g]
        assert len(math) == 8
        png = (ROOT/"dist/ai-render.html").read_text(encoding="utf-8")
        inputs = '<script type="application/json" id="mgcanvas-project">' + json.dumps(project).replace("<", "\\u003c") + '</script>'
        inputs += '<script type="application/json" id="png-options">' + json.dumps({"id": card["id"], "scale": 2}) + '</script>'
        path = Path(temp)/"math-png.html"
        path.write_text(png.replace("<!-- mgcanvas-input -->", inputs), encoding="utf-8")
        viewer.goto(path.as_uri())
        viewer.wait_for_function("document.querySelector('#status').textContent.length>0")
        result = json.loads(viewer.locator("#status").text_content())
        assert result["ok"], result
        if shots:
            viewer.locator("#png-canvas").screenshot(path=shots/"math.png")
        # The middle of the fraction bar must be inked, with space above and below it.
        root = math[5]
        x = round((card["at"]["x"] + root["x"] + root["width"]*.65)*2 + result["offset"]["x"])
        y = round((card["at"]["y"] + root["baseline"] - root["size"]*.25)*2 + result["offset"]["y"])
        assert viewer.locator("#png-canvas").evaluate("""(c,[x,y])=>{
          const p=c.getContext('2d').getImageData(x-10,y-5,20,11).data;
          const dark=row=>Array.from({length:20},(_,i)=>p[(20*row+i)*4]<150).every(Boolean);
          return !dark(0)&&!dark(10)&&[4,5,6].some(dark);
        }""", [x, y])
    assert not errors, errors
    page.close()
