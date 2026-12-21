"""Verify project-scoped code modules in the built browser editor."""
import json
from pathlib import Path
import runpy

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
helpers = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))


def check(browser, url):
    page = browser.new_page(viewport={"width": 1360, "height": 884})
    page.set_default_timeout(4800)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("dialog", lambda d: d.accept())
    page.goto(url)
    doc = {"format": "mg-canvas.project", "version": 3, "id": "code-library", "objects": [
        {"id": "run", "kind": "shape", "at": {"x": 180, "y": 120}, "width": 206, "height": 64, "label": "记录",
         "interaction": {"version": 2, "kind": "button", "command": "script", "aliases": {"out": {"id": "out"}},
                         "script": 'app()\nuse library("telemetry")\nstate n=1\non press{inc()}\nframe.value(out,n)'}},
        {"id": "out", "kind": "shape", "at": {"x": 180, "y": 200}, "width": 206, "height": 64, "label": "数量",
         "interaction": {"version": 2, "kind": "display", "value": "原值"}}]}
    page.locator("#project-picker").set_input_files({
        "name": "library.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(doc).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    panel = page.locator(".mc-script-library[open]")

    def library():
        helpers["management"](page, "共享代码库")
        expect(panel).to_be_visible()

    def click(title):
        panel.get_by_role("button", name=title, exact=True).last.click()

    code = panel.get_by_label("模块源码")
    save = panel.get_by_role("button", name="保存模块")
    library()
    panel.get_by_label("模块名称").fill("telemetry")
    code.fill("action inc(){ set n = n + 2 }")
    save.click()
    expect(panel.locator(".mc-module-users")).to_contain_text("1 个应用")
    expect(panel.get_by_role("button", name="删除模块")).to_be_disabled()
    click("关闭")
    run = page.locator('[data-id="run"] .mc-action')
    out = page.locator('.mc-widget[data-id="out"]')
    run.click()
    expect(out).to_contain_text("3")
    library()
    code.fill("action broken(){set n=1}")
    save.click()
    expect(panel.locator("output")).to_contain_text("inc")
    code.fill("action inc(){ set n = n + 4 }")
    code.press("Control+Enter")
    expect(save).to_be_disabled()
    click("新建模块")
    panel.get_by_label("模块名称").fill("通用函数")
    code.fill("fn double(x) = x * 2")
    save.click()
    panel.get_by_label("搜索模块").fill("double")
    expect(panel.locator(".mc-module-list button")).to_have_count(1)
    panel.get_by_label("搜索模块").fill("")
    target = ROOT / "dist/qa/code-library"
    target.mkdir(exist_ok=True, parents=True)
    panel.screenshot(path=str(target / "manager.png"))
    page.set_viewport_size({"width": 390, "height": 780})
    assert panel.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    panel.screenshot(path=str(target / "narrow.png"))
    page.set_viewport_size({"width": 1360, "height": 884})
    click("关闭")
    run.click()
    expect(out).to_contain_text("5")
    run.press("F2")
    page.locator(".mc-code > summary").click()
    page.get_by_role("button", name="共享函数", exact=True).click()
    page.locator(".mc-code-matches button").filter(has_text="通用函数").click()
    expect(page.get_by_label("组件脚本")).to_be_editable()
    assert 'use library("通用函数")' in page.get_by_label("组件脚本").input_value()
    page.keyboard.press("Escape")
    library()
    panel.locator(".mc-module-list button").filter(has_text="通用函数").click()
    click("删除模块")
    expect(panel.locator(".mc-module-list button")).to_have_count(1)
    click("关闭")
    page.locator("#undo").click()
    library()
    expect(panel.locator(".mc-module-list button")).to_have_count(2)
    assert not errors, errors
    page.close()
    print("OK code library create/search, worker, compatibility, source insertion, delete and undo")


if __name__ == "__main__":
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser, helpers["serve"]() as url:
        check(browser, url)
