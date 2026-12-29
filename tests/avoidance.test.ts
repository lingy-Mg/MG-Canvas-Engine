import {test} from "node:test";
import assert from "node:assert/strict";
import type {BoardObject,BoardDocument,MindMap,Connector} from "../core/document.ts";
import {SceneProjection} from "../scene/projector.ts";
import {SceneMotion} from "../scene/motion.ts";
import {footprint} from "../scene/avoidance.ts";
import {touches} from "../features/avoidance.ts";
import {diffDocuments,prepareShapeMoves} from "../core/history.ts";
import {EditorSession} from "../session/editor.ts";
import {ObjectAvoidance} from "../session/object-avoidance.ts";
import {avoidanceHost} from "../session/avoidance-host.ts";
import {box} from "./fixtures/viewport-access.ts";
import {newCard} from "../features/card-content.ts";
import {objectOrigin} from "../session/transform.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";

const point=(x:number,y=0)=>({x,y});
const camera={zoom:1,offset:point(0)};
const rect=(id:string,x:number,y=0)=>box(id,x,y,100,48);
const chain=()=>[rect("a",0),rect("b",130),rect("c",260),rect("far",5000)];
function setup(items:BoardObject[]=chain(),enabled=true){
  const doc:BoardDocument={id:"test-board",schemaVersion:1,theme:"paper",order:items.map(o=>o.id),
    assets:{},objects:Object.fromEntries(items.map(o=>[o.id,o]))};
  const view={min:point(-100,-100),max:point(1000,800)};
  const e:EditorSession=new EditorSession(doc,camera,(ids,c)=>scene.prepareDrag(ids,view,c.zoom),(id,c)=>scene.prepareResize(id,view,c.zoom));
  const scene=new SceneProjection(e.doc),messages:string[]=[];
  e.setSnapping(false,"none");
  const solver=new ObjectAvoidance(e,scene,message=>messages.push(message),avoidanceHost(),async()=>{});
  if(enabled){e.prepareAvoidance=solver.plan;e.prepareDrop=solver.prepareDrop;}
  e.listen(change=>{if(change){scene.update(e.doc,change);solver.reset();}scene.setHidden(e.hiddenIds);});
  const pos=(id:string)=>objectOrigin(e.doc.objects[id])!;
  const drag=(x:number)=>{e.down(1,"mouse",point(30,10),"a",false);e.up(1,point(30+x,10));};
  return {e,solver,scene,messages,pos,drag};
}
test("long rows commit both directions beyond the viewport and swap the exact grid on undo and redo",async()=>{
  for(const axis of ["x","y"] as const)for(const sign of [-1,1]){
    const step=axis==="x"?112:60,at=(v:number)=>axis==="x"?point(sign*v):point(0,sign*v);
    const items=Array.from({length:1024},(_,i)=>{
      const {x,y}=at(i*step+(i>400?12:0));
      return rect(i?"r"+i:"a",x,y);
    });
    const {e,solver,scene,pos}=setup(items),before=e.doc;
    const view={min:point(-400,-300),max:point(400,300)};
    const delta=at(87),to=point(30+delta.x,10+delta.y);
    e.down(1,"mouse",point(30,10),"a",false);
    e.move(1,to);
    for(let i=1;i<50;i++){
      const preview=solver.preview(e.preview!,i*8,true,view);
      assert(preview.objects.size<20);
    }
    assert(solver.displayed?.has("r1"));
    e.up(1,to);
    assert(e.finishingDrop&&e.busy);assert.equal(e.doc,before);
    await e.finishingDrop;
    assert(!e.busy);
    for(let i=1;i<items.length;i++)assert.deepEqual(pos("r"+i),at(step*i+87));
    assert.equal(e.history.past.length,1);
    const after=e.doc;
    for(const target of [after,before,after]){
      if(target!==e.doc){if(target===before)e.undo();else e.redo();}
      assert.equal(e.doc,target);
      const check=new SceneProjection(target);
      for(let i=0;i<1024;i+=37){
        const {x,y}=at(i*step);
        const area={min:point(x-2,y-2),max:point(x+32,y+32)};
        assert.deepEqual(scene.query(area).map(g=>g.id),check.query(area).map(g=>g.id));
      }
    }
  }
});
test("cancelling a pending quick release or disabling the rule discards the entire batch",async()=>{
  for(const disable of [false,true]){
    const {e,drag,scene}=setup(Array.from({length:1100},(_,i)=>rect(i?"r"+i:"a",i*112)));
    const before=e.doc,last=scene.group("r1099");
    drag(80);
    const pending=e.finishingDrop;
    assert(pending);
    if(disable)e.prepareDrop=undefined;else e.cancel();
    await pending;
    assert.equal(e.doc,before);assert(!e.busy&&!e.canUndo);
    assert.equal(scene.group("r1099"),last);
  }
});
test("a distant locked and linked pair leaves the local row available, a lock in the row stops it",async()=>{
  const nodes=Array.from({length:640},(_,i)=>rect(i?"r"+i:"a",i*112));
  const edge:Connector={id:"edge",kind:"connector",from:{kind:"anchor",objectId:"left",portId:"east"},
    to:{kind:"anchor",objectId:"right",portId:"west"},routing:"curve",arrow:"end",label:"",stroke:"#222222",waypoints:[]};
  const {e,drag,pos}=setup([...nodes,rect("left",0,600),rect("right",500,600),edge]);
  e.setLayerLocks(["left"],true);
  drag(60);assert(e.finishingDrop);await e.finishingDrop;
  assert.equal(pos("r639").x,639*112+60);
  assert.equal(pos("left").x,0);
  e.undo();
  e.setLayerLocks(["r2"],true);
  drag(60);await e.finishingDrop;
  assert.equal(pos("a").x,0);assert.equal(pos("r2").x,224);
});
test("a large clear or obstructed selection never materializes the lazy preview",async()=>{
  const items=Array.from({length:4500},(_,i)=>rect(i?"r"+i:"a",i%90*120,Math.floor(i/90)*64));
  const {e,solver,pos,messages}=setup([...items,rect("wall",10840)]);
  e.selectObjects(items.map(o=>o.id));
  for(const travel of [150,32]){
    e.down(1,"mouse",point(30,10),"a",false);
    e.move(1,point(30+travel,10));
    const raw=e.preview!;
    Object.defineProperty(raw,"objects",{get:()=>assert.fail("materialized lazy preview")});
    const preview=solver.preview(raw,1,true);
    if(travel===150)assert.equal(preview.objects.size,0);else assert.equal(preview,raw);
    e.up(1,point(30+travel,10));
    await e.finishingDrop;
  }
  assert.equal(messages.length,1);assert.equal(pos("a").x,32);assert.equal(pos("wall").x,10840);
  assert.equal(e.history.past.length,1);
});
test("identical stacks separate into verified slots with one reversible commit",async()=>{
  const {e,solver,messages,pos}=setup(Array.from({length:1500},(_,i)=>rect("r"+i,0)));
  const before=e.doc;
  await solver.separate(message=>{assert.match(message,/1499/);return true;});
  assert.deepEqual(messages,[]);assert.equal(e.history.past.length,1);
  assert.equal(new Set(e.doc.order.map(id=>{
    const {x,y}=pos(id);
    assert(x%112===0&&y%60===0);
    return x+","+y;
  })).size,1500);
  e.undo();assert.equal(e.doc,before);
});
test("staged origin updates reject invalid coordinates and bound shapes",()=>{
  const edge:Connector={id:"edge",kind:"connector",from:{kind:"anchor",objectId:"a",portId:"east"},
    to:{kind:"anchor",objectId:"b",portId:"west"},routing:"curve",arrow:"end",label:"",stroke:"#222222",waypoints:[]};
  const {e}=setup([...chain(),edge]);
  for(const [id,x] of [["c",NaN],["c",1.5],["a",20],["edge",10],["nonexistent",1]] as const)
    assert.deepEqual(prepareShapeMoves(e.history,"invalid",[[id,x,0]]).next(),{done:true,value:undefined});
  assert(!e.canUndo);
});
test("off leaves ordinary overlap unchanged; on pushes a chain on pointerup and restores it in one undo",()=>{
  const off=setup(chain(),false);
  off.drag(84);assert.equal(off.pos("b").x,130);
  const {e,drag,pos}=setup(),initial=e.doc;
  drag(84);
  assert.deepEqual(["a","b","c"].map(pos),[point(84),point(196),point(308)]);
  assert.equal(e.doc.objects.far,initial.objects.far);
  assert.equal(e.history.past.length,1);
  const saved=encodeProject(e.doc,new AssetVault());
  assert.deepEqual(decodeProject(saved).document,structuredClone(e.doc));
  e.undo();assert.equal(e.doc,initial);
  e.redo();assert.equal(pos("c").x,308);
});
test("preview propagates a shared motion sample, retraces and cancels without publishing",()=>{
  const {e,solver}=setup(),initial=e.doc;
  e.down(1,"mouse",point(30,10),"a",false);
  e.move(1,point(115,10));
  let x=0;
  for(let t=1;t<=240;t+=8){
    const preview=solver.preview(e.preview!,t,true);
    const [a,b,c]=["a","b","c"].map(id=>objectOrigin(preview.objects.get(id)??e.doc.objects[id])!.x);
    assert(a>=x&&b-a>=111.8&&c-b>=111.8);x=a;
  }
  assert.equal(x,85);assert.equal(e.doc,initial);
  e.move(1,point(36,10));
  for(let t=250;t<=560;t+=10)solver.preview(e.preview!,t,true);
  assert(!solver.displayed!.has("b"));
  e.pointerCancelled(1);assert.equal(e.doc,initial);assert(!e.canUndo);
});
test("a locked wall constrains a translation and hidden elements are never pushed",()=>{
  const {e,pos,drag}=setup();
  e.setLayerLocks(["b"],true);drag(84);
  assert.deepEqual(pos("a"),point(18));assert.equal(pos("b").x,130);
  e.setLayerVisibility(["b"],false);drag(50);
  assert.equal(pos("a").x,68);assert.equal(pos("b").x,130);
});
test("avoidance feedback follows the painted card through wall contact, pushing, easing back and release",()=>{
  for(const locked of [true,false])for(const animate of [true,false]){
    const {e,solver,pos}=setup(chain().slice(0,2));
    e.setSnapping(true,"none");
    if(locked)e.setLayerLocks(["b"],true);
    const initial=e.doc;
    e.down(1,"mouse",point(30,10),"a",false);
    const end=point(157,10);
    e.move(1,end);
    const raw=e.preview!;
    assert.equal(objectOrigin(raw.objects.get("a")!)!.x,130);
    const sample=(time:number)=>{
      const preview=solver.preview(e.preview!,time,animate);
      const feedback=solver.displayFeedback;
      assert.equal(feedback?.preview??e.preview,preview);
      const x=(id:string)=>objectOrigin(preview.objects.get(id)??e.doc.objects[id])!.x;
      const guides=feedback?.guides??e.alignmentGuides!;
      assert.deepEqual(guides.map(g=>g.kind==="alignment"&&[g.axis,g.at]),[["y",0],["y",48]]);
      for(const guide of guides)if(guide.kind==="alignment"){
        assert(guide.runs.length>0);
        for(const {min,max} of guide.runs)assert(min>=x("a")+100&&max<=x("b"));
      }
      assert.equal(e.doc,initial);
      return [x("a"),x("b")];
    };
    for(let t=1;t<330;t+=16)sample(t);
    assert.deepEqual(sample(340),locked?[18,130]:[130,242]);
    assert.equal(solver.constrainedDrop,locked);
    assert.equal(e.preview,raw);assert(e.alignmentGuides!.some(g=>g.axis==="x"));
    e.move(1,point(41,10));
    for(let t=356;t<700;t+=16)sample(t);
    assert.deepEqual(sample(720),[11,130]);
    e.move(1,end);sample(736);e.up(1,end);
    assert.deepEqual([pos("a").x,pos("b").x],locked?[18,130]:[130,242]);
    assert(!solver.displayFeedback&&!e.alignmentGuides);
    assert.equal(e.history.past.length,1);e.undo();assert.equal(e.doc,initial);
    e.redo();assert.deepEqual([pos("a").x,pos("b").x],locked?[18,130]:[130,242]);
  }
});
test("a rejected resize has no measurements and a displaced size reference follows its own visible box",()=>{
  const {e,solver}=setup([rect("a",0),{...rect("b",130),width:160}]);
  e.setSnapping(true,"none");
  for(const locked of [false,true]){
    if(locked)e.setLayerLocks(["b"],true);
    e.select("a");
    e.down(1,"mouse",point(100,24),"a",false,false,{id:"a",corner:"e",lockRatio:false});
    e.move(1,point(157,24));
    assert.equal(e.alignmentGuides!.length,1);
    const preview=solver.preview(e.preview!,20,false);
    if(locked){
      assert(!preview.objects.size);assert.deepEqual(solver.displayFeedback?.guides,[]);
    }else{
      const size=solver.displayFeedback?.guides?.[0];
      assert(size?.kind==="size");
      assert.equal(size.reference.min.x,172);assert.equal(size.box.max.x,160);
    }
    e.pointerCancelled(1);assert(!solver.displayFeedback);solver.reset();
  }
});
test("a single fast pointerup cannot pass through an intervening row or locked wall",()=>{
  const {drag,pos}=setup();drag(400);
  assert.deepEqual(["a","b","c"].map(pos),[point(400),point(512),point(624)]);
  const locked=setup();locked.e.setLayerLocks(["b"],true);locked.drag(400);
  assert.equal(locked.pos("a").x,18);assert.equal(locked.pos("b").x,130);
});
test("end positions match an exhaustive gap check for negative coordinates and offscreen chains",()=>{
  // Keep the viewport fixed while the chain runs through multiple grid cells.
  for(const sign of [-1,1]){
    const nodes=Array.from({length:39},(_,i)=>rect(i?"box"+i:"a",sign*i*113));
    const {drag,scene,pos}=setup(nodes);
    drag(sign*60);
    assert.deepEqual(pos("box38"),point(sign*(60+38*112)));
    const bounds=nodes.map(o=>scene.group(o.id)!.bounds);
    for(let i=0;i<bounds.length;i++)for(let j=0;j<i;j++)
      assert(!touches(bounds[i],point(0),bounds[j],point(0)));
  }
});
test("a diamond's empty corners and a group's internal space remain available",()=>{
  const diamond={...box("dia",0,0,240,240),shape:"diamond" as const};
  const {e,pos}=setup([diamond,rect("lower",0,400),rect("upper",0,600)]);
  e.selectObjects(["lower","upper"]);assert(e.groupSelection());
  const additions=[box("corner",0,0,30,30),rect("gap",0,502)];
  assert(e.commitEdit({label:"paste",patches:additions.map(value=>({op:"putObject" as const,value}))},e.generation));
  assert.deepEqual(["dia","lower","upper"].map(pos),[point(0),point(0,400),point(0,600)]);
});
test("the editor hook does not rewrite explicit external batch coordinates",()=>{
  const {e,pos}=setup();
  const result=e.commitBatchEdit({label:"batch",patches:[{op:"putObject",value:rect("a",125)}]},e.generation,()=>{});
  assert.equal(result,"committed");
  assert.equal(pos("a").x,125);assert.equal(pos("b").x,130);
});
test("growing Markdown displaces neighbors by only the missing vertical gaps",()=>{
  const paper={...newCard("markdown",point(0),"A"),id:"doc",width:200,height:200};
  const {e,pos}=setup([paper,rect("b",0,224),rect("c",0,300),rect("d",400,224)]);
  assert(e.commitEdit({label:"grow",patches:[{op:"putObject",value:{...paper,height:240}}]},e.generation));
  assert.deepEqual(["b","c","d"].map(pos),[point(0,252),point(0,312),point(400,224)]);
});
test("new placements and keyboard moves preserve an explicit group and manual world bends",()=>{
  const edge:Connector={id:"edge",kind:"connector",from:{kind:"anchor",objectId:"a",portId:"east"},
    to:{kind:"anchor",objectId:"b",portId:"west"},routing:"curve",arrow:"end",label:"",stroke:"#222222",waypoints:[point(118,-35)]};
  const {e,pos}=setup([...chain(),edge]);
  e.selectObjects(["b","c"]);assert(e.groupSelection());
  e.select("a");assert(e.moveSelection(point(68)));
  assert.equal(pos("c").x-pos("b").x,130);
  assert.equal(pos("b").x,180);assert.deepEqual((e.doc.objects.edge as Connector).waypoints,edge.waypoints);
  assert(e.commitEdit({label:"new",patches:[{op:"putObject",value:rect("new",5000,12)}]},e.generation));
  assert.equal(pos("far").y,-48);
});
test("mind map uses visible topic frames and retains tree identity under displacement",()=>{
  const map:MindMap={kind:"mindmap",id:"tree",origin:point(220,24),rootId:"root",layout:"right",topics:{
    root:{id:"root",text:"中心",childIds:["child"],collapsed:false},
    child:{id:"child",text:"内容",childIds:[],collapsed:false},
  }};
  const {e,pos,drag}=setup([rect("a",0),map]);
  const tree=(e.doc.objects.tree as MindMap).topics;
  drag(166);
  assert(pos("tree").x>220);assert.equal((e.doc.objects.tree as MindMap).topics,tree);
});
test("expanding a folded mind map releases room for the new topic without moving its root",()=>{
  const map:MindMap={kind:"mindmap",id:"tree",origin:point(0,24),rootId:"root",layout:"right",topics:{
    root:{id:"root",text:"中心",childIds:["child"],collapsed:true},
    child:{id:"child",text:"展开的内容",childIds:[],collapsed:false},
  }};
  const {e,pos,scene}=setup([map,rect("a",140)]);
  const free=()=>!footprint(e.doc.objects.tree,scene.group("tree")!,avoidanceHost()).some(r=>touches(r,point(0),scene.group("a")!.bounds,point(0)));
  assert(free());assert(e.toggleRootFold("tree"));
  assert.deepEqual(pos("tree"),map.origin);
  assert.notDeepEqual(pos("a"),point(140));assert(free());
  const after=pos("a");
  assert(e.toggleRootFold("tree"));assert.deepEqual(pos("a"),after);
});
test("old overlaps move only after confirmation, never after a stale selection or a changed lock",async()=>{
  const {e,solver,pos}=setup([rect("a",0),rect("b",20),rect("far",300)]),initial=e.doc;
  const checkpoint=async()=>{};
  e.select("a");
  await solver.separate(message=>{assert.match(message,/移动 1 个对象/);return false;},checkpoint);
  assert.equal(e.doc,initial);
  await solver.separate(()=>{e.select("b");return true;},checkpoint);
  assert.equal(e.doc,initial);
  await solver.separate(()=>true,checkpoint);
  assert.deepEqual(pos("a"),point(0));
  assert.notDeepEqual(pos("b"),point(20));
  assert.deepEqual(pos("far"),point(300));
  e.undo();assert.equal(e.doc,initial);
  await solver.separate(()=>{e.setLayerLocks(["b"],true);return true;},checkpoint);
  assert.deepEqual(pos("b"),point(20));
});
test("a saturated cell rejects the complete transaction without a scan or a partial push",()=>{
  const {e,scene,solver,messages}=setup([rect("a",-300),...Array.from({length:1500},(_,i)=>rect("stack"+i,40))]);
  const initial=e.doc;
  scene.query=()=>{throw new Error("full scene scan");};
  const ok=e.commitEdit({label:"move",patches:[{op:"putObject",value:rect("a",0)}]},e.generation);
  assert(!ok&&solver.rejected);assert.equal(e.doc,initial);assert(!e.canUndo);
  assert.match(messages.at(-1)!,/过密/);
});
test("a blocked growth is atomic, and reducing motion still enforces geometry",()=>{
  const {e,solver,messages}=setup();
  e.setLayerLocks(["b"],true);
  const initial=e.doc;
  assert(!e.commitEdit({label:"expand",patches:[{op:"putObject",value:{...rect("a",0),width:180}}]},e.generation));
  assert(solver.rejected);assert.equal(e.doc,initial);assert.match(messages.at(-1)!,/解锁/);
  e.setLayerLocks(["b"],false);
  e.down(1,"mouse",point(30,10),"a",false);e.move(1,point(85,10));
  solver.preview(e.preview!,20,true);
  assert(solver.animating);
  // Changing the preference within this frame must bypass the preview cache.
  const goal=solver.preview(e.preview!,20,false);
  assert.deepEqual(objectOrigin(goal.objects.get("b")!),point(167));assert(!solver.animating);
});
test("growth, return and release share the display clock even when the returning object has no patch",()=>{
  const {e,scene}=setup();
  const initial=e.doc,old=new Map(initial.order.map((id,rank)=>[id,{rank,group:scene.group(id)}]));
  assert(e.commitEdit({label:"wider",patches:[{op:"putObject",value:{...rect("a",0),width:130}}]},e.generation));
  const motion=new SceneMotion();
  motion.transition(initial,e.doc,diffDocuments(initial,e.doc),old,id=>scene.group(id),
    {min:point(-100,-100),max:point(1000,500)},0,false,false,undefined,new Map([["c",rect("c",320)]]),true);
  motion.tick(65);
  const active=motion.objects.get("a"),b=motion.objects.get("b")!,c=motion.objects.get("c")!;
  assert(active?.kind==="shape"&&active.width>100&&active.width<130);
  assert(objectOrigin(b)!.x>=active.width+12);
  assert(objectOrigin(c)!.x>260&&objectOrigin(c)!.x<320);
  motion.tick(240);assert(!motion.active);assert(!motion.objects.size);
});


test("overlap command ignores clearance, hidden objects, group interiors and unrelated selections",()=>{
  const {e,solver}=setup([rect("a",0),rect("b",80),rect("c",185)]);
  assert(solver.hasOverlap());
  e.select("c");
  assert(!solver.hasOverlap());
  e.select("a");
  assert(solver.hasOverlap());
  e.setLayerVisibility(["b"],false);
  assert(!solver.hasOverlap());
  e.setLayerVisibility(["b"],true);
  e.selectObjects(["a","b"]);
  assert(e.groupSelection());
  assert(!solver.hasOverlap());
  assert(e.enterGroup("a"));
  assert(solver.hasOverlap());
});
