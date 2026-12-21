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
        middle = frame.get_by_role("button", name="10:30 灯塔漫步")
        expect(middle).to_be_visible()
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
                    [...root.querySelectorAll("header strong, button, input, textarea")].every(safe);
            }""")
            board.screenshot(path=shots / f"flow-{width}.png")
        bounds = middle.bounding_box()
        x, y = bounds["x"]+22, bounds["y"]+24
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
        assert node["at"]["x"] > 250 and node["at"]["y"] > 0 and node["fill"] == "#dbccfa"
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

        topics = [{"id": "root", "text": "周末野餐"}]
        for i, branch in enumerate(["集合", "午餐", "活动"]):
            topics.append({"id": f"p{i}", "parentId": "root", "text": branch})
            for j in range(2):
                topics.append({"id": f"leaf{i}{j}", "parentId": f"p{i}", "text": f"安排 {j+1}"})
        tree = {"format": "mg-canvas.project", "version": 3, "id": "picnic", "title": "周末野餐",
                "objects": [{"kind": "mindmap", "id": "tree", "origin": {"x": 0, "y": 0},
                             "layout": "right", "topics": topics}]}
        source = temp / "tree.json"
        source.write_text(json.dumps(tree), encoding="utf-8")
        page.emulate_media(color_scheme="light")
        page.goto(render(source, temp / "offline.html", "--offline").as_uri())
        expect(page.locator(".mg-stage svg")).to_be_visible()
        expect(page.locator(".mg-stage g path")).to_have_count(9)
        page.get_by_role("button", name="集合").click()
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
