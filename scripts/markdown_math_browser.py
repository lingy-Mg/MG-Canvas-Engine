"""Exercise rich Markdown and the two offline canvas export paths in Chrome."""

import json
from workspace_browser_controls import professional_context
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect
from project_test_utils import project_payload
from workspace_browser_controls import open_header_disclosure, export_action, expand_settings

ROOT = Path(__file__).resolve().parents[1]


def open_latex(page):
    if page.locator("#desktop-settings-open").is_visible():
        page.locator("#desktop-settings-open").click()
        expand_settings(page)
    else:
        open_header_disclosure(page, "diagnostics")
    page.locator('[data-settings-page="creation"]:visible').click()
    page.locator(".latex-entry:visible").click()
    dialog = page.locator("#latex-settings")
    expect(dialog).to_be_visible()
    return dialog


def close_latex(page):
    page.keyboard.press("Escape")
    # Escape hides the native dialog before its queued close event clears
    # React's modal shortcut guard. Wait for unmount before sending canvas keys.
    expect(page.locator("#latex-settings")).to_have_count(0)
    if page.locator("#desktop-settings").is_visible():
        page.keyboard.press("Escape")
        expect(page.locator("#desktop-settings")).to_be_hidden()


def verify_latex_switches(context, url):
    page = context.new_page()
    page.set_default_timeout(7000)
    errors, modules = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: modules.append(request.url.split("/")[-1]) if "/app/latex/" in request.url else None)
    page.goto(url)
    source = r"""$$\ce{CH3COOH + H2O <=> CH3COO- + H3O+}$$
$$\frac{\cancel{x}y}{\cancel{x}z}$$
$$\vectorarrow{v}=\dv{\vb{r}}{t}$$
$$\begin{aligned}a&=1\\b&=2\end{aligned}$$"""
    page.locator("#markdown-picker").set_input_files({"name": "optional.md", "mimeType": "text/markdown", "buffer": source.encode()})
    expect(page.locator("#status")).to_contain_text("已导入")
    rich = page.locator(".markdown-field")

    def check_editor(count, failed):
        page.locator("#canvas").press("F2")
        expect(rich).to_be_visible()
        expect(rich.locator(".markdown-math > svg")).to_have_count(count)
        expect(rich.locator(".math-error")).to_have_count(failed)
        if count == 4:
            expect(rich.locator(".markdown-math").first.locator("svg text")).to_have_count(0)
            expect(rich.locator('svg path[stroke-width]')).to_have_count(2)
        page.locator(".card-source-switch").click()
        expect(page.locator(".card-input")).to_have_value(source)
        page.keyboard.press("Control+Enter")
        expect(rich).to_be_hidden()

    check_editor(0, 0)
    dialog = open_latex(page)
    switch = dialog.get_by_role("switch")
    status = dialog.get_by_role("status")
    expect(switch).not_to_be_checked()
    assert not modules, modules
    switch.click()
    expect(status).to_contain_text("1 个扩展包")
    expect(dialog.get_by_role("checkbox", name="ams", exact=True)).to_be_checked()
    assert "latex.js" in modules and any(name.startswith("AmsConfiguration-") for name in modules), modules
    assert not any(name.startswith(("MhchemConfiguration-", "CancelConfiguration-", "PhysicsConfiguration-")) for name in modules)
    close_latex(page)
    check_editor(1, 3)
    open_latex(page)
    for name in ["mhchem", "cancel", "physics"]:
        dialog.get_by_role("checkbox", name=name, exact=True).check()
    expect(status).to_contain_text("4 个扩展包")
    assert not any(name.startswith(("ColorConfiguration-", "UnitsConfiguration-")) for name in modules)
    close_latex(page)
    check_editor(4, 0)
    open_latex(page)
    dialog.get_by_role("checkbox", name="cancel", exact=True).uncheck()
    expect(status).to_contain_text("3 个扩展包")
    close_latex(page)
    check_editor(3, 1)
    open_latex(page)
    switch.click()
    close_latex(page)
    check_editor(0, 0)
    modules.clear()
    page.reload()
    open_latex(page)
    expect(switch).not_to_be_checked()
    assert not modules, modules
    switch.click()
    expect(status).to_contain_text("3 个扩展包")
    assert not any(name.startswith("CancelConfiguration-") for name in modules)
    page.reload()
    open_latex(page)
    expect(switch).to_be_checked()
    expect(status).to_contain_text("3 个扩展包")
    expect(dialog.get_by_role("checkbox", name="physics", exact=True)).to_be_checked()
    expect(dialog.get_by_role("checkbox", name="cancel", exact=True)).not_to_be_checked()
    assert not errors, errors
    page.close()


def verify_markdown_math(context, url, shots=None):
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(url)
    page.set_default_timeout(7000)
    dialog = open_latex(page)
    dialog.get_by_role("switch").click()
    expect(dialog.get_by_role("status")).to_contain_text("1 个扩展包")
    close_latex(page)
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
        with page.expect_download() as result:
            export_action(page, button.removeprefix("#")).click()
        return result.value.path().read_bytes()

    wire = download("#project-export-editable")
    project = project_payload(wire)
    objects = project["document"]["objects"].values() if "document" in project else project["objects"]
    card = next(obj for obj in objects if obj.get("label") == source)
    page.locator("#project-picker").set_input_files({"name": "math.mgcanvas", "mimeType": "application/json", "buffer": wire})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    html = download("#project-export-html")
    with TemporaryDirectory() as temp, professional_context(context.browser, offline=True) as offline:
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
