import assert from "node:assert/strict";
import test from "node:test";
import {assertDocument,type BoardDocument,type BoardObject} from "../core/document.ts";
import {createHistory,dispatch,undo,redo,type History,type Patch} from "../core/history.ts";
import {applyRevision,revisionBetween} from "../core/revision.ts";
import {newComponent} from "../features/components.ts";
import {renameScriptObject,scriptObjects} from "../features/script-objects.ts";
import {AssetVault} from "../features/image-assets.ts";
import {createTable} from "../features/table.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

const shape=mixed.objects["shape-start"];
const note=(id:string,label:string)=>({...shape,id,label,content:{kind:"sticky" as const,fontSize:16}});
const map=mixed.objects["map-a"];
const button=newComponent("button","button",{x:120,y:50});
const base:BoardDocument={id:"board",theme:"paper",schemaVersion:1,assets:{},objects:{},order:[]};
function board(...items:BoardObject[]):BoardDocument{
  return {...base,schemaVersion:9,objects:Object.fromEntries([button,...items].map(o=>[o.id,o])),order:[button.id,...items.map(o=>o.id)]};
}
function edit(h:History,...patches:Patch[]){
  const {state,changeSet}=dispatch(h,{patches,label:"测试"});
  assertDocument(state.doc);
  const delta=revisionBetween(h.doc,state.doc,changeSet);
  // Revisions can use null-prototype dictionaries. Compare the wire data.
  assert.deepEqual(structuredClone(applyRevision(h.doc,structuredClone(delta))),structuredClone(state.doc));
  return state;
}

test("script IDs count kinds separately, map roots and topics resolve, and same titles require an ID",()=>{
  const doc=board(note("n","签收清单\n详细内容"),{...shape,id:"doc",content:{kind:"markdown",fontSize:16},label:"# 需求\n正文"},
    map,shape,{...button,id:"button-b"},newComponent("switch","toggle",{x:12,y:10}));
  const index=scriptObjects(doc);
  for(const [id,label,ref] of [
    ["脑图01","会议室系统",{id:"map-a",topicId:"root-a"}],["主题01","预约",{id:"map-a",topicId:"child-a"}],
    ["便签01","签收清单",{id:"n"}],["文档01","需求",{id:"doc"}],["流程图01","提交预约",{id:"shape-start"}],
    ["开关01","开关",{id:"toggle"}]
  ] as const){
    assert.deepEqual(index.resolve(id),ref);assert.deepEqual(index.resolve(label),ref);
    assert.equal(index.identify(ref)?.id,id);
  }
  assert.equal(index.identify({id:"map-a"})?.id,"脑图01");
  assert.deepEqual(index.resolve("按钮02"),{id:"button-b"});
  assert.throws(()=>index.resolve("按钮"),/同名.*ID/);
  assert.throws(()=>index.resolve("不存在"),/未找到/);
  assert.equal(index.identify({id:"map-a",topicId:"deleted"}),undefined);
  assert.equal(index.identify({id:"n",lost:true}),undefined);
});

test("program IDs survive layer order, title edits, removal, subtree order, undo, redo and all project encodings",async()=>{
  const initial=createHistory(board(note("a","标题"),note("b","同事"),map));
  const sorted=edit(initial,{op:"setOrder",ids:[...initial.doc.order].reverse()});
  const nextMap={...map,topics:{...map.topics,"root-a":{...map.topics["root-a"],childIds:["child-b","child-a"]}}};
  const changed=edit(sorted,{op:"putObject",value:note("b","新内容")},{op:"putObject",value:nextMap});
  assert.equal(scriptObjects(changed.doc).identify({id:"b"})?.name,"新内容");
  const removed=edit(changed,{op:"removeObject",id:"a"});
  assert.throws(()=>scriptObjects(removed.doc).resolve("便签01"),/未找到/);
  const vault=new AssetVault();
  const saved=(await readProjectInput(await encodeProjectArchive(removed.doc,vault))).document;
  for(const doc of [saved,...(["legacy","editable"] as const).map(encoding=>decodeProject(encodeProject(removed.doc,vault,{encoding})).document)]){
    const restored=createHistory(doc),added=edit(restored,{op:"putObject",value:note("a","新便签")});
    const index=scriptObjects(added.doc);
    assert.deepEqual(index.resolve("便签03"),{id:"a"});
    assert.deepEqual(index.resolve("便签02"),{id:"b"});
    assert.deepEqual(index.resolve("主题01"),{id:"map-a",topicId:"child-a"});
    assert.throws(()=>index.resolve("便签01"),/未找到/);
    assert.equal(undo(added).state.doc,restored.doc);
    assert.equal(redo(undo(added).state).state.doc,added.doc);
  }
  assert.equal(undo(sorted).state.doc,initial.doc);
});

test("program names are undoable metadata, independent of content and subject to layer locks",()=>{
  const e=new EditorSession(board(map,note("n","正文")),{zoom:1,offset:{x:0,y:0}});
  const ref={id:map.id,topicId:"child-b"},before=e.doc;
  const rename=(name:string)=>e.commitEdit(renameScriptObject(e.doc,ref,name),e.generation);
  assert(rename("验收任务"));
  assert.equal(e.doc.objects,before.objects);
  assert.deepEqual(scriptObjects(e.doc).resolve("验收任务"),ref);
  assert.deepEqual(scriptObjects(e.doc).identify(ref)?.customName,"验收任务");
  assert.equal(scriptObjects(e.doc),scriptObjects(e.doc));
  assert(!rename("验收任务"));
  assert.throws(()=>rename("按钮02"),/保留/);
  assert.throws(()=>rename("预\n约"),/换行/);
  assert(rename(""));
  assert.deepEqual(scriptObjects(e.doc).resolve("门禁"),ref);
  e.undo();assert.deepEqual(scriptObjects(e.doc).resolve("验收任务"),ref);
  assert(e.commitEdit({label:"锁定",patches:[{op:"setLocks",ids:[map.id]}]},e.generation));
  assert(!rename("不应写入"));
  assert.deepEqual(scriptObjects(e.doc).resolve("验收任务"),ref);
});

