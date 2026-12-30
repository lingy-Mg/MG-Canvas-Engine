"""Check the image frame against real canvas pixels with the image present and removed."""
import argparse
import base64
import json
import math
from io import BytesIO
from pathlib import Path

from PIL import Image
from project_test_utils import project_payload
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import canvas_status, export_action, open_object_menu, professional_context, set_workspace_theme


def png(image):
    out = BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


def fixture(kind):
    if kind != "clear":
        return Image.new("RGBA", (128, 96), "#ffffff" if kind == "white" else "#1b1d23")
    im = Image.new("RGBA", (128, 96))
    im.paste((42, 133, 196, 255), (45, 33, 64, 63))
    im.paste((181, 82, 52, 128), (64, 33, 83, 63))
    return im


def frame(page):
    page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")


def board(page):
    with page.expect_download() as dl:
        export_action(page, "project-export").click()
    return project_payload(Path(dl.value.path()).read_bytes())


def object_ids(page):
    # The closed layers panel does not mount rows for the board.
    state=page.evaluate("async () => (await mgCanvasTools.callTool('canvas_read')).structuredContent")
    assert state["ok"] and state["board"]["objectCount"]==len(state["objects"]),state
    return {row["id"] for row in state["objects"]}


def load(page, data):
    page.locator("#project-picker").set_input_files({
        "name": "frame.mgcanvas", "mimeType": "application/json", "buffer": json.dumps(data).encode()})
    expect(page.locator("#status")).to_contain_text("项目已打开")
    frame(page)


def picture(page):
    result = page.locator("#canvas").evaluate("c=>c.toDataURL('image/png').split(',')[1]")
    return Image.open(BytesIO(base64.b64decode(result))).convert("RGB")


def check_pixels(painted, base, draw, kind, ratio):
    a,b,c,d,e,f,w,h = draw
    def xy(u,v):
        return math.floor(e+a*w*u+c*h*v), math.floor(f+b*w*u+d*h*v)
    def diff(u,v):
        point = xy(u,v)
        return max(abs(l-r) for l,r in zip(painted.getpixel(point), base.getpixel(point)))
    # Distances from the transformed edge measured in CSS pixels.
    dx,dy = ratio/(math.hypot(a,b)*w),ratio/(math.hypot(c,d)*h)
    near,far = [],[]
    for distance,results in ((1.5,near),(16,far)):
        results.extend(diff(u,v) for u,v in ((-distance*dx,.43),(1+distance*dx,.57),(.33,-distance*dy),(.71,1+distance*dy)))
    assert min(near)>=5 and max(far)==0, (kind,draw,near,far)
    # The halo is outside the rotated box and fades, including at its corners.
    assert diff(-dx,-dy)>1 and diff(-8*dx,-8*dy)==0, (kind,draw)
    if kind=="clear":
        samples=[(.01,.48),(.98,.6),(.45,.02),(.65,.98),(.31,.5),(.68,.5),(.4,.29),(.4,.72)]
        assert all(diff(u,v)==0 for u,v in samples), (kind,draw)
        assert painted.getpixel(xy(.42,.5))==(42,133,196)
        pt=xy(.58,.51)
        expected=[round((s*128+t*127)/255) for s,t in zip((181,82,52),base.getpixel(pt))]
        actual=painted.getpixel(pt)
        assert max(abs(x-y) for x,y in zip(expected,actual))<=1,(expected,actual)
    else:
        expected=(255,255,255) if kind=="white" else (27,29,35)
        for point in ((.04,.43),(.51,.5),(.94,.66)):
            pixel=xy(*point)
            assert painted.getpixel(pixel)==expected
            # The light theme paints the backing shape's fill.
            if kind=="white":assert base.getpixel(pixel)==expected
    return near


