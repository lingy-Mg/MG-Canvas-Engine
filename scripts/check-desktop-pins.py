"""Run after desktop:assets. Chrome simulates only the Windows window manager and file binding."""
import json
from pathlib import Path
import runpy
from urllib.parse import urljoin

from playwright.sync_api import expect, sync_playwright

from project_test_utils import project_payload
from workspace_browser_controls import professional_context, toolbar_action


bridge = runpy.run_path(str(Path(__file__).with_name("check-react-browser.py")))


def invoke(page, action, **args):
    result = page.evaluate("""request => Promise.race([
      desktopTest(request), new Promise((_,reject)=>setTimeout(()=>reject(Error(request[0])),8000))
    ])""", [action, args])
    assert result["ok"], result
    return result


def mount(context):
    request, url = bridge["desktop_route"]()
    context.route("**/*", request)
    bridge["install_windows_bridge"](context)
    context.add_init_script("""{
      const pins=new Map();
      window.pinJobs=[];
      window.snapSide="left";
      const post=BroadcastChannel.prototype.postMessage;
      window.pinFrames={};
      // Monitor actual crop encodes without adding a timing threshold to CI.
      const work=Worker.prototype.postMessage, stop=Worker.prototype.terminate;
      window.pinEncoders=new Set();
      window.pngMs=[];
      Worker.prototype.postMessage=function(...args){
        if(args[0] instanceof ImageBitmap){
          const start=performance.now();
          pinEncoders.add(this);
          this.addEventListener("message",e=>{
            if(e.data?.type==="image/png")pngMs.push(performance.now()-start);
          },{once:true});
        }
        return work.apply(this,args);
      };
      Worker.prototype.terminate=function(){pinEncoders.delete(this);return stop.call(this);};
      BroadcastChannel.prototype.postMessage=function(data){
        if(data?.kind==="frame")pinFrames[this.name]=(pinFrames[this.name]||0)+1;
        return post.call(this,data);
      };
      window.desktopPinTest=async args=>{
        pinJobs.push(args);
        const {action,pin,id}=args;
        if(action==="displays")return [
          {id:"screen-1",name:"DISPLAY1",primary:true,x:0,y:0,width:1920,height:1080},
          {id:"screen-2",name:"DISPLAY2",primary:false,current:true,x:-1440,y:-387,width:1440,height:2560}
        ];
        if(action==="list")return Array.from(pins.values());
        if(action==="create"||action==="update"){
          pins.set(pin.id,pin);
          return pin;
        }
        if(action==="previewDrag")return snapSide;
        if(action==="dropDrag"){
          const next={...pins.get(id),collapsed:!!snapSide};
          if(snapSide){
            next.mode="edge";next.side=snapSide;next.display="screen-1";next.anchor=args.point;
          }else{
            if(next.mode==="edge")next.mode="top";
            delete next.display;delete next.anchor;
          }
          pins.set(id,next);
          return next;
        }
        if(action==="geometry"||action==="restore"||action==="cancelDrag")return pins.get(pin?.id??id);
        if(action==="remove")pins.delete(id);
        return null;
      };
    }""")
    page = context.new_page()
    page.set_default_timeout(5000)
    page.goto(url)
    expect(page.locator("#canvas")).to_be_visible()
    return page


def open_panel(page):
    page.locator("#desktop-start").click()
    page.locator('#desktop-file-center [data-workbench-command="desktop-pins"]').click()
    panel = page.locator("#desktop-pins")
    expect(panel).to_be_visible()
    return panel


