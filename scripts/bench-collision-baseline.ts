import assert from "node:assert/strict";
import {cpus} from "node:os";
import {performance} from "node:perf_hooks";
import type {BoardDocument} from "../core/document.ts";
import {prepareGeometryCopy} from "../core/document.ts";
import {prepareConnections} from "../core/connection-index.ts";
import {createHistory,dispatch,undo,isValidatedHistoryDocument} from "../core/history.ts";
import {SceneProjection} from "../scene/projector.ts";
import {displacement} from "../scene/avoidance.ts";
import {avoidanceHost} from "../session/avoidance-host.ts";
import type {GridQueryWork} from "../scene/spatial-grid.ts";
import {box} from "../tests/fixtures/viewport-access.ts";

// Isolate ordinary scene and transaction costs from collision handling.
// Use the same query and vary only the number of nearby or distant rectangles.
function board(count:number,near:number):BoardDocument{
  const rows=Array.from({length:count},(_,i)=>i<near
    ?box("s"+i,48+i%8,48+i%5)
    :box("s"+i,4096+i%400*150,4096+Math.floor(i/400)*100));
  return {id:"collision-baseline",schemaVersion:1,theme:"paper",assets:{},
    objects:Object.fromEntries(rows.map(o=>[o.id,o])),order:rows.map(o=>o.id)};
}
function stats(times:number[]){
  times.sort((a,b)=>a-b);
  const percentile=(q:number)=>Number(times[Math.ceil(q*times.length)-1].toFixed(5));
  return {p50:percentile(.5),p95:percentile(.95)};
}
const area={min:{x:32,y:32},max:{x:160,y:128}};
function query(count:number,near:number){
  const doc=board(count,near),scene=new SceneProjection(doc);
  let work:GridQueryWork|undefined;
  const hits=scene.query(area,undefined,undefined,w=>{work=w;});
  assert.deepEqual(hits.map(g=>g.id),Array.from({length:near},(_,i)=>"s"+i));
  assert(work);
  const batch=near<=8?256:1,times:number[]=[];
  for(let i=-10;i<60;i++){
    let n=0;
    const start=performance.now();
    for(let j=0;j<batch;j++)n+=scene.query(area).length;
    const elapsed=performance.now()-start;
    assert.equal(n,near*batch);
    if(i>=0)times.push(elapsed/batch);
  }
  const rejection:number[]=[];
  if(near>1024){
    const proposed=new Map([["new",box("new",48,48)]]);
    const context={doc,scene,geometry:avoidanceHost(),protected:()=>false};
    for(let i=-10;i<60;i++){
      const start=performance.now();
      const result=displacement(context,proposed,{x:0,y:0});
      const elapsed=performance.now()-start;
      assert.equal(result,"dense");
      if(i>=0)rejection.push(elapsed);
    }
  }
  return {count,near,mode:work.mode,batch,queryMs:stats(times),denseRejectionMs:rejection.length?stats(rejection):undefined};
}
function commits(count:number,prepared=false){
  const base=createHistory(board(count,1)),scene=new SceneProjection(base.doc);
  const {doc}=base;
  assert(isValidatedHistoryDocument(doc));
  return [1,128,129].map(moved=>{
    const patches=base.doc.order.slice(0,moved).map(id=>{
      const item=base.doc.objects[id];
      assert(item.kind==="shape");
      return {op:"putObject" as const,value:{...item,at:{...item.at,x:item.at.x+12}}};
    });
    const transaction={label:"平移",patches};
    const history:number[]=[],projection:number[]=[],prepare:number[]=[];
    for(let i=-3;i<20;i++){
      const start=performance.now();
      if(prepared){
        for(const _ of prepareConnections(base.doc)){}
        for(const _ of prepareGeometryCopy(doc)){}
      }
      const t0=performance.now();
      const result=dispatch(base,transaction);
      const t1=performance.now();
      const update=scene.update(result.state.doc,result.changeSet);
      const t2=performance.now();
      assert.equal(result.changeSet.updated.length,moved);
      assert.equal(update.projected,moved);
      // Replay the inverse change outside the timed region.
      const restored=undo(result.state);
      scene.update(restored.state.doc,restored.changeSet);
      if(i>=0){prepare.push(t0-start);history.push(t1-t0);projection.push(t2-t1);}
    }
    return {count,moved,...(prepared?{preparationMs:stats(prepare)}:{}),dispatchMs:stats(history),projectionMs:stats(projection)};
  });
}
const queries=[[10000,8],[100000,8],[100000,4096],[100000,40000]].map(([n,k])=>query(n,k));
const edits=[...commits(10000),...commits(100000),...commits(100000,true)];
console.log(JSON.stringify({node:process.version,platform:process.platform,cpu:cpus()[0]?.model,
  method:"Wall ms. 60 warm query batches or dense rejections, 20 warm edits per case. No rendering, UI or IO.",
  area,queries,edits},null,2));
