import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {cpus} from "node:os";
import {parseArgs} from "node:util";
import {previewVersion} from "./release.mjs";
import {SceneProjection} from "../dist/scene/projector.js";
import {bruteScene,denseBoard,observeViewport,viewportBoard,viewportSize,views,zoom,padding} from "../tests/fixtures/viewport-access.ts";

const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
function percentiles(values){
  const v=[...values].sort((a,b)=>a-b),pick=p=>Number(v[Math.ceil(p*v.length)-1].toFixed(3));
  return {p50:pick(.5),p95:pick(.95)};
}

const batches=31,warmup=8;
parseArgs();
function summarize(rows){
  const span=values=>({min:Math.min(...values),max:Math.max(...values),sum:values.reduce((a,b)=>a+b,0)});
  const work={boundsReads:span(rows.map(r=>r.boundsReads)),offscreenReads:span(rows.map(r=>r.offscreenReads)),returned:span(rows.map(r=>r.ids.length))};
  if(rows.every(r=>r.grid)){
    work.modes=[...new Set(rows.map(r=>r.grid.mode))];
    for(const k of ["tiles","fineProbes","memberships"])work[k]=span(rows.map(r=>r.grid[k]));
  }
  return {...work,accessSHA256:sha(JSON.stringify(rows.map(({grid,boundsReads,offscreenReads})=>[grid,boundsReads,offscreenReads]))),
    orderedIdsSHA256:sha(JSON.stringify(rows.map(r=>r.ids)))};
}
function measure(doc,requests=views){
  const index=new SceneProjection(doc),elapsed=[];
  const batch=()=>{for(const area of requests)index.query(area);};
  for(let i=0;i<warmup;i++)batch();
  for(let i=0;i<batches;i++){
    const start=process.cpuUsage();batch();
    const {user,system}=process.cpuUsage(start);
    elapsed.push((user+system)/requests.length);
  }
  // No getters, diagnostics, assertions, index construction, scene painting or readback inside the CPU samples.
  const truth=requests.map(r=>bruteScene(index.all(),r).map(g=>g.id));
  const observed=observeViewport(index,requests);assert.deepEqual(observed.map(r=>r.ids),truth);
  return {objects:doc.order.length,queriesPerBatch:requests.length,
    results:{[previewVersion]:{cpuUsPerQuery:percentiles(elapsed),access:summarize(observed)}}};
}

const local=measure(viewportBoard(0)),large=measure(viewportBoard(20000)),adjacent=measure(viewportBoard(20000,true)),dense=measure(denseBoard(4200));
const near=views.map((_,i)=>({min:{x:5000+i*7,y:5100+i*3},max:{x:6920+i*7,y:6180+i*3}}));
const normal=measure(viewportBoard(20000),near);
assert.deepEqual(local.results[previewVersion].access,large.results[previewVersion].access);
assert.equal(adjacent.results[previewVersion].access.offscreenReads.max,0);assert.equal(adjacent.results[previewVersion].access.boundsReads.max,7);
assert.deepEqual(dense.results[previewVersion].access.modes,["density"]);assert.equal(dense.results[previewVersion].access.returned.min,4200);
console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,
  viewportCSS:[viewportSize.width,viewportSize.height],sparseZoom:zoom,paddingCSS:padding,warmupBatches:warmup,timedBatches:batches,
  method:"Prebuilt projections, process.cpuUsage user+system. p50/p95 of batch-average microseconds/query. Bounds getters and index counters run separately after timing. Ordinary paint query only.",
  cases:{sparse:local,distant20000:large,boundary20000:adjacent,visible4200:dense,zoom1Control:normal}},null,2));
