import assert from "node:assert/strict";
import {createHistory,dispatch} from "../core/history.ts";
import type {BoardDocument,BoardObject,MindMap,Topic} from "../core/document.ts";
import {controlWrites,lookup,transactionFor} from "../features/interaction-edits.ts";
import {watchRules} from "../features/interaction-rules.ts";
import {SceneProjection} from "../scene/projector.ts";
import {largeBoard} from "../tests/fixtures/large-board.ts";
import {withTopicCompletion,completedTopicIds} from "../features/mindmap-completion.ts";

const stats=(times:number[])=>[.5,.95].map(q=>+times.toSorted((x,y)=>x-y)[Math.ceil(times.length*q)-1].toFixed(2));
function board(n:number,other:number,fold:boolean,controls:number):BoardDocument{
  const topics:Record<string,Topic&{childIds:string[]}>={};
  for(let i=0;i<n;i++){
    const id="t"+i;
    topics[id]={id,text:"任务 "+i,childIds:[],collapsed:fold&&i===0};
    if(i)topics["t"+Math.floor((i-1)/8)].childIds.push(id);
  }
  const tree:MindMap={id:"tasks",kind:"mindmap",origin:{x:0,y:0},layout:"right",rootId:"t0",topics};
  const {document:d}=largeBoard(other);
  const objects:Record<string,BoardObject>={...d.objects,tasks:tree},order=[...d.order,"tasks"];
  if(controls){
    objects.report={kind:"text",id:"report",text:"等待",align:"left",fontSize:14,color:"#333333",at:{x:0,y:0},rotation:0,width:90,height:48};
    order.push("report");
    for(let i=0;i<controls;i++){
      const id="control-"+i;
      objects[id]={kind:"shape",id,at:{x:200,y:i*50},width:120,height:42,rotation:0,shape:"rect",label:"验收",fill:"#eeeeee",stroke:"#333333",cornerRadius:8,
        interaction:{version:1,kind:"checkbox",command:"toggle",target:{id:"tasks",topicId:"t"+(i?n-2:n-1)},field:"completed",
          effects:i?[]:[{target:{id:"report"},field:"text",equals:"true",value:"完成",otherwise:"等待"}]}};
      order.push(id);
    }
  }
  return {...d,objects,order,...(controls?{schemaVersion:9 as const}:{})};
}

const count=Number(process.argv[2]??60);
const controls=Number(process.argv[3]??0);
const paired=process.argv[4]==="paired";
assert(!paired||controls>0,"paired mode needs controls");
assert(Number.isInteger(controls)&&controls>=0&&controls<=10000);
assert(Number.isInteger(count)&&count>0);
console.log("Node",process.version,"milliseconds [p50, p95], samples",count,"excluding drawing and I/O");
for(const [n,other,fold] of [[100,0,false],[1000,0,false],[5000,0,false],[5000,0,true],[100,10000,false]] as const){
  globalThis.gc?.();
  let state=createHistory(board(n,other,fold,controls));
  const rules=controls?watchRules(state.doc):undefined;
  const scene=new SceneProjection(state.doc);
  const timings=():Record<string,number[]>=>({plan:[],dispatch:[],project:[],total:[]});
  const linked=timings(),native=timings();
  const id="t"+(n-1);
  // ABBA alternates both input paths on the same snapshot stream with identical downstream writes.
  for(let i=0;i<(count+10)*(paired?2:1);i++){
    const map=state.doc.objects.tasks as MindMap,done=i%2===0;
    const viaControl=controls>0&&(!paired||i%4===0||i%4===3);
    const a=performance.now();
    const input=viaControl?transactionFor(lookup(state.doc),controlWrites(lookup(state.doc),"control-0")):
      {label:"完成",patches:[{op:"putObject" as const,value:withTopicCompletion(map,map.topics[id],done)}]};
    const tx=rules?rules(state.doc,input):input;
    const b=performance.now();
    const edit=dispatch(state,tx);
    const c=performance.now();
    const update=scene.update(edit.state.doc,edit.changeSet);
    const d=performance.now();
    assert.equal(update.projected,controls?3:1);
    assert.equal(edit.state.revision,state.revision+1);
    assert.equal(completedTopicIds(edit.state.doc.objects.tasks as MindMap).has(id),done);
    state=edit.state;
    if(i>=(paired?20:10)){
      const rows=viaControl?linked:native;
      rows.plan.push(b-a);rows.dispatch.push(c-b);rows.project.push(d-c);rows.total.push(d-a);
    }
  }
  for(const [source,rows] of [["native",native],["control",linked]] as const){
    if(!rows.total.length)continue;
    assert.equal(rows.total.length,count);
    console.log(JSON.stringify({topics:n,other,fold,controls,source,stats:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,stats(v)]))}));
  }
}
