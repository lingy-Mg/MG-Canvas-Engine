import {test} from "node:test";
import assert from "node:assert/strict";
import {expectObject} from "./fixtures/board-object.ts";
import {readFileSync} from "node:fs";
import {transactionFor,lookup} from "../features/interaction-edits.ts";
import {watchRules} from "../features/interaction-rules.ts";
import {bindCell} from "../core/binding-keys.ts";
import {EditorSession} from "../session/editor.ts";
import {AssetVault} from "../features/image-assets.ts";
import {compactChange,GuestBoard,HostBoard,openSnapshot,probeChange,readShareAccess} from "../platform/shared-board.ts";
import type {Ack,Proposal} from "../platform/shared-board.ts";
import {EditInbox,ShareStream,frames} from "../platform/share-stream.ts";
import {decodeProject,encodeProject,MAX_PROJECT_CHARS} from "../platform/project.ts";
import {decodePointers,encodePointer,memberLabel,PointerTrack,projectPointer,readPresence,sketch} from "../app/share-presence.ts";
import {centered,linkViews,readMembers,readViews,shareVersion,sight,validSight,versionWarning} from "../app/share-views.ts";
import {shareName,shareNameLimit} from "../app/share-name.ts";
import {invitationLink,webAddresses} from "../app/share-invitation.ts";
import {SharedPreferences} from "../app/shared-preferences.ts";
import {webGuestBlocked,webGuestMenu} from "../app/web-guest.ts";
import {webToken} from "../app/web-sharing.ts";
import type {ShareView} from "../app/desktop-sharing.ts";
import {largeBoard} from "./fixtures/large-board.ts";
import {screenToWorld} from "../core/geometry.ts";
import {connectFlow,createFlowNode,setFlowNodeLabel} from "../features/flow.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import {importStandalone,referencedAssetIds} from "../features/standalone.ts";
import {png} from "./fixtures/images.ts";
import type {BoardDocument} from "../core/document.ts";
import type {ProjectPackage} from "../platform/project.ts";

const origin={x:0,y:0};
test("web and app invitations stay distinct through port changes and manual edits",()=>{
  const token=Buffer.alloc(32,255).toString("base64url");
  assert.deepEqual(webToken(token),new Uint8Array(32).fill(255));
  for(const invalid of [token+"=",token.slice(1),token.slice(0,-1)+"_",token+"#"])assert.equal(webToken(invalid),undefined);
  const state:ShareView={mode:"host",people:[],info:{localOnly:false,ips:["fe80::1","10.0.0.2","2001:db8::5"],
    port:45871,link:"mgcanvas://native",webToken:token}};
  assert.deepEqual(webAddresses(state),["10.0.0.2:45871","[2001:db8::5]:45871"]);
  assert.equal(invitationLink(state,true),"http://10.0.0.2:45871/join#"+token);
  state.webAddress="[2001:db8::5]:45871";
  assert.equal(invitationLink(state,true),"http://[2001:db8::5]:45871/join#"+token);
  assert.equal(invitationLink(state),"mgcanvas://native");
  state.webAddress=undefined;
  state.mapping={state:"active",protocol:"PCP",link:"mgcanvas://mapped",external:{ip:"198.51.100.1",port:53008}};
  assert.equal(invitationLink(state,true),"http://198.51.100.1:53008/join#"+token);
  assert.equal(invitationLink(state),"mgcanvas://mapped");
  state.mapping={state:"stopping"};
  assert(!invitationLink(state,true)&&!invitationLink(state));
  state.mapping={state:"off"};
  state.manual={address:"relay.example:6000"};
  assert(!invitationLink(state,true)&&!invitationLink(state));
  state.manual.applied={link:"mgcanvas://relay",forward:{address:state.manual.address,port:6000}};
  assert.equal(invitationLink(state,true),"http://relay.example:6000/join#"+token);
  assert.equal(invitationLink(state),"mgcanvas://relay");
  const idle:ShareView={mode:"idle",people:[]};
  assert(!invitationLink(idle,true)&&!invitationLink(idle));
});

const blank:BoardDocument={schemaVersion:1,id:"board-1",theme:"paper",order:[],objects:{},assets:{}};
const wire=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
function session(project:ProjectPackage={document:blank,assets:[]}){
  const editor=new EditorSession(project.document,{offset:origin,zoom:1});
  const vault=new AssetVault(project.assets);
  editor.listen(()=>vault.retain(referencedAssetIds(editor)));
  return {editor,vault:()=>vault};
}
function room(realtime=false){
  const main=session(),host=new HostBoard(main);
  const a=createFlowNode(main.editor,"process",origin)!,b=createFlowNode(main.editor,"process",{x:234,y:567})!;
  host.local();
  const snapshot=wire(host.snapshot()),remote=session(openSnapshot(snapshot));
  const guest=new GuestBoard(remote,1,snapshot.seq,realtime);
  const same=()=>assert.deepEqual(wire(remote.editor.doc),wire(main.editor.doc));
  return {host,guest,main,remote,a,b,same};
}

