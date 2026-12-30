import assert from "node:assert/strict";
import {test} from "node:test";
import {setImmediate} from "node:timers/promises";
import type {Plugin,TFile} from "obsidian";
import {watchPreview} from "../obsidian-plugin/src/preview-pool.ts";

function fixture(){
  const file={path:"Plan.mgcanvas",stat:{ctime:10,mtime:10,size:4}} as TFile;
  const listeners=new Map<string,Set<()=>void>>();
  const on=(name:string,callback:()=>void)=>{
    let set=listeners.get(name);
    if(!set)listeners.set(name,set=new Set());
    set.add(callback);
    return ()=>set.delete(callback);
  };
  const emit=(name:string)=>listeners.get(name)?.forEach(callback=>callback());
  const offref=(dispose:()=>void)=>dispose();
  const paints:(()=>void)[]=[];
  const observed=new Set<HTMLElement>();
  let notify:(entries:unknown[])=>void;
  const counts={observers:0,reads:0,themes:0,active:0,peak:0,dark:false};
  const doc={
    hidden:false,body:{classList:{contains:()=>counts.dark}},
    addEventListener:on,
    removeEventListener:(name:string,callback:()=>void)=>listeners.get(name)?.delete(callback),
    defaultView:{
      requestAnimationFrame(callback:()=>void){paints.push(callback);},
      IntersectionObserver:class {
        constructor(cb:typeof notify){notify=cb;counts.observers++;}
        observe(el:HTMLElement){observed.add(el);}
        unobserve(el:HTMLElement){observed.delete(el);}
        disconnect(){observed.clear();}
      },
    },
  };
  const workspace={on,offref};
  const vault={
    on:(name:string,callback:(file:TFile)=>void)=>on(name,()=>callback(file)),offref,
    getFileByPath:(path:string)=>file.path===path?file:null,
    async readBinary(){return Uint8Array.of(++counts.reads,0,0,0).buffer;},
  };
  const plugin={app:{vault,workspace}} as unknown as Plugin;
  function mount(){
    const el={ownerDocument:doc,isConnected:true} as unknown as HTMLElement;
    const data:number[]=[],errors:string[]=[];
    let finish:(()=>void)|undefined,retry:(()=>void)|undefined,shown=false;
    function ready(){
      if(finish)counts.active--;
      finish?.();
      finish=undefined;
    }
    const dispose=watchPreview(plugin,el,file,{
      start(bytes,done){
        data.push(new Uint8Array(structuredClone(bytes,{transfer:[bytes]}))[0]);
        assert.equal(bytes.byteLength,0);
        finish=done;
        shown=true;
        counts.peak=Math.max(counts.peak,++counts.active);
      },
      clear(){ready();shown=false;},
      theme(){if(shown)counts.themes++;},
      error(message,again){errors.push(message);retry=again;},
    });
    return {el,data,errors,dispose,ready,retry:()=>retry?.(),shown:()=>shown};
  }
  const show=(items:ReturnType<typeof mount>[],isIntersecting=true)=>
    notify(items.map(({el:target})=>({target,isIntersecting})));
  async function paint(){
    assert.equal(paints.length,1);
    paints.shift()!();
    await setImmediate();
  }
  return {file,vault,doc,emit,listeners,observed,paints,counts,mount,show,paint};
}

