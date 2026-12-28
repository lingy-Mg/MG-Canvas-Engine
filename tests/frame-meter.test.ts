import {test} from "node:test";
import assert from "node:assert/strict";
import {FrameMeter,frameColumns,type FrameMeterView} from "../app/frame-meter.ts";

test("one slow frame stays at the bottom of its column and the chart",()=>{
  const samples=[
    {at:4110,interval:16},{at:4126,interval:16},
    {at:4950,interval:824},{at:4966,interval:16},{at:4982,interval:16},
    {at:4998,interval:16}
  ];
  const plot=frameColumns(samples,5000,20);
  assert.deepEqual(plot.columns,[{x:17,interval:16},{x:19,interval:824}]);
  assert.deepEqual(plot.lowest,{x:19,interval:824});
});

test("the minimum scrolls left and expires by timestamp",()=>{
  const samples=[{at:6000,interval:270},{at:6800,interval:16},{at:12001,interval:14}];
  assert.deepEqual(frameColumns(samples,6000,148).lowest,{x:147,interval:270});
  assert.deepEqual(frameColumns(samples,7000,148).lowest,{x:123,interval:270});
  assert.deepEqual(frameColumns(samples,12001,148).lowest,{x:19,interval:16});
  assert.equal(frameColumns(samples,20000,148).lowest,undefined);
});

test("rates and long frame counts include every sample, even in a single chart column",()=>{
  const detail={phase:"zoom",zoom:.8,queuedMs:37,workMs:2.4};
  const rows=[
    {at:999,interval:750},{at:1000,interval:80,detail},
    {at:6900,interval:50},{at:6910,interval:10},{at:6930,interval:20},{at:7001,interval:71}
  ];
  const plot=frameColumns(rows,7000,1);
  assert.equal(plot.columns.length,1);
  assert.deepEqual(plot.stats,{recent:"37.5",average:"25.0",count:4,long:2,peak:60,slowest:detail});
  assert.equal(frameColumns(rows,7001,1).stats?.slowest,undefined);
  assert.equal(frameColumns(rows,14000,280).stats,undefined);
});

test("idle and isolated repaints keep the previous reading until the next measured interval",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  let now=0;
  t.mock.method(performance,"now",()=>now);
  const reports:FrameMeterView[]=[];
  const meter=new FrameMeter(view=>reports.push(view));
  const tick=(ms:number)=>{now+=ms;t.mock.timers.tick(ms);};
  const render=()=>{meter.request();meter.rendered(now,meter.started());};
  render();
  tick(50);render();
  tick(80);
  const result=reports.at(-1)!;
  assert.equal(result.minimum,"20.0 FPS · 50.0 ms");
  assert.equal(result.marker?.late,true);
  tick(900);
  assert.equal(reports.at(-1)?.state,"空闲");
  render();tick(130);
  assert.equal(reports.at(-1)?.minimum,result.minimum);
  tick(900);render();
  tick(10);render();tick(120);
  assert.equal(reports.at(-1)?.minimum,"100.0 FPS · 10.0 ms");
  assert.equal(reports.at(-1)?.stats?.long,0);
  assert.equal(reports.at(-1)?.marker?.late,false);
  meter.setCap("30");
  assert.equal(reports.at(-1)?.stats,undefined);
  meter.dispose();
});

test("disposing the meter cancels pending reports and stops new samples",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const reports:string[]=[];
  const meter=new FrameMeter(view=>reports.push(view.state));
  meter.request();meter.rendered(16,meter.started());
  t.mock.timers.tick(120);
  assert.deepEqual(reports,["实时"]);
  meter.request();meter.rendered(32,meter.started());
  meter.request();
  meter.dispose();
  meter.request();
  assert.equal(meter.started(),undefined);
  t.mock.timers.tick(1000);
  assert.deepEqual(reports,["实时"]);
});
