"""Verify the Windows workbench menu, canvas controls and interrupted-save recovery."""
import argparse
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import struct
import subprocess
import tempfile
import time
import uuid

from project_test_utils import desktop_recovery_path, project_payload
from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]


def wait_for(check, timeout=20):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = check()
        if value:
            return value
        time.sleep(0.1)
    raise AssertionError(f"Timed out waiting for {check.__name__}")


def workbench_windows(pid):
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    handles = []
    callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    @callback
    def owned_window(hwnd, _):
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        title = ctypes.create_unicode_buffer(512)
        user32.GetWindowTextW(hwnd, title, len(title))
        if owner.value == pid and "图个明白 · Map It Out" in title.value:
            handles.append(hwnd)
        return True

    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    user32.EnumWindows.argtypes = [callback, wintypes.LPARAM]
    assert user32.EnumWindows(owned_window, 0)
    return set(handles)


def assert_custom_title_bar(pid):
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.GetMenu.argtypes = [wintypes.HWND]
    user32.GetMenu.restype = wintypes.HMENU
    user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    user32.ClientToScreen.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.POINT)]
    user32.GetDpiForWindow.argtypes = [wintypes.HWND]
    handles = workbench_windows(pid)
    assert len(handles) == 1, handles
    hwnd, = handles
    assert not user32.GetMenu(hwnd)
    outer, client = wintypes.RECT(), wintypes.POINT()
    assert user32.GetWindowRect(hwnd, ctypes.byref(outer)) and user32.ClientToScreen(hwnd, ctypes.byref(client))
    assert 0 <= client.y - outer.top <= 8 * user32.GetDpiForWindow(hwnd) / 96
    return hwnd


def query_end_session(hwnd):
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    result = ctypes.c_size_t()
    user32.SendMessageTimeoutW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM,
                                         wintypes.UINT, wintypes.UINT, ctypes.POINTER(ctypes.c_size_t)]
    user32.SendMessageTimeoutW.restype = ctypes.c_ssize_t
    # Only query the workbench. This does not end the Windows session.
    assert user32.SendMessageTimeoutW(hwnd, 0x0011, 0, 0, 0x0003, 1000, ctypes.byref(result))
    assert result.value == 1


def file_command(page, command):
    page.locator("#desktop-file").click()
    if command.startswith(("mind-export-", "project-export")):
        page.locator('#desktop-file-center [data-file-page="export"]').click()
    page.locator(f'#desktop-file-center [data-workbench-command="{command}"]').click()


def dismiss_file_dialog(pid, title):
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
    user32.FindWindowW.restype = wintypes.HWND
    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]

    def find():
        hwnd = user32.FindWindowW("#32770", title)
        owner = wintypes.DWORD()
        if hwnd and user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner)) and owner.value == pid:
            return hwnd

    assert user32.PostMessageW(wait_for(find), 0x0010, 0, 0)  # WM_CLOSE
    wait_for(lambda: not find())


def read_checkpoint(path):
    data = path.read_bytes()
    binary = b"MG-CANVAS-RECOVERY/3\n"
    if data.startswith(binary):
        start = len(binary) + 4
        size, = struct.unpack_from("<I", data, len(binary))
        end = start + size
        flag = data[start]
        assert flag in (0, 1)
        base = data[start+1:start+33].hex().encode() if flag else b"-"
        draft_size, = struct.unpack_from("<I", data, start + 33)
        anchor_at = start + 37 + draft_size
        draft, anchor = data[start+37:anchor_at], data[anchor_at:end]
        anchor_digest, frames = data[end:end+32], data[end+32:]
        assert hashlib.sha256(data[:end]).digest() == anchor_digest
    else:
        base, draft, anchor, frames = read_legacy_checkpoint(data)
        anchor_digest = hashlib.sha256(anchor).digest()
    content = anchor
    while len(frames) >= 36:
        size, = struct.unpack_from("<I", frames)
        checksum, payload = frames[4:36], frames[36:36+size]
        if len(payload) != size or hashlib.sha256(anchor_digest + payload).digest() != checksum:
            break
        prefix, suffix, draft_size = struct.unpack_from("<III", payload)
        draft, inserted = payload[12:12+draft_size], payload[12+draft_size:]
        if prefix != 0xffffffff:
            content = anchor[:prefix] + inserted + anchor[len(anchor)-suffix:]
        frames = frames[36+size:]
    if content.startswith(b"MG-CANVAS-ZIP/1\n"):
        content = content.decode("utf-8")
    return base, json.loads(draft), project_payload(content)


