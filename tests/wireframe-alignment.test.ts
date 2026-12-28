import test from "node:test";
import assert from "node:assert/strict";
import type {BoardDocument,BoardObject,ShapeObject} from "../core/document.ts";
import {insertWireframe,wireframes,type Wireframe} from "../features/wireframes.ts";
import {createSection} from "../features/sections.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession} from "../session/editor.ts";

const p=(x:number,y:number)=>({x,y}),camera={zoom:1,offset:p(0,0)},view={min:p(-100,-100),max:p(1100,1000)};
const shape=(id:string,x:number,y:number):ShapeObject=>({
  kind:"shape",id,at:p(x,y),width:40,height:20,rotation:0,shape:"rect",cornerRadius:0,stroke:"#333333",fill:"#ffffff",label:""
});
function setup(frame:Wireframe=wireframes[0],others:BoardObject[]=[]){
  const rows=[shape("moving",0,0),...others];
  const initial:BoardDocument={schemaVersion:rows.some(o=>o.kind==="section")?7:1,id:"wireframe-alignment",theme:"paper",assets:{},
    order:rows.map(o=>o.id),objects:Object.fromEntries(rows.map(o=>[o.id,o]))};
  const editor=new EditorSession(initial,camera);
  assert(insertWireframe(editor,frame,p(100,100),frame.label));
  const {doc}=editor,ids=doc.flowGroups!.members[editor.selectedGroup!];
  const index=new SceneProjection(doc);
  const drag=()=>index.prepareDrag(["moving"],view,1).alignment!;
  return {doc,index,ids,drag};
}

for(const frame of wireframes)test(frame.label+" aligns to the usable center, edges and 16-unit margins",()=>{
  const {drag,ids}=setup(frame);
  const top=100+({browser:54,windows:40,phone:36})[frame.variant];
  const bottom=100+frame.height-(frame.variant==="phone"?28:0),right=100+frame.width;
  const center=p((100+right)/2,(top+bottom)/2);
  const a=drag();
  assert.deepEqual(a.resolve(p(center.x-17,center.y-8)),p(center.x-20,center.y-10));
  assert.deepEqual(a.guides.map(g=>g.at),[center.x,center.y]);
  assert(a.guides.every(g=>g.kind==="alignment"&&g.count===2&&g.targetId===ids[0]&&g.runs.length===2));
  assert.deepEqual(a.displayedGuides(p(0,0),()=>undefined),a.guides);
  assert.deepEqual(a.resolve(p(103,top+3)),p(100,top));
  assert.deepEqual(a.resolve(p(114,top+14)),p(116,top+16));
  assert.deepEqual(a.resolve(p(102,top+2)),p(100,top));
  assert.deepEqual(a.resolve(p(right-59,bottom-39)),p(right-56,bottom-36));
  assert.deepEqual(a.resolve(p(right-43,bottom-23)),p(right-40,bottom-20));
  assert.deepEqual(a.resolve(p(114,top+14),false,true),p(114,top+14));
  assert.deepEqual(a.resolve(p(99,top+4)),p(99,top+4));
  assert.deepEqual(a.guides,[]);
});

test("wireframe spacing and alignment ignore nearer objects outside the frame, including inside a larger section",()=>{
  const section=createSection({at:p(-50,-50),width:1100,height:1000});
  const {drag}=setup(wireframes[0],[section,shape("left",180,240),shape("middle",280,240),
    shape("below",382,630),shape("right",850,244),shape("other",182,670)]);
  const a=drag();
  assert.deepEqual(a.resolve(p(382,244)),p(380,240));
  assert.deepEqual(a.guides.filter(g=>g.kind==="spacing").map(g=>g.label),["60","60"]);
  assert(a.guides.every(g=>g.targetId==="left"||g.targetId==="middle"));
  assert.deepEqual(a.resolve(p(182,420)),p(180,420));
  assert(a.guides.some(g=>g.kind==="alignment"&&g.targetId==="left"&&g.runs.length));
});

test("hidden wireframes do not guide a drag, and restoring the frame restores its guides",()=>{
  const {index,ids,drag}=setup();
  const raw=p(443,360);
  assert.deepEqual(drag().resolve(raw),p(440,357));
  index.setHidden(new Set(ids));
  assert.deepEqual(drag().resolve(raw),raw);
  index.setHidden(new Set());
  assert.deepEqual(drag().resolve(raw),p(440,357));
});

test("indexed wireframes release at a crossing and switch to the neighboring content area",()=>{
  const {doc,ids}=setup();
  const editor=new EditorSession(doc,camera),phone=wireframes[1];
  for(let i=16;i>=0;i--)assert(insertWireframe(editor,phone,p(840+400*i,100),phone.label));
  const neighbor=editor.doc.flowGroups!.members[editor.selectedGroup!][0];
  const index=new SceneProjection(editor.doc);
  const a=index.prepareDrag(["moving"],view,1).alignment!;
  assert.deepEqual(a.resolve(p(443,360)),p(440,357));
  assert(a.guides.every(g=>g.targetId===ids[0]));
  assert.deepEqual(a.resolve(p(818,455)),p(818,455));
  assert.equal(a.guides.length,0);
  assert.deepEqual(a.resolve(p(1003,456)),p(1000,454));
  assert(a.guides.every(g=>g.targetId===neighbor));
  editor.listen(change=>{if(change)index.update(editor.doc,change);});
  assert(editor.moveSelection(p(30,-40)));
  const moved=index.prepareDrag(["moving"],view,1).alignment!;
  assert.deepEqual(moved.resolve(p(1033,416)),p(1030,414));
});

test("wireframe guides follow the object snap switch and temporary bypass during a single drag",()=>{
  const {doc,index}=setup();
  const e=new EditorSession(doc,camera,(ids,c)=>index.prepareDrag(ids,view,c.zoom)),before=e.doc;
  const pose=()=>(e.preview!.objects.get("moving") as ShapeObject).at;
  e.setSnapping(false,"none");
  e.down(1,"mouse",p(10,10),"moving",false);
  e.move(1,p(453,370));
  assert.deepEqual(pose(),p(443,360));
  e.setSnapping(true,"none");
  assert.deepEqual(pose(),p(440,357));
  e.setMoveBypass(true);
  assert.deepEqual(pose(),p(443,360));
  e.setMoveBypass(false);
  assert.deepEqual(pose(),p(440,357));
  e.up(1,p(453,370));
  assert.deepEqual((e.doc.objects.moving as ShapeObject).at,p(440,357));
  e.undo();assert.equal(e.doc,before);
});
