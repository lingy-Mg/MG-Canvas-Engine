import {test} from "node:test";
import {on} from "node:events";
import assert from "node:assert/strict";
import {demo} from "../app/demo.ts";
import {openObsidianPort} from "../app/obsidian-workspace.ts";
import {EditorSession} from "../session/editor.ts";
import {AssetVault} from "../features/image-assets.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import {encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,isProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import type {FromBoard,ToBoard} from "../obsidian-plugin/src/protocol.ts";

const camera={offset:{x:0,y:0},zoom:1};
const raw=Uint8Array.of(0,1,255);
async function connect(signal:AbortSignal,data:ArrayBuffer,preview=false){
  const {port1,port2}=new MessageChannel();
  signal.addEventListener("abort",()=>{port1.close();port2.close();},{once:true});
  const messages=on(port2,"message",{signal});
  const next=async():Promise<FromBoard>=>(await messages.next()).value[0];
  const send=(message:ToBoard)=>port2.postMessage(message);
  const opening=openObsidianPort(port1);
  assert.deepEqual(await next(),{type:"ready"});
  send({type:"load",data,preview,dark:true});
  const board=await opening;
  const editor=new EditorSession(board.initial.document,camera),vault=new AssetVault(board.initial.assets);
  let title="画板",flushes=0;
  const notes:string[]=[],themes:boolean[]=[],status:string[]=[];
  const renamed=Promise.withResolvers<void>();
  board.bind({
    editor,vault,title:()=>title,rename:name=>{title=name;renamed.resolve();},theme:value=>themes.push(value),
    note:text=>notes.push(text),status:value=>status.push(value),topic:()=>({mapId:"mind-room",topicId:"child-a"}),
    flush(){
      if(++flushes===1)assert(commitCanvasFiles(editor,vault,[{name:"原件.bin",bytes:raw}],{x:0,y:0},editor.generation));
    },
  },signal);
  assert.deepEqual(await next(),{type:"loaded"});
  return {board,editor,next,send,notes,themes,status,renamed:renamed.promise};
}

for(const format of ["archive","legacy","editable"] as const){
  test("Obsidian snapshots preserve "+format+" and commit input only on flush",{timeout:5000},async t=>{
    const vault=new AssetVault();
    const data=format==="archive"?await (await encodeProjectArchive(demo,vault)).arrayBuffer():
      new TextEncoder().encode(encodeProject(demo,vault,{},format)).buffer;
    const {editor,send,next,themes,status}=await connect(t.signal,data);
    editor.select("flow-source");
    send({type:"snapshot",id:1});
    const baseline=await next();
    assert(baseline.type==="snapshot"&&baseline.revision===0);
    send({type:"theme",dark:false});
    send({type:"rename",title:"改名"});
    send({type:"snapshot",id:2,flush:true});
    assert.deepEqual(await next(),{type:"changed",revision:1});
    const saved=await next();
    assert(saved.type==="snapshot"&&saved.revision===1&&saved.id===2);
    const bytes=new Uint8Array(saved.data),project=await readProjectInput(bytes);
    assert.equal(isProjectArchive(bytes),format==="archive");
    assert.equal(project.encoding,format==="editable"?"editable":undefined);
    assert.equal(project.title,"改名");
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
  });
}

test("Obsidian notes are single card links and preview cannot edit",{timeout:5000},async t=>{
  const data=new TextEncoder().encode(encodeProject(demo,new AssetVault())).buffer;
  const request={type:"note",link:"文件夹/会议.md",x:20,y:35} as const;
  const edit=await connect(t.signal,data);
  edit.send(request);
  assert.deepEqual(await edit.next(),{type:"changed",revision:1});
  assert.deepEqual(edit.notes,["[[文件夹/会议.md]]"]);
  assert(!edit.board.noteTarget("摘要 [[另一个笔记]]"));
  const link=edit.board.noteTarget(edit.notes[0]);
  assert(link);
  edit.board.follow(link);
  assert.deepEqual(await edit.next(),{type:"open",link:request.link});
  const view=await connect(t.signal,data,true);
  view.send(request);
  view.send({type:"snapshot",id:1,flush:true});
  view.send({type:"rename",title:"预览"}); // Wait until the preview has processed both requests.
  await view.renamed;
  view.board.save();
  view.board.open();
  assert.deepEqual(await view.next(),{type:"open",link:""});
  assert.deepEqual(view.notes,[]);
});
