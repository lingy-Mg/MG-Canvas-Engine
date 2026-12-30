"""Exercise the shared desktop UI across isolated workbenches with simulated Tauri IPC."""
import json
import uuid

from playwright.sync_api import expect
from workspace_browser_controls import toolbar_action
from project_test_utils import project_payload


def verify_roster_placement(page):
    page.set_viewport_size({"width": 1728, "height": 1036})
    toolbar_action(page, "#zen-mode").click()
    expect(page.locator("#shared-roster")).to_be_hidden()
    page.get_by_role("button", name="退出禅模式").click()
    expect(page.locator("#shared-roster")).to_be_visible()
    page.locator("#zoom-reset").click()
    page.locator("#canvas").evaluate("""canvas => {
      const files=new DataTransfer();
      files.items.add(new File(["项目,进度\\n会场布置,完成\\n物料确认,进行中"],"筹备纪要.csv"));
      canvas.dispatchEvent(new DragEvent("drop",{clientX:550,clientY:190,dataTransfer:files,bubbles:true,cancelable:true}));
    }""")
    expect(page.locator("#mind-panel-title")).to_have_text("附件属性")
    panel = page.locator("#mind-quick-panel")
    expect(panel).to_be_visible()
    at_edge = """() => {
      const rail=document.querySelector("#shared-roster").getBoundingClientRect();
      const panel=document.querySelector("#mind-quick-panel").getBoundingClientRect();
      const view=document.querySelector("#viewport").getBoundingClientRect();
      return panel.bottom < rail.top && Math.abs(rail.right-panel.right)<1 &&
        Math.abs(rail.top+rail.height/2-view.top-view.height/2)<1;
    }"""
    page.wait_for_function(at_edge, timeout=3000)
    page.screenshot(path="dist/qa/sharing/roster-attachment.png")
    # The button fits under the panel, but a centered list would cover the download action.
    page.set_viewport_size({"width": 1100, "height": 790})
    page.wait_for_function(at_edge, timeout=3000)
    page.locator("#share-roster-toggle").hover()
    expect(page.locator("#share-roster-list")).to_be_visible()
    assert page.evaluate(at_edge)
    assert page.locator("#share-roster-list").evaluate("""list => {
      const box=list.getBoundingClientRect();
      return box.top > document.querySelector("#mind-quick-panel").getBoundingClientRect().bottom &&
        box.bottom <= innerHeight && list.querySelector("ul").clientHeight>0;
    }""")
    page.screenshot(path="dist/qa/sharing/roster-attachment-list.png")
    page.mouse.move(10, 10)
    # Changing the inspector's height also moves the roster without a viewport resize.
    panel.locator("#property-geometry").click()
    page.wait_for_function("""() => document.querySelector("#shared-roster").getBoundingClientRect().right <
        document.querySelector("#mind-quick-panel").getBoundingClientRect().left""", timeout=3000)
    panel.locator("#property-geometry").click()
    page.wait_for_function(at_edge, timeout=3000)
    page.set_viewport_size({"width": 1100, "height": 560})
    page.wait_for_function("""() => document.querySelector("#shared-roster").getBoundingClientRect().right <
        document.querySelector("#mind-quick-panel").getBoundingClientRect().left""", timeout=3000)
    page.locator("#close-mind-properties").click()
    page.wait_for_function("""() => innerWidth-document.querySelector("#shared-roster").getBoundingClientRect().right<=16""",
                           timeout=3000)
    # Narrow windows use the opposite edge only while the two controls overlap.
    page.set_viewport_size({"width": 680, "height": 560})
    page.locator("#toggle-mind-properties").click()
    expect(panel).to_be_visible()
    page.wait_for_function("""() => document.querySelector("#shared-roster").getBoundingClientRect().left<16""",
                           timeout=3000)
    page.set_viewport_size({"width": 680, "height": 940})
    page.wait_for_function(at_edge, timeout=3000)
    print("Verified the roster stays at the edge below attachment properties and moves only when space runs out.")


