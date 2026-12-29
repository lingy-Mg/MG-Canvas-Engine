import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runDiskTool} from "../app/desktop-disk-tools.ts";
import {sheetLayout} from "../app/app-snapshot.ts";
import {parseTimes} from "../app/runtime-sheet.ts";
import {readProjectInput} from "../platform/project-archive.ts";
import {sampleAppSheet} from "../features/interaction-snapshot.ts";
import type {ShapeObject} from "../core/document.ts";

async function fixture(script?:string){
  const ops=JSON.parse(readFileSync(new URL("../skills/mg-canvas-diagrams/examples/runtime-ops.json",import.meta.url),"utf8"));
  ops.pop();
  const button=ops.at(-1).config;
  if(script)button.script=script;
  const result=await runDiskTool("new",{arguments:{operations:ops}},new Uint8Array());
  return (await readProjectInput(await result.output!.bytes())).document;
}
const owner="counter",world={x:-200,y:20,width:470,height:124};
const doc=await fixture();
const demo=await fixture(doc.objects.counter.interaction!.script!.replace("app(","app(8,")+"\nframe.move(record,event.time * 10,0)");

test("snapshots sort isolated events, include same-instant changes and preserve sample order without committing writes",()=>{
  const start=structuredClone(demo);
  const request={owner,times:[6,0,2,3,3],events:[
    {event:"publish",time:6},{event:"qty",value:"4",time:3},{event:"press",time:1},{event:"press",time:3}
  ]};
  const result=sampleAppSheet(demo,request);
  assert.equal(result.plannedWrites,1);
  assert.equal(result.duration,8);
  assert.equal(result.playing,true);
  assert.deepEqual(result.samples.map(shot=>shot.values.get("meter")),[100,0,20,100,100]);
  assert.deepEqual(result.samples.map(shot=>shot.displays.get("badge")),["5 / 5","0 / 5","1 / 5","5 / 5","5 / 5"]);
  assert.deepEqual(result.samples.map(shot=>(shot.objects.get("record") as ShapeObject).at.x),[532,472,492,502,502]);
  assert.deepEqual(demo,start);
  assert.deepEqual(sampleAppSheet(demo,{owner,times:[6]}).samples[0].values.get("meter"),0);
  const stopped=sampleAppSheet(doc,{owner,times:[0],events:[{event:"press"},{event:"@publish"},{event:"reset"}]});
  assert.equal(stopped.playing,false);
  assert.equal(stopped.plannedWrites,1);
  assert.equal(stopped.samples[0].values.get("meter"),0);
  assert.equal((doc.objects.record as ShapeObject).label,"未提交");
});

test("timeline snapshots support paused sampling and reject application events",async()=>{
  const timeline=await fixture("timeline(4)\nframe.move(record,event.time*10,0)\nframe.visible(record,event.playing)");
  const shots=sampleAppSheet(timeline,{owner,playing:false,times:[0,4]});
  assert.deepEqual(shots.samples.map(shot=>shot.hidden.has("record")),[true,true]);
  assert.ok(!sampleAppSheet(timeline,{owner,times:[4]}).samples[0].hidden.has("record"));
  assert.throws(()=>sampleAppSheet(timeline,{owner,times:[0],events:[{event:"press"}]}),/时间轴/);
});

