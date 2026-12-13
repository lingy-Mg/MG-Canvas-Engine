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
        const info = {link: "mgcanvas://join/v1?port=51000&ip=10.0.0.1&token=test", port: 51000,
                      ips: ["10.0.0.1", "fd00::1"]};
        let active, pending;
        const queued = [];
        const event = message => {
          if (pending) {const next = pending;pending = undefined;next(message);}
          else queued.push(message);
        };
        bus.onmessage = ({data}) => { if (active && data.target === id) event(data.value); };
        const send = (target,kind,data) => bus.postMessage({target,value:{kind,peer:id,data}});
        window.shareTest = async action => {
          const {kind,peer,data} = action;
          calls.push(kind);
          if (kind === "pending") return id ? {ips:info.ips,port:info.port,localOnly:false} : null;
          if (kind === "open") {
            if (action.link !== info.link) throw Error();
            window.openedInvitation = action.link;
            return;
          }
          if (kind === "host") {
            active = action.id;
            return action.localOnly ? {ips:["127.0.0.1"],port:51001,localOnly:true} : info;
          }
          if (kind === "join") {
            if ("link" in action) throw Error("A member must use its native window invitation");
            active = action.id;
            event({kind:"connected",peer:0});send(0,"connected");
            return null;
          }
          if (action.id !== active) throw Error("Wrong window session");
          if (kind === "openLocal") {window.openedMember = true;return;}
          if (kind === "receive") return queued.shift() || new Promise(resolve=>{pending=resolve;});
          if (kind === "send") send(peer,"data",data);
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
    host.locator("#share-host").click()
    host.wait_for_function("n => shareActivity().listeners > n", arg=idle["listeners"])
    link = host.locator("#share-link").input_value()
    assert link.startswith("mgcanvas://join/")
    host.keyboard.press("Escape")
    expect(host.locator("#desktop-share")).to_contain_text("1 人在线")

    launcher = context.new_page()
    launcher.goto(url + "?window=project-share-0")
    launcher.locator("#desktop-share").click()
    launcher.locator("#share-input").fill(link)
    launcher.get_by_role("button", name="在新窗口打开").click()
    assert launcher.evaluate("window.openedInvitation") == link
    guest = new(1)
    expect(guest.locator("#share-join")).to_be_visible()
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
    guest.mouse.down()
    guest.mouse.move(bounds["x"]+x+50, bounds["y"]+y+35, steps=5)
    expect(host.locator("#shared-pointers [data-member='1'] rect[stroke-dasharray]")).to_be_visible()
    guest.mouse.up()
    guest.mouse.move(10, 10)
    expect(host.locator("#shared-pointers [data-member='1']")).to_have_count(0)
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
    host.locator("#share-local").click()
    expect(host.locator("#share-heading")).to_have_text("仅本机共享")
    expect(host.locator("#share-link")).to_have_count(0)
    expect(host.locator(".share-addresses code")).to_have_text("127.0.0.1")
    host.locator("#share-add-local").click()
    expect(host.locator("#desktop-share-panel")).not_to_be_visible()
    assert host.evaluate("window.openedMember")
    for page in [host,guest,second]:
        page.close()
    assert not errors, errors
    print("Verified desktop invites, three editors, two-way changes, live pointer and drag previews, leave and stop.")
