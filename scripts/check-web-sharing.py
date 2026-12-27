"""Run after npm run desktop:assets. Only the Rust test host binds a loopback port."""
import asyncio
import json
from pathlib import Path
import runpy
from types import SimpleNamespace
from urllib.parse import urlsplit
from uuid import uuid4

from playwright.async_api import async_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
desktop = runpy.run_path(str(ROOT / "scripts/check-react-browser.py"))


async def check(browser, process, version):
    pending = {}

    async def replies():
        while line := await process.stdout.readline():
            if line.startswith(b"REPLY "):
                key, result = json.loads(line[6:])
                pending.pop(key).set_result(result)

    serial = 0

    async def invoke(action):
        nonlocal serial
        serial += 1
        future = pending[serial] = asyncio.get_running_loop().create_future()
        process.stdin.write((json.dumps([serial, action]) + "\n").encode())
        result = await future
        if "Err" in result:
            raise ValueError(result["Err"])
        return result["Ok"]

    reader = asyncio.create_task(replies())
    errors = []
    ctx = await browser.new_context(locale="zh-CN")
    ctx.on("weberror", lambda e: errors.append(str(e.error)))
    scripts = []
    desktop["install_windows_bridge"](SimpleNamespace(add_init_script=scripts.append))
    await ctx.add_init_script(scripts[0].replace("98.76.54", version))
    await ctx.add_init_script("if (location.protocol==='http:') localStorage.setItem('mg-canvas:workspace-mode','pro')")
    await ctx.expose_function("shareTest", invoke)

    async def local(route):
        path = urlsplit(route.request.url).path
        if path in ("/index.html", "/brand-icon.png") or path.startswith("/app/"):
            await route.fulfill(path=ROOT / "dist/desktop" / path[1:])
        else:
            await route.abort()

    await ctx.route("**/*", local)
    host = await ctx.new_page()
    await host.goto("http://127.0.0.1:45199/index.html?window=project-share-0")
    opened = await host.evaluate("args=>desktopTest(['open',args])", {
        "encoded": desktop["FIXTURE"].read_text(encoding="utf-8"), "fileId": "web", "fileName": "协作.mgcanvas"})
    assert opened["ok"]
    await host.locator("#desktop-share").click()
    await host.locator(".share-firewall summary").click()
    await host.locator("#share-scope").select_option("local")
    await host.locator("#share-host").click()
    await expect(host.locator("#share-web-link")).to_be_visible()
    await expect(host.locator("#share-link")).to_have_count(0)
    invitation = await host.locator("#share-web-link").input_value()
    url = urlsplit(invitation)
    assert url.hostname == "127.0.0.1" and url.path == "/join" and len(url.fragment) == 43 and not url.query
    await host.keyboard.press("Escape")

    guests = await browser.new_context(locale="zh-CN", viewport={"width": 390, "height": 700})
    guests.on("weberror", lambda e: errors.append(str(e.error)))
    # LAN HTTP has getRandomValues but no secure-context-only Web Crypto APIs.
    await guests.add_init_script("""Object.defineProperties(crypto,{subtle:{value:undefined},randomUUID:{value:undefined}})""")
    sockets = []
    guest = await guests.new_page()
    guest.on("websocket", lambda ws: sockets.append(ws.url))
    await guest.goto(invitation)
    await expect(guest.locator("#share-join")).to_be_disabled()
    assert not sockets and not urlsplit(guest.url).fragment
    assert await guest.evaluate("!window.__TAURI_INTERNALS__ && !document.querySelector('#share-host')")
    assert await guest.locator("#desktop-share-panel").evaluate("el=>el.scrollWidth<=el.clientWidth")
    await guest.locator("#share-name").fill("网页成员")
    await guest.locator("#share-join").click()
    await expect(guest.locator("#desktop-share")).to_have_text("2 人在线", timeout=10000)
    assert sockets == ["ws://" + url.netloc + "/socket"]
    await host.locator("#desktop-share").click()
    await expect(host.locator(".share-people")).to_contain_text("网页成员")
    await host.keyboard.press("Escape")

    # A stale credential must not register even a transient new member.
    stale = await guests.new_page()
    await stale.goto(invitation.split("#")[0] + "#" + ("A" if url.fragment[0] != "A" else "B") + url.fragment[1:])
    await stale.locator("#share-name").fill("失效邀请")
    await stale.locator("#share-join").click()
    await expect(stale.locator(".share-message")).to_contain_text("无法加入")
    await expect(stale.locator("#shared-roster,#share-host")).to_have_count(0)
    await expect(host.locator("#desktop-share")).to_have_text("2 人在线")
    await stale.close()

    async def change(page, label):
        result = await page.evaluate("""async ([label,operationId])=>{
          const call=async (name,args)=>(await mgCanvasTools.callTool(name,args)).structuredContent;
          const {revision}=await call("canvas_read",{ids:["flow-submit"]});
          return call("canvas_edit",{baseRevision:revision,operationId,
            operations:[{op:"update",id:"flow-submit",fields:{label}}]});
        }""", [label, str(uuid4())])
        assert result["ok"], result

    async def synced(page, label):
        await page.wait_for_function("""async label=>{
          const result=(await mgCanvasTools.callTool("canvas_read",{ids:["flow-submit"]})).structuredContent;
          return result.ok && result.objects[0]?.label===label;
        }""", arg=label, timeout=6000)

    await change(guest, "来自浏览器")
    await synced(host, "来自浏览器")
    await change(host, "来自主持人")
    await synced(guest, "来自主持人")
    await guest.locator("#share-roster-toggle").click()
    await expect(guest.locator("#share-roster-list [data-person='0'] .share-range")).to_contain_text("缩放")
    await guest.keyboard.press("Escape")
    await guest.mouse.move(180, 320)
    await expect(host.locator("#shared-pointers [data-member='1']")).to_be_visible()
    await host.mouse.move(360, 260)
    await expect(guest.locator("#shared-pointers [data-member='0']")).to_be_attached()
    await host.locator("#desktop-share").click()
    await host.locator("#share-stop").click()
    await expect(guest.locator("#shared-roster")).to_have_count(0)
    await synced(guest, "来自主持人")
    async with guest.expect_download(timeout=8000) as saved:
        await guest.keyboard.press("Control+s")
    assert (await saved.value).suggested_filename.endswith(".mgcanvas")
    try:
        await asyncio.open_connection("127.0.0.1", url.port)
        raise AssertionError("HTTP listener survived stop")
    except ConnectionRefusedError:
        pass
    assert not errors, errors
    await guests.close()
    await ctx.close()
    reader.cancel()
    print("Loopback HTTP, browser confirmation, authenticated edits, cursors, stop and retained copy passed.")


async def main():
    process = await asyncio.create_subprocess_exec(
        "cargo", "test", "--manifest-path", "src-tauri/Cargo.toml", "--locked", "--offline",
        "--features", "custom-protocol", "--bin", "mg-canvas-desktop", "collaboration::tests::browser_loopback_host",
        "--", "--ignored", "--nocapture", cwd=ROOT, stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE, limit=2**21)
    try:
        while line := await process.stdout.readline():
            if line.startswith(b"BROWSER "):
                async with async_playwright() as pw:
                    browser = await pw.chromium.launch(channel="chrome", headless=True)
                    await asyncio.wait_for(check(browser, process, line.decode().split()[1]), 60)
                    await browser.close()
                break
        else:
            raise RuntimeError("Loopback host did not start")
    finally:
        process.stdin.close()
        await asyncio.wait_for(process.wait(), 10)
    assert process.returncode == 0


if __name__ == "__main__":
    asyncio.run(main())
