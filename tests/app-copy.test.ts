import assert from "node:assert/strict";
import {test} from "node:test";
import {readFile} from "node:fs/promises";
import {assertDocument,type BoardDocument,type BoardObject} from "../core/document.ts";
import {createHistory,dispatch,undo,redo} from "../core/history.ts";
import type {Interaction} from "../core/interactions.ts";
import {independentInteraction} from "../features/app-members.ts";
import {legacyIds,upgradeLegacyPrograms} from "../features/legacy-programs.ts";
import {captureClipboard,decodeClipboard,duplicateClipboardSelection,encodeClipboard,pasteClipboard,
  prepareClipboardCut,prepareDragCopies,selectionDocument} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {lookup} from "../features/interaction-edits.ts";
import {compileComponentScript} from "../features/interaction-modules.ts";
import {contextFor} from "../features/interaction-programs.ts";
import {prepareTimeline} from "../features/interaction-animation.ts";
import {readProjectInput} from "../platform/project-archive.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession,type DragSetup} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

const camera={zoom:1,offset:{x:0,y:0}},vault=new AssetVault();
const empty:BoardDocument={schemaVersion:1,theme:"paper",objects:{},order:[],assets:{},id:"empty"};
const control=(id:string,script:string,fields:Partial<Interaction>={}):BoardObject=>({
  ...mixed.objects["shape-start"],id,interaction:{kind:"button",version:2,command:"script",script,...fields}
});
const objects={
  helper:control("helper",'app() use library("price") state count=50 action bump(n){set count=count+n}'),
  master:control("master",'app() use helper state count=0 on press{bump(param.step)} frame.text(out,total(count))',
    {parameters:{step:1,unit:"元"},aliases:{helper:{id:"helper"},out:{id:"priceA"}}}),
  priceA:{...mixed.objects.note,id:"priceA"},
  copy:control("copy","instance(appSource)",{parameters:{step:3},aliases:{appSource:{id:"master"},out:{id:"priceB"}}}),
  priceB:{...mixed.objects.note,id:"priceB"},
  note:mixed.objects.note
};
const legacy:BoardDocument={...empty,schemaVersion:10,objects,order:Object.keys(objects),
  scriptLibrary:{price:"fn total(n)=n*8",unused:"fn unused()=0"}};
function run(doc:BoardDocument,id:string){
  const c=doc.objects[id].interaction!,get=lookup(doc);
  const program=compileComponentScript(c,contextFor(c,get),get);
  return prepareTimeline(doc,c,program,key=>!!get(key));
}
function checkCopy(e:EditorSession){
  const [owner,out]=e.selectedIds;
  const c=e.doc.objects[owner].interaction!;
  assert.equal(c.definition,undefined);
  assert.doesNotMatch(c.script!,/instance|use helper/);
  assert.deepEqual(c.aliases,{out:{id:out}});
  const active=run(e.doc,owner);
  active.dispatch("press");
  const text=active.sample(0).objects.get(out);
  assert.ok(text?.kind==="text"&&text.text==="24");
}

test("a single legacy instance copies its own members and code without the provider's data or state",()=>{
  assertDocument(legacy);
  const snapshot=encodeProject(legacy,vault);
  const packet=decodeClipboard(encodeClipboard(captureClipboard(legacy,["copy","note"],vault)!))!;
  assert.deepEqual(packet.document.order,["copy","priceB","note"]);
  const c=packet.document.objects.copy.interaction!;
  assert.deepEqual(c.parameters,{step:3,unit:"元"});
  assert.match(c.script!,/action bump/);
  assert.doesNotMatch(c.script!,/count=50/);
  assert.deepEqual(packet.document.scriptLibrary,{price:"fn total(n)=n*8"});
  for(const before of [empty,legacy,{...empty,scriptLibrary:{price:"fn total(n)=999"}}]){
    const e=new EditorSession(before,camera);
    assert.ok(pasteClipboard(e,vault,packet));
    checkCopy(e);
    assert.equal(e.doc.objects[e.selectedIds[0]].interaction?.script?.includes("use library"),before===legacy);
    assert.deepEqual(e.doc.scriptLibrary,before.scriptLibrary);
    assert.equal(e.history.past.length,1);
    e.undo();assert.deepEqual(e.doc,before);
  }
  assert.equal(encodeProject(legacy,vault),snapshot);
});

