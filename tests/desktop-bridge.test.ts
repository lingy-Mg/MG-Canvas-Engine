import assert from "node:assert/strict";
import {getEventListeners} from "node:events";
import {setImmediate} from "node:timers/promises";
import {test} from "node:test";
import {createDesktopBridge,publishDesktopBoard} from "../app/desktop-bridge.ts";
import {receiveProjectBuffer,type ProjectBufferDelivery} from "../app/project-buffer.ts";
import {chooseRecovery} from "../app/recovery-dialog.ts";
import type {CanvasTools} from "../platform/canvas-tools.ts";
import {PROJECT_TRANSFER_CHUNK} from "../platform/project-archive.ts";
import {passwordProblem} from "../app/board-security.ts";

test("the desktop directory coalesces edits and clears protected boards without transmitting objects",async()=>{
  const lifetime=new AbortController(),first=Promise.withResolvers<void>(),updates:unknown[]=[];
  let current:{boardId:string;sessionId:string;revision:string;title:string}|null=
    {boardId:"board",sessionId:"page",revision:"page.0",title:"未命名"};
  const schedule=publishDesktopBoard(()=>current,lifetime.signal,async<T>(name:string,args?:unknown)=>{
    assert.equal(name,"desktop_board_state");
    updates.push(args);
    if(updates.length===1)await first.promise;
    return undefined as T;
  });
  await setImmediate();
  current={...current,revision:"page.1"};schedule();
  current={...current,revision:"page.2"};schedule();
  first.resolve();await setImmediate();
  schedule();await setImmediate();
  assert.equal(updates.length,2);
  assert.deepEqual(updates[1],{board:current});
  current=null;schedule();await setImmediate();
  assert.deepEqual(updates[2],{board:null});
  lifetime.abort();
});

test("a routed job cannot run on another opening of the same board",async()=>{
  const lifetime=new AbortController(),done=Promise.withResolvers<unknown>();
  const bridge=createDesktopBridge(async<T>(name:string,args?:unknown)=>{
    if(name==="desktop_next")return {action:"call",id:"job",args:{name:"canvas_edit",arguments:{},
      boardId:"same",sessionId:"previous"}} as T;
    done.resolve(args);lifetime.abort();
    return undefined as T;
  });
  bridge({ready:Promise.resolve(),signal:lifetime.signal,tools:{} as CanvasTools,
    board:()=>({boardId:"same",sessionId:"current",revision:"current.1",title:"未命名"}),
    open:async()=>({ok:false}),snapshot:()=>({ok:false})});
  assert.equal((await done.promise as {result:{code:string}}).result.code,"STALE");
});

test("password prompts preserve Unicode, spaces and reject short or mismatched entries",()=>{
  const phrase="  画板 début 2026 🐦";
  assert.equal(passwordProblem(phrase,phrase.normalize("NFD")),undefined);
  assert.ok(passwordProblem(phrase,phrase.trim()));
  assert.ok(passwordProblem("短密码","短密码"));
  assert.ok(passwordProblem(" ".repeat(17)," ".repeat(17)));
  assert.ok(passwordProblem("图".repeat(1500),"图".repeat(1500)));
});

