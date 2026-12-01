import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {assertDocument} from "../core/document.ts";
import type {BoardDocument} from "../core/document.ts";
import {dispatch} from "../core/history.ts";
import {SECTION_MIN} from "../core/section.ts";
import {arrangeSelection} from "../features/arrange.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {deleteBoardSelection} from "../features/flow.ts";
import {AssetVault} from "../features/image-assets.ts";
import {placementBox} from "../features/placement.ts";
import {createSection,sectionAround,sectionContains,sectionContent,sectionHeaderHeight} from "../features/sections.ts";
import {createTable} from "../features/table.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {checkedHead} from "../platform/workspace-store.ts";
import {buildScene,hitDetail,hitTest,marqueeHit} from "../scene/board.ts";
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
  const copy=decodeClipboard(encodeClipboard(captureClipboard(editor.doc,[section.id],vault)!));
  assert.deepEqual(copy.document.order,[section.id]);assert.equal(copy.document.schemaVersion,7);
  const target=new EditorSession(empty,camera);
  assert(pasteClipboard(target,vault,copy!));
  const clone=target.doc.objects[target.selectedIds[0]];
  assert.deepEqual(clone,{...section,id:clone.id,at:p(18,18)});
  assert.notEqual(clone.id,section.id);
  assert(editor.moveSelection(p(12,9)));assert.deepEqual(editor.doc.objects[table.id],table);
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
    assert.deepEqual(marqueeHit(scene,viewport),[section.id,other.id,table.id]);
  }
  const editor=new EditorSession(doc,camera);editor.select(section.id);
  assert(arrangeSelection(editor,"forward"));
  assert.deepEqual(buildScene(editor.doc).map(g=>g.id),[other.id,section.id,table.id]);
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
