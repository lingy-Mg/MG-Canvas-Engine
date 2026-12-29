import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {assertDocument} from "../core/document.ts";
import type {BoardDocument,BoardObject,Connector,Endpoint} from "../core/document.ts";
import {dispatch} from "../core/history.ts";
import {SECTION_MIN} from "../core/section.ts";
import {arrangeSelection} from "../features/arrange.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {deleteBoardSelection,free,shapePreset} from "../features/flow.ts";
import {resolveFlowEndpoint} from "../features/flow-ports.ts";
import {AssetVault} from "../features/image-assets.ts";
import {placementBox} from "../features/placement.ts";
import {createSection,sectionAround,sectionContains,sectionContent,sectionHeaderHeight} from "../features/sections.ts";
import {createTable} from "../features/table.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {checkedHead} from "../platform/workspace-store.ts";
import {buildScene,groupBounds,hitDetail,hitTest,marqueeHit} from "../scene/board.ts";
import {compactSection,projectSection} from "../scene/section-layout.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession} from "../session/editor.ts";

const p=(x:number,y:number)=>({x,y});
const camera={zoom:1,offset:p(0,0)};
const bounds=(x:number,y:number,right:number,bottom:number)=>({min:p(x,y),max:p(right,bottom)});
const empty:BoardDocument={schemaVersion:1,id:"section-test",theme:"paper",objects:{},assets:{},order:[]};
const section={...createSection({at:p(0,0),width:360,height:240}),title:"审批流程",description:"核实预算\n确认负责人"};
const table=createTable(p(30,80));
const vault=new AssetVault();
const sectionBoard=(items:BoardObject[]):BoardDocument=>({...empty,schemaVersion:7,order:items.map(i=>i.id),
  objects:Object.fromEntries(items.map(i=>[i.id,i]))});

test("section drag carries contents and internal routes once, stretches crossing wires, and undoes atomically",()=>{
  const a=shapePreset("process",p(90,96),"a"),b=shapePreset("process",p(235,150),"b");
  const outside=shapePreset("process",p(500,100),"outside"),overlap=shapePreset("process",p(355,200),"overlap");
  const nested=createSection({at:p(170,115),width:145,height:100});
  const port=(objectId:string,portId:"west"|"east"):Endpoint=>({kind:"anchor",objectId,portId});
  const pins=[p(310,90),p(410,90)];
  const wire=(id:string,from:Endpoint,to:Endpoint,routing:Connector["routing"]="orthogonal"):Connector=>({
    id,kind:"connector",from,to,routing,waypoints:pins,stroke:"#123456",arrow:"end",label:id});
  const internal=wire("internal",port("a","east"),port("b","west"),"curve");
  const crossing=wire("crossing",port("a","east"),port("outside","west"));
  const loose=wire("loose",free(p(20,24)),free(p(120,24)));
  const half=wire("half",port("outside","west"),free(p(160,160)));
  const split=wire("split",free(p(80,100)),free(p(460,100)));
  const through=wire("through",free(p(-30,50)),free(p(480,50)));
  const doc=sectionBoard([section,a,b,outside,overlap,nested,internal,crossing,loose,half,split,through]);
  for(const indexed of [true,false]){
    const projection=new SceneProjection(doc),view=bounds(-50,-50,580,320);
    const editor=new EditorSession(doc,camera,indexed?(ids,cam)=>projection.prepareDrag(ids,view,cam.zoom):undefined);
    editor.select(section.id);editor.select(nested.id,true);
    const drag=()=>{editor.down(1,"mouse",p(10,10),section.id,false);editor.move(1,p(90,50),false,true);};
    const currentPreview=()=>editor.preview;
    const before=editor.history;
    editor.setLayerLocks([crossing.id],true);
    drag();assert(!currentPreview());editor.up(1,p(90,50));assert.equal(editor.history,before);
    editor.setLayerLocks([crossing.id],false);
    drag();assert(currentPreview());editor.pointerCancelled(1);assert.equal(editor.history,before);
    drag();
    const preview=currentPreview();assert(preview);
    assert.deepEqual(preview.objects.get(b.id),{...b,at:p(b.at.x+80,b.at.y+40)});
    assert.deepEqual(preview.objects.get(nested.id),{...nested,at:p(250,155)});
    for(const id of [outside.id,overlap.id,through.id])assert(!preview.objects.has(id));
    const route=projection.overlay(preview).get(crossing.id)?.items[0];
    assert(route?.kind==="path");
    assert.deepEqual(route.points[0],p(236,136));
    assert.deepEqual(route.points.at(-1),resolveFlowEndpoint(doc,crossing.to));
    editor.up(1,p(90,50),undefined,false,true);
    const moved=editor.doc.objects;
    for(const [id,item] of preview.objects)assert.deepEqual(moved[id],item);
    const both=[p(390,130),p(490,130)],one=[p(390,130),pins[1]];
    assert.deepEqual(moved.internal,{...internal,waypoints:both});
    assert.deepEqual(moved.crossing,{...crossing,waypoints:one});
    assert.deepEqual(moved.loose,{...loose,from:free(p(100,64)),to:free(p(200,64)),waypoints:both});
    assert.deepEqual(moved.half,{...half,to:free(p(240,200)),waypoints:one});
    assert.deepEqual(moved.split,{...split,from:free(p(160,140)),waypoints:one});
    assert.deepEqual(moved.through,through);
    assert.deepEqual(resolveFlowEndpoint(editor.doc,crossing.from),route.points[0]);
    assert.deepEqual(resolveFlowEndpoint(editor.doc,crossing.to),resolveFlowEndpoint(doc,crossing.to));
    const saved=encodeProject(editor.doc,vault);
    editor.undo();assert.deepEqual(editor.doc,doc);
    editor.redo();assert.equal(encodeProject(editor.doc,vault),saved);
    assert.deepEqual(decodeProject(saved).document,structuredClone(editor.doc));
  }
});

