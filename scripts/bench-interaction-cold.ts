/** Compare an unlinked board against another local source checkout, in ABBA order.
 * node --expose-gc scripts/bench-interaction-cold.ts <baseline directory> [0,1500,30000,100000] [ABBA rounds]
 */
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
import {largeBoard} from "../tests/fixtures/large-board.ts";

const baseline=process.argv[2];
assert(baseline,"Specify a local baseline checkout");
const sizes=(process.argv[3]??"0,1500,30000,100000").split(",").map(Number);
const rounds=Number(process.argv[4]??10);
assert(Number.isSafeInteger(rounds)&&rounds>=1);
async function load(root:string){
  const source=(file:string)=>import(pathToFileURL(resolve(root,file)).href);
  return {...await source("core/history.ts"),...await source("scene/projector.ts"),...await source("platform/project.ts"),...await source("features/image-assets.ts")};
}
const [a,b]=await Promise.all([load(baseline),load(".")]);
const first=largeBoard(1).document.objects["s-0"];
const stats=(times:number[])=>{
  times.sort((a,b)=>a-b);
  return [.5,.95].map(n=>Number(times[Math.ceil(times.length*n)-1].toFixed(2)));
};
console.log("Node",process.version,"ABBA [P50,P95] ms. Excludes filesystem, DOM, GPU and GC between samples.");
for(const size of sizes){
  const sample=largeBoard(size);
  const timings=()=>({open:[] as number[],project:[] as number[],edit:[] as number[],save:[] as number[]});
  const left=timings(),right=timings();
  const raw=a.encodeProject(sample.document,new a.AssetVault());
  assert.equal(raw,b.encodeProject(sample.document,new b.AssetVault()));
  let projected:number|undefined;
  async function run(api:typeof a,collect:boolean){
    // A synchronous loop keeps WeakRef targets alive until the next turn, unlike real board opens.
    await new Promise<void>(resolve=>setImmediate(resolve));
    globalThis.gc?.();
    const t=performance.now(),decoded=api.decodeProject(raw);
    const state=api.createHistory(decoded.document);
    const u=performance.now(),scene=new api.SceneProjection(state.doc);
    const v=performance.now(),shape=state.doc.objects[sample.dragId]??first;
    const result=api.dispatch(state,{label:size?"移动":"添加",patches:[{op:"putObject",value:{...shape,at:{x:18,y:12},width:shape.width+6}}]});
    const update=scene.update(result.state.doc,result.changeSet);
    const w=performance.now(),bytes=api.encodeProject(result.state.doc,new api.AssetVault()),z=performance.now();
    projected??=update.projected;
    if(size)assert.equal(update.mode,"incremental");
    assert.equal(update.projected,projected);assert.notEqual(raw,bytes);
    assert.equal(result.state.doc.schemaVersion,state.doc.schemaVersion);
    if(collect){
      const series=api===a?left:right;
      series.open.push(u-t);series.project.push(v-u);series.edit.push(w-v);series.save.push(z-w);
    }
  }
  for(const api of [a,b])await run(api,false);
  for(let n=0;n<rounds;n++)for(const api of [a,b,b,a])await run(api,true);
  const report=(data:typeof left)=>Object.fromEntries(Object.entries(data).map(([k,v])=>[k,stats(v)]));
  console.log(JSON.stringify({objects:size,samples:2*rounds,before:report(left),current:report(right)}));
}
