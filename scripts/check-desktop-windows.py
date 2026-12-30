"""Exercise project routing and startup in an isolated Windows workbench."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import re
from runpy import run_path
import socket
import subprocess
import tempfile
from time import perf_counter
import uuid
import winreg
from zipfile import ZIP_DEFLATED, ZipFile

from project_test_utils import desktop_recovery_path, project_payload
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import toolbar_action


helpers = run_path(str(Path(__file__).with_name("check-desktop-recovery.py")))
ROOT, file_command, workbench_windows, dismiss_file_dialog, wait_for = (
    helpers[name] for name in ("ROOT", "file_command", "workbench_windows", "dismiss_file_dialog", "wait_for")
)


def foreground_window(pid):
    user32 = ctypes.WinDLL("user32")
    user32.GetForegroundWindow.restype = wintypes.HWND
    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    hwnd = user32.GetForegroundWindow()
    owner = wintypes.DWORD()
    if hwnd and user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner)) and owner.value == pid:
        return hwnd


def minimize_active(pid):
    user32 = ctypes.WinDLL("user32")
    user32.ShowWindowAsync.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.IsIconic.argtypes = [wintypes.HWND]

    hwnd = wait_for(lambda: foreground_window(pid))
    assert user32.ShowWindowAsync(hwnd, 6)  # SW_MINIMIZE
    wait_for(lambda: user32.IsIconic(hwnd))
    return lambda: not user32.IsIconic(hwnd) and foreground_window(pid) == hwnd


def tray_windows(pid, class_name="tray_icon_app"):
    # tray-icon creates one hidden message window. Win32 requires the same
    # thread to destroy it. A removed notification alone does not prove cleanup.
    user32 = ctypes.WinDLL("user32")
    user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    handles = set()

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def collect(hwnd, _):
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid:
            name = ctypes.create_unicode_buffer(64)
            user32.GetClassNameW(hwnd, name, len(name))
            if name.value == class_name:
                handles.add(hwnd)
        return True

    assert user32.EnumWindows(collect, 0)
    return handles


def tray_action(pid, action, state=None):
    """Exercise the native tray callback and actual Win32 popup of this test PID."""
    user = ctypes.WinDLL("user32")
    signature = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    user.PostMessageW.argtypes = user.SendMessageW.argtypes = signature
    user.SendMessageW.restype = wintypes.LPARAM
    user.GetMenuItemCount.argtypes = [wintypes.HMENU]
    user.GetMenuItemID.argtypes = [wintypes.HMENU, ctypes.c_int]
    user.GetMenuStringW.argtypes = [wintypes.HMENU, wintypes.UINT, wintypes.LPWSTR, ctypes.c_int, wintypes.UINT]
    user.IsWindow.argtypes = [wintypes.HWND]
    tray, = wait_for(lambda: tray_windows(pid))
    # tray-icon 0.25 uses 6002 as its shell callback message.
    if action == "left":
        assert user.PostMessageW(tray, 6002, 0, 0x0202)  # WM_LBUTTONUP
        return
    # Losing foreground to another application dismisses the OS popup.
    # Retry just the right click, never the selected command.
    def populated_popup():
        for hwnd in tray_windows(pid, "#32768"):
            menu = user.SendMessageW(hwnd, 0x01E1, 0, 0)  # MN_GETHMENU
            if menu and user.GetMenuItemCount(menu) > 0:
                return hwnd, menu

    for attempt in range(3):
        assert user.PostMessageW(tray, 6002, 0, 0x0205)  # WM_RBUTTONUP
        try:
            popup, menu = wait_for(populated_popup, timeout=2)
            break
        except AssertionError:
            if attempt == 2:
                raise
    labels = []
    for index in range(user.GetMenuItemCount(menu)):
        label = ctypes.create_unicode_buffer(128)
        user.GetMenuStringW(menu, index, label, len(label), 0x400)
        labels.append(label.value)
    assert state in labels[0], labels
    assert labels[1:] == ["打开图个明白", "", "关闭后台预热和开机预热", "退出图个明白"], labels
    command = user.GetMenuItemID(menu, labels.index(action))
    assert user.PostMessageW(tray, 0x001F, 0, 0)  # WM_CANCELMODE
    wait_for(lambda: not user.IsWindow(popup))
    assert user.PostMessageW(tray, 0x0111, command, 0)  # WM_COMMAND


def visible_workbenches(pid):
    user32 = ctypes.WinDLL("user32")
    user32.IsWindowVisible.argtypes = [wintypes.HWND]
    return {hwnd for hwnd in workbench_windows(pid) if user32.IsWindowVisible(hwnd)}


def verify_desktop_z_order(user, pid, process, children, view, child, attached):
    """Only lower the isolated test child. Explorer and its other children are read-only."""
    user.IsWindowVisible.argtypes = [wintypes.HWND]
    user.IsWindowEnabled.argtypes = [wintypes.HWND]
    user.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    user.ScreenToClient.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.POINT)]
    user.ChildWindowFromPointEx.argtypes = [wintypes.HWND, wintypes.POINT, wintypes.UINT]
    user.ChildWindowFromPointEx.restype = wintypes.HWND
    user.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                                  ctypes.c_int, ctypes.c_int, wintypes.UINT]
    shell_pid = process(view)
    last = {}

    def bounds():
        r = wintypes.RECT()
        assert user.GetWindowRect(child, ctypes.byref(r))
        return r.left, r.top, r.right, r.bottom

    def above_icons():
        if not attached() or not user.IsWindowVisible(child) or not user.IsWindowEnabled(child):
            return False
        # FindWindowEx walks siblings in Z order. Comparing against the icon
        # list is essential even if another app's desktop widget covers a probe.
        order = list(children(view, None))
        icons = next((h for h in children(view, "SysListView32") if process(h) == shell_pid), None)
        last.update(child=child, icons=icons, order=order, hits=[])
        if child not in order or icons not in order or order.index(child) >= order.index(icons):
            return False
        higher = order[:order.index(child)]
        left, top, right, bottom = bounds()
        for fx, fy in ((2, 2), (1, 1), (3, 1), (1, 3), (3, 3)):
            p = wintypes.POINT(left + (right - left) * fx // 4, top + (bottom - top) * fy // 4)
            assert user.ScreenToClient(view, ctypes.byref(p))
            hit = user.ChildWindowFromPointEx(view, p, 7)  # Skip invisible, disabled and transparent children.
            last["hits"].append(hit)
            if hit == child:
                return True
            if hit not in higher or process(hit) in (0, shell_pid, pid):
                return False
        # All samples have an unrelated widget above them. The relative order
        # with Explorer's list still decides whether the desktop hid this HWND.
        return True

    def check(stage):
        try:
            wait_for(above_icons, timeout=6)
        except AssertionError as error:
            raise AssertionError(f"Desktop child obscured by Explorer {stage}", last) from error

    check("on attachment")
    original = bounds()
    if not attached() or process(child) != pid or pid == shell_pid:
        raise AssertionError("Refusing to reorder anything except the attached test window")
    # HWND_BOTTOM, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOOWNERZORDER.
    # The app may prevent the demotion synchronously or repair it asynchronously.
    if not user.SetWindowPos(child, 1, 0, 0, 0, 0, 0x213):
        raise ctypes.WinError(ctypes.get_last_error())
    check("after moving the test child to HWND_BOTTOM")
    assert bounds() == original, (original, bounds())
    print("Verified desktop child order above Explorer icons before and after HWND_BOTTOM.")
    return above_icons


def desktop_attachment(pid, editor):
    """Find the test process's desktop child and verify that it stays accessible."""
    user = ctypes.WinDLL("user32", use_last_error=True)
    user.GetShellWindow.restype = user.FindWindowExW.restype = user.GetParent.restype = wintypes.HWND
    user.FindWindowExW.argtypes = [wintypes.HWND, wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR]
    user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user.GetWindowDpiAwarenessContext.argtypes = user.GetParent.argtypes = [wintypes.HWND]
    user.GetWindowDpiAwarenessContext.restype = wintypes.HANDLE
    user.AreDpiAwarenessContextsEqual.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    user.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]

    def process(hwnd):
        owner = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        return owner.value

    def children(parent, name):
        handle = None
        while handle := user.FindWindowExW(parent, handle, name, None):
            yield handle

    shell = user.GetShellWindow()
    for host in (shell, *children(None, "WorkerW")):
        if not shell:
            break
        view = user.FindWindowExW(host, None, "SHELLDLL_DefView", None)
        if not view or process(view) != process(shell) or not user.AreDpiAwarenessContextsEqual(
                user.GetWindowDpiAwarenessContext(view), user.GetWindowDpiAwarenessContext(editor)):
            continue
        child, = [h for h in children(view, None) if process(h) == pid]

        def attached():
            return (user.GetParent(child) == view and user.GetWindowLongW(child, -16) & 0x40000000
                    and user.GetWindowLongW(child, -20) & 4)  # WS_CHILD, WS_EX_NOPARENTNOTIFY

        def detached():
            return user.GetParent(child) != view and not user.GetWindowLongW(child, -16) & 0x40000000

        assert attached(), "Compatible desktop must use the real shell view, not bottom placement"
        accessible = verify_desktop_z_order(user, pid, process, children, view, child, attached)
        return child, accessible, detached


def verify_desktop_pin_host(pid, page):
    match = desktop_attachment(pid, next(iter(workbench_windows(pid))))
    if match:
        child, attached, detached = match
        user = ctypes.WinDLL("user32")
        user.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
        for mode in ("top", "desk"):
            page.locator("#sheet").click(button="right")
            page.locator("#mode").select_option(mode)
            if mode == "top":
                wait_for(lambda: detached() and user.GetWindowLongW(child, -20) & 8)
            else:
                wait_for(attached)
        print("Verified the test pin is a SHELLDLL_DefView child, detaches to topmost, then reattaches.")
        return attached
    print("No DPI-compatible Explorer desktop view. Tested desk fallback only.")