def verify_shared_files(new, invoke):
    """Use the real PDF renderer, zoom and scroll handlers with isolated desktop peers."""
    import base64
    import runpy
    import time
    from pathlib import Path

    pdf = runpy.run_path(str(Path(__file__).with_name("check-file-previews.py")))["samples"]()[0]
    board = {"format": "mg-canvas.project", "version": 3, "id": "share-file-qa",
             "objects": [{"kind": "attachment", "id": "file", "assetId": "original", "name": "共享预览.pdf",
                          "at": {"x": 0, "y": 0}, "width": 404, "height": 514}],
             "assets": [{"id": "original", "mime": "application/octet-stream", "byteLength": len(pdf),
                         "base64": base64.b64encode(pdf).decode()}]}
    host = new(0)
    assert invoke(host, "open", fileName="共享预览.mgcanvas", encoded=json.dumps(board), fileId="pdf-host")["ok"]

    def read(page):
        return invoke(page, "call", name="canvas_read", arguments={"ids": ["file"]})

    def at(page, x, y):
        view = read(page)["viewport"]
        return [view["offset"][k]+v*view["zoom"] for k, v in zip(("x", "y"), (x, y))]

    def visible(page, index):
        x, y = at(page, 192, 236)
        expected = [(31, 92, 207), (23, 145, 89), (214, 66, 31)][index]
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            color = page.locator("#canvas").evaluate("""(c,[x,y])=>{
              const r=c.width/c.clientWidth;
              return Array.from(c.getContext("2d").getImageData(x*r,y*r,1,1).data).slice(0,3);
            }""", [x, y])
            if all(abs(a-b) <= 5 for a, b in zip(color, expected)):
                return
            page.wait_for_timeout(40)
        raise AssertionError((page.url, color, expected))

    def wheel(page, delta):
        x, y = at(page, 175, 220)
        page.locator("#canvas").evaluate("""(c,[x,y,deltaY])=>{
          const b=c.getBoundingClientRect();
          c.dispatchEvent(new WheelEvent("wheel",{clientX:b.x+x,clientY:b.y+y,deltaY,bubbles:true,cancelable:true}));
        }""", [x, y, delta])

    def join(member):
        page = new(member)
        page.set_viewport_size({"width": 1200+member*80, "height": 740+member*60})
        page.locator("#share-name").fill("成员" + str(member))
        page.locator("#share-join").click()
        expect(page.locator("#desktop-share-panel")).not_to_be_visible()
        return page

    visible(host, 0)
    wheel(host, 2500)
    visible(host, 2)
    host.locator("#desktop-share").click()
    host.locator(".share-setup .share-settings > summary").click()
    host.locator("#share-scope").select_option("local")
    host.locator("#share-host").click()
    expect(host.locator("#share-heading")).to_have_text("仅本机共享")
    host.keyboard.press("Escape")
    first = join(1)
    visible(first, 2)
    before = [read(p) for p in (host, first)]
    host.locator("button.desktop-file-name").click()
    name = host.locator("#desktop-filename")
    expect(name).to_be_focused()
    wheel(first, -2500)
    visible(host, 0)
    expect(name).to_be_focused()
    name.press("Escape")
    visible(first, 0)
    wheel(host, 2500)
    visible(first, 2)
    late = join(3)
    visible(late, 2)
    wheel(late, -2500)
    for page in (host, first, late):
        visible(page, 0)
    for page, state in zip((host, first), before):
        after = read(page)
        assert after["viewport"] == state["viewport"] and after["revision"] == state["revision"]
    for page in (host, first, late):
        page.close()
    print("Verified shared file scroll in both directions, initial and late join, independent cameras and history.")


