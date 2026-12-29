import assert from "node:assert/strict";
import test from "node:test";
import {defaultQuickFonts,replaceQuickFont,validQuickFonts} from "../app/font-presets.ts";
import {chosenFont} from "../app/default-font.ts";
import {inheritCreationFont} from "../app/creation-preferences.ts";
import {captureStyle} from "../features/creation-styles.ts";
import {demo} from "../app/demo.ts";
import {assertDocument,FILE_ASSET_MIME,isCard,validateDocument,type BoardDocument,type BoardObject,type MindMap} from "../core/document.ts";
import {isTextFamily} from "../core/text-style.ts";
import {createCalendar} from "../features/calendar.ts";
import {newCard} from "../features/card-content.ts";
import {newComponent,presets,type InsertKind} from "../features/components.ts";
import {createBoardGantt,createGantt} from "../features/gantt-chart.ts";
import {AssetVault} from "../features/image-assets.ts";
import {hasFont,mindFontTopics,planSelectionFont,selectionFamily} from "../features/object-font.ts";
import {createSection} from "../features/sections.ts";
import {createTable,formatCells} from "../features/table.ts";
import {encodeProject,decodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {nodeFont,standaloneFont,defaultFont,resolvedFont,setDefaultFont} from "../platform/text-metrics.ts";
import {buildScene} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";
import {inspectorGeometry,planInspectorGeometry} from "../session/inspector-geometry.ts";
import {movePatches} from "../session/transform.ts";

const at={x:50,y:30},local="local:测试字体 Extra Bold";
const all=new Map<string,ReadonlySet<string>>();
function roundTrip(doc:BoardDocument){
  for(const encoding of ["legacy","editable"] as const){
    const saved=encodeProject(doc,new AssetVault(),{encoding});
    const restored=decodeProject(saved).document;
    assert.deepEqual(structuredClone(restored),structuredClone(doc));
  }
}

test("the default follows the workspace across project formats, independent faces survive coincident defaults",async t=>{
  const previous=defaultFont();
  t.after(()=>setDefaultFont(previous));
  setDefaultFont("simhei");
  assert.match(nodeFont(14,400),/SimHei/);
  assert.equal(chosenFont("simhei"),"system");
  assert.equal(chosenFont("simsun"),"simsun");
  const controls=(Object.keys(presets) as InsertKind[]).map(kind=>newComponent(kind,"font-"+kind,at));
  const doc:BoardDocument={...demo,schemaVersion:9,order:controls.map(c=>c.id),objects:Object.fromEntries(controls.map(c=>[c.id,c]))};
  assert.equal(selectionFamily(doc,doc.order,all),"system");
  const ids=doc.order.slice(0,1);
  const changes=planSelectionFont(doc,ids,all,"simsun")!;
  const fixed={...doc,objects:{...doc.objects,...Object.fromEntries(changes)}};
  setDefaultFont("simsun");
  assert.equal(selectionFamily(fixed,doc.order,all),undefined);
  const restored=(await readProjectArchive(await encodeProjectArchive(fixed,new AssetVault()))).document;
  setDefaultFont(local);
  assert.equal(resolvedFont(selectionFamily(restored,ids,all)),"simsun");
  assert.equal(resolvedFont(selectionFamily(restored,doc.order.slice(1),all)),local);
  assert.equal(chosenFont(local),"system");
  const linked=planSelectionFont(restored,ids,all,chosenFont(local))!;
  assert.deepEqual(linked.get(ids[0]),doc.objects[ids[0]]);
  const sans=planSelectionFont(doc,ids,all,"system-sans")!;
  roundTrip({...doc,objects:{...doc.objects,...Object.fromEntries(sans)}});
  assert.match(standaloneFont(16,{fontFamily:"system-sans"}),/16px system-ui/);
  assert.match(standaloneFont(16),/测试字体/);
  roundTrip(fixed);
});

test("per-kind presets keep sizes and weights while new objects inherit their family",()=>{
  const card=newCard("sticky",at,"内容");
  const original={...captureStyle({...card,content:{...card.content,fontFamily:"simsun",fontWeight:700}}),
    table:{fontFamily:"kaiti",fontSize:24}} as const;
  const styles=inheritCreationFont(original);
  assert.equal(styles.sticky?.content.fontFamily,undefined);
  assert.equal(styles.sticky?.content.fontWeight,700);
  assert.equal(styles.table?.fontFamily,undefined);
  assert.equal(styles.table?.fontSize,24);
  assert.equal(original.sticky?.content.fontFamily,"simsun");
});

test("attachments have no font option and old attachment font overrides are discarded",()=>{
  const asset={id:"attachment-bytes",mime:FILE_ASSET_MIME,byteLength:1} as const;
  const attachment={id:"fontless-file",kind:"attachment" as const,at,width:272,height:54,rotation:0,assetId:asset.id,name:"notes.pdf"};
  const legacy={...attachment,fontFamily:"simsun"} as unknown as BoardObject;
  const doc:BoardDocument={...demo,order:[...demo.order,attachment.id],objects:{...demo.objects,[attachment.id]:legacy},assets:{...demo.assets,[asset.id]:asset}};
  assert.equal(hasFont(legacy),false);
  assert.equal(selectionFamily(doc,[attachment.id],all),undefined);
  assert.equal(planSelectionFont(doc,[attachment.id],all,"kaiti")?.size,0);
  const vault=new AssetVault([{meta:asset,bytes:new Uint8Array([0])}]);
  for(const encoding of ["legacy","editable"] as const){
    const restored=decodeProject(encodeProject(doc,vault,undefined,encoding)).document;
    const loaded=restored.objects[attachment.id];
    assert.equal(loaded.kind,"attachment");
    assert.equal("fontFamily" in loaded,false);
    const marks=buildScene(restored).find(group=>group.id===attachment.id)?.items.filter(item=>item.kind==="text")??[];
    assert.ok(marks.length>=2);
    assert.ok(marks.every(mark=>mark.kind!=="text"||mark.fontFamily===undefined));
  }
});

test("calculator cards and both Gantt sources stay out of font selection and mixed edits",()=>{
  const card=newCard("calculator",at,"1 + 2");
  const calculator={...card,content:{...card.content,fontFamily:"kaiti" as const}};
  const fixed=[calculator,createGantt(at),createBoardGantt(at)];
  const note=newCard("sticky",at,"说明"),items=[...fixed,note],ids=fixed.map(item=>item.id);
  const doc:BoardDocument={...demo,schemaVersion:13,order:items.map(item=>item.id),
    objects:Object.fromEntries(items.map(item=>[item.id,item]))};
  for(const item of fixed)assert.equal(hasFont(item),false,item.id);
  assert.equal(selectionFamily(doc,ids,all),undefined);
  assert.equal(planSelectionFont(doc,ids,all,"simhei")!.size,0);
  assert.equal(selectionFamily(doc,doc.order,all),"system");
  const changes=planSelectionFont(doc,doc.order,all,"simhei")!;
  assert.deepEqual([...changes.keys()],[note.id]);
  const e=new EditorSession(doc,{zoom:1,offset:{x:0,y:0}});
  assert.ok(e.commitEdit({label:"修改字体",patches:movePatches(changes)},e.generation));
  assert.equal(selectionFamily(e.doc,e.doc.order,all),"simhei");
  for(const item of fixed)assert.deepEqual(e.doc.objects[item.id],item);
  assertDocument(e.doc);
  roundTrip(e.doc);
  e.undo();assert.deepEqual(e.doc,doc);
});

test("font shortcuts are personal, unique and reorder without mutating the defaults",()=>{
  const custom=replaceQuickFont(defaultQuickFonts,2,local);
  assert.ok(validQuickFonts(custom));
  assert.deepEqual(replaceQuickFont(custom,0,local),[local,"simsun","simhei","yahei"]);
  assert.deepEqual(custom,["simhei","simsun",local,"yahei"]);
  assert.deepEqual(defaultQuickFonts,["simhei","simsun","kaiti","yahei"]);
  const builtin=replaceQuickFont(custom,2,"arial");
  assert.deepEqual(replaceQuickFont(builtin,1,"local:Arial"),["simhei","local:Arial","simsun","yahei"]);
  for(const damaged of [null,[],["arial","local:ARIAL","simsun","kaiti"],
      ["simhei","simsun","kaiti","local:bad;name"],[1,"simsun","kaiti","yahei"]]){
    assert.equal(validQuickFonts(damaged),false);
  }
});

test("mixed selection changes all text surfaces together, including literal stickies and table overrides",async()=>{
  const note=newCard("sticky",at,"# 标题 **原文**"),doc=newCard("markdown",at,"# 标题");
  const table=formatCells(createTable(at),undefined,{fontFamily:"georgia"});
  const extra=[note,doc,table,createSection({at,width:260,height:180}),createCalendar(at)];
  const before:BoardDocument={...demo,schemaVersion:11,order:[...demo.order,...extra.map(o=>o.id)],
    objects:{...demo.objects,...Object.fromEntries(extra.map(o=>[o.id,o]))}};
  const e=new EditorSession(before,{zoom:1,offset:{x:0,y:0}}),ids=before.order;
  assert.equal(selectionFamily(before,ids,all),undefined);
  const changes=planSelectionFont(before,ids,all,local)!;
  assert.equal(changes.size,ids.length);
  assert.ok(e.commitEdit({label:"修改字体",patches:movePatches(changes)},e.generation));
  assert.equal(selectionFamily(e.doc,ids,all),local);
  assert.equal(planSelectionFont(e.doc,ids,all,local)!.size,0);
  const sticky=e.doc.objects[note.id];
  assert.ok(isCard(sticky)&&sticky.content.kind==="sticky"&&sticky.label===note.label);
  assertDocument(e.doc);
  const scene=buildScene(e.doc);
  for(const group of scene)for(const mark of group.items){
    if(mark.kind==="nodeLabel"||mark.kind==="text"&&mark.text!=="+")assert.equal(mark.fontFamily,local,group.id);
    if(mark.kind==="cardText")assert.ok(mark.layout.glyphs.some(g=>g.font.includes("测试字体")));
  }
  roundTrip(e.doc);
  const archive=await encodeProjectArchive(e.doc,new AssetVault());
  const restored=await readProjectArchive(archive);
  assert.equal(selectionFamily(restored.document,ids,all),local);
  e.undo();assert.deepEqual(e.doc,before);
  e.redo();assert.equal(selectionFamily(e.doc,ids,all),local);
});

test("one topic has an independent font, resetting it removes the override, both old and editable projects reopen",()=>{
  const map=demo.objects["mind-room"] as MindMap,ids=[map.id],topics=new Map([[map.id,new Set(["child-a"])]]);
  const updated=planSelectionFont(demo,ids,topics,"kaiti")!.get(map.id) as MindMap;
  const doc={...demo,objects:{...demo.objects,[map.id]:updated}};
  assert.equal(updated.topics["child-a"].appearance?.fontFamily,"kaiti");
  assert.equal(updated.topics["child-b"],map.topics["child-b"]);
  assert.equal(selectionFamily(doc,ids,topics),"kaiti");
  assert.equal(selectionFamily(doc,ids,all),undefined);
  roundTrip(doc);
  assert.deepEqual(planSelectionFont(doc,ids,topics,"system")!.get(map.id),map);
  assert.equal(planSelectionFont(demo,ids,new Map([[map.id,new Set(["missing"])]]),local),undefined);
});

test("mind font scopes read and update the same topics through nested folds",()=>{
  const base=demo.objects["mind-room"] as MindMap,ids=[base.id];
  const map:MindMap={...base,topics:{...base.topics,
    "child-a":{...base.topics["child-a"],childIds:["nested"],collapsed:true},
    nested:{id:"nested",text:"二级",childIds:["deep"],collapsed:true},
    deep:{id:"deep",text:"三级",childIds:[],collapsed:false,appearance:{fill:"#abcdef",fontFamily:"kaiti"}},
  }};
  const doc={...demo,objects:{...demo.objects,[map.id]:map}};
  const single=mindFontTopics(map,"child-a","topic"),branch=mindFontTopics(map,"child-a","branch");
  const whole=mindFontTopics(map,"child-a","map");
  assert.equal(selectionFamily(doc,ids,single),"system");
  assert.equal(selectionFamily(doc,ids,branch),undefined);
  const updated=planSelectionFont(doc,ids,branch,"simhei")!.get(map.id) as MindMap;
  const styled={...doc,objects:{...doc.objects,[map.id]:updated}};
  assert.equal(updated.topics["child-a"].collapsed,true);
  assert.equal(updated.topics.nested.collapsed,true);
  assert.equal(updated.topics["child-a"].appearance?.fontFamily,"simhei");
  assert.equal(updated.topics.nested.appearance?.fontFamily,"simhei");
  assert.deepEqual(updated.topics.deep.appearance,{fill:"#abcdef",fontFamily:"simhei"});
  assert.equal(updated.topics["child-b"],map.topics["child-b"]);
  assert.equal(updated.topics[map.rootId],map.topics[map.rootId]);
  assert.equal(selectionFamily(styled,ids,branch),"simhei");
  assert.equal(selectionFamily(styled,ids,whole),undefined);
  assert.equal(planSelectionFont(styled,ids,branch,"simhei")!.size,0);
  roundTrip(styled);
  const unified=planSelectionFont(styled,ids,whole,"simsun")!.get(map.id) as MindMap;
  for(const topic of Object.values(unified.topics))assert.equal(topic.appearance?.fontFamily,"simsun");
  assert.deepEqual(planSelectionFont(styled,ids,mindFontTopics(updated,map.rootId,"branch"),"simsun")!.get(map.id),unified);
});

test("every control retains bindings, supports font, position and dimensions, and round-trips",()=>{
  const controls=(Object.keys(presets) as InsertKind[]).map(kind=>newComponent(kind,"test-"+kind,at));
  const doc:BoardDocument={...demo,schemaVersion:9,order:controls.map(c=>c.id),objects:Object.fromEntries(controls.map(c=>[c.id,c]))};
  const changes=planSelectionFont(doc,doc.order,all,"simhei")!;
  const styled={...doc,objects:Object.fromEntries(changes)};
  for(const control of controls){
    const id=control.id,frame=inspectorGeometry(styled,[id])!;
    assert.equal(frame.width,control.width);
    assert.equal(frame.height,control.height);
    assert.equal(changes.get(id)?.interaction,control.interaction);
    assert.equal(selectionFamily(styled,[id],all),"simhei");
    for(const axis of ["width","height","x","y"] as const){
      const result=planInspectorGeometry(styled,[id],axis,frame[axis]!+8)!;
      assert.equal(inspectorGeometry({...styled,objects:{...styled.objects,[id]:result.get(id)!}},[id])?.[axis],frame[axis]!+8);
    }
  }
  roundTrip(styled);
});

test("font names are single families, never arbitrary font declarations",()=>{
  assert.match(standaloneFont(18,{fontFamily:local}),/18px "测试字体 Extra Bold", system-ui/);
  assert.match(nodeFont(15,500,"kaiti"),/KaiTi/);
  for(const bad of ["unknown","local:","local:@SimSun","local:a; color:red",'local:a"b',"local:a\\b","local: a","local:x\ny","local:"+"x".repeat(129)]){
    assert.equal(isTextFamily(bad),false);
    for(const id of ["flow-source","flow-arrow","mind-heading"]){
      assert.ok(validateDocument({...demo,objects:{...demo.objects,[id]:{...demo.objects[id],fontFamily:bad}}}).length);
    }
  }
});
