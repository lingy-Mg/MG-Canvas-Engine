"""Exercise the selected object's actual toolbar in the shipped offline editor."""
import argparse
import json
from pathlib import Path
import runpy

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import (
    canvas_status, export_action, history_action, live_object, load_demo, open_object_menu, open_object_section,
    professional_context, set_workspace_theme,
)
from project_test_utils import project_payload


def ticks(p):
    p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")


def export(p):
    with p.expect_download() as download:
        export_action(p, "project-export").click()
    return project_payload(Path(download.value.path()).read_bytes())


def load(p,doc):
    p.locator("#project-picker").set_input_files({"name":"工具栏验收.mgcanvas","mimeType":"application/json","buffer":json.dumps(doc,ensure_ascii=False).encode()})
    expect(p.locator("#status")).to_contain_text("项目已打开")
    ticks(p);p.locator("#fit").click();ticks(p)


def choose(p,id):
    if not p.locator("#layers-panel").is_visible():p.locator("#toggle-layers").click()
    p.locator(f'#layers [data-id="{id}"]').click()
    if p.locator("#layers-panel").is_visible():p.locator("#close-layers").click()
    # The expanded properties panel takes over formatting from the floating toolbar.
    if p.locator("#mind-quick-panel").is_visible():
        p.locator("#close-mind-properties").click()
        expect(p.locator("#mind-quick-panel")).to_be_hidden()
    ticks(p)


def react_control(locator):
    expect(locator).to_be_visible()
    assert locator.evaluate("e=>Object.keys(e).some(k=>k.startsWith('__reactFiber$'))"), locator


def check_rail(page, overflow=False):
    bar = page.locator("#text-format-bar")
    expect(bar).to_be_visible()
    metrics = bar.evaluate("""bar => {
      const surface = el => ['backgroundColor','borderColor','borderRadius','boxShadow'].map(k=>getComputedStyle(el)[k]);
      const strip = bar.querySelector('.format-strip');
      const controls = [...strip.querySelectorAll('button,input')].filter(el=>el.getClientRects().length);
      const boxes = controls.map(el=>el.getBoundingClientRect());
      return {sameSurface:JSON.stringify(surface(bar))===JSON.stringify(surface(bar.querySelector('#format-options'))),
        heights:[...new Set(boxes.map(b=>b.height))], centers:boxes.map(b=>b.y+b.height/2),
        overflow:strip.scrollWidth>strip.clientWidth+1};
    }""")
    # Floating controls share the format popup's surface, with 32px desktop targets.
    assert metrics["sameSurface"] and metrics["heights"] == [32], metrics
    assert max(metrics["centers"]) - min(metrics["centers"]) <= 1, metrics
    assert metrics["overflow"] == overflow, metrics
    for arrow in bar.locator(".format-scroll").all():
        if overflow:
            expect(arrow).to_be_visible()
        else:
            expect(arrow).to_be_hidden()


def sample(p):
    load_demo(p)
    initial=export(p)["document"]["objects"]
    text=dict(initial["mind-heading"],id="title",text="发布计划",at={"x":-425,"y":-52},width=190,height=51,fontSize=32,color="#243854")
    shape=dict(initial["flow-source"],shape="rect",rotation=0,cornerRadius=4,strokeWidth=0)
    sticky=dict(shape,id="memo",at={"x":-173,"y":-58},width=202,height=139,fill="#f9e7a6",label="发布前核对\n确认文案与配图\n周五交付",content={"kind":"sticky","fontSize":19})
    doc=dict(shape,id="guide",at={"x":105,"y":-82},width=314,height=193,fill="#fcfdff",label="## 编辑说明\n核对正文中的关键文字。\n- 更新会议纪要\n- 确认最终版本",content={"kind":"markdown","fontSize":16})
    return {"schemaVersion":1,"id":"toolbar-review","theme":"paper","assets":{},"objects":{o["id"]:o for o in [text,sticky,doc]},"order":["title","memo","guide"]}


def card_style(record):
    if "content" in record:
        return record["content"]
    return json.loads(record["stroke"].removeprefix("mgcanvas:card-style/1:"))[1]