def install_share_bus(context):
    context.add_init_script("""{
      const label = new URLSearchParams(location.search).get("window") || "";
      if (label.startsWith("project-share-")) {
        const events = [], calls = [];
        const listen = EventTarget.prototype.addEventListener;
        EventTarget.prototype.addEventListener = function(type, callback, options) {
          if (this.id==="canvas" && type.startsWith("pointer") && options?.signal)
            events.push(options.signal);
          return listen.call(this,type,callback,options);
        };
        window.shareActivity = () => ({
          listeners:events.filter(signal=>!signal.aborted).length, calls,
          resources:performance.getEntriesByType("resource").map(e=>new URL(e.name).pathname)
                    .filter(path=>path==="/app/sharing.js" || path==="/app/share.css").sort()
        });
        const id = Number(label.split("-").at(-1));
        const bus = new BroadcastChannel("shared-workbench-test");
        const info = {link: "mgcanvas://join/v1?port=45870&ip=10.0.0.1&token=test", port: 45870,
                      ips: ["10.0.0.1", "fd00::1"], webToken: "A".repeat(43)};
        const external = {ip:"198.51.100.20",port:53008};
        const mapped = {...info,external,link:info.link+"&wan="+external.ip+":"+external.port};
        let active, pending;
        const queued = [];
        const event = message => {
          if (pending) {const next = pending;pending = undefined;next(message);}
          else queued.push(message);
        };
        window.legacyPointers = () => {
          for(let i=0;i<300;i++) event({kind:"data",peer:0,data:'.{"kind":"pointer","member":0,"presence":null}'});
        };
        bus.onmessage = ({data}) => { if (active && data.target === id) event(data.value); };
        // Guest 2 uses the v1 protocol. Guests 1 and 3 support live views.
        const send = (target,kind,data) => bus.postMessage({target,value:{kind,peer:id,data,
          ip:id===3?"fd00::4":"10.0.0."+(id+1),realtime:id!==2&&target!==2}});
        window.shareTest = async action => {
          const {kind,peer,data} = action;
          calls.push(kind);
          if (kind === "pending") return id ? {ips:info.ips,port:info.port,localOnly:false,external} : null;
          if (kind === "open") {
            if (action.link === info.link && /Android/.test(navigator.userAgent)) return info;
            if (action.link !== mapped.link) throw Error();
            window.openedInvitation = action.link;
            return;
          }
          if (kind === "host") {
            active = action.id;
            return action.localOnly ? {ips:["127.0.0.1"],port:45871,localOnly:true,webToken:info.webToken} : info;
          }
          if (kind === "join") {
            if ("link" in action) throw Error("A member must use its native window invitation");
            active = action.id;
            event({kind:"connected",peer:0,ip:"10.0.0.1",realtime:id!==2});send(0,"connected");
            return null;
          }
          if (action.id !== active) throw Error("Wrong window session");
          if (kind === "forward") {
            if (action.address !== "frp.example.com:6000") throw Error("invalid address");
            return {link:info.link+"&via="+action.address,forward:{address:action.address,port:6000}};
          }
          if (kind === "mapping") {
            const report = !action.enabled ? {state:"off"} : window.failMapping
              ? {state:"failed",message:"没有可用的公网 IPv4"}
              : {state:"active",protocol:"UPnP",external,link:mapped.link};
            event({kind:"mapping",report});
            return;
          }
          if (kind === "openLocal") {window.openedMember = true;return;}
          if (kind === "receive") {
            const first = queued.shift() || await new Promise(resolve=>{pending=resolve;});
            return [first,...queued.splice(0,31)];
          }
          if (kind === "send") {
            if (peer===2 && data.includes('"details":')) throw Error("private roster sent to a v1 peer");
            if (peer===2 && data.startsWith('.{"kind":"welcome"')) {
              const message = JSON.parse(data.slice(1));
              delete message.version;
              send(peer,"data","."+JSON.stringify(message));
              return;
            }
            if (peer===1 && window.holdRoster && data.startsWith('.{"kind":"members"'))
              await new Promise(resolve=>{window.resumeRoster=resolve;});
            send(peer,"data",data);
          }
          if (kind === "view") {
            if (id===2 || action.recipients.includes(2)) throw Error("unexpected view extension");
            if (window.holdViews && action.member===id) {
              if (window.resumeView) throw Error("more than one camera update in flight");
              await new Promise(resolve => {window.resumeView=resolve;});
            }
            for (const target of action.recipients) send(target,"view","["+data+"]");
            if (window.holdRoster && action.member===3 && action.recipients.includes(1)) {
              window.holdRoster=false;window.resumeRoster();
            }
          }
          if (kind === "preview") {
            if (id===2) throw Error("unexpected extension");
            const other = id ? 0 : 1;
            if (other!==action.member) send(other,"preview","["+data+"]");
          }
          if (kind === "disconnect") send(peer,"left");
          if (kind === "stop") {active = null;for (const other of id ? [0] : [1,2,3,4]) send(other,"left");}
        };
      }
    }""")


