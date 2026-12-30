import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {readObsidianBoard} from "../app/obsidian-board-input.ts";
import {demo} from "../app/demo.ts";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProject} from "../platform/project.ts";
import {blankBoard} from "../platform/project-format.ts";
import {encodeProjectArchive,projectArchiveWire,readRecoverableProjectInput} from "../platform/project-archive.ts";
import type {ProjectWork} from "../platform/project-worker.ts";

const utf8=(text:string)=>new TextEncoder().encode(text);

function observeWorker(t:TestContext,silent=false){
  const state={created:0,terminated:0,requests:[] as ProjectWork[]};
  class WorkerDouble{
    constructor(){state.created++;}
    onerror?:(event:Event)=>void;
    postMessage(request:ProjectWork){
      state.requests.push(request);
      // A worker blocked by its host uses the normal validated fallback.
      if(!silent)queueMicrotask(()=>this.onerror?.(new Event("error",{cancelable:true})));
    }
    terminate(){state.terminated++;}
  }
  for(const [key,value] of [["Worker",WorkerDouble],["__PROJECT_WORKER_SOURCE__",""]] as const){
    const before=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if(before)Object.defineProperty(globalThis,key,before);else Reflect.deleteProperty(globalThis,key);});
  }
  return state;
}

test("small Obsidian JSON boards open and recover even when workers never respond",{timeout:3000},async t=>{
  const worker=observeWorker(t,true);
  const blank=new Uint8Array(blankBoard("空白"));
  const legacy=utf8("\uFEFF \r\n\t"+encodeProject(demo,new AssetVault()));
  const damaged=utf8(JSON.stringify({format:"mg-canvas.project",version:3,id:"test",objects:[
    {id:"kept",kind:"shape",at:{x:0,y:0},label:"保留"},
    {id:"broken",kind:"shape",at:{x:100,y:0},width:-1},
  ]}));
  for(const bytes of [blank,legacy,damaged]){
    const opened=await readObsidianBoard(bytes,t.signal);
    assert.deepEqual(opened,await readRecoverableProjectInput(bytes));
    if(bytes===damaged)assert(opened.rescueIssues?.some(row=>row.objectId==="broken"));
  }
  const corrupt=blank.slice();
  corrupt[corrupt.indexOf(0xe7)]=0xff;
  await assert.rejects(readObsidianBoard(corrupt,t.signal),TypeError);
  assert.equal(worker.created,0);
});

test("large JSON, ZIP and encoded ZIP inputs retain worker validation and the original byte view",async t=>{
  const worker=observeWorker(t);
  const archive=await encodeProjectArchive(demo,new AssetVault());
  const zip=new Uint8Array(await archive.arrayBuffer());
  assert(zip.length<64*1024);
  const wire=await projectArchiveWire(archive);
  const embedded=utf8(JSON.stringify({format:"mg-canvas.project",version:3,id:"board",objects:[],
    assets:[{id:"zip",base64:wire.slice(wire.indexOf("\n")+1)}]}));
  const large=utf8(encodeProject(demo,new AssetVault())+" ".repeat(65*1024));
  const encrypted=Uint8Array.of(0x89,0x4d,0x47,0x43,0x45,0x0d,0x0a,0x1a);
  const inputs=[zip,large,embedded,utf8(wire),utf8(JSON.stringify(wire)),encrypted];
  for(const bytes of inputs){
    const before=bytes.slice();
    const [actual,expected]=await Promise.allSettled([readObsidianBoard(bytes,t.signal),readRecoverableProjectInput(bytes)]);
    assert.deepEqual(actual,expected);
    if(bytes===zip||bytes===large)assert.equal(actual.status,"fulfilled");
    if(bytes===encrypted)assert.equal(actual.status,"rejected");
    const request=worker.requests.at(-1);
    assert(request?.kind==="read"&&request.rescue);
    assert.strictEqual(request.encoded,bytes);
    assert.deepEqual(bytes,before);
  }
  assert.equal(worker.created,inputs.length);
  assert.equal(worker.terminated,inputs.length);
});

test("cancellation terminates a stalled archive worker and prevents opening an already cancelled board",async t=>{
  const worker=observeWorker(t,true);
  const controller=new AbortController();
  const reading=readObsidianBoard(Uint8Array.of(80,75,3,4),controller.signal);
  assert.equal(worker.created,1);
  controller.abort();
  await assert.rejects(reading,{name:"AbortError"});
  assert.equal(worker.terminated,1);
  await assert.rejects(readObsidianBoard(new Uint8Array(blankBoard("取消")),controller.signal),{name:"AbortError"});
  assert.equal(worker.created,1);
});
