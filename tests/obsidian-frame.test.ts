import assert from "node:assert/strict";
import {getEventListeners} from "node:events";
import {test} from "node:test";
import {BoardFrame} from "../obsidian-plugin/src/frame.ts";
import type {FromBoard,ToBoard} from "../platform/obsidian/protocol.ts";

// Keep both event targets alive when a frame migrates, as Obsidian does.
function host(){
  const sizes=new Set<()=>void>(),mutations=new Set<()=>void>();
  function observer(callbacks:Set<()=>void>){
    return class {
      callback:()=>void;
      constructor(callback:()=>void){this.callback=callback;}
      observe(){callbacks.add(this.callback);}
      disconnect(){callbacks.delete(this.callback);}
    };
  }
  const win=Object.assign(new EventTarget(),{
    setTimeout,clearTimeout,ResizeObserver:observer(sizes),MutationObserver:observer(mutations),
  });
  const doc=Object.assign(new EventTarget(),{
    defaultView:win,hidden:true,body:{},
    createElement(){
      return Object.assign(new EventTarget(),{
        ownerDocument:this,isConnected:true,contentWindow:{},clientWidth:640,clientHeight:360,
        setAttribute(){},remove(){this.isConnected=false;},
      });
    },
  });
  return {doc,win,sizes,mutations};
}

async function mount({doc,win}:ReturnType<typeof host>){
  const counts={releases:0,interrupts:0};
  const workbench={
    async acquire(){return new Uint8Array();},
    page(){return new Blob(["preview"]);},
    release(){counts.releases++;},
  };
  const container={ownerDocument:doc,appendChild(){}};
  const frame=new BoardFrame(container as never,new ArrayBuffer(4),{
    workbench:workbench as never,preview:false,dark:false,
    onStartupIssue(){},onInterrupted(){counts.interrupts++;},
  });
  await Promise.resolve();
  const iframe=frame.iframe;
  function connect(){
    const messages:ToBoard[]=[];
    const port={
      closed:false,fail:false,
      close(){this.closed=true;},
      onmessage:undefined as ((event:{data:FromBoard})=>void)|undefined,
      postMessage(message:ToBoard){
        if(this.fail)throw new Error("port unavailable");
        messages.push(message);
      },
    };
    win.dispatchEvent(Object.assign(new Event("message"),{
      source:iframe.contentWindow,ports:[port],data:{type:"mg-connect"},
    }));
    const receive=(data:FromBoard)=>port.onmessage!({data});
    receive({type:"ready"});
    receive({type:"loaded"});
    return {port,messages,receive};
  }
  return {frame,iframe,counts,connect};
}

test("repeated moves during hidden startup release the original document listener and resize observer",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const from=host(),to=host();
  for(let i=0;i<50;i++){
    const {frame,iframe,counts}=await mount(from);
    t.mock.timers.tick(12000);
    assert.equal(getEventListeners(from.doc,"visibilitychange").length,1);
    assert.equal(from.sizes.size,1);
    Object.assign(iframe,{ownerDocument:to.doc});
    iframe.dispatchEvent(new Event("load"));
    assert(frame.disposed);
    frame.destroy();
    assert.deepEqual(counts,{releases:1,interrupts:1});
    assert.equal(getEventListeners(iframe,"load").length,0);
    for(const window of [from,to]){
      assert.equal(getEventListeners(window.doc,"visibilitychange").length,0);
      assert.equal(getEventListeners(window.win,"message").length,0);
      assert.equal(window.sizes.size,0);
    }
  }
});

test("a late successful handshake immediately stops waiting for a hidden leaf to become visible",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const from=host();
  const {frame,connect}=await mount(from);
  t.mock.timers.tick(12000);
  assert.equal(from.sizes.size,1);
  const {port}=connect();
  assert.equal(getEventListeners(from.doc,"visibilitychange").length,0);
  assert.equal(from.sizes.size,0);
  assert(!frame.disposed);
  frame.destroy();
  assert(port.closed);
});

test("snapshot observers release on synchronous send failure, final reply and detach",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const from=host();
  const {frame,iframe,connect}=await mount(from);
  const {port,messages,receive}=connect();
  port.fail=true;
  await assert.rejects(frame.snapshot(),/port unavailable/);
  assert.equal(from.mutations.size,0);
  port.fail=false;
  const success=frame.snapshot();
  const request=messages.at(-1)!;
  assert(request.type==="snapshot");
  receive({type:"snapshot",id:request.id,revision:1,data:new ArrayBuffer(4)});
  assert.equal((await success).revision,1);
  assert.equal(from.mutations.size,0);
  const pending=[frame.snapshot(),frame.snapshot()];
  assert.equal(from.mutations.size,1);
  Object.assign(iframe,{contentWindow:{}});
  for(const callback of from.mutations)callback();
  await Promise.all(pending.map(p=>assert.rejects(p,/已关闭/)));
  assert.equal(from.mutations.size,0);
  frame.destroy();
  assert(port.closed);
  t.mock.timers.tick(60000);
});
