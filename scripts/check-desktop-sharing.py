"""Run isolated collaboration checks in the installed Windows WebView2 workbench."""

import argparse
import ipaddress
import json
import os
from pathlib import Path
import select
import socket
import subprocess
import tempfile
import threading
import time
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch
import uuid
import winreg

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas"


def tool(page, name, **args):
    result = page.evaluate("""async ([name,args]) =>
        (await mgCanvasTools.callTool(name,args)).structuredContent""", [name, args])
    assert result["ok"], result
    return result


def read(page, key="flow-submit"):
    return tool(page, "canvas_read", ids=[key], detail="full")


def edit(page, label, key="flow-submit"):
    tool(page, "canvas_edit", baseRevision=read(page, key)["revision"], operationId=str(uuid.uuid4()),
         operations=[{"op": "update", "id": key, "fields": {"label": label}}])


def synced(pages, label, key="flow-submit"):
    for page in pages:
        page.wait_for_function("""async ([id,label]) => {
          const state=(await mgCanvasTools.callTool("canvas_read",{ids:[id]})).structuredContent;
          return state.ok && state.objects[0]?.label === label;
        }""", arg=[key, label], timeout=12000)


def count(pages, n):
    for page in pages:
        expect(page.locator("#desktop-share")).to_have_text(f"{n} 人在线" if n else "共享", timeout=12000)


def panel(page):
    if not page.locator("#desktop-share-panel").is_visible():
        page.locator("#desktop-share").click()


def stop(page):
    panel(page)
    page.locator("#share-stop").click()
    count([page], 0)


def add_member(host, first=False):
    panel(host)
    with host.context.expect_page(timeout=15000) as opened:
        host.locator("#share-add-local").click()
    guest = opened.value
    expect(guest.locator("#share-join")).to_be_visible(timeout=12000)
    expect(guest.locator(".share-addresses code")).to_have_text("127.0.0.1")
    name = guest.locator("#share-name")
    if first:
        expect(guest.locator("#share-join")).to_be_disabled()
        name.fill("小林")
        guest.get_by_role("button", name="设为默认名称").click()
    else:
        expect(name).to_have_value("小林")
        name.fill("小竹")
    guest.locator("#share-join").click()
    return guest


def launch(pw, gui, work, processes, name, arg=None):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    env = os.environ | {"MGCANVAS_INSTANCE": f"sharing-{uuid.uuid4()}", "TEMP": str(work), "TMP": str(work),
                        "WEBVIEW2_USER_DATA_FOLDER": str(work / name),
                        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": f"--remote-debugging-port={port}"}
    process = subprocess.Popen([gui] if arg is None else [gui, arg], cwd=work, env=env)
    processes.append(process)
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline and process.poll() is None:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.3):
                break
        except OSError:
            time.sleep(.1)
    else:
        raise AssertionError("The isolated workbench did not start")
    browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=20000)
    context = browser.contexts[0]
    page = context.pages[0] if context.pages else context.wait_for_event("page")
    expect(page.locator("#canvas")).to_be_visible(timeout=15000)
    return page, env


def shell_open(host, link, env):
    # The registered command runs in the test instance. Do not print or store the invitation.
    with patch.dict(os.environ, env):
        with host.context.expect_page(timeout=20000) as opened:
            os.startfile(link)
        return opened.value


def relay_to_window(ip, local_port):
    """Forward one connection from this same machine, like a TCP frp mapping."""
    ready = threading.Event()
    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    listener.bind((ip, 0))
    listener.listen(1)
    listener.settimeout(20)
    port = listener.getsockname()[1]

    def relay():
        with listener:
            remote, source = listener.accept()
        with remote:
            assert source[0] == ip
            with socket.create_connection(("127.0.0.1", local_port), timeout=5) as target:
                while True:
                    readable, _, _ = select.select([remote, target], [], [], 45)
                    if not readable:
                        return
                    for sender in readable:
                        try:
                            data = sender.recv(65536)
                            if not data:
                                return
                            (target if sender is remote else remote).sendall(data)
                            ready.set()
                        except OSError:
                            return
    threading.Thread(target=relay, daemon=True).start()
    return f"{ip}:{port}", ready


