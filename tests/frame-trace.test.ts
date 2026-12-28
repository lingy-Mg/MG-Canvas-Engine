import {test} from "node:test";
import assert from "node:assert/strict";
import {FrameTrace,longFramePrefix} from "../app/frame-trace.ts";

const entries=()=>performance.getEntriesByType("measure")
  .filter(entry=>entry.name.startsWith(longFramePrefix)) as PerformanceMeasure[];
function sample(trace:FrameTrace,timestamp:number,request:number|undefined,start:number,work:number,expectedGap?:number){
  return trace.record(timestamp,request,{start,scene:start,cache:start,query:start,canvas:start+work,end:start+work},
    {phase:"pan",paint:"full",cache:"none",zoom:1,canvasGroups:41,cacheGroups:0,selected:0},expectedGap);
}

test("the meter can reuse timings from frames below the long-frame threshold",()=>{
  const trace=new FrameTrace();
  const frame=trace.record(120,114,{start:121.25,scene:122,cache:123,query:124,canvas:126,end:128},
    {phase:"drag",paint:"full",cache:"none",zoom:1.25,canvasGroups:41,cacheGroups:0,selected:1});
  assert.equal(frame.phase,"drag");
  assert.equal(frame.zoom,1.25);
  assert.equal(frame.queuedMs,7.3);
  assert.equal(frame.workMs,6.8);
  assert.equal(entries().length,0);
});

test("isolated refreshes capture a 45 ms wait, combined response or callback without a preceding interval",t=>{
  const trace=new FrameTrace();
  t.after(()=>trace.dispose());
  sample(trace,100,60,105,1);
  trace.pause();
  sample(trace,141,123,143,25);
  trace.pause();
  sample(trace,200,undefined,202,45);
  const [wait,combined,draw]=entries().map(entry=>entry.detail);
  assert.equal(wait.gapMs,undefined);
  assert.equal(wait.inputGapMs,undefined);
  assert.equal(wait.queuedMs,45);
  assert.equal(wait.rafDelayMs,5);
  assert.equal(combined.queuedMs,20);
  assert.equal(combined.current.workMs,25);
  assert.equal(combined.requestToEndMs,45);
  assert.equal(draw.current.canvasMs,45);
  assert.equal(draw.requestToEndMs,undefined);
});

test("frame times distinguish request gaps, callback starts and rAF timestamps across pauses",t=>{
  const trace=new FrameTrace();
  t.after(()=>trace.dispose());
  sample(trace,100,95,102,8);
  sample(trace,145,120,148,5);
  const first=entries()[0].detail;
  assert.equal(first.gapMs,45);
  assert.equal(first.inputGapMs,10);
  assert.equal(first.queuedMs,28);
  assert.equal(first.rafDelayMs,3);
  assert.equal(first.callbackGapMs,46);
  assert.equal(first.previous.workMs,8);
  // A late request can still be slow on its own. Do not charge it for the pause.
  sample(trace,320,255,322,5);
  const resumed=entries()[1].detail;
  assert.equal(resumed.inputGapMs,102);
  assert.equal(resumed.queuedMs,67);
  assert.equal(resumed.gapMs,undefined);
  assert.equal(resumed.previous,undefined);
  sample(trace,480,475,481,3);
  assert.equal(entries().length,2);
});

test("frame caps allow normal waits without hiding expensive work",t=>{
  const trace=new FrameTrace();
  t.after(()=>trace.dispose());
  for(const expected of [1000/60,1000/30,40]){
    trace.pause();
    sample(trace,100,100-expected,100,7,expected);
    sample(trace,100+expected,107,100+expected,7,expected);
  }
  assert.equal(entries().length,0);
  trace.pause();
  sample(trace,180,180,180,45,40);
  assert.equal(entries()[0].detail.current.workMs,45);
  assert.equal(entries()[0].detail.expectedGapMs,40);
});

test("long frame records retain phase costs and the preceding frame, without unbounded history",()=>{
  const trace=new FrameTrace();
  const info={phase:"zoom",paint:"bitmap",cache:"rebuild",zoom:.24,canvasGroups:0,cacheGroups:500,selected:0};
  function record(start:number,work:number){
    trace.record(start,start-2,{start,scene:start+2,cache:start+work-4,query:start+work-3,canvas:start+work-2,end:start+work},info);
  }
  try{
    record(100,65);record(166,12);
    const follow=entries()[1];
    assert.equal(follow.detail.gapMs,66);
    assert.equal(follow.detail.previous.cacheMs,59);
    assert.equal(follow.detail.current.workMs,12);
    for(let frame=0;frame<20;frame++)record(200+frame*100,70);
    assert.equal(entries().length,16);
    trace.pause();
    record(2400,12);
    assert.equal(entries().length,16);
  }finally{
    trace.dispose();
  }
  assert.equal(entries().length,0);
});
