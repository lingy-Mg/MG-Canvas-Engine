"""Exercise editor input and the desktop close dialog with isolated Chrome contexts."""
import argparse
import json
import math
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from project_test_utils import project_payload
from workspace_browser_controls import professional_context, toolbar_action


ROOT = Path(__file__).resolve().parents[1]
PREVIEW = ROOT / "dist/Canvas-M5BE-Preview.html"
RENDER_PROBE = r"""(() => {
  window.paintedLabels = {};
  window.inputEvents = [];
  window.mainPaints = 0;
  const prototype = CanvasRenderingContext2D.prototype;
  const fill = prototype.fillText, background = prototype.fillRect, image = prototype.drawImage;
  prototype.fillRect = function(x, y, w, h) {
    if (this.canvas.id==="canvas" && x===0 && y===0 && w>=this.canvas.clientWidth && h>=this.canvas.clientHeight)
      mainPaints++;
    return background.call(this,x,y,w,h);
  };
  prototype.drawImage = function(...args) {
    if (this.canvas.id==="canvas") mainPaints++;
    return image.apply(this,args);
  };
  prototype.fillText = function(text, x, y, ...args) {
    if (this.canvas.id === "canvas") {
      const p = new DOMPoint(x, y).matrixTransform(this.getTransform());
      const box = this.canvas.getBoundingClientRect();
      paintedLabels[text] = [box.x + p.x * box.width / this.canvas.width,
                             box.y + p.y * box.height / this.canvas.height];
    }
    return fill.call(this, text, x, y, ...args);
  };
  for (const type of ["gotpointercapture","lostpointercapture","wheel","compositionstart","compositionend"])
    window.addEventListener(type, e => inputEvents.push({type, trusted:e.isTrusted,
      target:e.target.id || e.target.getAttribute?.("name"), prevented:e.defaultPrevented, data:e.data}));
})();"""
DESKTOP_MOCK = r"""(() => {
  window.isTauri = true;
  window.testFiles = {saves: [], checkpoints: [], exports: [], closeCount: 0,
                      cancelSave: false, holdAutomaticSave: false, cancelExport: false};
  window.__TAURI_INTERNALS__ = {
    metadata: {currentWebview:{label:"main"}, currentWindow:{label:"main"}},
    async invoke(command, args, options) {
      if ((command==="desktop_save_project" || command==="desktop_checkpoint") && args instanceof ArrayBuffer) {
        const offset=4+new DataView(args).getUint32(0,true);
        const meta=JSON.parse(new TextDecoder().decode(new Uint8Array(args,4,offset-4)));
        args={...meta,encoded:"MG-CANVAS-ZIP/1"+String.fromCharCode(10)+new Uint8Array(args,offset).toBase64()};
      }
      switch (command) {
        case "desktop_next": return new Promise(() => {});
        case "desktop_project_update": return args.request.kind==="wait"?new Promise(() => {}):null;
        case "desktop_project_settings": return {openMode:"newWindow", startup:"blank",recentProjects:testFiles.recent};
        case "desktop_open_project":
          testFiles.opened=args.recent;
          return {ok:false,code:"CANCELLED"};
        case "desktop_drafts": return [];
        case "desktop_bind_project": return null;
        case "desktop_checkpoint": testFiles.checkpoints.push(args); return {warning:null,checkpoint:null};
        case "desktop_close_project": testFiles.closeCount++; return null;
        case "desktop_save_project": {
          testFiles.saves.push(args);
          if (testFiles.cancelSave) { testFiles.cancelSave = false; return null; }
          const result={fileId:"editor-test",fileName:"交互验收.mgcanvas",filePath:"C:\\Boards\\交互验收.mgcanvas"};
          if (args.mode==="automatic" && testFiles.holdAutomaticSave)
            return new Promise((resolve,reject)=>{
              testFiles.finishAutomaticSave=error=>error?reject(Error(error)):resolve(result);
            });
          return result;
        }
        case "desktop_export_document": {
          const format=options.headers["x-mgcanvas-format"];
          testFiles.exports.push({format,bytes:Array.from(args)});
          return testFiles.cancelExport?null:"交互验收."+format;
        }
        default: throw Error("Unexpected desktop command: " + command);
      }
    }
  };
})();"""


def shape(id_, title, x, y):
    return dict(id=id_, kind="shape", shape="rect", at=dict(x=x, y=y), width=136, height=64,
                rotation=0, cornerRadius=8, fill="#d9e8ff", stroke="#244c6f", label=title)


def mind(layout="right"):
    topics = dict(root=("回归根主题", ["first", "second"]), first=("分支一", ["leaf"]),
                  leaf=("分支一的子项", []), second=("分支二", []))
    return dict(id="map", kind="mindmap", layout=layout, rootId="root", origin=dict(x=40, y=120),
                topics={id_:dict(id=id_, text=title, childIds=children, collapsed=False)
                        for id_, (title, children) in topics.items()})


def project(*objects, **fields):
    return {"format":"mg-canvas.project", "version":1, "assets":{}, "document":
            dict(id="editor-interactions", schemaVersion=1, theme="paper", assets={},
                 order=[o["id"] for o in objects], objects={o["id"]:o for o in objects}), **fields}


class Editor:
    def __init__(self, page):
        self.p = page
        page.set_default_timeout(10000)
        self.canvas = page.locator("#canvas")
        self.status = page.locator("#status")

    def open(self, data):
        self.p.locator("#project-picker").set_input_files({
            "name":"交互验收.mgcanvas", "mimeType":"application/json",
            "buffer":json.dumps(data, ensure_ascii=False).encode()})
        expect(self.status).to_contain_text("项目已打开")
        self.p.locator("#fit").click()
        self.frame()

    def frame(self):
        self.p.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")

    def read(self):
        return self.p.evaluate("async () => (await mgCanvasTools.callTool('canvas_read',{detail:'full'})).structuredContent")

    def objects(self):
        result = self.read()
        rows = result["objects"]
        while result["nextOffset"] is not None:
            result = self.p.evaluate("""async args => (await mgCanvasTools.callTool('canvas_read',args)).structuredContent""",
                                     dict(detail="full", baseRevision=result["revision"], offset=result["nextOffset"]))
            assert result["ok"], result
            rows.extend(result["objects"])
        return {x["id"]:x["object"] for x in rows}

    def key(self, key):
        self.canvas.focus()
        self.p.keyboard.press(key)
        self.frame()

    def at(self, point):
        view = self.read()["viewport"]
        rect = self.canvas.bounding_box()
        return tuple(rect[a] + view["offset"][a] + view["zoom"] * value for a, value in zip(("x","y"), point))

    def node(self, id_, x=.5, y=.5):
        obj = self.objects()[id_]
        return self.at((obj["at"]["x"] + obj["width"] * x, obj["at"]["y"] + obj["height"] * y))

    def label(self, text):
        self.p.wait_for_function("text => document.elementFromPoint(...(paintedLabels[text] ?? [-1,-1]))?.id === 'canvas'",
                                 arg=text)
        self.p.mouse.click(*self.p.evaluate("text => paintedLabels[text]", text))
        self.frame()

    def rename(self):
        self.key("F2")
        field = self.p.get_by_role("textbox", name="流程节点名称", exact=True)
        expect(field).to_be_focused()
        return field

    def drag(self, start, end, *, button="left", before_release=None):
        m = self.p.mouse
        m.move(*start)
        m.down(button=button)
        m.move(*end, steps=8)
        self.frame()
        if before_release:
            before_release()
        m.up(button=button)
        self.frame()


def center(control):
    box = control.bounding_box()
    assert box,control
    return box["x"] + box["width"]/2, box["y"] + box["height"]/2


def hit(page, xy, selector):
    return page.evaluate("([xy, selector]) => !!document.elementFromPoint(...xy)?.closest(selector)", [xy, selector])


def redo_draft(board):
    p = board.p
    board.open(project(shape("a","原名称",0,0)))
    p.mouse.click(*board.node("a"))
    first = board.rename()
    first.fill("第一次修改")
    first.press("Enter")
    board.key("Control+z")
    previous = board.read()
    assert previous["canRedo"] and board.objects()["a"]["label"] == "原名称"

    field = board.rename()
    p.keyboard.press("Control+a")
    p.keyboard.insert_text("还在输入的新草稿")
    redo = p.locator('#desktop-history [data-workbench-command="redo"]')
    expect(redo).to_be_disabled()
    p.mouse.click(*center(redo))
    expect(field).to_be_focused()
    expect(field).to_have_value("还在输入的新草稿")
    field.press("Control+z")
    expect(field).to_have_value("原名称")
    field.press("Control+y")
    expect(field).to_have_value("还在输入的新草稿")
    assert board.read()["revision"] == previous["revision"] and board.read()["canRedo"]
    field.press("Control+z")
    field.press("Escape")
    assert board.read()["revision"] == previous["revision"]
    expect(redo).to_be_enabled()
    redo.click()
    assert board.objects()["a"]["label"] == "第一次修改"
    p.locator('#desktop-history [data-workbench-command="undo"]').click()
    assert board.objects()["a"]["label"] == "原名称"
    board.key("Control+y")
    assert board.objects()["a"]["label"] == "第一次修改"
    board.key("Control+z")
    board.key("Control+Shift+z")
    assert board.objects()["a"]["label"] == "第一次修改"
    return {"draftRetained":True, "boardRedoPaths":3}


