import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {SmoothZoom} from "../app/smooth-zoom.ts";
import {CameraResolution} from "../app/camera-resolution.ts";
import {MotionCost} from "../app/motion-cost.ts";
import {dragDamage,sameDragSelection} from "../app/drag-damage.ts";
import type {SnapGuide} from "../renderers/canvas2d/snap-guides.ts";
import {screenToWorld,zoomAt,ZOOM,type Camera} from "../core/geometry.ts";
import type {BoardObject,BoardDocument} from "../core/document.ts";
import {CameraRaster,rasterRatio,zoomLayerPixels} from "../renderers/canvas2d/camera-raster.ts";
import {EditorSession} from "../session/editor.ts";
import {SceneProjection} from "../scene/projector.ts";
import {placeTopics} from "../scene/topic-placement.ts";
import type {DrawGroup} from "../scene/board.ts";
import {box} from "./fixtures/viewport-access.ts";

const origin:Camera={zoom:1,offset:{x:38,y:-42}},point={x:277.5,y:61.25};
function panSurfaces(t:TestContext){
  const prior=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas");
  const surfaces:Surface[]=[],seeds:unknown[][]=[],titles:string[]=[];
  class Surface{
    width:number;height:number;
    constructor(w:number,h:number){this.width=w;this.height=h;surfaces.push(this);}
    getContext(){return new Proxy({drawImage:(...args:unknown[])=>seeds.push(args),fillText:(text:string)=>titles.push(text)},
      {get:(obj,key)=>Reflect.get(obj,key)??(()=>{})});}
  }
  Object.defineProperty(globalThis,"OffscreenCanvas",{configurable:true,value:Surface});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,"OffscreenCanvas",prior);
    else Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  });
  return {surfaces,seeds,titles};
}
test("native pan rolls only exposed strips and covers every fractional-DPI edge exactly once",t=>{
  const {surfaces,seeds}=panSurfaces(t);
  const raster=new CameraRaster(),ratio=1.25,w=3441,h=1393;
  const pw=Math.ceil(w*ratio),ph=Math.ceil(h*ratio);
  const clean={canvas:{} as HTMLCanvasElement,camera:origin,ratio};
  raster.setBackground("none");
  const pan=(x:number,y:number)=>{
    const camera={zoom:1,offset:{x:origin.offset.x+x,y:origin.offset.y+y}};
    let queries=0;
    const paint=raster.pan(camera,w,h,ratio,"light",({min,max})=>{
      assert(max.x-min.x<w/2||max.y-min.y<h/2);
      queries++;return [];
    },()=>undefined,clean);
    assert(paint);
    const crops:number[][]=[];
    paint({save(){},setTransform(){},restore(){},drawImage:(surface:OffscreenCanvas,...args:number[])=>{
      assert.equal(surface,surfaces[0]);assert(args.every(Number.isInteger));
      const [sx,sy,sw,sh,dx,dy,dw,dh]=args;
      assert(sx>=0&&sy>=0&&sx+sw<=surface.width&&sy+sh<=surface.height);
      assert(sw===dw&&sh===dh&&dw>0&&dh>0&&dx>=0&&dy>=0&&dx+dw<=pw&&dy+dh<=ph);
      for(const [a,b,c,d] of crops)assert(dx>=a+c||dy>=b+d||dx+dw<=a||dy+dh<=b);
      crops.push([dx,dy,dw,dh]);
    }} as unknown as CanvasRenderingContext2D);
    assert.equal(crops.reduce((n,[,,a,b])=>n+a*b,0),pw*ph);
    assert(crops.length<=4);
    return queries;
  };
  assert.equal(pan(8,4),4);
  const initial=seeds.length;
  assert(initial>4);assert.equal(seeds[0][0],clean.canvas);
  assert.equal(surfaces.length,2);
  const [ring,tile]=surfaces;
  assert(tile.width*tile.height<=1024*1024);
  let added=0;
  for(const [source,...values] of seeds.slice(1)){
    assert.equal(source,tile);
    assert(values.every(Number.isInteger));
    const [x,y,a,b,dx,dy,dw,dh]=values as number[];
    assert(x>0&&y>0&&x+a<tile.width&&y+b<tile.height);
    assert(dw===a&&dh===b&&dx>=0&&dy>=0&&dx+a<=ring.width&&dy+b<=ring.height);
    added+=a*b;
  }
  assert.equal(added,ring.width*ring.height-Math.floor(w*ratio)*Math.floor(h*ratio));
  assert.equal(pan(70,80),0);
  assert.equal(seeds.length,initial);
  assert.equal(pan(600,400),2);
  assert.equal(pan(-8,-4),2);
  assert.equal(pan(0,0),0);
  assert(seeds.length>initial&&seeds.slice(1).every(args=>args[0]===tile));
  assert.equal(surfaces.length,2);
  raster.clearPositions(true);
  assert.equal(ring.width,0);assert.equal(tile.width,0);
  assert.equal(raster.pan(origin,7680,4320,1,"light",()=>[],()=>undefined),undefined);
  assert.equal(surfaces.length,2);
});
test("wide pan checks transparent cards per theme without projecting an entire mind map",t=>{
  const {seeds}=panSurfaces(t);
  const bounds={min:{x:-6000,y:-6000},max:{x:6000,y:6000}};
  const map=placeTopics({id:"m",topicCount:128,bounds,picks:[],
    items:Array.from({length:128},(_,i)=>({kind:"image",assetId:"p",
      box:{at:{x:i*80-5000,y:0},width:40,height:20,rotation:0}}))},{x:5,y:3});
  Object.defineProperty(map,"items",{get(){assert.fail("the viewport index needs only local items");}});
  let scans=0;
  const card={kind:"box",shape:"rect",radius:0,stroke:"#000",fill:"#fff",darkFill:"transparent",
    box:{at:{x:-90,y:120},width:80,height:40,rotation:0}} as const;
  const items=new Proxy(Object.freeze(Array.from({length:16},()=>card)),{
    get(target,key){if(key==="some")scans++;return Reflect.get(target,key);}
  });
  const group:DrawGroup={id:"card",bounds,picks:[],items};
  const pan=(theme:"light"|"dark",cards:DrawGroup)=>{
    const raster=new CameraRaster();raster.setBackground("none");
    seeds.length=0;
    assert(raster.pan(origin,3840,2160,1,theme,()=>[map,cards],()=>undefined,
      {canvas:{} as HTMLCanvasElement,camera:origin,ratio:1}));
    return seeds.filter(([source])=>source instanceof OffscreenCanvas).length;
  };
  assert(pan("light",group)>0);
  assert.equal(scans,1);
  assert.equal(pan("dark",group),0);
  assert.equal(scans,2);
  assert.equal(pan("light",{...group,items:[{...card,fill:"transparent"}]}),0);
});
test("the motion cache learns actual draw cost, never a long wait between cheap draws",()=>{
  const budget=new MotionCost();
  for(const t of [0,7,52,108,908]){budget.record(t,1.2);assert(!budget.active(t));}
  budget.record(1000,5);budget.record(1016,1);budget.record(1032,5);
  assert(!budget.active(1040));
  budget.record(1300,4);
  assert(!budget.active(1301));
  budget.record(1316,4);
  assert(budget.active(1320));
  for(let t=1330;t<=4500;t+=10){assert(budget.active(t));budget.reused(t);}
  assert(!budget.active(6100));
  budget.reused(6100);assert(!budget.active(6101));
  budget.record(6200,12);assert(budget.active(6201));
  budget.reset();assert(!budget.active(6202));
  budget.record(6210,4);assert(!budget.active(6211));
});
test("camera resolution ignores steady clocks, isolated stalls and short gestures",()=>{
  for(const hz of [30,60,120,170]){
    const resolution=new CameraResolution();
    for(const [i,delay] of [3,3.1,3,3,.5,14,.3,.6,3,5,2].entries()){
      const at=i*1000/hz;
      assert.equal(resolution.scale(1920*1024,2,true,false,at,at+delay),2);
    }
    assert.equal(resolution.scale(1920*1024,2,true,false,700,706),2);
  }
});
test("late camera bursts use one temporary display scale and immediately restore native detail",()=>{
  for(const [area,dpr] of [[1920*1024,2],[390*783,3],[2560*1440,1.5]]){
    const resolution=new CameraResolution();
    let at=0;
    const frame=(delay:number,moving=true)=>resolution.scale(area,dpr,moving,false,at+=16,at+delay);
    for(const delay of [2,4,.5])assert.equal(frame(delay),dpr);
    const preview=frame(3);
    assert(preview>=1&&preview<dpr&&preview*preview*area<=5_000_001);
    for(let i=0;i<18;i++)assert.equal(frame(.2),preview);
    assert.equal(frame(0,false),dpr);
    assert.equal(frame(3),dpr);
  }
});
test("repeated camera motion can reuse recent pressure, without extending it or crossing a screen change",()=>{
  const area=1920*1024;
  for(const next of [area,area/2]){
    const resolution=new CameraResolution();
    for(const [i,delay] of [2,4,.5,3].entries())resolution.scale(area,2,true,false,i*16,i*16+delay);
    assert.equal(resolution.scale(area,2,false,false,500,500),2);
    assert.equal(resolution.scale(next,2,true,false,2400,2401),2);
    assert.equal(resolution.scale(next,2,true,false,2416,2417)<2,next===area);
    assert.equal(resolution.scale(area,2,false,false,2500,2501),2);
    for(let i=0;i<5;i++)assert.equal(resolution.scale(area,2,true,false,3200+i*16,3201+i*16),2);
  }
});
test("camera pressure leaves low-density and small surfaces intact, preserving very large smooth zooms",()=>{
  const resolution=new CameraResolution();
  for(const [area,dpr] of [[3840*2160,1],[1920*1080,1.25],[480*320,3]]){
    for(let i=0;i<8;i++)assert.equal(resolution.scale(area,dpr,true,false,i*16,i*16+3+i%3),dpr);
  }
  const area=2560*1440;
  for(let i=0;i<8;i++)assert.equal(resolution.scale(area,2,true,true,i*16,i*16+3+i%3),Math.sqrt(6_000_000/area));
  assert.equal(resolution.scale(area,2,false,false,150,151),2);
});

