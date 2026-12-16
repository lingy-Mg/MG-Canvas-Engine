import {test} from "node:test";
import assert from "node:assert/strict";
import {EditorSession} from "../session/editor.ts";
import {AssetVault} from "../features/image-assets.ts";
import {GuestBoard,HostBoard,openSnapshot} from "../platform/shared-board.ts";
import {ShareStream,frames} from "../platform/share-stream.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {projectPointer,readPresence,sketch} from "../app/share-presence.ts";
import {screenToWorld} from "../core/geometry.ts";
import {connectFlow,createFlowNode,setFlowNodeLabel} from "../features/flow.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import {importStandalone,referencedAssetIds} from "../features/standalone.ts";
import {png} from "./fixtures/images.ts";
import type {BoardDocument} from "../core/document.ts";
import type {ProjectPackage} from "../platform/project.ts";

const origin={x:0,y:0};
const blank:BoardDocument={schemaVersion:1,id:"board-1",theme:"paper",order:[],objects:{},assets:{}};
const wire=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
function session(project:ProjectPackage={document:blank,assets:[]}){
  const editor=new EditorSession(project.document,{offset:origin,zoom:1});
  const vault=new AssetVault(project.assets);
  editor.listen(()=>vault.retain(referencedAssetIds(editor)));
  return {editor,vault:()=>vault};
}
function room(){
  const main=session(),host=new HostBoard(main);
  const a=createFlowNode(main.editor,"process",origin)!,b=createFlowNode(main.editor,"process",{x:234,y:567})!;
  host.local();
  const snapshot=wire(host.snapshot()),remote=session(openSnapshot(snapshot));
  const guest=new GuestBoard(remote,1,snapshot.seq);
  const same=()=>assert.deepEqual(wire(remote.editor.doc),wire(main.editor.doc));
  return {host,guest,main,remote,a,b,same};
}

test("an unrelated concurrent edit survives local undo and redo on both sides",()=>{
  const {host,guest,main,remote,a,b,same}=room();
  const view=remote.editor;
  view.select(a.id);view.camera={offset:{x:90,y:120},zoom:2};
  const generation=view.generation;
  setFlowNodeLabel(view,a.id,"成员");
  const first=wire(guest.local()!);
  setFlowNodeLabel(main.editor,b.id,"主持人");
  guest.receive(wire(host.local()!));
  const next=host.receive(1,first);
  assert.equal(next.kind,"commit");
  assert.deepEqual(guest.receive(wire(next)),{conflict:false,next:undefined});
  same();assert.equal(view.generation,generation);assert.equal(view.selection,a.id);assert.equal(view.camera.zoom,2);
  view.undo();
  assert.equal(view.doc.objects[a.id].label,a.label);
  assert.equal(view.doc.objects[b.id].label,"主持人");
  guest.receive(wire(host.receive(1,wire(guest.local()!))));same();
  view.redo();guest.receive(wire(host.receive(1,wire(guest.local()!))));same();
  main.editor.undo();
  assert.equal(main.editor.doc.objects[a.id].label,"成员");
  assert.equal(main.editor.doc.objects[b.id].label,b.label);
  guest.receive(wire(host.local()!));same();
});

test("concurrent appends merge, retain order, and remain independently undoable",()=>{
  const {host,guest,main,remote,same}=room();
  const first=createFlowNode(main.editor,"process",origin)!;
  const second=createFlowNode(remote.editor,"process",origin)!;
  const proposal=guest.local()!;
  assert.equal(proposal.delta.order,undefined);
  guest.receive(wire(host.local()!));
  guest.receive(wire(host.receive(1,wire(proposal))));same();
  assert.deepEqual(main.editor.doc.order.slice(-2),[first.id,second.id]);
  remote.editor.undo();
  assert.ok(remote.editor.doc.objects[first.id]);assert.ok(!remote.editor.doc.objects[second.id]);
  guest.receive(wire(host.receive(1,wire(guest.local()!))));same();
});

test("a long undo and redo chain keeps subsequent remote changes on every step",()=>{
  const {host,guest,main,remote,a,b,same}=room();
  const edit=()=>{guest.receive(wire(host.receive(1,wire(guest.local()!))));same();};
  for(let i=0;i<8;i++){setFlowNodeLabel(remote.editor,a.id,"本地"+i);edit();}
  for(let i=0;i<3;i++){
    setFlowNodeLabel(main.editor,b.id,"外部"+i);guest.receive(wire(host.local()!));same();
  }
  for(let i=6;i>=0;i--){
    remote.editor.undo();edit();
    assert.equal(remote.editor.doc.objects[a.id].label,"本地"+i);
    assert.equal(remote.editor.doc.objects[b.id].label,"外部2");
  }
  setFlowNodeLabel(main.editor,b.id,"继续修改");guest.receive(wire(host.local()!));
  for(let i=1;i<8;i++){
    remote.editor.redo();edit();
    assert.equal(remote.editor.doc.objects[a.id].label,"本地"+i);
    assert.equal(remote.editor.doc.objects[b.id].label,"继续修改");
  }
});

test("undo cannot orphan a connector created by someone else",()=>{
  const {host,guest,main,remote,b,same}=room();
  const added=createFlowNode(remote.editor,"process",{x:640,y:440})!;
  guest.receive(wire(host.receive(1,wire(guest.local()!))));
  const line=connectFlow(main.editor,{kind:"anchor",objectId:b.id,portId:"east"},
    {kind:"anchor",objectId:added.id,portId:"west"});
  assert.ok(line);guest.receive(wire(host.local()!));same();
  assert.equal(remote.editor.canUndo,false);
  remote.editor.undo();same();
});

