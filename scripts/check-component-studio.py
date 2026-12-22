"""Run real Chrome against the current bundle after npm run build."""
import json
from pathlib import Path
import runpy

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/component-studio"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]


def fixture():
    program = """app()
state count = 0
on press { set count = count + param.step }
on clear { set count = 0 }
frame.value(out, count)"""
    objects = []
    for key, x, value in [("one", 40, 1), ("three", 280, 3)]:
        links = {"out": {"id": key + "amount"}, "clear": {"id": key + "reset"}}
        if value == 3:
            links["appSource"] = {"id": "one"}
        for name, y, title, extra in [
            ("", 80, "加 {param.step} 件", dict(command="script", aliases=links, parameters={"step": value},
                                           script=program if value == 1 else "instance(appSource)")),
            ("reset", 164, "清零", {}),
            ("amount", 248, "数量", dict(kind="display", value="0")),
        ]:
            objects.append(dict(id=key + name, kind="shape", at=dict(x=x, y=y), width=190, height=60, label=title,
                                interaction={"version": 2, "kind": "button", **extra}))
    objects.append(dict(id="gift", kind="shape", at=dict(x=40, y=332), width=190, height=60, label="赠品",
                        interaction=dict(version=2, kind="switch", value="false")))
    return dict(format="mg-canvas.project", version=3, id="studio", objects=objects)