def check_embedded_controls(browser):
    with professional_context(browser, locale="zh-CN", viewport=dict(width=920, height=550)) as context:
        page = mount(context)
        if page.locator("#practice-dismiss").is_visible():
            page.locator("#practice-dismiss").click()
        page.evaluate("""() => {
          const pinCommand = desktopPinTest;
          let enterAttempts = 0;
          window.desktopPinTest = async args => {
            const {action} = args;
            if (!action.startsWith("embed")) return pinCommand(args);
            pinJobs.push(args);
            if (action === "embedEnter" && ++enterAttempts === 1) throw Error("Desktop unavailable");
            return {embedded: !["embedEdit", "embedExit"].includes(action), editing: action==="embedEdit"};
          };
        }""")
        toggle = page.locator("#desktop-embed")
        toolbar_action(page, "#desktop-embed").click()
        page.wait_for_function("pinJobs.some(j => j.action === 'embedEnter')")
        expect(page.locator("#desktop-more")).to_be_visible()
        expect(page.locator("#embed-controls")).to_be_hidden()
        toolbar_action(page, "#desktop-embed").click()
        expect(page.locator("#embed-controls")).to_be_visible()
        page.locator("#canvas").hover()
        for control in ("#embed-settings", "#desktop-settings-open", "#desktop-theme-toggle", "#desktop-history",
                        "#desktop-announcement-toggle", "#board-find", "#customize-dock", ".dock-history"):
            expect(page.locator(control)).to_be_hidden()
        page.locator("#embed-edit").click()
        expect(page.locator("#board-find")).to_be_hidden()
        page.locator("#canvas").press("Control+f")
        expect(page.locator("#board-find")).to_be_visible()
        expect(page.locator("#board-search-input")).to_be_focused()
        page.keyboard.press("Escape")
        expect(page.locator("#board-find")).to_be_hidden()
        toolbar_action(page).click()
        page.locator('[data-settings-page="project"]').click()
        dock = page.locator("#desktop-auto-dock")
        expect(dock).to_have_attribute("aria-checked", "false")
        dock.click()
        page.locator("#desktop-settings .settings-close button").click()
        page.locator("#desktop-close").click()
        page.wait_for_function("pinJobs.some(j => j.action === 'embedReturn' && j.dock)")
        page.locator("#canvas").press("Control+f")
        expect(page.locator("#board-search")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.locator("#board-search")).to_be_hidden()
        page.locator("#canvas").press("p")
        expect(page.locator("#ink-tools")).to_be_visible()
        for width in (920, 560, 400, 320):
            page.set_viewport_size(dict(width=width, height=360))
            page.mouse.move(80, 180)
            for control in ("#embed-grip", "#embed-edit", "#embed-exit", "#zoom-in", "#zoom-out", "#fit"):
                page.locator(control).hover()
            grip = page.locator("#embed-grip").bounding_box()
            assert page.locator("#ink-tools").bounding_box()["y"] >= grip["y"] + grip["height"]
        page.locator("#embed-grip").hover()
        page.mouse.down()
        page.mouse.move(95, 70)
        page.keyboard.press("Escape")
        page.mouse.up()
        page.wait_for_function("pinJobs.some(j => j.action === 'embedCancel')")
        assert not page.evaluate("pinJobs.some(j => ['embedEnd','create'].includes(j.action))")
        page.locator("#embed-edit").click()
        expect(toggle).to_have_attribute("aria-pressed", "true")
        toolbar_action(page, "#desktop-embed").click()
        expect(toggle).to_have_attribute("aria-pressed", "false")
        expect(page.locator("#embed-controls")).to_be_hidden()