def check_markdown_toolbar(p):
    rich=p.locator(".markdown-field")
    bar=p.locator("#text-format-bar");strip=bar.locator(".format-strip")
    def select_words(row,word):
        rich.locator(".cm-line").nth(row).evaluate("""(el,word)=>{
          const t=[...el.childNodes].find(n=>n.nodeType===3&&n.textContent.includes(word)),i=t.textContent.indexOf(word);
          const r=document.createRange();r.setStart(t,i);r.setEnd(t,i+word.length);getSelection().removeAllRanges();getSelection().addRange(r);
        }""",word)
        ticks(p)
    select_words(1,"关键文字")
    strip.get_by_role("button",name="20 像素").click()
    expect(p.locator(".card-editor")).to_have_css("font-size","20px")
    strip.get_by_role("button",name="整篇字色 · 蓝色").click()
    expect(rich).to_be_focused();assert p.evaluate("getSelection().toString()")=="关键文字"
    bar.get_by_role("button",name="所选文字粗体").click()
    expect(rich.locator(".cm-atomic-strong").filter(has_text="关键文字").last).to_have_text("关键文字")
    assert p.evaluate("getSelection().toString()")=="关键文字"
    bar.get_by_role("button",name="当前段落设为一级标题").click()
    expect(rich.locator(".cm-atomic-h1")).to_have_text("# 核对正文中的**关键文字**。")
    assert p.evaluate("getSelection().toString()")=="关键文字"
    bar.get_by_role("button",name="编号列表",exact=True).click()
    expect(rich.locator(".cm-line").nth(1).locator(".cm-atomic-list-marker")).to_have_text("1.")
    rich.press("Control+z");expect(rich.locator(".cm-atomic-h1")).to_be_visible()
    rich.press("Control+Shift+z");expect(rich.locator(".cm-line").nth(1).locator(".cm-atomic-list-marker")).to_have_text("1.")
    rich.dispatch_event("compositionstart")
    bar.get_by_role("button",name="当前段落设为二级标题").click()
    expect(rich).to_be_focused()
    expect(rich.locator(".cm-line").nth(1).locator(".cm-atomic-list-marker")).to_have_text("1.")
    rich.dispatch_event("compositionend");p.wait_for_timeout(60)
    rich.press("Control+Enter")