test("a section around an existing mixed board moves each origin and preserves topic ports and assets on reopen",()=>{
  const sample=decodeProject(readFileSync(new URL("../docs/fixtures/M5S-Cubic-Paths.mgcanvas",import.meta.url),"utf8"));
  const doc=sample.document,map=doc.objects["mind-booking"];assert(map.kind==="mindmap");
  const section=createSection(sectionAround(groupBounds(buildScene(doc))!)!);
  const line=doc.objects["flow-first"];assert(line.kind==="connector");
  const attached:Connector={...line,id:"topic-edge",from:{kind:"anchor",objectId:map.id,topicId:map.rootId,portId:"east"},
    to:line.to,waypoints:[p(15,30)]};
  const board:BoardDocument={...doc,schemaVersion:7,objects:{...doc.objects,[section.id]:section,[attached.id]:attached},
    order:[...doc.order,section.id,attached.id]};
  const editor=new EditorSession(board,camera);
  editor.select(section.id);assert(editor.transformSelection({x:section.at.x+11,y:section.at.y-19}));
  for(const item of Object.values(doc.objects)){
    if(item.kind==="connector")continue;
    const key=item.kind==="mindmap"?"origin":"at",at=item.kind==="mindmap"?item.origin:item.at;
    assert.deepEqual(editor.doc.objects[item.id],{...item,[key]:p(at.x+11,at.y-19)});
  }
  assert.deepEqual(editor.doc.objects[attached.id],{...attached,waypoints:[p(26,11)]});
  const start=resolveFlowEndpoint(board,attached.from)!;
  assert.deepEqual(resolveFlowEndpoint(editor.doc,attached.from),p(start.x+11,start.y-19));
  const assets=new AssetVault(sample.assets),saved=encodeProject(editor.doc,assets),reopened=decodeProject(saved);
  assert.equal(encodeProject(reopened.document,new AssetVault(reopened.assets)),saved);
});