test("an accepted large photo reaches existing and new members without changing their import preferences",()=>{
  const {main,host,guest,remote,same}=room();
  main.vault().allowLargeAssets();
  const bytes=new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="6500" height="4000"/>');
  const image={mime:"image/svg+xml" as const,pixelWidth:6500,pixelHeight:4000};
  assert(commitCanvasFiles(main.editor,main.vault(),[{name:"large.svg",bytes,image}],origin,main.editor.generation));
  guest.receive(wire(host.local()!));same();
  assert(!remote.vault().largeAssets);
  const reopened=openSnapshot(wire(host.snapshot()));
  assert.deepEqual(reopened.assets[0].bytes,bytes);
});

test("shared linked boards reject stale reads, keep an uninterrupted local chain and never re-run incoming effects",()=>{
  const {main,host,a:{id:a},b:{id:b}}=room();
  const control={...main.editor.doc.objects[a],interaction:{kind:"button" as const,version:1 as const,
    command:"script" as const,script:'content.set(target, "结果")',target:{id:b}}};
  assert(main.editor.commitEdit({label:"控件",patches:[{op:"putObject",value:control}]},main.editor.generation));
  host.local();const snapshot=wire(host.snapshot()),remote=session(openSnapshot(snapshot));
  const guest=new GuestBoard(remote,1,snapshot.seq,true);
  const write=(e:EditorSession,id:string,label:string)=>assert(e.commitEdit({label:"写入",patches:[
    {op:"putObject",value:{...expectObject(e.doc.objects[id],"shape"),label}}]},e.generation));
  write(remote.editor,b,"用旧值计算");
  const stale=guest.local()!;
  write(main.editor,a,"已改规则来源");const update=host.local()!;
  guest.receive(wire(update));
  const reject=host.receive(1,wire(stale),true);
  assert.equal(reject.kind,"reject");assert(guest.receive(reject).conflict);
  assert.deepEqual(wire(remote.editor.doc),wire(main.editor.doc));
  main.editor.prepareInteraction=()=>{throw new Error("不得在接收端重放");};
  write(remote.editor,b,"第一次");const first=guest.local()!;
  write(remote.editor,b,"第二次");const second=guest.local()!;
  guest.receive(accept(host,first));guest.receive(accept(host,second));
  assert.deepEqual(wire(remote.editor.doc),wire(main.editor.doc));
});
function accept(host:HostBoard,edit:Proposal):Ack{
  const result=host.receive(1,wire(edit),true);
  assert.equal(result.kind,"commit");
  return {kind:"ack",seq:result.seq,ticket:edit.ticket!};
}

test("read-only starts at the host, applies to legacy and modern edits and never locks the original",()=>{
  const main=session(),host=new HostBoard(main,true);
  const a=createFlowNode(main.editor,"process",origin)!;
  host.local();
  const snapshot=wire(host.snapshot()),history=main.editor.history;
  assert.deepEqual(readShareAccess(wire(host.access)),{readOnly:true,revision:0});
  assert.equal(readShareAccess(undefined),undefined);
  for(const invalid of [null,{}, {readOnly:1,revision:0},{readOnly:false,revision:-1}])
    assert.throws(()=>readShareAccess(invalid));
  for(const realtime of [false,true]){
    const other=session(openSnapshot(snapshot)),guest=new GuestBoard(other,1,snapshot.seq,realtime);
    assert(setFlowNodeLabel(other.editor,a.id,"不允许的写入"));
    const edit=guest.local()!;
    assert.equal(host.receive(1,wire(edit),realtime).kind,"reject");
    assert.equal(host.receive(1,{...wire(edit),accessRevision:0},realtime).kind,"reject");
    assert.equal(main.editor.history,history);
    assert.deepEqual(wire(host.snapshot()),snapshot);
  }
  const remote=session(openSnapshot(snapshot)),guest=new GuestBoard(remote,2,snapshot.seq,true,host.access);
  remote.editor.setReadOnly(true);
  assert(setFlowNodeLabel(main.editor,a.id,"仅发起人更新"));
  guest.receive(wire(host.local()!));
  assert.deepEqual(wire(remote.editor.doc),wire(main.editor.doc));
  assert.equal(guest.local(),undefined);
  assert.equal(main.editor.readOnly,false);
  assert.equal(remote.editor.doc.layerLocks,undefined);
});