def run(page,preview,shots):
    p=page;p.set_default_timeout(5000);p.on("dialog",lambda d:d.accept());errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.goto(preview.as_uri())
    expect(p.locator("#status")).to_have_attribute("data-workspace", "ready")
    assert p.locator("#inspector-panel,#toggle-inspector,#close-inspector").count()==0
    set_workspace_theme(p, "light");doc=sample(p)
    bar=p.locator("#text-format-bar");strip=bar.locator(".format-strip")
    widths={}
    for id,kind in (("title","text"),("memo","sticky"),("guide","markdown")):
        load(p,doc)
        choose(p,id);expect(bar).to_have_attribute("data-layout",kind);expect(bar).to_be_visible()
        check_rail(p)
        widths[kind]=bar.bounding_box()["width"]
        for label in ("图层顺序", "变换", "更多", "文档操作", "转换为便签", "设为无底色"):
            expect(bar.get_by_role("button", name=label, exact=True)).to_be_hidden()
        menu=open_object_menu(p)
        command={"text":"转换为便签","sticky":"设为无底色","markdown":"转换为脑图"}[kind]
        expect(menu.get_by_role("menuitem",name=command,exact=True)).to_be_enabled()
        expect(menu.get_by_role("menuitem",name="编辑文字")).to_have_count(0)
        if shots:p.screenshot(path=shots/f"context-menu-{kind}.png")
        menu.get_by_role("menuitem",name="图层顺序",exact=True).press("ArrowRight")
        expect(p.locator("#arrange-submenu").get_by_role("menuitem",name="置于顶层")).to_be_visible()
        p.keyboard.press("Escape")
        expect(menu.get_by_text("变换…",exact=True)).to_have_count(0)
        expect(p.locator('#inspector [name="textX"],#inspector [name="x"]')).to_have_count(0)
        p.keyboard.press("Escape")
        expect(p.locator("#canvas")).to_be_focused()
        assert widths[kind]<=min(1040,p.viewport_size["width"]-12) and strip.bounding_box()["height"]<52,(kind,widths,strip.bounding_box())
        size=strip.get_by_role("spinbutton",name="自定义字号");expect(size).to_have_count(1)
        if kind=="sticky":
            expect(size).to_have_value("19");expect(size).to_have_attribute("data-current","true")
            expect(strip.get_by_role("button",name="便签纸色 · 浅黄")).to_have_attribute("aria-pressed","true")
        if shots:p.screenshot(path=shots/f"M5BA-Toolbar-{kind}.png")
        presets={"text":[16,24,32],"sticky":[16,20,24],"markdown":[14,16,20]}[kind]
        sizes=strip.get_by_role("group",name="整篇文档字号" if kind=="markdown" else "字号",exact=True)
        expect(sizes.get_by_role("button")).to_have_count(3)
        def item():return live_object(p,id)
        def style():
            record=item()
            return record if kind=="text" else card_style(record)
        for n in presets:
            direct=sizes.get_by_role("button",name=f"{n} 像素",exact=True);direct.click()
            expect(direct).to_have_attribute("aria-pressed","true");expect(size).to_have_value(str(n))
            assert style()["fontSize"]==n
        size.fill("19");size.press("Enter");expect(size).to_have_attribute("data-current",str(19 not in presets).lower())
        assert style()["fontSize"]==19
        for key in strip.locator("[data-quick-paint]").evaluate_all("els => els.map(el => el.dataset.quickPaint)"):
            paint=strip.locator(f'[data-quick-paint="{key}"]')
            swatches=paint.locator("button[data-paint-value]")
            assert 2<=swatches.count()<=(5 if kind=="sticky" else 4)
            for direct in swatches.all():
                value=direct.get_attribute("data-paint-value");direct.click()
                expect(direct).to_have_attribute("aria-pressed","true")
                expect(paint.locator('button[aria-pressed="true"]')).to_have_count(1)
                expect(bar.locator("#format-options")).to_be_hidden()
                if key=="ink" and value!="auto":assert style()["color"].lower()==value
                elif key=="background":assert item().get("background" if kind=="text" else "fill","transparent")==value
        if kind=="sticky":
            before=item();strip.get_by_role("button",name="便签纸色 · 薄荷").click()
            after=item();assert after["fill"]=="#c2ebd9"
            history_action(p,"undo");assert item()==before
            history_action(p,"redo");assert item()==after
        assert export(p)["document"]["objects"][id]==item()
    load(p,doc)
    choose(p,"title")
    bar.get_by_role("button",name="选择字体",exact=True).click()
    bar.get_by_role("button",name="思源宋体",exact=True).click()
    spin=bar.get_by_role("spinbutton",name="自定义字号")
    spin.fill("30");spin.fill("31");spin.press("Control+z");expect(spin).to_have_value("32")
    spin.press("Control+Shift+z");expect(spin).to_have_value("31")
    spin.press("Enter");strip.get_by_role("button",name="32 像素").click()
    assert export(p)["document"]["objects"]["title"]["fontFamily"]=="noto-serif"
    choose(p,"memo")
    bar.get_by_role("button",name="更多纸色").click()
    bar.get_by_role("button",name="#14785a",exact=True).click()
    bar.get_by_role("button",name="居中",exact=True).click()
    note=export(p)["document"]["objects"]["memo"]
    assert note["fill"]=="#14785a" and card_style(note)["align"]=="center"
    choose(p,"guide");p.locator("#canvas").press("F2");rich=p.locator(".markdown-field");expect(rich).to_be_focused()
    check_markdown_toolbar(p)
    saved=export(p);load(p,saved);assert export(p)["document"]==saved["document"]
    for theme in ("dark","light"):
        p.set_viewport_size({"width":375,"height":650});set_workspace_theme(p, theme);p.locator("#fit").click()
        for id,kind,menu in [("title","text","选择字体"),("memo","sticky","更多纸色"),("guide","markdown","段落样式")]:
            choose(p,id)
            if kind=="markdown":
                bar.get_by_role("button",name="编辑文档",exact=True).click()
                expect(p.locator(".markdown-field")).to_be_focused()
            bar.get_by_role("button",name=menu,exact=True).click();panel=bar.locator("#format-options")
            expect(panel).to_be_visible()
            for el in (bar,panel):
                bounds=el.bounding_box()
                assert bounds["x"]>=-1 and bounds["x"]+bounds["width"]<=376 and bounds["y"]>=0 and bounds["y"]+bounds["height"]<=651,(kind,bounds)
            p.keyboard.press("Escape")
            if kind=="markdown":p.locator(".markdown-field").press("Control+Enter")
    check_table_switch(p,doc["objects"]["memo"],shots)
    assert not errors,errors
    print("Object toolbar widths (CSS px)",widths,"verified selection, immediate edits, history, reopen, IME and narrow menus.",flush=True)