def connector_drop(board):
    p = board.p
    board.open(project(shape("a","起始节点",0,0), shape("b","目标节点",310,190)))
    before = board.read()
    button = center(p.locator("#tool-shapes"))
    assert hit(p,button,"#tool-shapes")
    board.key("c")
    board.drag(board.node("a",1), button)
    assert board.read()["revision"] == before["revision"] and len(board.objects()) == 2
    expect(p.locator("#arrange-menu")).to_be_hidden()
    assert "FLOW_EDIT" not in board.read()["blockingReasons"]
    assert p.evaluate("() => inputEvents.some(e => e.type==='gotpointercapture' && e.trusted && e.target==='canvas')")

    board.key("v")
    visible = board.node("b")
    pan = button[0]-visible[0], button[1]-visible[1]
    board.drag((570,277), (570+pan[0],277+pan[1]), button="middle")
    covered = board.node("b")
    assert math.dist(covered,button) < 2 and hit(p,covered,"#tool-shapes"),(covered,button)
    board.key("c")
    board.drag(board.node("a",1),covered)
    assert board.read()["revision"] == before["revision"]

    board.key("v")
    p.locator("#fit").click()
    p.locator("#toggle-layers").click()
    panel = center(p.locator("#layers-panel"))
    assert hit(p,panel,"#layers-panel")
    board.key("c")
    board.drag(board.node("a",1),panel)
    assert len(board.objects()) == 2
    p.locator("#close-layers").click()

    board.key("v")
    board.key("c")
    board.drag(board.node("a",1),board.node("b"),before_release=lambda:p.keyboard.press("Escape"))
    assert board.read()["revision"] == before["revision"]
    assert "FLOW_EDIT" not in board.read()["blockingReasons"]
    board.key("c")
    board.drag(board.node("a",1),board.node("b"))
    line = next(x for x in board.objects().values() if x["kind"]=="connector")
    assert line["from"]["objectId"] == "a" and line["to"]["objectId"] == "b"
    board.key("v")
    assert line["to"]["portId"]=="north"
    def pending_rebind():
        assert "FLOW_EDIT" in board.read()["blockingReasons"]

    board.drag(board.node("b",.5,0),button,before_release=pending_rebind)
    assert board.objects()[line["id"]] == line
    board.key("Control+z")
    assert len(board.objects()) == 2
    board.key("c")
    board.drag(board.node("a",1),(1030,190))
    free_only = p.get_by_role("menuitem",name="仅保留连线",exact=True)
    expect(free_only).to_be_visible()
    free_only.click()
    line = next(x for x in board.objects().values() if x["kind"]=="connector")
    assert line["from"]["objectId"] == "a" and line["to"]["kind"] == "free"
    board.key("Control+z")
    assert len(board.objects()) == 2
    return {"blockedToolbar":2,"blockedFloatingPanel":1,"unchangedRebinding":True,
            "dragCancelledByEscape":True,"validBindings":1,"freeEnds":1}


def touch_navigation(board):
    page = board.p
    board.open(project(mind()))
    session = page.context.new_cdp_session(page)

    def contact(kind, *points):
        session.send("Input.dispatchTouchEvent", {"type":kind,"touchPoints":[
            {"x":x,"y":y,"id":n+1} for n,(x,y) in enumerate(points)]})

    initial = board.read()
    for title in ("回归根主题", "分支一"):
        x, y = page.evaluate("label=>paintedLabels[label]", title)
        before = board.read()["viewport"]["offset"]
        contact("touchStart", (x,y))
        contact("touchMove", (x+32,y+25))
        contact("touchEnd")
        board.frame()
        after = board.read()
        assert after["revision"] == initial["revision"] and not after["selection"]["ids"], after["selection"]
        assert math.dist(list(after["viewport"]["offset"].values()), [before["x"]+32,before["y"]+25]) < 1
    x, y = page.evaluate("()=>paintedLabels['分支一']")
    page.touchscreen.tap(x,y)
    assert board.read()["selection"]["focusedTopic"]["topicId"] == "first"

    # Three simultaneous contacts must not freeze the two already steering the camera.
    z = board.read()["viewport"]["zoom"]
    contact("touchStart", (400,400), (500,400))
    contact("touchStart", (400,400), (500,400), (550,475))
    contact("touchMove", (375,400), (525,400), (565,485))
    assert abs(board.read()["viewport"]["zoom"] - z*1.5) < .001
    contact("touchCancel")
    view = board.read()["viewport"]
    page.mouse.move(450,400)
    page.mouse.wheel(21,17)
    page.wait_for_function("""async old => (await mgCanvasTools.callTool("canvas_read", {}))
        .structuredContent.viewport.offset.x < old""",arg=view["offset"]["x"])
    after = board.read()
    assert after["revision"] == initial["revision"]
    assert after["selection"]["focusedTopic"]["topicId"] == "first"
    session.detach()
    return {"unselectedPan":True,"threeContacts":True,"dpr":page.evaluate("devicePixelRatio")}


def held_nudge(board):
    p = board.p
    board.open(project(shape("a","移动",0,0)))
    p.mouse.click(*board.node("a"))

    def position(x, y=0):
        at = board.objects()["a"]["at"]
        assert at == dict(x=x,y=y), at

    # Playwright sends repeat=true only while the physical key stays down.
    for _ in range(120):
        p.keyboard.down("ArrowRight")
    p.keyboard.up("ArrowRight")
    position(120)
    board.key("Control+z")
    position(0)
    board.key("Control+y")
    position(120)
    p.keyboard.press("ArrowRight")
    p.keyboard.press("ArrowRight")
    board.key("Control+z")
    position(121)

    for _ in range(3):
        p.keyboard.down("ArrowRight")
    p.keyboard.down("Shift")
    for _ in range(3):
        p.keyboard.down("ArrowRight")
    for _ in range(2):
        p.keyboard.down("ArrowDown")
    for key in ("ArrowDown","ArrowRight","Shift"):
        p.keyboard.up(key)
    position(154,20)
    for x in (154,124,121,120,0):
        board.key("Control+z")
        position(x)
    return {"repeats":120,"separateTaps":True,"directionAndStep":True}


def repeat_sticky(board):
    p = board.p
    board.open(project(dict(shape("a","便签",0,0),content=dict(kind="sticky",fontSize=19))))
    x, y = board.node("a")
    p.keyboard.down("Alt")
    board.drag((x,y),(x+200,y+32))
    p.keyboard.up("Alt")

    def positions():
        return sorted((o["at"]["x"],o["at"]["y"]) for o in board.objects().values())

    first, (dx,dy) = positions()
    assert first == (0,0) and dx > 100 and dy > 0
    line = [(dx*i,dy*i) for i in range(4)]
    for count in (3,4):
        board.key("Control+d")
        assert positions() == line[:count], positions()
    board.key("Control+z")
    assert positions() == line[:3]
    board.key("Control+y")
    assert positions() == line
    p.mouse.click(*board.node("a"))
    board.key("Control+d")
    assert positions() == sorted(line + [(18,18)])
    return {"spacing":[dx,dy],"independentUndo":True,"defaultAfterReselect":True}


def recent_names(board):
    p = board.p
    paths = ["C:/Long/甲组/交付/周报.mgcanvas","C:/Long/乙组/交付/周报.mgcanvas","C:/Boards/预算.mgcanvas"]
    p.evaluate("""paths => {
      testFiles.recent=paths;
      dispatchEvent(new Event("mgcanvas-project-settings-changed"));
    }""", paths)
    p.locator("#desktop-file").click()
    rows = p.locator(".desktop-projects .desktop-recent-row")
    expect(rows.locator("small")).to_have_text(["甲组/交付","乙组/交付","C:/Boards"])
    for i, path in enumerate(paths):
        folder, name = path.rsplit("/",1)
        expect(rows.nth(i)).to_have_attribute("title",path)
        expect(rows.nth(i)).to_have_accessible_name(name+" · "+folder)
    p.set_viewport_size(dict(width=320,height=720))
    assert rows.locator("small").evaluate_all("els => els.every(e => e.clientWidth > 0 && e.scrollWidth <= e.clientWidth)")
    rows.nth(1).click()
    p.wait_for_function("path => testFiles.opened === path", arg=paths[1])
    return {"shortFolders":True,"fullPathOpen":True,"narrowWidth":320}


def topic_repeat(board):
    p = board.p
    original = mind()
    board.open(project(original))
    board.label("回归根主题")
    initial = board.read()
    for _ in range(5):
        p.keyboard.down("Tab")
    p.keyboard.up("Tab")
    field = p.get_by_role("textbox",name="脑图主题内容",exact=True)
    expect(field).to_be_focused()
    assert board.read()["revision"] == initial["revision"]
    assert len(board.objects()["map"]["topics"]) == 4
    field.fill("第一层新增")
    field.press("Tab")
    expect(field).to_be_focused()
    field.fill("第二层新增")
    for _ in range(3):
        p.keyboard.down("Enter")
    p.keyboard.up("Enter")
    expect(field).to_be_hidden()
    topics = board.objects()["map"]["topics"]
    assert len(topics) == 6
    first = next(t for t in topics.values() if t["text"] == "第一层新增")
    second = next(t for t in topics.values() if t["text"] == "第二层新增")
    assert first["childIds"] == [second["id"]]
    board.key("ArrowLeft")
    assert board.read()["selection"]["focusedTopic"]["topicId"] == first["id"]
    board.key("Control+z")
    assert len(board.objects()["map"]["topics"]) == 5
    board.key("Control+z")
    assert len(board.objects()["map"]["topics"]) == 4
    board.key("Control+y")
    assert len(board.objects()["map"]["topics"]) == 5
    return {"topicsWithHeldTab":4,"topicsAfterTwoDeliberateEdits":6,"independentUndoSteps":2}


