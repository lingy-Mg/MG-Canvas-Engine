import assert from "node:assert/strict";
import test from "node:test";
import {assertDocument,type BoardDocument,type BoardObject,type Connector} from "../core/document.ts";
import {newCard,cardLayout} from "../features/card-content.ts";
import {createCalendar} from "../features/calendar.ts";
import {createSection} from "../features/sections.ts";
import {createTable} from "../features/table.ts";
import {EditorSession} from "../session/editor.ts";
import {inspectorGeometry,planInspectorGeometry} from "../session/inspector-geometry.ts";
import {movePatches} from "../session/transform.ts";
import {mixed} from "./fixtures/mixed.ts";

const p=(x:number,y:number)=>({x,y});
const board=(...items:BoardObject[]):BoardDocument=>({...mixed,schemaVersion:11,assets:{},
  objects:Object.fromEntries(items.map(item=>[item.id,item])),order:items.map(item=>item.id)});
const session=(doc:BoardDocument)=>new EditorSession(doc,{zoom:1,offset:p(0,0)});

test("the same inspector position moves all box types, maps, strokes, paths and attachments on the world grid",()=>{
  const at=p(42,48);
  const extras=board(newCard("sticky",at,"- [ ] 原样保留"),newCard("markdown",at,"# 标题"),
    createCalendar(at,"2026-12"),createTable(at),createSection({at,width:360,height:300}),
    {kind:"ink",id:"pen",at,brushVersion:1,baseWidth:4,color:"#222222",samples:[[0,0,.4],[10,12,.7]]},
    {kind:"path",id:"curve",at,stroke:"#445566",strokeWidth:2,closed:false,vertices:[p(0,0),p(20,50)]},
    {kind:"attachment",id:"file",name:"记录.zip",assetId:"zip",at,width:200,height:60,rotation:0});
  const withAttachment:BoardDocument={...extras,assets:{zip:{id:"zip",mime:"application/octet-stream",byteLength:32}}};
  for(const doc of [mixed as BoardDocument,withAttachment])for(const id of doc.order){
    const before=doc.objects[id];
    if(before.kind==="connector")continue;
    const ids=[id],frame=inspectorGeometry(doc,ids)!;
    const change=planInspectorGeometry(doc,ids,"x",-251)!;
    const next=change.get(id)!;
    const pos=before.kind==="mindmap"?"origin":"at";
    assert.deepEqual(next,{...before,[pos]:p(-251,frame.y)});
    assert.equal(planInspectorGeometry(doc,ids,"x",frame.x)?.size,0);
    assert.equal(planInspectorGeometry(doc,ids,"x",1.5),undefined);
    assert.equal(planInspectorGeometry(doc,ids,"x",Infinity),undefined);
  }
});

test("resizing a card reflows its existing content without converting literal sticky text or clipping lines",()=>{
  for(const kind of ["sticky","markdown"] as const){
    const card=newCard(kind,p(20,10),"- [ ] 标题和正文".repeat(32),undefined,420);
    const doc=board(card),ids=[card.id];
    const result=planInspectorGeometry(doc,ids,"width",168)?.get(card.id);
    assert(result?.kind==="shape"&&result.content);
    assert.equal(result.content,card.content);
    assert.equal(result.label,card.label);
    assert.equal(result.width,168);
    assert(result.height>=cardLayout({...card,width:168}).height);
    assert.equal(planInspectorGeometry(doc,ids,"width",12),undefined);
    assert.equal(planInspectorGeometry(doc,ids,"height",49),undefined);
    const rotated=planInspectorGeometry(doc,ids,"rotation",-90)?.get(card.id);
    assert.deepEqual(rotated,{...card,rotation:-Math.PI/2});
  }
});

test("the selection frame moves once, keeps internal pins, and undo restores all originals",()=>{
  const ids=["shape-start","shape-choice","link-main"];
  const e=session(mixed),frame=inspectorGeometry(e.doc,ids)!;
  const next=planInspectorGeometry(e.doc,ids,"y",frame.y+77)!;
  assert.equal(next.size,3);
  const original=e.doc;
  assert(e.commitEdit({label:"位置 Y",patches:movePatches(next)},e.generation,ids));
  assert.equal(inspectorGeometry(e.doc,ids)?.y,frame.y+77);
  const line=e.doc.objects["link-main"] as Connector;
  assert.deepEqual(line.waypoints,[p(0,65),p(0,142)]);
  assert.equal(line.from.kind,"anchor");
  assertDocument(e.doc);
  e.undo();assert.deepEqual(e.doc,original);
});

test("section movement respects hidden members and box sizing uses the drag minimum",()=>{
  const section=createSection({at:p(0,0),width:650,height:520});
  const note=newCard("sticky",p(55,92),"保留"),table=createTable(p(250,55)),calendar=createCalendar(p(900,20));
  const doc=board(section,note,table,calendar);
  const moved=planInspectorGeometry(doc,[section.id],"x",30)!;
  assert.deepEqual(moved.get(note.id),{...note,at:p(85,92)});
  assert(!planInspectorGeometry(doc,[section.id],"x",30,new Set([note.id]))!.has(note.id));
  for(const item of [section,table,calendar]){
    assert.equal(planInspectorGeometry(doc,[item.id],"height",2),undefined);
    const sized=planInspectorGeometry(doc,[item.id],"width",item.width+20)!;
    assert.equal(sized.size,1);assert.deepEqual(sized.get(item.id),{...item,width:item.width+20});
  }
});

test("image proportions, text height mode and free endpoints retain their own rules",()=>{
  assert.deepEqual(planInspectorGeometry(mixed,["picture"],"width",160)?.get("picture"),
    {...mixed.objects.picture,width:160,height:120});
  const fixed=planInspectorGeometry(mixed,["note"],"height",111)?.get("note");
  assert(fixed?.kind==="text"&&fixed.height===111&&fixed.heightMode==="fixed");
  assert.equal(inspectorGeometry(mixed,["link-main"])?.bound,true);
  assert.equal(planInspectorGeometry(mixed,["link-main"],"x",10),undefined);
  const result=planInspectorGeometry(mixed,["free-line"],"x",10)?.get("free-line") as Connector;
  assert.deepEqual(result.from,{kind:"free",point:p(10,300)});
  assert.deepEqual(result.to,{kind:"free",point:p(60,300)});
  const line={...mixed.objects["link-main"],to:result.to};
  const half=planInspectorGeometry(board(line),[line.id],"y",-25)?.get(line.id) as Connector;
  assert.deepEqual(half.from,line.from);assert.deepEqual(half.waypoints,line.waypoints);
  assert.deepEqual(half.to,{kind:"free",point:p(60,-25)});
});
