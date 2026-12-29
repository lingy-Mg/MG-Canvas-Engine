"""Exercise hover previews, flow placement and animated mind map naming in Chrome."""
import argparse
import json
from pathlib import Path
from project_test_utils import saved_project_snapshot
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import export_action, history_action, professional_context, set_workspace_theme


def project(items):
    return dict(format="mg-canvas.project", version=1, assets={}, document=dict(
        id="interaction-check", schemaVersion=1, theme="paper", assets={},
        order=list(items), objects=items))


def check(page, preview):
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.add_init_script("""{
      // Prototype shapes moved out of the flow palette. Exercise a saved shortcut.
      localStorage.setItem("mg-canvas:shortcuts:v1",JSON.stringify({"shape-triangle":["Shift+Y"]}));
      const p=CanvasRenderingContext2D.prototype;
      window.paints={}; window.curves=[]; window.storeWrites=0;
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){storeWrites++;return put.apply(this,args);};
      function tap(name,observe){
        const original=p[name];
        p[name]=function(...args){if(this.canvas.id==='canvas')observe.apply(this,args);return original.apply(this,args);};
      }
      tap('setTransform',function(a,b,c,d,e,f){
        if(a>0&&a===d&&!b&&!c&&(e||f)){const r=this.canvas.getBoundingClientRect(),ratio=r.width/this.canvas.width;
          window.worldScreen={x:r.x+e*ratio,y:r.y+f*ratio,k:a*ratio};}
      });
      tap('fillRect',function(x,y,w,h){if(!x&&!y&&w>=this.canvas.clientWidth&&h>=this.canvas.clientHeight){curves=[];paints={};}});
      tap('fillText',function(text,x,y){if(this.textAlign==='center'){
        const v=new DOMPoint(x,y).matrixTransform(this.getTransform()),r=this.canvas.getBoundingClientRect();
        paints[text]=[r.x+v.x*r.width/this.canvas.width,r.y+v.y*r.height/this.canvas.height];
      }});
      tap('bezierCurveTo',function(){curves.push(this.globalAlpha);});
      window.watch=()=>{
        const frames=[];window.framesSeen=frames;
        function take(){
          if(window.framesSeen!==frames||frames.length>=140)return;
          const field=document.querySelector('.node-editor'),b=field?.getBoundingClientRect();
          frames.push({x:b?b.x+b.width/2:null,y:b?b.y+b.height/2:null,curves:[...curves],points:{...paints}});
          requestAnimationFrame(take);
        }
        take();
      };
    }""")
    page.goto(preview.resolve().as_uri())
    canvas=page.locator("#canvas")
    expect(canvas).to_be_visible()

    def frame():
        page.evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")

    def open_board(data):
        page.locator("#project-picker").set_input_files(dict(name="交互验证.mgcanvas",mimeType="application/json",
                                                            buffer=json.dumps(data,ensure_ascii=False).encode()))
        expect(page.locator("#status")).to_contain_text("项目已打开")
        ids=page.evaluate("""async ()=>(await mgCanvasTools.callTool('canvas_read',{detail:'full'}))
                           .structuredContent.objects.map(item=>item.object.id)""")
        assert ids==data["document"]["order"],ids
        page.locator("#fit").click()
        frame()

    def export():
        with page.expect_download() as event:
            export_action(page, "project-export").click()
        return saved_project_snapshot(Path(event.value.path()).read_bytes())

    def select_tool(kind):
        if kind == "triangle":
            canvas.focus()
            page.keyboard.press("Shift+y")
            return
        page.locator("#tool-shapes").click()
        page.locator("#shape-"+kind).click()

    ghost=page.locator("#placement-preview")
    undo=page.locator("#desktop-history [data-workbench-command=undo]")
    level=page.locator("#placement-level")
    def settings(section):
        page.locator("#desktop-settings-open").click()
        page.locator(f'[data-settings-page="{section}"]').click()

    def set_level(value):
        settings("interaction")
        level.select_option(value)
        page.keyboard.press("Escape")
    def check_level(value):
        settings("interaction")
        expect(level).to_have_value(value)
        page.keyboard.press("Escape")
    check_level("standard")
    set_level("off")
    page.reload()
    check_level("off")
    open_board(project({}))
    def toggle(control):
        settings("canvas" if control.startswith("#background-") else "interaction")
        page.locator(control).click()
        page.keyboard.press("Escape")
        frame()
    # Sample an empty board. No pattern should leak back from a cached background during camera changes.
    def background_pixels():
        return canvas.evaluate("""c=>{
          const data=c.getContext('2d').getImageData(0,0,192,192).data;
          const pixels=new Uint32Array(data.buffer);
          // Repeated readback can switch rasterizers. Compare the pattern's footprint, not antialias colors.
          const bits=pixels.map(pixel=>pixel===pixels[0]?0:1);
          return bits.some(Boolean)?bits.reduce((value,bit)=>(Math.imul(value,31)+bit)>>>0,0):null;
        }""")
    dots=background_pixels()
    assert dots is not None
    seen={dots}
    for mode in ("grid","lines","cross","isometric"):
        toggle("#background-"+mode)
        pixels=background_pixels()
        assert pixels is not None and pixels not in seen, mode
        seen.add(pixels)
    toggle("#background-none")
    assert background_pixels() is None
    page.locator("#zoom-in").click()
    frame()
    assert background_pixels() is None
    page.locator("#fit").click()
    toggle("#background-dots")
    assert background_pixels() == dots
    expect(undo).to_be_disabled()
    page.locator("#tool-mind").click()
    page.mouse.move(530,390)
    expect(ghost).to_be_hidden()
    select_tool("process")
    page.mouse.move(530,390)
    expect(ghost).to_be_hidden()
    page.mouse.down()
    page.mouse.move(610,450)
    expect(ghost).to_be_visible()  # Turning off hover must keep live drag sizing.
    page.keyboard.press("Escape")
    page.mouse.up()
    expect(ghost).to_be_hidden()
    expect(undo).to_be_disabled()
    set_level("standard")
    # Zoom and pan before arming. Pick the actual projection used by Canvas2D for the comparisons.
    page.locator("#zoom-in").click()
    page.mouse.move(520,327)
    page.mouse.down(button="middle")
    page.mouse.move(587,362,steps=3)
    page.mouse.up(button="middle")
    frame()
    cam=page.evaluate("worldScreen")
    assert cam["k"]>1,cam
    expect(page.locator("#status")).to_have_attribute("data-workspace","saved")
    baseline=page.evaluate("storeWrites")
    for tool,kind in [("path","path"),("connect","connector"),("ink","ink")]:
        page.locator("#tool-"+tool).click()
        page.mouse.move(520,322)
        expect(ghost).to_have_attribute("data-kind",kind)
        expect(ghost).to_be_visible()
        page.keyboard.press("Escape")
        expect(ghost).to_be_hidden()
    page.locator("#tool-mind").click()
    expect(ghost).to_be_hidden()
    canvas.dispatch_event("pointerenter",dict(pointerType="touch",pointerId=3,clientX=462,clientY=333))
    frame()
    expect(ghost).to_be_hidden()
    page.mouse.move(422,301)
    expect(ghost).to_have_attribute("data-kind","mind")
    expect(ghost).to_have_attribute("data-hint","中心主题")
    expect(ghost).to_have_css("pointer-events","none")
    expect(ghost.locator("rect")).to_be_visible()
    start=ghost.bounding_box()
    page.mouse.move(485,341)
    b=ghost.bounding_box()
    assert abs(b["x"]-start["x"]-63)<1 and abs(b["y"]-start["y"]-40)<1,(start,b)
    assert abs(b["width"]-154*cam["k"])<.06 and abs(b["height"]-66*cam["k"])<.06,b
    assert abs(b["x"]+b["width"]/2-485)<1 and abs(b["y"]+b["height"]/2-341)<1,b
    page.keyboard.down("Space")
    expect(ghost).to_be_hidden()
    page.keyboard.up("Space")
    expect(ghost).to_be_visible()
    page.mouse.down(button="right")
    page.mouse.move(513,365)
    frame()
    expect(ghost).to_be_hidden()
    page.mouse.up(button="right")
    expect(ghost).to_be_visible()
    cam=page.evaluate("worldScreen")
    page.keyboard.press("Escape")
    expect(ghost).to_be_hidden()
    page.keyboard.press("m")
    expect(ghost).to_be_visible()  # Keyboard activation reuses the resting mouse position.
    page.mouse.move(10,10)
    expect(ghost).to_be_hidden()
    page.locator("#tool-select").click()
    select_tool("decision")
    page.mouse.move(422,301)
    expect(ghost).to_be_visible()
    expect(ghost.locator(".diamond")).to_be_visible()
    page.mouse.move(485,341)
    b=ghost.bounding_box()
    assert abs(b["x"]+b["width"]/2-485)<1 and abs(b["width"]-110*cam["k"])<.06,b
    page.keyboard.press("Escape")
    expect(ghost).to_be_hidden()
    expect(undo).to_be_disabled()
    select_tool("triangle")
    page.mouse.move(550,370)
    expect(ghost.locator(".triangle")).to_be_visible()
    page.locator("#tool-select").click()
    expect(ghost).to_be_hidden()
    page.wait_for_timeout(360)  # Exceed the workspace's 280 ms debounce to detect an accidental write.
    assert page.evaluate("storeWrites")==baseline
    assert export()["document"]["objects"]=={}
    page.locator("#tool-table").click()
    page.locator("#place-table").click()
    page.mouse.move(408,272)
    page.mouse.down()
    page.mouse.move(512,298)
    expect(ghost).to_be_hidden()
    page.mouse.up()
    expect(ghost).to_be_visible()
    expect(undo).to_be_disabled()
    page.keyboard.press("Escape")
    field=page.get_by_role("textbox",name="脑图主题内容")
    for theme,strength in [("light","soft"),("dark","strong")]:
        set_workspace_theme(page,theme)
        set_level(strength)
        page.locator("#tool-mind").click()
        page.mouse.move(625,386)
        expect(ghost).to_be_visible()
        current=ghost.evaluate("e=>[+getComputedStyle(e).opacity,getComputedStyle(e).stroke]")
        if strength=="soft":
            faint=current
            page.keyboard.press("Escape")
        else:
            assert current[0]>faint[0]>0 and current[1]!=faint[1],(faint,current)
    bounds=ghost.bounding_box()
    page.mouse.click(625,386)
    expect(ghost).to_be_hidden()
    expect(field).to_be_focused()
    expect(field).to_have_value("中心主题")
    field.press("Enter")
    obj=next(iter(export()["document"]["objects"].values()))
    assert obj["kind"]=="mindmap" and len(obj["topics"])==1
    for axis,span in [("x","width"),("y","height")]:
        assert abs(cam[axis]+obj["origin"][axis]*cam["k"]-bounds[axis]-bounds[span]/2)<.06,(obj,bounds)
    history_action(page, "undo")
    expect(undo).to_be_disabled()
    set_level("standard")
    for kind,shape,drag in [("process","rect",False),("decision","diamond",True),("triangle","triangle",True)]:
        select_tool(kind)
        page.mouse.move(713,435)
        expect(ghost).to_be_visible()
        page.mouse.down()
        page.mouse.move(*( (555,354) if drag else (718,438) ),steps=3)
        frame()
        bounds=ghost.bounding_box()
        expect(undo).to_be_disabled()
        page.mouse.up()
        expect(ghost).to_be_hidden()
        obj=next(iter(export()["document"]["objects"].values()))
        assert obj["shape"]==shape
        actual=dict(x=cam["x"]+obj["at"]["x"]*cam["k"],y=cam["y"]+obj["at"]["y"]*cam["k"],
                    width=obj["width"]*cam["k"],height=obj["height"]*cam["k"])
        assert max(abs(actual[k]-bounds[k]) for k in actual)<.06,(actual,bounds)
        if not drag:
            assert (obj["width"],obj["height"])==(132,66)
        history_action(page, "undo")
        expect(undo).to_be_disabled()
        assert not export()["document"]["order"]

    topics={}
    for key,label,children in [("root","根主题",["r","l"]),("r","右主题",["r0"]),("l","左主题",["l0"]),
                               ("r0","原右主题",[]),("l0","原左主题",[])]:
        topics[key]=dict(id=key,text=label,childIds=children,collapsed=False)
    topics["l"]["side"]="left"
    topics["r"]["side"]="right"
    original=project({"tree":dict(kind="mindmap",id="tree",rootId="root",origin=dict(x=250,y=220),layout="balanced",theme="spectrum",topics=topics)})
    open_board(original)
    def select(text):
        # Following a newly inserted descendant can pan the opposite branch off screen.
        if not page.evaluate("text=>paints[text] && document.elementFromPoint(...paints[text])?.id==='canvas'",text):
            page.locator("#fit").click()
            frame()
        page.wait_for_function("text=>!!paints[text]",arg=text)
        xy=page.evaluate("text=>paints[text]",text)
        assert page.evaluate("xy=>document.elementFromPoint(...xy)?.id",xy)=="canvas",(text,xy)
        page.mouse.click(*xy)
    def start(text):
        select(text)
        page.evaluate("watch()")
        page.keyboard.press("Tab")
        assert field.evaluate("e=>e===document.activeElement")
    def check_frames(sibling):
        frames=page.evaluate("framesSeen")
        assert any(any(0<a<1 for a in f["curves"]) for f in frames), "no partial branch was painted"
        assert len({round(f["x"],1) for f in frames if f["x"] is not None})>=2,"the native editor stayed stationary"
        ys={round(f["points"][sibling][1]-f["points"]["根主题"][1],1) for f in frames if sibling in f["points"] and "根主题" in f["points"]}
        assert len(ys)>1,(sibling,ys)

    toggle("#reduce-motion")
    start("右主题")
    page.wait_for_function("()=>framesSeen.filter(f=>f.x!==null).length>=4")
    still=page.evaluate("framesSeen.filter(f=>f.x!==null)")
    assert not any(0<a<1 for f in still for a in f["curves"])
    assert len({round(f["x"],1) for f in still})==1
    page.keyboard.press("Escape")
    expect(field).not_to_be_attached()
    assert export()["document"]["objects"]["tree"]["topics"]==topics
    toggle("#reduce-motion")
    start("右主题")
    cdp=page.context.new_cdp_session(page)
    cdp.send("Input.imeSetComposition",{"text":"预","selectionStart":1,"selectionEnd":1})
    expect(field).to_be_focused()
    cdp.send("Input.insertText",{"text":"预约管理"})
    expect(field).to_have_value("预约管理")
    page.wait_for_timeout(55)  # Pass the candidate-confirmation guard while layout is still moving.
    page.keyboard.press("Tab")
    page.keyboard.insert_text("次级主题")
    page.keyboard.press("Tab")
    page.keyboard.insert_text("深层说明")
    page.keyboard.press("Enter")
    expect(field).not_to_be_attached()
    page.wait_for_function("()=>!!paints['深层说明']&&!curves.some(a=>a<1)")
    check_frames("原右主题")
    start("左主题")
    page.keyboard.insert_text("左侧新增")
    page.wait_for_function("()=>framesSeen.filter(f=>f.x!==null).length>=3")
    page.keyboard.press("Enter")
    page.wait_for_function("()=>!!paints['左侧新增']&&!curves.some(a=>a<1)")
    check_frames("原左主题")
    final=export()
    rows=final["document"]["objects"]["tree"]["topics"]
    assert len(rows)==len(topics)+4
    parent={child:r["text"] for r in rows.values() for child in r["childIds"]}
    for label,expected in [("预约管理","右主题"),("次级主题","预约管理"),("深层说明","次级主题"),("左侧新增","左主题")]:
        assert parent[next(k for k,r in rows.items() if r["text"]==label)]==expected
    select("右主题")
    page.evaluate("watch()")
    page.keyboard.press("Delete")
    page.wait_for_function("()=>framesSeen.some(f=>f.curves.some(a=>a>.05&&a<.95))")
    page.keyboard.press("Control+z")
    page.wait_for_function("()=>!!paints['深层说明']&&!curves.some(a=>a<1)")
    assert export()==final
    open_board(final)
    page.wait_for_function("()=>!!paints['左侧新增']&&!!paints['深层说明']")
    assert export()==final

    # Normal editing starts on a printable key. The very click that submits it must also perform its usual action.
    flow=dict(kind="shape",id="step",shape="rect",at=dict(x=0,y=0),width=136,height=62,rotation=0,
              cornerRadius=9,fill="#d4dce7",stroke="#6598d6",label="流程编辑")
    root=dict(kind="mindmap",id="map",origin=dict(x=400,y=35),rootId="root",layout="right",
              topics={"root":dict(id="root",text="编辑根节点",childIds=[],collapsed=False)})
    open_board(project({"step":flow,"map":root}))
    select("流程编辑")
    page.keyboard.type("7")
    label_field=page.get_by_role("textbox",name="流程节点名称")
    expect(label_field).to_have_value("7")
    page.keyboard.insert_text("号申请")
    select("编辑根节点")
    expect(label_field).not_to_be_attached()
    page.keyboard.type("8")
    expect(field).to_have_value("8")
    page.mouse.click(920,710)
    expect(field).not_to_be_attached()
    select("7号申请")
    select("7号申请")
    expect(label_field).to_be_focused()
    label_field.fill("会议审批")
    page.locator("#tool-hand").click()
    expect(label_field).not_to_be_attached()
    expect(page.locator("#tool-hand")).to_have_attribute("aria-pressed","true")
    contents=export()["document"]["objects"]
    assert contents["step"]["label"]=="会议审批" and contents["map"]["topics"]["root"]["text"]=="8"

    ai_text = "AI 第一行\nAI 第二行"
    topics = {"root": {**contents["map"]["topics"]["root"], "text": ai_text}}
    edited = page.evaluate("""async topics => {
      const {revision} = (await mgCanvasTools.callTool('canvas_read')).structuredContent;
      return (await mgCanvasTools.callTool('canvas_edit', {baseRevision: revision, operationId: 'multiline-topic',
        operations: [{op: 'update', id: 'map', fields: {topics}}]})).structuredContent;
    }""", topics)
    assert edited["ok"], edited
    page.wait_for_function("() => paints['AI 第一行']?.[1] < paints['AI 第二行']?.[1]")
    page.locator("#tool-select").click()
    select("AI 第一行")
    page.keyboard.press("F2")
    expect(field).to_have_value(ai_text)
    field.dispatch_event("compositionstart")
    field.press("Enter")
    expect(field).to_have_value(ai_text)
    field.dispatch_event("compositionend")
    page.wait_for_timeout(55)  # Allow the next key after the candidate-confirmation guard.
    field.press("Shift+Enter")
    expect(field).to_be_focused()
    expect(field).to_have_value(ai_text + "\n")
    field.press("Control+z")
    expect(field).to_have_value(ai_text)
    field.press("Shift+Enter")
    page.keyboard.insert_text("手动第三行")
    expect(field).to_have_value(ai_text + "\n手动第三行")
    field.press("Enter")
    expect(field).not_to_be_attached()
    page.wait_for_function("() => paints['AI 第二行']?.[1] < paints['手动第三行']?.[1]")
    edited_project = export()
    assert edited_project["document"]["objects"]["map"]["topics"]["root"]["text"] == ai_text + "\n手动第三行"
    history_action(page, "undo")
    page.wait_for_function("() => !!paints['AI 第二行'] && !paints['手动第三行']")
    history_action(page, "redo")
    page.wait_for_function("() => !!paints['手动第三行']")
    open_board(edited_project)
    page.wait_for_function("() => paints['AI 第二行']?.[1] < paints['手动第三行']?.[1]")
    assert not errors,errors
    print("Verified hover settings, mind root, point and brush previews, three flow silhouettes, cancellation without saving, projected bounds after pan/zoom, "
          "left and right animated branches, sibling reflow, immediate IME input, chained Tab, interrupted deletion, undo and reopening. "
          "Direct typing, one-click exits, AI topic line breaks and native Shift+Enter with undo/redo and reopening also passed.")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview",type=Path)
    args=parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
        with professional_context(browser, viewport={"width":1440,"height":900}) as context:
            check(context.new_page(),args.preview)