def ime_zoom(board):
    p = board.p
    board.open(project(shape("a","原名称",0,0)))
    p.mouse.click(*board.node("a"))
    field = board.rename()
    field.fill("已确认")
    unchanged = board.read()
    board.canvas.dispatch_event("wheel",{"deltaX":0,"deltaY":0,"bubbles":True,"cancelable":True})
    expect(field).to_be_focused()
    assert board.read()["revision"] == unchanged["revision"]
    ime = p.context.new_cdp_session(p)
    ime.send("Input.imeSetComposition",{"text":"yuyue","selectionStart":5,"selectionEnd":5})
    expect(field).to_have_value("已确认yuyue")
    before = board.read()
    px, py = (840,240)
    assert hit(p,(px,py),"#canvas")
    rect = board.canvas.bounding_box()
    pointer = [px-rect["x"],py-rect["y"]]

    def world(view):
        return [(n-view["offset"][a])/view["zoom"] for a,n in zip(("x","y"),pointer)]

    p.mouse.move(px,py)
    p.keyboard.down("Control")
    p.mouse.wheel(0,-160)
    p.keyboard.up("Control")
    p.wait_for_function("() => inputEvents.some(e => e.type==='wheel' && e.trusted && e.target==='canvas')")
    board.frame()
    zoomed = board.read()
    drift = math.dist(world(before["viewport"]),world(zoomed["viewport"]))
    assert zoomed["viewport"]["zoom"] > before["viewport"]["zoom"] and drift < 1e-8
    assert zoomed["revision"] == before["revision"]
    expect(field).to_have_value("已确认yuyue")
    expect(field).to_be_focused()
    assert p.evaluate("() => inputEvents.filter(e => e.type==='compositionend').length") == 0

    p.mouse.wheel(0,100)
    board.frame()
    panned = board.read()
    assert panned["viewport"]["offset"] != zoomed["viewport"]["offset"]
    assert panned["viewport"]["zoom"] == zoomed["viewport"]["zoom"] and panned["revision"] == before["revision"]
    expect(field).to_be_focused()
    ime.send("Input.insertText",{"text":"预约"})
    ime.detach()
    expect(field).to_have_value("已确认预约")
    p.wait_for_timeout(60)
    field.press("Enter")
    assert board.objects()["a"]["label"] == "已确认预约"
    board.key("Control+z")
    assert board.objects()["a"]["label"] == "原名称"
    return {"zoomBefore":before["viewport"]["zoom"],"zoomAfter":zoomed["viewport"]["zoom"],
            "anchorDriftWorld":drift,"panKeptComposition":True,"undoRestored":True}


def wheel_limits(board):
    p = board.p
    board.open(project(shape("a","原名称",0,0)))
    p.mouse.move(830,245)
    initial_revision = board.read()["revision"]
    measured = {}
    for limit, direction in ((16,-1),(.05,1)):
        p.keyboard.down("Control")
        for _ in range(8):
            p.mouse.wheel(0,direction*1500)
        p.keyboard.up("Control")
        p.wait_for_function("""async z => (await mgCanvasTools.callTool('canvas_read',{limit:1}))
            .structuredContent.viewport.zoom===z""",arg=limit)
        p.wait_for_timeout(220)  # Let the last real zoom finish its raster settle.
        board.frame()
        before = board.read()
        paints = p.evaluate("mainPaints")
        seen = p.evaluate("() => inputEvents.filter(e=>e.type==='wheel').length")
        p.keyboard.down("Control")
        for _ in range(4):
            p.mouse.wheel(0,direction*200)
        p.mouse.wheel(120,0)
        p.keyboard.up("Control")
        board.canvas.dispatch_event("wheel",{"deltaX":0,"deltaY":0,"bubbles":True,"cancelable":True})
        p.wait_for_function("n => inputEvents.filter(e=>e.type==='wheel').length>=n+5",arg=seen)
        board.frame()
        assert board.read()["viewport"] == before["viewport"]
        assert board.read()["revision"] == before["revision"] == initial_revision
        measured[str(limit)] = p.evaluate("mainPaints")-paints
        assert not measured[str(limit)],measured
    return {"extraMainPaintsAtLimits":measured,"documentUnchanged":True}


def hand_mode(board):
    p = board.p
    board.open(project(mind()))
    brain = p.locator("#tool-mind")
    hand = p.locator("#tool-hand")
    hint = p.locator("#flow-help")
    field = p.get_by_role("textbox",name="脑图主题内容",exact=True)
    board.key("m")
    expect(brain).to_have_attribute("aria-pressed","true")
    board.key("h")
    expect(hand).to_have_attribute("aria-pressed","true")
    expect(brain).to_have_attribute("aria-pressed","false")
    expect(hint).to_have_text("拖动画布平移")

    board.key("t")
    expect(hand).to_have_attribute("aria-pressed","false")
    expect(hint).not_to_have_text("拖动画布平移")
    board.key("v")
    board.label("分支一")
    ref = board.read()["selection"]["focusedTopic"]
    assert ref["topicId"]=="first"
    p.keyboard.down("Space")
    expect(hint).to_have_text("拖动画布平移")
    before = board.read()
    board.drag((640,180),(705,222))
    board.key("Tab")
    p.keyboard.up("Space")
    expect(field).to_be_hidden()
    after = board.read()
    assert after["viewport"]["offset"] != before["viewport"]["offset"]
    assert after["revision"] == before["revision"] and after["selection"]["focusedTopic"] == ref
    board.key("Tab")
    expect(field).to_be_focused()
    field.press("Escape")

    hand.click()
    expect(brain).to_have_attribute("aria-pressed","false")
    for key in ("F2","Enter","Delete","Tab"):
        board.key(key)
        expect(field).to_be_hidden()
    assert board.read()["revision"] == before["revision"]
    board.key("v")
    board.label("分支一")
    board.key("Tab")
    expect(field).to_be_focused()
    field.fill("恢复编辑")
    field.press("Escape")
    expect(board.canvas).to_be_focused()
    topics = board.objects()["map"]["topics"]
    assert len(topics) == 5 and any(topic["text"]=="恢复编辑" for topic in topics.values())
    return {"temporaryPanPixels":[65,42],"temporaryTopicKept":True,"handEditingBlocked":True,"childAfterExit":1}


def radius_field(page):
    panel = page.locator("#mind-quick-panel")
    panel.locator('[data-custom="node-paint"] summary').click()
    return panel.get_by_role("spinbutton",name="圆角",exact=True)


def number_wheel(board):
    p = board.p
    board.open(project(shape("a","起始节点",0,0),mind()))
    p.mouse.click(*board.node("a"))
    field = radius_field(p)
    expect(field).to_be_visible()
    field.click()
    expect(field).to_have_value("8")
    before = board.read()
    p.mouse.move(*center(field))
    p.mouse.wheel(0,-100)
    board.frame()
    expect(field).to_have_value("8")
    expect(field).to_be_focused()
    assert field.evaluate("f => inputEvents.some(e => e.type==='wheel' && e.target===f.id && e.trusted && e.prevented)")
    assert board.read()["revision"] == before["revision"] and board.read()["viewport"] == before["viewport"]

    field.press("ArrowUp")
    expect(field).to_have_value("9")
    assert board.objects()["a"]["cornerRadius"] == 9
    board.key("Control+z")
    assert board.objects()["a"]["cornerRadius"] == 8

    p.set_viewport_size(dict(width=1440,height=520))
    p.locator("#fit").click()
    board.frame()
    board.label("回归根主题")
    panel = p.locator("#mind-panel-fields")
    if not panel.is_visible():
        p.locator("#toggle-mind-properties").click()
    number = panel.get_by_role("spinbutton",name="换行宽度",exact=True)
    expect(number).to_be_visible()
    number.click()
    initial = number.input_value()
    p.mouse.move(*center(number))
    start_scroll = panel.evaluate("e => e.scrollTop")
    before = board.read()
    p.mouse.wheel(0,100)
    board.frame()
    scroll = panel.evaluate("e => e.scrollTop")
    assert scroll > start_scroll,(scroll,start_scroll,panel.evaluate("e=>[e.clientHeight,e.scrollHeight]"))
    expect(number).to_be_focused()
    expect(number).to_have_value(initial)
    assert board.read()["revision"] == before["revision"] and board.read()["viewport"] == before["viewport"]
    p.mouse.move(370,205)
    assert hit(p,(370,205),"#canvas")
    p.mouse.wheel(0,100)
    board.frame()
    assert board.read()["viewport"]["offset"] != before["viewport"]["offset"]
    return {"valueAfterWheel":8,"valueAfterArrow":9,"panelTravel":scroll-start_scroll,"canvasStillPans":True}


def dock_wheel(board):
    p = board.p
    board.open(project(mind()))
    p.set_viewport_size(dict(width=320,height=350))
    p.locator("#toggle-creation").click()
    inner = p.locator("#creation-tools")
    outer = p.locator("#main-tools")
    expect(inner).to_be_visible()
    scroll_range = inner.evaluate("e => e.scrollHeight-e.clientHeight")
    assert scroll_range > 0
    xy = center(p.locator("#tool-document"))
    assert hit(p,xy,"#creation-tools")
    initial = board.read()
    scroll_left = outer.evaluate("e => e.scrollLeft")
    p.mouse.move(*xy)
    p.mouse.wheel(0,170)
    p.wait_for_function("() => document.querySelector('#creation-tools').scrollTop>0")
    p.mouse.wheel(140,100)
    board.frame()
    assert inner.evaluate("e => e.scrollTop") == scroll_range
    assert outer.evaluate("e => e.scrollLeft") == scroll_left
    assert board.read()["viewport"] == initial["viewport"] and board.read()["revision"] == initial["revision"]

    p.locator("#toggle-creation").click()
    p.set_viewport_size(dict(width=320,height=380))
    board.key("p")
    rail = p.locator("#ink-tools")
    expect(rail).to_be_visible()
    width = rail.evaluate("e=>e.scrollWidth-e.clientWidth")
    assert width > 0
    xy = center(rail)
    assert hit(p,xy,"#ink-tools")
    initial = board.read()
    p.mouse.move(*xy)
    p.mouse.wheel(140,0)
    p.wait_for_function("() => document.querySelector('#ink-tools').scrollLeft>0")
    horizontal = rail.evaluate("e=>e.scrollLeft")
    p.mouse.wheel(-2000,0)
    p.wait_for_function("() => document.querySelector('#ink-tools').scrollLeft===0")
    p.mouse.wheel(0,140)
    p.wait_for_function("() => document.querySelector('#ink-tools').scrollLeft>0")
    assert board.read()["viewport"] == initial["viewport"] and board.read()["revision"] == initial["revision"]
    return {"popupVerticalRange":scroll_range,"popupOuterMovement":0,"railHorizontalTravel":horizontal}