def verify_embedded_workbench(pid, context, page):
    """Keep all mouse and keyboard input in the disposable editor's WebView."""
    hwnd, = wait_for(lambda: visible_workbenches(pid))
    user = ctypes.WinDLL("user32", use_last_error=True)
    user.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
    user.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    user.SetThreadDpiAwarenessContext.argtypes = [wintypes.HANDLE]
    user.SetThreadDpiAwarenessContext.restype = wintypes.HANDLE

    def bounds():
        before = user.SetThreadDpiAwarenessContext(-4)
        try:
            rect = wintypes.RECT()
            assert user.GetWindowRect(hwnd, ctypes.byref(rect))
            return rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top
        finally:
            if before:
                user.SetThreadDpiAwarenessContext(before)

    canvas = page.locator("#canvas")
    embed = page.locator("#desktop-embed")
    toolbar = page.locator(".desktop-toolbar")
    session = page.evaluate("window.embedTestSession = crypto.randomUUID()")

    def check_session():
        assert context.pages == [page] and page.evaluate("window.embedTestSession") == session

    def read():
        return page.evaluate("""async () => {
            const {viewport: {zoom, offset}, objects, board} =
                (await mgCanvasTools.callTool("canvas_read", {detail: "full"})).structuredContent;
            const c = document.querySelector("#canvas");
            return {id: board.id, ink: objects.filter(o => o.kind === "ink").map(o => o.id),
                zoom, x: (c.clientWidth / 2 - offset.x) / zoom, y: (c.clientHeight / 2 - offset.y) / zoom};
        }""")

    def same_board(expected):
        check_session()

        def matches():
            actual = read()
            assert actual["id"] == expected["id"] and actual["ink"] == expected["ink"], (expected, actual)
            return actual["zoom"] == expected["zoom"] and all(
                abs(actual[k] - expected[k]) * actual["zoom"] <= 1 for k in ("x", "y"))
        wait_for(matches)

    def auto_dock(enabled):
        toolbar_action(page).click()
        switch = page.locator("#quick-settings #desktop-auto-dock")
        expect(switch).to_have_attribute("aria-checked", str(not enabled).lower())
        switch.click()
        expect(switch).to_have_attribute("aria-checked", str(enabled).lower())
        value = page.evaluate("localStorage.getItem('mg-canvas:desktop-auto-dock')")
        assert value == ("on" if enabled else "off")
        page.keyboard.press("Escape")
        expect(switch).to_be_hidden()

    def embedded():
        expect(page.locator("html[data-desktop-embedded]")).to_have_count(1)
        expect(page.locator("html[data-desktop-editing]")).to_have_count(0)
        expect(toolbar).to_be_hidden()
        for selector in ("#desktop-settings-open", "#board-find", "#desktop-history",
                         "#desktop-announcement-toggle", "#desktop-theme-toggle"):
            expect(page.locator(selector)).to_be_hidden()
        expect(canvas).to_be_visible()
        page.wait_for_function("""() => {
            const r = document.querySelector("#canvas").getBoundingClientRect();
            return r.x === 0 && r.y === 0 && Math.abs(r.width - innerWidth) < 1 && Math.abs(r.height - innerHeight) < 1;
        }""")
        assert not user.GetWindowLongW(hwnd, -16) & 0x00C40000  # WS_CAPTION | WS_THICKFRAME
        assert not visible_workbenches(pid)
        check_session()

    def hover_controls():
        page.mouse.move(-10, -10)
        for visible in (False, True):
            if visible:
                canvas.hover()
            page.wait_for_function("""visible => ["embed-grip", "embed-edit", "embed-exit"].every(id =>
                document.getElementById(id)?.checkVisibility({
                    checkOpacity: true, checkVisibilityCSS: true
                }) === visible)""", arg=visible, timeout=5000)
        expect(page.locator("#embed-actions button:visible")).to_have_count(2)

    def edit_in_window():
        hover_controls()
        page.locator("#embed-edit").click()
        expect(page.locator("html[data-desktop-editing]")).to_have_count(1)
        expect(toolbar).to_be_visible()
        expect(embed).to_have_attribute("aria-pressed", "true")
        wait_for(detached)
        assert visible_workbenches(pid) == {hwnd}
        check_session()

    def return_to_desktop():
        page.locator("#desktop-close").click()
        embedded()
        wait_for(attached)

    def check_button_layout():
        # The canvas controls container spans both corners. Check the actual
        # buttons and their hit targets, including the nested zoom buttons.
        buttons = page.evaluate("""() => {
            const actions = document.querySelector("#embed-actions").getBoundingClientRect();
            return [...document.querySelectorAll("#canvas-controls button")]
                .filter(b => b.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}))
                .map(b => {
                    const r = b.getBoundingClientRect();
                    const hit = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
                    const overlap = r.left < actions.right && r.right > actions.left &&
                        r.top < actions.bottom && r.bottom > actions.top;
                    return {id:b.id, overlap, reachable:b.disabled || b.contains(hit),
                        bounds:[r.x, r.y, r.width, r.height], actionsRight:actions.right};
                });
        }""")
        assert {"fit", "zoom-in", "zoom-reset", "zoom-out"} <= {b["id"] for b in buttons}, buttons
        assert all(not b["overlap"] and b["reachable"] for b in buttons), buttons

    def native_drag(edge, start, end):
        # Keep exact physical coordinates across different DPI origins. The
        # isolated WebView invokes the same commands as the captured grip.
        return page.evaluate("""async ([edge, start, end]) => {
            const send = (action, point) =>
                __TAURI_INTERNALS__.invoke("desktop_pins", {action, edge, point});
            await send("embedBegin", start);
            try {
                await send("embedMove", end);
                return await send("embedEnd", end);
            } catch (error) {
                await send("embedCancel");
                throw error;
            }
        }""", [edge, start, end])

    def drag(control, dx, dy, button="left"):
        control.hover()
        box = control.bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down(button=button)
        try:
            page.mouse.move(x + dx, y + dy, steps=6 if control == canvas else 1)
        finally:
            page.mouse.up(button=button)

    # Start with a real, unmaximized untitled workbench and room to move.
    areas = monitor_work_areas()
    left, top, width, height = areas[0]
    restore = dict(x=left + width // 12, y=top + height // 12,
                   width=width * 5 // 6, height=height * 5 // 6, maximized=False)
    state = page.evaluate("""restore => __TAURI_INTERNALS__.invoke(
        "desktop_placement", {check:false, restore})""", restore)
    assert not state.get("key"), "Embedding should also work before the first save"
    expect(embed).to_have_attribute("aria-pressed", "false")
    expect(toolbar).to_be_visible()
    auto_dock(True)
    initial = bounds()
    empty = read()
    assert not empty["ink"]
    toolbar_action(page, "#desktop-embed").click()
    embedded()
    match = desktop_attachment(pid, hwnd)
    assert match and match[0] == hwnd, "Expected the original editor as a SHELLDLL_DefView child"
    _, attached, detached = match
    assert bounds() == initial
    same_board(empty)

    hover_controls()
    check_button_layout()
    edges = page.locator("[data-embed-edge]").evaluate_all("handles => handles.map(e => e.dataset.embedEdge)")
    assert set(edges) == {"move", "n", "ne", "e", "se", "s", "sw", "w", "nw"}, edges
    # Aim just inside the 16 DIP dock radius, not at or beyond the boundary.
    drag(page.locator("#embed-grip"), (left - initial[0]) / page.evaluate("devicePixelRatio") + 8, 18)
    moved = wait_for(lambda: (r := bounds())[0] == left and r)
    assert moved[2:] == initial[2:] and attached(), (initial, moved)
    hover_controls()
    drag(page.locator('[data-embed-edge="se"]'), -56, -40)
    resized = wait_for(lambda: (r := bounds())[2] < moved[2] and r[3] < moved[3] and r)
    assert resized[:2] == moved[:2] and attached(), (moved, resized)
    embedded()

    scale = page.evaluate("devicePixelRatio")

    def move_from_left(gap):
        x, y, _, _ = bounds()
        return native_drag("move", (x + 30, y + 30), (left + round(gap * scale) + 30, y + 30))

    # Breaking an existing lock takes more travel than acquiring one.
    assert move_from_left(24)["edge"] == "left" and bounds() == resized
    assert move_from_left(48)["edge"] is None and bounds()[0] == left + round(48 * scale)
    edit_in_window()
    auto_dock(False)
    return_to_desktop()
    assert move_from_left(8)["edge"] is None and bounds()[0] == left + round(8 * scale)
    edit_in_window()
    auto_dock(True)
    return_to_desktop()
    wait_for(lambda: bounds() == resized)
    assert attached()

    # Exercise the narrowest layout, then move this same HWND through each
    # physical work area. Include portrait and negative-origin monitors.
    x, y, w, h = resized
    native_drag("se", (x + w, y + h), (x + 1, y + 1))
    page.wait_for_function("innerWidth <= 321 && innerHeight <= 241")
    hover_controls()
    check_button_layout()
    before_zoom = read()["zoom"]
    page.locator("#zoom-in").click()
    increased = wait_for(lambda: (z := read()["zoom"]) > before_zoom and z)
    page.locator("#zoom-out").click()
    wait_for(lambda: read()["zoom"] < increased)
    page.locator("#zoom-reset").click()
    wait_for(lambda: read()["zoom"] == 1)
    for mx, my, mw, mh in areas[1:]:
        a, b, _, _ = bounds()
        # Use a zero grip offset so different monitor DPIs cannot round
        # the return position to a neighboring physical pixel.
        native_drag("move", (a, b), (mx + mw // 3, my + mh // 3))
        a, b, cw, ch = bounds()
        assert mx <= a < a + cw <= mx + mw and my <= b < b + ch <= my + mh, bounds()
        assert attached()
        embedded()
    if len(areas) > 1:
        a, b, _, _ = bounds()
        native_drag("move", (a, b), (x, y))
    a, b, cw, ch = bounds()
    native_drag("se", (a + cw, b + ch), (x + w, y + h))
    assert bounds() == resized and attached()
    page.wait_for_function("([w,h]) => Math.abs(innerWidth*devicePixelRatio - w) < 3 && "
                           "Math.abs(innerHeight*devicePixelRatio - h) < 3", arg=[w, h])
    embedded()

    # Edit and navigate the live canvas, then use the same history in the
    # temporary editor. Center comparisons use world coordinates, not offsets.
    canvas.press("p")
    drag(canvas, 75, 34)
    ink = wait_for(lambda: (s := read())["ink"] and s)
    assert len(ink["ink"]) == 1
    canvas.press("Escape")
    embedded()  # Undo is now available, but its desktop buttons must stay hidden.
    canvas.hover()
    page.keyboard.down("Control")
    try:
        page.mouse.wheel(0, -160)
    finally:
        page.keyboard.up("Control")
    zoomed = wait_for(lambda: (s := read())["zoom"] > ink["zoom"] and s)
    drag(canvas, -45, 38, "middle")
    view = wait_for(lambda: abs((s := read())["x"] - zoomed["x"]) * s["zoom"] > 20 and s)

    edit_in_window()
    same_board(view)
    canvas.press("Control+z")
    wait_for(lambda: not read()["ink"])
    canvas.press("Control+y")
    wait_for(lambda: read()["ink"] == ink["ink"])
    drag(canvas, 50, -30, "middle")
    edited = wait_for(lambda: abs((s := read())["x"] - view["x"]) * s["zoom"] > 20 and s)
    return_to_desktop()
    assert bounds() == resized
    same_board(edited)
    hover_controls()
    page.locator("#embed-exit").click()
    expect(page.locator("html[data-desktop-embedded], html[data-desktop-editing]")).to_have_count(0)
    expect(embed).to_have_attribute("aria-pressed", "false")
    expect(toolbar).to_be_visible()
    wait_for(lambda: detached() and bounds() == initial)
    assert visible_workbenches(pid) == {hwnd}
    same_board(edited)
    auto_dock(False)
    print("Verified one unsaved editor, Explorer embedding, docking on/off, narrow controls and movement on",
          len(areas), "display(s), ink, zoom, pan, undo/redo, return and exit.")


def verify_display_restore(pid, page, geometry):
    # Send the notification only to our isolated test HWND. Do not change
    # the user's monitor configuration, focus or minimize any other program.
    hwnd, = visible_workbenches(pid)
    user = ctypes.WinDLL("user32", use_last_error=True)
    user.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                                  ctypes.c_int, ctypes.c_int, ctypes.c_uint]
    user.ShowWindowAsync.argtypes = [wintypes.HWND, ctypes.c_int]
    user.PostMessageW.argtypes = user.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    user.IsIconic.argtypes = user.IsZoomed.argtypes = [wintypes.HWND]
    # A display change while a drag is in progress should be handled exactly
    # after it ends. The synthetic messages carry no pointers or DPI payload.
    assert user.PostMessageW(hwnd, 0x0231, 0, 0)  # WM_ENTERSIZEMOVE
    try:
        assert user.SetWindowPos(hwnd, None, -140, 100, 0, 0, 0x15)
        wait_for(lambda: geometry(page)["bounds"]["x"] < 0)
        for _ in range(3):
            assert user.PostMessageW(hwnd, 0x007E, 32, 0)
        page.wait_for_timeout(300)
        assert geometry(page)["bounds"]["x"] < 0, "window snapped during a drag"
    finally:
        assert user.PostMessageW(hwnd, 0x0232, 0, 0)  # WM_EXITSIZEMOVE
    wait_for(lambda: geometry(page)["bounds"]["x"] >= 0)
    for show, is_parked, notify_before in [(3, user.IsZoomed, False), (6, user.IsIconic, False),
                                           (3, user.IsZoomed, True), (6, user.IsIconic, True)]:
        # Leave most of the title visible on the primary display. A simple
        # focus check cannot fix this, so restoration must recheck the work area.
        assert user.SetWindowPos(hwnd, None, -140, 100, 0, 0, 0x15)
        wait_for(lambda: geometry(page)["bounds"]["x"] < 0)
        if notify_before:
            user.SendMessageW(hwnd, 0x007E, 32, 0)  # Before minimizing, but the check runs afterwards.
        assert user.ShowWindowAsync(hwnd, show)
        wait_for(lambda: is_parked(hwnd))
        if not notify_before:
            assert user.PostMessageW(hwnd, 0x007E, 32, 0)
        page.wait_for_timeout(250)
        assert is_parked(hwnd)
        assert user.ShowWindowAsync(hwnd, 9)  # SW_RESTORE
        wait_for(lambda: not is_parked(hwnd))
        wait_for(lambda: geometry(page)["bounds"]["x"] >= 0)


def monitor_work_areas():
    """Read physical work areas without changing the desktop or the app's DPI."""
    class Info(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("monitor", wintypes.RECT),
                    ("work", wintypes.RECT), ("flags", wintypes.DWORD)]

    user = ctypes.WinDLL("user32")
    user.SetThreadDpiAwarenessContext.argtypes = [wintypes.HANDLE]
    user.SetThreadDpiAwarenessContext.restype = wintypes.HANDLE
    user.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(Info)]
    areas = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HANDLE, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)
    def collect(monitor, *_):
        info = Info(size=ctypes.sizeof(Info))
        if not user.GetMonitorInfoW(monitor, ctypes.byref(info)):
            return False
        r = info.work
        areas.append((not (info.flags & 1), r.left, r.top, r.right - r.left, r.bottom - r.top))
        return True

    old = user.SetThreadDpiAwarenessContext(-4)  # PER_MONITOR_AWARE_V2 for this test thread
    try:
        assert user.EnumDisplayMonitors(None, None, collect, 0) and areas
    finally:
        if old:
            user.SetThreadDpiAwarenessContext(old)
    return [area[1:] for area in sorted(areas)]


