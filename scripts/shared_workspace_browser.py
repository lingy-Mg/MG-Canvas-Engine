"""Exercise the shared desktop UI across isolated workbenches with simulated Tauri IPC."""
import json
import uuid

from playwright.sync_api import expect


def verify_shared_workbench(context, url, invoke, encoded):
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
                      ips: ["10.0.0.1", "fd00::1"]};
        const external = {ip:"198.51.100.20",port:53008};
        const mapped = {...info,external,link:info.link+"&wan="+external.ip+":"+external.port};
        let active, pending;
        const queued = [];
        const event = message => {
          if (pending) {const next = pending;pending = undefined;next(message);}
          else queued.push(message);
        };
        bus.onmessage = ({data}) => { if (active && data.target === id) event(data.value); };
        // One upgraded guest and one v1 guest share the same host.
        const send = (target,kind,data) => bus.postMessage({target,value:{kind,peer:id,data,realtime:id!==2&&target!==2}});
        window.shareTest = async action => {
          const {kind,peer,data} = action;
          calls.push(kind);
          if (kind === "pending") return id ? {ips:info.ips,port:info.port,localOnly:false,external} : null;
          if (kind === "open") {
            if (action.link !== mapped.link) throw Error();
            window.openedInvitation = action.link;
            return;
          }
          if (kind === "host") {
            active = action.id;
            return action.localOnly ? {ips:["127.0.0.1"],port:45871,localOnly:true} : info;
          }
          if (kind === "join") {
            if ("link" in action) throw Error("A member must use its native window invitation");
            active = action.id;
            event({kind:"connected",peer:0,realtime:id!==2});send(0,"connected");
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
          if (kind === "send") send(peer,"data",data);
          if (kind === "preview") {
            if (id===2) throw Error("unexpected extension");
            const other = id ? 0 : 1;
            if (other!==action.member) send(other,"preview","["+data+"]");
          }
          if (kind === "disconnect") send(peer,"left");
          if (kind === "stop") {active = null;for (const other of id ? [0] : [1,2]) send(other,"left");}
        };
      }
    }""")
    errors = []
    context.on("weberror", lambda error: errors.append(str(error.error)))

    def new(member):
        page = context.new_page()
        page.goto(url + "?window=project-share-" + str(member))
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

    host = new(0)
    result = invoke(host, "open", fileName="协作.mgcanvas", encoded=encoded, fileId="host")
    assert result["ok"], result
    change(host, "未共享的本地编辑")
    host.mouse.move(240, 290)
    assert invoke(host, "snapshot")["ok"]
    expect(host.locator("#desktop-share-panel")).to_have_count(0)
    idle = host.evaluate("shareActivity()")
    assert not idle["calls"] and not idle["resources"], idle
    host.locator("#desktop-share").click()
    expect(host.locator("#share-host")).to_be_visible()
    host.wait_for_function("shareActivity().resources.length === 2")
    opened = host.evaluate("shareActivity()")
    assert opened["listeners"] == idle["listeners"] and not opened["calls"], opened
    toggle = host.locator("#share-map")
    expect(toggle).to_be_checked()
    expect(host.locator("#share-local")).to_have_count(0)
    expect(host.locator(".share-title")).to_contain_text("协作")
    expect(host.locator("#desktop-share-panel")).to_contain_text("真实 IP")
    host.locator("#share-join-tab").click()
    expect(host.locator("#share-host")).to_have_count(0)
    expect(host.locator("#share-input")).to_be_focused()
    expect(host.get_by_role("button", name="在新窗口打开")).to_be_disabled()
    host.get_by_role("button", name="发起共享").click()
    expect(toggle).to_be_checked()
    host.locator(".share-firewall summary").click()
    expect(host.locator(".share-firewall")).to_contain_text("45870–45889")
    host.locator(".share-firewall summary").click()
    assert not host.evaluate("shareActivity().calls")
    host.locator("#share-host").click()
    host.wait_for_function("n => shareActivity().listeners > n", arg=idle["listeners"])
    expect(host.locator(".share-map-status")).to_contain_text("198.51.100.20:53008")
    expect(host.locator(".share-map-status")).to_contain_text("本机 45870")
    assert "&wan=" in host.locator("#share-link").input_value()
    host.evaluate("Object.defineProperty(navigator.clipboard,'writeText',{value:async text=>{window.copiedInvite=text}})")
    host.locator("#share-copy").click()
    expect(host.locator("#share-copy")).to_have_text("已复制")
    assert host.evaluate("window.copiedInvite") == host.locator("#share-link").input_value()
    manual = host.locator("#share-manual")
    expect(toggle).not_to_be_visible()
    host.locator(".share-settings summary").first.click()
    manual.click()
    expect(host.locator(".share-map-status")).to_be_empty()
    expect(host.locator("#share-copy")).to_have_text("复制链接")
    expect(toggle).not_to_be_checked()
    expect(host.locator("#share-copy")).to_be_disabled()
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
    launcher.close()
    guest.locator("#share-join").click()
    expect(guest.locator("#desktop-share")).to_contain_text("2 人在线")
    assert read(guest)["objects"][0]["label"] == read(host)["objects"][0]["label"]
    assert guest.evaluate("desktopTestFiles.bindings") == []

    second = new(2)
    second.locator("#share-join").click()
    for page in [host, guest, second]:
        expect(page.locator("#desktop-share")).to_contain_text("3 人在线")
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
        expect(page.locator("#shared-pointers [data-member='1'] text")).to_contain_text("成员 1")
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
    host.locator("#desktop-share").click()
    host.locator("#share-stop").click()
    expect(guest.locator("#desktop-share")).to_have_text("共享")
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
    host.locator(".share-firewall summary").click()
    host.locator("#share-scope").select_option("local")
    expect(toggle).to_have_count(0)
    before = host.evaluate("shareActivity().calls.length")
    host.locator("#share-host").click()
    expect(host.locator("#share-heading")).to_have_text("仅本机共享")
    expect(host.locator("#share-link")).to_have_count(0)
    expect(host.locator(".share-addresses code")).to_have_text("127.0.0.1")
    assert "mapping" not in host.evaluate("n=>shareActivity().calls.slice(n)", before)
    host.locator("#share-add-local").click()
    expect(host.locator("#desktop-share-panel")).not_to_be_visible()
    assert host.evaluate("window.openedMember")
    for page in [host,guest,second]:
        page.close()
    assert not errors, errors
    print("Verified desktop invites, three editors, two-way changes, live pointer and drag previews, leave and stop.")