def check_picker(browser):
    with browser.new_context(locale="zh-CN", viewport=dict(width=680, height=550)) as context:
        page = mount(context)
        page.locator("#canvas").click(button="right", position=dict(x=220, y=200))
        page.locator('#arrange-menu [data-menu-key="desktop-pins"]').click()
        panel = page.locator("#desktop-pins")
        expect(panel.locator(".pin-modes button")).to_have_count(3)
        panel.locator("#desktop-pin-draw").click()
        area = page.locator("#desktop-pin-crop")
        expect(area).to_be_visible()
        page.keyboard.press("Escape")
        expect(panel).to_be_visible()
        page.keyboard.press("Escape")
        expect(panel).to_be_hidden()
        page.set_viewport_size(dict(width=400, height=420))
        top = toolbar_action(page, "#desktop-always-on-top")
        expect(top).to_have_accessible_name("始终置顶")
        expect(top).to_have_attribute("aria-pressed", "false")
        expect(page.locator("#desktop-close")).to_be_in_viewport(ratio=1)
        top.click()
        expect(top).to_have_attribute("aria-pressed", "true")
        assert page.evaluate("desktopTestFiles.alwaysOnTop")
        toolbar_action(page, "#desktop-always-on-top").click()
        expect(top).to_have_attribute("aria-pressed", "false")
        assert not page.evaluate("desktopTestFiles.alwaysOnTop")
        panel = open_panel(page)
        assert panel.evaluate("node=>node.scrollWidth<=node.clientWidth")
        expect(panel).to_contain_text("未保存的画板会先提示选择保存位置。")

        def choose_region(attempt):
            panel.locator("#desktop-pin-draw").click()
            drag(page, (240, 240), (60, 95))
            area.locator(".primary").click()
            page.wait_for_function("n=>desktopTestFiles.saves.length===n", arg=attempt)
            assert page.evaluate("desktopTestFiles.saves.at(-1).mode") == "choose"
            assert not page.evaluate('pinJobs.some(j=>j.action==="create")')

        choose_region(1)
        page.evaluate("desktopTestFiles.finish(null)")
        expect(panel.locator('[role="alert"]')).not_to_be_empty()
        assert not page.evaluate('pinJobs.some(j=>j.action==="create")')
        choose_region(2)
        page.evaluate("desktopTestFiles.finish({fileId:'saved-pin',fileName:'临时记事.mgcanvas'})")
        expect(panel).to_be_hidden()
        jobs = page.evaluate('pinJobs.filter(j=>j.action==="create")')
        assert len(jobs) == 1 and jobs[0]["fileId"] == "saved-pin", jobs

        # The owner can still locate a transparent, click-through window.
        # Give the second region the same dimensions to distinguish by position.
        panel = open_panel(page)
        assert not page.evaluate('pinJobs.some(j=>j.action==="displays")')
        panel.locator('[data-mode="edge"]').press("Enter")
        draft = panel.locator("#desktop-pin-placement")
        draft_screen = draft.locator('[data-action="display"]')
        draft_edge = draft.locator('[data-action="side"]')
        expect(draft_screen.locator("option")).to_have_count(3)
        expect(draft_screen.locator("option").nth(1)).to_contain_text("DISPLAY1 · 主屏幕")
        expect(draft_screen.locator("option").nth(2)).to_contain_text("DISPLAY2 · 1440 × 2560")
        expect(draft_screen).to_have_value("")
        expect(draft_edge).to_have_value("right")
        first, second = draft_screen.evaluate("s=>Array.from(s.options, o=>o.value).slice(1)")
        assert (first, second) == ("screen-1", "screen-2")
        layout = draft.get_by_role("group", name="显示器布局")
        landscape = layout.locator('button[value="screen-1"]')
        portrait = layout.locator('button[value="screen-2"]')
        expect(portrait).to_have_attribute("aria-pressed", "true")
        expect(landscape).to_have_attribute("aria-pressed", "false")
        expect(layout).to_have_attribute("data-side", "right")
        # The portrait screen starts at (-1440, -387) with no horizontal gap.
        a, b = landscape.bounding_box(), portrait.bounding_box()
        scale = b["height"] / 2560
        assert scale > 0 and abs(a["x"] - b["x"] - 1440 * scale) < 1, (a, b)
        assert abs(a["y"] - b["y"] - 387 * scale) < 1, (a, b)
        assert abs(a["width"] - 1920 * scale) < 1 and abs(a["height"] - 1080 * scale) < 1
        assert abs(b["width"] - 1440 * scale) < 1
        landscape.click()
        expect(draft_screen).to_have_value(first)
        expect(landscape).to_have_attribute("aria-pressed", "true")
        portrait.click()
        expect(draft_screen).to_have_value(second)
        expect(portrait).to_have_attribute("aria-pressed", "true")
        expect(landscape).to_have_attribute("aria-pressed", "false")
        draft_edge.select_option("top")
        expect(layout).to_have_attribute("data-side", "top")
        panel.locator('[data-mode="top"]').click()
        expect(draft).to_be_hidden()
        panel.locator('[data-mode="edge"]').click()
        expect(draft_screen).to_have_value(second)
        expect(draft_edge).to_have_value("top")
        assert page.evaluate('pinJobs.filter(j=>j.action==="displays").length') == 1
        panel.locator("#desktop-pin-draw").click()
        drag(page, (365, 290), (185, 145))
        area.locator(".primary").click()
        expect(panel).to_be_hidden()
        created = page.evaluate('pinJobs.filter(j=>j.action==="create").at(-1).pin')
        assert (created["mode"], created["display"], created["side"]) == ("edge", second, "top")
        panel = open_panel(page)
        rows = panel.locator(".pin-row")
        expect(rows).to_have_count(2)
        assert panel.evaluate("node=>node.scrollWidth<=node.clientWidth")
        target = rows.last
        monitor = target.locator('[data-action="display"]')
        edge = target.locator('[data-action="side"]')
        expect(rows.first.locator(".pin-edge")).to_have_count(0)
        expect(monitor).to_have_value(second)
        expect(edge).to_have_value("top")
        monitor.focus()
        monitor.select_option(first)
        expect(monitor).to_be_focused()
        layout = target.locator(".pin-display-map")
        expect(layout.locator('[aria-pressed="true"]')).to_have_attribute("value", first)
        for screen, key in ((second, "Enter"), (first, "Space")):
            button = layout.locator(f'button[value="{screen}"]')
            button.press(key)
            expect(button).to_be_focused()
            expect(button).to_have_attribute("aria-pressed", "true")
            expect(monitor).to_have_value(screen)
            expect(edge).to_have_value("top")
        for side in ("left", "bottom", "right"):
            edge.focus()
            edge.select_option(side)
            expect(edge).to_be_focused()
            expect(monitor).to_have_value(first)
            expect(layout).to_have_attribute("data-side", side)
            latest = page.evaluate('pinJobs.filter(j=>j.action==="update").at(-1).pin')
            assert (latest["id"], latest["display"], latest["side"]) == (created["id"], first, side)
        assert page.evaluate('pinJobs.filter(j=>j.action==="displays").length') == 2
        for flag in ("transparent", "pass"):
            box = target.locator(f'[data-action="{flag}"]')
            box.press("Space")
            expect(box).to_be_checked()
            expect(box).to_be_focused()
        mode = target.locator('[data-action="mode"]')
        mode.focus()
        mode.select_option("desk")
        expect(mode).to_be_focused()
        expect(target.locator(".pin-edge")).to_have_count(0)
        expect(target.locator("input:checked")).to_have_count(2)
        saved = page.evaluate('pinJobs.filter(j=>j.action==="update").at(-1).pin')
        assert saved["mode"] == "desk" and saved["passThrough"] and saved["transparent"]
        assert saved["id"] != jobs[0]["pin"]["id"]
        offsets = []
        for row in (rows.last, rows.first):
            if offsets:
                open_panel(page)
            row.locator('[data-action="locate"]').press("Enter")
            expect(panel).to_be_hidden()
            expect(page.locator("#canvas")).to_be_focused()
            offsets.append(invoke(page, "call", name="canvas_read")["viewport"]["offset"]["x"])
        assert offsets[0] < offsets[1], offsets
        assert page.evaluate('pinJobs.filter(j=>j.action==="update").length') == 9
        open_panel(page)
        expect(target.locator("input:checked")).to_have_count(2)
        target.locator('[data-action="remove"]').press("Enter")
        expect(rows).to_have_count(1)
        expect(panel.locator("#desktop-pin-draw")).to_be_focused()