test("encrypted startup waits for authentication before reading either snapshot",async()=>{
  const signal=new AbortController(),done=Promise.withResolvers<unknown>(),calls:string[]=[];
  const bridge=createDesktopBridge(async<T>(command:string,args?:unknown)=>{
    calls.push(command);
    if(command==="desktop_next")return {action:"open",id:"job",args:{fileId:"sealed",firstFrame:true,fileName:"private.mgcanvas",
      encrypted:true,hasData:true,startupPrefix:42,restoreLast:true,placementKey:"9".repeat(64)}} as T;
    if(command==="desktop_unlock_project")return {hasData:true,recovery:{draft:{value:"draft"},copyOnly:false}} as T;
    if(command==="desktop_project_data")return new Uint8Array([(args as {recovery?:boolean}).recovery?2:1]).buffer as T;
    if(command==="desktop_complete"){done.resolve(args);signal.abort();return undefined as T;}
    throw new Error(command);
  });
  bridge.prime();
  await setImmediate();
  assert.deepEqual(calls,["desktop_next"]);
  bridge({ready:Promise.resolve(),signal:signal.signal,tools:{} as CanvasTools,snapshot:()=>({ok:false}),
    open:async locked=>{
      assert.equal(locked.read,undefined);assert.equal(locked.startup,undefined);
      assert.equal(locked.placementKey,"9".repeat(64));
      const entry=await locked.unlock!("test passphrase");
      assert.equal(entry.placementKey,locked.placementKey);
      assert.equal(entry.restoreLast,true);
      assert.deepEqual(calls,["desktop_next","desktop_unlock_project"]);
      assert.equal((await (await entry.read!()).bytes())[0],1);
      assert.equal((await (await entry.recovery!.read() as Blob).bytes())[0],2);
      return {ok:true};
    }});
  assert.deepEqual(await done.promise,{id:"job",result:{ok:true}});
});

test("recovery choices release both listeners after closing or losing the workbench",async()=>{
  class Dialog extends EventTarget{
    open=false;
    returnValue="";
    showModal(){this.open=true;}
    close(value:string){this.open=false;this.returnValue=value;this.dispatchEvent(new Event("close"));}
  }
  const dialog=new Dialog();
  const workbench=new AbortController();
  const choose=(signal=workbench.signal)=>chooseRecovery(dialog as unknown as HTMLDialogElement,signal);
  const listeners=(signal=workbench.signal)=>[getEventListeners(dialog,"close").length,getEventListeners(signal,"abort").length];
  for(let i=0;i<25;i++){
    const pending=choose();
    assert.deepEqual(listeners(),[1,1]);
    dialog.close("cancel");
    assert.equal(await pending,"cancel");
    assert.deepEqual(listeners(),[0,0]);
  }
  const interrupted=choose();
  workbench.abort();
  assert.equal(await interrupted,"cancel");assert.equal(dialog.open,false);
  assert.deepEqual(listeners(),[0,0]);
  assert.equal(await choose(),"cancel");assert.equal(dialog.open,false);
  const next=new AbortController(),restored=choose(next.signal);
  dialog.close("restore");
  assert.equal(await restored,"restore");assert.deepEqual(listeners(next.signal),[0,0]);
});

test("desktop delivery waits for a ready mount and acknowledges a pulled job once",async()=>{
  const next=Promise.withResolvers<unknown>(),done=Promise.withResolvers<unknown>();
  const firstReady=Promise.withResolvers<void>(),secondReady=Promise.withResolvers<void>();
  const first=new AbortController(),second=new AbortController();
  let polls=0,dispatches=0;
  const attach=createDesktopBridge(async<T>(command:string,args?:unknown)=>{
    if(command==="desktop_next"){polls++;return await next.promise as T;}
    assert.equal(command,"desktop_complete");
    second.abort();
    done.resolve(args);
    return undefined as T;
  });
  const callbacks={
    tools:{} as CanvasTools,
    open:async()=>{throw new Error("Unexpected open");},
    snapshot:()=>{dispatches++;return {ok:true,revision:"second"};},
  };
  attach({...callbacks,signal:first.signal,ready:firstReady.promise,snapshot:()=>{throw new Error("Unmounted receiver");}});
  await setImmediate();
  assert.equal(polls,0);
  firstReady.resolve();
  await setImmediate();
  assert.equal(polls,1);
  first.abort();
  attach({...callbacks,signal:second.signal,ready:secondReady.promise});
  next.resolve({id:"in-flight",action:"snapshot",args:{}});
  await setImmediate();
  assert.equal(dispatches,0);
  secondReady.resolve();
  assert.deepEqual(await done.promise,{id:"in-flight",result:{ok:true,revision:"second"}});
  assert.equal(polls,1);
  assert.equal(dispatches,1);
});

