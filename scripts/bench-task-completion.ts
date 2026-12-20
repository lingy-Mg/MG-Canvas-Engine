import assert from "node:assert/strict";
import {createHistory,dispatch} from "../core/history.ts";
import type {MindMap,Topic} from "../core/document.ts";
import {SceneProjection} from "../scene/projector.ts";
import {largeBoard} from "../tests/fixtures/large-board.ts";
import {withTopicCompletion,completedTopicIds} from "../features/mindmap-completion.ts";

const stats=(times:number[])=>[.5,.95].map(q=>+times.toSorted((x,y)=>x-y)[Math.ceil(times.length*q)-1].toFixed(2));
function board(n:number,other:number,fold:boolean){
  const topics:Record<string,Topic&{childIds:string[]}>={};
  for(let i=0;i<n;i++){
    const id="t"+i;
    topics[id]={id,text:"任务 "+i,childIds:[],collapsed:fold&&i===0};
    if(i)topics["t"+Math.floor((i-1)/8)].childIds.push(id);
  }
  const tree:MindMap={id:"tasks",kind:"mindmap",origin:{x:0,y:0},layout:"right",rootId:"t0",topics};
  const {document:d}=largeBoard(other);
  return {...d,objects:{...d.objects,tasks:tree},order:[...d.order,"tasks"]};
}

const count=Number(process.argv[2]??60);
assert(Number.isInteger(count)&&count>0);
console.log("Node",process.version,"milliseconds [p50, p95], samples",count,"excluding drawing and I/O");
for(const [n,other,fold] of [[100,0,false],[1000,0,false],[5000,0,false],[5000,0,true],[100,10000,false]] as const){
  globalThis.gc?.();
  let state=createHistory(board(n,other,fold));
  const scene=new SceneProjection(state.doc);
  const rows:Record<string,number[]>={plan:[],dispatch:[],project:[],total:[]};
  const id="t"+(n-1);
  for(let i=0;i<count+10;i++){
    const map=state.doc.objects.tasks as MindMap,done=i%2===0;
    const a=performance.now();
    const value=withTopicCompletion(map,map.topics[id],done);
    const b=performance.now();
    const edit=dispatch(state,{label:"完成",patches:[{op:"putObject",value}]});
    const c=performance.now();
    const update=scene.update(edit.state.doc,edit.changeSet);
    const d=performance.now();
    assert.equal(update.projected,1);
    assert.equal(edit.state.revision,state.revision+1);
    assert.equal(completedTopicIds(edit.state.doc.objects.tasks as MindMap).has(id),done);
    state=edit.state;
    if(i>=10){
      rows.plan.push(b-a);rows.dispatch.push(c-b);rows.project.push(d-c);rows.total.push(d-a);
    }
  }
  console.log(JSON.stringify({topics:n,other,fold,stats:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,stats(v)]))}));
}