test("a shared attachment survives saving and unrelated edits send no file contents",()=>{
  const {host,guest,main,remote,b,same}=room();
  const data=new TextEncoder().encode("附件原始数据");
  assert.ok(commitCanvasFiles(main.editor,main.vault(),[{name:"会议.txt",bytes:data}],origin,main.editor.generation));
  guest.receive(wire(host.local()!));same();
  setFlowNodeLabel(main.editor,b.id,"无附件改动");
  const next=host.local()!;
  assert.equal(next.kind,"commit");assert.deepEqual(Object.keys(next.files),[]);
  guest.receive(wire(next));same();
  const saved=decodeProject(encodeProject(remote.editor.doc,remote.vault()));
  assert.deepEqual(saved.assets[0].bytes,data);
});

test("same-object races report a conflict and preserve later independent edits",()=>{
  const {host,guest,main,remote,a,b,same}=room();
  setFlowNodeLabel(remote.editor,a.id,"旧版本");
  const pending=guest.local()!;
  setFlowNodeLabel(remote.editor,b.id,"后续输入");
  assert.equal(guest.local(),undefined);
  setFlowNodeLabel(main.editor,a.id,"先提交");
  guest.receive(wire(host.local()!));
  const rejected=host.receive(1,wire(pending));
  assert.equal(rejected.kind,"reject");
  const {next,conflict}=guest.receive(rejected);
  assert.ok(conflict&&next);assert.equal(next.delta.put.length,1);
  guest.receive(wire(host.receive(1,wire(next))));same();
  assert.equal(main.editor.doc.objects[b.id].label,"后续输入");
  assert.equal(main.editor.doc.objects[a.id].label,"先提交");
  assert.throws(()=>guest.receive({kind:"reject",seq:99}));
});

test("invalid references, duplicate IDs and broken resource bytes cannot partially publish",async()=>{
  const {host,guest,main,remote,a,same}=room();
  const original=main.editor.history;
  setFlowNodeLabel(remote.editor,a.id,"改名");
  const valid=guest.local()!;
  const corrupt={...valid,delta:{...valid.delta,put:[...valid.delta.put,{...a,id:"broken",assetId:"missing"}]}};
  assert.equal(host.receive(1,corrupt).kind,"reject");
  assert.equal(main.editor.history,original);
  assert.equal(host.receive(1,{...valid,delta:{...valid.delta,remove:[a.id]}}).kind,"reject");
  assert.equal(main.editor.history,original);
  guest.receive(wire(host.receive(1,wire(valid))));same();
  const vault=remote.vault(),editor=remote.editor;
  await importStandalone({editor,vault,expected:editor.generation,at:origin,
    read:async()=>Uint8Array.from(Buffer.from(png,"base64")),decode:async(_bytes,{width,height})=>({width,height,handle:0}),release:()=>{}});
  const image=guest.local()!;
  const id=image.delta.assets[0].id;
  const bad=wire(image);bad.files[id]="AAAA";
  assert.equal(host.receive(1,bad).kind,"reject");
  assert.deepEqual(main.vault().assetIds(),[]);
  guest.receive(wire(host.receive(1,wire(image))));same();
  const synced=openSnapshot(wire(host.snapshot()));
  assert.deepEqual(synced.assets[0].bytes,vault.get(id)!.bytes);
  const reopened=decodeProject(encodeProject(main.editor.doc,main.vault()));
  assert.deepEqual(reopened.assets[0].bytes,vault.get(id)!.bytes);
  editor.undo();guest.receive(wire(host.receive(1,wire(guest.local()!))));same();
  editor.redo();guest.receive(wire(host.receive(1,wire(guest.local()!))));same();
  assert.deepEqual(main.vault().get(id)!.bytes,vault.get(id)!.bytes);
});

test("wire framing preserves unicode and bounds pending pointer updates per person",async()=>{
  const payload={kind:"data",caption:"汉字😀".repeat(140000)};
  const calls:string[]=[];
  const stream=new ShareStream(async frame=>{calls.push(frame);},()=>assert.fail());
  const chunks=[...frames(JSON.stringify(payload))];assert.ok(chunks.length>1);
  for(const chunk of chunks)assert.ok(chunk.isWellFormed());
  assert.deepEqual(chunks.map(chunk=>stream.receive(chunk)).at(-1),payload);
  assert.throws(()=>stream.receive("!bad"));
  stream.send(payload);stream.send({kind:"move",x:1},0);stream.send({kind:"move",x:2},0);stream.send({kind:"move",x:3},1);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls.slice(-2).map(data=>stream.receive(data)?.x),[2,3]);
});

test("world-space pointers, selection boxes and ink previews follow the receiving camera",()=>{
  const at=screenToWorld({x:55,y:66},{offset:{x:35,y:6},zoom:2});
  const p=readPresence({at,action:"move",boxes:[{min:origin,max:at}],stroke:[origin,at]})!;
  const projected=projectPointer(2,p,{offset:{x:2,y:3},zoom:3});
  assert.deepEqual(projected.at,{x:32,y:93});
  assert.deepEqual(projected.boxes[0].max,projected.at);
  assert.deepEqual(projected.stroke[1],projected.at);
  assert.throws(()=>readPresence({...p,at:{x:Infinity,y:2}}));
  assert.throws(()=>readPresence({...p,stroke:Array(193).fill(origin)}));
  assert.equal(readPresence(null),null);
  const outline=sketch({at,samples:Array.from({length:900},(_,i)=>[i,0,1])});
  assert.equal(outline.length,192);assert.equal(outline.at(-1)?.x,909);
});
