import assert from "node:assert/strict";
import {test} from "node:test";
import type {BoardDocument,Id,MindMap,Topic} from "../core/document.ts";
import {localToWorld} from "../core/geometry.ts";
import {center} from "../core/similarity.ts";
import {openTreeTableEdit} from "../app/tree-table-edit.ts";
import type {TextOverlay} from "../app/text-editor.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteTopicClipboard,prepareClipboardCut} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {commitMindTableChange,getMap,initialMindMap,planTopicPaste,selectedTopicTrees,withBranchLayout,withMindLayout,withoutSelectedTopics} from "../features/mindmap.ts";
import {layoutMap} from "../features/mindmap-layout.ts";
import {changeTreeTableColumn,withTreeTableValue} from "../features/mindmap-table-data.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {checkedHead} from "../platform/workspace-store.ts";
import {buildScene,hitDetail} from "../scene/board.ts";
import {hitTreeTable,treeTableTarget} from "../scene/tree-table-picks.ts";
import {EditorSession} from "../session/editor.ts";

const topic=(id:Id,text=id,childIds:Id[]=[]):Topic=>({id,text,childIds,collapsed:false});
const sample:MindMap={
  id:"map",kind:"mindmap",layout:"balanced",rootId:"root",origin:{x:21,y:53},branchColors:[2,1,0],topics:{
    root:topic("root","方案",["a","b","c"]),
    a:topic("a","甲",["a1","a2","a3"]),a1:topic("a1","成本",["detail"]),detail:topic("detail"),a2:topic("a2","周期"),a3:topic("a3","影响"),
    b:topic("b","乙",["b1","b2","b3"]),b1:topic("b1","影响"),b2:topic("b2","周期"),b3:topic("b3","成本"),
    c:topic("c","丙"),
  },
};
const camera={zoom:1,offset:{x:0,y:0}};
function doc(map:MindMap):BoardDocument{
  return {id:"board",schemaVersion:1,theme:"paper",order:[map.id],objects:{[map.id]:map},assets:{}};
}
function roundTrip(map:MindMap){
  for(const format of ["legacy","editable"] as const){
    const file=encodeProject(doc(map),new AssetVault(),undefined,format);
    assert.deepEqual(decodeProject(file).document.objects[map.id],map);
  }
}

function treeTable(){
  let table=withBranchLayout(sample,"a","tree-table")!;
  table=changeTreeTableColumn(changeTreeTableColumn(table,"a","add"),"a","add");
  const [owner,comment]=table.topics.a.structureData!.columns!;
  table=changeTreeTableColumn(table,"a","rename",owner.id,"负责人");
  table=changeTreeTableColumn(table,"a","rename",comment.id,"备注");
  table=withTreeTableValue(table,"a","a1",comment.id,"第一行\n"+("中英混排 WWW 👩‍💻 ").repeat(14));
  return {table,owner:owner.id,comment:comment.id};
}

test("the first data column is editable on a root-only table and survives layout switches",()=>{
  const map=withMindLayout(initialMindMap({x:0,y:0},"single","root"),"tree-table")!;
  let withColumn=changeTreeTableColumn(map,map.rootId,"add");
  const columnId=withColumn.topics.root.structureData!.columns![0].id;
  const scene=buildScene(doc(withColumn));
  for(const header of [true,false]){
    const cell=treeTableTarget(withColumn,{mapId:map.id,rootId:"root",topicId:"root",columnId,header})!;
    const at=center(cell.box);
    assert.deepEqual(hitTreeTable(scene,at,hitDetail(scene,at,0)),cell);
  }
  withColumn=withTreeTableValue(withColumn,map.rootId,map.rootId,columnId,"原始值");
  assert.deepEqual(withMindLayout(withMindLayout(withColumn,"org")!,"tree-table"),withColumn);
  roundTrip(withColumn);
});

test("cut rows paste as plain rows in their original tree table without changing its headings",()=>{
  const {table,owner,comment}=treeTable(),editor=new EditorSession(doc(table),camera);
  editor.select(table.id);
  const previous=editor.doc,cut=prepareClipboardCut(editor,new AssetVault(),()=>({mapId:table.id,topicId:"a1"}))!;
  assert(cut.remove());
  const afterCut=editor.doc;
  assert(!getMap(editor,table.id)!.topics.a1);
  const pasted=pasteTopicClipboard(editor,decodeClipboard(cut.payload)!,{mapId:table.id,topicId:"a"})!;
  const next=getMap(editor,table.id)!,row=next.topics[pasted.topicId];
  assert.equal(row.branchStructure,undefined);
  assert.equal(row.structureData!.columns,undefined);
  assert.equal(row.structureData!.cells![comment],table.topics.a1.structureData!.cells![comment]);
  assert.deepEqual(next.topics.a.structureData,table.topics.a.structureData);
  assert.notEqual(withTreeTableValue(next,"a",row.id,owner,"人选"),next);
  editor.undo();assert.strictEqual(editor.doc,afterCut);
  editor.undo();assert.strictEqual(editor.doc,previous);
});

