import {test} from "node:test";
import assert from "node:assert/strict";
import {BoardDownloads} from "../app/board-downloads.ts";
import {projectDownload} from "../app/project-transfer.ts";
import {createHistory} from "../core/history.ts";
import {blobBytes} from "../platform/blob.ts";
import {decodeProject} from "../platform/project.ts";
import type {ProjectWork} from "../platform/project-worker.ts";
import {cacheFixture} from "./fixtures/cache-images.ts";
import {mixed} from "./fixtures/mixed.ts";

test("Blob inputs preserve subarray limits and snapshot shared memory",async()=>{
  for(const buffer of [new ArrayBuffer(6),new SharedArrayBuffer(6)]){
    const source=new Uint8Array(buffer);
    source.set([1,2,3,4,5,6]);
    const bytes=blobBytes(source.subarray(2,5));
    if(buffer instanceof SharedArrayBuffer)source.fill(0);
    else assert.equal(bytes.buffer,buffer);
    assert.deepEqual([...await new Blob([bytes]).bytes()],[3,4,5]);
  }
});

test("each requested download clicks a link while a version reuses bytes through cancellation and expiry",t=>{
  const clicks:{url:string;name:string}[]=[],created:Blob[]=[],revoked:string[]=[];
  let removed=0,encoded=0,timerId=0;
  const timers=new Map<number,()=>void>();
  t.mock.method(globalThis,"setTimeout",(callback:()=>void,delay:number)=>{
    assert.equal(delay,30_000);timers.set(++timerId,callback);return timerId;
  });
  t.mock.method(globalThis,"clearTimeout",(id:number)=>{timers.delete(id);});
  t.mock.method(URL,"createObjectURL",(blob:Blob)=>{created.push(blob);return "blob:"+created.length;});
  t.mock.method(URL,"revokeObjectURL",(url:string)=>revoked.push(url));
  const previous=Object.getOwnPropertyDescriptor(globalThis,"document");
  Object.defineProperty(globalThis,"document",{configurable:true,value:{
    body:{append(){}},
    createElement(){return {href:"",download:"",click(){clicks.push({url:this.href,name:this.download});},remove(){removed++;}};}
  }});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,"document",previous);else Reflect.deleteProperty(globalThis,"document");});
  const exports=new BoardDownloads(),revised={...mixed},encode=()=>{encoded++;return "project";};
  exports.download(mixed,"legacy","application/json","first.mgcanvas",encode);
  assert(exports.repeat(mixed,"legacy","second.mgcanvas"));
  exports.download(mixed,"legacy","application/json","third.mgcanvas",encode);
  assert.equal(encoded,1);assert.equal(created.length,1);assert.equal(timers.size,1);
  assert.deepEqual(clicks.map(click=>click.url),["blob:1","blob:1","blob:1"]);
  assert.deepEqual(clicks.map(click=>click.name),["first.mgcanvas","second.mgcanvas","third.mgcanvas"]);
  assert.equal(removed,3);
  const expire=timers.values().next().value!;
  exports.download(revised,"legacy","application/json","revised.mgcanvas",encode);
  const workerOutput=new Blob(["project"],{type:"application/json"});
  exports.download(mixed,"editable","application/json","editable.mgcanvas",()=>workerOutput);
  exports.download(mixed,"editable","application/json","repeat.mgcanvas",()=>assert.fail("re-encoded project"));
  assert.equal(created.length,3);
  assert.strictEqual(created[2],workerOutput);
  expire();assert.deepEqual(revoked,["blob:1"]);assert(!exports.repeat(mixed,"legacy","later.mgcanvas"));
  exports.download(mixed,"legacy","application/json","later.mgcanvas",encode);
  assert.equal(encoded,3);
  exports.dispose();assert.equal(timers.size,0);
  assert.deepEqual(revoked,["blob:1","blob:2","blob:3","blob:4"]);
});

test("a failed private export worker retries with the captured original image and still validates other callers",async t=>{
  const {document,vault}=cacheFixture(true),{doc}=createHistory(document);
  const [id]=Object.keys(doc.assets),original=vault.get(id)!.bytes;
  const globals=["Worker","__PROJECT_WORKER_SOURCE__"] as const;
  const previous=globals.map(key=>Object.getOwnPropertyDescriptor(globalThis,key));
  let sent=false,terminated=false;
  class FailingWorker {
    onerror?:(event:Event)=>void;
    postMessage(request:ProjectWork){
      assert(request.kind==="write");
      assert.strictEqual(request.doc,doc);
      assert.deepEqual(request.assets.get(id),original);
      sent=true;
      vault.retain(new Set());
      queueMicrotask(()=>this.onerror?.(new Event("error",{cancelable:true})));
    }
    terminate(){terminated=true;}
  }
  t.after(()=>{
    globals.forEach((key,index)=>{
      const descriptor=previous[index];
      if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);
    });
  });
  Object.defineProperty(globalThis,"Worker",{configurable:true,value:FailingWorker});
  Object.defineProperty(globalThis,"__PROJECT_WORKER_SOURCE__",{configurable:true,value:""});
  const signal=new AbortController().signal;
  const blob=await projectDownload(doc,vault,{title:"原图快照"},"legacy",signal);
  const restored=decodeProject(await blob.text());
  assert(sent&&terminated);assert.equal(vault.get(id),undefined);
  assert.equal(restored.title,"原图快照");
  assert.deepEqual(restored.document,doc);
  assert.deepEqual(restored.assets[0].bytes,Uint8Array.from(original));
  const invalid={...doc,order:[...doc.order,...doc.order]};
  await assert.rejects(projectDownload(invalid,vault,{},"legacy",signal));
});
