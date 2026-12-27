import assert from "node:assert/strict";
import {test} from "node:test";
import type {BoardDocument,MindMap,Topic} from "../core/document.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard,pasteTopicClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {withTreeTableValue} from "../features/mindmap-table-data.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {buildScene} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";

const camera={zoom:1,offset:{x:0,y:0}},assets=new AssetVault();
const topic=(id:string,childIds:string[]=[],extra?:Partial<Topic>):Topic=>({id,text:id,collapsed:false,childIds,...extra});
function table(nested=false,prefix=""):MindMap{
  const owner=prefix+"who",state=prefix+"status";
  const columns=[{id:owner,title:"负责人"},{id:state,title:"进度"}];
  const topics:Record<string,Topic>={
    root:topic("root",["a","b"],{structureData:{columns},...(nested?{branchStructure:{layout:"tree-table"}}:{})}),
    a:topic("a",["detail"],{structureData:{cells:{[owner]:"小陈",[state]:"处理中"}}}),
    detail:topic("detail",[],{structureData:{cells:{[owner]:"小吴",[state]:"等确认"}}}),
    b:topic("b",[],{structureData:{cells:{[owner]:"其他同事"}}}),
  };
  if(nested)topics.head=topic("head",["root"]);
  return {id:prefix+"map",kind:"mindmap",layout:nested?"balanced":"tree-table",rootId:nested?"head":"root",
    origin:{x:20,y:60},topics};
}
function doc(map?:MindMap):BoardDocument{
  return {schemaVersion:1,id:"board",theme:"paper",objects:map?{[map.id]:map}:{},order:map?[map.id]:[],assets:{}};
}
function copy(map:MindMap,ids:string[]){
  const range=new Map([[map.id,new Set(ids)]]);
  return decodeClipboard(encodeClipboard(captureClipboard(doc(map),[map.id],assets,undefined,range)!))!;
}
function labels(map:MindMap){
  return buildScene(doc(map))[0].items.flatMap(item=>item.kind==="nodeLabel"?[item.text]:[]);
}
function reopen(map:MindMap){
  for(const format of ["legacy","editable"] as const){
    const saved=encodeProject(doc(map),assets,undefined,format);
    const result=decodeProject(saved).document.objects[map.id] as MindMap;
    assert.deepEqual(result,map);
    assert.deepEqual(labels(result),labels(map));
  }
}

test("partial legacy matrix copies drop inherited layout and row keys, while complete owners retain the row title",()=>{
  const rows=[{id:"cost",title:"预算"}];
  for(const nested of [false,true]){
    const map:MindMap={id:"old",kind:"mindmap",origin:{x:0,y:0},layout:nested?"logic":"matrix",
      rootId:nested?"main":"matrix",topics:{
        ...(nested?{main:topic("main",["matrix"])}:{}),
        matrix:topic("matrix",["phase"],{structureData:{rows},...(nested?{branchStructure:{layout:"matrix" as const}}:{})}),
        phase:topic("phase",["value"]),value:topic("value",[],{text:"100元",structureData:{rowId:"cost",cells:{note:"核对"}}}),
      }};
    for(const ids of [["value"],["phase","value"]]){
      const fragment=copy(map,ids),empty=new EditorSession(doc(),camera);
      assert(pasteClipboard(empty,assets,fragment));
      const pasted=empty.doc.objects[empty.doc.order[0]] as MindMap;
      assert.equal(pasted.layout,"right");
      const cell=Object.values(pasted.topics).find(t=>t.text==="100元")!;
      assert.deepEqual(cell.structureData,{cells:{note:"核对"}});
      reopen(pasted);
      const foreign=new EditorSession(doc(map),camera);
      const pastedRef=pasteTopicClipboard(foreign,fragment,{mapId:map.id,topicId:"phase"})!;
      const target=foreign.doc.objects.old as MindMap;
      assert.equal(target.topics[pastedRef.topicId].structureData?.rowId,undefined);
      assert.equal(target.topics.value.structureData?.rowId,"cost");
    }
    const whole=copy(map,["matrix","phase","value"]),empty=new EditorSession(doc(),camera);
    assert(pasteClipboard(empty,assets,whole));
    const preserved=empty.doc.objects[empty.doc.order[0]] as MindMap;
    assert.equal(preserved.layout,"matrix");
    assert.deepEqual(preserved.topics[preserved.rootId].structureData?.rows,rows);
    assert.equal(Object.values(preserved.topics).find(t=>t.text==="100元")?.structureData?.rowId,"cost");
    reopen(preserved);
  }
});