test("a blank startup falls through to the normal poll only after the editor is ready",async()=>{
  const ready=Promise.withResolvers<void>(),controller=new AbortController();
  const calls:unknown[]=[];
  const attach=createDesktopBridge(async<T>(command:string,args?:unknown)=>{
    assert.equal(command,"desktop_next");
    calls.push(args);
    if(!args)controller.abort();
    return null as T;
  });
  attach.prime();
  attach({signal:controller.signal,ready:ready.promise,tools:{} as CanvasTools,
    open:async()=>({ok:true}),snapshot:()=>({ok:true})});
  await setImmediate();
  assert.deepEqual(calls,[{prefetch:true}]);
  ready.resolve();
  await setImmediate();
  assert.deepEqual(calls,[{prefetch:true},undefined]);
});

test("early polling overlaps mount, delivers once after ready and reuses the initial file",async()=>{
  const controller=new AbortController(),ready=Promise.withResolvers<void>(),done=Promise.withResolvers<unknown>();
  const calls:string[]=[];
  const attach=createDesktopBridge(async<T>(command:string,args?:unknown)=>{
    calls.push(command);
    if(command==="desktop_next")return {id:"early",action:"open",args:{fileName:"board.mgcanvas",
      fileId:"a",firstFrame:true,hasData:true,startupPrefix:5000000}} as T;
    if(command==="desktop_project_data"){
      assert.equal((args as {startupTail:boolean}).startupTail,true);
      return new TextEncoder().encode("manifest").buffer as T;
    }
    controller.abort();done.resolve(args);return undefined as T;
  });
  attach.prime();attach.prime();
  await setImmediate();
  assert.deepEqual(calls,["desktop_next","desktop_project_data"]);
  attach({signal:controller.signal,ready:ready.promise,tools:{} as CanvasTools,snapshot:()=>({ok:true}),
    open:async source=>{
      calls.push("install");
      assert.equal(await (await source.read!()).text(),"manifest");
      return {ok:true};
    }});
  await setImmediate();assert.equal(calls.length,2);
  ready.resolve();
  assert.deepEqual(await done.promise,{id:"early",result:{ok:true}});
  assert.deepEqual(calls,["desktop_next","desktop_project_data","install","desktop_complete"]);
});

test("WebView2 delivery checks token and size, releases the mapping and allows a chunked retry",async()=>{
  type Listener=(event:ProjectBufferDelivery)=>void;
  let listener:Listener|undefined,released=0;
  const host={
    addEventListener(_type:string,fn:Listener){listener=fn;},
    removeEventListener(_type:string,fn:Listener){assert.equal(fn,listener);listener=undefined;},
    releaseBuffer(bytes:ArrayBuffer){bytes.transfer();released++;}
  };
  const deliver=async(token:string)=>{
    const bytes=new Uint8Array([1,2,3]).buffer;
    listener!({additionalData:{mgProject:"unrelated"},getBuffer(){throw Error("wrong job");}});
    listener!({additionalData:{mgProject:token},getBuffer:()=>bytes});
    return new Uint8Array([1]).buffer;
  };
  const data=await receiveProjectBuffer(3,deliver,host);
  assert.deepEqual(new Uint8Array(data!),new Uint8Array([1,2,3]));
  assert.equal(await receiveProjectBuffer(4,deliver,host),undefined);
  assert.equal(released,2);
  assert.equal(await receiveProjectBuffer(3,async()=>new Uint8Array([0]).buffer,host),undefined);
  assert.equal(await receiveProjectBuffer(3,async()=>{throw Error("unsupported");},host),undefined);
  assert.equal(await receiveProjectBuffer(51*1024*1024,deliver,host),undefined);
  assert.equal(released,2);assert.equal(listener,undefined);
});