def verify_shared_workbench(context, url, invoke, encoded):
    install_share_bus(context)
    errors = []
    context.on("weberror", lambda error: errors.append(str(error.error)))

    def new(member, version=None):
        page = context.new_page()
        page.goto(url + "?window=project-share-" + str(member))
        if version:
            page.evaluate("""version => {
              const api=window.__TAURI_INTERNALS__, invoke=api.invoke;
              api.invoke=(cmd,...args)=>cmd==="plugin:app|version" ? Promise.resolve(version) : invoke(cmd,...args);
            }""", version)
        if member:
            assert invoke(page, "invitation")["ok"]
        return page

    def read(page):
        return invoke(page, "call", name="canvas_read", arguments={"ids": ["flow-submit"]})

    def change(page, text):
        edit = invoke(page, "call", name="canvas_edit", arguments={
            "baseRevision": read(page)["revision"], "operationId": str(uuid.uuid4()),
            "operations": [{"op": "update", "id": "flow-submit", "fields": {"label": text}}],
        })
        assert edit["ok"], edit

    def synced(page, value):
        page.wait_for_function("""async label => {
          const res = await desktopTest(["call",{name:"canvas_read",arguments:{ids:["flow-submit"]}}]);
          return res.ok && res.objects[0].label === label;
        }""", arg=value, timeout=5000)

    def wheel(page, zoom=False):
        page.locator("#canvas").dispatch_event("wheel", {
            "clientX": 317, "clientY": 214, "deltaX": 0 if zoom else 120, "deltaY": -90, "ctrlKey": zoom})

    def aligned(viewer, leader):
        camera = read(leader)["viewport"]
        viewer.wait_for_function("""async from => {
          const {viewport:to} = await desktopTest(["call",{name:"canvas_read",arguments:{ids:["flow-submit"]}}]);
          return to && to.zoom===from.zoom && ["x","y"].every(k=>{
            const size=k==="x"?"width":"height";
            return Math.abs(to[size]/2-to.offset[k]-from[size]/2+from.offset[k])<.001;
          });
        }""", arg=camera, timeout=5000)

    def person(page, member):
        return page.locator(f"#share-roster-list li[data-person='{member}']")

    def action(page, member, name):
        return person(page, member).get_by_role("button", name=name, exact=True)

    host = new(0)
    result = invoke(host, "open", fileName="协作.mgcanvas", encoded=encoded, fileId="host")
    assert result["ok"], result
    change(host, "未共享的本地编辑")
    host.mouse.move(240, 290)
    assert invoke(host, "snapshot")["ok"]
    expect(host.locator("#desktop-share-panel")).to_have_count(0)
    expect(host.locator("#shared-roster")).to_have_count(0)
    idle = host.evaluate("shareActivity()")
    assert not idle["calls"] and not idle["resources"], idle
    host.locator("#desktop-share").click()
    expect(host.locator("#share-host")).to_be_visible()
    host.wait_for_function("() => shareActivity().resources.length === 2")
    opened = host.evaluate("shareActivity()")
    assert opened["listeners"] == idle["listeners"] and not opened["calls"], opened
    toggle = host.locator("#share-map")
    expect(toggle).to_be_checked()
    expect(host.locator("#share-local")).to_have_count(0)
    expect(toggle).to_be_hidden()
    expect(host.locator("#share-edit")).to_be_checked()
    host.locator("#share-read-only").check()
    expect(host.locator(".share-safety > div")).to_be_hidden()
    host.locator(".share-safety summary").click()
    expect(host.locator(".share-safety > div")).to_contain_text("完整画板")
    host.locator(".share-safety summary").click()
    expect(host.locator(".share-title")).to_contain_text("协作")
    expect(host.locator("#desktop-share-panel")).to_contain_text("真实 IP")
    host.locator("#share-join-tab").click()
    expect(host.locator("#share-host")).to_have_count(0)
    expect(host.locator("#share-input")).to_be_focused()
    expect(host.get_by_role("button", name="在新窗口打开")).to_be_disabled()
    host.locator("#share-input").fill("http://example.test/join#sample")
    expect(host.locator("#share-join-help [role=status]")).to_contain_text("浏览器地址栏")
    expect(host.get_by_role("button", name="在新窗口打开")).to_be_disabled()
    host.locator("#share-input").fill("mgcanvas://partial")
    expect(host.get_by_role("button", name="在新窗口打开")).to_be_enabled()
    host.locator(".share-entry button").click()
    expect(host.locator("#share-input")).to_be_focused()
    expect(host.locator("#share-input")).to_have_value("")
    host.get_by_role("button", name="发起共享").click()
    expect(toggle).to_be_checked()
    expect(host.locator("#share-read-only")).to_be_checked()
    host.locator("#share-edit").check()
    settings = host.locator(".share-setup .share-settings > summary")
    expect(settings).to_contain_text("自动映射公网端口")
    settings.click()
    expect(host.locator("#share-scope")).to_be_visible()
    toggle.uncheck()
    expect(settings).to_contain_text("本机地址直连")
    toggle.check()
    host.locator(".share-firewall summary").click()
    expect(host.locator(".share-firewall")).to_contain_text("45870–45889")
    host.locator(".share-firewall summary").click()
    assert not host.evaluate("shareActivity().calls")
    host.locator("#share-host").click()
    host.wait_for_function("n => shareActivity().listeners > n", arg=idle["listeners"])
    expect(host.locator(".share-map-status")).to_contain_text("198.51.100.20:53008")
    expect(host.locator(".share-map-status")).to_contain_text("本机 45870")
    assert "&wan=" in host.locator("#share-link").input_value()
    host.evaluate("""Object.defineProperty(navigator.clipboard,'writeText',{value:async text=>{
        if (window.failCopy) throw Error("Clipboard unavailable");
        window.copiedInvite=text;
    }})""")
    web = host.locator("#share-web-link")
    token = "A" * 43
    panel = host.locator("#desktop-share-panel")
    expect(host.locator("#share-web-tab")).to_have_attribute("aria-pressed", "true")
    expect(host.locator("#share-link")).to_be_hidden()
    expect(host.locator(".share-addresses summary")).to_be_hidden()
    expect(host.locator(".share-settings > summary")).to_contain_text("UPnP 已映射")
    host.locator(".share-safety summary").click()
    expect(host.locator(".share-safety div")).to_contain_text("HTTP")
    host.locator(".share-safety summary").click()
    expect(web).to_have_value("http://198.51.100.20:53008/join#" + token)
    host.locator("#share-web-copy").click()
    expect(host.locator("#share-web-copy")).to_have_text("已复制")
    assert host.evaluate("window.copiedInvite") == web.input_value()
    host.locator("#share-web-address").select_option("[fd00::1]:45870")
    expect(web).to_have_value("http://[fd00::1]:45870/join#" + token)
    expect(host.locator("#share-web-copy")).to_have_text("复制链接")
    web_position = host.locator("#share-web-copy").bounding_box()
    host.locator("#share-client-tab").click()
    expect(web).to_be_hidden()
    expect(host.locator("#share-copy")).to_be_visible()
    assert host.locator("#share-copy").bounding_box() == web_position
    host.locator("#share-copy").click()
    expect(host.locator("#share-copy")).to_have_text("已复制")
    assert host.evaluate("window.copiedInvite") == host.locator("#share-link").input_value()
    host.locator("#share-web-tab").click()
    expect(web).to_have_value("http://[fd00::1]:45870/join#" + token)
    host.keyboard.press("Escape")
    host.evaluate("window.failCopy=true")
    host.locator("#share-roster-toggle").hover()
    expect(person(host, 0).locator(".share-ip")).to_have_count(0)
    host.locator(".share-invite-actions button").last.click()
    expect(panel).to_be_visible()
    expect(host.locator("#share-client-tab")).to_have_attribute("aria-pressed", "true")
    expect(host.locator("#share-link")).to_be_focused()
    assert host.locator("#share-link").evaluate("el=>el.selectionStart===0 && el.selectionEnd===el.value.length")
    expect(host.locator(".share-invitation .share-message")).to_contain_text("Ctrl+C")
    host.locator("#share-web-tab").press("Enter")
    expect(web).to_be_visible()
    expect(host.locator(".share-invitation .share-message")).to_have_count(0)
    host.locator("#share-client-tab").press("Space")
    expect(host.locator("#share-link")).to_be_visible()
    host.evaluate("window.failCopy=false")
    manual = host.locator("#share-manual")
    expect(toggle).not_to_be_visible()
    host.locator(".share-settings summary").first.click()
    expect(host.locator(".share-addresses summary")).to_be_visible()
    manual.click()
    expect(host.locator(".share-map-status")).to_be_empty()
    expect(host.locator("#share-copy")).to_have_text("复制链接")
    expect(toggle).not_to_be_checked()
    expect(host.locator("#share-copy")).to_be_disabled()
    expect(host.locator("#share-web-copy")).to_be_disabled()
    expect(web).to_have_value("")
    expect(host.locator("#share-address")).to_be_focused()
    manual.click()
    local_link = host.locator("#share-link").input_value()
    assert "&wan=" not in local_link and "port=45870" in local_link
    host.evaluate("window.failMapping=true")
    toggle.click()
    expect(host.locator(".share-map-status")).to_contain_text("没有可用的公网")
    expect(toggle).not_to_be_checked()
    expect(host.locator("#share-link")).to_have_value(local_link)
    host.evaluate("window.failMapping=false")
    manual.click()
    expect(toggle).not_to_be_checked()
    expect(host.locator("#share-copy")).to_be_disabled()
    field = host.locator("#share-address")
    field.fill("frp.example.com:6000")
    field.press("Enter")
    expect(host.locator("#share-link")).to_have_value(local_link + "&via=frp.example.com:6000")
    expect(web).to_have_value("http://frp.example.com:6000/join#" + token)
    expect(host.locator("#share-forward-target")).to_contain_text("localPort = 45870")
    field.fill("http://wrong")
    expect(host.locator("#share-link")).to_have_value("")
    expect(host.locator("#share-copy")).to_be_disabled()
    host.locator("#share-forward-apply").click()
    expect(host.locator(".share-manual [role=alert]")).to_be_visible()
    manual.click()
    expect(host.locator("#share-link")).to_have_value(local_link)
    print("Verified manual frp endpoint, exclusive switches, local port guidance and stale invite removal.")
    toggle.check()
    expect(host.locator(".share-map-status")).to_contain_text("UPnP")
    link = host.locator("#share-link").input_value()
    assert link.startswith("mgcanvas://join/") and "&wan=198.51.100.20:53008" in link
    host.keyboard.press("Escape")
    expect(host.locator("#desktop-share")).to_contain_text("1 人在线")

    launcher = context.new_page()
    launcher.goto(url + "?window=project-share-0")
    launcher.locator("#desktop-share").click()
    launcher.locator("#share-join-tab").click()
    launcher.locator("#share-input").fill(link)
    launcher.get_by_role("button", name="在新窗口打开").click()
    assert launcher.evaluate("window.openedInvitation") == link
    guest = new(1)
    expect(guest.locator("#share-join")).to_be_visible()
    expect(guest.locator(".share-external")).to_contain_text("198.51.100.20:53008")
    expect(guest.locator("#share-map")).to_have_count(0)
    print("Verified separate create/join views, default mapping only on host start, IP notice, external port and LAN fallback.")
    expect(host.locator("#desktop-share")).to_contain_text("1 人在线")
    name = guest.locator("#share-name")
    expect(name).to_be_focused()
    expect(guest.locator("#share-join")).to_be_disabled()
    for invalid in ("   ", "\u200b", "字" * 25):
        name.fill(invalid)
        expect(guest.locator("#share-join")).to_be_disabled()
        expect(guest.get_by_role("button", name="设为默认名称")).to_be_disabled()
    assert "join" not in guest.evaluate("shareActivity().calls")
    name.fill("  小林  ")
    guest.evaluate("""() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if(key==="mg-canvas:share-name:v1") { Storage.prototype.setItem=set;throw new Error("quota"); }
        return set.call(this,key,value);
      };
    }""")
    guest.get_by_role("button", name="设为默认名称").click()
    expect(guest.locator("#share-name-hint")).to_contain_text("无法保存")
    expect(guest.locator("#share-join")).to_be_enabled()
    guest.get_by_role("button", name="设为默认名称").click()
    expect(name).to_have_value("小林")
    toolbar_action(launcher).click()
    launcher.locator("#desktop-settings").get_by_role("button", name="共享", exact=True).click()
    settings = launcher.get_by_role("region", name="共享", exact=True)
    expect(settings.locator("#share-default-name")).to_have_value("小林")
    name.fill("林同学")
    settings.locator("#share-default-name").fill("小竹")
    settings.get_by_role("button", name="保存", exact=True).click()
    expect(name).to_have_value("林同学")
    guest.locator("#desktop-share-panel").screenshot(path="dist/qa/sharing/join.png")
    launcher.close()
    name.press("Enter")
    expect(guest.locator("#desktop-share")).to_contain_text("2 人在线")
    expect(guest.locator(".share-version")).to_have_count(0)
    assert read(guest)["objects"][0]["label"] == read(host)["objects"][0]["label"]
    assert guest.evaluate("desktopTestFiles.bindings") == []
    assert "林同学" not in json.dumps(project_payload(invoke(host, "snapshot")["encoded"]), ensure_ascii=False)

    cancelled = new(4, "98.76.53")
    expect(cancelled.locator("#share-name")).to_have_value("小竹")
    cancelled.locator("#share-join").click()
    expect(cancelled.locator(".share-version")).to_contain_text("版本不同")
    cancelled.keyboard.press("Escape")
    expect(cancelled.locator("#desktop-share")).to_have_text("共享")
    expect(host.locator("#desktop-share")).to_contain_text("2 人在线")
    assert not project_payload(invoke(cancelled, "snapshot")["encoded"])["document"]["order"]
    assert "send" not in cancelled.evaluate("shareActivity().calls")
    cancelled.close()

    second = new(2)
    expect(second.locator("#share-name")).to_have_value("小竹")
    second.locator("#share-join").click()
    expect(second.locator(".share-version")).to_contain_text("无法核对版本")
    second.evaluate("legacyPointers()")
    change(host, "等待确认时的修改")
    synced(guest, "等待确认时的修改")
    second.locator("#share-continue").click()
    synced(second, "等待确认时的修改")
    for page in [host, guest, second]:
        expect(page.locator("#desktop-share")).to_contain_text("3 人在线")
    dock = host.locator("#share-roster-toggle")
    dock.hover()
    expect(person(host, 0).locator(".share-ip")).to_have_count(0)
    expect(person(host, 0)).to_contain_text("缩放")
    expect(person(host, 1)).to_contain_text("10.0.0.2")
    expect(person(host, 1)).to_contain_text("林同学 #1")
    expect(person(host, 1)).to_contain_text("缩放")
    expect(person(host, 2)).to_contain_text("此连接不支持视野同步")
    expect(person(host, 2).locator("button")).to_have_count(0)
    host.mouse.move(10, 10)
    expect(host.locator("#share-roster-list")).to_have_count(0)
    change(guest, "成员输入")
    synced(host, "成员输入")
    synced(second, "成员输入")
    change(host, "主持人修改")
    synced(guest, "主持人修改")
    synced(second, "主持人修改")

    node = json.loads(encoded)["document"]["objects"]["flow-submit"]
    view = invoke(guest, "call", name="canvas_view", arguments={"action": "locate", "ids": ["flow-submit"]})["viewport"]
    x = view["offset"]["x"] + view["zoom"] * (node["at"]["x"] + node["width"] / 2)
    y = view["offset"]["y"] + view["zoom"] * (node["at"]["y"] + node["height"] / 2)
    bounds = guest.locator("#canvas").bounding_box()
    guest.mouse.move(bounds["x"]+x, bounds["y"]+y)
    for page in [host, second]:
        expect(page.locator("#shared-pointers [data-member='1'] text")).to_contain_text("林同学 #1" if page == host else "成员 1")
        expect(page.locator("#shared-pointers")).to_have_css("pointer-events", "none")
    second.locator("#canvas").dispatch_event("pointermove", {"clientX": 240, "clientY": 205, "pointerType": "mouse"})
    expect(host.locator("#shared-pointers [data-member]")).to_have_count(2)
    expect(guest.locator("#shared-pointers [data-member='2'] text")).to_contain_text("成员 2")
    assert "preview" in guest.evaluate("shareActivity().calls")
    assert "preview" in host.evaluate("shareActivity().calls")
    assert "preview" not in second.evaluate("shareActivity().calls")
    guest.mouse.down()
    guest.mouse.move(bounds["x"]+x+50, bounds["y"]+y+35, steps=5)
    expect(host.locator("#shared-pointers [data-member='1'] rect[stroke-dasharray]")).to_be_visible()
    guest.mouse.up()
    guest.mouse.move(10, 10)
    expect(host.locator("#shared-pointers [data-member='1']")).to_have_count(0)
    moved = invoke(guest, "call", name="canvas_read", arguments={"ids": ["flow-submit"], "detail": "full"})
    at = moved["objects"][0]["object"]["at"]
    assert at != node["at"]
    for page in [host, second]:
        page.wait_for_function("""async at => {
          const res = await desktopTest(["call",{name:"canvas_read",arguments:{ids:["flow-submit"],detail:"full"}}]);
          const point = res.objects[0].object.at;
          return point.x === at.x && point.y === at.y;
        }""", arg=at, timeout=5000)
    second.locator("#desktop-share").click()
    second.locator("#share-stop").click()
    expect(host.locator("#shared-pointers [data-member='2']")).to_have_count(0)
    expect(host.locator("#desktop-share")).to_contain_text("2 人在线")
    expect(guest.locator("#desktop-share")).to_contain_text("2 人在线")
    third = new(3, "98.76.53")
    third.set_viewport_size({"width": 934, "height": 666})
    expect(third.locator("#share-name")).to_have_value("小竹")
    # The new member's first preview overtakes the reliable roster.
    host.evaluate("window.holdRoster=true")
    third.locator("#share-join").click()
    warning = third.locator(".share-version")
    for text in ["版本不同", "本机 98.76.53", "主持人 98.76.54", "无法同步"]:
        expect(warning).to_contain_text(text)
    assert not project_payload(invoke(third, "snapshot")["encoded"])["document"]["order"]
    third.locator("#desktop-share-panel").screenshot(path="dist/qa/sharing/version.png")
    third.locator("#share-continue").click()
    expect(guest.locator("#desktop-share")).to_contain_text("3 人在线")
    guest.locator("#share-roster-toggle").hover()
    expect(person(guest, 0).locator(".share-ip")).to_contain_text("10.0.0.1")
    expect(person(guest, 3)).to_contain_text("范围")
    expect(person(guest, 3)).to_contain_text("小竹 #3")
    expect(host.locator(".share-version")).to_contain_text("成员 3 98.76.53")
    print("Verified required names, a cross-window default, temporary names, version review, cancellation and old hosts.")
    guest.mouse.move(10, 10)
    dock.click()
    host.mouse.move(100, 300)
    expect(person(host, 3)).to_contain_text("fd00::4")
    expect(person(host, 3)).to_contain_text("范围")
    person(host, 3).hover()
    expect(host.locator("#shared-view-bounds")).to_have_css("pointer-events", "none")
    host.screenshot(path="dist/qa/sharing/roster.png")
    host.locator(".share-invite-actions button").last.click()
    expect(host.locator(".share-invite-actions")).to_contain_text("已复制")
    revision = read(host)["revision"]
    # A presenter must not move an editor out from under an unfinished draft.
    target = invoke(third, "call", name="canvas_view", arguments={"action": "locate", "ids": ["flow-submit"]})["viewport"]
    third.locator("#canvas").click(position={
        "x": target["offset"]["x"] + target["zoom"] * (at["x"] + node["width"] / 2),
        "y": target["offset"]["y"] + target["zoom"] * (at["y"] + node["height"] / 2),
    })
    inspector = third.locator("#mind-quick-panel")
    if not inspector.is_visible():
        third.locator("#toggle-mind-properties").click()
    expect(inspector).to_be_visible()
    rail = third.locator("#shared-roster").bounding_box()
    assert rail["x"] + rail["width"] <= inspector.bounding_box()["x"]
    third.locator("#canvas").press("F2")
    text = third.locator(".node-editor textarea")
    expect(text).to_be_focused()
    draft_view = read(third)["viewport"]
    action(host, 3, "主持").click()
    expect(action(host, 3, "结束主持")).to_be_visible()
    expect(third.locator(".share-tracking")).to_contain_text("跟随 主持人")
    wheel(host)
    wheel(host, True)
    expect(text).to_be_focused()
    assert read(third)["viewport"]["offset"] == draft_view["offset"]
    text.press("Escape")
    aligned(third, host)
    # Keep one camera IPC in flight through a burst. The final sample must
    # arrive even if the presenter stops moving before the stall clears.
    host.evaluate("window.holdViews=true")
    wheel(host)
    host.wait_for_function("() => !!window.resumeView")
    for _ in range(6):
        wheel(host)
    host.evaluate("window.holdViews=false;window.resumeView()")
    aligned(third, host)
    third.set_viewport_size({"width": 880, "height": 620})
    wheel(host)
    aligned(third, host)
    wheel(third)
    expect(action(host, 3, "主持")).to_be_visible()
    expect(third.locator(".share-notice")).to_have_count(0)
    third.locator("#canvas").press("Escape")
    # The Pro theme button is available at 840 px and wider.
    theme = third.locator("#desktop-theme-toggle")
    if third.locator("html").get_attribute("data-workspace-theme") != "dark":
        theme.click()
    third.set_viewport_size({"width": 400, "height": 420})
    third.locator("#share-roster-toggle").click()
    expect(person(third, 1)).to_contain_text("10.0.0.2")
    expect(third.locator("html")).to_have_attribute("data-workspace-theme", "dark")
    assert third.locator("#share-roster-list").evaluate("""e => {
      const r=e.getBoundingClientRect();
      return r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight &&
        e.querySelector("ul").scrollWidth<=e.querySelector("ul").clientWidth;
    }""")
    third.screenshot(path="dist/qa/sharing/roster-small-dark.png")
    third.keyboard.press("Escape")
    third.set_viewport_size({"width": 880, "height": 620})
    theme.click()
    action(host, 1, "跟随").click()
    expect(host.locator(".share-notice")).to_contain_text("林同学 #1")
    wheel(guest, True)
    aligned(host, guest)
    action(host, 1, "退出跟随").click()
    guest.locator("#share-roster-toggle").click()
    expect(person(guest, 3)).to_contain_text("fd00::4")
    action(guest, 3, "主持").click()
    expect(action(guest, 3, "结束主持")).to_be_visible()
    wheel(guest)
    aligned(third, guest)
    third.locator(".share-tracking").click()
    expect(action(guest, 3, "主持")).to_be_visible()
    action(guest, 3, "主持").click()
    expect(action(guest, 3, "结束主持")).to_be_visible()
    third.locator("#canvas").focus()
    third.keyboard.press("Escape")
    expect(action(guest, 3, "主持")).to_be_visible()
    action(guest, 3, "跟随").click()
    wheel(third, True)
    aligned(guest, third)
    expect(action(guest, 3, "退出跟随")).to_be_visible()
    assert read(host)["revision"] == revision
    verify_roster_placement(third)
    third.locator("#desktop-share").click()
    third.locator("#share-stop").click()
    expect(person(guest, 3)).to_have_count(0)
    expect(guest.locator("#shared-roster [aria-pressed=true]:not(#share-roster-toggle)")).to_have_count(0)
    third.close()
    print("Verified online roster, connection IPs, shared bounds, follower zoom, resize, takeover and disconnect.")
    waiting = new(4, "98.76.52")
    waiting.set_viewport_size({"width": 350, "height": 420})
    waiting.locator("#share-name").fill("临时成员" * 6)
    assert waiting.locator("#desktop-share-panel").evaluate("panel=>panel.scrollWidth<=panel.clientWidth")
    waiting.locator("#share-join").click()
    expect(waiting.locator("#share-continue")).to_be_visible()
    host.locator("#desktop-share").click()
    host.locator("#share-stop").click()
    expect(waiting.locator("#share-continue")).to_have_count(0)
    expect(waiting.locator(".share-message")).to_contain_text("无法加入")
    assert not project_payload(invoke(waiting, "snapshot")["encoded"])["document"]["order"]
    waiting.close()
    expect(guest.locator("#desktop-share")).to_have_text("共享")
    toolbar_action(guest).click()
    guest.locator("#desktop-settings").get_by_role("button", name="共享", exact=True).click()
    guest.get_by_role("region", name="共享", exact=True).get_by_role("button", name="清除").click()
    expect(guest.locator("#share-default-name")).to_have_value("")
    guest.keyboard.press("Escape")
    for page in [host, guest]:
        expect(page.locator("#shared-roster")).to_have_count(0)
    synced(guest, "主持人修改")
    assert host.evaluate("shareActivity().listeners") == idle["listeners"]
    before = host.evaluate("shareActivity().calls.length")
    change(host, "共享结束后的编辑")
    host.mouse.move(360, 280)
    assert invoke(host, "snapshot")["ok"]
    assert host.evaluate("shareActivity().calls.length") == before
    print("Verified no sharing resources or IPC on normal open/edit/snapshot, and listener cleanup after stop.")
    host.locator("#desktop-share").click()
    expect(toggle).to_be_checked()
    host.locator(".share-setup .share-settings > summary").click()
    host.locator("#share-scope").select_option("local")
    expect(toggle).to_have_count(0)
    before = host.evaluate("shareActivity().calls.length")
    host.locator("#share-host").click()
    expect(host.locator("#share-heading")).to_have_text("仅本机共享")
    expect(host.locator("#share-link")).to_have_count(0)
    expect(host.locator("#share-client-tab")).to_have_count(0)
    expect(web).to_have_value("http://127.0.0.1:45871/join#" + token)
    expect(host.locator(".share-addresses code")).to_have_text("127.0.0.1")
    assert "mapping" not in host.evaluate("n=>shareActivity().calls.slice(n)", before)
    host.locator("#share-add-local").click()
    expect(host.locator("#desktop-share-panel")).not_to_be_visible()
    assert host.evaluate("window.openedMember")
    host.evaluate("window.openedMember=false")
    dock.click()
    expect(host.locator(".share-invite-actions button")).to_have_count(2)
    host.get_by_role("button", name="本机加入").click()
    assert host.evaluate("window.openedMember")
    for page in [host,guest,second]:
        page.close()
    verify_shared_files(new, invoke)
    assert not errors, errors
    print("Verified desktop invites, three editors, two-way changes, live pointer and drag previews, leave and stop.")