test("switching permissions discards pending edits, keeps accepted changes and ignores late rejections",()=>{
  for(const realtime of [false,true]){
    const {main,remote,host,a,b,same}=room(realtime);
    const guest=new GuestBoard(remote,1,host.snapshot().seq,realtime,wire(host.access));
    const {editor}=remote;
    assert(setFlowNodeLabel(editor,a.id,"切换前已确认"));
    const first=guest.local()!;
    assert.equal(first.accessRevision,0);
    const accepted=realtime?accept(host,first):host.receive(1,wire(first));
    assert.equal(accepted.kind,realtime?"ack":"commit");
    guest.receive(wire(accepted));
    assert(setFlowNodeLabel(editor,a.id,"尚在传输"));
    const pending=guest.local()!;
    assert(setFlowNodeLabel(editor,b.id,"尚未发送"));
    assert(setFlowNodeLabel(main.editor,b.id,"主持人优先"));
    const update=host.local()!;
    host.setReadOnly(true);
    editor.setReadOnly(true);
    guest.receive(wire(update));
    const denied=host.receive(1,wire(pending),realtime);
    assert.equal(denied.kind,"reject");
    guest.setAccess(wire(host.access));
    assert(!guest.waiting);
    same();
    host.setReadOnly(false);
    // Simulate an edit queued for image decoding until after the unlock.
    assert.equal(host.receive(1,wire(pending),realtime).kind,"reject");
    guest.setAccess(wire(host.access));
    editor.setReadOnly(false);
    assert.equal(guest.local(),undefined);
    assert(setFlowNodeLabel(editor,a.id,"恢复读写"));
    const next=guest.local()!;
    assert.equal(next.accessRevision,2);
    assert(!guest.receive(wire(denied)).conflict);
    assert(guest.waiting);
    guest.receive(realtime?accept(host,next):wire(host.receive(1,wire(next))));
    assert(!guest.waiting);same();
  }
});

test("viewing blocks history, new objects and prepared edits, cancels drags and still allows navigation",()=>{
  const {remote:{editor},a}=room();
  assert(setFlowNodeLabel(editor,a.id,"可撤销"));
  assert(setFlowNodeLabel(editor,a.id,"可重做"));
  editor.undo();
  assert(editor.canUndo&&editor.canRedo);
  const {history,generation}=editor;
  const tx={label:"更新",patches:[{op:"putObject" as const,value:{...editor.doc.objects[a.id],label:"禁止写入"}}]};
  const planned=editor.prepareConfirmation(tx);
  editor.select(a.id);
  editor.down(1,"mouse",origin,a.id,false);
  editor.move(1,{x:40,y:30});
  assert(editor.preview);
  editor.setReadOnly(true);
  assert(!editor.preview&&!editor.busy&&!editor.canUndo&&!editor.canRedo);
  editor.undo();editor.redo();
  assert.equal(editor.permitsEdit(tx),false);
  assert.equal(editor.commitEdit(tx,generation),false);
  assert.equal(editor.commitBatchEdit(tx,generation,()=>assert.fail("must not stage assets")),"conflict");
  assert(!createFlowNode(editor,"process",origin));
  assert(!editor.setBoardLocks([a.id],true));
  const before=editor.camera;
  editor.down(2,"mouse",origin,a.id,false);
  editor.move(2,{x:40,y:30});
  editor.up(2,{x:40,y:30});
  assert.notDeepEqual(editor.camera,before);
  assert.equal(editor.history,history);
  editor.setReadOnly(false);
  assert.throws(()=>planned.commit());
  assert(editor.canUndo&&editor.canRedo);
  assert(editor.commitEdit(tx,generation));
  editor.setReadOnly(true);
  editor.open(blank,true);
  assert(!editor.readOnly);
});

test("saved locks sync to guests, stop a stale translation, and unlock by undo without leaking temporary locks",()=>{
  const {main,remote,host,guest,a,b,same}=room(true);
  remote.editor.select(a.id);assert(remote.editor.moveSelection({x:17,y:0}));
  const stale=guest.local()!;
  main.editor.setLayerLocks([b.id],true);assert(main.editor.setBoardLocks([a.id],true));
  const saved=host.local()!;assert.equal(saved.kind,"commit");
  guest.receive(wire(saved));
  const reject=host.receive(1,wire(stale),true);
  assert.equal(reject.kind,"reject");guest.receive(reject);same();
  assert(remote.editor.isLocked(a.id));assert(!remote.editor.isLocked(b.id));
  assert(!remote.editor.moveSelection({x:-8,y:0}));
  main.editor.undo();guest.receive(wire(host.local()!));same();assert(!remote.editor.isLocked(a.id));
  assert(remote.editor.moveSelection({x:10,y:2}));
});

test("a bounded WAN pipeline publishes consecutive edits without waiting for each round trip",()=>{
  const {host,guest,main,remote,a,same}=room(true);
  const proposals:Proposal[]=[];
  for(let i=1;i<=9;i++){
    setFlowNodeLabel(remote.editor,a.id,"第"+i+"次");
    const edit=guest.local();
    if(edit)proposals.push(edit);
  }
  assert.equal(proposals.length,6);
  assert.deepEqual(proposals.map(p=>p.after),[undefined,1,2,3,4,5]);
  const history=remote.editor.history;
  const replies=proposals.map(p=>accept(host,p));
  assert.equal(expectObject(main.editor.doc.objects[a.id],"shape").label,"第6次");
  assert.throws(()=>guest.receive(replies[1]));
  const last=guest.receive(replies[0]).next!;
  assert.equal(last.after,6);
  replies.push(accept(host,last));
  for(const ack of replies.slice(1))assert.deepEqual(guest.receive(ack),{conflict:false,next:undefined});
  assert.equal(guest.waiting,false);
  assert.equal(remote.editor.history,history);
  assert.equal(expectObject(main.editor.doc.objects[a.id],"shape").label,"第9次");
  same();
  remote.editor.undo();guest.receive(accept(host,guest.local()!));same();
  assert.equal(expectObject(main.editor.doc.objects[a.id],"shape").label,"第8次");
});

