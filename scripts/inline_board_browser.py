"""Exercise the actual standalone workbench through the stdio MCP Apps protocol and offline."""

import json
from workspace_browser_controls import professional_context
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "skills/mg-canvas-diagrams/examples"
COMMAND = [sys.executable, "-B", "-X", "utf8", str(EXAMPLES / "inline-board.py")]


def render(source, output):
    subprocess.run([*COMMAND, "render", str(source), "--out", str(output)], check=True, capture_output=True)
    return output


# A minimal parent frame. It negotiates presentation only. Every tool invocation
# crosses stdio, so the editor and the filesystem adapter are both production code.
HOST = """<!doctype html><style>*{margin:0;border:0}iframe{display:block;width:100%;height:460px}</style>
<iframe sandbox="allow-scripts allow-downloads"></iframe><script>
const frame=document.querySelector("iframe");
const send=packet=>frame.contentWindow.postMessage({jsonrpc:"2.0",...packet},"*");
let modes=["inline","fullscreen"];
onmessage=async ({data:{id,method,params}})=>{
  if(method==="ui/initialize"){
    send({id,result:{protocolVersion:params.protocolVersion,hostContext:{availableDisplayModes:modes,displayMode:"inline"}}});
  }else if(method==="ui/notifications/initialized"){
    send({method:"ui/notifications/tool-result",params:window.toolResult});
  }else if(method==="ui/notifications/size-changed"){
    frame.style.height=params.height+"px";
  }else if(method==="ui/request-display-mode"){
    const mode=modes.includes(params.mode)?params.mode:"inline";
    frame.style.height=mode==="fullscreen"?"100vh":"460px";
    send({id,result:{mode}});
    send({method:"ui/notifications/host-context-changed",params:{displayMode:mode}});
  }else if(method==="tools/call"){
    send({id,result:await callTool(params)});
  }
};
</script>"""


def exercise_workbench(page, frame, shots):
    board = frame.locator("#canvas")
    surface = frame.locator(".board-surface")
    expect(surface).to_be_visible()
    expect(frame.locator("#main-tools")).not_to_be_visible()
    expect(frame.locator("#root")).to_have_attribute("inert", "")
    expect(board).to_be_visible()
    expect(frame.locator("#project-title")).to_have_text("电商平台 · 订单与履约架构")
    initial = frame.locator("#zoom-read").text_content()
    surface.hover()
    page.mouse.wheel(0, -100)
    expect(frame.locator("#zoom-read")).not_to_have_text(initial)
    frame.get_by_role("button", name="全图", exact=True).click()
    expect(frame.locator("#zoom-read")).to_have_text(initial)
    if shots:
        for width in (320, 736, 1240):
            page.set_viewport_size({"width": width, "height": 820})
            expect(board).to_have_css("width", f"{width}px")
            assert surface.evaluate("s=>s.parentElement.scrollWidth<=s.parentElement.clientWidth")
        page.locator("iframe").screenshot(path=shots/"preview.png")
    # Enter the same app used by the website, create a new diamond via the real dock.
    frame.get_by_role("button", name="编辑", exact=True).click()
    expect(frame.locator("#main-tools")).to_be_visible()
    if frame.locator("#workspace").get_attribute("data-mode") == "lite":
        frame.locator("#desktop-settings-open").click()
        frame.locator("#switch-workspace-mode").click()
    expect(frame.locator(".desktop-toolbar [data-desktop-menu]:visible")).to_have_count(2)
    expect(frame.locator("#canvas-navigation")).to_be_visible()
    expect(frame.locator(".header, .desktop-window-controls, #desktop-share")).to_have_count(0)
    if shots:
        expect(page.locator("iframe")).to_have_css("height", "820px")
        page.mouse.move(0, 0)
        expect(frame.locator("#canvas-notice")).to_be_hidden(timeout=8000)
        page.screenshot(path=shots/"workbench.png")
    expect(frame.locator("#desktop-history [data-workbench-command=undo]")).to_be_disabled()
    frame.locator("#tool-shapes").click()
    frame.locator("#shape-decision").click()
    board.click(position={"x": 60, "y": 200})
    expect(frame.locator("#desktop-history [data-workbench-command=undo]")).to_be_enabled()
    frame.get_by_role("button", name="预览", exact=True).click()
    expect(surface).to_be_visible()
    page.keyboard.press("Control+z")
    frame.get_by_role("button", name="编辑", exact=True).click()
    expect(frame.locator("#desktop-history [data-workbench-command=undo]")).to_be_enabled()
    frame.locator("#desktop-history [data-workbench-command=undo]").click()
    expect(frame.locator("#desktop-history [data-workbench-command=undo]")).to_be_disabled()
    frame.locator("#desktop-history [data-workbench-command=redo]").click()
    expect(frame.locator("#desktop-history [data-workbench-command=undo]")).to_be_enabled()
    frame.locator(".desktop-toolbar [data-workbench-command=save]").click()
    field = frame.locator(".board-copy input")
    field.fill("../outside")
    submit = frame.locator(".board-copy .board-primary")
    submit.click()
    expect(field).to_be_visible()
    field.fill("订单副本.mgcanvas")
    return submit