test("Ctrl+D, drag-copy and cut detach definitions; cut removes only what was selected",()=>{
  const counter=control("copy","app() state n=0 on press {set n=n+3} frame.text(out,n*8)",{aliases:{out:{id:"priceB"}}});
  const members:BoardDocument={...empty,schemaVersion:10,objects:{copy:counter,priceB:objects.priceB},order:["copy","priceB"]};
  const doc:BoardDocument={...members,objects:{...members.objects,copy:{...counter,interaction:{...counter.interaction!,definition:"计价"}}},
    componentDefinitions:{计价:{owner:"copy",members}}};
  assertDocument(doc);
  const panel=new SceneProjection(doc),area={min:{x:-500,y:-500},max:{x:1000,y:1000}};
  const e=new EditorSession(doc,camera,(ids,cam,copy):DragSetup|undefined=>{
    if(!copy)return panel.prepareDrag(ids,area,cam.zoom);
    const copies=prepareDragCopies(e,ids,vault);
    return copies&&panel.prepareCopyDrag(copies,area,cam.zoom);
  });
  e.listen(changes=>{if(changes)panel.update(e.doc,changes);});
  e.select("copy");
  assert.ok(duplicateClipboardSelection(e,vault));checkCopy(e);
  assert.equal(e.doc.objects.copy.interaction?.definition,"计价");
  const reopened=decodeProject(encodeProject(e.doc,vault)).document;
  assert.equal(reopened.objects[e.selectedIds[0]].interaction?.definition,undefined);
  e.undo();e.select("copy");e.down(1,"mouse",{x:0,y:0},"copy",false,false,"copy");
  e.move(1,{x:230,y:0});assert.equal(e.preview?.ids.length,2);
  e.up(1,{x:230,y:0});checkCopy(e);
  e.undo();e.select("copy");
  const cut=prepareClipboardCut(e,vault)!;
  assert.deepEqual(cut.fragment.document.order,["copy","priceB"]);
  assert.ok(cut.remove());
  assert.deepEqual(e.doc.order,["priceB"]);
  assert.ok(e.doc.componentDefinitions?.计价);
  assert.ok(pasteClipboard(e,vault,cut.fragment));checkCopy(e);
  e.undo();e.undo();assert.deepEqual(e.doc,doc);
});

test("hidden inputs and missing code fail before copying, old packets never bind to same IDs in the destination",()=>{
  for(const hidden of ["master","priceB","helper"])
    assert.throws(()=>captureClipboard(legacy,["copy"],vault,new Set([hidden])),/隐藏/);
  const e=new EditorSession(legacy,camera);
  const lost=selectionDocument(legacy,["copy","priceB"])!;
  assert.throws(()=>pasteClipboard(e,vault,{document:lost,assets:[]}),/共享来源/);
  const missing={...legacy,scriptLibrary:{other:"fn other()=0"}};
  assert.throws(()=>captureClipboard(missing,["master"],vault),/代码库/);
  assert.equal(e.history.past.length,0);
  assert.deepEqual(e.doc,legacy);
});

test("real legacy flight probe selected alone still runs after pasting on an empty board",async()=>{
  const file=await readFile(new URL("../docs/fixtures/Launch-Modules.mgcanvas",import.meta.url));
  const {document,assets}=await readProjectInput(file);
  const copy=captureClipboard(document,["probeB"],new AssetVault(assets))!;
  assert.equal(copy.document.order.length,6);
  assert.equal(copy.document.objects.probe,undefined);
  assert.deepEqual(copy.document.objects.probeB.interaction,independentInteraction(document,"probeB",()=>true));
  const e=new EditorSession(empty,camera);
  assert.ok(pasteClipboard(e,vault,decodeClipboard(encodeClipboard(copy))!));
  const owner=e.selectedIds.find(id=>e.doc.objects[id].interaction?.script)!;
  const app=run(e.doc,owner);app.dispatch("press");assert.equal(app.state.cursor,10);
});

