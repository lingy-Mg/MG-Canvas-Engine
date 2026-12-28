import assert from "node:assert/strict";
import {setImmediate as turn} from "node:timers/promises";
import test from "node:test";
import {AssetVault} from "../features/image-assets.ts";
import {mixed} from "./fixtures/mixed.ts";
import {openLocalBoardCopies} from "../platform/local-board-copies.ts";
import {SaveConflictError} from "../platform/store.ts";
import {WorkspaceRecovery} from "../platform/workspace-recovery.ts";
import {checkedHead,localWorkspace} from "../platform/workspace-store.ts";
import type {WorkspaceChanges,WorkspaceData,WorkspaceFrame,WorkspaceHead,WorkspaceStore} from "../platform/workspace-store.ts";

function memoryStorage(){
  const values=new Map<string,string>();
  return {get length(){return values.size;},key:(i:number)=>[...values.keys()][i]??null,
    getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);},
    removeItem:(k:string)=>{values.delete(k);},clear:()=>values.clear()} satisfies Storage;
}

const manualKey="mg-canvas-engine:m1:board";
function memoryLocks(key=manualKey):LockManager{
  let tail:Promise<unknown>=Promise.resolve();
  return {request(name:string,action:()=>unknown){
    assert.equal(name,key);
    const run=tail.then(action);
    tail=run.catch(()=>{});
    return run;
  }} as unknown as LockManager;
}

for(const end of ["unmount","blocked"] as const)test("manual copies close a late IndexedDB connection after "+end,async()=>{
  let closes=0;
  const request:{
    result:{close:()=>void;transaction:()=>never};
    onsuccess?:()=>void;
    onblocked?:()=>void;
  }={result:{close:()=>{closes++;},transaction:()=>assert.fail("late manual probe")}};
  const host={localStorage:memoryStorage(),indexedDB:{open:()=>request} as unknown as IDBFactory,navigator:{locks:memoryLocks()}};
  const lifetime=new AbortController();
  const copies=openLocalBoardCopies(host,lifetime.signal);
  const ready=copies.inspect();
  await turn();
  if(end==="unmount"){
    lifetime.abort();
    request.onsuccess!();
    await assert.rejects(ready,{name:"AbortError"});
  }else{
    request.onblocked!();
    const result=await ready;
    assert.equal(result.defaultCopy,"fallback");
    assert.equal(copies.target(1,undefined,"fallback"),"fallback");
    assert.equal(copies.target(1,5,"fallback"),undefined);
    request.onsuccess!();
    lifetime.abort();
  }
  assert.equal(closes,1);
});

const frame=():WorkspaceFrame=>({doc:{...mixed,assets:{},order:[],objects:{}},vault:new AssetVault(),camera:{offset:{x:0,y:0},zoom:1}});
test("fallback manual copies protect the legacy baseline and advance it only after a save",async()=>{
  const storage=memoryStorage(),f=frame(),legacy=JSON.stringify(f.doc);
  const host={
    localStorage:storage,
    indexedDB:{open(){throw new Error("IndexedDB denied");}} as unknown as IDBFactory,
    navigator:{locks:memoryLocks()},
  };
  storage.setItem(manualKey,legacy);
  const a=openLocalBoardCopies(host,new AbortController().signal);
  const b=openLocalBoardCopies(host,new AbortController().signal);
  for(const tab of [a,b]){
    const {copies,defaultCopy}=await tab.inspect();
    assert.equal(defaultCopy,"fallback");
    assert.deepEqual(copies.fallback,{kind:"present",bytes:legacy});
    tab.adoptBaseline("fallback",legacy);
  }
  const generation=Symbol(),save=(tab:typeof a,title:string,revision:number)=>
    tab.save("fallback",{document:f.doc,generation,revision,names:{title}},f.vault);
  const [winner,stale]=await Promise.allSettled([save(a,"first version",1),save(b,"stale version",1)]);
  assert.deepEqual(winner,{status:"fulfilled",value:{generation,revision:1}});
  assert.equal(stale.status,"rejected");
  assert(stale.reason instanceof SaveConflictError);
  assert.equal(JSON.parse(storage.getItem(manualKey)!).title,"first version");
  assert.equal(b.baseline("fallback"),legacy);

  await save(a,"second version",2);
  assert.equal(JSON.parse(storage.getItem(manualKey)!).title,"second version");
  const copy=(await b.inspect()).copies.fallback;
  assert.equal(copy.kind,"present");
  b.adoptBaseline("fallback",copy.bytes);
  await save(b,"reopened version",3);
  assert.equal(JSON.parse(storage.getItem(manualKey)!).title,"reopened version");
});