def read_legacy_checkpoint(data):
    if data.startswith(b"MG-CANVAS-RECOVERY/2\n"):
        _, length, remaining = data.split(b"\n", 2)
        size = int(length)
        data, frames = remaining[:size], remaining[size:]
    else:
        frames = b""
    magic, digest, payload = data.split(b"\n", 2)
    assert magic == b"MG-CANVAS-RECOVERY/1" and hashlib.sha256(payload).hexdigest().encode() == digest
    base, draft, anchor = payload.split(b"\n", 2)
    return base, draft, anchor, frames


def verify(cli, gui, directory, shots):
    project = directory / "强制结束 恢复检查.mgcanvas"
    shutil.copyfile(ROOT / "docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas", project)
    original = project.read_bytes()
    temporary = directory / "temp"
    temporary.mkdir()
    env = os.environ | {"MGCANVAS_INSTANCE": f"desktop-recovery-test-{uuid.uuid4()}",
                        "TEMP": str(temporary), "TMP": str(temporary)}
    sidecar = desktop_recovery_path(env, project)
    processes = []

    def command(*args, data=None):
        call = subprocess.run([cli, *args], env=env, cwd=directory, capture_output=True, timeout=25,
                              input=None if data is None else json.dumps(data).encode("utf-8"))
        return json.loads(call.stdout)

    def launch(name, *args):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        launch_env = env | {"WEBVIEW2_USER_DATA_FOLDER": str(directory / name),
                            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": f"--remote-debugging-port={port}"}
        process = subprocess.Popen([gui, *args], cwd=directory, env=launch_env)
        processes.append(process)
        return process, port

    def state(selected=False):
        reply = command("read", "--stdin", data={"ids": ["flow-submit"]} if selected else {})
        return reply if reply["ok"] else None

    def checkpoint():
        if not sidecar.exists():
            return None
        base, draft, content = read_checkpoint(sidecar)
        assert base == hashlib.sha256(original).hexdigest().encode()
        return draft, content

    def edit_label(page, value):
        page.locator("#fit").click()
        point = page.evaluate("""async () => {
          const read=(await mgCanvasTools.callTool("canvas_read",{ids:["flow-submit"],detail:"full"})).structuredContent;
          const item=read.objects[0].object, camera=read.viewport;
          const rect=document.getElementById("canvas").getBoundingClientRect();
          return [rect.x+camera.offset.x+(item.at.x+item.width/2)*camera.zoom,
                  rect.y+camera.offset.y+(item.at.y+item.height/2)*camera.zoom];
        }""")
        assert page.evaluate("point=>document.elementFromPoint(...point)?.id", point) == "canvas"
        page.mouse.dblclick(*point)
        field = page.get_by_role("textbox", name="流程节点名称", exact=True)
        expect(field).to_be_focused()
        field.fill(value)
        return field

    try:
        running, port = launch("before-crash", project)
        initial = wait_for(lambda: (current if (current := state()) and current["board"]["id"] == "meeting-room-mobile-qa" else None))
        text = "已自动保存的恢复内容"
        edit = command("call", "canvas_edit", "--stdin", data={"baseRevision": initial["revision"], "operationId": "checkpoint",
                       "operations": [{"op": "update", "id": "flow-submit", "fields": {"label": text}}]})
        assert edit["ok"], edit
        saved_draft, content = wait_for(checkpoint)
        assert saved_draft is None and content["document"]["objects"]["flow-submit"]["label"] == text
        draft_value = "未确认的恢复草稿"
        expected_draft = {"target":{"kind":"label","id":"flow-submit"},"value":draft_value,"start":2,"end":5}
        with sync_playwright() as pw:
            browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=15000)
            page = browser.contexts[0].pages[0]
            field = edit_label(page, draft_value)
            for key in ("Home","ArrowRight","ArrowRight","Shift+ArrowRight","Shift+ArrowRight","Shift+ArrowRight"):
                page.keyboard.press(key)
            assert field.evaluate("f=>[f.selectionStart,f.selectionEnd]") == [2, 5]
            wait_for(lambda: (saved if (saved := checkpoint()) and saved[0] == expected_draft else None))
            running.kill()
            assert running.wait(timeout=15) != 0
        assert project.read_bytes() == original and checkpoint()[0] == expected_draft

        running, port = launch("after-crash")
        blank = wait_for(lambda: (current if (current := state()) and current["board"]["id"].startswith("board-") else None))
        assert not blank["objects"]
        with sync_playwright() as pw:
            browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=15000)
            page = browser.contexts[0].pages[0]
            page.set_default_timeout(8000)
            expect(page.locator("#project-title")).to_have_text("未命名")
            expect(page.locator(".header, #layers-panel, #save")).to_have_count(0)
            assert_custom_title_bar(running.pid)
            page.locator("#desktop-file").click()
            maximize = page.locator("#desktop-maximize")
            maximize.click()
            expect(maximize).to_have_attribute("aria-label", "还原窗口")
            expect(page.locator("#desktop-file-center")).to_be_visible()
            maximize.click()
            expect(maximize).to_have_attribute("aria-label", "最大化")
            page.keyboard.press("Escape")
            expect(page.locator("#desktop-file-center")).to_be_hidden()
            page.locator("#canvas-navigation #zoom-in").click()
            expect(page.locator("#zoom-read")).to_have_text("125%")
            zoom = page.locator("#canvas-navigation").get_by_role("group", name="缩放", exact=True)
            zoom.get_by_role("button", name="缩小", exact=True).press("Enter")
            expect(zoom.locator("#zoom-read")).to_have_text("100%")
            zoom.get_by_role("button", name="放大", exact=True).press("Enter")
            expect(zoom.locator("#zoom-read")).to_have_text("125%")
            zoom.get_by_role("button", name="缩放比例，恢复 100%").press("Enter")
            expect(zoom.locator("#zoom-read")).to_have_text("100%")
            page.locator(".desktop-toolbar-nav").get_by_text("排列", exact=True).click()
            expect(page.locator('[data-workbench-command="front"]')).to_be_disabled()
            page.keyboard.press("Escape")
            file_command(page, "open-project")
            dismiss_file_dialog(running.pid, "打开工程 · Open Map It Out project")
            page.locator("#desktop-settings-open").press("Enter")
            settings = page.locator("#desktop-settings")
            mode = settings.locator("#desktop-open-mode")
            settings.get_by_role("button", name="工程与启动").click()
            expect(mode).to_have_value("newWindow")
            mode.select_option("reuseWindow")
            page.wait_for_function("""async () => {
                const preferences = await window.__TAURI_INTERNALS__.invoke('desktop_project_settings', {});
                return preferences.openMode === 'reuseWindow';
            }""")
            settings.get_by_role("button", name="关闭设置").press("Enter")
            page.evaluate("""() => {
              document.addEventListener("focusin", event => {
                const field=event.target;
                if(field instanceof HTMLTextAreaElement && field.getAttribute("aria-label")==="流程节点名称")
                  window.firstRecoveryFocus ??= [field.value,field.selectionStart,field.selectionEnd,event.isTrusted];
              },true);
            }""")
            with subprocess.Popen([cli, "open", project], cwd=directory, env=env, stdout=subprocess.PIPE) as opening:
                dialog = page.locator("#desktop-project-recovery")
                expect(dialog).to_be_visible()
                if shots:
                    shots.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=shots / "recovery.png")
                page.locator("#restore-project").click()
                expect(dialog).to_be_hidden()
                response, _ = opening.communicate(timeout=20)
                assert json.loads(response)["ok"], response
            assert state(True)["objects"][0]["label"] == text
            field = page.get_by_role("textbox", name="流程节点名称", exact=True)
            expect(field).to_have_value(draft_value)
            expect(field).to_be_focused()
            first_focus = page.evaluate("window.firstRecoveryFocus")
            assert first_focus == [draft_value, 2, 5, True], first_focus
            page.keyboard.press("Control+a")
            all_text = field.evaluate("f=>[f.selectionStart,f.selectionEnd]")
            assert all_text == [0, len(draft_value)] and project.read_bytes() == original
            print(json.dumps({"webview2":browser.version,"firstDraftFocus":first_focus,"ctrlA":all_text},ensure_ascii=False))
            page.keyboard.press("Enter")
            assert state(True)["objects"][0]["label"] == draft_value
            # The restored draft is now committed. Leave this window open without pressing Save.
            wait_for(lambda: sidecar.exists() and read_checkpoint(sidecar)[1] is None)
            wait_for(lambda: not sidecar.exists())
            published = project_payload(project.read_bytes())
            assert published["document"]["objects"]["flow-submit"]["label"] == draft_value
            assert published["assets"] == json.loads(original)["assets"]
            file_command(page, "project-open")
            dismiss_file_dialog(running.pid, "导入文件为副本")
            page.locator('#desktop-settings-open').press("Enter")
            settings = page.locator("#desktop-settings")
            expect(settings).to_be_visible()
            if shots:
                page.screenshot(path=shots / "settings.png")
            settings.get_by_role("button", name="关闭设置").press("Enter")
            if shots:
                page.screenshot(path=shots / "canvas.png")
                if page.locator("html").get_attribute("data-workspace-theme") != "dark":
                    page.locator("#desktop-theme-toggle").click()
                expect(page.locator("html")).to_have_attribute("data-workspace-theme", "dark")
                page.screenshot(path=shots / "canvas-dark.png")
            close_value = "正常关窗保留的草稿"
            field = edit_label(page, close_value)
            expect(field).to_have_value(close_value)
            assert state(True)["objects"][0]["label"] == draft_value
            page.locator("#desktop-close").click()
            assert running.wait(timeout=20) == 0
        assert not sidecar.exists()
        reopened = project_payload(project.read_bytes())
        assert reopened["document"]["objects"]["flow-submit"]["label"] == close_value
        assert reopened["assets"] == json.loads(original)["assets"]
        print("Verified the Windows workbench menu, zoom, settings, forced-exit recovery and save on menu close.")

        running, port = launch("session-end", project)
        wait_for(lambda: (current if (current := state()) and current["board"]["id"] == "meeting-room-mobile-qa" else None))
        with sync_playwright() as pw:
            browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=15000)
            context = browser.contexts[0]
            page = context.pages[0]
            hwnd = assert_custom_title_bar(running.pid)
            value = "计划关机时写回工程的修改"
            field = edit_label(page, value)
            field.press("Enter")
            query_end_session(hwnd)
            wait_for(lambda: project_payload(project.read_bytes())["document"]["objects"]["flow-submit"]["label"] == value)
            wait_for(lambda: not sidecar.exists())
            assert not page.is_closed()

            field = edit_label(page, "关机时保留正在输入的草稿")
            query_end_session(hwnd)
            wait_for(lambda: sidecar.exists() and (read_checkpoint(sidecar)[1] or {}).get("value") == "关机时保留正在输入的草稿")
            expect(field).to_be_focused()
            assert project_payload(project.read_bytes())["document"]["objects"]["flow-submit"]["label"] == value

            with context.expect_page() as created:
                page.evaluate("window.__TAURI_INTERNALS__.invoke('desktop_new_project', {})")
            blank = created.value
            blank.locator("#desktop-settings-open").press("Enter")
            settings = blank.locator("#desktop-settings")
            settings.get_by_role("button", name="保存与恢复").click()
            settings.locator("#close-choose-path").check()
            settings.get_by_role("button", name="关闭设置").press("Enter")
            label = "关机时保留未命名画板"
            edit = blank.evaluate("""async label => {
                const read = (await mgCanvasTools.callTool('canvas_read', {})).structuredContent;
                return (await mgCanvasTools.callTool('canvas_edit', {baseRevision:read.revision,
                    operationId:'session-end', operations:[{op:'node', id:'flow-submit', label, x:0, y:0}]})).structuredContent;
            }""", label)
            assert edit["ok"], edit
            second_hwnd, = wait_for(lambda: workbench_windows(running.pid) - {hwnd})
            query_end_session(second_hwnd)
            directory_key = hashlib.sha256(env["MGCANVAS_INSTANCE"].encode()).hexdigest()
            recovery = temporary / "mgcanvas-instances" / directory_key / "recovery"
            draft = wait_for(lambda: next(iter(recovery.glob("*.mgcanvas-recovery")), None))
            assert read_checkpoint(draft)[2]["document"]["objects"]["flow-submit"]["label"] == label
            expect(blank.locator("dialog[open]")).to_have_count(0)
            expect(blank.locator("#project-title")).to_have_text("未命名")
            print("Verified immediate session-end replies and saves for bound projects, active text and unnamed workbenches.")

            project_bytes = project.read_bytes()
            blank.locator("#desktop-close").click()
            close_dialog = blank.get_by_role("dialog", name="保存当前画板？")
            expect(close_dialog).to_be_visible()
            blank.keyboard.press("Escape")
            expect(close_dialog).to_be_hidden()
            assert draft.exists() and not blank.is_closed()
            blank.locator("#desktop-close").click()
            close_dialog.get_by_role("button", name="保存…", exact=True).click()
            dismiss_file_dialog(running.pid, "选择工程文件的保存位置")
            expect(blank.locator("#status")).to_contain_text("已取消选择保存位置")
            assert draft.exists() and not blank.is_closed()
            before_discard = set(directory.glob("*.mgcanvas"))
            blank.locator("#desktop-close").click()
            with blank.expect_event("close"):
                close_dialog.get_by_role("button", name="不保存", exact=True).click()
            wait_for(lambda: second_hwnd not in workbench_windows(running.pid))
            assert not draft.exists(), draft
            assert not page.is_closed() and project.read_bytes() == project_bytes
            assert set(directory.glob("*.mgcanvas")) == before_discard
        print("Verified close cancellation, native picker cancellation and discarding the unnamed draft.")
    finally:
        for process in processes:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=15)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", required=True, type=Path)
    parser.add_argument("--gui", required=True, type=Path)
    parser.add_argument("--shots", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="mgcanvas-recovery-test-", ignore_cleanup_errors=True) as temporary:
        verify(args.cli.resolve(strict=True), args.gui.resolve(strict=True), Path(temporary), args.shots)
