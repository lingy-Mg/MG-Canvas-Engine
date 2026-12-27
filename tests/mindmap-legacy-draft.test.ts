import assert from "node:assert/strict";
import {test} from "node:test";
import type {MindMap,Topic} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {layoutMap} from "../features/mindmap-layout.ts";
import {recoverLegacyMatrixDraft} from "../features/mindmap-legacy-draft.ts";
import {matrixBands} from "../features/mindmap-table-data.ts";
import {finishTopicDraft,getMap,topicDraft,type TopicDraft} from "../features/mindmap.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {checkedHead} from "../platform/workspace-store.ts";
import {EditorSession} from "../session/editor.ts";

const topic=(id:string,childIds:string[]=[],extra?:Partial<Topic>):Topic=>({id,text:id,childIds,collapsed:false,...extra});
const original:MindMap={id:"map",kind:"mindmap",layout:"matrix",rootId:"root",origin:{x:0,y:0},topics:{
  root:topic("root",["a","b"]),a:topic("a",["one","two","three"]),b:topic("b"),
  one:topic("one"),two:topic("two"),three:topic("three"),
}};
const camera={zoom:1,offset:{x:0,y:0}};
const cell={kind:"matrix-cell",id:"draft",mapId:"map",rootId:"root",columnId:"b",rowSlot:2} as const;
const setup=(map:MindMap)=>new EditorSession({schemaVersion:1,id:"board",theme:"paper",objects:{map},order:["map"],assets:{}},camera);

test("a legacy draft in the third inferred row of an empty column keeps its address through recovery, undo and reopen",()=>{
  const editor=setup(original),before=editor.doc;
  const draft=checkedHead({version:1,camera,token:"saved",draft:{target:cell,value:"开支",start:0,end:2}}).draft!;
  assert(draft.target.kind==="matrix-cell");
  // A second recovery before confirming the edit must still use the saved slot.
  for(let i=0;i<2;i++){
    const plan:TopicDraft=recoverLegacyMatrixDraft(editor,draft.target)!;
    assert(plan.newTopic);
    assert.deepEqual(layoutMap(plan.map).find(row=>row.topic.id===cell.id)?.matrixAddress,{column:2,row:3});
    assert.equal(editor.doc,before);
    assert.equal(editor.history.past.length,0);
    assert.equal(original.topics.root.structureData,undefined);
    if(i)assert(finishTopicDraft(editor,plan,draft.value));
  }
  const map=getMap(editor,"map")!;
  assert.equal(map.topics.draft.text,"开支");
  assert.equal(map.topics.draft.structureData?.rowId,map.topics.root.structureData?.rows?.[2].id);
  assert.equal(matrixBands(map,"root").byTopic.get("draft"),2);
  for(const format of ["legacy","editable"] as const){
    const stored=encodeProject(editor.doc,new AssetVault(),undefined,format);
    assert.deepEqual(decodeProject(stored).document.objects.map,map);
  }
  assert.equal(editor.history.past.length,1);
  editor.undo();assert.equal(editor.doc,before);
});

test("renaming an inferred shared cell preserves its original row, data and folded column until confirmation",()=>{
  const title="运输\n费用";
  const map={...original,topics:{...original.topics,three:topic("three",[],{text:title}),
    b:topic("b",["draft"],{collapsed:true}),draft:topic("draft",[],{text:title,structureData:{cells:{owner:"小林"}}})}};
  const editor=setup(map),plan=recoverLegacyMatrixDraft(editor,cell)!;
  assert(!plan.newTopic);
  assert.equal(plan.map.topics.b.collapsed,false);
  assert.equal(getMap(editor,"map")!.topics.b.collapsed,true);
  assert(finishTopicDraft(editor,plan,"调整后费用"));
  const saved=getMap(editor,"map")!;
  assert.deepEqual(saved.topics.b.childIds,["draft"]);
  assert.equal(saved.topics.root.structureData?.rows?.[2].title,"运输 费用");
  assert.equal(saved.topics.draft.structureData?.rowId,saved.topics.three.structureData?.rowId);
  assert.equal(saved.topics.draft.structureData?.cells?.owner,"小林");
});

test("editing shared text pins inferred rows before the first rename in an old map or mixed branch",()=>{
  for(const nested of [false,true]){
    const map:MindMap={...original,layout:nested?"right":"matrix",rootId:nested?"outer":"root",topics:{
      ...(nested?{outer:topic("outer",["root"])}:{}),
      root:topic("root",["a","b"],nested?{branchStructure:{layout:"matrix"}}:{}),
      a:topic("a",["quality","budget"]),b:topic("b",["value"]),
      quality:topic("quality",[],{text:"性价比"}),budget:topic("budget",[],{text:"预算"}),value:topic("value",[],{text:"预算"}),
    }};
    const editor=setup(map),before=editor.doc,ref={mapId:"map",topicId:"value"};
    const plan=topicDraft(editor,ref)!;
    assert.equal(matrixBands(plan.map,"root").byTopic.get("value"),1);
    assert.equal(finishTopicDraft(editor,plan,"预算"),false);
    assert.equal(editor.doc,before);
    assert(finishTopicDraft(editor,plan,"100元"));
    const saved=getMap(editor,"map")!;
    assert.equal(saved.topics.root.structureData!.rows![1].title,"预算");
    assert.equal(saved.topics.value.structureData?.rowId,saved.topics.budget.structureData?.rowId);
    const reopened=decodeProject(encodeProject(editor.doc,new AssetVault(),undefined,"editable")).document.objects.map as MindMap;
    assert.equal(matrixBands(reopened,"root").byTopic.get("value"),1);
    assert.equal(reopened.topics.value.text,"100元");
    editor.undo();assert.equal(editor.doc,before);
  }
});

test("nested recovery preserves explicit row IDs and rejects stale, locked or unrelated targets",()=>{
  const rows=[{id:"budget",title:"预算"},{id:"spent",title:"开支"}];
  const map:MindMap={...original,layout:"tree",rootId:"outer",topics:{
    outer:topic("outer",["root"]),root:topic("root",["a","b"],{branchStructure:{layout:"matrix"},structureData:{rows}}),
    a:topic("a",["one"]),one:topic("one",[],{structureData:{rowId:"budget"}}),b:topic("b"),
  }};
  const editor=setup(map),target={...cell,rowSlot:1};
  const plan=recoverLegacyMatrixDraft(editor,target)!;
  assert.equal(plan.map.topics.draft.structureData?.rowId,"spent");
  assert.deepEqual(plan.map.topics.root.structureData?.rows,rows);
  assert.equal(plan.map.topics.outer,getMap(editor,"map")!.topics.outer);
  for(const change of [{rowSlot:2},{rowSlot:-1},{rowSlot:.5},{rootId:"outer"},{columnId:"one"},
    {id:"one"},{columnId:"a",rowSlot:0},{id:"one",columnId:"a",rowSlot:1}]){
    assert.equal(recoverLegacyMatrixDraft(editor,{...target,...change}),undefined);
  }
  assert.equal(recoverLegacyMatrixDraft(setup({...original,layout:"grid"}),cell),undefined);
  assert(editor.setLayerLocks(["map"],true));
  assert.equal(recoverLegacyMatrixDraft(editor,target),undefined);
  assert(editor.setLayerLocks(["map"],false));
  assert(editor.setLayerVisibility(["map"],false));
  assert.equal(recoverLegacyMatrixDraft(editor,target),undefined);
  assert.equal(editor.history.past.length,0);
});