test("a long note shares observers and repeated file reads across independent transferred previews",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"]});
  const {mount,counts,listeners,observed,show,paint,emit,paints}=fixture();
  const all=Array.from({length:1000},mount),visible=all.slice(0,12);
  assert.equal(counts.observers,1);
  assert.equal(listeners.get("modify")?.size,1);
  assert.equal(listeners.get("css-change")?.size,1);
  assert.equal(counts.reads,0);
  show(visible);
  await paint();
  await paint();
  assert.equal(paints.length,0);
  for(let n=2;n<visible.length;n++){
    visible[n-2].ready();
    await paint();
  }
  visible.forEach(entry=>entry.ready());
  assert.equal(counts.peak,2);
  assert.equal(counts.reads,1);
  for(const entry of visible)assert.deepEqual(entry.data,[1]);
  emit("css-change");
  counts.dark=true;
  emit("css-change");
  emit("css-change");
  assert.equal(counts.themes,12);
  for(let n=0;n<50;n++)emit("modify");
  t.mock.timers.tick(499);
  assert.equal(paints.length,0);
  t.mock.timers.tick(1);
  for(const entry of visible){await paint();entry.ready();}
  for(const entry of visible)assert.deepEqual(entry.data,[1,2]);
  assert.equal(counts.reads,2);
  assert(all.slice(12).every(entry=>!entry.data.length));
  all.forEach(entry=>entry.dispose());
  assert.equal(observed.size,0);
  for(const set of listeners.values())assert.equal(set.size,0);
  t.mock.timers.tick(15000);
  assert.equal(paints.length,0);
});

test("fast scrolling cancels unstarted and loading previews, keeps a warm frame only for the grace period",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const {mount,show,paint,paints,counts,doc,emit}=fixture();
  const all=Array.from({length:60},mount),last=all.at(-1)!;
  show(all);
  await paint();
  show(all.slice(0,-1),false);
  await paint();
  last.ready();
  assert.equal(counts.active,0);
  assert(!all[0].shown());
  assert(all.slice(1,-1).every(entry=>!entry.data.length));
  show([last],false);
  t.mock.timers.tick(950);
  show([last]);
  t.mock.timers.tick(100);
  assert(last.shown());
  assert.equal(paints.length,0);
  doc.hidden=true;
  emit("visibilitychange");
  t.mock.timers.tick(3200);
  assert(!last.shown());
  doc.hidden=false;
  emit("visibilitychange");
  await paint();
  assert.deepEqual(last.data,[1,2]);
  all.forEach(entry=>entry.dispose());
});

test("a same-stamp modification and a destroyed widget invalidate an unfinished shared read",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const {vault,mount,show,paint,counts,emit}=fixture();
  const a=mount(),b=mount();
  const read=vault.readBinary;
  const delayed=Promise.withResolvers<ArrayBuffer>();
  let reads=0;
  vault.readBinary=()=>{reads++;return delayed.promise;};
  show([a,b]);
  await paint();
  await paint();
  assert.equal(reads,1);
  emit("modify");
  b.dispose();
  vault.readBinary=read;
  t.mock.timers.tick(500);
  await paint();
  delayed.resolve(Uint8Array.of(99).buffer);
  await setImmediate();
  assert.deepEqual(a.data,[1]);
  assert.deepEqual(b.data,[]);
  a.dispose();
  assert.equal(counts.active,0);
});

test("failures are retryable, detaching one transfer never corrupts a sibling or populates an oversized cache",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const {vault,mount,show,paint}=fixture();
  const a=mount(),b=mount(),c=mount();
  vault.readBinary=async()=>{throw Error("offline");};
  show([a]);
  await paint();
  assert.match(a.errors[0],/offline/);
  const pending=Promise.withResolvers<ArrayBuffer>();
  let reads=0;
  vault.readBinary=()=>{reads++;return pending.promise;};
  a.retry();
  show([b]);
  await paint();
  await paint();
  assert.equal(reads,1);
  const large=new Uint8Array(9*1024*1024);
  large[0]=7;
  pending.resolve(large.buffer);
  await setImmediate();
  assert.deepEqual(a.data,[7]);
  assert.deepEqual(b.data,[7]);
  assert.equal(large.byteLength,0);
  vault.readBinary=async()=>Uint8Array.of(8).buffer;
  a.ready();b.ready();
  show([c]);
  await paint();
  assert.deepEqual(c.data,[8]);
  a.dispose();b.dispose();c.dispose();
});