test("section membership is recomputed between moves and honors locked, hidden and grouped content",()=>{
  const a=shapePreset("process",p(90,100),"a"),b=shapePreset("process",p(435,100),"b");
  const outside=shapePreset("process",p(500,180),"outside");
  const grouped={...sectionBoard([section,a,b,table,outside]),flowGroups:{baseVersion:7 as const,members:{pair:[a.id,b.id]}}};
  const editor=new EditorSession(grouped,camera);
  editor.select(section.id);
  editor.setLayerLocks([table.id],true);
  assert(!editor.moveSelection(p(200,0)));assert.deepEqual(editor.doc,grouped);
  editor.setLayerLocks([table.id],false);editor.setLayerVisibility([table.id],false);
  assert(editor.moveSelection(p(230,0)));
  for(const item of [a,b,table,outside])assert.deepEqual(editor.doc.objects[item.id],item);
  assert(editor.moveSelection(p(10,20)));
  assert.deepEqual(editor.doc.objects.outside,{...outside,at:p(outside.at.x+10,outside.at.y+20)});
  for(const item of [a,b,table])assert.deepEqual(editor.doc.objects[item.id],item);
});

test("section creation, mixed-schema project reopen, clipboard and history preserve independent objects",()=>{
  const grouped=decodeProject(readFileSync(new URL("../docs/fixtures/M5X-Flow-Groups.mgcanvas",import.meta.url),"utf8")).document;
  const editor=new EditorSession(grouped,camera);
  const put=(value:typeof section|typeof table)=>editor.commitEdit({label:"插入",patches:[{op:"putObject",value}]},editor.generation,[value.id]);
  assert(put(table));assert.equal(editor.doc.schemaVersion,6);
  assert(put(section));assert.equal(editor.doc.schemaVersion,7);
  assert.equal(editor.doc.flowGroups?.baseVersion,7);
  assert.deepEqual(editor.doc.flowGroups?.members,grouped.flowGroups?.members);
  for(const encoding of [undefined,"editable"] as const)
    assert.deepEqual(decodeProject(encodeProject(editor.doc,vault,{},encoding)).document,structuredClone(editor.doc));
  assert.equal(checkedHead({version:1,token:"token",camera,lineage:7}).lineage,7);
  assert.match(encodeBoardMarkdown(editor.doc,"审批看板"),/### 审批流程\n\n核实预算  \n确认负责人/);
  const copy=decodeClipboard(encodeClipboard(captureClipboard(editor.doc,[section.id],vault)!));assert(copy);
  assert.deepEqual(copy.document.order,[section.id]);assert.equal(copy.document.schemaVersion,7);
  const target=new EditorSession(empty,camera);
  assert(pasteClipboard(target,vault,copy!));
  const clone=target.doc.objects[target.selectedIds[0]];
  assert.deepEqual(clone,{...section,id:clone.id,at:p(18,18)});
  assert.notEqual(clone.id,section.id);
  assert(editor.moveSelection(p(12,9)));assert.deepEqual(editor.doc.objects[table.id],{...table,at:p(42,89)});
  editor.undo();assert.deepEqual(editor.doc.objects[section.id],section);
  assert(deleteBoardSelection(editor));assert.equal(editor.doc.schemaVersion,6);
  assert.deepEqual(editor.doc.objects[table.id],table);
  editor.undo();assert.equal(editor.doc.schemaVersion,7);
  editor.redo();assert.equal(editor.doc.schemaVersion,6);
});

test("section geometry validates in direct transactions and remains axis-aligned when resized",()=>{
  const editor=new EditorSession(empty,camera);
  const before=editor.history;
  const insert={op:"putObject",value:section} as const;
  const state=dispatch(before,{label:"create",patches:[insert]}).state;
  for(const fields of [{width:95},{height:79},{rotation:.1},{width:1_000_001},{title:"one\ntwo"},
    {description:"x".repeat(401)},{color:"red"},{members:[table.id]}]){
    const value={...section,...fields};
    assert.throws(()=>dispatch(state,{label:"invalid",patches:[{op:"putObject",value:value as typeof section}]}));
  }
  assert.throws(()=>assertDocument({...state.doc,schemaVersion:6}));
  assert.throws(()=>assertDocument({...empty,schemaVersion:7}));
  assert.deepEqual(placementBox("section",p(72,80),camera,p(272,200)),{at:p(72,80),width:200,height:120});
  assert.deepEqual(placementBox("section",p(0,0),camera,p(1,1)),{at:p(1-SECTION_MIN.width,1-SECTION_MIN.height),...SECTION_MIN});
  const frame=createSection(sectionAround(bounds(110,120,160,155))!);
  assert(sectionContains(sectionContent({...frame,description:"用途"}),bounds(110,120,160,155)));
  assert.equal(sectionHeaderHeight(frame),36);
  editor.open(state.doc,true);editor.select(section.id);
  editor.down(1,"mouse",p(360,240),section.id,false,false,{id:section.id,corner:"se",lockRatio:false});
  editor.move(1,p(10,10));editor.up(1,p(10,10));
  assert.deepEqual(editor.doc.objects[section.id],{...section,...SECTION_MIN});
});

test("section picking preserves inner marquee and foreground stacking in both projections",()=>{
  const other=createSection({at:p(20,10),width:300,height:220});
  const doc:BoardDocument={...empty,schemaVersion:7,order:[table.id,section.id,other.id],
    objects:{[table.id]:table,[section.id]:section,[other.id]:other}};
  const projection=new SceneProjection(doc),viewport=bounds(-100,-100,600,600);
  for(const scene of [buildScene(doc),projection.all(),projection.query(viewport)]){
    assert.deepEqual(scene.map(group=>group.id),[section.id,other.id,table.id]);
    assert.equal(hitTest(scene,p(40,100),5),table.id);
    assert.equal(hitTest(scene,p(40,25),5),other.id);
    assert.equal(hitTest(scene,p(0,140),5),section.id);
    assert.equal(hitTest(scene,p(35,205),5),undefined);
    assert.deepEqual(marqueeHit(scene,bounds(25,66,320,190)),[table.id]);
    assert(!marqueeHit(scene,bounds(25,66,320,190),new Map(),"center").includes(other.id));
    assert.deepEqual(marqueeHit(scene,viewport),[section.id,other.id,table.id]);
  }
  const editor=new EditorSession(doc,camera);editor.select(section.id);
  assert(arrangeSelection(editor,"forward"));
  assert.deepEqual(buildScene(editor.doc).map(g=>g.id),[other.id,section.id,table.id]);
  const saved=decodeProject(encodeProject(editor.doc,vault)).document;
  assert.deepEqual(saved.order,editor.doc.order);
  assert.equal(hitTest(buildScene(saved),p(40,25),5),section.id);
  assert(!arrangeSelection(editor,"front"));
  editor.undo();assert.deepEqual(editor.doc,doc);
  projection.setHidden(new Set([other.id]));
  assert.deepEqual(projection.query(viewport).map(g=>g.id),[section.id,table.id]);
});

test("section overview swaps the header hit for the centered title at the displayed size",()=>{
  const group=projectSection(section),scene=[group],center=p(180,120);
  assert.equal(hitDetail(scene,center,0,1),undefined);
  assert.equal(hitDetail(scene,p(20,15),0,1)?.group.id,section.id);
  assert.equal(hitDetail(scene,center,0,.5)?.group.id,section.id);
  assert.equal(hitDetail(scene,p(20,15),0,.5),undefined);
  assert.equal(hitDetail(scene,p(20,220),0,.5),undefined);
  assert.equal(hitDetail(scene,p(0,180),0,.5)?.group.id,section.id);
  const tableGroup=buildScene({...empty,schemaVersion:6,order:[table.id],objects:{[table.id]:table}})[0];
  assert.equal(hitDetail([group,tableGroup],center,0,.5)?.group.id,table.id);

  for(const [width,height,compact] of [[220,160,true],[221,160,false],[220,161,false]] as const){
    const resized=projectSection({...section,width,height});
    assert.equal(Boolean(compactSection(resized,1)),compact);
  }
  const long=projectSection({...section,...SECTION_MIN,title:"审批流程与预算确认".repeat(8)});
  const label=compactSection(long,1)!;
  assert.equal(label.rows.length,2);
  assert(label.rows[1].endsWith("…"));
  assert.deepEqual(label.center,p(48,40));
  assert(label.width<SECTION_MIN.width&&label.size*1.15*label.rows.length<SECTION_MIN.height);
});