def verify_live_display_cycles(pid, page, geometry, areas, displays):
    """Exercise real HWND moves under simulated disconnect/reconnect notifications."""
    hwnd, = visible_workbenches(pid)
    user = ctypes.WinDLL("user32", use_last_error=True)
    user.SetThreadDpiAwarenessContext.argtypes = [wintypes.HANDLE]
    user.SetThreadDpiAwarenessContext.restype = wintypes.HANDLE
    user.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                                  ctypes.c_int, ctypes.c_int, ctypes.c_uint]
    user.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    user.SendMessageW.restype = wintypes.LPARAM

    def notify():
        for _ in range(5):
            user.SendMessageW(hwnd, 0x007E, 32, 0)  # WM_DISPLAYCHANGE

    def move(x, y, width, height):
        old = user.SetThreadDpiAwarenessContext(-4)
        try:
            assert user.SetWindowPos(hwnd, None, x, y, width, height, 0x14)  # no activate or z-order change
        finally:
            if old:
                user.SetThreadDpiAwarenessContext(old)

    def dimensions(b):
        return b["width"], b["height"]

    def check(index, original):
        x, y, w, h = areas[index]
        ratio = displays[index]["scale"] / original["scale"]
        width, height = dimensions(original)
        expected = min(w, int(width*ratio+0.5)), min(h, int(height*ratio+0.5))

        def settled():
            b = geometry(page)["bounds"]
            return (b and b["display"] == displays[index]["display"] and dimensions(b) == expected
                    and x <= b["x"] <= x+w-b["width"] and y <= b["y"] <= y+h-b["height"] and b)
        try:
            return wait_for(settled, timeout=4)
        except AssertionError as error:
            raise AssertionError(index, areas[index], expected, geometry(page)["bounds"]) from error

    x, y, w, h = areas[0]
    geometry(page, dict(x=x+32, y=y+30, width=931, height=617, maximized=False))
    original = geometry(page)["bounds"]
    width, height = dimensions(original)
    # Windows can move the HWND after the first check without another event.
    notify()
    page.wait_for_timeout(260)
    offscreen = min(a[0] for a in areas) - 2*width - 500
    move(offscreen, y, width+89, height+55)
    check(0, original)
    page.wait_for_timeout(850)
    # A relocation can arrive after both checks. No new message or focus
    # change is sent here. A fully hidden window still needs to be rescued.
    move(offscreen, y, width+120, height-10)
    check(0, original)
    for cycle in range(12):
        # Introduce spurious size changes in both directions. An implementation
        # that chains conversions or trusts the last transient size will drift.
        index = 1 + cycle % (len(areas)-1) if len(areas) > 1 else 0
        notify()
        move(areas[index][0]+14, areas[index][1]+18, width-23, height+31)
        check(index, original)
        if cycle % 4 == 0:
            page.wait_for_timeout(790)
        notify()
        move(offscreen, y, width+71, height-17)
        check(0, original)
    # A reconnect while the user stays on the main screen must not pull the
    # window away. A new board placement also supersedes pending verification.
    settled = geometry(page)["bounds"]
    notify()
    page.wait_for_timeout(250)
    assert geometry(page)["bounds"] == settled
    geometry(page, dict(x=x+11, y=y+24, width=min(w, width+107), height=min(h, height+67), maximized=False))
    changed = geometry(page)["bounds"]
    page.wait_for_timeout(780)
    assert geometry(page)["bounds"] == changed
    # Resize the HWND outside any display transition. Its new size must
    # become the reference for the next cycle.
    move(x+13, y+31, min(w, width+41), min(h, height+29))
    manual = geometry(page)["bounds"]
    notify()
    move(offscreen, y, width, height)
    check(0, manual)
    assert visible_workbenches(pid) == {hwnd}
    print("Verified 12 live display cycles on one HWND, late relocation, no size drift, and override.")


def verify_monitor_placement(pid, page, geometry):
    areas = monitor_work_areas()
    ids = set()
    displays = []

    def restore(target):
        geometry(page, target)
        return geometry(page)["bounds"]

    def inside(bounds, area):
        x, y, w, h = area
        assert x <= bounds["x"] <= x + w - bounds["width"], (area, bounds)
        assert y <= bounds["y"] <= y + h - bounds["height"], (area, bounds)

    for area in areas:
        x, y, width, height = area
        # Raw physical coordinates exercise the migration from old preferences.
        actual = restore(dict(x=x+20, y=y+20, width=min(width, 860), height=min(height, 620), maximized=False))
        inside(actual, area)
        d = actual["display"]
        assert (d["x"], d["y"]) == (x, y) and d["scale"] == actual["scale"], actual
        assert d["id"] not in ids
        ids.add(d["id"])
        assert restore(actual) == actual
        displays.append(actual)
        print("Verified monitor", area, "scale", d["scale"])

    verify_live_display_cycles(pid, page, geometry, areas, displays)

    # Simulate a missing monitor even though its old location still overlaps
    # a real display. No physical monitor is disabled by this test.
    last = displays[-1]
    absent = dict(last, display=dict(last["display"], id="0"*64), scale=2, width=1600, height=1120)
    recovered = restore(absent)
    primary = displays[0]
    assert recovered["display"] == primary["display"], recovered
    inside(recovered, areas[0])
    x, y, w, h = areas[0]
    assert abs(2*(recovered["x"]-x)+recovered["width"]-w) <= 1
    assert abs(2*(recovered["y"]-y)+recovered["height"]-h) <= 1

    # Simulate the last screen moving to a new origin. The position was saved
    # at 200%, the independently selected global size at 150%.
    moved = dict(last, display=dict(last["display"], x=-9000, y=-200, scale=2),
                 x=-8880, y=-120, scale=1.5, width=1200, height=840)
    scaled = restore(moved)
    inside(scaled, areas[-1])
    x, y, w, h = areas[-1]
    scale = last["scale"]
    width, height = min(w, round(800*scale)), min(h, round(560*scale))
    expected = dict(last, x=x+min(w-width, round(60*scale)), y=y+min(h-height, round(40*scale)),
                    width=width, height=height)
    assert scaled == expected, (scaled, expected)
    assert restore(scaled) == scaled
    return scaled


def close_last_window(process, page):
    user32 = ctypes.WinDLL("user32")
    user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]

    def last_workbench():
        # A visible workbench can close normally when another application has focus.
        windows = visible_workbenches(process.pid)
        return next(iter(windows)) if len(windows) == 1 else None

    with page.expect_event("close"):
        hwnd = wait_for(last_workbench)
        assert user32.PostMessageW(hwnd, 0x0010, 0, 0)  # WM_CLOSE
    assert process.wait(timeout=15) == 0


