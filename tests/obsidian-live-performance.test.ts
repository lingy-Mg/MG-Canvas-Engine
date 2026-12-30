import {test} from "node:test";
import {registerHooks} from "node:module";
import assert from "node:assert/strict";
import type {BoardQuery} from "../platform/obsidian/protocol.ts";
import {excerptLabel} from "../platform/obsidian/note-card.ts";
import {fingerprint,restorePermissions,type Permission} from "../obsidian-plugin/src/follow-records.ts";

// Run the actual host lifecycle against local event and frame doubles. The
// Obsidian SDK only ships types, so intercept its UI imports in this process.
const hooks=registerHooks({resolve(name,context,next){
  let code;
  if(name==="obsidian")code=`
    export class TFile{}; export class Notice{}; export class Modal{}; export class Setting{};
    export class MarkdownView{}; export function setIcon(){}
    export function resolveSubpath(cache){return cache.range}
    export class Component{
      children=new Set(); cleanups=[];
      load(){}
      register(fn){this.cleanups.push(fn)}
      registerEvent(fn){this.register(fn)}
      addChild(child){this.children.add(child);return child}
      removeChild(child){this.children.delete(child);child.unload()}
      unload(){for(const child of this.children)child.unload();for(const fn of this.cleanups)fn()}
    }
    export const MarkdownRenderer={render:async(app,text)=>app.render(text)};
  `;
  if(name==="./notes.ts"&&context.parentURL?.includes("/live-"))code=`
    export function resolveNote(plugin){return plugin.target}
    export function openNote(){}
  `;
  if(code)return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(code)};
  return next(name,context);
}});
const [{LiveNotes},{LiveReader}]=await Promise.all([
  import("../obsidian-plugin/src/live-notes.ts"),import("../obsidian-plugin/src/live-reader.ts"),
]).finally(()=>hooks.deregister());
const turn=()=>new Promise<void>(resolve=>setImmediate(resolve));

test("128 remembered cards share one note read, merge saves and do no frame or storage writes for unchanged sections",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const board={path:"计划.mgcanvas"},file={path:"笔记.md",extension:"md",stat:{size:80}};
  const cache={range:{start:{offset:0},end:{offset:2}}};
  const handlers=new Map<string,(...args:unknown[])=>void>();
  const events={
    on(name:string,fn:(...args:unknown[])=>void){handlers.set(name,fn);return name;},
    offref(name:string){handlers.delete(name);},
  };
  const link=file.path+"#安排",label=excerptLabel("[["+link+"]]","内容");
  const digest=await fingerprint({id:"note-0",link,label});
  const permissions:Permission[]=Array.from({length:128},(_,i)=>({
    id:"note-"+i,documentId:"plan",path:file.path,subpath:"#安排",mode:"full",digest,
  }));
  let reads=0,writes=0,queries=0;
  const plugin={app:{
    loadLocalStorage(){return permissions;},
    saveLocalStorage(){writes++;},
    vault:{...events,
      getFileByPath(path:string){return path===file.path?file:path===board.path?board:null;},
      async cachedRead(){reads++;return "内容\n其他标题";},
    },
    metadataCache:{...events,getFileCache(){return cache;}},
  }};
  const refreshes:string[]=[];
  const frame={async query(request:BoardQuery){
    if(request.action==="excerpts"){
      queries++;
      return {documentId:"plan",cards:request.ids!.map(id=>({id,link,label})).reverse()};
    }
    if(request.action==="refresh")refreshes.push(request.excerpt??"");
    return {retry:true};
  }};
  const live=new LiveNotes(plugin as never,frame as never,board as never);
  t.after(()=>live.close());
  await live.restore();
  t.mock.timers.tick(200);
  await turn();
  assert.equal(queries,8);
  assert.equal(reads,1);
  const changed=handlers.get("changed")!;
  for(let i=0;i<50;i++)changed(file,"内容\n其他变更"+i,cache);
  t.mock.timers.tick(200);
  await turn();
  assert.equal(reads,1);
  assert.equal(writes,0);
  assert.equal(refreshes.length,0);
  changed(file,"早期草稿",cache);
  changed(file,"完成稿",cache);
  t.mock.timers.tick(200);
  await turn();
  assert.deepEqual(refreshes,Array(128).fill("完成"));
  assert.equal(reads,1);
  changed(file,"后续草稿",cache);
  handlers.get("delete")!(board);
  assert.equal(writes,1);
  live.close();
  t.mock.timers.tick(2000);
  await turn();
  assert.equal(handlers.size,0);
  assert.equal(refreshes.length,128);
});