test("invalid sampling parameters and unavailable objects fail before rendering, with original event indices",()=>{
  for(const args of [{times:[]},{times:[-1]},{times:[NaN]},{times:Array(13).fill(0)},{columns:2},{maxEdge:127},{maxEdge:2049},
    {world:{...world,width:0}},{events:Array(17).fill({event:"press"})},{events:[{event:"press",time:4}]},{region:world},{owner:"meter"}])
    assert.throws(()=>sampleAppSheet(demo,{owner,times:[0],...args}),{code:"INVALID"});
  assert.throws(()=>sampleAppSheet(demo,{owner,times:[4,8.1,2]}),{path:"arguments.times[1]"});
  assert.throws(()=>sampleAppSheet(demo,{owner,times:[8,0],events:[{event:"press",time:7},{event:"publish",time:2}]}),
    {path:"arguments.events[1]",message:/2 秒/});
  assert.throws(()=>sampleAppSheet(demo,{owner,times:[0]},{hidden:new Set([owner])}),{code:"CONFLICT"});
  assert.throws(()=>sampleAppSheet(demo,{owner,times:[0]},{available:id=>id!=="record"}),/用|锁定|隐藏/);
  assert.throws(()=>sampleAppSheet(demo,{owner:"unknown",times:[0]}),{code:"NOT_FOUND"});
  assert.throws(()=>sampleAppSheet(doc,{owner,times:[0],playing:true}),/无时钟/);
  assert.throws(()=>sampleAppSheet({...doc,order:Array(10001).fill("record")},{owner,times:Array(12).fill(0)}),{code:"TOO_LARGE"});
});

test("fixed world camera and optional grid stay within PNG budget",()=>{
  for(let count=1;count<=12;count++){
    const {width,height,scale,tileWidth,tileHeight,offset,rows,columns}=sheetLayout(world,count,1280);
    assert.ok(width<=1280&&height<=1280&&columns<=4&&rows*columns>=count);
    assert.ok(Math.abs(offset.x+(world.x+world.width/2)*scale-tileWidth/2)<1e-6);
    assert.ok(Math.abs(offset.y+(world.y+world.height/2)*scale-tileHeight/2)<1e-6);
  }
  assert.equal(sheetLayout(world,6,1024,3).rows,2);
  assert.throws(()=>sheetLayout(world,12,128),{code:"TOO_LARGE"});
});

test("preview hides sensitive inputs, observes visibility gates and rejects a hidden or locked source",async()=>{
  const board=structuredClone(demo);
  const amount=board.objects.amount;
  assert.equal(amount.kind,"shape");
  const privateItem={...amount,id:"secretField",label:"验证码",interaction:{version:2 as const,kind:"text" as const,value:"123456"}};
  const gated={...amount,id:"gateField",label:"条件显示",interaction:{...amount.interaction!,
    aliases:{gate:{id:"amount"}},settings:{when:"2",hide:true as const}}};
  const copy={...board,objects:{...board.objects,secretField:privateItem,gateField:gated},order:[...board.order,"secretField","gateField"]};
  const {samples}=sampleAppSheet(copy,{owner,times:[0,1],events:[{event:"qty",value:"2",time:1}]});
  assert.deepEqual(samples.map(shot=>shot.hidden.has("gateField")),[true,false]);
  assert.deepEqual(samples.map(shot=>shot.objects.get("secretField")?.interaction?.value),["••••","••••"]);
  assert.equal(privateItem.interaction.value,"123456");
  const sensitive={...board,objects:{...board.objects,amount:{...amount,label:"一次性验证码"}}};
  assert.throws(()=>sampleAppSheet(sensitive,{owner,times:[0]}),{code:"CONFLICT",message:/敏感/});
  const locked={...board,layerLocks:{baseVersion:10 as const,ids:[owner]}};
  assert.throws(()=>sampleAppSheet(locked,{owner,times:[0]}),{code:"CONFLICT"});
  assert.throws(()=>sampleAppSheet(demo,{owner,times:[0]},{hidden:new Set(["record"])}),/锁定|隐藏|不可用/);
  const timeline=await fixture("timeline(4) frame.move(record,number(qty.value),0)");
  assert.throws(()=>sampleAppSheet(timeline,{owner,times:[0]},{hidden:new Set(["amount"])}),{code:"CONFLICT"});
});

test("F2 accepts Chinese punctuation and decimals and identifies the invalid time",()=>{
  assert.deepEqual(parseTimes(" 0，.25 7、3.61,4；8 ",8),[0,.25,7,3.61,4,8]);
  assert.throws(()=>parseTimes("2，9",8),/第 2/);
  for(const raw of ["","1 -1","1 Infinity","1 0xff",Array(13).fill(1).join(" ")])assert.throws(()=>parseTimes(raw,8));
});