def node_center(page):
    page.bring_to_front()
    page.locator("#fit").click()
    state = read(page)
    node = state["objects"][0]["object"]
    view = state["viewport"]
    canvas = page.locator("#canvas").bounding_box()
    x = canvas["x"] + view["offset"]["x"] + (node["at"]["x"] + node["width"] / 2) * view["zoom"]
    y = canvas["y"] + view["offset"]["y"] + (node["at"]["y"] + node["height"] / 2) * view["zoom"]
    return x, y, node["at"]


def drag_preview(host, first, second, output):
    x, y, original = node_center(first)
    first.mouse.move(x, y)
    expect(host.locator("#shared-pointers [data-member='1'] text")).to_contain_text("小林 #1")
    second.locator("#canvas").dispatch_event("pointermove", {"clientX": 780, "clientY": 250, "pointerType": "mouse"})
    expect(host.locator("#shared-pointers [data-member]")).to_have_count(2)
    expect(first.locator("#shared-pointers [data-member='2']")).to_be_visible()
    first.mouse.down()
    try:
        first.mouse.move(x + 60, y + 28, steps=6)
        expect(host.locator("#shared-pointers [data-member='1'] rect[stroke-dasharray]")).to_be_visible()
        host.screenshot(path=output / "three-members.png")
    finally:
        first.mouse.up()
    first.mouse.move(8, 8)
    expect(host.locator("#shared-pointers [data-member='1']")).to_have_count(0)
    moved = read(first)["objects"][0]["object"]["at"]
    assert moved != original
    for peer in [host, second]:
        peer.wait_for_function("""async at => {
          const s=(await mgCanvasTools.callTool("canvas_read",{ids:["flow-submit"],detail:"full"})).structuredContent;
          const p=s.objects[0].object.at;
          return p.x===at.x && p.y===at.y;
        }""", arg=moved, timeout=8000)