def verify_external_sync(page, project):
    def toggle_watch(enabled):
        toolbar_action(page).click()
        dialog = page.locator("#desktop-settings")
        dialog.get_by_role("button", name="工程与启动").click()
        switch = dialog.get_by_role("switch", name="监听外部文件变化")
        expect(switch).to_have_attribute("aria-checked", str(not enabled).lower())
        switch.click()
        expect(switch).to_have_attribute("aria-checked", str(enabled).lower())
        dialog.get_by_role("button", name="关闭设置").click()

    def read():
        return page.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
            {ids: ['flow-submit']})).structuredContent""")

    def replace(contents):
        staged = project.with_suffix(".tmp")
        staged.write_bytes(contents)
        # A reader can briefly hold the path open while validating a snapshot.
        def publish():
            try:
                staged.replace(project)
                return True
            except PermissionError:
                return False
        wait_for(publish)

    def encode(label):
        data = json.loads(original)
        data["document"]["objects"]["flow-submit"]["label"] = label
        return json.dumps(data, ensure_ascii=False).encode("utf-8")

    original = project.read_bytes()
    notice = page.locator("#canvas-notice")
    before = read()
    toggle_watch(False)
    replace(encode("监听关闭期间写入"))
    page.wait_for_timeout(1700)
    assert read()["revision"] == before["revision"]
    toggle_watch(True)
    wait_for(lambda: read()["objects"][0]["label"] == "监听关闭期间写入")

    # ReadDirectoryChangesW must cover in-place writes as well as replacements.
    def overwrite():
        try:
            project.write_bytes(encode("原地写入"))
            return True
        except PermissionError:
            return False

    wait_for(overwrite)
    wait_for(lambda: read()["objects"][0]["label"] == "原地写入")
    before_delete = read()
    deleted = page.get_by_role("dialog", name="外部已经被删除，是否关闭本工程？")
    project.unlink()
    expect(deleted.get_by_role("button", name="继续编辑")).to_be_focused()
    deleted.get_by_role("button", name="继续编辑").click()
    page.wait_for_timeout(1700)
    expect(deleted).to_be_hidden()
    assert not project.exists()
    assert read()["revision"] == before_delete["revision"]
    page.locator("#canvas").press("Control+s")
    wait_for(project.exists)
    assert project_payload(project.read_bytes())["document"]["objects"]["flow-submit"]["label"] == "原地写入"
    expect(page.locator("#status")).to_contain_text("已保存到工程文件")
    project.unlink()
    expect(deleted).to_be_visible()
    replace(encode("删除后重建"))
    expect(deleted).to_be_hidden()
    wait_for(lambda: read()["objects"][0]["label"] == "删除后重建")
    initial = read()
    replace(b'{"document":')
    expect(notice).to_contain_text("外部工程内容无效")
    assert read()["revision"] == initial["revision"]

    toolbar_action(page).click()
    synced = encode("外部更新已载入")
    replace(synced)
    expect(notice).to_contain_text("当前操作结束后同步")
    assert read()["revision"] == initial["revision"]
    page.get_by_role("button", name="关闭设置").click()
    # The notice from the previous reload can still be visible after closing.
    wait_for(lambda: read()["revision"] != initial["revision"])
    expect(notice).to_contain_text("已同步外部修改")
    active = read()
    assert active["objects"][0]["label"] == "外部更新已载入"
    assert active["viewport"]["zoom"] == initial["viewport"]["zoom"]
    stale = page.evaluate("""async baseRevision => (await mgCanvasTools.callTool('canvas_edit', {
        baseRevision, operationId: 'before-external-sync', operations: [
            {op: 'update', id: 'flow-submit', fields: {label: '旧修订'}}]
    })).structuredContent""", initial["revision"])
    assert stale["code"] == "STALE", stale

    local = page.evaluate("""async baseRevision => (await mgCanvasTools.callTool('canvas_edit', {
        baseRevision, operationId: 'local-before-external-save', operations: [
            {op: 'update', id: 'flow-submit', fields: {label: '窗口内待保存'}}]
    })).structuredContent""", active["revision"])
    assert local["ok"], local
    outside = encode("并发写入的外部版本")
    replace(outside)
    expect(notice).to_contain_text("另存为")
    assert read()["objects"][0]["label"] == "窗口内待保存"
    toggle_watch(False)
    page.locator("#canvas").press("Control+s")
    expect(page.locator("#status")).to_have_text(re.compile("保存失败"))
    assert project.read_bytes() == outside
    assert read()["objects"][0]["label"] == "窗口内待保存"

    replace(synced)
    page.locator("#canvas").press("Control+s")
    wait_for(lambda: project_payload(project.read_bytes())["document"]["objects"]["flow-submit"]["label"] == "窗口内待保存")
    # Manual save can also precede the probe or run with monitoring disabled.
    expect(page.locator("#status")).to_contain_text("已保存到工程文件")
    project.unlink()
    page.locator("#canvas").press("Control+s")
    wait_for(project.exists)
    assert project_payload(project.read_bytes())["document"]["objects"]["flow-submit"]["label"] == "窗口内待保存"
    toggle_watch(True)
    print("Verified external reload, deletion and recreation, modal deferral, invalid files and save conflicts.")


def verify_deleted_close(page, project, pid, env):
    def edit(label):
        result = page.evaluate("""async label => {
            const call = async (name, args) => (await mgCanvasTools.callTool(name, args)).structuredContent;
            const {revision} = await call('canvas_read', {ids:['flow-submit']});
            return call('canvas_edit', {baseRevision:revision, operationId:crypto.randomUUID(),
                operations:[{op:'update', id:'flow-submit', fields:{label}}]});
        }""", label)
        assert result["ok"], result

    deleted = page.locator("#desktop-project-deleted")
    failed = page.locator("#desktop-close-failed")
    canvas = page.locator("#canvas")
    sidecar = desktop_recovery_path(env, project)
    edit("删除前已有修改")
    wait_for(sidecar.exists)
    project.unlink()
    expect(deleted).to_be_visible()
    page.keyboard.press("Escape")
    canvas.press("Control+s")
    wait_for(lambda: project.exists() and not sidecar.exists())
    assert project_payload(project.read_bytes())["document"]["objects"]["flow-submit"]["label"] == "删除前已有修改"
    expect(page.locator("#status")).to_contain_text("已保存到工程文件")

    # Fail a normal close without a prior watcher warning. The old close path
    # attempted another save instead of offering a way out.
    edit("原位置无法写入")
    wait_for(sidecar.exists)
    with project.open("rb"):
        page.locator("#desktop-close").click()
        expect(failed).to_be_visible()
        failed.get_by_role("button", name="取消").click()
    expect(page.locator("#workspace")).not_to_have_attribute("inert", "")
    project.unlink()
    deleted.get_by_role("button", name="关闭工程").click()
    expect(failed).to_be_visible()
    failed.get_by_role("button", name="取消").click()
    edit("取消退出后继续编辑")
    helpers["query_end_session"](next(iter(visible_workbenches(pid))))
    canvas.press("Control+w")
    failed.get_by_role("button", name="另存为…").click()
    dismiss_file_dialog(pid, "选择工程文件的保存位置")
    expect(page.locator("#status")).to_contain_text("已取消选择保存位置")
    assert not project.exists()
    file_command(page, "window-close")
    expect(failed).to_be_visible()
    page.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
    assert page.locator("dialog[open]").count() == 1
    with page.expect_event("close", timeout=5000):
        failed.get_by_role("button", name="不保存").click()
    assert not project.exists()
    print("Verified dirty recovery, failed close, deletion, shutdown notification, cancellation and discard.")


def verify(cli, gui, work, persistence_only=False, placement_only=False, pin_login_only=False, embed_only=False):
    fixture = ROOT / "docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas"

    def project(folder, title, key):
        path = work / folder / "项目 Draft.mgcanvas"
        path.parent.mkdir()
        data = json.loads(fixture.read_bytes())
        data["title"] = title
        data["document"]["id"] = key
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return path

    def write_recovery(path, title):
        original = path.read_bytes()
        recovery = json.loads(original)
        recovery["title"] = title
        payload = hashlib.sha256(original).hexdigest().encode() + b"\nnull\n" + json.dumps(recovery).encode()
        sidecar = path.with_suffix(".mgcanvas-recovery")
        sidecar.write_bytes(b"MG-CANVAS-RECOVERY/1\n" + hashlib.sha256(payload).hexdigest().encode() + b"\n" + payload)
        return sidecar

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
    instance = hashlib.sha256(env["MGCANVAS_INSTANCE"].encode()).hexdigest()
    settings_file = work / "mgcanvas-instances" / instance / "project-settings.json"
    login_key = rf"Software\app.mgcanvas.desktop\Tests\{instance}"

    def login_entry():
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, login_key) as key:
                return winreg.QueryValueEx(key, "MapItOut")[0]
        except FileNotFoundError:
            return None

    def saved_project():
        return Path(json.loads(settings_file.read_bytes())["lastProject"])

    def wait_for_preference(page, key, value):
        page.wait_for_function("""([key, value]) => window.__TAURI_INTERNALS__
            .invoke('desktop_project_settings', {}).then(settings => settings[key] === value)
        """, arg=[key, value])

    webview_data = work / "webview"

    def launch(*args, debug_port=None):
        launch_env = env | {"WEBVIEW2_USER_DATA_FOLDER": str(webview_data)}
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

    def professional_mode(page):
        # The routing and external-sync checks use the full project settings.
        if page.locator("#workspace").get_attribute("data-mode") == "lite":
            toolbar_action(page).click()
            page.locator("#switch-workspace-mode").click()
            expect(page.locator("#workspace")).to_have_attribute("data-mode", "pro")

    def settings(page):
        toolbar_action(page).click()
        return page.locator("#desktop-settings")

    def close(page):
        with page.expect_event("close"):
            page.evaluate("() => setTimeout(() => window.dispatchEvent(new Event('mgcanvas-close-request')), 0)")

    def title(page, expected):
        expect(page.locator("#project-title")).to_have_text(expected)

    try:
        with sync_playwright() as pw:
            if embed_only:
                running, context, main = start(pw)
                title(main, "未命名")
                verify_embedded_workbench(running.pid, context, main)
                close(main)
                assert running.wait(timeout=15) == 0
                return
            if pin_login_only:
                # All registry operations go to the instance's Tests key, never
                # to the Windows Run key. Every WebView2 profile is disposable.
                def change(page, key, value):
                    result = page.evaluate("""change => window.__TAURI_INTERNALS__
                        .invoke('desktop_project_settings', {change})""", {"key": key, "value": value})
                    assert result[key] == value, result

                def cold(*args):
                    nonlocal webview_data
                    webview_data = work / f"view-{uuid.uuid4()}"
                    return start(pw, *args)

                def pin(mode, x):
                    return dict(id=str(uuid.uuid4()), mode=mode, x=x, y=90, width=300, height=230,
                                collapsed=mode == "edge", transparent=False, passThrough=False,
                                region=dict(x=-100, y=-100, width=400, height=300))

                def records(path, other=None):
                    canonical = "\\\\?\\" + str(path.resolve())
                    entries = {canonical: [pin("top", 45), pin("edge", 410)]}
                    if other:
                        entries["\\\\?\\" + str(other.resolve())] = [pin("desk", 450)]
                    settings_file.with_name("desktop-pins.json").write_text(
                        json.dumps(entries), encoding="utf-8")

                def pins(boards=1):
                    def loaded():
                        main.wait_for_timeout(80)
                        return [p for p in context.pages if p.url.endswith("/pin.html")]

                    wait_for(lambda: len(loaded()) == boards + 1)
                    assert len(context.pages) == 2 * boards + 1, [p.url for p in context.pages]
                    wait_for(lambda: sum(p.evaluate("!!document.querySelector('#sheet img')?.naturalWidth")
                                         for p in loaded()) == boards)
                    return {p.locator("#mode").input_value(): p for p in loaded()}

                def ink_count(page):
                    return page.evaluate("""async () => (await mgCanvasTools.callTool("canvas_read",
                        {detail:"full"})).structuredContent.objects.filter(obj=>obj.kind==="ink").length""")

                def hover_pin_actions(child, collapsible=False):
                    # Use only this WebView's pointer. Playwright's visibility
                    # matcher alone considers a fully transparent button visible.
                    def controls(visible):
                        child.wait_for_function("""([visible, collapsible]) =>
                            ['pin-toggle', 'pin-close', 'pin-collapse', 'pin-grip'].every(id =>
                            document.getElementById(id)?.checkVisibility({
                                checkOpacity: true, checkVisibilityCSS: true
                            }) === (visible && (id !== 'pin-collapse' || collapsible)))""",
                            arg=[visible, collapsible], timeout=5000)

                    child.mouse.move(-10, -10)
                    controls(False)
                    child.locator("#sheet").hover()
                    controls(True)

                def toggle_pin(child, attached):
                    hover_pin_actions(child)
                    button = child.locator("#pin-toggle")
                    expect(button).to_have_attribute("aria-pressed", "false")
                    for mode, pressed in (("top", "true"), ("desk", "false")):
                        child.locator("#sheet").hover()
                        button.click()
                        expect(button).to_have_attribute("aria-pressed", pressed)
                        expect(child.locator("#mode")).to_have_value(mode)
                        if attached:
                            wait_for(lambda: bool(attached()) == (mode == "desk"))
                        assert not visible_workbenches(running.pid)

                def check_edge_screens(edge, owner):
                    displays = owner.evaluate("""() => __TAURI_INTERNALS__.invoke('desktop_pins',{action:'displays'})""")
                    assert displays
                    # Match only the collapsed handle of this isolated process.
                    user = ctypes.WinDLL("user32", use_last_error=True)
                    user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
                    user.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
                    user.GetDpiForWindow.argtypes = user.IsWindowVisible.argtypes = [wintypes.HWND]
                    user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
                    user.SetThreadDpiAwarenessContext.argtypes = [wintypes.HANDLE]
                    user.SetThreadDpiAwarenessContext.restype = wintypes.HANDLE

                    def tab_bounds(d, horizontal):
                        found = []
                        @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
                        def match(hwnd, _):
                            pid = wintypes.DWORD()
                            user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
                            if pid.value != running.pid or not user.IsWindowVisible(hwnd):
                                return True
                            title = ctypes.create_unicode_buffer(100)
                            user.GetWindowTextW(hwnd, title, 100)
                            if title.value != "图个明白 · 钉到桌面":
                                return True
                            r = wintypes.RECT()
                            user.GetWindowRect(hwnd, ctypes.byref(r))
                            w, h = (88, 38) if horizontal else (38, 88)
                            dpi = user.GetDpiForWindow(hwnd)
                            if ((w*dpi+48)//96, (h*dpi+48)//96) == (r.right-r.left,r.bottom-r.top):
                                inside = (d["x"] <= r.left < r.right <= d["x"]+d["width"] and
                                          d["y"] <= r.top < r.bottom <= d["y"]+d["height"])
                                found.append((hwnd, r.left, r.top) if inside else None)
                            return True
                        before = user.SetThreadDpiAwarenessContext(-4)
                        try:
                            user.EnumWindows(match, 0)
                        finally:
                            if before:
                                user.SetThreadDpiAwarenessContext(before)
                        return found[0] if len(found) == 1 else None

                    def saved_pins():
                        data = json.loads(settings_file.with_name("desktop-pins.json").read_text(encoding="utf-8"))
                        return data["\\\\?\\" + str(first.resolve())]

                    # The handle can become a second floating pin. Follow its
                    # identity across mode changes instead of matching by mode.
                    edge_id = next(p["id"] for p in saved_pins() if p["mode"] == "edge")

                    def saved_edge():
                        return next(p for p in saved_pins() if p["id"] == edge_id)

                    # Only the test WebView receives these pointer events.
                    # Moving beyond the short window exercises pointer capture.
                    tab = edge.locator("#tab")
                    saved = saved_edge()
                    display = next(d for d in displays if d["id"] == saved["display"])
                    assert saved["side"] == "right" and saved["collapsed"]
                    initial = wait_for(lambda: tab_bounds(display, False))

                    def moved_tab():
                        bounds = tab_bounds(display, False)
                        if bounds and bounds[:2] == initial[:2] and bounds[2] > initial[2] + 5:
                            return bounds

                    def lose_capture(control):
                        control.evaluate("""element => element.addEventListener('pointermove',
                            e => element.releasePointerCapture(e.pointerId), {once: true})""")
                        edge.mouse.move(-5, -5)

                    for end in ("escape", "lost-capture", "drop"):
                        tab.hover()
                        box = tab.bounding_box()
                        x = box["x"] + box["width"] / 2
                        y = box["y"] + box["height"] / 2
                        edge.mouse.move(x, y)
                        edge.mouse.down()
                        try:
                            # Client coordinates move with the HWND. Use one
                            # motion so the preview doesn't amplify the delta.
                            edge.mouse.move(x, y + 60)
                            if end != "drop":
                                wait_for(moved_tab)
                                assert saved_edge() == saved
                                if end == "escape":
                                    edge.keyboard.press("Escape")
                                else:
                                    lose_capture(tab)
                        finally:
                            edge.mouse.up()
                        if end != "drop":
                            wait_for(lambda: tab_bounds(display, False) == initial)
                            assert saved_edge() == saved
                        else:
                            moved = wait_for(lambda: (p := saved_edge()).get("anchor") and p)
                            after = wait_for(moved_tab)
                            assert moved["display"] == display["id"] and moved["side"] == "right"
                            assert moved["collapsed"] and moved["y"] != saved["y"], (saved, moved)
                            half = ((88 * user.GetDpiForWindow(after[0]) + 48) // 96) // 2
                            assert moved["anchor"][1] == after[2] + half, (moved, after)
                        expect(tab).to_be_visible()
                        assert not edge.locator("#sheet img").get_attribute("src")

                    tab.click()
                    expect(edge.locator("#sheet")).to_be_visible()
                    hover_pin_actions(edge, collapsible=True)
                    edge.locator("#pin-collapse").click()
                    expect(tab).to_be_visible()
                    wait_for(lambda: tab_bounds(display, False) == after)
                    assert saved_edge()["anchor"] == moved["anchor"]
                    assert not edge.locator("#sheet img").get_attribute("src")

                    # Exercise real HWND transfers via pointer capture, including
                    # displays with negative desktop origins, before using menus.
                    previous = after
                    for i, d in enumerate(sorted(displays, key=lambda item: item["x"])):
                        side = "top" if i % 2 == 0 else "bottom"
                        x = d["x"] + d["width"] // 2
                        y = d["y"] + (12 if side == "top" else d["height"] - 12)
                        dpi = user.GetDpiForWindow(previous[0])
                        tab.hover()
                        edge.mouse.down()
                        try:
                            edge.mouse.move((x - previous[1]) * 96 / dpi, (y - previous[2]) * 96 / dpi)
                            expect(tab).to_have_attribute("data-side", side)
                            preview = wait_for(lambda: tab_bounds(d, True))
                            assert saved_edge() == moved
                            # After the preview the same pointer is now inside
                            # the new HWND. Release there without a second jump.
                            edge.mouse.move(*edge.evaluate("[innerWidth/2,innerHeight/2]"))
                        finally:
                            edge.mouse.up()
                        moved = wait_for(lambda: (p := saved_edge())["display"] == d["id"]
                                         and p["side"] == side and p["collapsed"] and p)
                        previous = wait_for(lambda: tab_bounds(d, True))
                        assert previous[0] == preview[0] == after[0]
                        assert abs(moved["anchor"][0] - x) <= 3, (d, moved, previous)
                        expect(tab).to_be_visible()
                    for i, side in enumerate(("left","top","right","bottom")):
                        d = displays[i%len(displays)]
                        edge.locator("#tab").click(button="right")
                        screen = edge.locator("#edge-screen")
                        expect(screen.locator("option")).to_have_count(len(displays))
                        screen.select_option(d["id"])
                        edge.wait_for_function("""id=>document.querySelector('#edge-screen').value===id""",arg=d["id"])
                        edge.locator("#edge-side").select_option(side)
                        expect(edge.locator("#tab")).to_have_attribute("data-side",side)
                        edge.locator("#fold").click()
                        expect(edge.locator("#tab")).to_be_visible()
                        wait_for(lambda: tab_bounds(d,side in ("top","bottom")))
                        placed = saved_edge()
                        assert placed["display"] == d["id"] and placed["side"] == side
                        if d["id"] != display["id"]:
                            assert placed.get("anchor") is None, placed
                    # Pull the last bottom handle into the work area, move the
                    # floating window freely, then snap to another display if present.
                    hwnd = after[0]
                    user.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
                    areas = monitor_work_areas()

                    def work_area(screen):
                        return next((x, y, w, h) for x, y, w, h in areas
                                    if screen["x"] <= x < x + w <= screen["x"] + screen["width"]
                                    and screen["y"] <= y < y + h <= screen["y"] + screen["height"])

                    def pin_rect():
                        before = user.SetThreadDpiAwarenessContext(-4)
                        try:
                            r = wintypes.RECT()
                            assert user.GetWindowRect(hwnd, ctypes.byref(r))
                            return r.left, r.top, r.right - r.left, r.bottom - r.top
                        finally:
                            if before:
                                user.SetThreadDpiAwarenessContext(before)

                    def move_pointer(point):
                        # CDP accepts WebView-local CSS pixels. Rebase on each
                        # preview so mouse-up stays at the same desktop point.
                        x, y, _, _ = pin_rect()
                        dpi = user.GetDpiForWindow(hwnd)
                        edge.wait_for_function("dpi => Math.abs(devicePixelRatio * 96 - dpi) < 1", arg=dpi)
                        edge.mouse.move((point[0] - x) * 96 / dpi, (point[1] - y) * 96 / dpi)

                    area = edge.locator("#area")
                    grip = edge.locator("#pin-grip")

                    def drag_window(point, *, handle=False, snap=False, cancel=None):
                        original, record = pin_rect(), saved_edge()
                        dpi = user.GetDpiForWindow(hwnd)
                        control = tab if handle else grip
                        if not handle:
                            hover_pin_actions(edge)
                        control.hover()
                        edge.mouse.down()
                        try:
                            move_pointer(point)
                            if handle:
                                expect(tab).to_have_class(re.compile(r"\bfloating\b"))
                            elif snap:
                                expect(area).to_have_attribute("data-snap", "top")
                            preview = wait_for(lambda: (r := pin_rect()) != original and min(r[2:]) >= 120 and r)
                            if user.GetDpiForWindow(hwnd) == dpi:
                                assert preview[2:] == (record["width"], record["height"]), (preview, record)
                            if not snap:
                                assert not area.get_attribute("data-snap")
                            assert saved_edge() == record, "Dragging a preview wrote the pin settings"
                            if cancel == "escape":
                                edge.keyboard.press("Escape")
                            elif cancel == "lost-capture":
                                # The whole drawing area holds capture for a grip drag.
                                lose_capture(tab if handle else area)
                            else:
                                move_pointer(point)
                        finally:
                            edge.mouse.up()
                        if cancel:
                            wait_for(lambda: pin_rect() == original)
                            assert saved_edge() == record
                            assert not area.get_attribute("data-snap")
                            expect(tab).not_to_have_class(re.compile(r"\bfloating\b"))

                    def check_floating(screen, previous=None):
                        def committed():
                            p = saved_edge()
                            if p["mode"] == "top" and p != previous and pin_rect() == tuple(
                                    p[k] for k in ("x", "y", "width", "height")):
                                return p

                        expect(edge.locator("#mode")).to_have_value("top")
                        expect(edge.locator("#pin-toggle")).to_have_attribute("aria-pressed", "true")
                        expect(tab).to_be_hidden()
                        current = wait_for(committed)
                        assert user.GetWindowLongW(hwnd, -20) & 8  # WS_EX_TOPMOST
                        assert not current["collapsed"] and not current.get("anchor") and not current.get("display")
                        left, top, width, height = work_area(screen)
                        x, y, w, h = pin_rect()
                        assert left <= x < x + w <= left + width and top <= y < y + h <= top + height
                        return current

                    origin = next(s for s in displays if s["id"] == placed["display"])
                    target = next((s for s in displays if s["id"] != origin["id"]), origin)
                    left, top, width, height = work_area(origin)
                    center = left + width // 2, top + height // 2
                    drag_window(center, handle=True, cancel="escape")
                    expect(tab).to_be_visible()
                    drag_window(center, handle=True)
                    floating = check_floating(origin)
                    left, top, width, height = work_area(target)
                    drag_window((left + width // 3, top + height // 3))
                    relocated = check_floating(target, floating)
                    assert (relocated["x"], relocated["y"]) != (floating["x"], floating["y"])

                    left, top, width, _ = work_area(origin)
                    near_top = left + width // 2, top + 12
                    for end in ("escape", "lost-capture"):
                        drag_window(near_top, snap=True, cancel=end)
                        assert check_floating(target) == relocated
                    drag_window(near_top, snap=True)
                    expect(tab).to_be_visible()
                    expect(tab).to_have_attribute("data-side", "top")
                    assert wait_for(lambda: tab_bounds(origin, True))[0] == hwnd
                    snapped = saved_edge()
                    assert snapped["mode"] == "edge" and snapped["collapsed"] and snapped["side"] == "top"
                    assert snapped["display"] == origin["id"] and abs(snapped["anchor"][0] - near_top[0]) <= 3
                    assert not visible_workbenches(running.pid)
                    print("Verified handle drag, free movement, snap, cancellation and collapse on",
                          len(displays), "display(s), all four sides.")

                def check_owner_topmost(owner, child, attached):
                    # Only inspect the owner revealed by F4. Use the page's
                    # title-bar control, never global mouse or focus changes.
                    hwnd, = visible_workbenches(running.pid)
                    user = ctypes.WinDLL("user32", use_last_error=True)
                    user.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
                    user.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]

                    def bounds():
                        rect = wintypes.RECT()
                        assert user.GetWindowRect(hwnd, ctypes.byref(rect))
                        return rect.left, rect.top, rect.right, rect.bottom

                    def topmost():
                        return bool(user.GetWindowLongW(hwnd, -20) & 8)  # WS_EX_TOPMOST

                    button = owner.locator("#desktop-always-on-top")
                    expect(button).to_have_attribute("aria-pressed", "false")
                    assert not topmost()
                    position = bounds()
                    mode = child.locator("#mode").input_value()
                    for enabled in (True, False):
                        toolbar_action(owner, "#desktop-always-on-top").click()
                        expect(button).to_have_attribute("aria-pressed", str(enabled).lower())
                        wait_for(lambda: topmost() == enabled)
                        assert visible_workbenches(running.pid) == {hwnd}
                        assert bounds() == position, "Pinning the editor must preserve its position and size"
                        assert child.locator("#mode").input_value() == mode
                        if attached:
                            assert attached(), "Pinning the editor detached its Explorer desktop child"

                def draw_from_pin(child, owner, attached=None):
                    # Send input only to this test WebView. No global input,
                    # desktop rearrangement or Show Desktop shortcut.
                    before = ink_count(owner)
                    image = child.locator("#sheet img")
                    old = image.get_attribute("src")
                    sheet = child.locator("#sheet").bounding_box()
                    x, y = sheet["x"] + sheet["width"] * .25, sheet["y"] + sheet["height"] * .25
                    child.keyboard.press("p")
                    child.mouse.move(x, y)
                    child.mouse.down()
                    child.mouse.move(x + sheet["width"] * .5, y + sheet["height"] * .4, steps=6)
                    child.mouse.up()
                    wait_for(lambda: ink_count(owner) == before + 1)
                    wait_for(lambda: image.get_attribute("src") != old)
                    child.keyboard.press("F4")
                    wait_for(lambda: visible_workbenches(running.pid))
                    check_owner_topmost(owner, child, attached)
                    drawn = image.get_attribute("src")
                    owner.locator("#canvas").press("Control+z")
                    wait_for(lambda: ink_count(owner) == before)
                    wait_for(lambda: image.get_attribute("src") != drawn)
                    owner.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
                    wait_for(lambda: not visible_workbenches(running.pid))
                    assert not child.is_closed() and not owner.is_closed()

                assert not login_entry()
                assert launch("--desktop-pins").wait(timeout=15) == 0
                running, context, main = cold()
                change(main, "pinStartAtLogin", True)
                assert login_entry() == f'"{gui}" --desktop-pins'
                change(main, "prewarm", True)
                change(main, "startAtLogin", True)
                assert login_entry() == f'"{gui}" --prewarm --desktop-pins'
                change(main, "pinStartAtLogin", False)
                assert login_entry() == f'"{gui}" --prewarm'
                change(main, "pinStartAtLogin", True)
                change(main, "prewarm", False)
                assert login_entry() == f'"{gui}" --desktop-pins'
                close(main)
                assert running.wait(timeout=15) == 0

                records(work / "missing.mgcanvas")
                assert launch("--desktop-pins").wait(timeout=15) == 0
                records(first)
                running, context, main = cold("--desktop-pins")
                title(main, "工程甲")
                children = pins()
                assert not visible_workbenches(running.pid)
                edge = children["edge"]
                edge.locator("#tab").click()
                wait_for(lambda: edge.evaluate("document.querySelector('#sheet img')?.naturalWidth > 0"))
                edge.keyboard.press("Escape")
                expect(edge.locator("#tab")).to_be_visible()
                assert not edge.locator("#sheet img").get_attribute("src")
                check_edge_screens(edge, main)
                draw_from_pin(children["top"], main)
                assert launch("--desktop-pins").wait(timeout=15) == 0
                assert not visible_workbenches(running.pid)
                # A shortcut must create an independent untitled editor even
                # when every existing workbench is hidden for desktop pins.
                with context.expect_page(timeout=8000) as opened:
                    assert launch().wait(timeout=15) == 0
                blank = opened.value
                title(blank, "未命名")
                wait_for(lambda: len(visible_workbenches(running.pid)) == 1)
                assert blank.evaluate("""async () => (await mgCanvasTools.callTool("canvas_read",
                    {detail:"full"})).structuredContent.objects.length""") == 0
                title(main, "工程甲")
                close(blank)
                wait_for(lambda: not visible_workbenches(running.pid))
                assert pins() == children
                # Opening the pinned file explicitly still brings back the
                # original editor. This also works for click-through pins.
                assert launch(first).wait(timeout=15) == 0
                wait_for(lambda: len(visible_workbenches(running.pid)) == 1)
                title(main, "工程甲")
                assert pins() == children
                print("Verified shortcut opens an empty window while the pinned file reuses its hidden editor.")
                change(main, "prewarm", True)
                change(main, "startAtLogin", True)
                tray_action(running.pid, "退出图个明白", "工作台使用中")
                assert running.wait(timeout=15) == 0

                records(first, second)
                running, context, main = cold("--prewarm", "--desktop-pins")
                title(main, "工程甲")
                children = pins(2)
                other, = [p for p in context.pages if p != main and p not in children.values()]
                title(other, "工程乙")
                assert not visible_workbenches(running.pid)
                attached = verify_desktop_pin_host(running.pid, children["desk"])
                toggle_pin(children["desk"], attached)
                draw_from_pin(children["desk"], other, attached)
                assert not ink_count(main)
                pins(2)
                # Removing the last pin reveals its owner and leaves the
                # other board's two pins running and restorable.
                desk = children["desk"]
                hover_pin_actions(desk)
                with desk.expect_event("close"):
                    desk.locator("#pin-close").click()
                wait_for(lambda: len(visible_workbenches(running.pid)) == 1)
                assert not other.is_closed() and not main.is_closed()
                assert not children["top"].is_closed() and not children["edge"].is_closed()
                saved = json.loads(settings_file.with_name("desktop-pins.json").read_text(encoding="utf-8"))
                assert list(saved) == ["\\\\?\\" + str(first.resolve())], saved
                assert sorted(p["mode"] for p in next(iter(saved.values()))) == ["edge", "top"]
                change(main, "pinStartAtLogin", False)
                tray_action(running.pid, "退出图个明白", "工作台使用中")
                assert running.wait(timeout=15) == 0

                running, context, main = cold("--prewarm")
                title(main, "未命名")
                assert not visible_workbenches(running.pid) and len(context.pages) == 1
                tray_action(running.pid, "退出图个明白", "后台就绪")
                assert running.wait(timeout=15) == 0
                assert launch("--desktop-pins").wait(timeout=15) == 0
                print("Verified isolated login, missing files, duplicate launches, two hidden boards, three pins,"
                      " hover, toggle, unpin, owner topmost on/off, pen input, undo, close-to-hide and tray quit.")
                return
            if placement_only:
                def geometry(page, restore=None):
                    return page.evaluate("""restore => window.__TAURI_INTERNALS__.invoke(
                        'desktop_placement', {check:false, restore})""", restore)

                def open_board(path):
                    process, _, page = start(pw, path)
                    wait_for(lambda: geometry(page)["key"])
                    # Binding precedes the per-file placement and the first
                    # visible frame. Do not race those with a native test move.
                    wait_for(lambda: visible_workbenches(process.pid))
                    return process, page

                def finish(process, page):
                    close(page)
                    assert process.wait(timeout=15) == 0

                def choose(page, label, value):
                    panel = page.locator("#quick-settings")
                    toolbar_action(page).click()
                    panel.locator("[data-group=boardView] .settings-disclosure").click()
                    panel.get_by_label(label, exact=True).select_option(value)
                    page.keyboard.press("Escape")

                def zoom_in(page):
                    page.locator("#zoom-reset").evaluate("button => button.click()")
                    expect(page.locator("#zoom-read")).to_have_text("100%")
                    page.locator("#zoom-in").evaluate("button => button.click()")
                    expect(page.locator("#zoom-read")).to_have_text("125%")

                original = first.read_bytes()
                running, main = open_board(first)
                choose(main, "画布位置与缩放", "file")
                finish(running, main)
                assert first.read_bytes() == original, "Opening alone converted an untouched board"

                running, main = open_board(first)
                file_command(main, "desktop-save-as")
                dismiss_file_dialog(running.pid, "选择工程文件的保存位置")
                # Wait for the picker result before closing. Its cancellation
                # must not mark the original (unmoved) view as an edit.
                expect(main.locator("#status")).to_contain_text("已取消选择保存位置")
                finish(running, main)
                assert first.read_bytes() == original, "Cancelled Save As rewrote the original board"

                running, main = open_board(first)
                choose(main, "画布位置与缩放", "local")
                choose(main, "窗口大小", "local")
                geometry(main, dict(x=-99999, y=99999, width=865, height=602, maximized=False))
                saved = wait_for(lambda: (b := geometry(main)["bounds"])["x"] != -99999 and b["width"] == 865 and b)
                zoom_in(main)
                finish(running, main)
                assert first.read_bytes() == original, "Local view navigation changed the file"

                running, main = open_board(second)
                geometry(main, dict(x=40, y=50, width=920, height=650, maximized=False))
                shared = wait_for(lambda: (b := geometry(main)["bounds"])["width"] == 920 and b)
                finish(running, main)

                running, main = open_board(first)
                expect(main.locator("#zoom-read")).to_have_text("125%")
                restored = geometry(main)["bounds"]
                assert restored == dict(saved, x=shared["x"], y=shared["y"]), (restored, saved, shared)
                choose(main, "画布位置与缩放", "file")
                main.locator("#zoom-reset").evaluate("button => button.click()")
                expect(main.locator("#zoom-read")).to_have_text("100%")
                finish(running, main)
                with ZipFile(first) as archive:
                    manifest = json.loads(archive.read("board.json"))
                    assert manifest["view"]["zoom"] == 1
                    assert "windowSize" not in manifest and "windowPosition" not in manifest

                # Change modes in a different window. Reopening the first board must
                # use its newly saved file view, not its older 125% local record.
                running, main = open_board(second)
                choose(main, "画布位置与缩放", "local")
                # Let Playwright attach to WebView2 before waiting on the forwarding process.
                with main.context.expect_page() as opened:
                    client = launch(first)
                other = opened.value
                expect(other.locator("#canvas")).to_be_visible()
                wait_for(lambda: geometry(other)["key"])
                assert client.wait(timeout=20) == 0
                expect(other.locator("#zoom-read")).to_have_text("100%")
                assert geometry(other)["key"] != geometry(main)["key"]
                assert geometry(other)["bounds"]["width"] == saved["width"]
                assert geometry(main)["bounds"]["width"] == shared["width"]
                choose(other, "窗口位置", "local")
                toolbar_action(main).click()
                main.locator("#quick-settings [data-group=boardView] .settings-disclosure").click()
                expect(main.locator("#quick-settings").get_by_label("窗口位置", exact=True)).to_have_value("local")
                main.keyboard.press("Escape")
                close(other)
                finish(running, main)
                running, main = open_board(second)
                verify_display_restore(running.pid, main, geometry)
                main.evaluate("""window.__TAURI_INTERNALS__.invoke('desktop_project_settings',
                    {change:{key:'openMode',value:'reuseWindow'}})""")
                geometry(main, dict(x=90, y=100, width=850, height=620, maximized=False))
                normal = wait_for(lambda: (b := geometry(main)["bounds"])["width"] == 850 and b)
                key = geometry(main)["key"]
                assert launch(first).wait(timeout=20) == 0
                assert geometry(main)["key"] != key
                main.locator("#canvas").press("F11")
                expect(main.locator("#fullscreen")).to_have_attribute("aria-pressed", "true")
                wait_for(lambda: geometry(main)["bounds"] is None)
                fullscreen = main.evaluate("[innerWidth, innerHeight]")
                hwnd, = visible_workbenches(running.pid)
                user = ctypes.WinDLL("user32")
                user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
                for _ in range(4):
                    assert user.PostMessageW(hwnd, 0x007E, 32, 0)
                main.wait_for_timeout(250)
                assert main.evaluate("[innerWidth, innerHeight]") == fullscreen
                assert launch(second).wait(timeout=20) == 0
                assert geometry(main) == {"bounds": None, "key": key}
                assert main.evaluate("[innerWidth, innerHeight]") == fullscreen
                main.locator("#canvas").press("F11")
                expect(main.locator("#fullscreen")).to_have_attribute("aria-pressed", "false")
                wait_for(lambda: geometry(main)["bounds"] == normal)
                main.wait_for_timeout(750)
                assert geometry(main)["bounds"] == normal
                main.locator("#canvas").press("F11")
                expect(main.locator("#fullscreen")).to_have_attribute("aria-pressed", "true")
                wait_for(lambda: geometry(main)["bounds"] is None)
                finish(running, main)

                running, main = open_board(second)
                assert geometry(main)["bounds"] == normal
                choose(main, "画布位置与缩放", "file")
                zoom_in(main)
                # Hold a reader across the first close. The next close must
                # retry the view write when the sharing violation is resolved.
                failed = main.locator("#desktop-close-failed")
                with second.open("rb"):
                    main.evaluate("window.dispatchEvent(new Event('mgcanvas-close-request'))")
                    expect(failed).to_be_visible()
                    failed.get_by_role("button", name="取消").click()
                    expect(failed).not_to_be_visible()
                finish(running, main)
                with ZipFile(second) as archive:
                    assert json.loads(archive.read("board.json"))["view"]["zoom"] == 1.25
                running, main = open_board(third)
                target = verify_monitor_placement(running.pid, main, geometry)
                stored_key = "mgcanvas.restore.v1." + geometry(main)["key"]
                finish(running, main)

                # Mimic a later close with only the laptop display attached
                # in the isolated WebView profile. On reconnect the exact
                # layout must beat this more recent fallback on a cold start.
                running, main = open_board(first)
                main.evaluate("""([key, target]) => {
                    const record = JSON.parse(localStorage.getItem(key));
                    const active = record.layouts[target.layout];
                    if (active.windowSize.scale !== target.scale ||
                        active.windowPosition.display.id !== target.display.id)
                        throw new Error("monitor or size DPI was not persisted");
                    record.windowSize = {width: 520, height: 480, maximized: false, scale: 1};
                    record.windowPosition = {x: 0, y: 0};
                    record.layouts["0".repeat(64)] = {
                        windowSize: record.windowSize, windowPosition: record.windowPosition
                    };
                    localStorage.setItem(key, JSON.stringify(record));
                }""", [stored_key, target])
                finish(running, main)
                running, main = open_board(third)
                wait_for(lambda: geometry(main)["bounds"] == target)
                finish(running, main)
                # Start without an explicit path. An unreadable last board must still
                # offer its intact sidecar as a copy, never bind or overwrite the original.
                last = project("last", "上次使用", "windows-last")
                running, main = open_board(last)
                main.evaluate("""window.__TAURI_INTERNALS__.invoke('desktop_project_settings',
                    {change:{key:'startup',value:'lastProject'}})""")
                geometry(main, dict(x=81, y=91, width=840, height=610, maximized=False))
                placed = geometry(main)["bounds"]
                finish(running, main)
                assert saved_project().samefile(last)
                rescue = write_recovery(last, "仅存的草稿")
                previous = rescue.read_bytes()
                last.write_bytes(b"{}")
                for missing in (False, True):
                    if missing:
                        last.unlink()
                    running, _, main = start(pw)
                    dialog = main.locator("#desktop-project-recovery")
                    expect(dialog).to_be_visible()
                    wait_for(lambda: visible_workbenches(running.pid))
                    assert geometry(main) == {"key": None, "bounds": placed}
                    expect(dialog.get_by_role("button", name="打开原工程")).to_be_hidden()
                    expect(dialog.get_by_role("button", name="恢复为副本")).to_be_visible()
                    expect(main.locator("#empty-board-hint")).to_be_hidden()
                    dialog.get_by_role("button", name="取消").click()
                    expect(dialog).not_to_be_visible()
                    expect(main.locator("#empty-board-hint")).to_be_visible()
                    finish(running, main)
                    assert rescue.read_bytes() == previous
                    assert not last.exists() if missing else last.read_bytes() == b"{}"
                rescue.unlink()
                running, _, main = start(pw)
                wait_for(lambda: visible_workbenches(running.pid))
                assert geometry(main)["key"] is None
                expect(main.locator("#desktop-project-recovery")).not_to_be_visible()
                finish(running, main)
                print("Verified independent placement, fullscreen reuse, display changes, saves and last-project recovery.")
                return

            if persistence_only:
                running, _, main = start(pw, first)
                title(main, "工程甲")
                professional_mode(main)
                verify_external_sync(main, first)
                assert first.read_bytes().startswith(b"PK\x03\x04")
                close(main)
                assert running.wait(timeout=15) == 0
                running, _, main = start(pw, third)
                title(main, "工程丙")
                verify_deleted_close(main, third, running.pid, env)
                assert running.wait(timeout=15) == 0

                # Exercise the actual native binary transfers at the large-project size.
                entry = "assets/qa-large-file.bin"
                original_bytes = b"\xa5" * (45 * 1024 * 1024)
                replacement = first.with_suffix(".tmp")
                with ZipFile(first) as archive, ZipFile(replacement, "w") as zipped:
                    manifest = json.loads(archive.read("board.json"))
                    doc = manifest["document"]
                    doc["assets"]["qa-large-file"] = {"id": "qa-large-file", "mime": "application/octet-stream", "byteLength": len(original_bytes)}
                    doc["objects"]["qa-large-attachment"] = {"id": "qa-large-attachment", "kind": "attachment",
                        "assetId": "qa-large-file", "name": "qa-large-file.bin", "at": {"x": 0, "y": 0},
                        "width": 220, "height": 56, "rotation": 0}
                    doc["order"].append("qa-large-attachment")
                    for name in archive.namelist():
                        if name != "board.json":
                            zipped.writestr(name, archive.read(name))
                    zipped.writestr(entry, original_bytes)
                    zipped.writestr("board.json", json.dumps(manifest, ensure_ascii=False), ZIP_DEFLATED)
                replacement.replace(first)

                running, _, main = start(pw, first)
                title(main, "工程甲")
                sidecar = desktop_recovery_path(env, first)
                file_id = first.stat().st_ino

                def edit_and_checkpoint(label):
                    state = command("read")
                    assert state["board"]["id"] == "windows-a"
                    edit = command("call", "canvas_edit", "--stdin", data={"baseRevision": state["revision"],
                        "operationId": f"checkpoint-{uuid.uuid4()}", "operations": [
                            {"op": "update", "id": "flow-submit", "fields": {"label": label}}]})
                    assert edit["ok"], edit
                    expect(main.locator("#status")).to_contain_text("已自动保存", timeout=20000)
                    with sidecar.open("rb") as checkpoint:
                        assert checkpoint.read(21) == b"MG-CANVAS-RECOVERY/3\n"

                for saved, manual in [("复用二进制检查点保存", True), ("空闲后写回大附件工程", False)]:
                    edit_and_checkpoint(saved)
                    if manual:
                        main.locator("#canvas").press("Control+s")
                    wait_for(lambda: not sidecar.exists())
                    assert first.stat().st_ino != file_id, "Expected atomic replacement of the project"
                    file_id = first.stat().st_ino
                    assert not first.with_suffix(".mgcanvas-history").exists()
                    assert not first.with_suffix(".mgcanvas-recovery").exists()
                    with ZipFile(first) as zipped:
                        actual = json.loads(zipped.read("board.json"))
                        assert actual["document"]["objects"]["flow-submit"]["label"] == saved
                        assert zipped.read(entry) == original_bytes

                # A removed ZIP no longer has a prefix for incremental writes.
                first.unlink()
                deleted = main.locator("#desktop-project-deleted")
                deleted.get_by_role("button", name="继续编辑").click()
                main.locator("#canvas").press("Control+s")
                wait_for(first.exists)
                expect(main.locator("#status")).to_contain_text("已保存到工程文件", timeout=20000)
                with ZipFile(first) as zipped:
                    assert zipped.read(entry) == original_bytes
                file_id = first.stat().st_ino

                edit_and_checkpoint("二进制检查点")
                checkpoint_size = sidecar.stat().st_size
                changed = "二进制检查点追加"
                edit_and_checkpoint(changed)
                assert 0 < sidecar.stat().st_size - checkpoint_size < 32 * 1024
                running.kill()
                running.wait(timeout=15)

                # WebView2 can retain the old profile and its debug port briefly after the host is killed.
                webview_data = work / "webview-after-crash"
                running, _, main = start(pw, first)
                dialog = main.locator("#desktop-project-recovery")
                dialog.get_by_role("button", name="恢复编辑").click()
                title(main, "工程甲")
                restored = main.evaluate("""async () => (await mgCanvasTools.callTool('canvas_read',
                    {ids:['flow-submit']})).structuredContent.objects[0].label""")
                assert restored == changed

                state = command("read")
                removed = command("call", "canvas_edit", "--stdin", data={"baseRevision": state["revision"],
                    "operationId": f"remove-{uuid.uuid4()}", "operations": [{"op": "remove", "id": "qa-large-attachment"}]})
                assert removed["ok"], removed
                main.locator("#canvas").press("Control+s")
                wait_for(lambda: first.stat().st_ino != file_id and not sidecar.exists())
                with ZipFile(first) as zipped:
                    assert entry not in zipped.namelist()
                first.unlink()
                with main.expect_event("close", timeout=5000):
                    main.locator("#desktop-project-deleted").get_by_role("button", name="关闭工程").click()
                assert running.wait(timeout=15) == 0 and not first.exists()
                print("Verified an atomic 45 MiB ZIP save, incremental autosave recovery and full save after asset removal.")
                return
            running, context, main = start(pw)
            title(main, "未命名")
            professional_mode(main)
            initial = settings(main)
            initial.get_by_role("button", name="工程与启动").click()
            expect(initial.locator("#desktop-open-mode")).to_have_value("newWindow")
            expect(initial.locator("#desktop-startup")).to_have_value("blank")
            expect(initial.locator("#desktop-prewarm")).to_have_attribute("aria-checked", "false")
            expect(initial.locator("#desktop-start-login")).to_be_disabled()
            assert not tray_windows(running.pid)
            initial.get_by_role("button", name="关闭设置").click()

            file_command(main, "open-project")
            dismiss_file_dialog(running.pid, "打开工程 · Open Map It Out project")
            with context.expect_page() as opened:
                client = launch(first)
            a = opened.value
            title(a, "工程甲")
            assert client.wait(timeout=20) == 0
            wait_for(lambda: len(visible_workbenches(running.pid)) == 2)
            title(main, "未命名")
            verify_external_sync(a, first)
            write_recovery(second, "乙的恢复内容")
            with context.expect_page() as opened, ThreadPoolExecutor(max_workers=2) as clients:
                clients_open = [clients.submit(command, "open", path) for path in (second, second_spelling)]
                b = opened.value
                dialog = b.locator("#desktop-project-recovery")
                expect(dialog).to_be_visible()
                wait_for(lambda: len(visible_workbenches(running.pid)) == 3)
                dialog.get_by_role("button", name="打开原工程").click()
                replies = [client.result() for client in clients_open]
                assert all(reply["ok"] for reply in replies), replies
            title(b, "工程乙")
            assert len(context.pages) == 3

            state = command("read")
            assert state["board"]["id"] == "windows-b", state
            changed = "复用窗口前的修改"
            edit = command("call", "canvas_edit", "--stdin", data={"baseRevision": state["revision"],
                "operationId": "window-switch", "operations": [
                    {"op": "update", "id": "flow-submit", "fields": {"label": changed}}]})
            assert edit["ok"], edit
            debug_settings = settings(b)
            debug_settings.locator("[data-settings-page=interaction]").click()
            debug_settings.get_by_role("switch", name="帧率调试").click()
            debug_settings.get_by_role("button", name="关闭设置").click()
            b.locator("#canvas").press("t")
            b.locator("#canvas").click(position={"x": 180, "y": 220})
            draft = b.locator("textarea.card-input")
            draft.fill("继续编辑的草稿")
            before = command("read")
            restored = minimize_active(running.pid)
            frame_state = b.locator("#frame-meter-state")
            expect(frame_state).to_have_text("后台暂停")
            assert command("open", alias)["ok"]
            wait_for(restored)
            expect(frame_state).not_to_have_text("后台暂停")
            expect(draft).to_have_value("继续编辑的草稿")
            after = command("read")
            assert after["revision"] == before["revision"] and after["selection"] == before["selection"]
            assert len(context.pages) == 3

            draft.press("Control+o")
            dismiss_file_dialog(running.pid, "打开工程 · Open Map It Out project")
            expect(draft).to_have_value("继续编辑的草稿")
            assert len(context.pages) == 3
            assert launch(different_spelling).wait(timeout=20) == 0
            assert command("read")["board"]["id"] == "windows-a"
            title(a, "工程甲")

            a_settings, b_settings = settings(a), settings(b)
            for dialog in (a_settings, b_settings):
                dialog.get_by_role("button", name="工程与启动").click()
            b_settings.locator("#desktop-open-mode").select_option("reuseWindow")
            expect(a_settings.locator("#desktop-open-mode")).to_have_value("reuseWindow")
            b_settings.locator("#desktop-startup").select_option("lastProject")
            expect(a_settings.locator("#desktop-startup")).to_have_value("lastProject")
            for dialog in (a_settings, b_settings):
                dialog.get_by_role("button", name="关闭设置").click()

            assert command("open", second)["ok"]
            b.locator("#canvas").press("t")
            b.locator("#paper-transparent").click()
            b.locator("#canvas").click(position={"x": 240, "y": 250})
            draft.fill("切换前正在编辑")
            sidecar = write_recovery(third, "丙的恢复内容")
            with ThreadPoolExecutor(max_workers=1) as client:
                pending = client.submit(command, "open", third)
                dialog = b.locator("#desktop-project-recovery")
                expect(dialog).to_be_visible()
                dialog.get_by_role("button", name="取消").click()
                assert pending.result()["code"] == "CANCELLED"
            title(b, "工程乙")
            expect(draft).to_have_value("切换前正在编辑")
            assert project_payload(second.read_bytes())["document"]["objects"]["flow-submit"]["label"] != changed
            sidecar.unlink()

            assert command("open", third)["ok"]
            title(b, "工程丙")
            saved = project_payload(second.read_bytes())["document"]["objects"]
            assert saved["flow-submit"]["label"] == changed, saved["flow-submit"]
            assert any(item.get("label") == "切换前正在编辑" and item.get("fill") == "transparent" for item in saved.values())
            assert command("open", broken)["code"] == "INVALID"
            title(b, "工程丙")
            assert len(context.pages) == 3
            assert command("open", first)["ok"]
            assert command("read")["board"]["id"] == "windows-a"
            assert command("open", third)["ok"]
            assert command("read")["board"]["id"] == "windows-c"

            close(main)
            close(a)
            assert command("open", third)["ok"]
            before = saved_project()
            started = perf_counter()
            close_last_window(running, b)
            elapsed = (perf_counter() - started) * 1000
            saved = saved_project()

            running, context, main = start(pw)
            title(main, "工程丙")
            assert saved.samefile(third)
            print(f"Normal close to process exit {elapsed:.1f} ms. Recent path {before.parent.name} to {saved.parent.name}.")

            # A regular Windows reader prevents replacement until its handle is closed.
            with settings_file.open("rb"):
                assert command("open", second)["ok"]
                title(main, "工程乙")
                error = main.evaluate("""() => window.__TAURI_INTERNALS__.invoke('desktop_project_settings',
                    {change: {key: 'openMode', value: 'newWindow'}}).then(() => null, error => String(error))""")
                assert error and saved_project().samefile(third), error
            started = perf_counter()
            assert command("open", second)["ok"]
            wait_for(lambda: saved_project().samefile(second))
            print(f"Same-path focus after a rejected settings write persisted in {(perf_counter() - started) * 1000:.1f} ms.")

            with settings_file.open("rb"):
                assert command("open", third)["ok"]
                title(main, "工程丙")
                running.kill()
                assert running.wait(timeout=15) != 0
            assert saved_project().samefile(second)
            running, context, main = start(pw)
            title(main, "工程乙")
            print("Forced termination restored the last written path while the new path was blocked.")

            with context.expect_page() as opened:
                main.locator("#canvas").press("Control+n")
            title(opened.value, "未命名")
            close(opened.value)
            before = saved_project()
            started = perf_counter()
            assert command("open", third)["ok"]
            close_last_window(running, main)
            elapsed = (perf_counter() - started) * 1000
            saved = saved_project()
            running, _, main = start(pw)
            title(main, "工程丙")
            assert before.samefile(second) and saved.samefile(third)
            print(f"Immediate reuse and close in {elapsed:.1f} ms. Recent path {before.parent.name} to {saved.parent.name}.")
            close_last_window(running, main)

            running, _, main = start(pw, first)
            title(main, "工程甲")
            dialog = settings(main)
            dialog.get_by_role("button", name="工程与启动").click()
            expect(dialog.locator("#desktop-open-mode")).to_have_value("reuseWindow")
            dialog.locator("#desktop-startup").select_option("blank")
            wait_for_preference(main, "startup", "blank")
            dialog.get_by_role("button", name="关闭设置").click()
            close(main)
            assert running.wait(timeout=15) == 0

            running, _, main = start(pw)
            title(main, "未命名")
            dialog = settings(main)
            dialog.get_by_role("button", name="工程与启动").click()
            dialog.locator("#desktop-startup").select_option("lastProject")
            wait_for_preference(main, "startup", "lastProject")
            dialog.get_by_role("button", name="关闭设置").click()
            close(main)
            assert running.wait(timeout=15) == 0
            first.unlink()

            running, context, main = start(pw)
            title(main, "未命名")
            assert command("read")["board"]["id"].startswith("board-")
            assert len(context.pages) == 1

            # Only the last accepted close can leave a new, unbound standby window.
            dialog = settings(main)
            dialog.get_by_role("button", name="工程与启动").click()
            dialog.locator("#desktop-prewarm").click()
            wait_for_preference(main, "prewarm", True)
            expect(dialog.locator("#desktop-prewarm-hint")).to_contain_text("托盘图标已启用")
            tray = tray_windows(running.pid)
            assert len(tray) == 1
            expect(dialog.locator("#desktop-start-login")).to_be_enabled()
            assert not login_entry()
            dialog.locator("#desktop-start-login").click()
            wait_for_preference(main, "startAtLogin", True)
            assert login_entry() == f'"{gui}" --prewarm'
            with settings_file.open("rb"):
                # A failed settings write must leave both tray and login intact.
                dialog.locator("#desktop-prewarm").click()
                expect(dialog.locator("#desktop-settings-status")).to_contain_text("无法保存设置")
                assert login_entry() and tray_windows(running.pid) == tray
            assert launch("--prewarm").wait(timeout=12) == 0
            assert len(context.pages) == 1
            # Keep the original settings page mounted to observe live changes.
            with context.expect_page() as opened:
                client = launch()
            extra = opened.value
            title(extra, "未命名")
            assert client.wait(timeout=15) == 0
            wait_for_preference(extra, "startAtLogin", True)
            other = settings(extra)
            other.get_by_role("button", name="工程与启动").click()
            other.locator("#desktop-start-login").click()
            expect(other.locator("#desktop-start-login")).to_have_attribute("aria-checked", "false")
            assert not login_entry()
            expect(main.locator("#desktop-start-login")).to_have_attribute("aria-checked", "false")
            other.locator("#desktop-start-login").click()
            expect(main.locator("#desktop-start-login")).to_have_attribute("aria-checked", "true")
            dialog.get_by_role("button", name="关闭设置").click()
            other.get_by_role("button", name="关闭设置").click()
            assert tray_windows(running.pid) == tray
            close(extra)
            assert len(context.pages) == 1
            wait_for(lambda: len(workbench_windows(running.pid)) == 1)
            assert visible_workbenches(running.pid) == workbench_windows(running.pid)

            def park(page):
                with context.expect_page() as prepared:
                    close(page)
                standby = prepared.value
                title(standby, "未命名")
                wait_for(lambda: not visible_workbenches(running.pid))
                handles = workbench_windows(running.pid)
                assert len(handles) == 1
                assert tray_windows(running.pid) == tray
                assert command("read")["code"] == "NO_WINDOW"
                return standby, handles

            target = project("standby", "预热测试", "warm-project")
            for args in [(target,), ()]:
                main, handles = park(main)
                assert launch(*args).wait(timeout=15) == 0
                title(main, "预热测试")
                assert tray_windows(running.pid) == tray
                wait_for(lambda: visible_workbenches(running.pid) == handles)
                assert command("read")["board"]["id"] == "warm-project"
                if args:
                    main.locator("#zoom-reset").click()
                    main.locator("#zoom-in").click()
                expect(main.locator("#zoom-read")).to_have_text("125%")

            # Tray exit leaves preferences intact. Login stays hidden and
            # unbound even when "open last project" is configured.
            main, handles = park(main)
            tray_action(running.pid, "退出图个明白", "后台就绪")
            assert running.wait(timeout=12) == 0 and login_entry()
            running, context, main = start(pw, "--prewarm")
            title(main, "未命名")
            assert not visible_workbenches(running.pid)
            assert command("read")["code"] == "NO_WINDOW"
            assert launch("--prewarm").wait(timeout=12) == 0
            assert not visible_workbenches(running.pid) and len(context.pages) == 1
            print("Verified login stays hidden, duplicate login is inert and preferences sync across windows.")
            tray_action(running.pid, "left")
            wait_for(lambda: visible_workbenches(running.pid))
            title(main, "预热测试")
            assert command("read")["board"]["id"] == "warm-project"
            tray = tray_windows(running.pid)
            restored = minimize_active(running.pid)
            tray_action(running.pid, "打开图个明白", "工作台使用中")
            wait_for(restored)
            assert len(context.pages) == 1

            dialog = settings(main)
            dialog.get_by_role("button", name="工程与启动").click()
            dialog.locator("#desktop-startup").select_option("blank")
            wait_for_preference(main, "startup", "blank")
            dialog.get_by_role("button", name="关闭设置").click()
            main, handles = park(main)
            assert launch().wait(timeout=15) == 0
            wait_for(lambda: visible_workbenches(running.pid) == handles)
            assert command("read")["board"]["id"].startswith("board-")
            # The active untitled editor must be able to veto a multi-window quit.
            with context.expect_page() as opened:
                assert launch().wait(timeout=15) == 0
            extra = opened.value
            dialog = settings(extra)
            dialog.get_by_role("button", name="保存与恢复").click()
            dialog.locator("#close-choose-path").check()
            dialog.get_by_role("button", name="关闭设置").click()
            state = command("read")
            assert command("call", "canvas_edit", "--stdin", data={"baseRevision": state["revision"],
                "operationId": "before-tray-quit", "operations": [
                    {"op": "node", "id": "pending", "label": "退出时保留", "x": 0, "y": 0}]})["ok"]
            prompt = extra.locator("#desktop-close-unsaved")
            tray_action(running.pid, "退出图个明白", "工作台使用中")
            prompt.get_by_role("button", name="取消").click()
            wait_for(lambda: "board" in command("read"))
            assert len(visible_workbenches(running.pid)) == 2
            kept = command("call", "canvas_read", "--stdin", data={"ids": ["pending"]})
            assert kept["objects"][0]["label"] == "退出时保留", kept
            tray_action(running.pid, "退出图个明白", "工作台使用中")
            prompt.get_by_role("button", name="不保存", exact=True).click()
            assert running.wait(timeout=15) == 0 and login_entry()
            print("Verified tray quit cancellation keeps unsaved edits, and retry closes both windows.")

            # An open deletion question must not swallow the native tray request
            # or cause the deleted project to be recreated on close.
            running, context, main = start(pw)
            with context.expect_page() as opened:
                assert launch().wait(timeout=15) == 0
            extra = opened.value
            title(extra, "未命名")
            removed = project("tray-deleted", "删除后退出", "deleted-at-quit")
            assert command("open", removed)["ok"]
            title(extra, "删除后退出")
            state = command("read")
            assert command("call", "canvas_edit", "--stdin", data={"baseRevision": state["revision"],
                "operationId": "before-deleted-quit", "operations": [
                    {"op": "update", "id": "flow-submit", "fields": {"label": "待保存"}}]})["ok"]
            removed.unlink()
            expect(extra.locator("#desktop-project-deleted")).to_be_visible()
            tray_action(running.pid, "退出图个明白", "工作台使用中")
            failed = extra.locator("#desktop-close-failed")
            failed.get_by_role("button", name="取消").click()
            wait_for(lambda: "board" in command("read"))
            assert len(visible_workbenches(running.pid)) == 2 and not removed.exists()
            tray_action(running.pid, "退出图个明白", "工作台使用中")
            failed.get_by_role("button", name="不保存", exact=True).click()
            assert running.wait(timeout=15) == 0 and not removed.exists()
            print("Verified tray quit with a deleted project across two windows.")

            running, context, main = start(pw)
            tray = tray_windows(running.pid)
            assert len(tray) == 1
            main, handles = park(main)
            tray_action(running.pid, "关闭后台预热和开机预热", "后台就绪")
            assert running.wait(timeout=12) == 0 and not login_entry()
            assert launch("--prewarm").wait(timeout=12) == 0
            running, _, main = start(pw)
            dialog = settings(main)
            dialog.get_by_role("button", name="工程与启动").click()
            expect(dialog.locator("#desktop-start-login")).to_be_disabled()
            # A different executable's startup command must survive both
            # a refused registration and disabling residency from the tray.
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, login_key) as key:
                foreign = '"C:\\Other folder\\Other.exe" --prewarm'
                winreg.SetValueEx(key, "MapItOut", 0, winreg.REG_SZ, foreign)
                dialog.locator("#desktop-prewarm").click()
                dialog.locator("#desktop-start-login").click()
                expect(dialog.locator("#desktop-settings-status")).to_contain_text("其他位置")
                tray_action(running.pid, "关闭后台预热和开机预热", "工作台使用中")
                expect(dialog.locator("#desktop-prewarm")).to_have_attribute("aria-checked", "false")
                assert visible_workbenches(running.pid) and not tray_windows(running.pid)
                assert login_entry() == foreign
                winreg.DeleteValue(key, "MapItOut")
            dialog.locator("#desktop-prewarm").click()
            dialog.locator("#desktop-start-login").click()
            wait_for_preference(main, "startAtLogin", True)
            dialog.locator("#desktop-prewarm").click()
            expect(dialog.locator("#desktop-prewarm")).to_have_attribute("aria-checked", "false")
            wait_for(lambda: not tray_windows(running.pid))
            assert not login_entry()
            close(main)
            assert running.wait(timeout=15) == 0
            assert not json.loads(settings_file.read_bytes())["prewarm"]
        print("Verified Windows project routing, draft preservation, startup and optional prewarming.")
    finally:
        for process in reversed(processes):
            if process.poll() is None:
                process.kill()
                process.wait(timeout=15)
        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, login_key)
        except FileNotFoundError:
            pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path)
    parser.add_argument("--gui", required=True, type=Path)
    parser.add_argument("--persistence-only", action="store_true")
    parser.add_argument("--placement-only", action="store_true")
    parser.add_argument("--pin-login-only", action="store_true")
    parser.add_argument("--embed-only", action="store_true")
    args = parser.parse_args()
    if not (args.placement_only or args.pin_login_only or args.embed_only) and not args.cli:
        parser.error("--cli is required unless running --placement-only, --pin-login-only or --embed-only")
    with tempfile.TemporaryDirectory(prefix="mgcanvas-windows-test-", ignore_cleanup_errors=True) as directory:
        verify(args.cli and args.cli.resolve(strict=True), args.gui.resolve(strict=True), Path(directory),
               args.persistence_only, args.placement_only, args.pin_login_only, args.embed_only)
