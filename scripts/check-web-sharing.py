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
    await ctx.add_init_script("""if (location.protocol==='http:') {
        localStorage.setItem('mg-canvas:workspace-mode','pro');
        localStorage.setItem('mg-canvas:workspace-theme','dark');
        localStorage.setItem('mg-canvas:workspace-reduce-motion','on');
        localStorage.setItem('mg-canvas:shortcuts:v1',JSON.stringify({'tool-sticky':['F8']}));
    }""")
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
    permission = host.locator("#share-read-only")
    await expect(permission).not_to_be_checked()
    await permission.check()
    await host.locator(".share-setup .share-settings > summary").click()
    await host.locator("#share-scope").select_option("local")
    await host.locator("#share-host").click()
    await expect(permission).to_be_checked()
    await expect(host.locator("#share-web-link")).to_be_visible()
    await expect(host.locator("#share-link")).to_have_count(0)
    invitation = await host.locator("#share-web-link").input_value()
    url = urlsplit(invitation)
    assert url.hostname == "127.0.0.1" and url.path == "/join" and len(url.fragment) == 43 and not url.query
    await host.keyboard.press("Escape")

    guests = await browser.new_context(locale="zh-CN", viewport={"width": 390, "height": 700})
    guests.on("weberror", lambda e: errors.append(str(e.error)))
    # LAN HTTP has getRandomValues but no secure-context-only Web Crypto APIs.
    await guests.add_init_script("""Object.defineProperty(navigator,"clipboard",{value:undefined});Object.defineProperties(crypto,{subtle:{value:undefined},randomUUID:{value:undefined}})""")
    sockets = []
    guest = await guests.new_page()
    downloads, pickers = [], []
    guest.on("download", lambda item: downloads.append(item))
    guest.on("filechooser", lambda item: pickers.append(item))
    guest.on("websocket", lambda ws: sockets.append(ws.url))
    await guest.goto(invitation)
    await expect(guest.locator("#share-join")).to_be_disabled()
    assert not sockets and not urlsplit(guest.url).fragment
    assert await guest.evaluate("!window.__TAURI_INTERNALS__ && !document.querySelector('#share-host')")
    assert await guest.locator("#desktop-share-panel").evaluate("el=>el.scrollWidth<=el.clientWidth")
    await expect(guest.get_by_role("button", name="设为默认名称")).to_have_count(0)
    await guest.locator("#share-name").fill("网页成员")
    await guest.locator("#share-join").click()
    await expect(guest.locator("#desktop-share")).to_have_text("2 人在线 · 只读", timeout=10000)
    await expect(guest.locator("#tool-select")).to_be_hidden()
    await expect(guest.locator("#workspace")).to_have_attribute("data-mode", "pro")
    await expect(guest.locator("html")).to_have_attribute("data-workspace-theme", "dark")
    await expect(guest.locator("html[data-reduce-motion]")).to_have_count(1)
    await expect(guest.locator("#tool-sticky")).to_have_attribute("aria-keyshortcuts", "F8")
    assert await guest.evaluate("!localStorage.getItem('mg-canvas:shortcuts:v1') && !localStorage.getItem('mg-canvas:workspace-theme')")
    await guest.locator("#desktop-share").click()
    await expect(guest.locator("#share-read-only")).to_have_count(0)
    await expect(guest.locator("#desktop-share-panel")).to_contain_text("只读共享")
    await guest.keyboard.press("Escape")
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
    await expect(host.locator("#desktop-share")).to_have_text("2 人在线 · 只读")
    await stale.close()

    async def change(page, label, allowed=True):
        result = await page.evaluate("""async ([label,operationId])=>{
          const call=async (name,args)=>(await mgCanvasTools.callTool(name,args)).structuredContent;
          const {revision}=await call("canvas_read",{ids:["flow-submit"]});
          return call("canvas_edit",{baseRevision:revision,operationId,
            operations:[{op:"update",id:"flow-submit",fields:{label}}]});
        }""", [label, str(uuid4())])
        assert result["ok"] == allowed, result
        if not allowed:
            assert result["code"] == "CONFLICT", result

    async def synced(page, label):
        await page.wait_for_function("""async label=>{
          const result=(await mgCanvasTools.callTool("canvas_read",{ids:["flow-submit"]})).structuredContent;
          return result.ok && result.objects[0]?.label===label;
        }""", arg=label, timeout=6000)

    async def switch(read_only, *members):
        await host.locator("#desktop-share").click()
        await permission.set_checked(read_only)
        assert await host.locator("#share-web-link").input_value() == invitation
        await host.keyboard.press("Escape")
        caption = f"{2 + len(members)} 人在线" + (" · 只读" if read_only else "")
        for page in (guest, *members):
            await expect(page.locator("#desktop-share")).to_have_text(caption)

    async def locate_node():
        return await guest.evaluate("""async ()=>{
          const call=async (name,args)=>(await mgCanvasTools.callTool(name,args)).structuredContent;
          const ids=["flow-submit"], {viewport:v}=await call("canvas_view",{action:"locate",ids});
          const {objects}=await call("canvas_read",{ids,detail:"full"}), n=objects[0].object;
          return {x:v.offset.x+v.zoom*(n.at.x+n.width/2),y:v.offset.y+v.zoom*(n.at.y+n.height/2)};
        }""")

    await change(host, "只读演示")
    await synced(guest, "只读演示")
    canvas = guest.locator("#canvas")
    field = guest.locator(".node-editor textarea")
    async def copy_selection(label):
        await guest.evaluate("""()=>window.addEventListener('copy',e=>{
          window.copiedText=e.clipboardData.getData('text/plain');
        },{once:true})""")
        await canvas.press("Control+c")
        assert await guest.evaluate("label=>!!window.copiedText?.includes(label)", label), await guest.evaluate("()=>window.copiedText")

    await canvas.click(position=await locate_node())
    await copy_selection("只读演示")
    await canvas.dblclick(position=await locate_node())
    await expect(field).to_have_count(0)
    await canvas.press("t")
    await expect(guest.locator("#tool-sticky")).not_to_have_attribute("aria-pressed", "true")
    await change(guest, "只读时禁止修改", False)
    await synced(guest, "只读演示")
    await synced(host, "只读演示")
    await switch(False)
    await expect(guest.locator("#tool-select")).to_be_visible()
    for control in ("desktop-file", "desktop-start", "desktop-settings-open", "desktop-export", "desktop-theme-toggle",
                    "shortcut-settings", "customize-interface", "tool-image", "import-markdown", "drag-snap"):
        await expect(guest.locator("#" + control)).to_be_hidden()
    for key in ("Control+s", "Control+Shift+s", "Control+o", "Control+p", "Control+/"):
        await canvas.press(key)
    await expect(guest.locator("dialog[open]")).to_have_count(0)
    await canvas.press("F8")
    await expect(guest.locator("#tool-sticky")).to_have_attribute("aria-pressed", "true")
    await canvas.press("Escape")
    await host.locator("#desktop-theme-toggle").click()
    await host.evaluate("""()=>{
      for(const [key,newValue] of [['mg-canvas:shortcuts:v1',JSON.stringify({'tool-sticky':['F9']})],
                                    ['mg-canvas:workspace-reduce-motion','off']])
        window.dispatchEvent(new StorageEvent('storage',{key,newValue,storageArea:localStorage}));
    }""")
    await expect(guest.locator("html")).to_have_attribute("data-workspace-theme", "light")
    await expect(guest.locator("html[data-reduce-motion]")).to_have_count(0)
    await expect(guest.locator("#tool-sticky")).to_have_attribute("aria-keyshortcuts", "F9")
    await guest.evaluate("""()=>{
      window.dispatchEvent(new StorageEvent("storage",{key:"mg-canvas:shortcuts:v1",
        newValue:JSON.stringify({"tool-sticky":["F10"]}),storageArea:localStorage}));
      const dataTransfer=new DataTransfer();
      dataTransfer.items.add(new File(["ignored"],"no-import.md",{type:"text/markdown"}));
      const drop=new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer});
      document.getElementById("canvas").dispatchEvent(drop);
      if(!drop.defaultPrevented || dataTransfer.dropEffect!=="none") throw Error("file drop accepted");
    }""")
    await canvas.press("F9")
    await expect(guest.locator("#tool-sticky")).to_have_attribute("aria-pressed", "true")
    await canvas.press("Escape")
    # A customized host may put file shortcuts outside the file menu.
    await host.evaluate("""()=>{
      const key="mg-canvas:desktop-layout",newValue=JSON.stringify({version:1,revision:9,
        layout:{zones:{topLeft:["cmd:save","cmd:project-export-png","tool-sticky"]}}});
      localStorage.setItem(key,newValue);
      window.dispatchEvent(new StorageEvent("storage",{key,newValue,storageArea:localStorage}));
    }""")
    await expect(guest.locator("#layout-topLeft #tool-sticky")).to_be_visible()
    await expect(guest.locator("[data-layout-command=save], [data-layout-command=project-export-png]")).to_have_count(0)
    await change(guest, "来自浏览器")
    await synced(host, "来自浏览器")
    await canvas.click(position=await locate_node())
    await copy_selection("来自浏览器")
    await canvas.press("F2")
    await expect(field).to_be_focused()
    await field.fill("尚未确认的文字")
    await switch(True)
    await expect(field).to_have_count(0)
    await canvas.press("Control+z")
    await change(guest, "再次禁止修改", False)
    await synced(guest, "来自浏览器")
    await change(host, "来自主持人")
    await synced(guest, "来自主持人")
    await guest.locator("#share-roster-toggle").click()
    await expect(guest.locator("#share-roster-list [data-person='0'] .share-range")).to_contain_text("缩放")
    await guest.keyboard.press("Escape")
    await guest.mouse.move(180, 320)
    await expect(host.locator("#shared-pointers [data-member='1']")).to_be_visible()
    await host.mouse.move(360, 260)
    await expect(guest.locator("#shared-pointers [data-member='0']")).to_be_attached()
    # A later join via the original link sees the current permission, and both
    # connections resume editing together without a fresh handshake.
    late = await guests.new_page()
    await late.goto(invitation)
    await late.locator("#share-name").fill("后来加入")
    await late.locator("#share-join").click()
    await expect(late.locator("#desktop-share")).to_have_text("3 人在线 · 只读")
    await expect(late.locator("#tool-sticky")).to_have_attribute("aria-keyshortcuts", "F9")
    await expect(late.locator("html")).to_have_attribute("data-workspace-theme", "light")
    await expect(late.locator("#layout-topLeft #tool-sticky")).to_be_hidden()
    await change(late, "新成员禁止修改", False)
    await switch(False, late)
    await expect(late.locator("#layout-topLeft #tool-sticky")).to_be_visible()
    await change(late, "多人编辑")
    await synced(guest, "多人编辑")
    await synced(host, "多人编辑")
    await switch(True, late)
    await change(guest, "多人只读", False)
    await change(late, "多人只读", False)
    await host.locator("#desktop-share").click()
    await host.locator("#share-stop").click()
    await expect(guest.locator("#shared-roster")).to_have_count(0)
    await expect(late.locator("#shared-roster")).to_have_count(0)
    await synced(guest, "多人编辑")
    await expect(guest.locator("#tool-select")).to_be_visible()
    await change(guest, "离开后的本地副本")
    await canvas.press("Control+s")
    await guest.wait_for_timeout(350)
    assert not downloads and not pickers, (downloads, pickers)
    try:
        await asyncio.open_connection("127.0.0.1", url.port)
        raise AssertionError("HTTP listener survived stop")
    except ConnectionRefusedError:
        pass
    assert not errors, errors
    await guests.close()
    await ctx.close()
    reader.cancel()
    print("Loopback HTTP, confirmation, read-only join, live access changes, edits, cursors, host preferences, copy and file restrictions passed.")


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
