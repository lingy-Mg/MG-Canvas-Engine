import {test} from "node:test";
import assert from "node:assert/strict";
import {SmoothZoom} from "../app/smooth-zoom.ts";
import {CameraResolution} from "../app/camera-resolution.ts";
import {dragDamage} from "../app/drag-damage.ts";
import {screenToWorld,zoomAt,ZOOM,type Camera} from "../core/geometry.ts";
import type {BoardObject,BoardDocument} from "../core/document.ts";
import {CameraRaster,rasterRatio} from "../renderers/canvas2d/camera-raster.ts";
import {EditorSession} from "../session/editor.ts";
import {SceneProjection} from "../scene/projector.ts";
import {box} from "./fixtures/viewport-access.ts";

const origin:Camera={zoom:1,offset:{x:38,y:-42}},point={x:277.5,y:61.25};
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