test("missing or edited cards cannot acquire a sibling's permission and close aborts an outstanding batch",async()=>{
  const card={id:"note-0",link:"笔记.md",label:"[[笔记.md]]"};
  const digest=await fingerprint(card);
  const rows:Permission[]=Array.from({length:48},(_,i)=>({
    id:"note-"+i,documentId:"plan",path:card.link,subpath:"",mode:"full",digest,
  }));
  const result:string[]=[];
  let calls=0,active=true;
  await restorePermissions(rows,async ids=>{
    if(++calls===2)active=false;
    return {documentId:"plan",cards:ids.slice(1).reverse().map(id=>({
      ...card,id,label:id==="note-3"?"编辑过的内容":card.label,
    }))};
  },()=>active,(entry,value)=>result.push(value?.id??"missing-"+entry.id));
  assert.equal(calls,2);
  assert.equal(result.length,16);
  assert.deepEqual(result.slice(0,5),["missing-note-0","note-1","note-2","missing-note-3","note-4"]);
});

test("reader preserves unchanged sections, but direct Markdown embed changes still invalidate once per burst",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const board={path:"计划.mgcanvas"},file={path:"笔记.md",extension:"md"},child={path:"子.md",extension:"md"};
  const section="![[子]]",cache={range:{start:{offset:0},end:{offset:section.length}}};
  const handlers=new Map<string,(...args:unknown[])=>void>();
  const events={on(name:string,fn:(...args:unknown[])=>void){
    handlers.set(name,fn);
    return ()=>handlers.delete(name);
  }};
  let reads=0,renders=0,replaced=0;
  const plugin={target:{file,subpath:"#安排"},app:{
    render(){renders++;},
    vault:{...events,
      getFileByPath(path:string){return path===file.path?file:path===board.path?board:null;},
      async cachedRead(){reads++;return section+"\n其他标题";},
    },
    metadataCache:{...events,getFileCache(){return cache;},getFirstLinkpathDest(){return child;}},
  }};
  const element={
    isConnected:true,createEl(){return element;},createDiv(){return element;},
    remove(){},empty(){},focus(){},replaceChildren(){replaced++;},
    ownerDocument:{createElement(){return {
      querySelectorAll(selector:string){return selector.includes("internal-embed")?[{getAttribute:()=>"子"}]:[];},
    };}},
  };
  const frame={iframe:{parentElement:element,isConnected:true},async query(){
    return {selection:["one"],links:[{id:"one",target:file.path}]};
  }};
  const reader=new LiveReader(plugin as never,frame as never);
  t.after(()=>reader.close());
  await reader.open(board as never);
  await turn();
  assert.deepEqual([reads,renders,replaced],[1,1,1]);
  const changed=handlers.get("changed")!;
  for(let i=0;i<10;i++){
    changed(file,section+"\n其他标题"+i,cache);
    t.mock.timers.tick(120);
    await turn();
  }
  assert.deepEqual([reads,renders,replaced],[1,1,1]);
  for(let i=0;i<10;i++)changed(child,"新内容"+i,{});
  t.mock.timers.tick(120);
  await turn();
  assert.deepEqual([reads,renders,replaced],[2,2,2]);
  handlers.get("rename")!(child);
  handlers.get("delete")!(child);
  t.mock.timers.tick(120);
  await turn();
  assert.deepEqual([reads,renders,replaced],[3,3,3]);
  changed(file,"无关正文",cache);
  reader.close();
  t.mock.timers.tick(200);
  await turn();
  assert.equal(handlers.size,0);
  assert.deepEqual([reads,renders,replaced],[3,3,3]);
});