def check_table_switch(p,memo,shots):
    table={"kind":"table","id":"grid","at":{"x":140,"y":-80},"width":320,"height":120,"rotation":0,
           "style":{"background":"#fcf2d8"},"cells":[[{"text":"甲"},{"text":"乙"}],[{"text":"丙"},{"text":"丁"}]]}
    doc={"schemaVersion":6,"id":"shared-bar","theme":"paper","objects":{"memo":memo,"grid":table},"order":["memo","grid"],"assets":{}}
    p.set_viewport_size({"width":1180,"height":760});load(p,doc);choose(p,"grid")
    bar=p.locator("#text-format-bar");strip=bar.locator(".format-strip")
    expect(bar).to_have_attribute("data-layout","table")
    width=bar.bounding_box()["width"]
    check_rail(p)
    if shots:p.screenshot(path=shots/"M5BA-Toolbar-table.png")
    expect(strip.locator('[data-quick-paint="background"]')).to_have_count(0)
    def click(name):
        b=strip.get_by_role("button",name=name,exact=True);b.click();expect(b).to_have_attribute("aria-pressed","true")
    def grid():return live_object(p,"grid")
    click("24 像素");click("字色 · 蓝色")
    whole=grid();assert whole["style"]=={"fontSize":24,"color":"#3567bd","background":"#fcf2d8"}
    rect=p.locator(".table-controls").bounding_box()
    p.mouse.click(rect["x"]+rect["width"]*.75,rect["y"]+rect["height"]*.75)
    click("14 像素");click("字色 · 红色")
    cell=grid();assert cell["cells"][1][1]["style"]=={"fontSize":14,"color":"#be384c"}
    assert cell["style"]==whole["style"] and cell["cells"][0]==whole["cells"][0] and cell["cells"][1][0]==whole["cells"][1][0]
    history_action(p,"undo");assert grid()["cells"][1][1]["style"]=={"fontSize":14}
    history_action(p,"redo");assert grid()==cell
    for theme in ("dark","light"):
        p.set_viewport_size({"width":375,"height":650});set_workspace_theme(p, theme);p.locator("#fit").click()
        choose(p,"memo");expect(bar).to_have_attribute("data-layout","sticky");click("便签纸色 · 天蓝")
        choose(p,"grid");expect(bar).to_have_attribute("data-layout","table")
        check_rail(p,overflow=True)
        back,forward=bar.locator(".format-scroll").all()
        expect(back).to_be_disabled();forward.click();expect(back).to_be_enabled()
        p.locator("#canvas").press("Alt+F10")
        # Alt+F10 targets the properties sheet. Exercise toolbar navigation separately.
        expect(p.locator("#mind-quick-panel .font-picker summary")).to_be_focused()
        p.keyboard.press("Escape")
        expect(p.locator("#toggle-mind-properties")).to_be_focused()
        first=strip.get_by_role("button",name="选择字体",exact=True)
        first.focus();expect(first).to_be_focused()
        p.keyboard.press("End")
        expect(strip.get_by_role("button",name="编辑单元格",exact=True)).to_be_focused()
        p.keyboard.press("ArrowLeft")
        end=strip.get_by_role("button",name="更多字色",exact=True)
        expect(end).to_be_focused()
        p.keyboard.press("Enter");expect(bar.locator("#format-options")).to_be_visible()
        p.keyboard.press("Escape");expect(end).to_be_focused()
        assert end.evaluate("b=>{const t=b.getBoundingClientRect(),s=b.closest('.format-strip').getBoundingClientRect();return t.left>=s.left-1&&t.right<=s.right+1}")
        if shots:p.screenshot(path=shots/f"M5BA-Toolbar-table-{theme}-narrow.png")
        expect(strip.locator('[data-quick-paint="background"]')).to_have_count(0)
        strip.get_by_role("button",name="更多字色").click()
        expect(bar.locator("#format-options")).to_be_visible()
        expect(bar.locator("#format-options").get_by_role("button",name="透明背景")).to_have_count(0)
        p.keyboard.press("Escape")
    saved=export(p)
    assert saved["document"]["objects"]["grid"]==cell
    load(p,saved)
    assert grid()==cell and export(p)["document"]["objects"]["memo"]["fill"]=="#cde5fd"
    print("Table toolbar width (CSS px)",width,"verified direct whole/cell formatting and sticky paper after switching.",flush=True)

