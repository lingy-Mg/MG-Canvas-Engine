import {test} from "node:test";
import assert from "node:assert/strict";
import type {BoardObject,BoardDocument,MindMap,Connector} from "../core/document.ts";
import {SceneProjection} from "../scene/projector.ts";
import {SceneMotion} from "../scene/motion.ts";
import {footprint} from "../scene/avoidance.ts";
import {touches} from "../features/avoidance.ts";
import {diffDocuments} from "../core/history.ts";
import {EditorSession} from "../session/editor.ts";
import {ObjectAvoidance} from "../session/object-avoidance.ts";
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
  const e=new EditorSession(doc,camera,(ids,c)=>scene.prepareDrag(ids,{min:point(-100),max:point(1000,800)},c.zoom));
  const scene=new SceneProjection(e.doc),messages:string[]=[];
  e.setSnapping(false,"none");
  const solver=new ObjectAvoidance(e,scene,message=>messages.push(message));
  if(enabled)e.prepareAvoidance=solver.plan;
  e.listen(change=>{if(change){scene.update(e.doc,change);solver.reset();}scene.setHidden(e.hiddenIds);});
  const pos=(id:string)=>objectOrigin(e.doc.objects[id])!;
  const drag=(x:number)=>{e.down(1,"mouse",point(30,10),"a",false);e.up(1,point(30+x,10));};
  return {e,solver,scene,messages,pos,drag};
}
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
  const free=()=>!footprint(e.doc.objects.tree,scene.group("tree")!).some(r=>touches(r,point(0),scene.group("a")!.bounds,point(0)));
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
