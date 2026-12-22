"""Exercise live selection and mind-map range paste in Chromium."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_menu_group, set_workspace_theme


def project(rows):
    return dict(format="mg-canvas.project", version=1, assets={}, document=dict(
        schemaVersion=1, id="selection-count", theme="paper", assets={},
        order=[row["id"] for row in rows], objects={row["id"]: row for row in rows}))


def check(page, preview):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    # Read what the canvas actually painted, including CSS/device pixel conversion.
    page.add_init_script("""{
      const proto=CanvasRenderingContext2D.prototype, transform=proto.setTransform, stroke=proto.strokeRect;
      const fill=proto.fillRect, label=proto.fillText;
      window.topicPoints={}; window.topicOutlines=[];
      proto.setTransform=function(a,b,c,d,e,f){
        if(this.canvas.id==="canvas"&&(e||f)) window.camera=[a,d,e,f];
        return transform.apply(this,arguments);
      };
      proto.fillRect=function(x,y,w,h){
        if(this.canvas.id==="canvas"&&x===0&&y===0&&Math.ceil(w*devicePixelRatio)===this.canvas.width&&
          Math.ceil(h*devicePixelRatio)===this.canvas.height)window.topicOutlines=[];
        return fill.apply(this,arguments);
      };
      proto.fillText=function(text,x,y){
        if(this.canvas.id==="canvas"&&this.textAlign==="center"){
          const p=new DOMPoint(x,y).matrixTransform(this.getTransform()),r=this.canvas.getBoundingClientRect();
          topicPoints[text]=[r.left+p.x*r.width/this.canvas.width,r.top+p.y*r.height/this.canvas.height];
        }
        return label.apply(this,arguments);
      };
      proto.strokeRect=function(x,y,w,h){
        if(this.canvas.id==="canvas"){
          const r=this.canvas.getBoundingClientRect(),box=[r.left+x,r.top+y,w,h];
          if(this.getLineDash().join(",")==="4,3")window.dashed=box;
          if(this.lineWidth>2&&this.strokeStyle===getComputedStyle(document.documentElement).getPropertyValue("--focus").trim())topicOutlines.push(box);
        }
        return stroke.apply(this,arguments);
      };

      // Exercise both clipboard entry points with isolated in-memory data.
      let copied={};
      Object.defineProperty(navigator,"clipboard",{value:{
        async writeText(text){copied={"text/plain":new Blob([text])};},
        async write([item]){copied=Object.fromEntries(await Promise.all(item.types.map(async type=>[type,await item.getType(type)])));},
        async read(){return [new ClipboardItem(copied)];}
      }});
      const listen=EventTarget.prototype.addEventListener,handlers=new Map();
      EventTarget.prototype.addEventListener=function(type,handler,options){
        if(this.id==="canvas"&&(type==="copy"||type==="paste"))handlers.set(type,handler);
        return listen.call(this,type,handler,options);
      };
      window.canvasClipboardEvent=async type=>{
        const target=document.querySelector("#canvas"),clipboardData=new DataTransfer();
        if(type==="paste")for(const [format,blob] of Object.entries(copied))clipboardData.setData(format,await blob.text());
        let handled=false;
        handlers.get(type).call(target,{target,clipboardData,isTrusted:true,cancelable:true,defaultPrevented:false,
          preventDefault(){handled=true;}});
        if(handled&&type==="copy")copied=Object.fromEntries(clipboardData.types.map(format=>[format,new Blob([clipboardData.getData(format)])]));
        return handled;
      };
    }""")
    page.goto(preview.resolve().as_uri())
    expect(page.locator("#status")).to_have_attribute("data-workspace","ready")
    badge = page.locator("#selection-count")
    canvas = page.locator("#canvas")

    def frame():
        page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")

    def load(rows):
        page.locator("#project-picker").set_input_files(dict(name="选区验收.mgcanvas", mimeType="application/json",
                                                            buffer=json.dumps(project(rows)).encode()))
        expect(page.locator("#status")).to_contain_text("项目已打开")
        page.locator("#fit").click()
        frame()

    def at(x, y):
        return canvas.evaluate("""(el,[x,y])=>{
          const r=el.getBoundingClientRect(),[a,d,e,f]=camera;
          return [r.left+(a*x+e)*r.width/el.width,r.top+(d*y+f)*r.height/el.height];
        }""", [x, y])

    def count(n):
        frame()
        if n < 2:
            expect(badge).to_be_hidden()
            return
        expect(badge).to_be_visible()
        expect(badge).to_have_text(f"已选 {n} 个元素")
        assert badge.evaluate("""el=>{
          const r=el.getBoundingClientRect(), viewport=el.parentElement.getBoundingClientRect();
          const controls=document.querySelectorAll("#text-format-bar,#inspector,#view-zoom,#frame-meter,#main-tools");
          return r.left>=viewport.left && r.top>=viewport.top && r.right<=viewport.right && r.bottom<=viewport.bottom &&
            [...controls].every(c=>{const b=c.getBoundingClientRect();return !b.width||!b.height||
              b.right<=r.left||b.left>=r.right||b.bottom<=r.top||b.top>=r.bottom;}) &&
            document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.id==="canvas";
        }""")
        return badge.bounding_box()

    def shape(name, x, y, title):
        return dict(id=name, at=dict(x=x, y=y), kind="shape", shape="rect", width=130, height=70,
                    rotation=0, cornerRadius=6, fill="#eef2ff", stroke="#4f65b6", label=title)

    rows = [shape("collect", -390, 0, "收集需求"), shape("design", -65, 0, "设计方案"), shape("test", 260, 70, "验证结果")]
    load(rows)
    start = at(-415, -30)
    page.mouse.move(*start)
    page.mouse.down()
    for x, n in [(-290, 1), (12, 2), (340, 3), (12, 2)]:
        page.mouse.move(*at(x, 110))
        box = count(n)
        if box:
            assert abs(box["x"]-start[0]) <= 1.5 and abs(box["y"]+box["height"]+3-start[1]) <= 1.5
    page.mouse.up()
    base = count(2)
    dashed = page.evaluate("dashed")
    assert abs(base["x"]-dashed[0]) <= 1 and abs(base["y"]+base["height"]+3-dashed[1]) <= 1

    def menu_at(point, label):
        page.mouse.click(*point, button="right")
        group = "在此添加" if label == "添加流程节点" else "复制与导出"
        expect(open_menu_group(page, group).get_by_role("menuitem", name=label, exact=True)).to_be_visible()
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        count(2)

    # The gap and the padding up to the dashed border belong to the selection.
    gap_x = at(-160, 35)[0]
    menu_at(at(-160, 35), "复制为 PNG")
    menu_at((gap_x, dashed[1]+2), "导出为 PNG…")
    menu_at((gap_x, dashed[1]-3), "添加流程节点")
    # Right-drag from the same gap must still pan without opening a menu.
    page.mouse.move(gap_x, dashed[1]+12)
    page.mouse.down(button="right")
    page.mouse.move(gap_x+15, dashed[1]+42, steps=4)
    page.mouse.up(button="right")
    count(2)
    expect(page.get_by_role("menuitem")).to_have_count(0)
    assert abs(page.evaluate("dashed[1]")-dashed[1]-30) < 2
    menu_at((gap_x, dashed[1]+12), "添加流程节点")
    menu_at((gap_x, dashed[1]+42), "复制为 SVG")

    page.keyboard.down("Shift")
    for x, y, n in [(320, 96, 3), (0, 35, 2), (320, 96, 1)]:
        page.mouse.click(*at(x, y))
        count(n)
    page.keyboard.up("Shift")
    page.mouse.click(*start)
    count(0)
    canvas.focus()
    page.keyboard.press("Control+a")
    normal = count(3)
    # The frame and badge move together during the drag as well as at rest.
    x, y = at(-336, 32)
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+27, y+36, steps=4)
    moved = count(3)
    page.mouse.up()
    assert abs(moved["x"]-normal["x"]-27) < 2 and abs(moved["y"]-normal["y"]-36) < 2
    assert abs(count(3)["x"]-moved["x"]) < 1

    for _ in range(18):
        if page.locator("#zoom-read").inner_text()=="5%":
            break
        page.locator("#zoom-out").click()
    expect(page.locator("#zoom-read")).to_have_text("5%")
    for theme in ("dark", "light"):
        set_workspace_theme(page, theme)
        box = count(3)
        assert (box["width"], box["height"]) == (normal["width"], normal["height"])
        contrast = badge.evaluate(r"""el=>{
          const luminance=css=>css.match(/\d+(?:\.\d+)?/g).slice(0,3).map(Number).map(n=>n/255)
            .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
          const css=getComputedStyle(el),a=luminance(css.color),b=luminance(css.backgroundColor);
          return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
        }""")
        assert contrast >= 4.5, (theme, contrast)
        print(f"{theme} at 5%: {box['width']} x {box['height']} CSS px, contrast {contrast:.2f}:1")

    page.set_viewport_size({"width": 390, "height": 720})
    page.locator("#fit").click()
    count(3)
    # Drag around the only mind map: ordinary objects count once, each locally selected topic counts once.
    tree = dict(kind="mindmap", id="tree", origin=dict(x=0,y=0), layout="right", rootId="root", topics={
        "root": dict(id="root",text="计划",childIds=["a","b"],collapsed=False),
        "a": dict(id="a",text="设计",childIds=[],collapsed=False),
        "b": dict(id="b",text="交付",childIds=[],collapsed=False)})
    page.set_viewport_size({"width": 1360, "height": 820})
    load([tree])
    canvas.focus()
    page.keyboard.press("Control+a")
    count(1)
    v = canvas.bounding_box()
    page.mouse.move(v["x"]+45, v["y"]+105)
    page.mouse.down()
    page.mouse.move(v["x"]+v["width"]-45, v["y"]+v["height"]-105)
    count(3)
    page.mouse.up()
    count(3)
    page.mouse.click(v["x"]+45, v["y"]+110)
    count(0)

    def highlighted(*points):
        frame()
        outlines = page.evaluate("topicOutlines")
        assert len(outlines) == len(points), outlines
        for sx, sy in points:
            assert any(x <= sx <= x+w and y <= sy <= y+h for x,y,w,h in outlines), (sx,sy,outlines)

    root, a, b = page.evaluate("[topicPoints['计划'],topicPoints['设计'],topicPoints['交付']]")
    start = ((root[0]+a[0])/2, a[1]-12)

    def select_branches():
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(*a)
        highlighted(a)
        page.mouse.move(*b)
        count(2)
        highlighted(a,b)
        page.mouse.move(*a)
        highlighted(a)
        page.mouse.move(*b)
        page.mouse.up()
        highlighted(a,b)
        count(2)

    def assert_pasted():
        state = page.evaluate("async()=> (await mgCanvasTools.callTool('canvas_read',{detail:'full'})).structuredContent")
        assert state["board"]["objectCount"] == 1
        topics = state["objects"][0]["object"]["topics"]
        assert len(topics) == 5
        assert [topics[key]["text"] for key in topics["root"]["childIds"]] == ["设计", "交付", "设计", "交付"]
        page.locator("#undo").click()
        state = page.evaluate("async()=> (await mgCanvasTools.callTool('canvas_read',{detail:'full'})).structuredContent")
        assert state["objects"][0]["object"]["topics"] == tree["topics"]

    select_branches()
    # Only the selected branches define the frame, not the entire map.
    menu_at(start, "添加流程节点")
    page.mouse.click((a[0]+b[0])/2, (a[1]+b[1])/2, button="right")
    expect(page.get_by_role("menuitem", name="复制所选节点")).to_be_visible()
    expect(open_menu_group(page, "复制与导出").get_by_role("menuitem", name="导出为 SVG…")).to_be_visible()
    page.get_by_role("menuitem", name="复制为 SVG").click()
    expect(page.locator("#status")).to_contain_text("已将选区复制为 SVG")
    svg = page.evaluate("navigator.clipboard.read().then(async ([item])=>(await item.getType('image/svg+xml')).text())")
    assert "设计" in svg and "交付" in svg and "计划" not in svg
    highlighted(a,b)
    assert page.evaluate("canvasClipboardEvent('copy')")
    page.mouse.click(*root, button="right")
    page.get_by_role("menuitem", name="粘贴为子节点").click()
    expect(page.locator("#status")).to_contain_text("已粘贴为子节点")
    assert_pasted()

    set_workspace_theme(page, "dark")
    page.evaluate("navigator.clipboard.writeText('')")
    select_branches()
    page.mouse.click(*a, button="right")
    page.get_by_role("menuitem", name="复制所选节点").click()
    expect(page.locator("#status")).to_contain_text("已复制脑图节点")
    count(2)
    page.mouse.click(*root)
    assert page.evaluate("canvasClipboardEvent('paste')")
    assert_pasted()
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True, chromium_sandbox=True) as browser:
        check(browser.new_page(viewport={"width":1360,"height":820}, device_scale_factor=1.5, reduced_motion="reduce"), args.preview)
    print("Verified selection counts, live topic outlines and mind-map range copy/paste through the canvas and context menu.")