def run(browser, preview, seed_clipboard=None, output=None, routes=((1,"file"),(2,"paste"))):
    cases=[]
    proto = json.loads((Path(__file__).resolve().parents[1]/"docs/fixtures/M5X-Flow-Groups.mgcanvas").read_bytes())["document"]
    template = next(x for x in proto["objects"].values() if x["kind"]=="shape" and x["shape"]=="rect")
    errors=[]
    for ratio,entry in routes:
        ctx=professional_context(browser,viewport={"width":1180,"height":820},device_scale_factor=ratio,reduced_motion="reduce",
                                permissions=["clipboard-read","clipboard-write"])
        url="http://127.0.0.1/mg-image-frame"
        ctx.route(url,lambda r:r.fulfill(path=preview,content_type="text/html; charset=utf-8"))
        ctx.add_init_script("""{
          const draw=CanvasRenderingContext2D.prototype.drawImage;
          CanvasRenderingContext2D.prototype.drawImage=function(img,...args){
            const result=draw.call(this,img,...args);
            if(this.canvas.id==='canvas'&&img instanceof ImageBitmap&&img.width===128&&img.height===96){
              const m=this.getTransform();window.frameBox=[m.a,m.b,m.c,m.d,m.e,m.f,args[2],args[3]];
            }
            return result;
          };
          document.addEventListener('paste',e=>{
            if(!e.isTrusted)return;
            const f=Array.from(e.clipboardData.files).find(f=>f.type==='image/png');
            if(f)f.arrayBuffer().then(b=>window.received=btoa(String.fromCharCode(...new Uint8Array(b))));
          },true);
        }""")
        p=ctx.new_page();p.set_default_timeout(6500);p.on("dialog",lambda d:d.accept());p.on("pageerror",lambda err:errors.append(str(err)))
        p.goto(url,timeout=45000);p.bring_to_front()
        canvas=p.locator("#canvas")
        for kind in ("white","dark","clear"):
            im=fixture(kind);data=png(im)
            load(p,{"schemaVersion":1,"id":kind,"theme":"paper","order":[],"objects":{},"assets":{}})
            assert object_ids(p)==set()
            if p.locator("#layers-panel").is_visible():p.locator("#close-layers").click()
            p.evaluate("window.received=window.frameBox=null")
            if entry=="file":
                with p.expect_file_chooser() as choose:p.locator("#tool-image").click()
                choose.value.set_files({"name":kind+".png","mimeType":"image/png","buffer":data})
                delivered=data
            else:
                if seed_clipboard:seed_clipboard(data,im)
                else:
                    p.evaluate("""async b=>navigator.clipboard.write([new ClipboardItem({'image/png':new Blob(
                      [Uint8Array.from(atob(b),c=>c.charCodeAt(0))],{type:'image/png'})})])""", base64.b64encode(data).decode())
                canvas.hover(position={"x":300,"y":220});canvas.focus();p.keyboard.press("Control+v")
                p.wait_for_function("window.received")
                delivered=base64.b64decode(p.evaluate("received"))
                assert Image.open(BytesIO(delivered)).convert("RGBA").tobytes()==im.tobytes()
            p.wait_for_function("window.frameBox")
            pkg=board(p);doc=pkg["document"];obj=next(iter(doc["objects"].values()));iid=obj["id"]
            assert base64.b64decode(pkg["assets"][obj["assetId"]])==delivered
            obj.update(at={"x":-64,"y":-48})
            fill={"white":"#ffffff","dark":"#1b1d23","clear":"transparent"}[kind]
            under=dict(template,id="paper",shape="rect",at={"x":-250,"y":-150},width=500,height=300,
                       rotation=0,cornerRadius=0,fill=fill,strokeWidth=0,label="")
            doc["objects"]["paper"]=under;doc["order"]=["paper",iid]
            if kind=="clear":
                stripe=dict(under,id="stripe",at={"x":0,"y":-110},width=150,height=220,fill="#537d94")
                doc["objects"]["stripe"]=stripe;doc["order"].insert(1,"stripe")
            load(p,pkg);assert object_ids(p)==set(doc["order"])
            p.locator("#fit").click()
            for phase in ("original","transformed"):
                if phase=="transformed":
                    a,b,c,d,e,f,w,h=p.evaluate("frameBox");area=canvas.bounding_box()
                    cx=area["x"]+(e+a*w/2+c*h/2)/ratio;cy=area["y"]+(f+b*w/2+d*h/2)/ratio
                    p.mouse.move(cx,cy);p.mouse.down();p.mouse.move(cx+28,cy+16,steps=5);p.mouse.up()
                    frame(p)
                    # Resize with the lower right grip, then drag the rotation knob 32 degrees about the new center.
                    a,b,c,d,e,f,w,h=p.evaluate("frameBox")
                    left,top=area["x"]+e/ratio,area["y"]+f/ratio
                    def drag(start,end):
                        p.mouse.move(*start);p.mouse.down();p.mouse.move(*end,steps=5);p.mouse.up();frame(p)
                    drag((left+a*w/ratio,top+d*h/ratio),(left+a*165/ratio,top+d*165*h/w/ratio))
                    a,b,c,d,e,f,w,h=p.evaluate("frameBox")
                    cx=area["x"]+(e+a*w/2)/ratio;cy=area["y"]+(f+d*h/2)/ratio
                    r=42+d*h/(2*ratio);angle=math.radians(32)
                    drag((cx,cy-r),(cx+r*math.sin(angle),cy-r*math.cos(angle)))
                    p.keyboard.press("Escape");p.locator("#zoom-in").click();frame(p)
                    moved=board(p)["document"]["objects"][iid]
                    assert moved["at"]!=obj["at"] and abs(moved["width"]-165)<=1 and abs(moved["rotation"]-angle)<.02,moved
                for theme in (("dark","light") if kind=="clear" else (("light",) if kind=="white" else ("dark",))):
                    set_workspace_theme(p, theme)
                    canvas.click(position={"x":12,"y":135});frame(p)
                    assert not canvas_status(p)["selection"]["ids"]
                    painted=picture(p);matrix=p.evaluate("frameBox")
                    a,b,c,d,e,f,w,h=matrix
                    canvas.click(position={"x":(e+a*w/2+c*h/2)/ratio,"y":(f+b*w/2+d*h/2)/ratio})
                    assert canvas_status(p)["selection"]["ids"]==[iid]
                    frame(p);selected=picture(p)
                    # Corner resize grip contains both its theme accent and its opaque handle fill.
                    accent,handle=((181,66,0),(255,255,255)) if theme=="light" else ((255,145,77),(36,36,39))
                    rx,ry=int(e),int(f);pad=7*ratio
                    detail=set(selected.crop((rx-pad,ry-pad,rx+pad,ry+pad)).get_flattened_data())
                    assert accent in detail and handle in detail,(theme,phase,detail)
                    menu=open_object_menu(p)
                    shadow=menu.get_by_role("menuitemcheckbox",name="图片阴影")
                    expect(shadow).to_be_checked();shadow.click()
                    canvas.click(position={"x":12,"y":135});frame(p);without=picture(p)
                    canvas.click(position={"x":(e+a*w/2+c*h/2)/ratio,"y":(f+b*w/2+d*h/2)/ratio})
                    canvas.press("Delete");frame(p)
                    assert object_ids(p)==set(doc["order"])-{iid}
                    base=picture(p);near=check_pixels(painted,base,matrix,kind,ratio)
                    dx=2*ratio/(math.hypot(a,b)*w)
                    for u,v in [(-dx,.5),(1+dx,.5),(.11,.5),(.42,.5),(.58,.51),(.96,.4)]:
                        xy=math.floor(e+a*w*u+c*h*v),math.floor(f+b*w*u+d*h*v)
                        assert without.getpixel(xy)==(base if u<0 or u>1 else painted).getpixel(xy),(kind,entry,xy)
                    if output and phase=="original":
                        box=(int(e)-18*ratio,int(f)-18*ratio,int(e+a*w)+18*ratio,int(f+d*h)+18*ratio)
                        painted.crop(box).save(output/f"{kind}-{theme}-{entry}.png")
                    canvas.press("Control+z");frame(p)
                    assert object_ids(p)==set(doc["order"])
                    canvas.press("Control+z");frame(p)  # Restore the shadow for the next view.
                    cases.append((kind,entry,theme,phase,near))
            assert base64.b64decode(board(p)["assets"][obj["assetId"]])==delivered
        ctx.close()
    assert not errors,errors
    print("Validated",len(cases),"image frame cases",cases,flush=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview",type=Path)
    parser.add_argument("--channel",default="chrome")
    parser.add_argument("--screenshots",type=Path)
    args=parser.parse_args()
    if args.screenshots:args.screenshots.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel=args.channel,headless=True,chromium_sandbox=True)
        run(browser,args.preview.resolve(),output=args.screenshots)
        browser.close()