test("other authors can interleave a chain, and a broken dependency cannot overwrite a conflict",()=>{
  const {host,guest,main,remote,a,b,same}=room(true);
  setFlowNodeLabel(remote.editor,a.id,"已接受");
  const first=guest.local()!;
  setFlowNodeLabel(remote.editor,a.id,"竞争");
  const second=guest.local()!;
  setFlowNodeLabel(remote.editor,a.id,"依赖");
  const third=guest.local()!;
  setFlowNodeLabel(remote.editor,b.id,"独立");
  const independent=guest.local()!;
  const accepted=accept(host,first);
  setFlowNodeLabel(main.editor,a.id,"主持人抢先");
  const newer=host.local()!;
  const rejected=[second,third,independent].map(p=>host.receive(1,wire(p),true));
  assert.deepEqual(rejected.map(d=>d.kind),["reject","reject","reject"]);
  guest.receive(accepted);
  guest.receive(wire(newer));
  guest.receive(rejected[0]);guest.receive(rejected[1]);
  const {conflict,next}=guest.receive(rejected[2]);
  assert.equal(conflict,true);
  assert.deepEqual(next!.delta.put.map(row=>row.id),[b.id]);
  assert.equal(next!.after,undefined);
  guest.receive(accept(host,next!));same();
  assert.equal(expectObject(main.editor.doc.objects[a.id],"shape").label,"主持人抢先");
  assert.equal(expectObject(main.editor.doc.objects[b.id],"shape").label,"独立");
});

test("foreign edits during flight are integrated before the next unsent edit, including appends and undo",()=>{
  const {host,guest,main,remote,a,b,same}=room(true);
  const added=createFlowNode(remote.editor,"process",{x:832,y:200})!;
  const first=guest.local()!;
  setFlowNodeLabel(remote.editor,added.id,"成员");
  const second=guest.local()!;
  const other=createFlowNode(main.editor,"process",{x:900,y:200})!;
  const foreign=host.local()!;
  const one=accept(host,first);
  setFlowNodeLabel(main.editor,b.id,"外部");
  const newer=host.local()!;
  const two=accept(host,second);
  guest.receive(wire(foreign));
  setFlowNodeLabel(remote.editor,a.id,"后续");
  assert.equal(guest.local(),undefined);
  guest.receive(one);guest.receive(wire(newer));
  const {next,conflict}=guest.receive(two);
  assert.ok(next&&!conflict);
  guest.receive(accept(host,next));same();
  assert.deepEqual(main.editor.doc.order.slice(-2),[other.id,added.id]);
  remote.editor.undo();guest.receive(accept(host,guest.local()!));same();
  assert.equal(expectObject(remote.editor.doc.objects[b.id],"shape").label,"外部");
});

test("unrelated movement is visible while local edits await confirmation and survives local undo",()=>{
  const {host,guest,main,remote,a,b,same}=room(true);
  setFlowNodeLabel(remote.editor,a.id,"一");
  const first=guest.local()!;
  setFlowNodeLabel(remote.editor,a.id,"二");
  const second=guest.local()!;
  const before=host.document,at={x:126,y:753};
  main.editor.commitEdit({label:"移动",patches:[{op:"putObject",value:{...b,at}}]},main.editor.generation);
  const moved=host.local()!;
  assert.equal(moved.kind,"commit");
  guest.receive(wire(compactChange(before,moved)));
  assert.deepEqual(expectObject(remote.editor.doc.objects[b.id],"shape").at,at);
  assert.equal(expectObject(remote.editor.doc.objects[a.id],"shape").label,"二");
  setFlowNodeLabel(remote.editor,a.id,"三");
  const third=guest.local()!;
  assert.equal(third.after,second.ticket);
  for(const edit of [first,second,third])guest.receive(accept(host,edit));
  same();
  for(let i=0;i<3;i++){
    remote.editor.undo();guest.receive(accept(host,guest.local()!));same();
    assert.deepEqual(expectObject(remote.editor.doc.objects[b.id],"shape").at,at);
  }
});

test("an in-flight append cannot mask another member's newer layer order",()=>{
  const {host,guest,main,remote,a,b,same}=room(true);
  const added=createFlowNode(remote.editor,"process",{x:800,y:200})!;
  const append=guest.local()!;
  const reorder=(editor:EditorSession,ids:string[])=>editor.commitEdit(
    {label:"调整顺序",patches:[{op:"setOrder",ids}]},editor.generation);
  assert.ok(reorder(remote.editor,[added.id,a.id,b.id]));
  const stale=guest.local()!;
  assert.ok(reorder(main.editor,[b.id,a.id]));
  guest.receive(wire(host.local()!));
  guest.receive(accept(host,append));
  const declined=host.receive(1,wire(stale),true);
  assert.equal(declined.kind,"reject");
  assert.ok(guest.receive(declined).conflict);same();
  assert.deepEqual(main.editor.doc.order,[b.id,a.id,added.id]);
});