test("a split startup reads the ZIP tail first and stays one resource chunk ahead of demand",async()=>{
  const controller=new AbortController(),done=Promise.withResolvers<unknown>(),parts:string[]=[];
  const chunk=PROJECT_TRANSFER_CHUNK,size=2*chunk+6;
  const attach=createDesktopBridge(async<T>(command:string,args?:unknown)=>{
    if(command==="desktop_next")return {id:"open",action:"open",args:{fileName:"board.mgcanvas",fileId:"board",
      firstFrame:true,hasData:true,startupPrefix:size,placementKey:"a".repeat(64)}} as T;
    if(command==="desktop_project_data"){
      const {startupTail,startupOffset}=args as {startupTail?:boolean;startupOffset?:number};
      const part=startupTail?"tail":String(startupOffset);
      parts.push(part);
      return new TextEncoder().encode(part).buffer as T;
    }
    controller.abort();done.resolve(args);return undefined as T;
  });
  attach({signal:controller.signal,tools:{} as CanvasTools,ready:Promise.resolve(),snapshot:()=>({ok:true}),
    open:async request=>{
      assert.deepEqual(parts,[]);
      assert.equal(request.placementKey,"a".repeat(64));
      assert.equal(request.startup?.prefixSize,size);
      assert.equal(await (await request.read!()).text(),"tail");
      assert.deepEqual(parts,["tail"]);
      const prefix=await request.startup!.readPrefix(0);
      assert(prefix instanceof Blob);
      assert.equal(await prefix.text(),"0");
      assert.strictEqual(await request.startup!.readPrefix(0),prefix);
      assert.deepEqual(parts,["tail","0",String(chunk)]);
      assert.equal(await (await request.startup!.readPrefix(chunk) as Blob).text(),String(chunk));
      assert.equal(await (await request.startup!.readPrefix(2*chunk) as Blob).text(),String(2*chunk));
      return {ok:true};
    }});
  assert.deepEqual(await done.promise,{id:"open",result:{ok:true}});
  assert.deepEqual(parts,["tail","0",String(chunk),String(2*chunk)]);
});

test("an interrupted import can resume after remount without repeating a completed job",async()=>{
  const first=new AbortController(),second=new AbortController();
  const opening=Promise.withResolvers<void>(),done=Promise.withResolvers<void>();
  const completions:unknown[]=[];
  let attempts=0,reads=0;
  let delivered:Blob|undefined;
  const attach=createDesktopBridge(async<T>(command:string,args?:unknown)=>{
    if(command==="desktop_next")return {id:"open",action:"open",args:{fileName:"C:\\board.mgcanvas",encoded:"fixture",fileId:"open-file",
      recovery:{hasData:true,draft:null,copyOnly:true}}} as T;
    if(command==="desktop_project_data"){
      assert.deepEqual(args,{fileId:"open-file",revision:undefined,recovery:true});
      reads++;
      return new TextEncoder().encode("recovered").buffer as T;
    }
    completions.push(args);
    if(completions.length===1)throw Error("Acknowledgement interrupted");
    second.abort();
    done.resolve();
    return undefined as T;
  });
  const callbacks={ready:Promise.resolve(),tools:{} as CanvasTools,snapshot:()=>({ok:true})};
  attach({...callbacks,signal:first.signal,open:async({recovery})=>{
    attempts++;
    const data=await recovery?.read();
    assert(data instanceof Blob);
    delivered=data;
    opening.resolve();
    await new Promise<void>(resolve=>first.signal.addEventListener("abort",()=>resolve(),{once:true}));
    first.signal.throwIfAborted();
    return {ok:true};
  }});
  await opening.promise;
  first.abort();
  attach({...callbacks,signal:second.signal,open:async({fileName,encoded,fileId,recovery})=>{
    attempts++;
    assert.equal(fileName,"board.mgcanvas");
    assert.equal(encoded,"fixture");
    assert.equal(fileId,"open-file");
    assert(recovery?.copyOnly);
    assert.equal(recovery.draft,undefined);
    const data=await recovery.read();
    assert.strictEqual(data,delivered);
    assert(data instanceof Blob);
    assert.equal(await data.text(),"recovered");
    return {ok:true};
  }});
  await done.promise;
  assert.equal(attempts,2);
  assert.equal(reads,1);
  assert.deepEqual(completions,[{id:"open",result:{ok:true}},{id:"open",result:{ok:true}}]);
});