test("oversized grids use one script entry and edits preserve the number table and untouched rows",()=>{
  const cells=Array.from({length:100},()=>Array.from({length:100},()=>({text:""})));
  cells[0][0].text="收货";
  const grid={...createTable({x:60,y:50}),id:"table",cells};
  const initial=createHistory(board(grid));
  const {state:h,changeSet}=dispatch(initial,renameScriptObject(initial.doc,{id:"table"},"库存"));
  const delta=revisionBetween(initial.doc,h.doc,changeSet);
  assert.equal(delta.put.length,0);
  assert.deepEqual(applyRevision(initial.doc,structuredClone(delta)).scriptObjects,h.doc.scriptObjects);
  const t=h.doc.objects.table;
  assert(t.kind==="table");
  const copy=[...t.cells];
  copy[89]=[...copy[89].slice(0,99),{text:"1"}];
  const next=dispatch(h,{label:"编辑单元格",patches:[{op:"putObject",value:{...t,cells:copy}}]}).state;
  assert.equal(next.doc.scriptObjects,h.doc.scriptObjects);
  assert.equal(scriptObjects(next.doc).list.length,2);
  assert.equal(scriptObjects(next.doc).identify({id:"table",row:89,col:99})?.id,"表格01");
  const nextTable=next.doc.objects.table;
  assert(nextTable.kind==="table");assert.equal(nextTable.cells[0],t.cells[0]);
});

test("invalid script metadata cannot be loaded, legacy artwork is unaffected",()=>{
  const legacy=createHistory(mixed);
  assert(!("scriptObjects" in edit(legacy,{op:"setOrder",ids:[...mixed.order].reverse()}).doc));
  const initial=createHistory(board(note("a","甲"),note("b","乙")));
  const doc=edit(initial,{op:"setOrder",ids:["a","b","button"]}).doc;
  const book=doc.scriptObjects!;
  for(const bad of [null,{...book,last:{}},{...book,ids:{...book.ids,b:"便签01"}},{...book,names:{z:"悬空"}},
    {...book,ids:{...book.ids,a:"按钮02"}},{...book,extra:1}]){
    assert.throws(()=>assertDocument({...doc,scriptObjects:bad}),/编程对象/);
  }
});

test("numbered cards survive deletion of the last calculator, reopen and further edits",async()=>{
  const memo=note("memo","保留的便签");
  const calculator={...shape,id:"calc",label:"2 + 3",content:{kind:"calculator" as const,fontSize:16}};
  const start=createHistory({...base,order:[memo.id],objects:{memo}});
  const numbered=edit(start,{op:"setScriptName",key:"memo",name:"说明"});
  const added=edit(numbered,{op:"putObject",value:calculator});
  assert.equal(added.doc.scriptObjects!.ids.calc,"计算卡片01");
  const removed=edit(added,{op:"removeObject",id:"calc"});
  assert.equal(removed.doc.scriptObjects!.last["计算卡片"],1);
  assert.equal(undo(removed).state.doc,added.doc);
  assert.equal(redo(undo(removed).state).state.doc,removed.doc);
  const vault=new AssetVault();
  for(const {doc} of [added,removed]){
    for(const bytes of [await encodeProjectArchive(doc,vault),encodeProject(doc,vault),encodeProject(doc,vault,{},"editable")]){
      const reopened=(await readProjectInput(bytes)).document;
      assert.deepEqual(structuredClone(reopened),structuredClone(doc));
      const next=edit(createHistory(reopened),{op:"putObject",value:{...calculator,id:"calc2"}});
      assert.equal(next.doc.scriptObjects!.ids.calc2,"计算卡片02");
    }
  }
});

test("v1 packed cards are identified after unpacking, retaining legacy names and rejecting wrong IDs",()=>{
  const memo=note("memo","旧版");
  const wire=JSON.parse(encodeProject({...base,order:["memo"],objects:{memo}},new AssetVault()));
  assert.match(wire.document.objects.memo.stroke,/^mgcanvas:card-style/);
  wire.document.scriptObjects={last:{便签:1},ids:{memo:"便签01"},names:{memo:"计算卡片01"}};
  const doc=decodeProject(JSON.stringify(wire)).document;
  assert.deepEqual(doc.objects.memo,memo);
  assert.throws(()=>renameScriptObject(doc,{id:"memo"},"计算卡片02"),/保留/);
  const next=edit(createHistory(doc),{op:"putObject",value:{...shape,id:"calc",content:{kind:"calculator",fontSize:16}}});
  assert.deepEqual(scriptObjects(next.doc).resolve("计算卡片01"),{id:"memo"});
  assert.equal(next.doc.scriptObjects!.ids.calc,"计算卡片02");
  wire.document.scriptObjects={last:{流程图:1},ids:{memo:"流程图01"}};
  assert.throws(()=>decodeProject(JSON.stringify(wire)),/编程对象/);
});