def drag(page, start, end):
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(*end, steps=5)
    page.mouse.up()


def open_child(page, channel):
    child = page.context.new_page()
    child.set_viewport_size(dict(width=360, height=330))
    child.set_default_timeout(5000)
    child.add_init_script("window.__MG_PIN__=" + json.dumps(channel))
    child.goto(urljoin(page.url, "/pin.html"))
    image = child.locator("#sheet img")
    expect(image).to_be_visible()
    image.evaluate("img=>img.decode()")
    expect(child.locator("button:visible,select:visible,textarea:visible")).to_have_count(0)
    return child


def check_sync(browser):
    errors = []
    with professional_context(browser, viewport=dict(width=1200, height=800), device_scale_factor=1.5) as context:
        context.on("page", lambda p: p.on("pageerror", lambda error: errors.append(str(error))))
        context.add_init_script("""if (window === top && location.pathname === '/index.html')
          localStorage.setItem('mg-canvas:shortcuts:v1', JSON.stringify({'desktop-always-on-top':['Ctrl+Shift+F8']}))""")
        page = mount(context)
        project = {"format": "mg-canvas.project", "version": 3, "id": "pin-test", "objects": [
            {"id": "note", "kind": "shape", "at": {"x": -80, "y": -40},
             "width": 160, "height": 80, "label": "现场准备"}
        ]}
        invoke(page, "open", fileName="换书日.mgcanvas", encoded=json.dumps(project), fileId="pin-project")
        view = invoke(page, "call", name="canvas_read")["viewport"]
        canvas = page.locator("#canvas")
        at = canvas.bounding_box()
        x, y = (round(at[k] + view["offset"][k]) for k in ("x", "y"))
        panel = open_panel(page)
        panel.locator(".pin-login input").check()
        expect(panel.locator(".pin-login input")).to_be_enabled()
        assert page.evaluate("async()=> (await __TAURI_INTERNALS__.invoke('desktop_project_settings',{})).pinStartAtLogin")
        panel.locator('[data-mode="top"]').click()
        panel.locator("#desktop-pin-draw").click()
        crop = page.locator("#desktop-pin-crop")
        drag(page, (x + 140, y + 95), (x - 140, y - 95))
        expect(crop.locator(".pin-frame")).to_be_visible()
        # Cancelling a second gesture keeps the first rectangle.
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 40, y + 65, steps=3)
        page.keyboard.press("Escape")
        page.mouse.up()
        crop.locator(".primary").click()
        expect(panel).to_be_hidden()
        job = page.evaluate('pinJobs.find(j=>j.action==="create")')
        assert job["fileId"] == "pin-project" and job["pin"]["mode"] == "top", job
        region, zoom = job["pin"]["region"], view["zoom"]
        assert abs(region["width"] * zoom - 280) < 1 and abs(region["height"] * zoom - 190) < 1, region
        assert abs((region["x"] + region["width"] / 2) * zoom) < 1
        assert abs((region["y"] + region["height"] / 2) * zoom) < 1

        child = open_child(page, job["channel"])
        owner_top = page.locator("#desktop-always-on-top")
        expect(owner_top).to_have_attribute("aria-keyshortcuts", "Control+Shift+F8")
        for state in ("true", "false"):
            canvas.press("Control+Shift+F8")
            expect(owner_top).to_have_attribute("aria-pressed", state)
            assert not page.evaluate("pinJobs.some(j=>j.action==='update')")
        sheet = child.locator("#sheet")
        image = sheet.locator("img")
        expect(image).to_be_visible()
        assert image.evaluate("e=>e.naturalWidth*e.naturalHeight<=1504000")

        def pixels():
            return image.evaluate("""img=>{
                const c=document.createElement('canvas');
                c.width=img.naturalWidth;c.height=img.naturalHeight;
                c.getContext('2d').drawImage(img,0,0);
                return c.toDataURL();
            }""")

        original = pixels()

        # Keep a second, disjoint pin on an empty part of the board. Neither
        # pin needs a continuous stream and only the edited pin should redraw.
        open_panel(page).locator("#desktop-pin-draw").click()
        drag(page, (70, 125), (210, 240))
        crop.locator(".primary").click()
        expect(panel).to_be_hidden()
        other = page.evaluate('pinJobs.filter(j=>j.action==="create").at(-1)')
        assert other["channel"] != job["channel"]
        secondary = open_child(page, other["channel"])
        initial = page.evaluate("pinFrames")
        assert len(initial) == 2
        assert page.evaluate("pinEncoders.size===1 && pngMs.length===2")
        child.wait_for_timeout(1200)
        assert page.evaluate("pinFrames") == initial
        child.bring_to_front()

        def repaint(action):
            old = image.get_attribute("src")
            action()
            expect(image).not_to_have_attribute("src", old)
            image.evaluate("img=>img.decode()")

        sheet.dblclick()
        edit = child.locator("textarea")
        expect(edit).to_have_value("现场准备")
        edit.fill("来自固定窗口")
        repaint(child.locator("#save").click)
        expect(edit).to_be_hidden()

        def objects():
            doc = project_payload(invoke(page, "snapshot")["encoded"])["document"]
            return [doc["objects"][key] for key in doc["order"]]

        assert objects()[0]["label"] == "来自固定窗口"
        assert pixels() != original
        page.bring_to_front()
        repaint(lambda: canvas.press("Control+z"))
        assert objects()[0]["label"] == "现场准备"
        child.bring_to_front()
        sheet.dblclick()
        expect(edit).to_have_value("现场准备")
        child.locator("#cancel").click()
        child.keyboard.press("F1")
        expect(child.locator("#keys")).to_be_visible()
        child.locator("#dismiss").click()
        bounds = sheet.bounding_box()

        def point(x, y):
            return (bounds["x"] + x * bounds["width"], bounds["y"] + y * bounds["height"])

        def stroke(key, start=(.2, .12), end=(.5, .24)):
            child.keyboard.press(key)
            repaint(lambda: drag(child, point(*start), point(*end)))

        def undo():
            repaint(lambda: child.keyboard.press("Control+z"))

        # Delay two acknowledgements. The first board image must retire just
        # the first local preview, even after the next pen gesture starts.
        page.evaluate("""() => {
          const proto=BroadcastChannel.prototype, post=proto.postMessage;
          window.held=[];
          proto.postMessage=function(message) {
            if(message.kind==="frame") held.push(()=>post.call(this,message));
            else post.call(this,message);
          };
          window.resumeFrames=()=>{proto.postMessage=post;};
        }""")
        child.keyboard.press("p")
        for n, row_y in enumerate((.15, .85), start=1):
            drag(child, point(.15, row_y), point(.65, row_y))
            page.wait_for_function("n=>held.length===n", arg=n)

        def local_ink(top, bottom):
            child.wait_for_function("""([top,bottom])=>{
              const c=document.querySelector("#sheet canvas"),ctx=c.getContext("2d");
              const ink=y=>ctx.getImageData(c.width*.35,c.height*y-4,8,9).data.some((v,i)=>i%4===3&&v>0);
              return ink(.15)===top&&ink(.85)===bottom;
            }""", arg=[top, bottom])

        local_ink(True, True)
        repaint(lambda: page.evaluate("held.shift()()"))
        local_ink(False, True)
        repaint(lambda: page.evaluate("held.shift()()"))
        local_ink(False, False)
        page.evaluate("resumeFrames()")
        assert [item["kind"] for item in objects()[1:]] == ["ink", "ink"]
        undo()
        undo()
        stroke("p")
        assert objects()[-1]["kind"] == "ink"
        stroke("e")
        assert len(objects()) == 1
        undo()
        assert objects()[-1]["kind"] == "ink"
        undo()
        for key, kind in (("r", "shape"), ("l", "connector")):
            stroke(key)
            items = objects()
            assert len(items) == 2 and items[-1]["kind"] == kind
            undo()
        child.keyboard.press("t")
        child.mouse.click(*point(.25, .7))
        edit.fill("临时记录")
        repaint(lambda: child.keyboard.press("Control+Enter"))
        assert objects()[-1]["label"] == "临时记录"
        undo()
        stroke("v", (.5, .5), (.56, .54))
        assert objects()[0]["at"]["x"] > -80
        undo()
        assert objects()[0]["at"]["x"] == -80
        frames = page.evaluate("pinFrames")
        assert frames[job["channel"]] > initial[job["channel"]]
        assert frames[other["channel"]] == initial[other["channel"]], (initial, frames)
        times = sorted(page.evaluate("pngMs"))
        assert len(times) == sum(frames.values())
        print("PNG worker (ms), median / max:", round(times[len(times)//2], 1), "/", round(times[-1], 1))
        print("Frames in 1.2 s idle: 0. Frames after edits (active / unrelated):",
              frames[job["channel"]] - initial[job["channel"]], "/ 0")
        secondary.bring_to_front()
        secondary.mouse.move(-10,-10)
        toggle = secondary.locator("#pin-toggle")
        close = secondary.locator("#pin-close")
        expect(toggle).to_be_hidden()
        expect(close).to_be_hidden()
        expect(secondary.locator("#pin-grip")).to_be_hidden()
        secondary.locator("#sheet").hover()
        expect(secondary.locator("#pin-grip")).to_be_visible()
        expect(toggle).to_be_visible()
        expect(close).to_be_visible()
        for mode in ("desk","top"):
            toggle.click()
            expect(secondary.locator("#mode")).to_have_value(mode)
            expect(toggle).to_have_attribute("aria-pressed",str(mode=="top").lower())
        secondary.mouse.move(-10,-10)
        expect(toggle).to_be_hidden()
        expect(close).to_be_hidden()
        secondary.locator("#sheet").hover()
        close.click()
        page.wait_for_function("id=>pinJobs.some(j=>j.action==='remove'&&j.id===id)", arg=other["pin"]["id"])
        secondary.close()
        sheet.click(button="right")
        child.locator("#mode").click()
        child.locator('#mode option[value="edge"]').click()
        expect(child.locator("#tab")).to_be_visible()
        expect(child.locator("#tab")).to_have_accessible_name("展开 · 换书日")
        page.wait_for_function("pinEncoders.size===0")
        assert child.locator("#tab img").evaluate("img=>img.naturalWidth>0")
        expect(image).to_be_hidden()
        expect(child.locator("#pin-close")).to_be_hidden()
        tab = child.locator("#tab")
        handle = tab.bounding_box()
        tab_x, tab_y = handle["x"] + handle["width"]/2, handle["y"] + handle["height"]/2
        child.mouse.move(tab_x, tab_y)
        child.mouse.down()
        child.mouse.move(tab_x-2, tab_y+1)
        child.evaluate("()=>new Promise(requestAnimationFrame)")
        assert not page.evaluate("pinJobs.some(j=>j.action==='previewDrag')")
        child.mouse.move(tab_x-50, tab_y+5)
        expect(tab).to_have_attribute("data-side", "left")
        child.keyboard.press("Escape")
        child.mouse.up()
        page.wait_for_function("pinJobs.some(j=>j.action==='cancelDrag')")
        expect(tab).to_have_attribute("data-side", "right")
        assert not page.evaluate("pinJobs.some(j=>j.action==='dropDrag')")
        child.mouse.move(tab_x, tab_y)
        child.mouse.down()
        child.mouse.move(tab_x-30, tab_y+25)
        expect(tab).to_have_attribute("data-side", "left")
        child.mouse.up()
        page.wait_for_function("pinJobs.some(j=>j.action==='dropDrag')")
        expect(tab).to_be_visible()
        tab.click()
        expect(image).to_be_visible()
        sheet.hover()
        collapse = child.locator("#pin-collapse")
        expect(collapse).to_have_accessible_name("收起到屏幕边缘")
        expect(collapse).to_have_attribute("data-side", "left")
        collapse.click()
        expect(tab).to_be_visible()
        assert page.evaluate("pinJobs.filter(j=>j.action==='dropDrag').length") == 1
        assert page.evaluate("pinJobs.filter(j=>j.action==='update').at(-1).pin.anchor.length") == 2

        # A handle becomes a floating preview away from an edge. Cancelling
        # leaves the board asleep. Only releasing starts an expanded render.
        page.evaluate("snapSide=null")
        for cancel in (True, False):
            tab.hover()
            child.mouse.down()
            child.mouse.move(46, 54)
            expect(child.locator("#tab.floating span")).to_have_text("松开悬浮")
            assert page.evaluate("pinEncoders.size") == 0
            if cancel:
                child.keyboard.press("Escape")
            child.mouse.up()
            if cancel:
                expect(tab).to_be_visible()
                expect(tab.locator("span")).to_be_hidden()
                page.wait_for_function("pinJobs.filter(j=>j.action==='cancelDrag').length===2")
        expect(child.locator("#mode")).to_have_value("top")
        expect(image).to_be_visible()
        image.evaluate("img=>img.decode()")
        before_move = page.evaluate("pinFrames")
        before_objects = objects()
        grip = child.locator("#pin-grip")
        sheet.hover()
        expect(grip).to_be_visible()
        grip.click()
        grip.hover()
        child.mouse.down()
        child.mouse.move(180, 110)
        expect(child.locator("#area.moving")).to_be_visible()
        child.mouse.up()
        page.wait_for_function("pinJobs.filter(j=>j.action==='dropDrag').length===3")
        fx, fy = page.evaluate("pinJobs.filter(j=>j.action==='dropDrag').at(-1).grip")
        assert 0.25 < fx < .75 and 0 < fy < .15
        for key, button in (("Alt", "left"), (None, "middle")):
            page.evaluate("snapSide='right'")
            if key:
                child.keyboard.down(key)
            sheet.hover()
            child.mouse.down(button=button)
            child.mouse.move(300, 130)
            expect(child.locator("#area")).to_have_attribute("data-snap","right")
            child.keyboard.press("Escape")
            child.mouse.up(button=button)
            if key:
                child.keyboard.up(key)
            expect(child.locator("#pin-snap")).to_be_hidden()
        assert page.evaluate("pinFrames") == before_move
        assert objects() == before_objects
        grip.hover()
        child.mouse.down()
        child.mouse.move(295, 100)
        expect(child.locator("#pin-snap")).to_be_visible()
        page.evaluate("snapSide=null")
        child.mouse.move(145, 141)
        expect(child.locator("#pin-snap")).to_be_hidden()
        page.evaluate("snapSide='top'")
        child.mouse.move(45, 105)
        expect(child.locator("#area")).to_have_attribute("data-snap","top")
        child.mouse.up()
        expect(tab).to_be_visible()
        expect(tab).to_have_attribute("data-side","top")
        page.wait_for_function("pinEncoders.size===0")
        assert page.evaluate("pinJobs.filter(j=>j.action==='dropDrag').length") == 4
        tab.click(button="right")
        expect(image).to_be_visible()
        monitor = child.locator("#edge-screen")
        expect(monitor.locator("option")).to_have_count(2)
        monitor.select_option("screen-2")
        page.wait_for_function("pinJobs.filter(j=>j.action==='update').at(-1)?.pin.display==='screen-2'")
        child.locator("#edge-side").select_option("bottom")
        expect(child.locator("#tab")).to_have_attribute("data-side","bottom")
        child.locator("#fold").click()
        expect(child.locator("#tab")).to_be_visible()
        saved = page.evaluate("pinJobs.filter(j=>j.action==='update').at(-1).pin")
        assert saved["side"] == "bottom" and saved["display"] == "screen-2" and saved["collapsed"]
        child.locator("#tab").click()
        expect(image).to_be_visible()
        sheet.click(button="right")
        child.locator("#back").click()
        page.wait_for_function("pinJobs.some(j=>j.action==='focus')")
        child.close()
        panel = open_panel(page)
        expect(panel.locator(".pin-login input")).to_be_checked()
        panel.locator(".pin-login input").uncheck()
        row = panel.locator(".pin-row")
        for mode in ("desk", "edge", "top"):
            row.locator('[data-action="mode"]').select_option(mode)
            page.wait_for_function("m=>pinJobs.filter(j=>j.action==='update').at(-1)?.pin.mode===m", arg=mode)
        for flag in ("transparent", "pass"):
            box = row.locator(f'[data-action="{flag}"]')
            box.check()
            expect(box).to_be_checked()
            box.uncheck()
            expect(box).not_to_be_checked()
        row.locator('[data-action="remove"]').click()
        expect(row).to_have_count(0)
        page.keyboard.press("Escape")
        page.mouse.click(x, y, button="right")
        page.locator('#arrange-menu [data-menu-key="export-selection"]').click()
        page.locator('#arrange-submenu [data-menu-key="pin-selection"]').click()
        expect(panel.locator("#desktop-pin-selection")).to_be_enabled()
        panel.locator("#desktop-pin-selection").click()
        expect(panel).to_be_hidden()
        assert page.evaluate('pinJobs.filter(j=>j.action==="create").length') == 3
        assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        check_embedded_controls(browser)
        check_picker(browser)
        check_sync(browser)
    print("Windows desktop pin controls, region capture and two-way edits passed in Chrome.")