test("disconnected cut rows reuse their original tree table across separate clipboard fragments",()=>{
  const {table,owner}=treeTable(),map=withTreeTableValue(table,"a","a2",owner,"小李");
  const range=new Set(["a1","a2"]),remaining=withoutSelectedTopics(map,range)!;
  const fragment=captureClipboard(doc(map),[map.id],new AssetVault(),undefined,new Map([[map.id,range]]))!;
  const payload=decodeClipboard(encodeClipboard(fragment))!;
  assert.equal(payload.document.order.length,2);
  const editor=new EditorSession(doc(remaining),camera);
  assert(pasteTopicClipboard(editor,payload,{mapId:map.id,topicId:"a"}));
  const next=getMap(editor,map.id)!;
  const pasted=next.topics.a.childIds.slice(-2).map(id=>next.topics[id]);
  assert(pasted.every(row=>!row.branchStructure&&!row.structureData?.columns));
  assert.equal(pasted[1].structureData!.cells![owner],"小李");
  roundTrip(next);
});

test("a deleted destination column cannot hide a copied row when pasting back",()=>{
  const {table,comment}=treeTable(),withoutColumn=changeTreeTableColumn(table,"a","remove",comment);
  const fragment=captureClipboard(doc(table),[table.id],new AssetVault(),undefined,new Map([[table.id,new Set(["a1"])]]))!;
  const editor=new EditorSession(doc(withoutColumn),camera);
  const pasted=pasteTopicClipboard(editor,fragment,{mapId:table.id,topicId:"a"})!;
  const next=getMap(editor,table.id)!,row=next.topics[pasted.topicId];
  assert.equal(row.branchStructure!.layout,"tree-table");
  assert.equal(row.structureData!.cells![comment],table.topics.a1.structureData!.cells![comment]);
  assert(treeTableTarget(next,{mapId:next.id,rootId:row.id,topicId:row.id,columnId:comment,header:false}));
  roundTrip(next);
});

test("pasting a nested tree table isolates duplicate column keys and preserves values in collapsed descendants",()=>{
  const {table,owner,comment}=treeTable();
  const source=withTreeTableValue(table,"a","detail",owner,"孙明");
  const tree=selectedTopicTrees(source,id=>["a","a1","detail"].includes(id))[0];
  assert.equal(tree.layout,"tree-table");
  const data=captureClipboard(doc(source),[source.id],new AssetVault(),undefined,new Map([[source.id,new Set(["a","a1","detail"])]]))!;
  const restored=decodeClipboard(encodeClipboard(data))!.document.objects[source.id] as MindMap;
  assert.equal(restored.layout,"tree-table");
  assert.equal(restored.topics.detail.structureData!.cells![owner],"孙明");
  assert(layoutMap(restored)[0].treeTableLayout);
  const folded={...tree,topics:{...tree.topics,a1:{...tree.topics.a1,collapsed:true}}};
  const pasted=planTopicPaste(table,"a",[folded])!;
  const next=pasted.map,root=next.topics[pasted.topicId],first=next.topics[root.childIds[0]];
  const [copiedOwner,copiedComment]=root.structureData!.columns!;
  assert.notEqual(copiedOwner.id,owner);assert.notEqual(copiedComment.id,comment);
  assert.equal(first.structureData!.cells![copiedComment.id],source.topics.a1.structureData!.cells![comment]);
  assert.equal(next.topics[first.childIds[0]].structureData!.cells![copiedOwner.id],"孙明");
  assert.equal(root.branchStructure!.layout,"tree-table");
  const outer=withTreeTableValue(next,"a",root.id,owner,"吴敏");
  const removed=changeTreeTableColumn(outer,"a","remove",owner);
  assert.equal(removed.topics[root.id].structureData!.cells?.[owner],undefined);
  assert.equal(removed.topics[first.childIds[0]].structureData!.cells![copiedOwner.id],"孙明");
  roundTrip(removed);
});

