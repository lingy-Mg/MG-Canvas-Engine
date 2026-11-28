"""Exercise project routing and startup in an isolated Windows workbench."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
from runpy import run_path
import socket
import subprocess
import tempfile
import uuid

from playwright.sync_api import expect, sync_playwright


helpers = run_path(str(Path(__file__).with_name("check-desktop-recovery.py")))
ROOT, native_menu, dismiss_file_dialog, wait_for = (
    helpers[name] for name in ("ROOT", "native_menu", "dismiss_file_dialog", "wait_for")
)


def minimize_active(pid):
    user32 = ctypes.WinDLL("user32")
    user32.GetForegroundWindow.restype = wintypes.HWND
    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user32.ShowWindowAsync.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.IsIconic.argtypes = [wintypes.HWND]

    def active():
        hwnd = user32.GetForegroundWindow()
        owner = wintypes.DWORD()
        if hwnd and user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner)) and owner.value == pid:
            return hwnd

    hwnd = wait_for(active)
    assert user32.ShowWindowAsync(hwnd, 6)  # SW_MINIMIZE
    wait_for(lambda: user32.IsIconic(hwnd))
    return lambda: not user32.IsIconic(hwnd) and active() == hwnd


def verify(cli, gui, work):
    fixture = ROOT / "docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas"

    def project(folder, title, key):
        path = work / folder / "项目 Draft.mgcanvas"
        path.parent.mkdir()
        data = json.loads(fixture.read_bytes())
        data["title"] = title
        data["document"]["id"] = key
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return path

    first = project("one", "工程甲", "windows-a")
    second = project("two", "工程乙", "windows-b")
    third = project("three", "工程丙", "windows-c")
    alias = work / "乙硬链接.mgcanvas"
    os.link(second, alias)
    different_spelling = first.parent / ".." / "one" / "项目 draft.MGCANVAS"
    second_spelling = second.parent / ".." / "two" / "项目 draft.MGCANVAS"
    broken = work / "错误.mgcanvas"
    broken.write_text("{}", encoding="utf-8")
    processes = []
    env = os.environ | {"MGCANVAS_INSTANCE": f"desktop-windows-test-{uuid.uuid4()}",
                        "TMP": str(work), "TEMP": str(work)}

    def launch(*args, debug_port=None):
        launch_env = env | {"WEBVIEW2_USER_DATA_FOLDER": str(work / "webview")}
        if debug_port:
            launch_env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = f"--remote-debugging-port={debug_port}"
        process = subprocess.Popen([gui, *args], cwd=work, env=launch_env)
        processes.append(process)
        return process

    def command(*args, data=None):
        result = subprocess.run([cli, *args], env=env, cwd=work, capture_output=True, timeout=35,
                                input=None if data is None else json.dumps(data).encode("utf-8"))
        assert result.stdout, (args, result.returncode, result.stderr)
        return json.loads(result.stdout)

    def start(pw, *args):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        process = launch(*args, debug_port=port)

        def debugger_ready():
            assert process.poll() is None, process.returncode
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.3):
                    return True
            except OSError:
                return False

        wait_for(debugger_ready)
        browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=20000)
        context = browser.contexts[0]
        page = context.pages[0] if context.pages else context.wait_for_event("page")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        try:
            expect(page.locator("#canvas")).to_be_visible(timeout=10000)
        except AssertionError as error:
            page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
            with page.expect_response("**/app/main.js") as script:
                page.reload()
            page.wait_for_timeout(500)
            response = script.value
            raise AssertionError(page.url, response.status, response.header_value("content-type"),
                                 response.body()[:120], errors) from error
        return process, context, page

    def settings(page):
        page.locator("#desktop-settings-open").click()
        return page.locator("#desktop-settings")

    def close(page):
        with page.expect_event("close"):
            page.evaluate("() => setTimeout(() => window.dispatchEvent(new Event('mgcanvas-close-request')), 0)")

    def title(page, expected):
        expect(page.locator("#project-title")).to_have_text(expected)

    try:
        with sync_playwright() as pw:
            running, context, main = start(pw)
            title(main, "未命名")
            initial = settings(main)
            expect(initial.locator("#desktop-open-mode")).to_have_value("newWindow")
            expect(initial.locator("#desktop-startup")).to_have_value("blank")
            initial.get_by_role("button", name="关闭设置").click()

            native_menu(running.pid)("文件", "打开工程…")
            dismiss_file_dialog(running.pid, "打开 MG Canvas 工程")
            with context.expect_page() as opened:
                assert launch(first).wait(timeout=20) == 0
            a = opened.value
            title(a, "工程甲")
            title(main, "未命名")
            with context.expect_page() as opened, ThreadPoolExecutor(max_workers=2) as clients:
                replies = list(clients.map(lambda path: command("open", path), (second, second_spelling)))
                assert all(reply["ok"] for reply in replies), replies
            b = opened.value
            title(b, "工程乙")
            assert len(context.pages) == 3

            state = command("read")
            assert state["board"]["id"] == "windows-b", state
            changed = "复用窗口前的修改"
            edit = command("call", "canvas_edit", "--stdin", data={"baseRevision": state["revision"],
                "operationId": "window-switch", "operations": [
                    {"op": "update", "id": "flow-submit", "fields": {"label": changed}}]})
            assert edit["ok"], edit
            b.locator("#tool-text").click()
            b.locator("#canvas").click(position={"x": 180, "y": 220})
            draft = b.locator("textarea.inline-text")
            draft.fill("继续编辑的草稿")
            before = command("read")
            restored = minimize_active(running.pid)
            assert command("open", alias)["ok"]
            wait_for(restored)
            expect(draft).to_have_value("继续编辑的草稿")
            after = command("read")
            assert after["revision"] == before["revision"] and after["selection"] == before["selection"]
            assert len(context.pages) == 3

            draft.press("Control+o")
            dismiss_file_dialog(running.pid, "打开 MG Canvas 工程")
            expect(draft).to_have_value("继续编辑的草稿")
            assert len(context.pages) == 3
            assert launch(different_spelling).wait(timeout=20) == 0
            assert command("read")["board"]["id"] == "windows-a"
            title(a, "工程甲")

            a_settings, b_settings = settings(a), settings(b)
            b_settings.locator("#desktop-open-mode").select_option("reuseWindow")
            expect(a_settings.locator("#desktop-open-mode")).to_have_value("reuseWindow")
            b_settings.locator("#desktop-startup").select_option("lastProject")
            expect(a_settings.locator("#desktop-startup")).to_have_value("lastProject")
            for dialog in (a_settings, b_settings):
                dialog.get_by_role("button", name="关闭设置").click()

            assert command("open", second)["ok"]
            b.locator("#tool-text").click()
            b.locator("#canvas").click(position={"x": 240, "y": 250})
            draft.fill("切换前正在编辑")
            original = third.read_bytes()
            recovery = json.loads(original)
            recovery["title"] = "丙的恢复内容"
            payload = hashlib.sha256(original).hexdigest().encode() + b"\nnull\n" + json.dumps(recovery).encode()
            sidecar = third.with_suffix(".mgcanvas-recovery")
            sidecar.write_bytes(b"MG-CANVAS-RECOVERY/1\n" + hashlib.sha256(payload).hexdigest().encode() + b"\n" + payload)
            with ThreadPoolExecutor(max_workers=1) as client:
                pending = client.submit(command, "open", third)
                dialog = b.locator("#desktop-project-recovery")
                expect(dialog).to_be_visible()
                dialog.get_by_role("button", name="取消").click()
                assert pending.result()["code"] == "CANCELLED"
            title(b, "工程乙")
            expect(draft).to_have_value("切换前正在编辑")
            assert json.loads(second.read_bytes())["document"]["objects"]["flow-submit"]["label"] != changed
            sidecar.unlink()

            assert command("open", third)["ok"]
            title(b, "工程丙")
            saved = json.loads(second.read_bytes())["document"]["objects"]
            assert saved["flow-submit"]["label"] == changed, saved["flow-submit"]
            assert any(item.get("text") == "切换前正在编辑" for item in saved.values())
            assert command("open", broken)["code"] == "INVALID"
            title(b, "工程丙")
            assert len(context.pages) == 3

            close(main)
            close(a)
            assert command("open", third)["ok"]
            close(b)
            assert running.wait(timeout=15) == 0

            running, context, main = start(pw)
            title(main, "工程丙")
            with context.expect_page() as opened:
                main.locator("#canvas").press("Control+n")
            title(opened.value, "未命名")
            close(opened.value)
            close(main)
            assert running.wait(timeout=15) == 0

            running, _, main = start(pw, first)
            title(main, "工程甲")
            dialog = settings(main)
            expect(dialog.locator("#desktop-open-mode")).to_have_value("reuseWindow")
            dialog.locator("#desktop-startup").select_option("blank")
            expect(dialog.locator("#desktop-startup")).to_have_value("blank")
            dialog.get_by_role("button", name="关闭设置").click()
            close(main)
            assert running.wait(timeout=15) == 0

            running, _, main = start(pw)
            title(main, "未命名")
            dialog = settings(main)
            dialog.locator("#desktop-startup").select_option("lastProject")
            expect(dialog.locator("#desktop-startup")).to_have_value("lastProject")
            dialog.get_by_role("button", name="关闭设置").click()
            close(main)
            assert running.wait(timeout=15) == 0
            first.unlink()

            running, context, main = start(pw)
            title(main, "未命名")
            assert command("read")["board"]["id"].startswith("board-")
            assert len(context.pages) == 1
            close(main)
            assert running.wait(timeout=15) == 0
        print("Verified Windows project routing, draft preservation and both startup choices.")
    finally:
        for process in reversed(processes):
            if process.poll() is None:
                process.kill()
                process.wait(timeout=15)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", required=True, type=Path)
    parser.add_argument("--gui", required=True, type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="mgcanvas-windows-test-", ignore_cleanup_errors=True) as directory:
        verify(args.cli.resolve(strict=True), args.gui.resolve(strict=True), Path(directory))