def check(browser, url):
    errors = []
    page = browser.new_page(viewport={"width": 1360, "height": 890})
    page.set_default_timeout(5000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(url)
    page.locator("#project-picker").set_input_files(dict(
        name="studio.mgcanvas", mimeType="application/json", buffer=json.dumps(fixture()).encode()))
    panel = page.locator(".mc-panel")
    studio = panel.locator(".mc-studio")
    code = studio.get_by_label("组件脚本")
    enter = panel.locator(".mc-open-studio")

    def face(key):
        return page.locator(f'.mc-widget[data-id="{key}"] .mc-action')

    def open_studio(key, reuse=False):
        face(key).press("F2")
        expect(enter).to_be_visible()
        expect(studio).to_be_hidden()
        enter.click()
        expect(panel.get_by_label("标题", exact=True)).to_be_hidden()
        if reuse:
            studio.locator("[data-page=reuse]").click()

    def current(ids=None):
        items = page.evaluate("""async ids => (await mgCanvasTools.callTool('canvas_read',
          {detail:'full', ...(ids && {ids})})).structuredContent.objects""", ids)
        return {o["id"]: o["object"]["interaction"] for o in items}

    def status():
        return page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
          {detail:'status'})).structuredContent""")

    def snap(name):
        panel.screenshot(path=OUT / (name + ".png"))
        assert panel.evaluate("n => n.scrollWidth <= n.clientWidth + 1")

    def selection_dialog(second):
        page.locator("#fit").click()
        page.locator(".mc-widget[data-id=one] .mc-grip").click()
        box = page.locator(f".mc-widget[data-id={second}] .mc-grip").bounding_box()
        page.keyboard.down("Shift")
        page.mouse.click(box["x"] + box["width"]/2, box["y"] + box["height"]/2)
        page.keyboard.up("Shift")
        assert set(status()["selection"]["ids"]) == {"one", second}
        page.locator("#tool-interactions").click()
        shelf.locator(".mc-more summary").click()
        shelf.locator(".mc-more").get_by_role("button", name="应用模板").click()
        modal.get_by_text("将选中的 2 个元素封装为组件").click()

    try:
        face("three").press("F2")
        expect(panel.get_by_label("标题", exact=True)).to_have_value("加 3 件")
        expect(panel).not_to_contain_text("instance(")
        snap("properties")
        enter.click()
        original = code.input_value()
        assert "on press" in original and "instance(" not in original, original
        studio.locator(".mc-source-refs summary").click()
        expect(studio.locator(".mc-source-refs")).to_contain_text("step = 3")
        expect(studio.locator(".mc-source-refs")).to_contain_text("数量")
        snap("legacy")
        local = original.replace("count + param.step", "count + param.step + 1")
        code.fill(local)
        code.press("Escape")
        expect(studio).to_be_hidden()
        expect(enter).to_contain_text("草稿")
        open_studio("one")
        assert code.input_value() == original
        open_studio("three")
        expect(code).to_have_value(local)
        studio.get_by_role("button", name="仅保存为独立脚本").click()
        expect(studio).to_be_hidden()
        assert current()["one"]["script"] == original
        assert current()["three"]["script"] == local
        face("three").click()
        expect(page.locator('[data-id="threeamount"].mc-widget')).to_contain_text("4")
        open_studio("threereset")
        studio.locator(".mc-handler").click()
        expect(code).to_have_value(local)
        assert "on clear" in code.evaluate("c => c.value.slice(c.selectionStart,c.selectionEnd)")
        studio.get_by_label("跳到事件").select_option("3")
        assert "on press" in code.evaluate("c => c.value.slice(c.selectionStart,c.selectionEnd)")
        studio.locator("[data-page=reuse]").click()
        studio.get_by_label("自定义组件名称").fill("计价器")
        studio.get_by_text("参数显示名（可选）").click()
        studio.get_by_label("param.step", exact=True).fill("每次增加数量")
        snap("parameters")
        studio.get_by_role("button", name="保存为自定义组件").click()
        expect(studio).to_be_hidden()
        assert current()["three"]["definition"] == "计价器"
        open_studio("three", True)
        expect(studio.get_by_label("每次增加数量", exact=True)).to_have_value("3")
        studio.get_by_role("button", name="应用模板").click()
        modal = page.get_by_role("dialog", name="应用模板")
        opt = modal.get_by_label("跟随组件脚本更新")
        expect(opt).not_to_be_checked()
        opt.check()
        modal.get_by_label("每次增加数量").fill("5")
        modal.screenshot(path=OUT / "library.png")
        structure = modal.locator(".mc-definition-details")
        structure.get_by_text("组件结构").click()
        for summary in ("内部元素 · 3", "内部变量 · 1", "事件 · 2", "脚本"):
            structure.get_by_text(summary, exact=True).click()
        expect(structure.locator("li").filter(has_text="count")).to_be_visible()
        expect(structure.locator("pre")).to_have_text(local)
        expect(structure).to_contain_text("清零 · 第 4 行")
        modal.screenshot(path=OUT / "structure.png")
        structure.get_by_text("组件结构").click()
        modal.get_by_role("button", name="放置", exact=True).click()
        expect(modal).to_be_hidden()
        instances = [k for k, c in current().items() if c.get("definition") == "计价器"]
        assert len(instances) == 2
        placed = next(key for key in instances if key != "three")
        open_studio(placed)
        expect(code).to_have_value(local)
        refs = studio.locator(".mc-source-refs")
        expect(refs).to_contain_text("每次增加数量 = 5")
        refs.locator("summary").click()
        refs.get_by_role("button", name="每次增加数量").click()
        assert code.evaluate("c => c.value.slice(c.selectionStart,c.selectionEnd)") == "param.step"
        snap("named-parameter")
        studio.get_by_role("button", name="插入引用").click()
        studio.get_by_label("查找脚本对象").fill("每次增加")
        studio.locator(".mc-code-matches button").click()
        expect(code).to_have_value(local)
        published = local.replace("param.step + 1", "param.step + 2")
        code.fill(published)
        studio.get_by_role("button", name="同步到 2 个组件").click()
        expect(studio).to_be_hidden()
        copies = current()
        assert copies["one"]["script"] == original
        assert all(copies[k]["script"] == published for k in instances)
        assert copies["three"]["parameters"]["step"] == 3 and copies[placed]["parameters"]["step"] == 5
        open_studio(placed)
        page.set_viewport_size({"width": 375, "height": 705})
        snap("narrow")
        studio.locator("[data-page=debug]").click()
        snap("debug")
        studio.locator("[data-page=reuse]").click()
        snap("narrow-reuse")
        studio.get_by_role("button", name="解除关联").click()
        expect(studio).to_be_hidden()
        assert "definition" not in current()[placed]
        assert current()["three"]["definition"] == "计价器"
        page.locator("#undo").click()
        assert current()[placed]["definition"] == "计价器"
        page.set_viewport_size({"width": 1360, "height": 890})
        count = status()["board"]["objectCount"]
        shelf = page.locator("#component-shelf")
        for drag in (False, True):
            page.locator("#tool-interactions").click()
            if not drag:
                shelf.get_by_role("button", name="切换到左侧面板", exact=True).click()
            drawer = page.locator("#component-drawer")
            drawer.get_by_role("button", name="素材库", exact=True).click()
            entry = drawer.locator("[data-definition=计价器]")
            expect(entry).to_be_visible()
            if drag:
                box = entry.bounding_box()
                page.mouse.move(box["x"] + box["width"]/2, box["y"] + box["height"]/2)
                page.mouse.down()
                page.mouse.move(440, 280, steps=8)
                page.mouse.up()
            else:
                entry.click()
            expect(drawer).to_be_visible()
            drawer.get_by_role("button",name="关闭").click()
            expect(shelf).to_be_hidden()
            board = status()
            if not drag:
                assert board["board"]["objectCount"] == count
                continue
            assert board["board"]["objectCount"] == count + 3
            key, = board["selection"]["ids"]
            independent = current([key])[key]
            assert "definition" not in independent and independent["script"] == published
            assert independent["aliases"]["out"]["id"] not in copies
            page.locator("#undo").click()
            assert status()["board"]["objectCount"] == count
        page.locator("#tool-interactions").click()
        drawer.get_by_role("button",name="可编程控件").click()
        drawer.get_by_role("button",name="切换到底部横条").click()
        shelf.get_by_role("button",name="关闭",exact=True).click()
        selection_dialog("gift")
        modal.get_by_label("组件名称", exact=True).fill("赠品计价器")
        modal.get_by_text("参数显示名（可选）").click()
        modal.get_by_label("param.step", exact=True).fill("赠送数量")
        modal.screenshot(path=OUT / "multiselect.png")
        modal.get_by_role("button", name="保存选区").click()
        expect(modal).to_contain_text("4 个对象")
        assert current()["one"]["definition"] == "赠品计价器"
        modal.get_by_label("搜索应用模板").fill("赠品计价器")
        expect(modal.get_by_label("赠送数量")).to_have_value("1")
        modal.get_by_role("button", name="放置", exact=True).click()
        expect(modal).to_be_hidden()
        assert status()["board"]["objectCount"] == count + 4
        owner, = status()["selection"]["ids"]
        extra, = current([owner])[owner]["parts"]
        assert extra["id"] != "gift" and current([extra["id"]])[extra["id"]]["kind"] == "switch"
        page.locator("#undo").click()
        assert status()["board"]["objectCount"] == count
        page.locator("#undo").click()
        assert "definition" not in current()["one"]
        selection_dialog("three")
        main = modal.get_by_label("主按钮", exact=True)
        main.select_option("one")
        param = modal.get_by_label("param.step", exact=True)
        modal.get_by_text("参数显示名（可选）").click()
        param.fill("单件数量")
        main.select_option("three")
        modal.get_by_text("参数显示名（可选）").click()
        expect(param).to_have_value("每次增加数量")
        main.select_option("one")
        expect(param).to_have_value("单件数量")
        modal.get_by_role("button", name="关闭").click()
        assert not errors, errors
        print("OK clean panel, legacy source, draft, local edits, events, labels, structure, define, place, publish, detach, drawer ignores clicks, drag to insert, selection and undo")
    except Exception:
        page.screenshot(path=OUT / "failure.png")
        print(errors, panel.inner_text()[:700] if panel.is_visible() else "")
        raise
    finally:
        page.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser, serve() as url:
        check(browser, url)