test("compact absolute moves retain immutable trees, validate coordinates, and support legacy recipients",()=>{
  const doc=largeBoard(10).document;
  const main=session({document:doc,assets:[]}),host=new HostBoard(main);
  const copy=()=>session(openSnapshot(wire(host.snapshot())));
  const a=copy(),b=copy(),c=copy();
  const sender=new GuestBoard(a,1,0,true),modern=new GuestBoard(b,2,0,true),legacy=new GuestBoard(c,3,0);
  const map=a.editor.doc.objects["m-9"],previous=b.editor.doc.objects["m-9"];
  assert.ok(map.kind==="mindmap"&&previous.kind==="mindmap");
  a.editor.commitEdit({label:"移动",patches:[{op:"putObject",value:{...map,origin:{x:131,y:977}}}]},a.editor.generation);
  const edit=sender.local()!;
  assert.deepEqual(edit.moves,[[map.id,131,977]]);
  assert.equal(edit.delta.put.length,0);
  assert.ok(!JSON.stringify(edit).includes("topics"));
  const before=host.document;
  for(const moves of [[["missing",1,2]],[[map.id,0.5,0]],[[map.id,1,1],[map.id,2,2]]]){
    assert.equal(host.receive(1,wire({...edit,moves}) as Proposal,true).kind,"reject");
    assert.equal(host.document,before);
  }
  assert.equal(host.receive(1,edit).kind,"reject");
  const decision=host.receive(1,wire(edit),true);
  assert.equal(decision.kind,"commit");
  modern.receive(wire(compactChange(before,decision)));
  legacy.receive(wire(decision));
  sender.receive({kind:"ack",seq:1,ticket:edit.ticket!});
  assert.equal(expectObject(b.editor.doc.objects["m-9"],"mindmap").topics,previous.topics);
  for(const board of [a,b,c])assert.deepEqual(wire(board.editor.doc),wire(main.editor.doc));
});

test("image probes and compact acknowledgments preserve bytes through save, undo and redo",async()=>{
  const {host,guest,main,remote,same}=room(true);
  const {editor}=remote,vault=remote.vault();
  const bytes=Uint8Array.from(Buffer.from(png,"base64"));
  await importStandalone({editor,vault,expected:editor.generation,at:origin,
    read:async()=>bytes,decode:async(_bytes,{width,height})=>({width,height,handle:0}),dispose:()=>{}});
  const edit=wire(guest.local()!);
  await probeChange(edit,async assets=>assert.deepEqual(assets[0].bytes,bytes));
  const result=host.receive(1,edit,true);
  assert.equal(result.kind,"commit");
  const ack={kind:"ack" as const,seq:result.seq,ticket:edit.ticket!};
  assert.ok(JSON.stringify(ack).length<50);
  guest.receive(ack);same();
  editor.undo();guest.receive(accept(host,guest.local()!));same();
  editor.redo();guest.receive(accept(host,guest.local()!));same();
  for(const board of [main,remote]){
    const saved=decodeProject(encodeProject(board.editor.doc,board.vault()));
    assert.deepEqual(saved.assets[0].bytes,bytes);
  }
});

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
  assert.equal(expectObject(view.doc.objects[a.id],"shape").label,a.label);
  assert.equal(expectObject(view.doc.objects[b.id],"shape").label,"主持人");
  guest.receive(wire(host.receive(1,wire(guest.local()!))));same();
  view.redo();guest.receive(wire(host.receive(1,wire(guest.local()!))));same();
  main.editor.undo();
  assert.equal(expectObject(main.editor.doc.objects[a.id],"shape").label,"成员");
  assert.equal(expectObject(main.editor.doc.objects[b.id],"shape").label,b.label);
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
    assert.equal(expectObject(remote.editor.doc.objects[a.id],"shape").label,"本地"+i);
    assert.equal(expectObject(remote.editor.doc.objects[b.id],"shape").label,"外部2");
  }
  setFlowNodeLabel(main.editor,b.id,"继续修改");guest.receive(wire(host.local()!));
  for(let i=1;i<8;i++){
    remote.editor.redo();edit();
    assert.equal(expectObject(remote.editor.doc.objects[a.id],"shape").label,"本地"+i);
    assert.equal(expectObject(remote.editor.doc.objects[b.id],"shape").label,"继续修改");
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
  assert.equal(expectObject(main.editor.doc.objects[b.id],"shape").label,"后续输入");
  assert.equal(expectObject(main.editor.doc.objects[a.id],"shape").label,"先提交");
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
    read:async()=>Uint8Array.from(Buffer.from(png,"base64")),decode:async(_bytes,{width,height})=>({width,height,handle:0}),dispose:()=>{}});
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
  const smaller=[...frames(JSON.stringify(payload),true)];
  assert.ok(smaller.length>chunks.length);
  assert.ok(smaller.every(chunk=>chunk.isWellFormed()));
  assert.deepEqual(smaller.map(chunk=>stream.receive(chunk)).at(-1),payload);
  assert.equal(stream.receivedLength,JSON.stringify(payload).length);
  assert.throws(()=>stream.receive("!bad"));
  stream.send(payload);stream.send({kind:"move",x:1},0);stream.send({kind:"move",x:2},0);stream.send({kind:"move",x:3},1);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls.slice(-2).map(data=>stream.receive(data)?.x),[2,3]);
});