def timeline_schedule(board):
    p = board.p
    errors = []
    p.on("pageerror",lambda error: errors.append(str(error)))
    board.open(json.loads((ROOT/"docs/fixtures/Timeline-Launch.mgcanvas").read_bytes()))
    board.label("春季展览")
    schedule = p.get_by_role("dialog",name="排期管理")
    p.locator("#mind-schedule").click()
    expect(schedule.get_by_role("searchbox")).to_be_focused()
    schedule.get_by_label("排期顺序").select_option("date")
    expect(schedule.locator(".schedule-title button").nth(2)).to_have_text("测量展墙")
    schedule.get_by_role("searchbox").fill("2027-03-03")
    expect(schedule.locator(".schedule-title")).to_have_count(3)
    schedule.get_by_label("测量展墙 开始日期").fill("2027-02-26")
    schedule.get_by_label("确认参观动线 开始日期").fill("2027-03-10")
    schedule.get_by_label("选择 场地勘察").check()
    schedule.get_by_label("批量操作").select_option("rollup")
    schedule.get_by_text("应用到所选").click()
    expect(schedule.get_by_label("场地勘察 开始日期")).to_have_value("2027-02-26")
    expect(schedule.get_by_label("场地勘察 结束日期")).to_have_value("2027-03-10")
    schedule.get_by_label("场地勘察 结束日期").fill("2027-02-01")
    schedule.get_by_role("searchbox").fill("正式开幕")
    schedule.get_by_text("确定",exact=True).click()
    expect(schedule.get_by_label("场地勘察 结束日期")).to_be_focused()
    schedule.get_by_text("重置",exact=True).click()
    schedule.get_by_label("筛选排期").select_option(label="时间段")
    expect(schedule.locator(".schedule-title")).to_have_count(4)
    schedule.get_by_label("全选筛选结果").check()
    action=schedule.get_by_label("批量操作")
    apply=schedule.get_by_text("应用到所选")
    action.select_option(label="按工期顺排")
    schedule.get_by_label("首项日期").fill("2027-03-02")
    schedule.get_by_label("开始日避开周末").check()
    apply.click()
    expect(schedule.get_by_label("主视觉设计 开始日期")).to_have_value("2027-03-08")
    expect(schedule.get_by_label("主视觉设计 结束日期")).to_have_value("2027-03-18")
    p.set_viewport_size(dict(width=390,height=780))
    board.frame()
    expect(schedule.get_by_text("确定",exact=True)).to_be_in_viewport(ratio=1)
    assert schedule.evaluate("e=>e.scrollWidth<=e.clientWidth && e.scrollHeight<=e.clientHeight+1")
    p.set_viewport_size(dict(width=1440,height=900))
    action.select_option(label="统一工期")
    schedule.get_by_label("工期天数").fill("0")
    apply.click()
    expect(schedule.get_by_role("status")).to_contain_text("至少为 1 天")
    schedule.get_by_label("工期天数").fill("2")
    apply.click()
    expect(schedule.get_by_label("主视觉设计 结束日期")).to_have_value("2027-03-09")
    action.select_option(label="改为里程碑")
    apply.click()
    expect(schedule.get_by_label("主视觉设计 结束日期")).to_have_value("")
    schedule.get_by_text("重置",exact=True).click()
    action.select_option(label="整体平移")
    schedule.get_by_label("平移天数").fill("-1")
    schedule.get_by_text("应用到所选").click()
    expect(schedule.get_by_label("场地勘察 开始日期")).to_have_value("2027-03-02")
    expect(schedule.get_by_label("场地勘察 结束日期")).to_have_value("2027-03-05")
    p.set_viewport_size(dict(width=390,height=780))
    board.frame()
    assert schedule.evaluate("e=>e.scrollWidth<=e.clientWidth && [...e.querySelectorAll('.schedule-row')].every(x=>x.scrollWidth<=x.clientWidth)")
    schedule.get_by_text("粘贴新增").click()
    paste = schedule.get_by_label("批量新增排期")
    paste.fill("2027-03-29 问卷整理\n2027-04-04\t2027-03-30\t汇总反馈")
    schedule.get_by_text("确定",exact=True).click()
    expect(schedule.get_by_role("status")).to_contain_text("第 2 行")
    paste.fill("2027-03-29 问卷整理\n2027-03-30\t2027-04-04\t汇总反馈")
    paste.press("Escape")
    expect(schedule.get_by_role("status")).to_contain_text("尚未确认")
    p.set_viewport_size(dict(width=1440,height=900))
    schedule.get_by_text("确定",exact=True).click()
    expect(schedule).to_be_hidden()
    current = board.objects()["launch"]
    assert current["topics"]["venue"]["endDate"]=="2027-03-05"
    assert current["topics"][current["topics"]["root"]["childIds"][-1]]["endDate"]=="2027-04-04"
    board.key("Control+z")
    original = board.objects()["launch"]
    assert original["topics"]["venue"]["endDate"]=="2027-03-06" and len(original["topics"])==16
    board.key("Control+y")
    assert board.objects()["launch"]==current
    board.label("春季展览")
    p.locator("#mind-add-time").click()
    dialog = p.get_by_role("dialog",name="新增时间点")
    dialog.get_by_label("日期",exact=True).fill("2028-02-28")
    dialog.get_by_text("时间段",exact=True).click()
    dialog.get_by_label("工期天数").fill("11")
    expect(dialog.get_by_label("结束日期",exact=True)).to_have_value("2028-03-09")
    dialog.get_by_label("工期天数").fill("0")
    dialog.get_by_text("确定",exact=True).click()
    expect(dialog.get_by_role("status")).to_contain_text("至少为 1 天")
    dialog.get_by_role("button",name="3 天",exact=True).click()
    expect(dialog.get_by_label("结束日期",exact=True)).to_have_value("2028-03-01")
    dialog.get_by_label("主题",exact=True).fill("来年回访")
    dialog.get_by_text("确定",exact=True).click()
    expect(dialog).to_be_hidden()
    p.evaluate("window.dispatchEvent(new CustomEvent('mgcanvas-menu',{detail:'mind-export-svg'}))")
    p.wait_for_function("() => testFiles.exports.length===1")
    svg = bytes(p.evaluate("testFiles.exports[0].bytes")).decode()
    assert "来年回访" in svg and "2028-02-28 – 03-01" in svg and "3 天" in svg
    for fmt, signature in [("pdf", b"%PDF"), ("pptx", b"PK\x03\x04")]:
        p.evaluate("fmt=>window.dispatchEvent(new CustomEvent('mgcanvas-menu',{detail:'mind-export-'+fmt}))",fmt)
        p.wait_for_function("fmt=>testFiles.exports.some(e=>e.format===fmt)",arg=fmt)
        assert bytes(p.evaluate("fmt=>testFiles.exports.find(e=>e.format===fmt).bytes.slice(0,4)",fmt))==signature
    if not p.locator("#mind-quick-panel").is_visible():
        p.locator("#toggle-mind-properties").click()
    if p.locator("#property-parent").is_visible():
        p.locator("#property-parent").click()
    expect(p.locator("#mind-panel-title")).to_have_text("脑图")
    p.locator('[name="timelineTicks"]').select_option("quarter")
    p.locator('[name="timelineScale"][value="equal"]').check()
    expect(p.locator('[name="timelineTicks"]')).to_be_hidden()
    p.locator('[name="timelineFlow"][value="vertical"]').check()
    # At overview zoom small type is culled. Make space for a full-height calendar.
    p.set_viewport_size(dict(width=1440,height=1600))
    p.evaluate("window.paintedLabels={}")
    p.locator("#fit").click()
    board.frame()
    board.label("2028-02-28 – 03-01  ·  3 天")
    edit = p.get_by_role("dialog",name="编辑日期")
    edit.get_by_label("结束日期",exact=True).fill("2028-01-01")
    edit.get_by_text("确定",exact=True).click()
    expect(edit.get_by_role("status")).to_contain_text("不能早于")
    edit.get_by_text("里程碑",exact=True).click()
    edit.get_by_text("确定",exact=True).click()
    topics = board.objects()["launch"]["topics"]
    assert "endDate" not in topics[topics["root"]["childIds"][-1]]
    assert not errors, errors
    return {"batchShift":4,"pasted":2,"undo":True,"exports":["svg","pdf","pptx"],"vertical":True}