test("explicit migration resolves a copy before its provider, keeps local amounts and preserves explicit library links",()=>{
  const board={...legacy,order:[...legacy.order].reverse()};
  const history=createHistory(board),before=history.doc;
  const ids=legacyIds(before);
  assert.deepEqual(ids,["copy","master"]);ids.length=0;
  const patches=upgradeLegacyPrograms(before,()=>true);
  assert.equal(patches.length,2);
  assert.equal(before.objects.copy.interaction?.script,"instance(appSource)");
  const after=dispatch(history,{label:"升级旧脚本",patches}).state;
  assert.deepEqual(legacyIds(after.doc),[]);
  assert.deepEqual(upgradeLegacyPrograms(after.doc,()=>true),[]);
  assert.equal(after.past.length,1);
  const independent=dispatch(after,{label:"删除旧提供按钮",patches:[
    {op:"removeObject",id:"helper"},{op:"removeObject",id:"master"}]}).state.doc;
  const reopened=decodeProject(encodeProject(independent,vault)).document;
  assert.equal(reopened.objects.copy.interaction?.parameters?.unit,"元");
  assert.match(reopened.objects.copy.interaction!.script!,/use library\("price"\)/);
  const copy=run(reopened,"copy");
  copy.dispatch("press");assert.equal(copy.state.count,3);
  const original=undo(after).state;
  assert.equal(original.doc,before);assert.deepEqual(redo(original).state.doc,after.doc);
});

test("legacy migration rejects a blocked member, missing source, invalid code or stale input as one unit",()=>{
  for(const id of ["helper","master","copy","priceB"])
    assert.throws(()=>upgradeLegacyPrograms(legacy,key=>key!==id),/隐藏|不可用|锁定/);
  const locked={...legacy,schemaVersion:8 as const,layerLocks:{baseVersion:10 as const,ids:["helper"]}};
  assert.throws(()=>upgradeLegacyPrograms(locked,()=>true),/锁定/);
  for(const copy of [
    control("copy","instance(base)",{aliases:{base:{id:"notHere",lost:true}}}),
    control("copy","instance(appSource)",{aliases:{appSource:{id:"master"},out:{id:"priceB",lost:true}}}),
    control("copy","instance(unclosed"),
    control("copy","app() use helper state n=1/0",{aliases:{helper:{id:"helper"}}})
  ]){
    const corrupt={...legacy,objects:{...objects,copy}};
    const snapshot=JSON.stringify(corrupt);
    assert.deepEqual(legacyIds(corrupt),["master","copy"]);
    assert.throws(()=>upgradeLegacyPrograms(corrupt,()=>true),/copy/);
    assert.equal(JSON.stringify(corrupt),snapshot);
  }
});

test("legacy flight migration preserves time samples and independent state and leaves current projects alone",async()=>{
  const file=await readFile(new URL("../docs/fixtures/Launch-Modules.mgcanvas",import.meta.url));
  const {document}=await readProjectInput(file);
  const changes=upgradeLegacyPrograms(document,()=>true);
  assert.equal(changes.length,2);
  const next=dispatch(createHistory(document),{label:"升级旧脚本",patches:changes}).state.doc;
  const a=run(document,"run"),b=run(next,"run");
  for(const instance of [a,b])instance.dispatch("press");
  for(const time of [0,8,19,35,48])assert.deepEqual(a.sample(time),b.sample(time));
  assert.equal(legacyIds(next).length,0);
  const modern=await readFile(new URL("../docs/fixtures/Polaris-08.mgcanvas",import.meta.url));
  const doc=(await readProjectInput(modern)).document;
  assert.deepEqual(upgradeLegacyPrograms(doc,()=>false),[]);
});