test("following preserves the world center and zoom across different canvas sizes without editing",()=>{
  const {editor}=session(),before=editor.history;
  const shared=sight({zoom:1.25,offset:{x:-40.25,y:99.5}},1101,738);
  assert.deepEqual(shared,[472.6,215.6,1.25,1101,738]);
  editor.setCamera(centered(shared,850,545));
  assert.deepEqual(sight(editor.camera,850,545),[472.6,215.6,1.25,850,545]);
  assert.equal(editor.history,before);
  assert.ok(validSight([0,0,.001,100,100]));
  for(const invalid of [[0,0,0,1,2],[Infinity,3,1,12,1],[0,0,17,1,2],[1,1,1,0,2],[3,4,1,5.5,3],{},null])
    assert.equal(validSight(invalid),false);
});

test("view batches bind guests to the connection and bound size, identifiers and coordinates",()=>{
  const a=[1,0,2,1.25,800,600],b=[2,4,5,1,750,700];
  assert.deepEqual(readViews([a],1),[[1,a.slice(1)]]);
  assert.deepEqual(readViews([a],2),[]);
  assert.deepEqual(readViews([a,b],1),[]);
  assert.deepEqual(readViews([a,b],0),[[1,a.slice(1)],[2,b.slice(1)]]);
  assert.deepEqual(readViews(Array(18).fill(a),0),[]);
  assert.deepEqual(readViews([[1,0,2,0,800,600],[1,1e14,2,1,2,3],[-1,1,2,1,2,3]],0),[]);
});

test("web members receive only active preferences, then coalesced changes until they leave",async()=>{
  const host=new SharedPreferences(),guest=new SharedPreferences();
  let mode="lite",received="",other=0;
  host.bind("mode",()=>mode,()=>assert.fail("the host is authoritative"));
  host.bind("theme",()=>"dark",()=>{});
  guest.bind("mode",()=>"",value=>{received=value;});
  guest.bind("theme",()=>"",()=>{other++;});
  const messages:Record<string,string>[]=[];
  const stop=host.follow(values=>{messages.push(values);guest.receive(values);});
  assert.equal(received,"lite");
  mode="pro";host.changed();host.changed();
  await new Promise(resolve=>setTimeout(resolve,90));
  assert.deepEqual(messages,[{mode:"lite",theme:"dark"},{mode:"pro"}]);
  assert.equal(received,"pro");
  assert.equal(other,1);
  mode="lite";host.changed();stop();
  guest.receive({unknown:"not applied"});
  assert.throws(()=>guest.receive({mode:{}}));
  await new Promise(resolve=>setTimeout(resolve,90));
  assert.equal(received,"pro");
});

test("web invitations remove file and preference commands but keep clipboard operations",()=>{
  for(const id of ["save","workbench-command-project-open","cmd:project-export-png","desktop-file","desktop-settings-open",
    "shortcut-settings","customize-interface","switch-mode","project-print","tool-image","download-attachment"])
    assert.ok(webGuestBlocked(id),id);
  for(const id of ["copy","copy-board-markdown","copy-selection-svg","copy-selection-png","paste","select-all"])
    assert.ok(!webGuestBlocked(id),id);
  const entries=[{key:"settings"},{key:"export-selection",children:[
    {key:"copy-selection-png"},{key:"sep",separator:true},{key:"export-selection-svg"}]}];
  assert.deepEqual(webGuestMenu(entries),[{key:"export-selection",children:[{key:"copy-selection-png"}]}]);
  assert.equal(entries[1].children?.length,3);
});

test("sharing compares application versions, distinguishing old peers from a known mismatch",()=>{
  assert.equal(versionWarning("0.2.55","0.2.55"),undefined);
  assert.match(versionWarning("0.2.55","0.2.54")!,/版本不同.*本机 0\.2\.55.*主持人 0\.2\.54.*无法同步/);
  assert.match(versionWarning("0.2.55","0.3.0","成员 2")!,/成员 2 0\.3\.0/);
  assert.match(versionWarning(undefined,undefined)!,/无法核对版本/);
  for(const value of [true,null,{},3,"v1","0.2.55\n","1.2.3"+".0".repeat(1000),"<img>"]){
    assert.equal(shareVersion(value),undefined);
    assert.match(versionWarning("0.2.55",value)!,/主持人 未知/);
  }
});

