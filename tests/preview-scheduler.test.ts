import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {PreviewScheduler} from "../app/preview-scheduler.ts";

function browser(t:TestContext){
  const prior=Object.getOwnPropertyDescriptor(globalThis,"window");
  const callbacks:IdleRequestCallback[]=[],cancelled:number[]=[];
  const state={now:0,remaining:20,input:false};
  const win={
    performance:{now:()=>state.now},
    navigator:{scheduling:{isInputPending:({includeContinuous}:{includeContinuous:boolean})=>includeContinuous&&state.input}},
    requestIdleCallback:(cb:IdleRequestCallback)=>callbacks.push(cb)-1,
    cancelIdleCallback:(id:number)=>cancelled.push(id)
  };
  Object.defineProperty(globalThis,"window",{configurable:true,value:win});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,"window",prior);
    else Reflect.deleteProperty(globalThis,"window");
  });
  // Keep cancelled callbacks available to simulate stale browser deliveries.
  const run=(id:number)=>callbacks[id]({didTimeout:false,timeRemaining:()=>state.remaining});
  return {callbacks,cancelled,state,win,run};
}

test("candidate discovery and all draws share one two-millisecond idle slice",t=>{
  const {callbacks,state,run}=browser(t);
  const previews=new PreviewScheduler();
  let draws=0;
  previews.schedule(shouldYield=>{
    if(!draws)state.now+=1.5;
    while(draws<6&&!shouldYield()){draws++;state.now+=.5;}
    return draws<6;
  });
  run(0);assert.equal(draws,1);
  run(0);assert.equal(draws,1);
  run(1);assert.equal(draws,5);
  run(2);assert.equal(draws,6);
  assert.equal(callbacks.length,3);
});

test("continuations wait for the display opportunity and can be cancelled there",t=>{
  const {win,run,callbacks}=browser(t);
  const frames:FrameRequestCallback[]=[],stopped:number[]=[];
  Object.assign(win,{requestAnimationFrame:(cb:FrameRequestCallback)=>frames.push(cb)-1,
    cancelAnimationFrame:(id:number)=>stopped.push(id)});
  const previews=new PreviewScheduler();
  let calls=0;
  previews.schedule(()=>{calls++;return true;});
  run(0);assert.equal(callbacks.length,1);
  frames[0](0);assert.equal(callbacks.length,2);assert.equal(calls,1);
  run(1);previews.cancel();frames[1](1);
  assert.equal(callbacks.length,2);assert.deepEqual(stopped,[1]);
});

test("pending continuous input and shrinking browser deadlines take priority over previews",t=>{
  const {callbacks,state,run}=browser(t);
  const previews=new PreviewScheduler();
  let calls=0;
  previews.schedule(shouldYield=>{
    calls++;
    assert(!shouldYield());
    if(calls===1)state.input=true;
    else state.remaining=.5;
    assert(shouldYield());
    return calls<2;
  });
  state.input=true;run(0);assert.equal(calls,0);
  state.input=false;run(1);assert.equal(calls,1);
  run(2);assert.equal(calls,1);
  state.input=false;run(3);assert.equal(calls,2);
  assert.equal(callbacks.length,4);
});

test("replacing, cancelling and disposing work cannot restart stale tasks or affect another editor",t=>{
  const {callbacks,cancelled,run}=browser(t);
  const first=new PreviewScheduler(),second=new PreviewScheduler();
  const stale=()=>assert.fail("stale preview");
  first.schedule(stale);
  second.schedule(stale);
  first.schedule(shouldYield=>{
    first.schedule(stale);
    assert(shouldYield());
    return true;
  });
  run(0);run(2);
  second.dispose();second.schedule(stale);
  first.cancel();
  run(1);run(3);
  assert.deepEqual(cancelled,[0,1,3]);
  first.schedule(shouldYield=>{
    first.dispose();
    assert(shouldYield());
    return true;
  });
  run(4);
  assert.equal(callbacks.length,5);
});

test("a busy page stops retrying, missing input hints are optional and no idle API means no warmup",t=>{
  const {callbacks,state,win,run}=browser(t);
  const previews=new PreviewScheduler();
  let calls=0;
  const step=()=>{calls++;return false;};
  state.remaining=2;previews.schedule(step);
  for(let i=0;i<5;i++)run(i);
  assert.equal(calls,0);assert.equal(callbacks.length,5);
  state.remaining=8;Reflect.deleteProperty(win.navigator,"scheduling");
  previews.schedule(step);run(5);assert.equal(calls,1);
  Reflect.deleteProperty(win,"requestIdleCallback");
  previews.schedule(step);assert.equal(calls,1);assert.equal(callbacks.length,6);
});