def verify(pw, gui, work, output, processes):
    with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, r"mgcanvas\shell\open\command") as key:
        assert winreg.QueryValueEx(key, "")[0].lower() == f'"{gui}" "%1"'.lower()
    output.mkdir(parents=True, exist_ok=True)

    def fixture(title):
        path = work / (title + ".mgcanvas")
        data = json.loads(FIXTURE.read_bytes())
        data["title"] = title
        data["document"]["id"] = "sharing-" + uuid.uuid4().hex
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return path

    errors = []
    host, env = launch(pw, gui, work, processes, "primary", fixture("本机协作"))
    host.context.on("weberror", lambda e: errors.append(str(e.error)))
    expect(host.locator("#project-title")).to_have_text("本机协作")
    expect(host.locator("#desktop-share-panel")).to_have_count(0)
    assert not host.evaluate("""() => performance.getEntriesByType("resource")
        .some(e=>e.name.endsWith("/sharing.js")||e.name.endsWith("/share.css"))""")
    panel(host)
    expect(host.locator("#share-map")).to_be_checked()
    expect(host.locator("#share-local")).to_have_count(0)
    expect(host.locator("#desktop-share-panel")).to_contain_text("真实 IP")
    host.locator("#desktop-share-panel").screenshot(path=output / "create.png")
    host.locator("#share-join-tab").click()
    expect(host.locator("#share-input")).to_be_focused()
    expect(host.locator("#share-host")).to_have_count(0)
    host.locator("#desktop-share-panel").screenshot(path=output / "join.png")
    host.get_by_role("button", name="发起共享").click()
    host.locator(".share-setup .share-settings > summary").click()
    host.locator(".share-firewall summary").click()
    expect(host.locator(".share-firewall")).to_contain_text("45870–45889")
    host.screenshot(path=output / "firewall.png")
    host.locator(".share-firewall summary").click()
    host.locator("#share-manual").click()
    expect(host.locator("#share-map")).not_to_be_checked()
    expect(host.locator("#share-host")).to_be_disabled()
    host.locator("#share-address").fill("https://wrong.example/not-tcp")
    host.locator("#share-host").click()
    expect(host.locator("#desktop-share-panel .share-message")).to_contain_text("外部 TCP 端口")
    expect(host.locator("#share-link")).to_have_count(0)
    expect(host.locator("#share-map")).not_to_be_checked()
    host.locator("#share-address").fill("frp.example.com:6000")
    host.screenshot(path=output / "manual.png")
    host.locator("#share-map").check()
    expect(host.locator("#share-address")).to_have_count(0)
    host.locator("#share-scope").select_option("local")
    expect(host.locator("#share-map")).to_have_count(0)
    host.locator("#share-host").click()
    expect(host.locator("#share-map")).to_have_count(0)
    expect(host.locator("#share-manual")).to_have_count(0)
    expect(host.locator("#share-add-local")).to_be_visible()
    expect(host.locator("#share-link")).to_have_count(0)
    expect(host.locator(".share-addresses code")).to_have_text("127.0.0.1")
    local_port = int(host.locator(".share-addresses summary").inner_text().split()[1])
    assert 45870 <= local_port <= 45889
    host.screenshot(path=output / "local-panel.png")
    first = add_member(host, first=True)
    count([host, first], 2)
    second = add_member(host)
    room = [host, first, second]
    count(room, 3)
    expect(host.locator(".share-people")).to_contain_text("小竹 #2")
    expect(first.locator(".share-people")).to_contain_text("小竹 #2")
    expect(first.locator(".share-version")).to_have_count(0)
    synced(room, "提交预约")
    print("Two independent member windows joined the loopback-only room.")
    x, y, _ = node_center(first)
    first.mouse.dblclick(x, y)
    field = first.get_by_role("textbox", name="流程节点名称", exact=True)
    field.fill("成员一提交")
    expect(field).to_be_focused()
    synced([host, second], "提交预约")
    field.press("Enter")
    synced(room, "成员一提交")
    edit(second, "成员二审核", "flow-review")
    synced(room, "成员二审核", "flow-review")
    first.locator("#canvas").press("Control+z")
    synced(room, "提交预约")
    synced(room, "成员二审核", "flow-review")
    first.locator("#canvas").press("Control+y")
    synced(room, "成员一提交")
    synced(room, "成员二审核", "flow-review")
    print("Text commit, member undo/redo and preservation of a second member's changes passed.")
    edit(host, "主持人确认")
    synced(room, "主持人确认")
    drag_preview(host, first, second, output)
    print("Three-way edits, two pointers, drag preview, movement and pointer removal passed.")

    with host.context.expect_page(timeout=15000) as opened:
        assert subprocess.run([gui, fixture("局域网协作")], cwd=work, env=env, timeout=20).returncode == 0
    lan = opened.value
    expect(lan.locator("#project-title")).to_have_text("局域网协作")
    panel(lan)
    expect(lan.locator("#share-map")).to_be_checked()
    lan.locator(".share-setup .share-settings > summary").click()
    lan.locator("#share-map").uncheck()
    lan.locator("#share-host").click()
    link = lan.locator("#share-link").input_value()
    assert link.startswith("mgcanvas://join/v1?")
    query = parse_qs(urlsplit(link).query)
    assert len(query["token"][0]) == 43 and int(query["port"][0]) != local_port
    assert "wan" not in query and 45870 <= int(query["port"][0]) <= 45889
    print(f"Local-only and LAN ports {local_port}, {query['port'][0]}. Verified default-on setting, manual opt-out and IP notice.")
    assert query["ip"] == lan.locator(".share-addresses code").all_text_contents()
    lan.locator(".share-settings > summary").click()
    lan.locator("#share-manual").click()
    expect(lan.locator("#share-map")).not_to_be_checked()
    expect(lan.locator("#share-copy")).to_be_disabled()
    expect(lan.locator("#share-forward-target")).to_contain_text("localPort = " + query["port"][0])
    field = lan.locator("#share-address")
    field.fill("https://wrong.example/path:6000")
    field.press("Enter")
    expect(lan.locator(".share-manual [role=alert]")).to_be_visible()
    field.fill("frp.example.com:6000")
    field.press("Enter")
    expect(lan.locator("#share-copy")).to_be_enabled()
    assert parse_qs(urlsplit(lan.locator("#share-link").input_value()).query)["via"] == ["frp.example.com:6000"]
    ip = next((s for s in query["ip"] if ipaddress.ip_address(s).version == 4
               and ipaddress.ip_address(s).is_private and not ipaddress.ip_address(s).is_link_local), None)
    via, forwarded = relay_to_window(ip, int(query["port"][0])) if ip else ("[2001:db8::12]:6000", None)
    field.fill(via)
    expect(lan.locator("#share-copy")).to_be_disabled()
    lan.locator("#share-forward-apply").click()
    expect(lan.locator("#share-copy")).to_be_enabled()
    forwarded_link = lan.locator("#share-link").input_value()
    assert parse_qs(urlsplit(forwarded_link).query) == {**query, "via": [via]}
    lan.locator("#share-manual").click()
    expect(lan.locator("#share-link")).to_have_value(link)
    lan.keyboard.press("Escape")
    hot = shell_open(lan, forwarded_link if forwarded else link, env)
    expect(hot.locator("#share-join")).to_be_visible(timeout=12000)
    expect(hot.locator("#share-name")).to_have_value("小林")
    if forwarded:
        expect(hot.locator(".share-external")).to_contain_text(via)
        assert not forwarded.is_set()
    count([lan], 1)
    hot.locator("#share-join").click()
    count([lan, hot], 2)
    if forwarded:
        assert forwarded.is_set(), "The manual TCP endpoint was bypassed"
        print("Manual address reached the guest via a real, local TCP relay on a distinct port.")
    print("Registered link opened a separate window in the existing process after ShellExecute.")
    cold, _ = launch(pw, gui, work, processes, "cold", link)
    cold.context.on("weberror", lambda e: errors.append(str(e.error)))
    expect(cold.locator("#share-join")).to_be_visible()
    expect(cold.locator("#share-name")).to_have_value("")
    cold.locator("#share-name").fill("小夏")
    cold.locator("#share-join").click()
    other = [lan, hot, cold]
    count(other, 3)
    count(room, 3)
    synced(other, "提交预约")
    edit(cold, "来自冷启动")
    synced(other, "来自冷启动")
    synced(room, "主持人确认")
    assert len(host.context.pages) == 5
    print("Cold invitation and two simultaneous three-editor rooms passed on distinct ports.")
    stop(second)
    count([host, first], 2)
    expect(host.locator("#shared-pointers [data-member='2']")).to_have_count(0)
    stop(host)
    count([first], 0)
    edit(first, "离开后副本")
    synced([host, second], "主持人确认")
    synced([first], "离开后副本")
    edit(hot, "另一组继续编辑")
    synced(other, "另一组继续编辑")
    stop(lan)
    count([hot, cold], 0)
    panel(lan)
    expect(lan.locator("#share-map")).to_be_checked()
    lan.locator(".share-setup .share-settings > summary").click()
    lan.locator("#share-map").uncheck()
    lan.locator("#share-host").click()
    assert parse_qs(urlsplit(lan.locator("#share-link").input_value()).query)["token"] != query["token"]
    lan.keyboard.press("Escape")
    stale = shell_open(lan, link, env)
    expect(stale.locator("#share-name")).to_have_value("小林")
    stale.locator("#share-join").click()
    expect(stale.locator(".share-message")).to_contain_text("无法加入", timeout=22000)
    count([lan], 1)
    stop(lan)
    assert not errors, errors
    print("Leave, retained copies, room isolation, token rotation and expired link rejection passed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gui", type=Path, required=True)
    parser.add_argument("--evidence-dir", type=Path, default=ROOT / "dist/qa/desktop-sharing")
    args = parser.parse_args()
    processes = []
    with tempfile.TemporaryDirectory(prefix="mgcanvas-sharing-", ignore_cleanup_errors=True) as work:
        try:
            with sync_playwright() as playwright:
                verify(playwright, args.gui.resolve(strict=True), Path(work), args.evidence_dir, processes)
        finally:
            for process in reversed(processes):
                if process.poll() is None:
                    process.terminate()
                    process.wait(timeout=15)
