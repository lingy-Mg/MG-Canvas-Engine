"""Windows WebView2 real-file regression. Run against a debug build in an isolated instance."""
import argparse
import ctypes
from ctypes import wintypes as win
import os
from pathlib import Path
from runpy import run_path
import shutil
import socket
import subprocess
import tempfile
import uuid

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import toolbar_action
from project_test_utils import desktop_recovery_path, project_payload

helpers = run_path(str(Path(__file__).with_name("check-desktop-recovery.py")))
ROOT, wait_for, file_command = (helpers[key] for key in ("ROOT", "wait_for", "file_command"))
MAGIC = b"\x89MGCE\r\n\x1a"
PASSWORD = "  红茶与青柠 sample board 42 "
NEW = "新的测试2026 passphrase 456"
DRAFT = "仅恢复文件包含的草稿"


def select_path(process, path, title="选择工程文件的保存位置"):
    """Only interact with a file picker owned by this isolated test process."""
    assert not path.exists()
    user = ctypes.WinDLL("user32")
    user.FindWindowW.argtypes = [win.LPCWSTR, win.LPCWSTR]
    user.FindWindowW.restype = win.HWND
    user.GetWindowThreadProcessId.argtypes = [win.HWND, ctypes.POINTER(win.DWORD)]
    user.GetClassNameW.argtypes = [win.HWND, win.LPWSTR, ctypes.c_int]
    user.IsWindowVisible.argtypes = [win.HWND]
    user.SendMessageW.argtypes = [win.HWND, win.UINT, win.WPARAM, win.LPCWSTR]
    user.PostMessageW.argtypes = [win.HWND, win.UINT, win.WPARAM, win.LPARAM]
    cb = ctypes.WINFUNCTYPE(win.BOOL, win.HWND, win.LPARAM)
    user.EnumChildWindows.argtypes = [win.HWND, cb, win.LPARAM]

    def find():
        hwnd = user.FindWindowW("#32770", title)
        pid = win.DWORD()
        if hwnd and user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid)) and pid.value == process.pid:
            return hwnd

    dialog = wait_for(find)
    fields = []

    @cb
    def collect(hwnd, unused):
        name = ctypes.create_unicode_buffer(64)
        user.GetClassNameW(hwnd, name, 64)
        if user.IsWindowVisible(hwnd) and name.value == "Edit":
            fields.append(hwnd)
        return True

    def ready():
        fields.clear()
        user.EnumChildWindows(dialog, collect, 0)
        return len(fields) == 1

    wait_for(ready)
    assert user.SendMessageW(fields[0], 0x000C, 0, str(path))
    assert user.PostMessageW(dialog, 0x0111, 1, 0)
    wait_for(lambda: not find())


def verify_interop(path, password, *, empty=False):
    # Optional independent reader, for the test data generated in this run only.
    import unicodedata
    from argon2.low_level import hash_secret_raw, Type
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF

    data = path.read_bytes()
    head = data[:76]
    assert head[:12] == MAGIC + bytes([1, 1, 1, 0])
    assert int.from_bytes(head[72:], "little") == len(data) - 92
    root = hash_secret_raw(unicodedata.normalize("NFC", password).encode(), head[12:28], 3, 65536, 4, 32, Type.ID)
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=head[28:60], info=b"MGCanvas/MGCE" + head[8:12]).derive(root)
    archive = AESGCM(key).decrypt(head[60:72], data[76:], head)
    doc = project_payload(archive)["document"]
    if empty:
        assert not doc["objects"] and not doc["order"]
        return
    return doc["objects"]["flow-submit"]["label"]


