"""Compare single-frame zoom previews against settled pixels at the same pose.

Pass one or more offline editors containing the same board. Default world
rectangles target the document and molecule images in the large-screen QA
board. Supply --text and --image to use another board. Pixel readback occurs
only on small copies of #canvas, so do timing runs separately.
"""
import argparse
from base64 import b64decode
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context


PREPARE = """async regions => {
  const c=document.querySelector('#canvas'), b=c.getBoundingClientRect();
  const view=async ()=>(await mgCanvasTools.callTool('canvas_read',{detail:'summary'})).structuredContent.viewport;
  const tick=()=>new Promise(requestAnimationFrame);
  const wheel=(ctrlKey,deltaX,deltaY)=>c.dispatchEvent(new WheelEvent('wheel',{
    ctrlKey,deltaX,deltaY,bubbles:true,cancelable:true,clientX:b.left+b.width/2,clientY:b.top+b.height/2}));
  const rects=Object.values(regions);
  const centre=i=>(Math.min(...rects.map(r=>r[i]))+Math.max(...rects.map(r=>r[i]+r[i+2])))/2;
  const v=await view();
  wheel(false,centre(0)*v.zoom+v.offset.x-b.width/2,centre(1)*v.zoom+v.offset.y-b.height/2);
  await tick();
  await document.fonts.ready;
  const ctx=c.getContext('2d'), blit=ctx.drawImage, fill=ctx.fillRect;
  let source,settled;
  ctx.drawImage=function(image,...args){
    if(image instanceof OffscreenCanvas && args.length===8)source=[image.width,image.height];
    return blit.call(this,image,...args);
  };
  ctx.fillRect=function(x,y,w,h){
    if(x===0&&y===0&&w>=b.width-1&&h>=b.height-1)settled=true;
    return fill.call(this,x,y,w,h);
  };
  function copy([x,y,w,h]){
    const clip=document.createElement('canvas');
    clip.width=w;clip.height=h;
    clip.getContext('2d').drawImage(c,x*c.width/b.width,y*c.height/b.height,
      w*c.width/b.width,h*c.height/b.height,0,0,w,h);
    return clip;
  }
  function compare(a,r){
    const w=r.width,h=r.height;
    function luma(canvas){
      const data=canvas.getContext('2d').getImageData(0,0,w,h).data;
      return Float32Array.from({length:w*h},(_,i)=>.299*data[i*4]+.587*data[i*4+1]+.114*data[i*4+2]);
    }
    const actual=luma(a),ref=luma(r),mask=new Uint8Array(w*h);
    // A two-pixel halo around dark reference ink includes antialiased edges
    // and missing strokes. Ignore blank paper and isolated pale grid lines.
    for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
      const i=x+y*w;
      if(ref[i]<180)for(let j=i-2*w;j<=i+2*w;j+=w)mask.fill(1,j-2,j+3);
    }
    const energy=(v,i)=>(v[i]-v[i+1])**2+(v[i]-v[i+w])**2;
    let pixels=0,err=0,ea=0,er=0;
    for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){
      const i=y*w+x;
      if(!mask[i])continue;
      pixels++;err+=Math.abs(actual[i]-ref[i]);ea+=energy(actual,i);er+=energy(ref,i);
    }
    if(pixels<.01*w*h || !er || !ea)throw Error('Empty or incorrect crop, check world coordinates');
    return {pixels,luma_mae:+(err/pixels).toFixed(2),edge_rms_percent:+(100*Math.sqrt(ea/er)).toFixed(1),
      moving:a.toDataURL(),settled:r.toDataURL()};
  }
  window.sampleZoom=async zoom=>{
    const start=await view(),dy=-Math.log(zoom/start.zoom)/.003;
    if(Math.abs(dy)<.001)throw Error('Each step must change zoom');
    const count=Math.max(8,Math.ceil(Math.abs(dy)/15));
    for(let i=0;i<count;i++){
      source=null;settled=false;
      wheel(true,0,dy/count);await tick();
    }
    if(!source)throw Error('No cached zoom preview on final animation frame');
    const size=source,pose=await view();
    if(Math.abs(pose.zoom-zoom)>1e-6 || settled)throw Error('Missed requested zoom pose');
    const crops=Object.entries(regions).map(([key,[x,y,w,h]])=>{
      const rect=[Math.round(x*zoom+pose.offset.x),Math.round(y*zoom+pose.offset.y),
        Math.round(w*zoom),Math.round(h*zoom)];
      if(rect[0]<0||rect[1]<0||rect[0]+rect[2]>b.width||rect[1]+rect[3]>b.height)
        throw Error(key+' outside canvas');
      return {key,rect,preview:copy(rect)};
    });
    const timeout=performance.now()+3000;
    while(!settled&&performance.now()<timeout)await tick();
    const end=await view();
    if(!settled||pose.zoom!==end.zoom||pose.offset.x!==end.offset.x||pose.offset.y!==end.offset.y)
      throw Error('Full repaint did not settle at the same camera');
    const result={from:start.zoom,zoom,source:size,offset:pose.offset,crops:{}};
    for(const {key,rect,preview} of crops)result.crops[key]={rect,...compare(preview,copy(rect))};
    return result;
  };
}"""


def measure(browser, opts, path, index):
    with professional_context(browser, offline=True, viewport=dict(width=opts.width, height=opts.height),
                              device_scale_factor=1) as ctx:
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)[:200]))
        page.add_init_script("""localStorage.setItem('mg-canvas:workspace-smooth-zoom','off');
                                localStorage.setItem('mg-canvas:workspace-theme','light')""")
        page.goto(path.resolve().as_uri())
        expect(page.locator("#canvas")).to_be_visible()
        page.wait_for_timeout(1000)
        page.evaluate(PREPARE, dict(text=opts.text, image=opts.image))
        page.wait_for_timeout(950)
        frames = []
        for step, zoom in enumerate(opts.zooms, 1):
            frame = page.evaluate("zoom=>sampleZoom(zoom)", zoom)
            if errors:
                raise RuntimeError(errors)
            for key, crop in frame["crops"].items():
                for state in ("moving", "settled"):
                    name = f"{index}-{path.stem}-{step}-{key}-{state}.png"
                    (opts.out / name).write_bytes(b64decode(crop[state].split(",", 1)[1]))
                    crop[state] = name
            frames.append(frame)
            print(path.name, zoom, frame["source"], {k: (v["luma_mae"], v["edge_rms_percent"])
                  for k, v in frame["crops"].items()}, flush=True)
            page.wait_for_timeout(300)
    return dict(preview=path.name, frames=frames)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("previews", nargs="+", type=Path)
    ap.add_argument("--out", type=Path, default=Path("dist/qa/quality-study/quality"))
    ap.add_argument("--width", type=int, default=5120)
    ap.add_argument("--height", type=int, default=2880)
    ap.add_argument("--text", type=float, nargs=4, default=[653,-1574,432,393], metavar=("X","Y","W","H"))
    ap.add_argument("--image", type=float, nargs=4, default=[1210,-1584,620,420], metavar=("X","Y","W","H"))
    ap.add_argument("--zooms", type=float, nargs="+", default=[.8,1.25,1.8,1.25,.8])
    opts = ap.parse_args()
    opts.out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        runs = [measure(browser, opts, p, i) for i, p in enumerate(opts.previews, 1)]
    report = dict(viewport=[opts.width,opts.height], dpr=1, text=opts.text, image=opts.image, runs=runs)
    (opts.out / "quality.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
