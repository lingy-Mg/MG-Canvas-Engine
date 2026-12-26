/** Run with Node 24.3+. Copy this script into the same location in an older
 * checkout to compare the same inputs. No browser, painting or file I/O timed. */
import assert from "node:assert/strict";
import {boxBounds} from "../core/geometry.ts";
import {timerDefaults} from "../core/timer.ts";
import type {BoardDocument,BoardObject} from "../core/document.ts";
import {calculatorLayout} from "../features/calculator-layout.ts";
import {inkVersions} from "../features/ink.ts";
import {inkRibbons} from "../renderers/ink-material.ts";
import {SceneProjection} from "../scene/projector.ts";
import {box} from "../tests/fixtures/viewport-access.ts";

const timings:Record<string,unknown>={};
function measure(name:string,batch:number,work:(i:number)=>number){
  const samples:number[]=[];
  let checksum=0;
  for(let run=-5;run<31;run++){
    const start=performance.now();
    for(let i=0;i<batch;i++)checksum+=work(i);
    if(run>=0)samples.push((performance.now()-start)/batch);
  }
  assert(Number.isFinite(checksum)&&checksum!==0);
  samples.sort((a,b)=>a-b);
  timings[name]={p50ms:+samples[15].toFixed(4),p95ms:+samples[29].toFixed(4),checksum};
}
const items:BoardObject[]=Array.from({length:1200},(_,i)=>{
  const id="n"+i,x=i%40*240,y=Math.floor(i/40)*200;
  return i%5===0?{...timerDefaults,kind:"timer",id,at:{x,y},width:220,height:165}:box(id,x,y,200,160);
});
const doc:BoardDocument={schemaVersion:14,id:"mixed",theme:"paper",assets:{},
  order:items.map(o=>o.id),objects:Object.fromEntries(items.map(o=>[o.id,o]))};
const scene=new SceneProjection(doc);
measure("overview",32,i=>scene.query({min:{x:i,y:0},max:{x:9600+i,y:6000}}).length);
measure("pan",32,i=>scene.query({min:{x:1200+i*10,y:1000},max:{x:6800+i*10,y:4200}}).length);
measure("local",128,i=>scene.query({min:{x:i*27,y:1020},max:{x:i*27+300,y:1260}}).length);
measure("visible",128,i=>scene.query({min:{x:960+i*2,y:720},max:{x:2400+i*2,y:1620}}).length);
measure("jump",128,i=>{
  const x=i*1873%8100,y=i*1213%5100;
  return scene.query({min:{x,y},max:{x:x+1440,y:y+900}}).length;
});
measure("bounds",8,()=>{
  let width=0;
  for(const item of items)if(item.kind==="timer"||item.kind==="shape")width+=boxBounds(item).max.x;
  return width;
});
const content={kind:"calculator",fontSize:22} as const;
const prefix=Array.from({length:500},(_,i)=>"项目"+i+" = "+(i+1)+" × 3 + 25").join("\n")+"\n";
const draft=(i:number)=>({content,width:660,label:prefix+"项目17 + "+i});
let reads=0;
const context={font:"",measureText(s:string){reads++;return {width:s.length*12};}} as CanvasRenderingContext2D;
calculatorLayout(draft(0),context);reads=0;
const edited=calculatorLayout(draft(1),context);
timings.editTextMeasurements=reads;
assert.deepEqual(edited,calculatorLayout({...draft(1),content:{...content}},context));
measure("editLastRow",6,i=>calculatorLayout(draft(i),context).glyphs.length);
const points=Array.from({length:600},(_,i)=>({x:i*.5,y:Math.sin(i*.03)*30,radius:3+Math.cos(i*.04)}));
let sum=0;
const path={moveTo(x:number,y:number){sum+=x+y;},lineTo(x:number,y:number){sum+=x+y;},closePath(){}};
for(const brush of ["brush","marker"] as const)measure(brush,6,()=>{
  sum=0;
  inkRibbons(points,{baseWidth:6,brushVersion:inkVersions[brush]},path);
  return Math.round(sum);
});
console.log(JSON.stringify({node:process.version,timings},null,2));