def verify(folder, gui, interop):
    shots = ROOT / "dist/qa/encryption"
    shots.mkdir(parents=True, exist_ok=True)
    source = folder / "source.mgcanvas"
    shutil.copyfile(ROOT / "docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas", source)
    before = source.read_bytes()
    project = folder / "protected.mgcanvas"
    env = os.environ | {"MGCANVAS_INSTANCE": "encryption-" + str(uuid.uuid4()), "TEMP": str(folder), "TMP": str(folder)}
    sidecar = desktop_recovery_path(env, project)
    errors = []

    def password(page, *values):
        dialog = page.locator("dialog.board-security[open]")
        fields = dialog.locator("input[type=password]")
        expect(fields).to_have_count(len(values))
        for i, text in enumerate(values):
            fields.nth(i).fill(text)
        dialog.locator("button[type=submit]").click()

    def menu(page, item):
        file_command(page, "board-security")
        page.locator("dialog.board-security").get_by_role("button", name=item, exact=True).click()

    def run(pw, i):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        test_env = env | {"WEBVIEW2_USER_DATA_FOLDER": str(folder / f"profile-{i}"),
                          "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": f"--remote-debugging-port={port}"}
        process = subprocess.Popen([gui, source if i == 0 else project], cwd=folder, env=test_env)
        try:
            def listening():
                with socket.socket() as client:
                    client.settimeout(0.25)
                    return client.connect_ex(("127.0.0.1", port)) == 0

            wait_for(listening)
            browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=20000)
            page = wait_for(lambda: browser.contexts[0].pages and browser.contexts[0].pages[0])
            page.set_default_timeout(15000)
            page.on("pageerror", lambda e: errors.append(str(e)))
            if i == 0:
                page.wait_for_function("() => !!window.mgCanvasTools && !!document.querySelector('#desktop-file')")
                blank = folder / "empty.mgcanvas"
                with page.context.expect_page() as created:
                    menu(page, "新建加密画板")
                child = created.value
                child.on("pageerror", lambda e: errors.append(str(e)))
                prompt = child.locator("dialog.board-security[open]")
                expect(prompt).to_be_visible(timeout=20000)
                password(child, "短密码", "短密码")
                expect(prompt.locator("[role=alert]")).to_contain_text("15")
                assert not blank.exists()
                password(child, NEW, NEW)
                select_path(process, blank)
                expect(child.locator(".board-secure-label")).to_be_visible(timeout=30000)
                assert blank.read_bytes().startswith(MAGIC)
                if interop:
                    verify_interop(blank, NEW, empty=True)
                with child.expect_event("close", timeout=15000):
                    menu(child, "锁定并关闭")
                print("Verified new protected window and minimum password length", flush=True)
                page.bring_to_front()
                page.locator("#fit").click()
                point = page.evaluate("""async () => {
                  const read=(await mgCanvasTools.callTool("canvas_read",{ids:["flow-submit"],detail:"full"})).structuredContent;
                  const item=read.objects[0].object, cam=read.viewport, r=document.querySelector("#canvas").getBoundingClientRect();
                  return [r.x+cam.offset.x+(item.at.x+item.width/2)*cam.zoom,r.y+cam.offset.y+(item.at.y+item.height/2)*cam.zoom];
                }""")
                menu(page, "另存为加密副本")
                page.screenshot(path=shots / "create.png")
                password(page, PASSWORD, PASSWORD)
                select_path(process, project)
                expect(page.locator(".board-secure-label")).to_be_visible(timeout=25000)
                assert source.read_bytes() == before
                assert project.read_bytes().startswith(MAGIC)
                if interop:
                    assert verify_interop(project, PASSWORD)
                denied = page.evaluate("async()=> (await mgCanvasTools.callTool('canvas_read',{})).structuredContent")
                assert not denied["ok"] and "objects" not in denied
                page.mouse.dblclick(*point)
                field = page.get_by_role("textbox", name="流程节点名称", exact=True)
                field.fill(DRAFT)
                wait_for(lambda: sidecar.exists() and sidecar.read_bytes().startswith(MAGIC))
                page.wait_for_timeout(700)
                assert DRAFT.encode() not in sidecar.read_bytes()
                print("Created protected file and draft, verified blocked WebMCP", flush=True)
            else:
                dialog = page.locator("dialog.board-security[open]")
                expect(dialog).to_be_visible(timeout=20000)
                page.screenshot(path=shots / "unlock.png")
                password(page, "incorrect passphrase" if i == 1 else PASSWORD)
                expect(dialog.locator("[role=alert]")).to_contain_text("无法解锁", timeout=25000)
                password(page, PASSWORD if i == 1 else NEW)
                if i == 1:
                    page.locator("#restore-project").click(timeout=25000)
                    field = page.get_by_role("textbox", name="流程节点名称", exact=True)
                    expect(field).to_have_value(DRAFT)
                    field.press("Enter")
                    wait_for(lambda: not sidecar.exists(), 30)
                    if interop:
                        assert verify_interop(project, PASSWORD) == DRAFT
                    menu(page, "修改密码")
                    password(page, PASSWORD, NEW, NEW)
                    expect(dialog).to_have_count(0, timeout=30000)
                    if interop:
                        assert verify_interop(project, NEW) == DRAFT
                    print("Recovered draft, verified idle publication and password change", flush=True)
                expect(page.locator(".board-secure-label")).to_be_visible(timeout=25000)
                if i == 2:
                    export = folder / "still-secure.mgcanvas"
                    plain = folder / "public.mgcanvas"
                    if page.locator("#workspace").get_attribute("data-mode") == "lite":
                        toolbar_action(page).click()
                        page.locator("#switch-workspace-mode").click()
                        expect(page.locator("#workspace")).to_have_attribute("data-mode", "pro")
                    file_command(page, "project-export")
                    select_path(process, export, "导出工程文件")
                    wait_for(export.exists)
                    assert export.read_bytes().startswith(MAGIC)
                    if interop:
                        assert verify_interop(export, NEW) == DRAFT
                    menu(page, "导出未加密工程")
                    password(page, PASSWORD)
                    expect(dialog.locator("[role=alert]")).to_contain_text("无法解锁", timeout=25000)
                    assert not plain.exists()
                    password(page, NEW)
                    select_path(process, plain, "导出工程文件")
                    wait_for(plain.exists)
                    assert project_payload(plain.read_bytes())["document"]["objects"]["flow-submit"]["label"] == DRAFT
                    assert project.read_bytes().startswith(MAGIC)
                    expect(page.locator(".board-secure-label")).to_be_visible()
                    print("Verified encrypted export and reauthenticated plaintext copy", flush=True)
                menu(page, "锁定并关闭")
                wait_for(lambda: process.poll() is not None)
            assert not errors, errors
            print(f"Passed WebView2 stage {i}", flush=True)
        except Exception:
            if "page" in locals() and not page.is_closed():
                page.screenshot(path=shots / "failed.png", timeout=4000)
            print(errors)
            raise
        finally:
            if process.poll() is None:
                # Simulate a crash only in our own disposable instance.
                process.kill()
                process.wait(timeout=10)

    with sync_playwright() as pw:
        for stage in range(3):
            run(pw, stage)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--gui", type=Path, default=ROOT / "src-tauri/target/debug/mg-canvas-desktop.exe")
    parser.add_argument("--interop", action="store_true", help="Also read these test files with argon2-cffi and cryptography")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="mg-encryption-", ignore_cleanup_errors=True) as target:
        verify(Path(target), args.gui.resolve(), args.interop)