test("participant names are bounded, validated and associated only with the correct roster entry",()=>{
  assert.equal(shareName("  小明 🌱  "),"小明 🌱");
  assert.equal(shareName("🌱".repeat(shareNameLimit)),"🌱".repeat(shareNameLimit));
  for(const value of [null,{},0,""," \t ","\u200b\ufeff","\u0301","a\nb","a\u202eb","\ud800","人".repeat(shareNameLimit+1)])
    assert.equal(shareName(value),undefined);
  const people=readMembers([0,1,2,3,4,5],[
    {id:0,views:true,name:"冒名"},{id:1,views:true,name:" 小明 "},{id:2,views:true,name:"小明"},
    {id:3,views:false,name:"旧版"},{id:1,views:true,name:"错位"},{id:5,views:true,name:"\u200b"},
  ],1);
  assert.deepEqual(people.map(p=>p.name),[undefined,"小明","小明",undefined,undefined,undefined]);
  assert.deepEqual(people.map(p=>memberLabel(p.id,people)),["主持人","小明 #1","小明 #2","成员 3","成员 4","成员 5"]);
  assert.equal(linkViews(people,1,"follow",2)[1].name,"小明");
});

test("the roster preserves native addresses, degrades for old peers and discards invalid links",()=>{
  const ids=[0,1,2,3];
  const people=readMembers(ids,[
    {id:0,ip:"10.0.0.1",views:true},{id:1,ip:"2001:db8::1",views:true,following:2},
    {id:2,ip:"hidden",views:true,following:1},{id:3,views:false}
  ],1,"127.0.0.1");
  assert.deepEqual(people.map(p=>p.ip),["127.0.0.1","2001:db8::1",undefined,undefined]);
  assert.ok(people.every(p=>p.following===undefined));
  const old=readMembers(ids,undefined,1,"10.0.0.1","10.0.0.2");
  assert.ok(old.every(p=>!p.views));
  assert.equal(old[1].ip,"10.0.0.2");
  assert.throws(()=>readMembers([0,1,1],[],1));
  assert.throws(()=>readMembers([0,1],[],2));
});

