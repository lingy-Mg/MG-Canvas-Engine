"""Exercise the F2 attachment editor with the actual web bundle after npm run build."""
import json
import runpy
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/app-attachments"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]


def fixture(script):
    objects = [
        {"id": "run", "kind": "shape", "label": "启动应用", "at": {"x": 160, "y": 100},
         "width": 190, "height": 64, "interaction": {
            "version": 2, "kind": "button", "command": "script", "script": script,
            "aliases": {"body": {"id": "body"}, "mark": {"id": "mark"}}}},
        {"id": "body", "kind": "shape", "at": {"x": 160, "y": 250},
         "label": "主体", "width": 160, "height": 80, "fill": "#ffdfa4"},
        {"id": "mark", "kind": "shape", "at": {"x": 440, "y": 250},
         "label": "子件", "width": 64, "height": 48, "fill": "#84d8d2"},
        {"id": "tag", "kind": "shape", "at": {"x": 440, "y": 390},
         "label": "替换主体", "width": 180, "height": 60}
    ]
    return {"format": "mg-canvas.project", "version": 3, "id": "anchor", "objects": objects}


def check(browser, url):
    page = browser.new_page(viewport={"width": 1440, "height": 880})
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(url)
    panel = page.locator(".mc-attachments")
    save = panel.get_by_role("button", name="保存挂点")
    parent = panel.get_by_label("主体挂点", exact=True).and_(panel.locator("select"))
    child = panel.get_by_label("子件锚点", exact=True).and_(panel.locator("select"))
    stages = panel.locator(".mc-attach-stage")

    def load(data):
        page.locator("#project-picker").set_input_files({
            "name": "attachments.mgcanvas", "mimeType": "application/json",
            "buffer": data if isinstance(data, bytes) else json.dumps(data).encode()})
        expect(page.locator("#status")).to_contain_text("项目已打开")

    def open_panel(key="run"):
        page.locator(f'.mc-widget[data-id="{key}"] .mc-action').press("F2")
        summary = page.locator(".mc-runtime summary")
        if not summary.evaluate("s=>s.parentElement.open"):
            summary.click()
        graphics = page.locator(".mc-runtime .mc-runtime-graphics")
        expect(graphics.locator(".mc-sheet-open")).to_be_visible()
        if key == "lift":
            expect(graphics.locator("button")).to_have_count(2)
            a, b = [button.bounding_box() for button in graphics.locator("button").all()]
            assert abs(a["y"]-b["y"]) <= 1
            page.locator(".mc-runtime").screenshot(path=OUT / "runtime.png")
        graphics.locator(".mc-attach-open").click()
        expect(panel).to_be_visible()

    def read(detail, **options):
        result = page.evaluate("async v => (await mgCanvasTools.callTool('canvas_read', v)).structuredContent",
                               {"detail": detail, **options})
        assert result.get("ok"), result
        return result

    def config():
        return read("full", ids=["run"])["objects"][0]["object"]["interaction"]

    def slide(seconds):
        panel.get_by_label("预览时间").evaluate(
            "(t,s)=>{t.value=s;t.dispatchEvent(new Event('input'))}", str(seconds))
        expect(panel.locator(".mc-attach-result small")).to_have_text(f"{seconds:.2f} s")

    try:
        source = "app(8)\nframe.pose(body,0,0,1,10 * event.time)"
        load(fixture(source))
        before = read("status")["revision"]
        open_panel()
        expect(parent).to_have_value("body")
        expect(child).to_have_value("mark")
        expect(save).to_be_enabled()
        a, b = (stages.nth(i).bounding_box() for i in range(2))
        page.mouse.click(a["x"]+a["width"]*.8, a["y"]+a["height"]*.47)
        page.mouse.move(b["x"]+b["width"]*.4, b["y"]+b["height"]*.6)
        page.mouse.down()
        page.mouse.move(b["x"]+b["width"]*.5, b["y"]+b["height"]*.5, steps=12)
        page.mouse.up()
        expect(save).to_be_enabled()
        assert float(panel.get_by_label("主体挂点 X").input_value()) > 110
        assert abs(float(panel.get_by_label("子件锚点 X").input_value())-32) < 1
        slide(4)
        expect(stages.last.locator("i")).to_be_visible()
        assert read("status")["revision"] == before
        assert not read("runtime")["instances"]
        panel.screenshot(path=OUT / "create.png")
        save.click()
        expect(panel).to_be_hidden()
        saved = config()
        assert "frame.attach(mark, body," in saved["script"], saved
        open_panel()
        expect(child).to_be_disabled()
        panel.get_by_label("主体挂点 X").fill("27.75")
        save.click()
        assert "frame.attach(mark, body, 27.75," in config()["script"]
        page.locator("#undo").click()
        assert config() == saved
        open_panel()
        panel.get_by_label("全部图形").check()
        parent.select_option("tag")
        save.click()
        assert "frame.move(mount1,0,0)" in config()["script"]
        assert config()["aliases"]["mount1"]["id"] == "tag"
        open_panel()
        panel.get_by_role("button", name="移除挂点").click()
        assert "frame.attach" not in config()["script"] and "frame.move" not in config()["script"]
        page.locator("#undo").click()
        assert "frame.attach" in config()["script"]
        open_panel()
        panel.get_by_label("子件锚点 Y").fill("-7.25")
        panel.get_by_role("button", name="取消").click()
        assert "-7.25" not in config()["script"]
        load(fixture(source+"\nframe.attach(mark,body,event.time,20)"))
        open_panel()
        expect(panel).to_contain_text("表达式控制")
        expect(save).to_be_disabled()
        expect(panel.get_by_role("button", name="移除挂点")).to_be_disabled()
        page.keyboard.press("Escape")
        full = fixture(source)
        aliases = full["objects"][0]["interaction"]["aliases"]
        aliases.update({f"spare{i}": {"id": "body"} for i in range(30)})
        load(full)
        open_panel()
        expect(save).to_be_enabled()
        panel.get_by_label("全部图形").check()
        child.select_option("tag")
        expect(panel.locator("output")).to_contain_text("32 个别名")
        expect(save).to_be_disabled()
        page.keyboard.press("Escape")
        load((ROOT / "docs/fixtures/Stella-07.mgcanvas").read_bytes())
        open_panel("lift")
        expect(save).to_be_enabled()
        slide(8)
        panel.screenshot(path=OUT / "stella.png")
        assert not read("runtime")["instances"]
        page.keyboard.press("Escape")
        assert not errors, errors
        print("OK F2 create, click, drag, scrub, save, edit, undo, reparent, remove, cancel, dynamic protection, Stella")
    except Exception:
        print("Errors", errors, "Status", page.locator("#status").text_content())
        if panel.count():
            print("Message", panel.locator("output").text_content())
        page.screenshot(path=OUT / "failure.png")
        raise
    finally:
        page.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser, serve() as url:
        check(browser, url)