def timeline_drag(board):
    p = board.p
    errors = []
    p.on("pageerror",lambda error:errors.append(str(error)))
    board.open(json.loads((ROOT/"docs/fixtures/Timeline-Launch.mgcanvas").read_bytes()))
    preview = p.locator("#timeline-preview")
    original = board.objects()["launch"]

    def at(day,lane=0):
        first,last=p.evaluate("[paintedLabels['2027-03-08'][0],paintedLabels['2027-03-22'][0]]")
        return first+(day-8)*(last-first)/14,board.at((0,-lane))[1]

    def during():
        expect(preview).to_contain_text("2027-03-08 至 2027-03-18 · 11 天")
        expect(preview).to_contain_text("推后 3 天")
        assert board.objects()["launch"]==original

    def undo():
        board.key("Control+z")
        assert board.objects()["launch"]==original

    def cancel():
        expect(preview).to_be_visible()
        p.keyboard.press("Escape")
        expect(preview).to_be_hidden()

    # The poster overlaps the venue task, so its bar is one lane further from the ruler.
    p.mouse.move(*at(5,32))
    expect(board.canvas).to_have_css("cursor","ew-resize")
    board.drag(at(10,32),at(13,32),before_release=during)
    expect(preview).to_be_hidden()
    assert board.objects()["launch"]["topics"]["poster"]["date"]=="2027-03-08"
    undo()
    board.key("Control+y")
    assert board.objects()["launch"]["topics"]["poster"]["endDate"]=="2027-03-18"
    undo()
    board.drag(at(5,32),at(7,32))
    assert board.objects()["launch"]["topics"]["poster"]["date"]=="2027-03-07"
    undo()
    board.drag(at(15,32),at(12,32))
    assert board.objects()["launch"]["topics"]["poster"]["endDate"]=="2027-03-12"
    undo()
    board.drag(at(15),at(17))
    assert board.objects()["launch"]["topics"]["invite"]["date"]=="2027-03-17"
    undo()
    # Editing opened the properties panel over the far end of the ruler.
    p.locator("#fit").click()
    board.frame()
    # The waiting-area marker schedules the original topic without adding a copy.
    waiting=(p.evaluate("paintedLabels['观众回访'][0]"),at(12)[1])
    p.mouse.move(*waiting)
    expect(preview).to_contain_text("拖到轴上排期")
    board.drag(waiting,at(12),before_release=lambda:expect(preview).to_contain_text("2027-03-12"))
    scheduled=board.objects()["launch"]["topics"]
    assert scheduled["review"]["date"]=="2027-03-12" and len(scheduled)==len(original["topics"])
    undo()
    board.drag(at(10,32),at(13,32),before_release=cancel)
    board.drag(at(10,32),at(13,32),before_release=lambda:p.evaluate("window.dispatchEvent(new Event('blur'))"))
    expect(preview).to_be_hidden()
    assert board.objects()["launch"]==original
    board.drag(at(12),at(8))
    add=p.get_by_role("dialog",name="新增时间点")
    expect(add.get_by_label("开始日期",exact=True)).to_have_value("2027-03-08")
    expect(add.get_by_label("结束日期",exact=True)).to_have_value("2027-03-12")
    add.get_by_label("主题",exact=True).fill("试装")
    add.get_by_text("确定",exact=True).click()
    added=board.objects()["launch"]["topics"]
    assert added[added["root"]["childIds"][-1]]["endDate"]=="2027-03-12"
    undo()
    assert board.read()["selection"]["focusedTopic"]["mapId"]=="launch"
    session=p.context.new_cdp_session(p)
    session.send("Emulation.setTouchEmulationEnabled",{"enabled":True,"maxTouchPoints":5})
    def contact(kind,*points):
        session.send("Input.dispatchTouchEvent",{"type":kind,"touchPoints":[
            {"x":x,"y":y,"id":n+1} for n,(x,y) in enumerate(points)]})
        board.frame()

    before=board.read()["viewport"]["zoom"]
    x,y=at(10,32)
    for pinch in (False,True):
        contact("touchStart",(x,y))
        contact("touchMove",(x+50,y))
        expect(preview).to_be_visible()
        if pinch:
            contact("touchStart",(x+50,y),(x+170,y))
            contact("touchMove",(x,y),(x+210,y))
            contact("touchEnd")
            assert board.read()["viewport"]["zoom"]>before
        else:
            contact("touchCancel")
        expect(preview).to_be_hidden()
        assert board.objects()["launch"]==original
    assert not errors,errors
    return {"move":True,"resize":True,"milestone":True,"backwardRange":True,"cancel":True,"pinch":True}


def timeline_dates(board):
    p = board.p
    dates = {"first":"2026-06-01","second":"2026-06-01","leaf":"2026-06-20"}
    board.open(project(mind("timeline"),topicDates={"map":dates},topicEndDates={"map":{"second":"2026-06-05"}}))
    board.label("2026-06-01")
    edit = p.get_by_role("dialog",name="编辑日期")
    choice = edit.get_by_role("combobox")
    choice.select_option("second")
    end = edit.get_by_label("结束日期",exact=True)
    expect(end).to_have_value("2026-06-05")
    end.fill("2026-06-08")
    expect(choice).to_be_disabled()
    edit.get_by_text("确定",exact=True).click()
    topics = board.objects()["map"]["topics"]
    assert topics["second"]["endDate"]=="2026-06-08" and "endDate" not in topics["first"]
    board.key("Control+z")
    assert board.objects()["map"]["topics"]["second"]["endDate"]=="2026-06-05"
    p.locator("#fit").click()
    board.frame()
    board.label("2026-06-15")
    add = p.get_by_role("dialog",name="新增时间点")
    expect(add.get_by_label("日期",exact=True)).to_have_value("2026-06-15")
    add.get_by_text("取消",exact=True).click()
    board.label("分支二")
    if not p.locator("#mind-quick-panel").is_visible():
        p.locator("#toggle-mind-properties").click()
    expect(p.locator("#mind-panel-title")).to_have_text("脑图主题")
    expect(p.locator("#property-geometry")).to_have_count(0)
    p.locator('[name="topicEndDate"]').fill("2026-06-11")
    board.frame()
    assert board.objects()["map"]["topics"]["second"]["endDate"]=="2026-06-11"
    return {"sameDate":True,"tick":True,"properties":True}


def set_save_mode(page, mode):
    toolbar_action(page).click()
    settings = page.get_by_role("dialog",name="设置")
    settings.get_by_role("button", name="保存与恢复").click()
    settings.get_by_role("radio",name=mode).check()
    settings.get_by_role("button",name="关闭设置").click()


def timeline_close(board):
    p = board.p
    board.open(project(mind("timeline"),topicDates={"map":{"first":"2026-06-01","second":"2026-06-22"}}))
    if not p.locator("#mind-timeline-dialog").count():
        raise AssertionError("timeline-close requires the timeline date dialog in the tested build")
    set_save_mode(p,"询问保存位置")
    board.label("回归根主题")
    add = p.locator("#mind-add-time")
    editor = p.get_by_role("dialog",name="新增时间点")
    dialog = p.get_by_role("dialog",name="时间点尚未确认")
    date = editor.get_by_role("textbox",name="日期",exact=True)
    title = editor.get_by_role("textbox",name="主题",exact=True)

    def request_close():
        p.evaluate("() => window.dispatchEvent(new Event('mgcanvas-close-request'))")
        expect(dialog).to_be_visible()

    def save_after_discarding_input():
        dialog.get_by_role("button",name="放弃输入并关闭").click()
        p.get_by_role("dialog",name="保存当前画板？").get_by_role("button",name="保存…",exact=True).click()

    add.click()
    date.fill("2026-06-12")
    title.fill("已确认日期")
    request_close()
    request_close()
    dialog.get_by_role("button",name="继续编辑").click()
    expect(dialog).to_be_hidden()
    expect(date).to_have_value("2026-06-12")
    expect(title).to_have_value("已确认日期")
    expect(title).to_be_focused()
    assert p.evaluate("() => testFiles.closeCount") == 0
    request_close()
    p.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    expect(title).to_be_focused()
    editor.get_by_role("button",name="确定").click()
    expect(editor).to_be_hidden()
    original = board.objects()["map"]
    confirmed = next(t for t in original["topics"].values() if t["text"]=="已确认日期")
    assert confirmed["date"] == "2026-06-12"

    add.click()
    date.fill("2026-06-18")
    title.fill("未确认日期")
    p.evaluate("() => { testFiles.cancelSave = true; }")
    request_close()
    save_after_discarding_input()
    expect(board.status).to_contain_text("取消选择保存位置")
    assert p.evaluate("() => testFiles.closeCount") == 0
    expect(date).to_have_value("2026-06-18")
    expect(title).to_have_value("未确认日期")
    request_close()
    save_after_discarding_input()
    p.wait_for_function("() => testFiles.closeCount===1")
    saved = project_payload(p.evaluate("testFiles.saves.at(-1).encoded"))
    saved_topics = saved["document"]["objects"]["map"]["topics"]
    assert saved_topics[confirmed["id"]]["date"] == confirmed["date"]
    assert all(t["text"]!="未确认日期" for t in saved_topics.values())
    # Reopen the bytes produced by the mocked save in a fresh native workbench.
    reopened = desktop_page(p.context)
    reopened.open(saved)
    assert reopened.objects()["map"] == original
    reopened.p.close()
    return {"cancelPromptPaths":2,"nativeSaveCancellations":1,"nativeCloseRequests":1,
            "confirmedDateReopened":confirmed["date"]}


def mind_export_notice(board):
    p = board.p
    set_save_mode(p,"自动保存到桌面")
    board.open(project(mind()))
    p.evaluate("() => { testFiles.holdAutomaticSave=true; }")
    board.label("回归根主题")
    board.key("F2")
    title = p.get_by_role("textbox",name="脑图主题内容",exact=True)
    title.fill("并行导出测试")
    title.press("Enter")
    p.wait_for_function("() => typeof testFiles.finishAutomaticSave==='function'")
    expect(board.status).to_contain_text("正在自动保存")
    saved_before_export = board.read()

    def export():
        p.evaluate("() => window.dispatchEvent(new CustomEvent('mgcanvas-menu',{detail:'mind-export-svg'}))")

    expected = "已导出脑图 · 交互验收.svg"
    canvas_notice = p.locator("#canvas-notice")
    export()
    p.wait_for_function("() => testFiles.exports.length===1")
    expect(board.status).to_contain_text(expected)
    note_at_export = canvas_notice.text_content() if canvas_notice.is_visible() else None
    payload = p.evaluate("() => testFiles.exports[0]")
    svg = bytes(payload["bytes"])
    assert payload["format"]=="svg" and b"<svg" in svg and "并行导出测试".encode() in svg

    p.evaluate("() => testFiles.finishAutomaticSave()")
    expect(board.status).to_have_text("已保存到工程文件")
    note_after_save = canvas_notice.text_content() if canvas_notice.is_visible() else None
    print(json.dumps({"exportNotice":note_at_export,"noticeAfterSave":note_after_save,
                      "projectStatus":board.status.text_content(),"svgBytes":len(svg)},ensure_ascii=False),flush=True)
    expect(canvas_notice).to_have_text(expected)
    expect(canvas_notice).to_be_visible()
    assert note_at_export==note_after_save==expected
    assert board.read()["revision"]==saved_before_export["revision"]
    assert board.objects()["map"]["topics"]["root"]["text"]=="并行导出测试"

    p.evaluate("() => { testFiles.cancelExport=true; }")
    export()
    p.wait_for_function("() => testFiles.exports.length===2")
    board.frame()
    expect(canvas_notice).to_be_hidden()
    expect(board.status).to_have_text("已保存到工程文件")
    assert p.evaluate("() => testFiles.saves.length")==1

    p.evaluate("() => { testFiles.cancelExport=false; }")
    board.key("F2")
    title.fill("另存便于复核")
    title.press("Enter")
    p.wait_for_function("() => testFiles.saves.length===2")
    before_fallback = board.read()
    export()
    p.wait_for_function("() => testFiles.exports.length===3")
    expect(canvas_notice).to_have_text(expected)
    p.evaluate("() => testFiles.finishAutomaticSave('测试写入失败')")
    warning = "已保存在恢复副本 · 测试写入失败"
    expect(canvas_notice).to_have_text(warning+" · "+expected)
    expect(board.status).to_contain_text(warning)
    assert board.read()["revision"]==before_fallback["revision"]
    assert p.evaluate("() => testFiles.saves.length")==2

    p.evaluate("() => { testFiles.cancelExport=true; }")
    export()
    p.wait_for_function("() => testFiles.exports.length===4")
    expect(canvas_notice).to_have_text(warning)
    return {"svgBytes":len(svg),"noticeSurvivedSave":True,"cancelStayedQuiet":True,
            "fallbackWarningAlsoVisible":True,"automaticSaves":2,"revisionUnchanged":True}