test("a browser without Web Locks can read the legacy copy without writing it",async()=>{
  const storage=memoryStorage(),f=frame(),legacy=JSON.stringify(f.doc);
  storage.setItem(manualKey,legacy);
  const copies=openLocalBoardCopies({
    localStorage:storage,
    indexedDB:{open(){throw new Error("IndexedDB denied");}} as unknown as IDBFactory,
    navigator:{},
  },new AbortController().signal);
  assert.deepEqual((await copies.inspect()).copies.fallback,{kind:"present",bytes:legacy});
  assert.equal(copies.target(1,undefined,"fallback"),undefined);
  assert(copies.fallbackReadOnly());
  copies.adoptBaseline("fallback",legacy);
  await assert.rejects(copies.save("fallback",{document:f.doc,generation:Symbol(),revision:1},f.vault),/无法锁定/);
  assert.equal(storage.getItem(manualKey),legacy);
});

test("damaged manual copy reopens its previous committed project without granting overwrite access",async()=>{
  const storage=memoryStorage(),f=frame();
  const host={localStorage:storage,indexedDB:{open(){throw new Error("denied");}} as unknown as IDBFactory,
    navigator:{locks:memoryLocks()}};
  const writer=openLocalBoardCopies(host,new AbortController().signal);
  await writer.inspect();
  const snapshot={document:f.doc,generation:Symbol(),revision:1};
  await writer.save("fallback",{...snapshot,names:{title:"first"}},f.vault);
  await writer.save("fallback",{...snapshot,names:{title:"second"}},f.vault);
  await writer.save("fallback",{...snapshot,names:{title:"second"}},f.vault);
  storage.setItem(manualKey,"{");
  const reader=openLocalBoardCopies(host,new AbortController().signal);
  const copy=await reader.readCopy("fallback",(await reader.inspect()).copies.fallback);
  assert(copy?.recovered);
  assert.equal(copy.project.title,"first");
  await assert.rejects(reader.save("fallback",snapshot,f.vault),SaveConflictError);
  assert.equal(storage.getItem(manualKey),"{");
});

for(const lost of ["document","assets","pointer","metadata","document with journal"])test("recover a local checkpoint with damaged "+lost,async()=>{
  const entry="/rescue",key="mg-canvas:workspace-local:"+entry,storage=memoryStorage();
  const store=localWorkspace(storage,memoryLocks(key),entry),f=frame();
  const head=(token:string):WorkspaceHead=>({version:1,token,camera:f.camera,androidBoardId:"original"});
  const full={document:true,assets:true},docOnly={document:true,assets:false};
  const edited=(id:string)=>({...f,doc:{...f.doc,id}});
  await store.write(null,head("first"),f,full);
  await store.write("first",head("second"),edited("second"),docOnly);
  await store.write("second",head("third"),edited("third"),lost==="assets"?full:docOnly);
  await assert.rejects(store.write("third",head("bad"),edited(""),docOnly));
  assert.equal((await store.read())?.head.token,"third");
  if(lost==="document with journal"){
    const closing=new WorkspaceRecovery(entry,storage,()=>edited("last"),()=>{},()=>false);
    await closing.prepare(Promise.resolve({...store,write:()=>new Promise<boolean>(()=>{})}));
    closing.activate(true);closing.changed();assert(closing.protectExit());
  }
  const pointer=JSON.parse(storage.getItem(key)!);
  if(lost==="assets")storage.setItem(key+":"+pointer.slot,"{");
  else if(lost==="pointer")storage.setItem(key,"{");
  else if(lost==="metadata")storage.setItem(key,JSON.stringify({...pointer,head:{...pointer.head,camera:null}}));
  else storage.setItem(key+":doc:"+pointer.docSlot,"{");
  const values=()=>Array.from({length:storage.length},(_,i)=>storage.getItem(storage.key(i)!));
  const original=values();
  const recovery=new WorkspaceRecovery(entry,storage,()=>f,()=>{},()=>false);
  const copy=await recovery.prepare(Promise.resolve(store));
  assert.equal(copy?.project.document.id,lost==="document with journal"?"last":lost==="metadata"?"third":"second");
  assert.equal(copy?.head.androidBoardId,undefined);
  assert(recovery.rescued);
  recovery.activate(true,true);recovery.changed();recovery.flush(true);await turn();
  assert.equal(recovery.state,"unavailable");
  assert.deepEqual(values(),original);
  recovery.dispose();
});