test("present, follow, reverse and release affect only the selected members without cycles",()=>{
  const start=[0,1,2,3,4].map(id=>({id,views:id!==4}));
  const one=linkViews(start,1,"follow",0);
  assert.equal(one[1].following,0);
  const two=linkViews(one,0,"present",2);
  assert.deepEqual(two.map(p=>p.following),[undefined,0,0,undefined,undefined]);
  assert.equal(linkViews(two,3,"release",1),two);
  assert.equal(linkViews(two,1,"follow",1),two);
  assert.equal(linkViews(two,1,"present",0),two);
  assert.equal(linkViews(two,3,"follow",1),two);
  assert.equal(linkViews(two,0,"present",4),two);
  assert.equal(linkViews(two,1,"bogus",3),two);
  const single=linkViews(two,0,"release",2);
  const reversed=linkViews(single,1,"present",0);
  assert.equal(reversed[0].following,1);
  assert.equal(reversed[1].following,undefined);
  const free=linkViews(reversed,0,"stop",1);
  assert.ok(free.every(p=>p.following===undefined));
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

test("compact preview samples are standalone, bounded and subpixel accurate at maximum zoom",()=>{
  const at={x:-1000.32,y:7.113},boxes=[{min:origin,max:at}];
  const stroke=Array.from({length:192},(_,i)=>({x:at.x+i/3,y:at.y-i/9}));
  const presence={at,action:"draw" as const,boxes,stroke};
  const json=encodePointer(5,presence);
  assert.ok(json.length<JSON.stringify(presence).length/3);
  const [first,second]=decodePointers("["+json+","+encodePointer(2,null)+"]");
  assert.equal(first.member,5);assert.equal(first.presence?.action,"draw");
  assert.deepEqual(first.presence?.boxes[0].max,first.presence?.at);
  assert.deepEqual(second,{member:2,presence:null});
  for(const [i,point] of first.presence!.stroke.entries()){
    assert.ok(Math.abs(point.x-stroke[i].x)*16<=.125&&Math.abs(point.y-stroke[i].y)*16<=.125);
  }
  for(const bad of [[],[[1,0,1]],[[1,9,0,0,0]],[[1,2,3,4,1]],[[1,1,0,0,0,0]],
    [[1,1,0,0,0,...Array(386).fill(0)]],[[1,1,64e9,0,0,1,0]],[[1,"0",1,0,0]],Array(18).fill([1])])
    assert.throws(()=>decodePointers(JSON.stringify(bad)));
});

test("only sparse positions ease, never overshoot and never lag an action change or camera zoom",()=>{
  const camera={offset:origin,zoom:1};
  const p=(x:number)=>({action:"move" as const,at:{x,y:0},stroke:[],boxes:[{min:{x,y:0},max:{x:x+10,y:5}}]});
  const track=new PointerTrack(1,p(0),0);
  track.update(p(10),16,true);
  assert.equal(track.project(camera,16).at.x,10);
  assert.equal(track.moving,false);
  track.update(p(50),85,true);
  const partial=track.project(camera,90);
  assert.ok(partial.at.x>10&&partial.at.x<50);
  assert.deepEqual(partial.boxes[0].min,partial.at);
  const end=track.project(camera,125);
  assert.equal(end.at.x,50);assert.equal(track.moving,false);
  assert.equal(track.project(camera,140),end);
  assert.equal(track.project({...camera,zoom:2},140).at.x,100);
  track.update({...p(60),action:"select"},145,true);
  assert.equal(track.project(camera,145).at.x,60);
  track.update({...p(90),action:"select"},205,false);
  assert.equal(track.project(camera,205).at.x,90);
  track.update({...p(160),action:"select"},255,true);
  assert(track.project(camera,256).at.x<160);
  assert.equal(track.project(camera,257,false).at.x,160);
  assert.equal(track.moving,false);
  assert.equal(track.project(camera,258).at.x,160);
});

test("image probes keep per-peer order without stalling other people, and late probes cannot cross a disconnect",async()=>{
  const calls:string[]=[],failures:number[]=[];
  const inbox=new EditInbox<string>({blocked:()=>false,apply:(_,msg)=>calls.push(msg),
    failed:peer=>{failures.push(peer);inbox.remove(peer);}});
  const image=Promise.withResolvers<void>();
  inbox.push({peer:1,message:"image",size:32,prepare:()=>image.promise});
  inbox.push({peer:1,message:"rename",size:12});
  inbox.push({peer:2,message:"move",size:14});
  assert.deepEqual(calls,["move"]);
  image.resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,["move","image","rename"]);
  inbox.push({peer:3,message:"late",size:1,prepare:async()=>{}});
  inbox.remove(3);
  inbox.push({peer:4,message:"bad",size:12,prepare:async()=>{throw Error();}});
  inbox.push({peer:4,message:"behind",size:3});
  inbox.push({peer:5,message:"oversized",size:MAX_PROJECT_CHARS+9*1024*1024});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(failures,[5,4]);
  assert.deepEqual(calls,["move","image","rename"]);
  inbox.close();
});

test("a busy editor defers commits in order and cancels all pending work on close",async()=>{
  let busy=true;
  const calls:number[]=[];
  const inbox=new EditInbox<number>({blocked:()=>busy,apply:(_,message)=>calls.push(message),failed:()=>assert.fail()});
  for(let i=0;i<15;i++)inbox.push({peer:0,message:i,size:10});
  assert.deepEqual(calls,[]);
  busy=false;
  await new Promise(resolve=>setTimeout(resolve,45));
  assert.deepEqual(calls,Array.from({length:15},(_,i)=>i));
  busy=true;
  inbox.push({peer:0,message:16,size:10});
  inbox.close();busy=false;
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(calls.length,15);
});

test("the geometry fast path rejects malformed attachment angles and invalid dimensions",()=>{
  const {host,main,a}=room(true);
  assert.ok(commitCanvasFiles(main.editor,main.vault(),[{name:"会议.txt",bytes:new Uint8Array([1])}],origin,main.editor.generation));
  const current=host.local()!,doc=main.editor.doc;
  const attachment=doc.objects[doc.order.at(-1)!];
  assert.equal(attachment.kind,"attachment");
  for(const item of [{...attachment,rotation:NaN},{...a,width:0},{...a,at:{x:1.3,y:2}}]){
    const edit={kind:"edit" as const,ticket:1,base:current.seq,delta:{put:[item],remove:[],drop:[],assets:[]},files:{}};
    assert.equal(host.receive(1,wire(edit),true).kind,"reject");
    assert.equal(main.editor.doc,doc);
  }
  const rotated={...attachment,rotation:Math.PI/4};
  accept(host,{kind:"edit",ticket:2,base:current.seq,delta:{put:[rotated],remove:[],drop:[],assets:[]},files:{}});
  assert.deepEqual(main.editor.doc.objects[attachment.id],rotated);
});

test("shared v10 table edits exchange the single committed task result without replaying scripts",()=>{
  const main=session(decodeProject(readFileSync("docs/fixtures/Interaction-Table.mgcanvas","utf8")));
  const host=new HostBoard(main),snapshot=wire(host.snapshot()),remote=session(openSnapshot(snapshot));
  const guest=new GuestBoard(remote,1,snapshot.seq,true);
  const source=main.editor,dest=remote.editor,task={id:"release",topicId:"integration"};
  const forbidden=()=>{throw new Error("remote interaction replay");};
  const edit=watchRules(source.doc)!;
  source.prepareInteraction=tx=>edit(source.doc,tx);
  dest.prepareInteraction=forbidden;
  assert.ok(source.commitEdit(transactionFor(lookup(source.doc),[{target:task,field:"completed",value:"true"}]),source.generation));
  guest.receive(wire(host.local()!));
  assert.deepEqual(wire(dest.doc),wire(source.doc));
  const grid=dest.doc.objects.checklist;
  assert.ok(grid.kind==="table"&&grid.cells[2][2].text==="已完成"&&grid.cells[2][3].text==="100");
  source.prepareInteraction=forbidden;
  const back=watchRules(dest.doc)!;
  dest.prepareInteraction=tx=>back(dest.doc,tx);
  assert.ok(dest.commitEdit(transactionFor(lookup(dest.doc),[{target:bindCell(grid,2,2),field:"text",value:"进行中"}]),dest.generation));
  guest.receive(accept(host,guest.local()!));
  const map=source.doc.objects.release;
  assert.ok(map.kind==="mindmap"&&!map.topics.integration.completed);
  assert.deepEqual(wire(dest.doc),wire(source.doc));
});
