"""Run after desktop:assets. Chrome simulates only the Windows window manager and file binding."""
import json
from pathlib import Path
import runpy
from urllib.parse import urljoin

from playwright.sync_api import expect, sync_playwright

from project_test_utils import project_payload
from workspace_browser_controls import professional_context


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
      const post=BroadcastChannel.prototype.postMessage;
      window.pinFrames={};
      BroadcastChannel.prototype.postMessage=function(data){
        if(data?.kind==="frame")pinFrames[this.name]=(pinFrames[this.name]||0)+1;
        return post.call(this,data);
      };
      window.desktopPinTest=async args=>{
        pinJobs.push(args);
        const {action,pin,id}=args;
        if(action==="list")return Array.from(pins.values());
        if(action==="create"||action==="update"){
          pins.set(pin.id,pin);
          return pin;
        }
        if(action==="geometry"||action==="restore")return pins.get(pin?.id??id);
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
        top = page.get_by_role("button", name="始终置顶", exact=True)
        expect(top).to_have_attribute("aria-pressed", "false")
        expect(page.locator("#desktop-close")).to_be_in_viewport(ratio=1)
        top.click()
        expect(top).to_have_attribute("aria-pressed", "true")
        assert page.evaluate("desktopTestFiles.alwaysOnTop")
        top.click()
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
        open_panel(page).locator("#desktop-pin-draw").click()
        drag(page, (365, 290), (185, 145))
        area.locator(".primary").click()
        expect(panel).to_be_hidden()
        panel = open_panel(page)
        rows = panel.locator(".pin-row")
        expect(rows).to_have_count(2)
        assert panel.evaluate("node=>node.scrollWidth<=node.clientWidth")
        target = rows.last
        for flag in ("transparent", "pass"):
            box = target.locator(f'[data-action="{flag}"]')
            box.press("Space")
            expect(box).to_be_checked()
            expect(box).to_be_focused()
        mode = target.locator("select")
        mode.focus()
        mode.select_option("desk")
        expect(mode).to_be_focused()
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
        assert page.evaluate('pinJobs.filter(j=>j.action==="update").length') == 3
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
        print("Frames in 1.2 s idle: 0. Frames after edits (active / unrelated):",
              frames[job["channel"]] - initial[job["channel"]], "/ 0")
        secondary.locator("#sheet").click(button="right")
        secondary.locator("#unpin").click()
        page.wait_for_function("id=>pinJobs.some(j=>j.action==='remove'&&j.id===id)", arg=other["pin"]["id"])
        secondary.close()
        sheet.click(button="right")
        child.locator("#mode").select_option("edge")
        expect(child.locator("#tab")).to_be_visible()
        expect(child.locator("#tab")).to_have_accessible_name("展开 · 换书日")
        assert child.locator("#tab img").evaluate("img=>img.naturalWidth>0")
        expect(image).to_be_hidden()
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
            row.locator("select").select_option(mode)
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
        check_picker(browser)
        check_sync(browser)
    print("Windows desktop pin controls, region capture and two-way edits passed in Chrome.")
