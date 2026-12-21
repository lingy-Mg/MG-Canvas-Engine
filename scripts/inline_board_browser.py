"""Exercise the portable skill, including a sandboxed conversation without any host services."""

import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "skills/mg-canvas-diagrams/examples"


def render(source, output, *args):
    subprocess.run([sys.executable, "-B", "-X", "utf8", str(EXAMPLES / "inline-board.py"),
                    "render", str(source), "--out", str(output), *args], check=True, capture_output=True)
    return output


def verify_inline_board(browser):
    shots = ROOT / "dist/qa/skill-inline"
    shots.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as folder, browser.new_context(offline=True, color_scheme="dark") as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(4000)
        temp = Path(folder)
        flow = EXAMPLES / "inline-flow.mgcanvas"
        fragment = render(flow, temp / "flow.html")
        host = temp / "host.html"
        host.write_text('<body style="margin:0"><iframe sandbox="allow-scripts" '
                        'style="border:0;width:100%;height:1200px"></iframe></body>', encoding="utf-8")
        page.goto(host.as_uri())
        page.locator("iframe").evaluate("(el, contents) => el.srcdoc=contents",
                                        '<meta name="color-scheme" content="light dark"><body style="margin:0">'
                                        + fragment.read_text(encoding="utf-8"))
        frame = page.frame_locator("iframe")
        board = frame.locator("#mg-inline-board")
        canvas = frame.locator("canvas")
        expect(canvas).to_be_visible()
        picker = frame.get_by_role("combobox", name="定位对象")
        search = frame.get_by_role("searchbox", name="搜索画板")
        zoom = frame.get_by_role("button", name="实际大小")
        fit = frame.get_by_role("button", name="全图")
        for width in (320, 736, 1024):
            page.set_viewport_size({"width": width, "height": 1200})
            board.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
            assert board.bounding_box()["width"] == width
            assert board.evaluate("""root => {
                const box=root.getBoundingClientRect();
                const safe=el=>{
                    const r=el.getBoundingClientRect();
                    return r.top>=box.top+56 || r.right<=box.right-100;
                };
                return root.scrollWidth<=root.clientWidth &&
                    [...root.querySelectorAll("header strong, .mg-count, button, input, textarea, select")].every(safe);
            }""")
            board.screenshot(path=shots / f"flow-{width}.png")
        bounds = canvas.bounding_box()
        x, y = bounds["x"]+bounds["width"]/2, bounds["y"]+bounds["height"]/2
        initial_zoom = zoom.inner_text()
        page.mouse.move(x, y)
        page.mouse.wheel(0, -120)
        expect(zoom).not_to_have_text(initial_zoom)
        assert int(zoom.inner_text()[:-1]) > int(initial_zoom[:-1])
        zoom.click()
        expect(zoom).to_have_text("100%")
        fit.click()
        expect(zoom).to_have_text(initial_zoom)

        # Locate the tower and pan the whole diagram from empty space. Its new center must
        # still hit the same node, and only the subsequent object drag should affect the file.
        picker.select_option("tower")
        zoom.click()
        expect(zoom).to_have_text("100%")
        page.mouse.move(bounds["x"]+18, bounds["y"]+20)
        page.mouse.down()
        page.mouse.move(bounds["x"]+138, bounds["y"]+20, steps=4)
        page.mouse.up()
        expect(frame.get_by_role("button", name="撤销")).to_be_disabled()
        x += 120
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x+18, y+30, steps=5)
        page.mouse.up()
        edit = frame.get_by_role("textbox", name="节点文字")
        edit.fill("10:45\n灯塔拍照")
        frame.get_by_role("button", name="丁香紫").click()
        frame.get_by_role("button", name="另存为…").click()
        submit = frame.get_by_role("button", name="请 Codex 保存")
        name = frame.get_by_role("textbox", name="文件名", exact=True)
        name.fill("../escape")
        expect(submit).to_be_disabled()
        name.fill("海岛周末计划-新版.mgcanvas")
        command = frame.get_by_role("textbox", name="保存指令")
        submit.click()
        expect(command).to_be_visible()
        saved = json.loads(command.input_value().split("\n", 1)[1])
        node = saved["objects"][1]
        assert node["at"] == {"x": 268, "y": 30} and node["fill"] == "#dbccfa"
        assert node["label"] == "10:45\n灯塔拍照" and saved["fileName"] == "海岛周末计划-新版.mgcanvas"
        assert saved["objects"][3:] == json.loads(flow.read_bytes())["objects"][3:]
        frame.get_by_role("button", name="撤销").click()
        assert json.loads(command.input_value().split("\n", 1)[1])["objects"][1]["fill"] == "#abe9d7"
        frame.get_by_role("button", name="重做").click()
        assert json.loads(command.input_value().split("\n", 1)[1]) == saved
        frame.locator("body").evaluate("""() => {
            window.openai={sendFollowUpMessage:async args=>{window.mockRequest=args;}};
        }""")
        submit.click()
        assert board.evaluate("()=>window.mockRequest.prompt") == command.input_value()

        # Edit a routed architecture without transmitting the base document in the prompt.
        original = EXAMPLES / "architecture.mgcanvas"
        architecture = render(original, temp / "architecture.html")
        def load_architecture(content, count):
            page.locator("iframe").evaluate("(el, contents) => el.srcdoc=contents",
                                            '<meta name="color-scheme" content="light dark"><body style="margin:0">'
                                            + content.read_text(encoding="utf-8"))
            expect(board.locator("header strong")).to_have_text("电商平台 · 订单与履约架构")
            expect(picker.locator("option")).to_have_count(count)

        expected = json.loads(original.read_bytes())["objects"]
        load_architecture(architecture, len(expected))
        board.screenshot(path=shots / "architecture.png")
        board.evaluate("""() => {
            window.openai={sendFollowUpMessage:async args=>{window.mockRequest=args;},
                setWidgetState:async state=>{window.lastState=state;}};
        }""")
        search.fill("支付服务")
        expect(edit).to_have_value("支付服务")
        edit.fill("支付与退款")
        edit.press("Control+Enter")
        picker.select_option("changes")
        link = frame.get_by_role("textbox", name="连线文字")
        link.fill("订阅")
        link.blur()
        frame.get_by_role("button", name="另存为…").click()
        name.fill("交易系统")
        submit.click()
        payload = json.loads(board.evaluate("()=>window.mockRequest.prompt").split("\n", 1)[1])
        assert payload["format"] == "mg-canvas.inline-edits" and len(payload["changes"]) == 2
        state = board.evaluate("()=>window.lastState")
        assert len(json.dumps(state).encode()) < 16384 and state["privateContent"]["changes"] == payload["changes"]
        request = temp / "request.json"
        request.write_text(json.dumps(payload), encoding="utf-8")
        subprocess.run([sys.executable, "-B", "-X", "utf8", str(EXAMPLES / "inline-board.py"),
                        "save", str(request), "--base", str(architecture), "--dir", folder], check=True, capture_output=True)
        for obj in expected:
            if obj["id"] == "pay":
                obj["label"] = "支付与退款"
            if obj["id"] == "changes":
                obj["label"] = "订阅"
        assert json.loads((temp / "交易系统.mgcanvas").read_bytes())["objects"] == expected
        page.reload()
        load_architecture(architecture, len(expected))
        board.evaluate("""(_, state)=>window.dispatchEvent(new CustomEvent('openai:set_globals',
            {detail:{globals:{widgetState:state}}}))""", state)
        expect(link).to_have_value("订阅")
        picker.select_option("pay")
        expect(edit).to_have_value("支付与退款")

        # A raw board larger than the host budget must still be searchable and editable.
        large = json.loads(original.read_bytes())
        seed = next(item for item in large["objects"] if item["id"] == "shop")
        for i in range(4000):
            large["objects"].append({**seed, "id": f"node-{i}", "label": f"外部服务 {i}",
                                     "at": {"x": (i % 80)*180, "y": 600+(i // 80)*90}})
        source = temp / "large.json"
        source.write_text(json.dumps(large, ensure_ascii=False), encoding="utf-8")
        packed = render(source, temp / "packed.html")
        assert "hidden>zlib:" in packed.read_text(encoding="utf-8") and packed.stat().st_size < 1_000_000
        page.reload()
        load_architecture(packed, len(large["objects"]))
        search.fill("外部服务 3999")
        expect(edit).to_have_value("外部服务 3999")
        edit.fill("外部服务已迁移")
        frame.get_by_role("button", name="另存为…").click()
        submit.click()
        expect(command).to_be_visible()
        assert json.loads(command.input_value().split("\n", 1)[1])["changes"] == [
            {"id": "node-3999", "fields": {"label": "外部服务已迁移"}}]

        topics = [{"id": "root", "text": "周末野餐"}]
        for i, branch in enumerate(["集合", "午餐", "活动"]):
            topics.append({"id": f"p{i}", "parentId": "root", "text": branch})
            for j in range(40):
                topics.append({"id": f"leaf{i}-{j}", "parentId": f"p{i}", "text": f"安排 {j+1}"})
        tree = {"format": "mg-canvas.project", "version": 3, "id": "picnic", "title": "周末野餐",
                "objects": [{"kind": "mindmap", "id": "tree", "origin": {"x": 400, "y": -300},
                             "layout": "balanced", "topics": topics}]}
        source = temp / "tree.json"
        source.write_text(json.dumps(tree), encoding="utf-8")
        page.emulate_media(color_scheme="light")
        page.goto(render(source, temp / "offline.html", "--offline").as_uri())
        expect(page.locator(".mg-stage canvas")).to_be_visible()
        expect(page.locator("select option")).to_have_count(len(topics))
        page.get_by_role("combobox").select_option("tree/p0")
        expect(page.get_by_role("textbox", name="主题文字")).to_have_value("集合")
        page.get_by_role("textbox", name="主题文字").fill("北门集合")
        page.locator("#mg-inline-board").screenshot(path=shots / "mindmap.png")
        page.get_by_role("button", name="另存为…").click()
        with page.expect_download() as downloaded:
            page.get_by_role("button", name="下载工程").click()
        topics[1]["text"] = "北门集合"
        assert json.loads(downloaded.value.path().read_bytes())["objects"] == tree["objects"]
        assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chrome = playwright.chromium.launch(channel="chrome", headless=True)
        try:
            verify_inline_board(chrome)
        finally:
            chrome.close()