test("copies of a single tree-table leaf or a row with descendants keep the source columns on a new board and in a plain map",()=>{
  for(const nested of [false,true])for(const ids of [["detail"],["a","detail"]]){
    const source=table(nested),fragment=copy(source,ids);
    const empty=new EditorSession(doc(),camera);
    assert.ok(pasteClipboard(empty,assets,fragment));
    const plain:MindMap={...source,id:"plain",layout:"right",rootId:"host",topics:{host:topic("host")}};
    const editor=new EditorSession(doc(plain),camera);
    const ref=pasteTopicClipboard(editor,fragment,{mapId:plain.id,topicId:plain.rootId})!;
    const standalone=empty.doc.objects[empty.doc.order[0]] as MindMap,branch=editor.doc.objects.plain as MindMap;
    assert.equal(standalone.layout,"tree-table");
    assert.equal(branch.topics[ref.topicId].branchStructure?.layout,"tree-table");
    for(const map of [standalone,branch]){
      const rendered=labels(map);
      for(const text of ["负责人","进度","小吴","等确认"])assert.ok(rendered.includes(text),text);
      assert.equal(rendered.includes("小陈"),ids.length===2);
      assert.ok(!rendered.includes("其他同事"));
      reopen(map);
    }
    assert.equal(source.topics[ids[0]].structureData?.columns,undefined);
  }
});

test("pasting rows back into their owner keeps native cells, while matching titles in another table do not steal their values",()=>{
  for(const nested of [false,true])for(const ids of [["detail"],["a","detail"]]){
    const source=table(nested),fragment=copy(source,ids);
    for(const target of [source,table(false,"foreign")]){
      const editor=new EditorSession(doc(target),camera);
      const ref=pasteTopicClipboard(editor,fragment,{mapId:target.id,topicId:"root"})!;
      const map=editor.doc.objects[target.id] as MindMap,row=map.topics[ref.topicId];
      assert.equal(map.topics.root.childIds.at(-1),row.id);
      assert.deepEqual(row.structureData?.cells,source.topics[ids[0]].structureData?.cells);
      const same=target===source;
      assert.equal(row.branchStructure?.layout,same?undefined:"tree-table");
      assert.deepEqual(row.structureData?.columns,same?undefined:source.topics.root.structureData?.columns);
      const edited=withTreeTableValue(map,same?"root":row.id,row.id,"who","新负责人");
      assert.ok(labels(edited).includes("新负责人"));
      assert.equal(labels(edited).filter(text=>text==="进度").length,same?1:2);
      reopen(map);
    }
  }
});

test("a whole tree table pasted into itself owns new column keys and remains independently editable",()=>{
  const source=table(),fragment=copy(source,Object.keys(source.topics));
  const editor=new EditorSession(doc(source),camera);
  const ref=pasteTopicClipboard(editor,fragment,{mapId:source.id,topicId:"root"})!;
  const map=editor.doc.objects[source.id] as MindMap,root=map.topics[ref.topicId];
  assert.equal(root.branchStructure?.layout,"tree-table");
  const owner=root.structureData!.columns![0].id;
  assert.notEqual(owner,"who");
  const row=root.childIds[0];
  assert.equal(map.topics[row].structureData?.cells?.[owner],"小陈");
  const edited=withTreeTableValue(map,root.id,row,owner,"新负责人");
  assert.equal(edited.topics.a.structureData?.cells?.who,"小陈");
  assert.ok(labels(edited).includes("新负责人"));
  reopen(edited);
});
