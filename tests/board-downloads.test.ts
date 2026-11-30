import {test} from "node:test";
import assert from "node:assert/strict";
import {BoardDownloads} from "../app/board-downloads.ts";
import {mixed} from "./fixtures/mixed.ts";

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