test("tree table headers, empty cells and multiline rows use the visible bounds in transformed nested scopes",()=>{
  const {table,owner,comment}=treeTable();
  const map={...table,scale:1.25,boardTransform:{rotation:Math.PI/3,scale:1.4},topics:{...table.topics,a1:{...table.topics.a1,collapsed:true}}};
  const scene=buildScene(doc(map));
  const header=treeTableTarget(map,{mapId:map.id,rootId:"a",topicId:"a",columnId:owner,header:true})!;
  assert.equal(header.box.rotation,map.boardTransform.rotation);
  assert.equal(header.fontSize,13*map.scale*map.boardTransform.scale);
  const root=treeTableTarget(map,header,2)!,body=treeTableTarget(map,root,3)!;
  assert.equal(root.topicId,"a");assert(!root.header);
  assert.equal(body.topicId,"a1");assert.equal(body.columnId,comment);
  assert(body.box.height>root.box.height);
  const after=treeTableTarget(map,body,1)!;
  assert.equal(after.topicId,"a2");assert.equal(after.columnId,owner);
  assert.deepEqual(treeTableTarget(map,after,-1),body);
  assert.equal(treeTableTarget(map,header,-1),undefined);
  assert.equal(treeTableTarget(map,{...body,topicId:"detail"}),undefined);
  for(const expected of [header,root,body,after]){
    for(const at of [center(expected.box),localToWorld({x:1,y:1},expected.box),localToWorld({x:expected.box.width-1,y:expected.box.height-1},expected.box)]){
      assert.deepEqual(hitTreeTable(scene,at,hitDetail(scene,at,0)),expected);
    }
  }
  const p=center(body.box),cover={kind:"shape" as const,id:"cover",shape:"rect" as const,cornerRadius:0,
    at:{x:p.x-20,y:p.y-20},width:40,height:40,rotation:0,fill:"#ffffff",stroke:"#111111",label:""};
  const covered=buildScene({...doc(map),objects:{map,cover},order:["map","cover"]});
  assert.equal(hitTreeTable(covered,p,hitDetail(covered,p,0)),undefined);
});

test("tree table column keys belong to their own subtree and do not erase a nested table on deletion",()=>{
  const {table,owner}=treeTable();
  assert.strictEqual(withTreeTableValue(table,"a","b",owner,"wrong scope"),table);
  assert.strictEqual(withTreeTableValue(table,"a","missing",owner,"x"),table);
  const nested={...table,topics:{...table.topics,a1:{...table.topics.a1,structureData:{
    columns:[{id:owner,title:"独立列"}],cells:{[owner]:"保留"}}}}};
  const edited=withTreeTableValue(nested,"a1","detail",owner,"子项");
  assert.strictEqual(withTreeTableValue(edited,"a","detail",owner,"outside"),edited);
  const removed=changeTreeTableColumn(edited,"a","remove",owner);
  assert.equal(removed.topics.a1.structureData!.cells![owner],"保留");
  assert.equal(removed.topics.detail.structureData!.cells![owner],"子项");
  roundTrip(removed);
});

test("inline tree table edits reflow before Tab, preserve drafts, reject stale and locked edits and undo once",()=>{
  const {table,owner,comment}=treeTable(),editor=new EditorSession(doc(table),camera);
  const current=()=>getMap(editor,table.id)!;
  let opened:Parameters<TextOverlay["show"]>,invalid=0;
  const overlay={active:false,show(...args:Parameters<TextOverlay["show"]>){opened=args;}} as TextOverlay;
  const host={focus(){},restore(){},refresh(){},reveal(){},invalid(){invalid++;}};
  const target=treeTableTarget(table,{mapId:table.id,rootId:"a",topicId:"a",columnId:owner,header:false})!;
  const start=()=>openTreeTableEdit(editor,overlay,target,host);
  const initial=editor.doc;
  assert(start());
  const saved={target:opened![4],value:"甲",start:1,end:1};
  assert.equal(checkedHead({version:1,token:"sample",camera,draft:saved}).draft?.target.kind,"tree-cell");
  opened![1]();assert.strictEqual(editor.doc,initial);
  assert(start());
  const finish=opened![1],node=opened![2];
  assert(node?.kind==="cell");
  finish("王明\r\n李珊");node.next!(1);
  assert.equal(current().topics.a.structureData?.cells?.[owner],"王明\n李珊");
  assert.equal(opened![0].at.x,treeTableTarget(current(),{...target,columnId:comment})!.box.at.x);
  opened![1]("");
  editor.undo();assert.strictEqual(editor.doc,initial);
  assert(start());
  assert(editor.setLayerLocks([table.id],true));
  opened![1]("过期内容");assert.strictEqual(editor.doc,initial);
  assert(!start());assert(editor.setLayerLocks([table.id],false));
  assert(start());
  assert(commitMindTableChange(editor,changeTreeTableColumn(current(),"a","right",owner),"移动列"));
  opened![1]("过期内容");
  assert.equal(current().topics.a.structureData?.cells,undefined);
  const header=treeTableTarget(current(),{...target,header:true})!;
  assert(openTreeTableEdit(editor,overlay,header,host));
  opened![1]("   ");assert.equal(invalid,1);
  assert(openTreeTableEdit(editor,overlay,header,host));
  opened![1]("跟进\n负责人");
  assert.equal(current().topics.a.structureData!.columns![1].title,"跟进 负责人");
  roundTrip(current());
});