def verify_inline_board(browser):
    shots = ROOT / "dist/qa/skill-inline"
    shots.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as folder, professional_context(browser, offline=True, viewport={"width": 1240, "height": 820}) as context:
        temp = Path(folder)
        original = temp / "电商.mgcanvas"
        shutil.copyfile(EXAMPLES/"architecture.mgcanvas", original)
        content = original.read_bytes()
        existing = temp / "订单副本.mgcanvas"
        existing.write_bytes(content)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_default_timeout(6000)
        with subprocess.Popen([*COMMAND, "serve"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=temp) as server:
            def rpc(method, params):
                server.stdin.write((json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params})+"\n").encode())
                server.stdin.flush()
                answer = json.loads(server.stdout.readline())
                assert "result" in answer, answer.get("error")
                return answer["result"]

            try:
                rpc("initialize", {"protocolVersion": "2025-11-25", "capabilities": {}})
                tool = rpc("tools/list", {})["tools"][0]
                assert tool["name"] == "show_board"
                uri = tool["_meta"]["ui"]["resourceUri"]
                resource = rpc("resources/read", {"uri": uri})["contents"][0]
                assert resource["mimeType"] == "text/html;profile=mcp-app"
                host = temp / "host.html"
                host.write_text(HOST, encoding="utf-8")
                (temp/"workbench.html").write_bytes(resource["text"].encode())
                page.expose_function("callTool", lambda params: rpc("tools/call", params))
                page.goto(host.as_uri())
                def open_board(path):
                    result = rpc("tools/call", {"name": "show_board", "arguments": {"path": str(path)}})
                    assert not result.get("isError"), result
                    page.evaluate("data=>window.toolResult=data", result)
                    page.locator("iframe").evaluate("el=>el.src='workbench.html'")

                open_board(original)
                frame = page.frame_locator("iframe")
                submit = exercise_workbench(page, frame, shots)
                submit.click()
                expect(frame.locator("#status")).to_contain_text("订单副本 (2).mgcanvas")
                saved = temp / "订单副本 (2).mgcanvas"
                assert original.read_bytes() == existing.read_bytes() == content
                objects = json.loads(saved.read_bytes())["objects"]
                assert len(objects) == len(json.loads(content)["objects"])+1
                assert objects[-1]["shape"] == "diamond"
                subprocess.run(["node", "scripts/mgcanvas.mjs", "verify", "--file", str(saved)], cwd=ROOT,
                               check=True, capture_output=True)
                page.reload()
                page.evaluate("modes=['inline']")
                open_board(saved)
                expect(frame.locator("#project-title")).to_have_text("订单副本")
                frame.get_by_role("button", name="编辑", exact=True).click()
                expect(frame.locator("#main-tools")).to_be_visible()
                expect(page.locator("iframe")).to_have_css("height", "820px")
            finally:
                server.stdin.close()
                server.wait(timeout=6)
        page.goto(render(original, temp/"standalone.html").as_uri())
        submit = exercise_workbench(page, page, None)
        with page.expect_download() as download:
            submit.click()
        board = json.loads(download.value.path().read_bytes())
        assert download.value.suggested_filename == "订单副本.mgcanvas"
        assert board["objects"][-1]["shape"] == "diamond"
        assert board["objects"][:-1] == objects[:-1]
        assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chrome = playwright.chromium.launch(channel="chrome", headless=True)
        try:
            verify_inline_board(chrome)
        finally:
            chrome.close()