def migrated(p,shots):
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    fixture=Path(__file__).resolve().parents[1]/"docs/fixtures/M5S-Cubic-Paths.mgcanvas"
    board=json.loads(fixture.read_bytes());p.set_viewport_size({"width":1180,"height":760});load(p,board)
    set_workspace_theme(p,"dark")
    bar=p.locator("#text-format-bar");options=p.locator("#mind-quick-panel")
    def state(id):return live_object(p,id)
    def open_group(name):
        open_object_section(p,name)
        expect(options).to_be_visible()
    def custom_field(name):
        selector=f'[name="{name}"]'
        custom=options.locator("details:not([open])").filter(has=p.locator(selector))
        if custom.count():custom.locator(":scope > summary").click()
        field=options.locator(selector)
        expect(field).to_be_visible()
        return field
    edited={}
    for id,section,field,path,value in [
        ("flow-submit","外观","radius",["cornerRadius"],15),
        ("flow-review","外观","strokeWidth",["strokeWidth"],7),
        ("flow-first","连线样式","connectorWidth",["strokeWidth"],9),
        ("open-path","路径样式","pathWidth",["strokeWidth"],8),
        ("sample-ink","笔迹样式","selectedInkWidth",["baseWidth"],13),
        ("qa-label","完整文字属性","textSize",["fontSize"],31)]:
        choose(p,id)
        if id=="sample-ink":expect(bar).to_be_hidden()
        else:
            expect(bar).to_have_attribute("data-layout","text" if id=="qa-label" else "object")
            check_rail(p)
        if shots:p.screenshot(path=shots/f"toolbar-{id}-dark.png")
        open_group(section)
        f=custom_field(field)
        before=state(id);f.fill("");assert state(id)==before
        f.fill(str(value+1));f.fill(str(value));f.press("Tab");after=state(id)
        v=after
        for k in path:v=v[k]
        assert abs(v-value)<1e-6,(field,v)
        history_action(p,"undo");assert state(id)==before,(field,"undo")
        history_action(p,"redo");assert state(id)==after,(field,"redo")
        edited[id]=after
    choose(p,"qa-picture");menu=open_object_menu(p);submenu=p.locator("#arrange-submenu")
    shadow=menu.get_by_role("menuitemcheckbox",name="图片阴影");lock=menu.get_by_role("menuitemcheckbox",name="锁定比例")
    picture_options=menu.get_by_role("menuitem",name="复制与导出",exact=True)
    expect(menu.get_by_text("变换…",exact=True)).to_have_count(0)
    expect(menu.get_by_role("menuitem",name="恢复原始比例")).to_have_count(0)
    expect(bar).to_have_attribute("data-layout","object")
    react_control(bar.get_by_role("button",name="锁定比例",exact=True))
    react_control(bar.get_by_role("button",name="阴影",exact=True))
    if shots:p.screenshot(path=shots/"image-context-menu.png")
    picture_options.click()
    expect(menu).to_be_visible()
    expect(submenu.get_by_role("menuitem",name="返回",exact=True)).to_be_hidden()
    main,child=menu.bounding_box(),submenu.bounding_box()
    assert child["x"]>=main["x"]+main["width"] or child["x"]+child["width"]<=main["x"]
    if shots:p.screenshot(path=shots/"image-context-submenu.png")
    p.keyboard.press("ArrowLeft")
    expect(picture_options).to_be_focused()
    expect(shadow).to_be_checked();shadow.click()
    projected=export(p);image=projected["document"]["objects"]["qa-picture"]
    assert image.get("shadow") is False or "qa-picture" in projected.get("shadowlessImages",[])
    assert projected["assets"]==board["assets"]
    for key,record in edited.items():
        assert projected["document"]["objects"][key]==record,key
    history_action(p,"undo");open_object_menu(p);expect(shadow).to_be_checked()
    history_action(p,"redo");open_object_menu(p);expect(shadow).not_to_be_checked()
    expect(lock).to_be_checked();lock.click();assert state("qa-picture")["lockAspect"] is False
    distorted=export(p)
    distorted["document"]["objects"]["qa-picture"]["height"]+=42
    load(p,distorted);choose(p,"qa-picture");open_object_menu(p)
    menu.get_by_role("menuitem",name="恢复原始比例").click()
    open_object_menu(p)
    expect(menu.get_by_role("menuitem",name="恢复原始比例")).to_have_count(0)
    p.keyboard.press("Escape")
    img=state("qa-picture");asset=board["document"]["assets"][img["assetId"]]
    assert abs(img["width"]/img["height"]-asset["pixelWidth"]/asset["pixelHeight"])<.022
    saved=export(p);load(p,saved);choose(p,"qa-picture")
    open_object_menu(p);expect(shadow).not_to_be_checked();expect(lock).not_to_be_checked()
    p.keyboard.press("Escape");p.keyboard.press("Escape")
    for id,group,marker in [("flow-first","端点与折点","端点"),("flow-submit","节点文字","节点文字"),("closed-path","路径样式","填充")]:
        choose(p,id);open_group(group);expect(options).to_contain_text(marker)
    choose(p,"mind-booking")
    p.locator("#toggle-mind-properties").click()
    expect(options).to_contain_text("整图布局")
    expect(options).to_contain_text("整图大小")
    expect(p.locator("#mind-tools").get_by_role("button",name="图层顺序")).to_have_count(0)
    choose(p,"open-path");react_control(bar.get_by_role("button",name="编辑顶点",exact=True))
    choose(p,"qa-label");open_group("完整文字属性");react_control(options.locator(".font-picker summary"))
    choose(p,"flow-submit");open_group("节点文字")
    label=options.get_by_role("textbox",name="节点文字")
    for control in [options,label]:
        react_control(control)
    original=state("flow-submit");label.focus();label.press("Control+a")
    native_field=label.element_handle()
    ime=p.context.new_cdp_session(p)
    ime.send("Input.imeSetComposition",{"text":"审批","selectionStart":2,"selectionEnd":2})
    expect(label).to_be_focused()
    assert label.evaluate("(e,original)=>e===original",native_field)
    ime.send("Input.insertText",{"text":"审批通过"});ime.detach()
    expect(label).to_have_value("审批通过");label.press("Enter")
    assert state("flow-submit")["label"]=="审批通过"
    label.press("Control+z");assert state("flow-submit")==original
    label.press("Control+Shift+z");assert state("flow-submit")["label"]=="审批通过"
    remove=open_object_menu(p).get_by_role("menuitem", name="删除节点", exact=True)
    react_control(remove)
    remove.click();assert "flow-submit" not in export(p)["document"]["objects"]
    history_action(p,"undo");assert state("flow-submit")["label"]=="审批通过"
    choose(p,"flow-first")
    react_control(open_object_menu(p).get_by_role("menuitem", name="删除连线", exact=True))
    p.keyboard.press("Escape")
    open_group("端点与折点")
    before=state("flow-first")
    end=options.locator(".endpoint-rows").last
    rebind=end.get_by_role("button",name="重绑");detach=end.get_by_role("button",name="解绑")
    expect(options.get_by_role("button",name="添加拐点")).to_be_hidden()
    for control in [rebind,detach]:
        react_control(control)
    target=state("flow-display");rebind.click()
    xy=p.evaluate("""async point=>{
      const {viewport:c}=(await mgCanvasTools.callTool("canvas_read",{limit:1})).structuredContent;
      const r=document.querySelector("#canvas").getBoundingClientRect();
      return [r.left+c.offset.x+point.x*c.zoom,r.top+c.offset.y+point.y*c.zoom];
    }""",{"x":target["at"]["x"]+target["width"]/2,"y":target["at"]["y"]})
    p.mouse.click(*xy);ticks(p)
    rebound=state("flow-first");assert rebound["to"]=={"kind":"anchor","objectId":"flow-display","portId":"north"},rebound
    history_action(p,"undo");assert state("flow-first")==before
    history_action(p,"redo");assert state("flow-first")==rebound
    choose(p,"flow-first");open_group("端点与折点");detach.click()
    assert state("flow-first")["to"]["kind"]=="free"
    history_action(p,"undo");assert state("flow-first")==rebound
    print("Verified React-rendered node label, delete and endpoint actions, Chinese composition, rebind and undo/redo.",flush=True)
    # Multi-select via the layer list and check that group-level tools replace the single-object palette.
    choose(p,"flow-submit");p.locator("#toggle-layers").click()
    p.locator('#layers [data-id="flow-review"]').click(modifiers=["Shift"])
    p.locator("#close-layers").click();ticks(p);open_group("外观")
    expect(options.locator('[name="deltaX"]')).to_have_count(0)
    ids=["flow-submit","flow-review"]
    assert set(canvas_status(p)["selection"]["ids"])==set(ids)
    before=[state(k) for k in ids]
    custom_field("strokeWidth").fill("12")
    assert all(state(k)["strokeWidth"]==12 for k in ids)
    history_action(p,"undo");assert [state(k) for k in ids]==before
    align=open_object_menu(p).get_by_role("menuitem",name="对齐与分布")
    align.click();expect(submenu.get_by_role("menuitem",name="水平居中")).to_be_enabled()
    expect(submenu.get_by_role("menuitem",name="水平等距分布")).to_have_count(0)
    p.keyboard.press("ArrowLeft");expect(align).to_be_focused()
    menu.get_by_role("menuitem",name="创建分组").click()
    assert export(p)["document"]["flowGroups"]["members"]
    open_object_menu(p)
    menu.get_by_role("menuitem",name="取消分组").click()
    for id,group in [("flow-submit","外观"),("flow-first","端点与折点"),("open-path","路径样式"),("sample-ink","笔迹样式")]:
        p.set_viewport_size({"width":320,"height":640});p.locator("#fit").click();choose(p,id)
        open_group(group)
        for el in [options]+([bar] if bar.is_visible() else []):
            box=el.bounding_box();assert box["x"]>=-1 and box["x"]+box["width"]<=321 and box["y"]>=0 and box["y"]+box["height"]<=641,(id,box)
        p.keyboard.press("Escape")
    assert not errors,errors
    print("Verified image controls and asset bytes, shape/line/path/ink/text appearance, grouped undo/redo, multi-select/group and narrow properties.",flush=True)


