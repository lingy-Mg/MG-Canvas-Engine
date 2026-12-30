import {test} from "node:test";
import {on} from "node:events";
import assert from "node:assert/strict";
import {demo} from "../app/demo.ts";
import {openObsidianPort,noteCard} from "../app/obsidian-workspace.ts";
import {boardLinks,wikiLinks} from "../platform/obsidian/board-links.ts";
import {boardPreferences,readPreferences} from "../platform/obsidian/board-preferences.ts";
import {EditorSession} from "../session/editor.ts";
import {AssetVault} from "../features/image-assets.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import {newCard} from "../features/card-content.ts";
import {encodeProject,type ProjectPackage} from "../platform/project.ts";
import {encodeProjectArchive,isProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import type {FromBoard,ToBoard,BoardAnswer,BoardQuery} from "../platform/obsidian/protocol.ts";
import {rescueReport} from "../platform/obsidian/protocol.ts";
import type {RescueIssue} from "../core/document-rescue.ts";

const camera={offset:{x:0,y:0},zoom:1};
const raw=Uint8Array.of(0,1,255);
const issues=(initial:ProjectPackage)=>initial.rescueIssues;
test("Obsidian stores only workspace preferences, independently per vault, without echoing remote writes",()=>{
  const key="mg-canvas:workspace-grid-snap",messages:FromBoard[]=[];
  const initial={[key]:"on","mg-canvas:desktop-layout":"desktop",theme:"dark",autosave:3000,"__proto__":null};
  assert.deepEqual(readPreferences(initial),{[key]:"on"});
  const a=boardPreferences(initial,msg=>messages.push(msg));
  const b=boardPreferences({},()=>assert.fail("unrelated vault was notified"));
  assert.equal(a.storage.getItem(key),"on");
  a.storage.setItem(key,"off");
  a.storage.setItem(key,"off");
  assert.equal(a.update(key,"on"),true);
  assert.equal(a.storage.getItem(key),"on");
  assert.equal(b.storage.getItem(key),null);
  a.storage.removeItem(key);
  assert.deepEqual(messages,[{type:"preference",key,value:"off"},{type:"preference",key,value:null}]);
  assert.throws(()=>a.storage.setItem("noteAliases","[]"));
  assert.throws(()=>a.storage.setItem(key,"a".repeat(131073)));
  assert.equal(a.storage.length,0);
});
async function connect(signal:AbortSignal,data:ArrayBuffer,preview=false,mode?:"lite"|"pro",
    rescueIssues?:readonly RescueIssue[],recovered=false){
  const {port1,port2}=new MessageChannel();
  signal.addEventListener("abort",()=>{port1.close();port2.close();},{once:true});
  const messages=on(port2,"message",{signal});
  async function next():Promise<FromBoard>{
    const message=await messages.next();
    assert(!message.done,"Obsidian channel closed before the next board message");
    return message.value[0];
  }
  const send=(message:ToBoard)=>port2.postMessage(message);
  async function query(request:BoardQuery){
    const channel=new MessageChannel();
    const response=new Promise<BoardAnswer>(resolve=>{channel.port1.onmessage=event=>resolve(event.data);});
    port2.postMessage({type:"query",request,reply:channel.port2} satisfies ToBoard,[channel.port2]);
    return response.finally(()=>channel.port1.close());
  }
  const opening=openObsidianPort(port1);
  assert.deepEqual(await next(),{type:"ready"});
  send({type:"load",data,preview,dark:true,mode,rescueIssues});
  const board=await opening;
  assert.deepEqual(await next(),{type:"rendering"});
  const editor=new EditorSession(board.initial.document,camera),vault=new AssetVault(board.initial.assets);
  let title="画板",flushes=0,editing=false;
  const notes:string[]=[],themes:boolean[]=[],status:string[]=[],files:File[]=[];
  const texts:{text:string;x:number;y:number}[]=[];
  const renamed=Promise.withResolvers<void>();
  board.bind({
    replacePreview(project){editor.open(project.document,true);},
    editor,vault,title:()=>title,rename:name=>{title=name;renamed.resolve();},theme:value=>themes.push(value),
    focusObject:id=>{if(!editor.doc.objects[id])return false;editor.select(id);return true;},
    editing:()=>editing,
    note:text=>notes.push(text),status:value=>status.push(value),topic:()=>({mapId:"mind-room",topicId:"child-a"}),
    file:file=>files.push(file),
    dropText:(text,x,y)=>texts.push({text,x,y}),
    flush(){
      if(++flushes===1)assert(commitCanvasFiles(editor,vault,[{name:"原件.bin",bytes:raw}],{x:0,y:0},editor.generation));
    },
  },signal);
  assert.deepEqual(await next(),{type:"loaded",...(recovered&&{recovered:true})});
  return {board,editor,next,send,query,notes,texts,themes,status,files,renamed:renamed.promise,
    setEditing:(active:boolean)=>{editing=active;}};
}

test("a live reader request only transfers the selected object's references",{timeout:5000},async t=>{
  const cards=Array.from({length:1000},(_,i)=>newCard("sticky",{x:i,y:0},"[[Note-"+i+".md]]"));
  const doc={...demo,objects:Object.fromEntries(cards.map(item=>[item.id,item])),order:cards.map(item=>item.id)};
  const data=new TextEncoder().encode(encodeProject(doc,new AssetVault())).buffer;
  const {editor,query}=await connect(t.signal,data);
  assert.deepEqual(await query({action:"selected-outgoing"}),{selection:[],links:[]});
  const {id}=cards[729];
  editor.select(id);
  assert.deepEqual(await query({action:"selected-outgoing"}),{selection:[id],links:[{id,target:"Note-729.md"}]});
  assert.equal((await query({action:"outgoing"})).links?.length,1000);
});

test("following a standalone embed preserves multiline Markdown, waits for editing and respects undo",{timeout:5000},async t=>{
  const item=newCard("sticky",{x:10,y:20},"![[笔记.md#标题|可读别名]]");
  const other=newCard("markdown",{x:0,y:0},"保留我的文字\n![[另一篇]]");
  const doc={...demo,objects:{...demo.objects,[item.id]:item,[other.id]:other},order:[...demo.order,item.id,other.id]};
  const data=new TextEncoder().encode(encodeProject(doc,new AssetVault())).buffer;
  const {editor,query,setEditing}=await connect(t.signal,data);
  const ids=[item.id,other.id],{cards,documentId}=await query({action:"excerpts",ids});
  assert.equal(documentId,doc.id);
  assert.equal(cards?.length,1);
  const card=cards![0];
  assert.equal(card.link,"笔记.md#标题");
  const body="# 标题\r\n**正文**\r\n\r\n> [[其他.md]]\r\n\r\n- [ ] 检查\r\n";
  const request={action:"refresh" as const,card,link:card.link,excerpt:body};
  setEditing(true);
  assert((await query(request)).retry);
  assert.equal(editor.history.revision,0);
  setEditing(false);
  const {refreshed}=await query(request);
  assert(refreshed&&refreshed.label.includes(body.replaceAll("\r","")));
  assert.deepEqual((await query({action:"excerpts",ids})).cards,[refreshed]);
  const next={...request,card:refreshed};
  assert((await query(next)).refreshed);
  assert.equal(editor.history.revision,1);
  assert.match((await query({...next,excerpt:"a".repeat(262144)})).error!,/上限/);
  assert.equal(editor.history.revision,1);
  editor.undo();
  assert.equal((await query({action:"excerpts",ids})).cards![0].label,item.label);
  assert.match((await query(next)).error!,/变化/);
});

test("object navigation is read-only and stale excerpt updates cannot overwrite card edits",{timeout:5000},async t=>{
  const card=noteCard("[[会议.md#安排]]",{x:0,y:0},"周一");
  const doc={...demo,objects:{...demo.objects,[card.id]:card},order:[...demo.order,card.id]};
  const data=new TextEncoder().encode(encodeProject(doc,new AssetVault())).buffer;
  const {editor,send,query,next,board}=await connect(t.signal,data);
  editor.markSaved(editor.generation,editor.history.revision);
  board.followMarkdown("javascript:alert(1)");
  board.followMarkdown("../Meeting%20notes.md#agenda");
  assert.deepEqual(await next(),{type:"open",link:"../Meeting notes.md#agenda"});
  send({type:"focus",objectId:card.id});
  assert.deepEqual(await query({action:"selection"}),{selection:[card.id]});
  assert(board.targeted);
  assert.equal(editor.dirty,false);
  assert((await query({action:"outgoing"})).links?.some(x=>x.id===card.id&&x.target==="会议.md#安排"));
  const [before]=(await query({action:"excerpts"})).cards!;
  const refresh={action:"refresh" as const,card:before,link:"新会议.md#安排",excerpt:"周二"};
  const {refreshed}=await query(refresh);
  assert(refreshed?.label.includes("周二")&&refreshed.label.includes("[[新会议.md#安排]]"));
  assert.deepEqual(await next(),{type:"changed",revision:1});
  assert.match((await query(refresh)).error!,/变化/);
  assert.equal(editor.history.revision,1);
  editor.undo();
  assert.equal((await query({action:"excerpts"})).cards?.[0]?.label,card.label);
  const preview=await connect(t.signal,data,true);
  preview.editor.markSaved(preview.editor.generation,preview.editor.history.revision);
  preview.send({type:"focus",objectId:card.id});
  preview.send({type:"rename",title:"预览"});
  await preview.renamed;
  assert(preview.board.targeted);
  assert.equal(preview.editor.dirty,false);
});

test("Obsidian repairs once, protects the old target and only passes diagnostics to the editable copy",{timeout:5000},async t=>{
  const json=JSON.stringify({format:"mg-canvas.project",version:3,id:"test",objects:[
    {id:"kept",kind:"shape",at:{x:0,y:0},label:"unchanged"},
    {id:"broken",kind:"shape",at:{x:100,y:0},width:-1},
  ]});
  const data=new TextEncoder().encode(json).buffer;
  const original=await connect(t.signal,data,false,"lite",undefined,true);
  const copy=await original.next();
  assert(copy.type==="restore-copy"&&copy.automatic&&copy.rescueIssues?.length);
  assert(copy.rescueIssues.some(row=>row.path==="objects[1].width"&&row.objectId==="broken"));
  assert(isProjectArchive(new Uint8Array(copy.data)));
  assert.equal((await readProjectInput(new Uint8Array(copy.data))).rescueIssues,undefined);
  original.board.save();
  original.send({type:"snapshot",id:1,flush:true});
  original.send({type:"rename",title:"still protected"});
  await original.renamed;
  original.board.open();
  assert.deepEqual(await original.next(),{type:"open",link:""});
  assert.equal(new TextDecoder().decode(data),json);

  const editable=await connect(t.signal,copy.data,false,"lite",copy.rescueIssues);
  assert.deepEqual(issues(editable.board.initial),copy.rescueIssues);
  editable.send({type:"snapshot",id:2,flush:true});
  assert.deepEqual(await editable.next(),{type:"changed",revision:1});
  const save=await editable.next();
  assert(save.type==="snapshot"&&save.revision===1);
  const opened=await connect(t.signal,save.data);
  assert.equal(issues(opened.board.initial),undefined);
  assert.equal(opened.board.initial.document.order.length,3);
  const bad=[{path:"test",reason:"bad",objectId:{} as string}];
  const untrusted=await connect(t.signal,copy.data,false,"lite",bad);
  assert.equal(issues(untrusted.board.initial),undefined);
  for(const value of [null,{},[1],[{path:"p",reason:0}],[{path:"p",reason:"oops",placeholder:"yes"}]])
    assert.equal(rescueReport(value),undefined);
});

test("Obsidian mode is restored by the host and switching does not edit the board",{timeout:5000},async t=>{
  const data=new TextEncoder().encode(encodeProject(demo,new AssetVault())).buffer;
  const {board,editor,next}=await connect(t.signal,data,false,"pro");
  assert.equal(board.mode,"pro");
  board.rememberMode("lite");
  assert.deepEqual(await next(),{type:"mode",mode:"lite"});
  board.rememberTheme("system");
  assert.deepEqual(await next(),{type:"theme",theme:"system"});
  assert.equal(editor.history.revision,0);
});

for(const format of ["archive","legacy","editable"] as const){
  test("Obsidian snapshots preserve "+format+" and commit input only on flush",{timeout:5000},async t=>{
    const vault=new AssetVault();
    const names={fileName:"画板.mgcanvas"};
    const data=format==="archive"?await (await encodeProjectArchive(demo,vault,names)).arrayBuffer():
      new TextEncoder().encode(encodeProject(demo,vault,names,format)).buffer;
    const {editor,send,next,themes,status}=await connect(t.signal,data);
    editor.select("flow-source");
    send({type:"snapshot",id:1});
    const baseline=await next();
    assert(baseline.type==="snapshot"&&baseline.revision===0);
    send({type:"theme",dark:false});
    send({type:"rename",title:"改名"});
    // The input finished by flush must invalidate the offered saved revision.
    send({type:"snapshot",id:2,flush:true,savedRevision:0});
    assert.deepEqual(await next(),{type:"changed",revision:1});
    const saved=await next();
    assert(saved.type==="snapshot"&&saved.revision===1&&saved.id===2);
    const bytes=new Uint8Array(saved.data),project=await readProjectInput(bytes);
    assert.equal(isProjectArchive(bytes),format==="archive");
    assert.equal(project.encoding,format==="editable"?"editable":undefined);
    assert.equal(project.title,"改名");
    assert.equal(project.fileName,"改名.mgcanvas");
    assert.deepEqual(project.assets[0].bytes,raw);
    assert.deepEqual(themes,[true,false]);
    editor.undo();
    assert.deepEqual(await next(),{type:"changed",revision:2});
    send({type:"saved",revision:1,message:"旧快照"});
    send({type:"markdown"});
    const markdown=await next();
    assert(markdown.type==="markdown"&&markdown.title==="预约管理"&&!markdown.text.includes("门禁控制"));
    assert(editor.dirty);
    assert.deepEqual(status,[]);
    send({type:"saved",revision:2,message:"已保存"});
    send({type:"snapshot",id:3});
    const fresh=await next();
    assert(fresh.type==="snapshot"&&fresh.revision===2);
    assert.equal(editor.dirty,false);
    assert.deepEqual(status,["已保存"]);
    send({type:"snapshot",id:4,flush:true,savedRevision:2});
    assert.deepEqual(await next(),{type:"unchanged",id:4,revision:2});
    // Exports still need the current name and bytes, even for a clean board.
    send({type:"snapshot",id:5,flush:true});
    assert.equal((await next()).type,"snapshot");
  });
}

test("only a read-only preview accepts replacement boards and survives multiple generations",{timeout:5000},async t=>{
  const data=new TextEncoder().encode(encodeProject(demo,new AssetVault())).buffer;
  const preview=await connect(t.signal,data,true),edit=await connect(t.signal,data);
  const before=edit.editor.generation;
  for(const id of ["first","second"]){
    const doc={...demo,id};
    const bytes=await (await encodeProjectArchive(doc,new AssetVault(),{})).arrayBuffer();
    const update={type:"preview-update" as const,data:bytes,title:id};
    preview.send(update);
    edit.send(update);
    assert.deepEqual(await preview.next(),{type:"loaded"});
    assert.equal(preview.editor.doc.id,id);
    assert.equal(preview.board.initial.document.id,id);
    assert(!preview.editor.dirty);
    preview.send({type:"focus",objectId:"flow-source"});
    preview.board.open();
    assert.deepEqual(await preview.next(),{type:"open",link:""});
  }
  edit.send({type:"rename",title:"原件"});
  await edit.renamed;
  assert.equal(edit.editor.generation,before);
  assert.equal(edit.editor.doc.id,demo.id);
  preview.send({type:"preview-update",data:new ArrayBuffer(0),title:"broken"});
  assert.equal((await preview.next()).type,"error");
  assert.equal(preview.editor.doc.id,"second");
});

test("Obsidian notes are single card links and preview cannot edit",{timeout:5000},async t=>{
  const data=new TextEncoder().encode(encodeProject(demo,new AssetVault())).buffer;
  const request={type:"note",link:"文件夹/会议.md",x:20,y:35} as const;
  const edit=await connect(t.signal,data);
  edit.send(request);
  assert.deepEqual(await edit.next(),{type:"changed",revision:1});
  assert.deepEqual(edit.notes,["[[文件夹/会议.md]]"]);
  const card=noteCard(edit.notes[0],{x:5,y:10},"明天九点集合");
  assert(card.label.includes("明天九点集合"));
  assert.equal(edit.board.noteTarget(card.label),request.link);
  const doc={schemaVersion:1 as const,id:"board",theme:"paper",assets:{},objects:{[card.id]:card},order:[card.id]};
  const roundtrip=await readProjectInput(encodeProject(doc,new AssetVault(),{},"editable"));
  assert.deepEqual(boardLinks(roundtrip.document),[request.link]);
  assert.deepEqual([...wikiLinks("[[目录/笔记#段落|别名]] 和 [[项目]]")],["目录/笔记#段落","项目"]);
  const drop={type:"file",path:"附件/记录.pdf",data:raw.slice().buffer,x:40,y:60} as const;
  edit.send(drop);
  const textDrop={type:"text-drop",text:request.link,x:28,y:85} as const;
  edit.send(textDrop);
  edit.send({type:"rename",title:"更新"});
  await edit.renamed;
  assert.deepEqual(edit.texts,[{text:request.link,x:28,y:85}]);
  assert.deepEqual(edit.notes,["[[文件夹/会议.md]]"]);
  assert.equal(edit.files[0].name,"记录.pdf");
  assert.deepEqual(await edit.files[0].bytes(),raw);
  assert(!edit.board.noteTarget("摘要 [[另一个笔记]]"));
  const link=edit.board.noteTarget(edit.notes[0]);
  assert(link);
  edit.board.follow(link);
  assert.deepEqual(await edit.next(),{type:"open",link:request.link});
  const view=await connect(t.signal,data,true);
  view.send(drop);
  view.send(textDrop);
  view.send(request);
  view.send({type:"snapshot",id:1,flush:true});
  view.send({type:"rename",title:"预览"}); // Wait until the preview has processed both requests.
  await view.renamed;
  view.board.save();
  view.board.open();
  assert.deepEqual(await view.next(),{type:"open",link:""});
  assert.deepEqual(view.notes,[]);
  assert.deepEqual(view.texts,[]);
  assert.deepEqual(view.files,[]);
});