test("an invalid final edit cannot displace a recoverable exit journal",async()=>{
  const storage=memoryStorage(),{store}=memoryBackend();
  let current=frame();
  const writer=new WorkspaceRecovery("/journal",storage,()=>current,()=>{},()=>false);
  await writer.prepare(Promise.resolve({...store,write:()=>new Promise<boolean>(()=>{})}));
  writer.activate(false,true);assert(writer.protectExit());
  const record=storage.getItem(storage.key(0)!);
  current={...current,doc:{...current.doc,scriptObjects:{ids:{missing:"便签01"},last:{"便签":1}}}};
  writer.changed();assert.equal(writer.protectExit(),false);
  assert.equal(storage.getItem(storage.key(0)!),record);
  const restart=new WorkspaceRecovery("/journal",storage,()=>current,()=>{},()=>false);
  const restored=await restart.prepare(Promise.resolve(store));
  assert.deepEqual(restored?.project.document,frame().doc);
  restart.dispose();
});

function memoryBackend(){
  let data:WorkspaceData|undefined;
  const calls:WorkspaceChanges[]=[];
  const store:WorkspaceStore={read:async()=>data,write:async(base,head,f,changes)=>{
    if((data?.head.token??null)!==base)return false;
    calls.push(changes);data={head,project:{document:f.doc,assets:[]}};return true;
  }};
  return {store,calls};
}

test("phone checkpoints coalesce one edit and immediately drain new drafts queued behind a write",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"],now:10000});
  const {store,calls}=memoryBackend(),gate=Promise.withResolvers<void>();
  let f=frame(),started=0;
  const w=new WorkspaceRecovery("/phone",memoryStorage(),()=>f,()=>{},()=>false);
  await w.prepare(Promise.resolve({...store,write:async(...args)=>{
    started++;await gate.promise;return store.write(...args);
  }}));
  w.activate(false,false,true);
  w.changed();w.changed();await turn();
  assert.equal(started,1);
  f={...f,draft:{target:{kind:"label",id:"label"},value:"候选",start:0,end:2}};
  w.changed();gate.resolve();await turn();
  assert.equal(started,2);
  assert.deepEqual(calls,[{document:true,assets:true},{document:false,assets:false}]);
  assert.deepEqual((await store.read())?.head.draft,f.draft);
  w.dispose();
});

test("hidden phone exit journal survives death with a stuck checkpoint and does not replace a peer",async()=>{
  for(const peer of [false,true]){
    const {store}=memoryBackend(),storage=memoryStorage();
    let f=frame();
    const w=new WorkspaceRecovery("/phone",storage,()=>f,()=>{},()=>false);
    await w.prepare(Promise.resolve({...store,write:(...args)=>args[0]===null?store.write(...args):new Promise<boolean>(()=>{})}));
    w.activate(false,false,true);w.changed();await turn();
    const saved=await store.read();
    f={...f,doc:{...f.doc,id:"moved"}};
    w.changed();await turn();
    f={...f,draft:{target:{kind:"label",id:"label"},value:"候选",start:0,end:2}};
    w.changed();assert(w.protectExit());
    if(peer)await store.write(saved!.head.token,{...saved!.head,token:"peer"},frame(),{document:true,assets:true});
    const restarted=new WorkspaceRecovery("/phone",storage,()=>f,()=>{},()=>false);
    const recovered=await restarted.prepare(Promise.resolve(store));
    assert.equal(recovered?.project.document.id,peer?frame().doc.id:"moved");
    assert.deepEqual(recovered?.head.draft,peer?undefined:f.draft);
    restarted.dispose();
  }
});

