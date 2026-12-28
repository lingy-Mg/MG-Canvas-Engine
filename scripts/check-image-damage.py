"""Check delayed image repairs in a built editor. Requires Playwright and Pillow."""
import argparse
from base64 import b64encode
from io import BytesIO
import json
from pathlib import Path

from PIL import Image
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context


def fixture():
    assets, media, objects = [], [], []
    for name, width, color in [("a", 71, "#146bca"), ("b", 73, "#d55127")]:
        data = BytesIO()
        Image.new("RGB", (width, 51), color).save(data, "PNG")
        assets.append(dict(id=name, mime="image/png", pixelWidth=width, pixelHeight=51,
                           base64=b64encode(data.getvalue()).decode()))
        media.append(dict(path=name+".png", name=name+".png", assetId=name, width=width, height=51))
    # Markdown resources are decoded on viewport demand, not during project import.
    objects.append(dict(kind="shape", id="resources", at=dict(x=3000, y=1000),
                        label="![](a.png)\n![](b.png)", content=dict(kind="markdown", media=media)))
    for i, x in enumerate([-320, -160, 210]):
        objects.append(dict(kind="image", id=f"photo{i}", at=dict(x=x, y=-40),
                            width=100, height=80, assetId="a" if i < 2 else "b"))
    objects.append(dict(kind="shape", id="overlay", at=dict(x=-340, y=-110), width=320,
                        height=180, label="透明图层", fill="transparent", content=dict(kind="markdown")))
    # Exercise the large-board pan path without changing the visible area.
    objects.extend(dict(kind="shape", id=f"remote{i}", at=dict(x=5000+i*100, y=3000),
                        width=60, height=40, label="outside") for i in range(120))
    return json.dumps(dict(format="mg-canvas.project", version=3, id="repair", assets=assets,
                           view=dict(center=dict(x=0, y=0), zoom=1), objects=objects)).encode()


PROBE = """
const decode = window.createImageBitmap.bind(window);
window.createImageBitmap = async (...args) => {
  const bitmap = await decode(...args);
  if (bitmap.height === 51 && [71,73].includes(bitmap.width))
    await new Promise(resume => window.waiting = {resume, id:bitmap.width===71?'a':'b'});
  return bitmap;
};
const ctx = CanvasRenderingContext2D.prototype, fill = ctx.fillRect;
window.areas = [];
ctx.fillRect = function(x,y,w,h) {
  if (this.canvas.id === 'canvas') {
    const t = this.getTransform();
    if (!t.e && !t.f && t.a === devicePixelRatio && t.d === devicePixelRatio)
      areas.push([x*t.a, y*t.d, w*t.a, h*t.d]);
  }
  return fill.call(this,x,y,w,h);
};
"""


def check(page, preview):
    page.add_init_script(PROBE)
    page.goto(preview.resolve().as_uri())
    expect(page.locator("#canvas")).to_be_visible()
    page.locator("#project-picker").set_input_files(dict(
        name="repair.mgcanvas", mimeType="application/json", buffer=fixture()))
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.wait_for_function("()=>window.waiting")
    size = page.evaluate("""async () => {
      const {offset,zoom} = (await mgCanvasTools.callTool('canvas_read',
        {detail:'summary'})).structuredContent.viewport;
      const canvas=document.querySelector('#canvas'), ctx=canvas.getContext('2d');
      const points=[-270,-110,260].map(x=>[(offset.x+x*zoom)*devicePixelRatio,offset.y*devicePixelRatio]);
      window.contains=(id,[x,y,w,h])=>points.every(([u,v],i)=>
        (u>=x && u<x+w && v>=y && v<y+h) === (id==='a' ? i<2 : i===2)) &&
        (id!=='a'||y<=(offset.y-110*zoom)*devicePixelRatio);
      window.loaded=()=>points.map(([x,y],i)=>{
        const pixel=ctx.getImageData(x,y,1,1).data, color=i<2?[20,107,202]:[213,81,39];
        return color.every((v,j)=>Math.abs(pixel[j]-v)<=1);
      });
      window.tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      await tick();
      return canvas.width*canvas.height;
    }""")
    assert page.evaluate("loaded()") == [False]*3
    assert any(w*h >= size*.99 for x,y,w,h in page.evaluate("areas"))
    seen = set()
    for _ in range(2):
        page.wait_for_function("()=>window.waiting")
        asset = page.evaluate("""() => {
          const {id,resume}=window.waiting;
          window.waiting=null; areas.length=0; resume(); return id;
        }""")
        assert asset not in seen
        seen.add(asset)
        page.wait_for_function("expected=>loaded().every((v,i)=>v===expected[i])",
                               arg=[key in seen for key in "aab"])
        page.evaluate("tick()")
        areas = page.evaluate("areas")
        assert areas and all(0 < w*h < size*.38 for x,y,w,h in areas), (asset, size, areas)
        assert page.evaluate("id=>areas.some(area=>contains(id,area))", asset), (asset, areas)
        print(asset, "repair rectangles in device pixels", areas)
    copied = page.evaluate("""async () => {
      const canvas=document.querySelector('#canvas'), b=canvas.getBoundingClientRect();
      const offscreen=OffscreenCanvasRenderingContext2D.prototype, draw=offscreen.drawImage;
      let copies=0;
      offscreen.drawImage=function(src,...args){
        if(src===canvas)copies++;
        return draw.call(this,src,...args);
      };
      try {
        canvas.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
          clientX:b.left+b.width/2,clientY:b.top+b.height/2,deltaX:10}));
        await tick();
        return copies;
      } finally {offscreen.drawImage=draw}
    }""")
    assert copied == 1, "first pan should reuse the repaired viewport"
    assert page.evaluate("loaded()") == [True]*3


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("preview", type=Path, nargs="?", default=Path("dist/Canvas-M5BE-Preview.html"))
    parser.add_argument("--channel", default="chrome")
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel=args.channel, headless=True) as browser:
        with professional_context(browser, offline=True, device_scale_factor=1.25,
                                  viewport=dict(width=1280, height=800)) as context:
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            check(page, args.preview)
            assert not errors, errors
