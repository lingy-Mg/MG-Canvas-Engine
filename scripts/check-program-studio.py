"""Use the actual lazy browser workbench and an ordinary, button-free board."""
from pathlib import Path
import runpy
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/program-studio"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]


def check(browser, url):
    OUT.mkdir(parents=True, exist_ok=True)
    page = browser.new_page(viewport={"width": 1440, "height": 910})
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    page.locator("#tool-interactions").wait_for()
    page.keyboard.press("F4")
    studio = page.locator(".mg-js-studio")
    expect(studio).to_be_visible()
    button = lambda name: studio.get_by_role("button", name=name, exact=True)
    source = studio.get_by_label("程序源码", exact=True)
    result = studio.locator(".mg-js-status")
    button("＋ 新建模块").click()
    studio.get_by_label("模块名").fill("pricing.ts")
    source.fill("export const total = (n: number, p: number) => n * p")
    button("保存").click()
    expect(result).to_contain_text("已保存")
    button("画板全局").click()
    button("变量").click()
    studio.get_by_label("变量名").fill("quantity")
    studio.get_by_label("当前值").fill("3")
    button("保存").click()
    expect(result).to_contain_text("已保存")
    button("程序").click()
    source.fill('import { total } from "./pricing"\nconst unit: number = 12\n'
                'globals.quantity++\nconsole.log("合计", total(globals.quantity, unit))')
    button("预演").click()
    expect(result).to_contain_text("48")
    button("运行").click()
    expect(result).to_contain_text("48")
    page.screenshot(path=OUT / "program.png")
    button("变量").click()
    expect(studio.get_by_label("当前值")).to_have_value("4")
    button("程序").click()
    source.fill("while(true){}")
    button("预演").click()
    expect(studio.locator("output")).to_contain_text("超时")
    button("恢复").click()
    expect(source).to_have_value('import { total } from "./pricing"\nconst unit: number = 12\nglobals.quantity++\nconsole.log("合计", total(globals.quantity, unit))')
    button("关闭").click()
    page.keyboard.press("Control+z")
    page.keyboard.press("F4")
    button("变量").click()
    expect(studio.get_by_label("当前值")).to_have_value("3")
    page.set_viewport_size({"width": 390, "height": 760})
    page.screenshot(path=OUT / "narrow.png")
    assert studio.evaluate("d=>d.scrollWidth<=d.clientWidth+1")
    button("删除变量").click()
    button("保存").click()
    expect(studio.get_by_label("变量名")).to_have_value("")
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with serve() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        try:
            check(browser, url)
        finally:
            browser.close()
    print("OK board-only TS module, variable, trial, run, interruption, undo and narrow layout")