test("a quota error preserves the committed checkpoint without polling until another edit",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"],now:10000});
  const backend=memoryBackend();
  let attempts=0,blocked=false,f=frame();
  const store:WorkspaceStore={...backend.store,write:async(...args)=>{
    attempts++;
    if(blocked)throw new DOMException("full","QuotaExceededError");
    return backend.store.write(...args);
  }};
  const writer=new WorkspaceRecovery("/quota",undefined,()=>f,()=>{},()=>false);
  await writer.prepare(Promise.resolve(store));writer.activate(false);
  writer.changed();writer.flush();await turn();
  const durable=await store.read();
  blocked=true;f={...f,doc:{...f.doc,theme:"new"}};
  writer.changed();writer.flush();await turn();
  assert.equal(writer.state,"quota");assert.equal(await store.read(),durable);
  t.mock.timers.tick(20000);await turn();
  writer.flush(true);await turn();
  assert.equal(attempts,2);
  blocked=false;f={...f,doc:{...f.doc,theme:"next"}};
  writer.changed();t.mock.timers.tick(300);await turn();
  assert.equal(attempts,3);assert.equal(writer.state,"saved");
  assert.equal((await store.read())?.project.document.theme,"next");
  writer.dispose();
});

test("unmount releases a delayed backend or read without adopting a checkpoint or scheduling a write",async()=>{
  for(const delayAt of ["open","read"]){
    let closes=0,reads=0,release!:()=>void;
    const blocked=new Promise<void>(done=>{release=done;}),backend=memoryBackend();
    const store:WorkspaceStore={...backend.store,close:()=>{closes++;},read:async()=>{
      reads++;if(delayAt==="read")await blocked;return backend.store.read();
    }};
    const writer=new WorkspaceRecovery("/disposed",undefined,()=>assert.fail("late capture"),()=>assert.fail("late notification"),()=>false);
    const prepare=writer.prepare(delayAt==="open"?blocked.then(()=>store):Promise.resolve(store));
    await turn();writer.dispose();release();assert.equal(await prepare,undefined);
    writer.activate(true,true);writer.changed();writer.flush(true);writer.dispose();
    assert.equal(reads,delayAt==="read"?1:0);assert.equal(closes,1);assert.deepEqual(backend.calls,[]);
  }
});

for(const preceding of ["success","failure"])test("unmount drains the final draft after preceding write "+preceding,async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"],now:10000});
  const backend=memoryBackend();
  let release!:()=>void,closes=0,first=true,detached=false,f=frame();
  const store:WorkspaceStore={...backend.store,close:()=>{closes++;},write:async(...args)=>{
    if(first){
      first=false;await new Promise<void>(done=>{release=done;});
      if(preceding==="failure")throw new Error("interrupted first write");
    }
    return backend.store.write(...args);
  }};
  // Even when the synchronous storage fallback is unavailable, allow the final IDB write to finish.
  const writer=new WorkspaceRecovery("/draft",undefined,()=>{assert.ok(!detached);return f;},
    ()=>assert.ok(!detached),()=>false);
  await writer.prepare(Promise.resolve(store));writer.activate(false);
  writer.changed();writer.flush();
  f={...f,draft:{target:{kind:"text",id:"draft",at:{x:10,y:20}},value:"重挂载前的草稿",start:2,end:2}};
  writer.changed();writer.dispose();detached=true;writer.dispose();
  writer.changed();writer.activate(false,true);release();await turn();
  t.mock.timers.tick(6000);await turn();
  assert.equal(closes,1);assert.deepEqual((await store.read())?.head.draft,f.draft);
  const full={document:true,assets:true};
  assert.deepEqual(backend.calls,preceding==="success"?[full,{document:false,assets:false}]:[full]);
  assert.equal(writer.pending,false);
});