def select_all_key(page):
    page.evaluate("""() => {
      window.selectAllResult = null;
      const observe = event => {
        if (event.key.toLowerCase() !== "a" || !event.ctrlKey && !event.metaKey) return;
        window.removeEventListener("keydown", observe, true);
        window.selectAllTarget = event.target;
        const active = document.activeElement;
        const path = event.composedPath().map(node => node.id || node.nodeName || "window");
        setTimeout(() => {
          const selection = getSelection();
          window.selectAllResult = {trusted:event.isTrusted, prevented:event.defaultPrevented, path,
            text:selection?.toString() ?? "", activeStayed:active===document.activeElement,
            fieldRange:active && "selectionStart" in active?[active.selectionStart,active.selectionEnd]:null};
        },0);
      };
      window.addEventListener("keydown", observe, true);
    }""")
    page.keyboard.press("Control+a")
    page.wait_for_function("() => selectAllResult !== null")
    result = page.evaluate("selectAllResult")
    assert result["trusted"] and result["activeStayed"], result
    return result


def select_all_in_field(field):
    expect(field).to_be_focused()
    p = field.page
    p.keyboard.press("End")
    value = field.input_value()
    assert value and field.evaluate("e => e.selectionStart === e.selectionEnd")
    result = select_all_key(p)
    assert field.evaluate("el => el===selectAllTarget")
    assert not result["prevented"] and result["fieldRange"] == [0, len(value.encode("utf-16-le"))//2], result
    return len(value)


def select_all_blocked(page, title):
    page.evaluate("getSelection().removeAllRanges()")
    result = select_all_key(page)
    assert result["prevented"] and not result["text"], (title, result)


def select_all_focus_project():
    return project(shape("a","焦点验证节点",123,0),shape("b","另一节点",425,180))


def select_all_focus(board):
    p = board.p
    board.open(select_all_focus_project())
    p.mouse.click(*board.node("a"))
    before = board.read()
    assert before["selection"]["ids"] == ["a"]
    dock = p.locator("#tool-select")
    dock.click()
    expect(board.canvas).to_be_focused()
    # Pointer activation returns to the canvas. Enter the dock by keyboard.
    p.locator("#desktop-theme-toggle").click()
    p.keyboard.press("Tab")
    expect(dock).to_be_focused()
    select_all_blocked(p,"选择工具")
    assert p.evaluate("selectAllResult.path[0]") == "tool-select"
    p.keyboard.press("Delete")
    assert board.read()["revision"] == before["revision"] and board.read()["selection"]["ids"] == ["a"]

    p.keyboard.press("Tab")
    expect(p.locator("#tool-hand")).to_be_focused()
    select_all_blocked(p,"Tab 到平移")
    preceding = []
    for _ in range(16):
        if p.evaluate("document.activeElement.id") == "canvas":
            break
        p.keyboard.press("Shift+Tab")
        preceding.append(p.evaluate("document.activeElement.id"))
    expect(board.canvas).to_be_focused()
    p.keyboard.press("F2")
    select_all_in_field(p.get_by_role("textbox",name="流程节点名称",exact=True))
    p.keyboard.press("Escape")
    expect(board.canvas).to_be_focused()
    result = select_all_key(p)
    assert result["prevented"] and not result["text"] and result["path"][0]=="canvas"
    assert set(board.read()["selection"]["ids"]) == {"a","b"}
    original = board.objects()
    p.keyboard.press("Delete")
    assert not board.objects()
    p.keyboard.press("Control+z")
    assert board.objects() == original

    layers = p.locator("#toggle-layers")
    layers.click()
    expect(p.locator("#layers-panel")).to_be_visible()
    select_all_blocked(p,"图层面板打开")
    heading = p.locator("#layers-panel .panel-title strong")
    covered = center(heading)
    b = board.node("b")
    assert hit(p,covered,"#layers-panel")
    pointer = board.at((200,230))
    assert hit(p,pointer,"#canvas")
    p.mouse.move(*pointer)
    p.mouse.wheel(b[0]-covered[0],b[1]-covered[1])
    p.wait_for_function("""async ([p, at]) => {
      const read = (await mgCanvasTools.callTool("canvas_read")).structuredContent;
      const r=document.getElementById("canvas").getBoundingClientRect();
      const {offset, zoom}=read.viewport;
      return Math.hypot(r.x+offset.x+at[0]*zoom-p[0],r.y+offset.y+at[1]*zoom-p[1])<2;
    }""",arg=[covered,[425+68,180+32]])
    assert hit(p,board.node("b"),"#layers-panel")
    covered_before=board.read()
    heading.dblclick()
    assert not p.locator("textarea:visible").count()
    assert board.read()["revision"] == covered_before["revision"] and board.read()["selection"] == covered_before["selection"]
    selected = heading.evaluate("""el => {
      const s=getSelection();
      return el.contains(s.anchorNode)?s.toString():"";
    }""")
    assert selected, "Read-only heading permits ordinary mouse selection"
    result = select_all_key(p)
    assert result["prevented"] and result["text"] == selected, result
    p.locator("#close-layers").click()
    expect(layers).to_be_focused()
    select_all_blocked(p,"图层面板关闭")

    settings = p.locator("#desktop-settings-open")
    assert hit(p,pointer,"#canvas")
    settings.click()
    dialog = p.locator("#desktop-settings:modal")
    expect(dialog).to_be_visible()
    assert dialog.evaluate("el=>el.contains(document.activeElement)")
    select_all_blocked(p,"设置弹窗")
    assert not hit(p,pointer,"#canvas")
    p.keyboard.press("Escape")
    expect(dialog).to_have_count(0)
    expect(settings).to_be_focused()
    assert hit(p,pointer,"#canvas")
    select_all_blocked(p,"设置弹窗关闭")

    p.locator("#fit").click()
    board.frame()
    p.mouse.click(*board.node("a"),button="right")
    expect(p.locator("#arrange-menu")).to_be_visible()
    select_all_blocked(p,"画布右键菜单")
    p.keyboard.press("Escape")
    expect(board.canvas).to_be_focused()
    result = select_all_key(p)
    assert result["prevented"] and not result["text"] and len(board.read()["selection"]["ids"]) == 2
    file_menu = p.locator("#desktop-file")
    file_menu.click()
    opener = p.locator('#desktop-file-center [data-workbench-command="open-project"]')
    for _ in range(16):
        if opener.evaluate("el => el === document.activeElement"):
            break
        p.keyboard.press("Tab")
    expect(opener).to_be_focused()
    select_all_blocked(p,"文件菜单")
    p.keyboard.press("Escape")
    expect(file_menu).to_be_focused()
    select_all_blocked(p,"文件菜单关闭")
    return {"navigationBackToCanvas":preceding,"coveredNodeDidNotEdit":True,
            "pointerSelectedReadOnlyText":selected,"canvasSelectDeleteUndo":True}


def select_all_fields_project():
    text=dict(id="text",kind="text",at=dict(x=0,y=0),width=235,height=43,
              rotation=0,text="独立文字开始和末尾",fontSize=22,color="#243854",align="left")
    sticky=dict(shape("sticky","便签待选首行\n便签待选末行",270,0),width=220,height=136,
                content=dict(kind="sticky",fontSize=19))
    markdown=dict(shape("markdown","## 文档待选开头\n\n文档待选末尾",525,0),width=285,height=158,
                  content=dict(kind="markdown",fontSize=19))
    table=dict(id="table",kind="table",at=dict(x=0,y=220),width=244,height=116,rotation=0,
               cells=[[{"text":"单元格选择参考"},{"text":"另一格"}],[{"text":""},{"text":""}]])
    wire={"id":"wire","kind":"connector","from":{"kind":"free","point":{"x":309,"y":267}},
          "to":{"kind":"free","point":{"x":595,"y":267}},
          "routing":"straight","waypoints":[],"label":"需要选中的连线标签","arrow":"end","stroke":"#357fb3"}
    root=dict(mind(),id="ordinary",origin=dict(x=20,y=440))
    root["topics"]["root"]["text"]="普通布局选中节点"
    root["topics"]["first"]["text"]="普通一号主题"
    root["topics"]["second"]["text"]="普通二号主题"
    root["topics"]["leaf"]["text"]="普通主题末尾"
    grid=dict(mind(),id="grid",origin=dict(x=580,y=456))
    grid["topics"]["root"]["text"]="网格布局选中节点"
    grid["topics"]["first"]["text"]="网格一号主题"
    grid["topics"]["second"]["text"]="网格二号主题"
    grid["topics"]["leaf"]["text"]="网格主题末尾"
    data=project(text,sticky,markdown,table,wire,root,grid,mindLayouts={"grid":"grid"})
    data["document"]["schemaVersion"]=6
    return data


def select_all_fields(board):
    p = board.p
    # Narrow windows move formatting from the properties panel to the floating bar.
    original_size = p.viewport_size
    p.set_viewport_size({**original_size, "width":860})
    board.open(select_all_fields_project())
    read = {}
    bar = p.locator("#text-format-bar")
    p.mouse.dblclick(*board.node("text"))
    text = p.get_by_role("textbox",name="独立文字内容",exact=True)
    read["text"]=select_all_in_field(text)
    bar.get_by_role("button",name="选择字体",exact=True).click()
    bar.get_by_role("button",name="思源宋体",exact=True).click()
    expect(text).to_be_focused()
    original = board.objects()["text"]["text"]
    text.fill("窄屏浮栏草稿")
    p.keyboard.press("Alt+F10")
    assert bar.evaluate("el => el.contains(document.activeElement)")
    assert board.objects()["text"]["text"] == original
    expect(text).to_have_value("窄屏浮栏草稿")
    select_all_blocked(p,"文字浮栏键盘焦点")
    p.keyboard.press("Escape")
    read["textAfterToolbar"]=select_all_in_field(text)
    p.keyboard.press("Escape")

    p.set_viewport_size(original_size)
    board.frame()
    # In wide windows the shortcut applies the draft and focuses its properties.
    before = board.objects()["text"]
    p.mouse.dblclick(*board.node("text"))
    text.fill("宽屏文字属性草稿")
    p.keyboard.press("Alt+F10")
    board.frame()
    expect(text).to_have_count(0)
    assert board.objects()["text"]["text"] == "宽屏文字属性草稿"
    expect(p.locator("#mind-quick-panel :focus:enabled, #mind-quick-panel summary:focus")).to_be_visible()
    select_all_blocked(p,"文字属性面板焦点")
    board.key("Control+z")
    assert board.objects()["text"] == before

    p.mouse.dblclick(*board.node("sticky"))
    read["sticky"]=select_all_in_field(p.get_by_role("textbox",name="便签内容",exact=True))
    p.keyboard.press("Escape")
    p.mouse.dblclick(*board.node("markdown"))
    rich = p.get_by_role("textbox",name="Markdown 文档内容",exact=True)
    expect(rich).to_be_focused()
    p.keyboard.press("End")
    assert p.evaluate("getSelection().isCollapsed")
    selection = board.read()["selection"]
    value = select_all_key(p)
    assert rich.evaluate("n => n===selectAllTarget && n.contains(getSelection().anchorNode) && n.contains(getSelection().focusNode)")
    # CodeMirror handles Ctrl+A itself and keeps selection inside the document.
    assert value["prevented"] and value["text"] == "## 文档待选开头\n\n文档待选末尾"
    assert board.read()["selection"] == selection
    read["markdown"]=len(value["text"])
    p.keyboard.press("Escape")

    p.mouse.click(*board.at((451,267)))
    assert board.read()["selection"]["ids"] == ["wire"]
    p.locator('#mind-quick-panel [data-scope="label"]').click()
    label = p.get_by_role("textbox",name="连线标签",exact=True)
    label.click()
    read["connector"]=select_all_in_field(label)
    p.keyboard.press("Escape")
    p.mouse.dblclick(*board.node("table",.25,.25))
    read["table"]=select_all_in_field(p.get_by_role("textbox",name="表格单元格内容",exact=True))
    p.keyboard.press("Escape")
    p.keyboard.press("Escape")

    for layout,name in (("ordinary","普通布局选中节点"),("grid","网格布局选中节点")):
        board.label(name)
        p.keyboard.press("F2")
        topic = p.get_by_role("textbox",name="脑图主题内容",exact=True)
        read[layout]=select_all_in_field(topic)
        p.keyboard.press("Escape")
    p.locator("#tool-mind").click()
    p.locator("#mind-outline").click()
    modal = p.get_by_role("dialog",name="粘贴导入脑图")
    expect(modal).to_be_visible()
    outline = modal.get_by_role("textbox",name="脑图大纲",exact=True)
    outline.fill("第一行输入\n  第二行输入")
    read["modal"]=select_all_in_field(outline)
    p.keyboard.press("Tab")
    expect(modal.get_by_role("button",name="取消",exact=True)).to_be_focused()
    select_all_blocked(p,"模态框按钮")
    p.keyboard.press("Escape")
    expect(outline).to_have_value("第一行输入\n  第二行输入")
    expect(modal.get_by_role("status")).to_contain_text("尚未导入")
    modal.get_by_role("button",name="取消",exact=True).click()
    expect(modal).to_be_hidden()
    expect(board.canvas).to_be_focused()
    return {"scopes":read}


def select_all_number(board):
    p = board.p
    data = select_all_focus_project()
    data["document"]["objects"]["a"]["cornerRadius"] = 123
    board.open(data)
    p.mouse.click(*board.node("a"))
    field = radius_field(p)
    field.click()
    expect(field).to_have_value("123")
    p.keyboard.press("End")
    result = select_all_key(p)
    assert not result["prevented"] and result["text"] == "123" and field.evaluate("e => e===selectAllTarget"),result
    p.keyboard.type("17")
    expect(field).to_have_value("17")
    p.keyboard.press("Enter")
    assert board.objects()["a"]["cornerRadius"] == 17
    board.key("Control+z")
    assert board.objects()["a"]["cornerRadius"] == 123
    return {"numberReplaced":17,"undoRestored":123}


def select_all_ime(board):
    p = board.p
    board.open(select_all_focus_project())
    p.mouse.dblclick(*board.node("a"))
    field = p.get_by_role("textbox",name="流程节点名称",exact=True)
    expect(field).to_be_focused()
    field.fill("待替换")
    p.keyboard.press("End")
    ime = p.context.new_cdp_session(p)
    ime.send("Input.imeSetComposition",{"text":"yuyue","selectionStart":5,"selectionEnd":5})
    expect(field).to_have_value("待替换yuyue")
    before=board.read()
    key=select_all_key(p)
    assert field.evaluate("e => e===selectAllTarget") and not key["prevented"],key
    expect(field).to_be_focused()
    assert board.read()["revision"] == before["revision"]
    ime.send("Input.insertText",{"text":"预约已确认"})
    ime.detach()
    expect(field).to_have_value("待替换预约已确认")
    p.wait_for_timeout(60)
    after_composition = select_all_in_field(field)
    p.keyboard.insert_text("预约已确认")
    expect(field).to_have_value("预约已确认")
    p.keyboard.press("Enter")
    assert board.objects()["a"]["label"] == "预约已确认"
    board.key("Control+z")
    assert board.objects()["a"]["label"] == "焦点验证节点"
    return {"preeditUsed":True,"activeImeRange":key["fieldRange"],"afterImeSelected":after_composition,
            "confirmedChinese":True,"undoRestored":True}


def select_all_timeline_project():
    return project(mind("timeline"),topicDates={"map":{"first":"2029-04-01","second":"2029-04-22"}})


def select_all_timeline(board):
    p = board.p
    board.open(select_all_timeline_project())
    board.label("回归根主题")
    p.locator("#mind-add-time").click()
    dialog = p.get_by_role("dialog",name="新增时间点")
    date = dialog.get_by_role("textbox",name="日期",exact=True)
    title = dialog.get_by_role("textbox",name="主题",exact=True)
    date.fill("2029-04-23")
    date_count = select_all_in_field(date)
    p.keyboard.press("Tab")
    expect(title).to_be_focused()
    p.keyboard.insert_text("时间点标题文本")
    title_count = select_all_in_field(title)
    p.keyboard.press("Tab")
    select_all_blocked(p,"时间轴模态框按钮")
    p.keyboard.press("Escape")
    expect(date).to_have_value("2029-04-23")
    expect(title).to_have_value("时间点标题文本")
    expect(dialog.get_by_role("status")).to_contain_text("尚未确认")
    dialog.get_by_role("button",name="取消",exact=True).click()
    expect(dialog).to_be_hidden()
    assert len(board.objects()["map"]["topics"])==4
    return {"date":date_count,"title":title_count,"cancelled":True}


def custom_shortcuts(board):
    p, canvas = board.p, board.canvas
    desktop = p.evaluate("window.isTauri === true")
    dialog = p.locator("#shortcut-settings")
    errors = []
    p.on("pageerror", lambda error: errors.append(str(error)))
    def open_keys():
        expect(dialog).to_have_count(0)
        toolbar_action(p).click()
        p.get_by_role("button", name="创作与输入", exact=True).click()
        p.locator(".shortcut-entry:visible").click()
        expect(dialog).to_be_visible()
        expect(dialog.get_by_role("searchbox")).to_be_focused()

    def close_keys():
        dialog.get_by_label("关闭快捷键设置").click()
        expect(dialog).to_have_count(0)
        p.keyboard.press("Escape")
        canvas.focus()

    def row(id_):
        return dialog.locator(f'[data-action="{id_}"]')

    def record(id_, key):
        button = row(id_).locator(".shortcut-key")
        button.click()
        expect(button).to_have_attribute("aria-pressed","true")
        p.keyboard.press(key)
        expect(button).to_have_attribute("aria-pressed","false")

    board.frame()
    open_keys()
    count = dialog.locator(".shortcut-row").count()
    assert count > 170
    search = dialog.get_by_role("searchbox")
    search.fill("便签")
    expect(row("tool-sticky")).to_be_visible()
    expect(row("tool-select")).to_have_count(0)
    search.fill("")
    record("tool-sticky", "Escape")
    expect(row("tool-sticky").locator("kbd")).to_have_text("T")
    record("tool-text", "t")
    expect(dialog.get_by_role("alert")).to_contain_text("便签")
    dialog.get_by_role("button",name="取消",exact=True).click()
    expect(row("tool-sticky").locator("kbd")).to_have_text("T")
    record("tool-text", "t")
    dialog.get_by_role("button",name="确认",exact=True).click()
    expect(row("tool-sticky").locator(".shortcut-key")).to_have_text("未设置")
    expect(p.locator("#tool-sticky .dock-key")).to_have_count(0)
    record("tool-sticky", "Control+Shift+k")
    record("tool-shapes", "g")
    record("mind-child", "F8")
    record("undo", "F7")
    record("copy", "F6")
    record("save", "F9")
    record("pan", "Alt+q")
    record("tool-table", "b")
    record("zoom-in", "Control+Alt+z")
    record("map-layout-tree", "F4")
    record("format-bold", "Control+Shift+b")
    record("path-insert", "F3")
    if desktop:
        assert p.evaluate("testFiles.saves.length")==0
        expect(p.locator('.desktop-toolbar [data-workbench-command="save"]')).to_have_count(0)
    dialog.get_by_label("功能分类").select_option("changed")
    expect(dialog.locator(".shortcut-row")).to_have_count(13)
    shots = ROOT/"dist/qa/shortcuts"
    shots.mkdir(parents=True,exist_ok=True)
    dialog.screenshot(path=shots/("desktop.png" if desktop else "web.png"))
    if not desktop:
        p.set_viewport_size(dict(width=390,height=660))
        assert dialog.evaluate("el=>el.scrollWidth<=el.clientWidth && el.querySelector('.shortcut-list').scrollWidth<=el.querySelector('.shortcut-list').clientWidth")
        p.screenshot(path=shots/"narrow.png")
        p.set_viewport_size(dict(width=1440,height=900))
    close_keys()
    expect(p.locator("#tool-shapes .dock-key")).to_have_text("G")
    expect(p.locator("#shape-process .dock-key")).to_have_text("R")
    expect(p.locator("#tool-table .dock-key")).to_have_text("B")
    expect(p.locator("#tool-sticky")).to_have_attribute("aria-keyshortcuts","Control+Shift+K")
    board.key("t")
    expect(p.locator("#tool-sticky")).to_have_attribute("aria-pressed","true")
    expect(p.locator("#paper-transparent")).to_be_checked()
    board.key("Control+Shift+k")
    expect(p.locator("#paper-f9e7a6")).to_be_checked()
    board.key("v")
    p.keyboard.down("Alt")
    p.keyboard.down("q")
    expect(canvas).to_have_css("cursor","grab")
    p.keyboard.up("Alt")
    p.keyboard.up("q")
    expect(canvas).not_to_have_css("cursor","grab")
    p.reload()
    expect(p.locator("#tool-sticky")).to_have_attribute("aria-keyshortcuts","Control+Shift+K")
    canvas.focus()
    board.frame()
    # Exercise the real listeners, excluding event allocation. Inactive keys must
    # cause no storage I/O or paint, even with the custom map loaded.
    sample = canvas.evaluate("""async canvas=>{
      const e=new KeyboardEvent('keydown',{key:'F13',code:'F13',bubbles:true,cancelable:true});
      const proto=Storage.prototype, get=proto.getItem, set=proto.setItem;
      let reads=0,writes=0;
      proto.getItem=function(...a){reads++;return get.apply(this,a)};
      proto.setItem=function(...a){writes++;return set.apply(this,a)};
      const paints=window.mainPaints;
      try{
        const start=performance.now();
        for(let i=0;i<5000;i++)canvas.dispatchEvent(e);
        const ms=performance.now()-start;
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        return {reads,writes,paints:window.mainPaints-paints,usPerDispatch:ms/5};
      }finally{proto.getItem=get;proto.setItem=set}
    }""")
    assert sample["reads"]==sample["writes"]==sample["paints"]==0, sample
    board.key("b")
    expect(p.locator("#tool-table")).to_have_attribute("aria-pressed","true")
    board.key("v")
    board.open(project(mind()))
    if desktop:
        # Check explicit save before edits can trigger an automatic one.
        assert p.evaluate("testFiles.saves.length") == 0
        p.locator("#desktop-file").click()
        expect(p.locator('#desktop-file-center [data-workbench-command="save"]')).to_have_attribute("aria-keyshortcuts","F9")
        p.keyboard.press("Escape")
        board.key("F9")
        p.wait_for_function("() => testFiles.saves.length === 1")
        expect(board.status).to_have_text("已保存到工程文件")
    board.label("回归根主题")
    # Keep the test completely off the system clipboard and count both routes.
    p.evaluate("""() => {
      window.shortcutCopies = {native:0, custom:0};
      window.countCopy = () => shortcutCopies.native++;
      document.addEventListener("copy",countCopy,true);
      Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
        write:async items=>{if(items.length)shortcutCopies.custom++}
      }});
    }""")
    board.key("Control+c")
    board.key("F6")
    assert p.evaluate("shortcutCopies")=={"native":0,"custom":1}
    p.evaluate("() => {delete navigator.clipboard; document.removeEventListener('copy',countCopy,true)}")
    board.key("F4")
    assert board.objects()["map"]["layout"]=="right"
    if not p.locator("#mind-quick-panel").is_visible():
        p.locator("#toggle-mind-properties").click()
    p.locator("#property-parent").click()
    board.key("F4")
    assert board.objects()["map"]["layout"]=="tree"
    board.key("F7")
    assert board.objects()["map"]["layout"]=="right"
    board.label("回归根主题")
    board.key("F8")
    field = p.get_by_role("textbox",name="脑图主题内容",exact=True)
    expect(field).to_be_focused()
    field.fill("新主题")
    field.press("b")
    field.press("t")
    expect(field).to_have_value("新主题bt")
    field.press("Enter")
    assert len(board.objects()["map"]["topics"])==5
    board.key("Control+z")
    assert len(board.objects()["map"]["topics"])==5
    board.key("F7")
    assert len(board.objects()["map"]["topics"])==4
    board.key("Escape")
    if not desktop:
        zoom = board.read()["viewport"]["zoom"]
        board.key("Control+Alt+z")
        assert board.read()["viewport"]["zoom"] > zoom
    board.key("t")
    canvas.click(position={"x":300,"y":300})
    note = p.locator(".card-input")
    expect(note).to_be_focused()
    note.fill("快捷键测试")
    board.frame()
    note.press("Control+Shift+b")
    expect(note).to_have_css("font-weight","700")
    p.locator("#tool-select").click()
    assert any(obj.get("content",{}).get("fontWeight")==700 for obj in board.objects().values())
    open_keys()
    row("undo").get_by_text("清除",exact=True).click()
    expect(row("undo").locator(".shortcut-key")).to_have_text("未设置")
    row("undo").get_by_text("恢复",exact=True).click()
    expect(row("undo").locator("kbd")).to_have_text("Ctrl+Z")
    dialog.get_by_role("button",name="恢复全部默认").click()
    dialog.get_by_role("button",name="确认",exact=True).click()
    close_keys()
    expect(p.locator("#paper-transparent")).not_to_have_attribute("aria-keyshortcuts","T")
    expect(p.locator("#tool-sticky")).to_have_attribute("aria-keyshortcuts","T")
    expect(p.locator("#tool-sticky .dock-key")).to_have_text("T")
    expect(p.locator("#tool-shapes .dock-key")).to_have_text("R")
    assert not errors, errors
    return {"commands":count, "persisted":True, "conflict":True, "reset":True,"miss":sample}


def desktop_page(context):
    page = context.new_page()
    page.goto("http://127.0.0.1:45197/index.html")
    expect(page.locator(".native-workspace #canvas")).to_be_visible()
    return Editor(page)


def desktop_context(browser, assets, *, has_touch=False):
    files = {"/index.html":"text/html","/app/main.js":"text/javascript","/app/style.css":"text/css","/brand-icon.png":"image/png"}
    for kind in ("pdf","pptx"):
        files[f"/app/mindmap-{kind}.js"]="text/javascript"
    csp = json.loads((ROOT/"src-tauri/tauri.conf.json").read_bytes())["app"]["security"]["csp"]
    context = professional_context(browser, viewport=dict(width=1440,height=900), reduced_motion="reduce",
                                   has_touch=has_touch)

    def respond(route):
        path = route.request.url.removeprefix("http://127.0.0.1:45197").split("?")[0]
        if path in files:
            route.fulfill(path=assets/path[1:], content_type=files[path],headers={"Content-Security-Policy":csp})
        else:
            route.abort()

    context.route("**/*",respond)
    context.add_init_script(RENDER_PROBE)
    context.add_init_script(DESKTOP_MOCK)
    return context


CASES = {
    "held-nudge":held_nudge,"repeat-sticky":repeat_sticky,"recent-names":recent_names,
    "shortcuts":custom_shortcuts,"desktop-shortcuts":custom_shortcuts,
    "redo-draft":redo_draft, "connector-drop":connector_drop, "timeline-close":timeline_close,
    "touch-navigation":touch_navigation,
    "topic-repeat":topic_repeat, "ime-zoom":ime_zoom, "hand-mode":hand_mode,
    "number-wheel":number_wheel, "dock-wheel":dock_wheel,
    "wheel-limits":wheel_limits, "mind-export-notice":mind_export_notice,
    "select-all-focus":select_all_focus, "select-all-fields":select_all_fields,
    "select-all-number":select_all_number, "select-all-ime":select_all_ime,
    "select-all-timeline":select_all_timeline,"timeline-schedule":timeline_schedule,"timeline-dates":timeline_dates,
    "timeline-drag":timeline_drag,
}
DESKTOP_CASES = {"held-nudge","repeat-sticky","recent-names","timeline-close","mind-export-notice",
                 "select-all-timeline","timeline-schedule","timeline-dates","timeline-drag","desktop-shortcuts"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case", action="append", choices=CASES,
                        help="Repeat to select several cases. The default runs the offline preview cases.")
    parser.add_argument("--preview", type=Path, default=PREVIEW)
    parser.add_argument("--assets", type=Path, default=ROOT/"dist/desktop")
    args = parser.parse_args()
    cases = args.case or [name for name in CASES if name not in DESKTOP_CASES]
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome",headless=True) as browser:
        for name in cases:
            if name in DESKTOP_CASES:
                with desktop_context(browser,args.assets) as context:
                    result = CASES[name](desktop_page(context))
                environment = "Tauri CSP and simulated desktop bridge"
            else:
                touch = name=="touch-navigation"
                with professional_context(browser, viewport=dict(width=1440,height=900),reduced_motion="reduce",
                                         has_touch=touch,device_scale_factor=2 if touch else 1) as context:
                    context.add_init_script(RENDER_PROBE)
                    page = context.new_page()
                    page.on("dialog",lambda d:d.accept())
                    page.goto(args.preview.resolve().as_uri())
                    expect(page.locator("#status")).to_have_attribute("data-workspace","ready")
                    result = CASES[name](Editor(page))
                environment = "offline preview"
            print(json.dumps(dict(case=name, chrome=browser.version, surface=environment, **result),ensure_ascii=False))