test("smooth zoom keeps a CSS anchor fixed at any frame rate and lands exactly after a stall",()=>{
  for(const hz of [30,60,120,170]){
    const motion=new SmoothZoom(),world=screenToWorld(point,origin);
    motion.push(origin,point,1.25,0);
    motion.push(origin,point,1.25,3);
    let camera=origin;
    for(let frame=1;frame*1000/hz<139;frame++){
      const next=motion.step(camera,frame*1000/hz);
      assert(next.zoom>camera.zoom&&next.zoom<1.5625);
      const at=screenToWorld(point,next);
      assert(Math.hypot(at.x-world.x,at.y-world.y)<1e-9);
      camera=next;
    }
    assert.deepEqual(motion.step(camera,350),zoomAt(origin,point,1.5625));
    assert(!motion.active);
  }
});
test("input immediately before every display frame cannot starve the zoom",()=>{
  const motion=new SmoothZoom();
  let camera=origin;
  for(let i=0;i<20;i++){
    motion.push(camera,point,1.03,i*8);
    camera=motion.step(camera,i*8);
  }
  assert(camera.zoom>1.4);
  assert(Math.abs(motion.step(camera,400).zoom-1.03**20)<1e-10);
});
test("reducing motion settles queued zoom without overriding a newer camera",()=>{
  const motion=new SmoothZoom();
  motion.push(origin,point,2,0);
  motion.push(origin,point,1.5,3);
  const frame=motion.step(origin,36);
  assert.deepEqual(motion.finish(frame),zoomAt(origin,point,3));
  assert(!motion.active);
  motion.push(origin,point,2,0);
  const elsewhere={...origin,zoom:1.5};
  assert.equal(motion.finish(elsewhere),elsewhere);
  assert(!motion.active);
});
test("retargeting preserves accumulated wheel anchors, limits, reset, interruption and below-floor fits",()=>{
  const motion=new SmoothZoom(),other={x:15,y:47};
  motion.push(origin,point,32,0);
  let camera=motion.step(origin,16);
  motion.push(camera,other,.5,20);
  assert.deepEqual(motion.step(camera,162),zoomAt(zoomAt(origin,point,ZOOM.max),other,8));
  const fit={...origin,zoom:.02};
  motion.push(fit,point,.2,0);assert(!motion.active);
  motion.push(fit,point,1.25,0);
  camera=motion.step(fit,40);
  motion.push(camera,point,1,42,true);
  assert.equal(motion.step(camera,190).zoom,1);
  motion.push(origin,point,1.3,0);
  assert.equal(motion.step(fit,24),fit);
  assert(!motion.active);
  motion.push(origin,point,2,0);
  motion.cancel();assert.equal(motion.step(origin,45),origin);
});
test("overscanned high DPI layers stay bounded and normal displays keep their native ratio",()=>{
  assert.equal(rasterRatio(1600,900,1),1);
  for(const [w,h,dpr] of [[2612,1469,2],[5224,2938,3],[16384,400,1]]){
    const scale=rasterRatio(w,h,dpr);
    assert(scale>0&&scale<=dpr&&Math.ceil(w*scale)<=8192);
    assert(Math.ceil(w*scale)*Math.ceil(h*scale)<6_020_000);
  }
});
test("desktop zoom tiers use device pixels, cap working sets and preserve the small-screen defaults",t=>{
  const {surfaces}=panSurfaces(t),raster=new CameraRaster();
  raster.setBackground("none");
  const tiers=[[1920,1080,1,4],[2560,1440,1,6],[1920,1080,2,8],[5120,2880,1,9],[7680,4320,1,9]];
  let lastTier=0;
  for(const [w,h,dpr,mp] of tiers){
    assert.equal(zoomLayerPixels(w*h*dpr*dpr),mp*1e6);
    raster.setViewportPixels(w*h*dpr*dpr);
    if(mp!==lastTier)assert(surfaces.every(s=>!s.width));
    lastTier=mp;
    assert.equal(raster.cards!.budget.limit,8_000_000+(mp-4)*1_300_000);
    const layerWidth=(zoom:number)=>Math.ceil((w+2*Math.ceil(w*.18))*raster.previewRatio(w,h,dpr,zoom));
    const center={x:w/2,y:h/2};
    for(const scale of [1,.42,.18,.075,.25,.96,1.7]){
      const pose=zoomAt(origin,center,scale);
      const paint=raster.paint(pose,w,h,dpr,"light",()=>[],()=>undefined);
      assert(paint);
      const active=surfaces.filter(s=>s.width);
      assert(active.length>0&&active.length<=3);
      assert(active.every(s=>s.width===layerWidth(1)||s.width===layerWidth(.25)));
      if(scale===1)assert.equal(active[0].width,layerWidth(1));
    }
    assert(surfaces.reduce((sum,s)=>sum+s.width*s.height,0)<3*mp*1e6+50_000);
  }
  raster.setViewportPixels(5120*2880,true);
  assert.equal(raster.cards!.budget.limit,8_000_000);
  assert(surfaces.every(s=>!s.width));
});
test("large-screen inward zoom samples one native settled viewport and refuses uncovered edges",t=>{
  const {surfaces,seeds}=panSurfaces(t),raster=new CameraRaster();
  const w=5120,h=2834,center={x:w/2,y:h/2};
  raster.setBackground("none");raster.setViewportPixels(w*h);
  const canvas={} as HTMLCanvasElement;
  let queries=0;
  const render=(camera:Camera,seed?:Camera)=>{
    const paint=raster.paint(camera,w,h,1,"light",()=>{queries++;return [];},()=>undefined,false,
      seed?{camera:seed,ratio:1,canvas}:undefined);
    assert(paint);return raster.work;
  };
  assert.equal(render(zoomAt(origin,center,1.02),origin),"reuse");
  assert.deepEqual(seeds[0],[canvas,0,0,w,h,0,0,w,h]);
  assert.equal(render(zoomAt(origin,center,1.4)),"reuse");
  assert.equal(render(zoomAt(origin,center,2.7)),"reuse");
  assert.equal(render(origin),"reuse");assert.equal(queries,0);
  assert.equal(render({...origin,offset:{...origin.offset,x:origin.offset.x+1}}),"rebuild");
  assert.equal(queries,1);
  for(const zoom of [2,4,7,10]){
    const seed=zoomAt(origin,center,zoom);
    assert.equal(render(zoomAt(origin,center,zoom*1.05),seed),"reuse");
    assert(surfaces.filter(s=>s.width===w).length<=1);
    assert(surfaces.reduce((n,s)=>n+s.width*s.height,0)<33_030_000);
  }
});
test("5K zoom keeps the denser source on reversal and bounds the distant overview",t=>{
  const {surfaces}=panSurfaces(t),raster=new CameraRaster();
  const w=5120,h=2834,center={x:w/2,y:h/2};
  raster.setBackground("none");
  raster.setViewportPixels(w*h);
  const render=(zoom:number,seed=false)=>{
    const camera=zoomAt(origin,center,zoom);
    const paint=raster.paint(camera,w,h,1,"light",()=>[],()=>undefined,false,
      seed?{camera:origin,ratio:1,canvas:{} as HTMLCanvasElement}:undefined);
    assert(paint);
    let source:OffscreenCanvas|undefined;
    paint({drawImage(s:OffscreenCanvas){source=s;}} as unknown as CanvasRenderingContext2D);
    assert(source);
    return source;
  };
  const medium=render(1.2),snapshot=render(1.18,true);
  assert.notEqual(medium,snapshot);
  assert(medium.width<=4096);
  assert.equal(snapshot.width,w);
  assert.equal(render(1.2),snapshot);
  assert.equal(render(1.24),snapshot);
  const overview=render(.35);
  assert(overview.width*overview.height<4_010_000);
  assert.equal(render(.32),overview);
  assert.equal(render(1.2),snapshot);
  assert.equal(surfaces.length,3);
});
test("zoom reuses clean pixels and previous levels, but never pans into an uncaptured margin",()=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas");
  const surfaces:Surface[]=[],copies:unknown[][]=[];
  class Surface{
    width=1;height=1;
    constructor(){surfaces.push(this);}
    getContext(){
      return new Proxy({drawImage:(...args:unknown[])=>copies.push(args)},
        {get:(object,key)=>Reflect.get(object,key)??(()=>{})});
    }
  }
  Object.defineProperty(globalThis,"OffscreenCanvas",{configurable:true,value:Surface});
  try{
    const raster=new CameraRaster(),canvas={} as HTMLCanvasElement;
    raster.setBackground("none");
    let queries=0;
    const render=(camera:Camera,seed=false,ratio=3)=>{
      const paint=raster.paint(camera,1280,800,ratio,"light",()=>{queries++;return [];},()=>undefined,false,
        seed?{camera:origin,ratio,canvas}:undefined);
      assert(paint);
      return raster.work;
    };
    const center={x:640,y:400};
    assert.equal(render(zoomAt(origin,center,1.5),true),"reuse");
    assert.equal(copies[0][0],canvas);
    assert.equal(render(zoomAt(origin,center,1.75)),"reuse");
    assert.equal(render(origin),"reuse");
    assert.equal(queries,0);
    assert.equal(render({...origin,offset:{...origin.offset,x:origin.offset.x+1}}),"rebuild");
    assert.equal(render(zoomAt(origin,center,3)),"rebuild");
    assert.equal(render(origin),"reuse");
    assert.equal(queries,2);
    for(const zoom of [8,16,2,.25,.05])render(zoomAt(origin,center,zoom));
    assert.equal(surfaces.length,3);
    assert(surfaces.reduce((sum,s)=>sum+s.width*s.height,0)<12_030_000);
    // A final small step to the zoom floor must not evict the detailed
    // level. The three captures still cover the entire reverse sweep.
    raster.clear();
    for(const z of [.48,.22,.105,.05])render(zoomAt(origin,center,z));
    const before=queries;
    for(const z of [.08,.14,.24,.4,.62])assert.equal(render(zoomAt(origin,center,z)),"reuse");
    assert.equal(queries,before);
    raster.clearPositions(true);
    assert.equal(surfaces.filter(s=>s.width*s.height>0).length,1);
    assert.equal(render(zoomAt(origin,center,.62)),"reuse");
    assert.equal(queries,before);
    assert.equal(render(zoomAt(origin,center,.05)),"rebuild");
    raster.setBackground("grid");
    assert(surfaces.every(s=>!s.width&&!s.height));
    const levels=[.05,.085,.145,.247,.42];
    for(const zoom of levels)assert.equal(render(zoomAt(origin,center,zoom),false,1),"rebuild");
    for(const zoom of levels.reverse())assert.equal(render(zoomAt(origin,center,zoom),false,1),"reuse");
    assert(surfaces.reduce((sum,s)=>sum+s.width*s.height,0)<12_030_000);
  }finally{
    if(prior)Object.defineProperty(globalThis,"OffscreenCanvas",prior);
    else Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  }
});
function zoomTitles(count:number):DrawGroup[]{
  return Array.from({length:count},(_,i)=>{
    const at={x:i%80*72-400,y:Math.floor(i/80)*44};
    return {id:String(i),drawing:"shape",bounds:{min:at,max:{x:at.x+70,y:at.y+42}},picks:[],
      items:[{kind:"nodeLabel",box:{at,width:70,height:42,rotation:0},text:String(i),fontSize:12,
        weight:500,color:"#000",maxLines:1}]};
  });
}
test("idle zoom fills one current-scale level in paint order before the first outward wheel step",t=>{
  const {surfaces,titles}=panSurfaces(t);
  const raster=new CameraRaster(),scene=zoomTitles(4000);
  raster.setBackground("none");
  let queries=0;
  const prepare=(yieldNow:()=>boolean)=>raster.prepareZoom(origin,5120,2880,1,"light",
    ()=>{queries++;return scene;},()=>undefined,yieldNow);
  assert(prepare(()=>true));assert.equal(queries,0);
  assert(prepare(()=>titles.length>0));
  assert(titles.length>0&&titles.length<scene.length);
  assert(prepare(()=>false));
  assert.equal(queries,1);
  assert.deepEqual(titles,scene.map(g=>g.id));
  assert.equal(surfaces.length,1);
  assert(surfaces[0].width*surfaces[0].height<4_010_000);
  const out=zoomAt(origin,{x:2560,y:1440},Math.exp(-.3));
  const paint=raster.paint(out,5120,2880,1,"light",()=>assert.fail("cold rebuild"),()=>undefined);
  assert(paint);assert.equal(raster.work,"reuse");
  paint({drawImage:(source:unknown)=>assert.equal(source,surfaces[0])} as unknown as CanvasRenderingContext2D);
  assert.equal(titles.length,4000);
  assert(!prepare(()=>false)); // An input cancels further idle levels.
});
test("dense text can fill two vacant zoom levels without changing the camera centre",t=>{
  panSurfaces(t);
  const raster=new CameraRaster(),scene=zoomTitles(1400);
  raster.setBackground("none");
  let queries=0;
  const prepare=()=>raster.prepareZoom(origin,5120,2880,1,"light",()=>{queries++;return scene;},()=>undefined,()=>false);
  assert(prepare());assert(prepare());assert(!prepare());assert(!prepare());
  assert.equal(queries,3);
  for(const factor of [.98,.73,.5,.37,.28,.22,.4,.8,1]){
    const pose=zoomAt(origin,{x:2560,y:1440},factor);
    assert(raster.paint(pose,5120,2880,1,"light",()=>assert.fail("unexpected rebuild"),()=>undefined));
    assert.equal(raster.work,"reuse");
  }
});
test("unfinished idle zoom levels never survive changed poses, themes, invalidation or a real zoom",t=>{
  const {surfaces,titles}=panSurfaces(t);
  const raster=new CameraRaster(),scene=zoomTitles(160);
  raster.setBackground("none");
  const start=(camera:Camera,theme:"light"|"dark"="light")=>{
    titles.length=0;
    assert(raster.prepareZoom(camera,5120,2880,1,theme,()=>scene,()=>undefined,()=>titles.length>0));
    assert.equal(titles[0],"0");
  };
  start(origin);
  start({...origin,offset:point});assert.equal(surfaces[0].width,0);
  start(origin);assert.equal(surfaces[1].width,0);
  start(origin,"dark");assert.equal(surfaces[2].width,0);
  raster.clearPositions(true);
  assert(surfaces.every(s=>s.width===0));
  start(origin);
  titles.length=0;
  const out=zoomAt(origin,{x:2560,y:1440},.9);
  assert(raster.paint(out,5120,2880,1,"light",()=>scene,()=>undefined));
  assert.equal(raster.work,"rebuild");
  assert.deepEqual(titles,scene.map(g=>g.id));
  assert.equal(surfaces.filter(s=>s.width>0).length,1);
});
test("zoom preparation skips sparse, dependent and expensive scenes without forcing a full layout",t=>{
  const {surfaces}=panSurfaces(t);
  const raster=new CameraRaster(),scene=zoomTitles(119);
  const skip=(extra?:DrawGroup)=>assert(!raster.prepareZoom(origin,5120,2880,1,"light",
    ()=>extra?[...scene,extra]:scene,()=>undefined,()=>false));
  skip();
  const base={id:"extra",bounds:{min:point,max:point},picks:[]};
  const lazy={...base,get items():never{return assert.fail("full layout");}};
  skip(Object.assign(Object.create(lazy),{topicCount:5000}));
  skip(Object.assign(Object.create(lazy),{table:{}}));
  skip(Object.assign(Object.create(lazy),{filePreview:{}}));
  skip({...base,items:[{kind:"box",shape:"rect",box:{at:point,width:90,height:90,rotation:0},
    radius:0,stroke:"#000",fill:"transparent"}]});
  assert.equal(surfaces.length,0);
});
test("sliced captures never expose partial geometry and release unfinished layers on invalidation",t=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas");
  const surfaces:Surface[]=[],copies:unknown[]=[];
  class Surface{
    width=1;height=1;clears=0;
    constructor(){surfaces.push(this);}
    getContext(){
      return new Proxy({clearRect:()=>this.clears++},{get:(object,key)=>Reflect.get(object,key)??(()=>{})});
    }
  }
  Object.defineProperty(globalThis,"OffscreenCanvas",{configurable:true,value:Surface});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,"OffscreenCanvas",prior);
    else Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  });
  const context={drawImage:(source:unknown)=>copies.push(source)} as unknown as CanvasRenderingContext2D;
  const scene=Array.from({length:180},(_,i)=>({id:String(i),items:[],picks:[],bounds:{min:point,max:point}}));
  let queries=0;
  const query=()=>{queries++;return scene;};
  const drag=new CameraRaster("translation");
  const prepare=()=>drag.paint(origin,800,600,1,"light",query,()=>undefined,false,undefined,-Infinity);
  assert.equal(prepare(),undefined);
  assert.equal(prepare(),undefined);
  const completed=prepare();
  assert(completed);completed(context);
  assert.equal(queries,1);
  assert.equal(copies[0],surfaces[0]);
  assert.equal(surfaces[0].clears,1);
  drag.clear();
  assert.equal(prepare(),undefined);
  drag.clear();
  assert(surfaces.every(surface=>!surface.width&&!surface.height));

  let clock=0;
  t.mock.method(performance,"now",()=>clock+=10);
  const zoom=new CameraRaster();
  zoom.setBackground("none");
  const draw=(factor:number)=>{
    const paint=zoom.paint(zoomAt(origin,point,factor),800,600,1,"light",query,()=>undefined);
    assert(paint);paint(context);
    return copies.at(-1);
  };
  const original=draw(1);
  assert.equal(draw(2),original);
  assert.equal(draw(1),original);
  assert.equal(draw(2.1),original);
  const finished=draw(2.2);
  assert.notEqual(finished,original);
  assert.equal(draw(2),finished);
  assert.equal(draw(1),original);
  assert.equal(queries,4);
  zoom.clear();
  assert(surfaces.every(surface=>!surface.width&&!surface.height));
});
function board(items:BoardObject[]):BoardDocument{
  return {id:"motion",theme:"paper",schemaVersion:2,objects:Object.fromEntries(items.map(o=>[o.id,o])),
    order:items.map(o=>o.id),assets:{img:{id:"img",mime:"image/png",pixelWidth:2,pixelHeight:2},
      data:{id:"data",mime:"application/octet-stream",byteLength:2}}};
}
const ink={kind:"ink",id:"ink",at:{x:0,y:0},baseWidth:4,color:"#123456",brushVersion:1,samples:[[0,0,.5],[20,20,.8]]} as const;
const image={kind:"image",id:"photo",assetId:"img",at:{x:10,y:3},width:100,height:60,rotation:0} as const;
const file={kind:"attachment",id:"data",assetId:"data",name:"data.csv",at:{x:40,y:10},width:290,height:160,rotation:0} as const;
test("starting a drag on a different object must clear the old selection outline",()=>{
  const editor=new EditorSession(board([box("a",2400,500),box("b",200,230)]),origin);
  editor.select("a");
  const before=editor.selectedIds;
  editor.down(1,"mouse",{x:258,y:208},"b",false);
  editor.move(1,{x:318,y:251});
  const shown=editor.preview!.ids;
  assert.deepEqual(shown,["b"]);
  assert(!sameDragSelection(before,shown));
  assert(sameDragSelection([],shown));
  assert(sameDragSelection(shown,[...shown]));
  assert(!sameDragSelection(shown,[]));
  assert(!sameDragSelection(["a","b"],["a","copy"]));
});
test("drag damage includes both poses of joining and departing neighbours and snaps outwards to backing pixels",()=>{
  const a=box("a",200,100),b=box("b",800,200);
  const projector=new SceneProjection(board([a,b]));
  const first=projector.overlay({objects:new Map([[a.id,box("a",420,180)]])});
  const next=projector.overlay({objects:new Map([[b.id,box("b",510,160)]])});
  const camera={offset:{x:.1,y:.3},zoom:1};
  const area=dragDamage(projector,first,next,camera,3440,1440,1.25,"light");
  assert(area);
  assert(area.min.x<200&&area.min.y<100&&area.max.x>876&&area.max.y>243);
  for(const v of [area.min.x,area.min.y,area.max.x,area.max.y])assert(Number.isInteger(v*1.25));
  assert.deepEqual(dragDamage(projector,next,first,camera,3440,1440,1.25,"light"),area);
  assert.equal(dragDamage(projector,first,next,camera,800,400,1.25,"light"),undefined);
});
test("paired alignment lines repaint through acquisition and release, including the far end of each exposed run",()=>{
  const doc=board([box("b",200,230),box("c",700,330)]),projector=new SceneProjection(doc);
  const view={min:{x:0,y:0},max:{x:3840,y:2160}},camera={offset:view.min,zoom:1};
  const editor=new EditorSession(doc,camera,(ids,c)=>projector.prepareDrag(ids,view,c.zoom));
  editor.setSnapping(true,"none");editor.select("b");
  editor.down(1,"mouse",{x:220,y:250},"b",false);
  const pose=(y:number)=>{
    editor.move(1,{x:280,y});
    return {patch:projector.overlay(editor.preview),guides:editor.alignmentGuides};
  };
  const before=pose(293),aligned=pose(345),released=pose(380);
  assert.equal(aligned.guides?.length,2);
  assert(!before.guides?.length&&!released.guides?.length);
  for(const [a,b] of [[before,aligned],[aligned,released]]){
    const area=dragDamage(projector,a.patch,b.patch,camera,3840,2160,1,"light",a.guides,b.guides);
    assert(area&&area.max.x>=702&&area.max.x<710);
  }
});
test("alignment damage respects the camera, skips hidden runs and rejects measurement labels in either frame",()=>{
  const projector=new SceneProjection(board([box("a",200,100)]));
  const moved=projector.overlay({objects:new Map([["a",box("a",220,130)]])});
  const camera={offset:{x:17.25,y:21.5},zoom:.75};
  const damage=(before:SnapGuide[],after:SnapGuide[])=>dragDamage(projector,new Map(),moved,camera,3440,1440,1.25,"light",before,after);
  const guide={kind:"alignment",axis:"x",source:1,edge:1,count:3,targetId:"b",at:650.5,from:0,to:1800,
    runs:[{min:185,max:300},{min:340,max:980}]} as const;
  const area=damage([guide],[])!;
  assert.deepEqual(area.max,{x:509.6,y:760.8});
  const turned=damage([guide],[{...guide,axis:"y"}])!;
  assert.deepEqual(turned.max,{x:756.8,y:760.8});
  assert.deepEqual(damage([],[{...guide,runs:[]}]),damage([],[]));
  assert.equal(damage([],[{...guide,at:4300,runs:[{min:0,max:1800}]}]),undefined);
  const frame={min:{x:0,y:0},max:{x:100,y:30}};
  const labels:SnapGuide[]=[
    {kind:"spacing",axis:"x",targetId:"b",at:230,from:200,to:260,lane:{min:200,max:250},label:"60"},
    {kind:"size",axis:"x",targetId:"b",size:100,reference:frame,box:frame}
  ];
  for(const label of labels){
    assert.equal(damage([label],[guide]),undefined);
    assert.equal(damage([guide],[label]),undefined);
  }
});
test("partial drags repaint a whole overlapping transparent card, falling back for chains of overlaps",()=>{
  const mover=box("m",100,100),front=box("front",170,90,380,300,"transparent");
  const behind=box("second",510,210,280,420,"transparent");
  const damage=(items:BoardObject[])=>{
    const projector=new SceneProjection(board([mover,...items]));
    const moved=projector.overlay({objects:new Map([[mover.id,box("m",115,120)]])});
    return dragDamage(projector,new Map(),moved,{offset:{x:0,y:0},zoom:1},3440,1440,1,"light");
  };
  assert(damage([front])!.max.x>=550);
  assert(damage([{...front,fill:"#112233"}])!.max.x<300);
  assert.equal(damage([front,behind]),undefined);
});
test("mixed drags preserve static foreground order and cannot detach an anchored connector",()=>{
  const movers=[ink,image,file],under=box("lower",0,0),plan={movers,connectors:[]};
  const projection=new SceneProjection(board([under,...movers]));
  const layer=projection.translationLayer(plan)!;
  assert.deepEqual([...layer.ids],["ink","photo","data"]);
  assert.deepEqual(layer.groups.map(group=>group.id),["ink","photo","data"]);
  assert.equal(layer.foreground.size,0);
  projection.setHidden(new Set(["photo"]));
  assert(!projection.translationLayer(plan));
  const covered=new SceneProjection(board([...movers,under])).translationLayer(plan)!;
  assert.deepEqual([...covered.foreground],["lower"]);
  assert(!new SceneProjection(board([ink,under,image,file])).translationLayer(plan));
  assert(!new SceneProjection(board([...movers,{...under,fill:"transparent"}])).translationLayer(plan));
  assert(!new SceneProjection(board([under,...movers])).translationLayer({...plan,movers:[{...ink},image,file]}));
  const edge={kind:"connector",id:"line",from:{kind:"free",point:{x:0,y:0}},to:{kind:"anchor",objectId:under.id,portId:"east"},
    waypoints:[],stroke:"#112233",arrow:"end",routing:"orthogonal",label:""} as const;
  assert(!new SceneProjection(board([edge,under,...movers])).translationLayer({movers:[under,...movers],connectors:[]}));
});
test("large drag snapshots remain immutable and pointer-up commits the final coordinates once",()=>{
  const rows=Array.from({length:120},(_,i)=>box("b"+i,i*90,30));
  const doc=board([...rows,image,file,ink]);
  const editor=new EditorSession(doc,origin),before=editor.doc;
  editor.selectAll();
  editor.down(1,"mouse",point,"b0",false);
  editor.move(1,{x:point.x+10,y:point.y+12});
  const first=editor.preview!;
  editor.move(1,{x:point.x+20,y:point.y+22});
  assert.deepEqual(editor.dragTranslation?.delta,{x:20,y:22});
  assert.deepEqual(first.objects.get("ink"),{...ink,at:{x:10,y:12}});
  editor.pointerCancelled(1);
  assert.equal(editor.doc,before);assert(!editor.preview);
  editor.down(2,"mouse",point,"b0",false);
  editor.move(2,{x:point.x+30,y:point.y+32});
  editor.up(2,{x:point.x+50,y:point.y+52});
  assert.deepEqual(editor.doc.objects.ink,{...ink,at:{x:50,y:52}});
  assert.equal(editor.history.past.length,1);
  editor.undo();assert.deepEqual(editor.doc.objects.ink,ink);
});