def remounted(browser):
    """Use the lifecycle suite's real StrictMode entry so both editors live in the same tab."""
    root=Path(__file__).resolve().parents[1]
    fixture=runpy.run_path(str(root/"scripts/check-viewport-lifecycle-browser.py"))
    def ready(p):
        expect(p.locator("#canvas")).to_be_visible()
        status=canvas_status(p)
        assert status["ok"] and status["board"]["objectCount"],status
    origin=fixture["ORIGIN"]
    with fixture["strict_workspace"](browser, {"width":1180,"height":780}) as (ctx,_):
        p=ctx.new_page();p.set_default_timeout(5000);p.on("dialog",lambda d:d.accept());errors=[]
        p.on("pageerror",lambda x:errors.append(str(x)))
        p.goto(origin);p.evaluate("mountEditor()");ready(p);choose(p,"mind-heading")
        bar=p.locator("#text-format-bar")
        old_button=bar.get_by_role("button",name="24 像素",exact=True).element_handle()
        p.locator("#canvas").press("F2")
        field=p.get_by_role("textbox",name="独立文字内容")
        expect(field).to_be_focused();field.fill("重挂后保留的输入");old_input=field.element_handle()
        p.evaluate("unmountEditor();mountEditor()");ready(p)
        expect(field).to_have_value("重挂后保留的输入")
        assert not old_input.evaluate("e=>e.isConnected") and not old_button.evaluate("e=>e.isConnected")
        expect(field).to_be_focused();field.press("Control+Enter")
        assert live_object(p,"mind-heading")["text"]=="重挂后保留的输入"
        load(p,json.loads((root/"docs/fixtures/M5S-Cubic-Paths.mgcanvas").read_bytes()));choose(p,"qa-label")
        before=live_object(p,"qa-label")
        old_button.evaluate("e=>e.click()")
        assert live_object(p,"qa-label")==before
        size=16 if before["fontSize"]!=16 else 24
        new_button=bar.get_by_role("button",name=f"{size} 像素",exact=True)
        react_control(new_button);new_button.click()
        assert live_object(p,"qa-label")["fontSize"]==size
        history_action(p,"undo");assert live_object(p,"qa-label")==before
        p.evaluate("unmountEditor()");assert not errors,errors
        print("Verified same-tab StrictMode remount, draft recovery, expired controls and one-step undo on the new board.",flush=True)


if __name__=="__main__":
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument("preview",type=Path);args.add_argument("--screenshots",type=Path);args=args.parse_args()
    if args.screenshots:args.screenshots.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel="chrome",headless=True,chromium_sandbox=True)
        p=professional_context(b, viewport={"width":1180,"height":760}, device_scale_factor=1).new_page()
        run(p,args.preview.resolve(),args.screenshots);migrated(p,args.screenshots);remounted(b);b.close()