test("unmount of an untouched or already durable editor closes once without a new save",async()=>{
  for(const edited of [false,true]){
    const backend=memoryBackend();let closes=0;
    const store={...backend.store,close:()=>{closes++;}},f=frame();
    const writer=new WorkspaceRecovery("/idle",memoryStorage(),()=>f,()=>{},()=>false);
    await writer.prepare(Promise.resolve(store));writer.activate(false);
    if(edited){writer.changed();writer.flush();await turn();}
    writer.dispose();writer.dispose();writer.changed();writer.flush(true);
    assert.equal(closes,1);assert.equal(backend.calls.length,edited?1:0);
  }
});
test("coalesced writes keep images, document and metadata independent, and never write an untouched starting board",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"],now:10000});
  const {store,calls}=memoryBackend();let f=frame(),busy=true;
  const writer=new WorkspaceRecovery("/editor",memoryStorage(),()=>f,()=>{},()=>busy);
  await writer.prepare(Promise.resolve(store));writer.activate(false);
  t.mock.timers.tick(3000);assert.deepEqual(calls,[]);
  for(let i=0;i<40;i++){f={...f,doc:{...f.doc,theme:"edit-"+i}};writer.changed();t.mock.timers.tick(40);}
  assert.equal(calls.length,0);busy=false;t.mock.timers.tick(400);await turn();
  assert.deepEqual(calls,[{document:true,assets:true}]);
  const original=f.doc;
  f={...f,doc:{...original,theme:"new"}};writer.changed();writer.flush();await turn();
  f={...f,doc:original};writer.changed();writer.flush();await turn();
  f={...f,draft:{target:{kind:"text",id:"new",at:{x:1,y:2}},value:"草稿",start:2,end:2}};writer.changed();
  f={...f,camera:{offset:{x:7.25,y:-30},zoom:.8}};writer.flush();await turn();
  assert.deepEqual(calls.slice(1),[{document:true,assets:false},{document:true,assets:false},{document:false,assets:false}]);
  assert.deepEqual((await store.read())?.head.draft,f.draft);
});
test("an edit keeps its original deadline while the viewport moves and captures the camera at save time",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"],now:10000});
  const {store,calls}=memoryBackend(),storage=memoryStorage();let f=frame();
  const w=new WorkspaceRecovery("/edit",storage,()=>f,()=>{},()=>false);
  await w.prepare(Promise.resolve(store));w.activate(false);
  const pan=()=>{f={...f,camera:{offset:{x:f.camera.offset.x+3,y:-4},zoom:f.camera.zoom+.01}};};
  pan();t.mock.timers.tick(2000);assert.equal(w.state,"ready");assert.deepEqual(calls,[]);
  f={...f,doc:{...f.doc,theme:"edited"}};w.changed();
  for(let i=0;i<6;i++){pan();t.mock.timers.tick(40);}
  assert(w.pending);assert.deepEqual(calls,[]);
  pan();const atSave=f.camera;t.mock.timers.tick(40);await turn();
  assert.equal((await store.read())?.project.document,f.doc);assert.deepEqual((await store.read())?.head.camera,atSave);
  pan();t.mock.timers.tick(2000);w.flush(true);assert(w.protectExit());
  assert(!w.pending);assert.equal(calls.length,1);assert.equal(storage.length,0);
  assert.deepEqual((await store.read())?.head.camera,atSave);
});
test("a last-moment undo is recovered even if a previous document write was still in flight when the page closed",async()=>{
  const {store}=memoryBackend(),storage=memoryStorage();let f=frame();
  let hold=false,release!:()=>void;
  const delayed:WorkspaceStore={read:store.read,write:async(...args)=>{
    if(hold)await new Promise<void>(done=>{release=done;});return store.write(...args);
  }};
  const writer=new WorkspaceRecovery("/edit",storage,()=>f,()=>{},()=>false);
  await writer.prepare(Promise.resolve(delayed));writer.activate(false);
  writer.changed();writer.flush();await turn();const original=f.doc;
  hold=true;f={...f,doc:{...original,theme:"intermediate"}};writer.changed();writer.flush();
  f={...f,doc:original,camera:{offset:{x:40.5,y:27.2},zoom:1.25}};writer.changed();
  assert(writer.protectExit());release();await turn();
  assert.equal((await store.read())?.project.document.theme,"intermediate");
  const reload=new WorkspaceRecovery("/edit",storage,()=>f,()=>{},()=>false);
  const restored=await reload.prepare(Promise.resolve(store));writer.conflict();
  assert.deepEqual(restored?.project.document,original);assert.deepEqual(restored?.head.camera,f.camera);
});
test("restoring and focusing an unchanged draft never takes the write token from another tab",async()=>{
  const {store,calls}=memoryBackend();
  let f:WorkspaceFrame={...frame(),draft:{target:{kind:"text",id:"new",at:{x:2,y:9}},value:"继续输入",start:1,end:3}};
  const first=new WorkspaceRecovery("/editor",memoryStorage(),()=>f,()=>{},()=>false);
  await first.prepare(Promise.resolve(store));first.activate(false,true);first.flush();await turn();
  const second=new WorkspaceRecovery("/editor",memoryStorage(),()=>f,()=>{},()=>false);
  await second.prepare(Promise.resolve(store));second.activate(true);
  f={...f,camera:structuredClone(f.camera),draft:structuredClone(f.draft)};
  second.changed();second.flush();await turn();assert.equal(calls.length,1);
  f={...f,draft:{...f.draft!,value:"继续输入字",start:2}};first.changed();first.flush();await turn();
  assert.equal(first.state,"saved");assert.equal((await store.read())?.head.draft?.start,2);
});
test("old tabs and stale exit journals cannot replace a later durable head",async()=>{
  const {store}=memoryBackend(),storage=memoryStorage();let a=frame(),b=a;
  const open=(capture:()=>WorkspaceFrame)=>new WorkspaceRecovery("/canvas",storage,capture,()=>{},()=>false);
  const older=open(()=>a),newer=open(()=>b);
  for(const w of [older,newer]){await w.prepare(Promise.resolve(store));w.activate(false);}
  b={...b,doc:{...b.doc,theme:"winner"}};newer.changed();newer.flush();await turn();
  a={...a,doc:{...a.doc,theme:"stale"}};older.changed();assert(older.protectExit());await turn();
  assert.equal(older.state,"conflict");
  assert.equal((await open(()=>a).prepare(Promise.resolve(store)))?.project.document.theme,"winner");
});
test("malformed workspace metadata never authorizes a write over an unreadable snapshot",async()=>{
  const f=frame(),w=new WorkspaceRecovery("/edit",memoryStorage(),()=>f,()=>{},()=>false);
  const head:WorkspaceHead={version:1,token:"abc",camera:f.camera};
  assert.equal(checkedHead({...head,camera:{...f.camera,zoom:.01}}).camera.zoom,.01);
  for(const zoom of [0,-1,NaN,Infinity])assert.throws(()=>checkedHead({...head,camera:{...f.camera,zoom}}));
  assert.throws(()=>checkedHead({...head,draft:{target:{kind:"text",id:"x"},value:"",start:2,end:3}}));
  const target={kind:"cell",id:"table",row:1,col:0};
  const draft={target,value:"确认",start:0,end:2};
  assert.deepEqual(checkedHead({...head,draft}).draft,draft);
  assert.throws(()=>checkedHead({...head,draft:{...draft,target:{...target,row:-1}}}));
  for(const removed of [
    {kind:"matrix-cell",id:"cell",mapId:"map",rootId:"root",columnId:"column",rowSlot:1},
    {kind:"tree-cell",id:"cell",mapId:"map",rootId:"root",columnId:"column",header:false},
  ])assert.throws(()=>checkedHead({...head,draft:{...draft,target:removed}}));
  let writes=0;
  await assert.rejects(()=>w.prepare(Promise.resolve({read:async()=>{throw Error("corrupt");},write:async()=>{writes++;return true;}})));
  w.activate(false,true);w.flush();assert.equal(writes,0);assert.equal(w.protectExit(),false);
});
test("sibling drafts preserve insertion before a topic and accept existing drafts without a position",()=>{
  const head:WorkspaceHead={version:1,token:"abc",camera:frame().camera};
  const draft={target:{kind:"sibling",id:"new",mapId:"map",relativeTo:"existing"},value:"议程",start:0,end:2};
  assert.deepEqual(checkedHead({...head,draft}).draft,draft);
  const before={...draft,target:{...draft.target,before:true}};
  assert.deepEqual(checkedHead({...head,draft:before}).draft,before);
  assert.throws(()=>checkedHead({...head,draft:{...draft,target:{...draft.target,before:"true"}}}));
});
