"""Measure Windows Shell Open to the first visible workbench with a project.

The default uses the registered .mgcanvas handler. --gui opens a development
build with the same project argument. Each run has isolated settings and a
WebView2 profile. Cold samples restart the app, without flushing OS caches.
Use a valid project that opens without a recovery prompt.
"""

import argparse
import ctypes as win
from ctypes import wintypes as w
import json
import os
from pathlib import Path
from statistics import median
import tempfile
import time
import uuid
import winreg


class ShellExecuteInfo(win.Structure):
    _fields_ = [("cbSize", w.DWORD), ("fMask", w.ULONG), ("hwnd", w.HWND),
                ("lpVerb", w.LPCWSTR), ("lpFile", w.LPCWSTR), ("lpParameters", w.LPCWSTR),
                ("lpDirectory", w.LPCWSTR), ("nShow", win.c_int), ("hInstApp", w.HINSTANCE),
                ("lpIDList", w.LPVOID), ("lpClass", w.LPCWSTR), ("hkeyClass", w.HKEY),
                ("dwHotKey", w.DWORD), ("hIcon", w.HANDLE), ("hProcess", w.HANDLE)]


shell_execute = win.windll.shell32.ShellExecuteExW
shell_execute.argtypes = [win.POINTER(ShellExecuteInfo)]
kernel = win.windll.kernel32
kernel.GetProcessId.argtypes = [w.HANDLE]
kernel.CloseHandle.argtypes = [w.HANDLE]
kernel.WaitForSingleObject.argtypes = [w.HANDLE, w.DWORD]
kernel.TerminateProcess.argtypes = [w.HANDLE, w.UINT]
user = win.windll.user32
user.IsWindow.argtypes = [w.HWND]
user.IsWindowVisible.argtypes = [w.HWND]
user.GetClassNameW.argtypes = [w.HWND, w.LPWSTR, win.c_int]
user.GetWindowTextW.argtypes = [w.HWND, w.LPWSTR, win.c_int]
user.GetWindowThreadProcessId.argtypes = [w.HWND, win.POINTER(w.DWORD)]
user.PostMessageW.argtypes = [w.HWND, w.UINT, w.WPARAM, w.LPARAM]
enum_proc = win.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
user.EnumWindows.argtypes = [enum_proc, w.LPARAM]


def registered_gui():
    with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, ".mgcanvas") as key:
        extension, _ = winreg.QueryValueEx(key, "")
    with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, extension + r"\shell\open\command") as key:
        command, _ = winreg.QueryValueEx(key, "")
    return Path(command.split('"')[1]).resolve(strict=True)


def launch(target, args, work):
    info = ShellExecuteInfo()
    info.cbSize = win.sizeof(info)
    info.fMask = 0x40 | 0x100 | 0x400  # Process handle, synchronous activation, quiet shell errors.
    info.lpVerb = "open"
    info.lpFile = str(target)
    info.lpParameters = args
    info.lpDirectory = str(work)
    info.nShow = 1
    started = time.perf_counter()
    if not shell_execute(win.byref(info)) or not info.hProcess:
        raise OSError(f"Shell Open failed for {target} ({info.hInstApp})")
    return started, info.hProcess


def workbenches(pid):
    windows = []

    @enum_proc
    def collect(hwnd, _):
        owner = w.DWORD()
        user.GetWindowThreadProcessId(hwnd, win.byref(owner))
        if owner.value == pid and user.IsWindowVisible(hwnd):
            window_class = win.create_unicode_buffer(128)
            user.GetClassNameW(hwnd, window_class, len(window_class))
            if window_class.value == "#32770":
                return True
            title = win.create_unicode_buffer(256)
            user.GetWindowTextW(hwnd, title, len(title))
            if "Map It Out" in title.value or "MG Canvas" in title.value:
                windows.append(hwnd)
        return True

    user.EnumWindows(collect, 0)
    return windows


def wait_until(check):
    deadline = time.perf_counter() + 20
    while time.perf_counter() < deadline:
        result = check()
        if result:
            return result
        time.sleep(.002)
    raise TimeoutError("The workbench did not reach the expected window state")


def shown(pid, previous=()):
    return wait_until(lambda: next((hwnd for hwnd in workbenches(pid) if hwnd not in previous), None))


def close_window(hwnd):
    user.PostMessageW(hwnd, 0x0010, 0, 0)
    wait_until(lambda: not user.IsWindow(hwnd))


def finish(handle):
    if kernel.WaitForSingleObject(handle, 10000) == 0x102:
        kernel.TerminateProcess(handle, 1)
        kernel.WaitForSingleObject(handle, 5000)
    kernel.CloseHandle(handle)


def measure(project, gui, shell_association, samples, work):
    os.environ.update(MGCANVAS_INSTANCE=f"open-benchmark-{uuid.uuid4()}",
                      TEMP=str(work), TMP=str(work), WEBVIEW2_USER_DATA_FOLDER=str(work / "webview"))
    target, args = (project, None) if shell_association else (gui, f'"{project}"')
    cold, warm = [], []
    for _ in range(samples):
        start, process = launch(target, args, work)
        try:
            window = shown(kernel.GetProcessId(process))
            win.windll.dwmapi.DwmFlush()
            cold.append(round((time.perf_counter() - start) * 1000, 1))
            close_window(window)
        finally:
            finish(process)

    _, process = launch(gui, None, work)
    try:
        pid = kernel.GetProcessId(process)
        blank = shown(pid)
        for _ in range(samples):
            start, opener = launch(target, args, work)
            try:
                window = shown(pid, (blank,))
                win.windll.dwmapi.DwmFlush()
                warm.append(round((time.perf_counter() - start) * 1000, 1))
                close_window(window)
            finally:
                finish(opener)
        close_window(blank)
    finally:
        finish(process)
    return {"firstColdMs": cold[0], "coldMedianMs": median(cold), "warmMedianMs": median(warm),
            "coldMs": cold, "warmMs": warm}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    parser.add_argument("--gui", type=Path)
    parser.add_argument("--samples", type=int, default=7)
    args = parser.parse_args()
    if args.samples < 1:
        parser.error("--samples must be positive")
    project = args.project.resolve(strict=True)
    if any(project.with_suffix(ext).exists() for ext in (".mgcanvas-recovery", ".mgcanvas-tail")):
        parser.error("Choose a project without a pending recovery file")
    gui = args.gui.resolve(strict=True) if args.gui else registered_gui()
    with tempfile.TemporaryDirectory(prefix="mgcanvas-open-bench-", ignore_cleanup_errors=True) as work:
        result = measure(project, gui, args.gui is None, args.samples, Path(work))
    print(json.dumps({"exe": str(gui), "projectBytes": project.stat().st_size, **result}, ensure_ascii=False, indent=2))
