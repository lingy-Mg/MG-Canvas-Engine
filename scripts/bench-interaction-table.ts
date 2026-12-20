/** Isolate the existing dependency comparison for one table, without drawing,
 * history, rule execution or index construction. Run with Node 24.3 or newer.
 * node scripts/bench-interaction-table.ts [samples=200] [rounds=3]
 */
import assert from "node:assert/strict";
import {bindCell} from "../core/binding-keys.ts";
import type {TableObject} from "../core/table.ts";
import {Dependencies} from "../features/interaction-dependencies.ts";
import {cellRange,changeCells,createTable} from "../features/table.ts";
import {moveTableBands} from "../features/table-arrange.ts";

const samples=Number(process.argv[2]??200),rounds=Number(process.argv[3]??3);
assert(Number.isSafeInteger(samples)&&samples>0&&Number.isSafeInteger(rounds)&&rounds>0);
const keys=Array.from({length:100},(_,i)=>i);
const table:TableObject={...createTable({x:0,y:0}),id:"grid",bindingKeys:{rows:keys,cols:keys,next:100},
  cells:keys.map(r=>keys.map(c=>({text:String(r*100+c)})))};
const range=cellRange({row:0,col:0});
const variants={
  move:{...table,at:{x:10,y:20}},
  reorder:moveTableBands(table,"row",range,1),
  edit:changeCells(table,range,cell=>({...cell,text:"changed"})),
};
assert.notEqual(variants.reorder.cells,table.cells);
assert.deepEqual(bindCell(variants.reorder,1,0),bindCell(table,0,0));

function compare(distinct:number,readers:number){
  const index=new Dependencies<number>();
  for(let i=0;i<readers;i++){
    const n=i%distinct;
    index.track(i,bindCell(table,Math.floor(n/100),n%100),"text");
  }
  return (change:keyof typeof variants)=>{
    const next=variants[change];
    let hits=0,lookups=0;
    const before=()=>{lookups++;return table;},after=()=>{lookups++;return next;};
    const visit=()=>{hits++;};
    const start=performance.now();
    index.changes(table.id,before,after,visit);
    const elapsed=performance.now()-start;
    assert.equal(hits,change==="edit"?readers/distinct:0);
    assert(lookups<=4,"Unrelated cells should not be read");
    return {elapsed,lookups,hits};
  };
}

console.log("Node",process.version,"100 x 100 cells,",samples,"samples per case, dependency comparison only");
for(let round=1;round<=rounds;round++){
  const groups=[[1,1],[1,10000],[1000,1000],[10000,10000]].map(([distinct,readers])=>
    ({distinct,readers,run:compare(distinct,readers)}));
  for(const change of ["move","reorder","edit"] as const){
    const series=groups.map(group=>({...group,times:[] as number[],lookups:0,hits:0}));
    const reverse=series.slice().reverse();
    for(let i=-10;i<samples;i++)for(const group of i%2?reverse:series){
      const result=group.run(change);
      group.lookups=result.lookups;
      group.hits=result.hits;
      if(i>=0)group.times.push(result.elapsed);
    }
    for(const {distinct,readers,times,lookups,hits} of series){
      times.sort((a,b)=>a-b);
      const percentile=(fraction:number)=>Number(times[Math.ceil(fraction*times.length)-1].toFixed(4));
      console.log(JSON.stringify({round,change,distinct,readers,lookups,hits,p50ms:percentile(.5),p95ms:percentile(.95)}));
    }
  }
}
