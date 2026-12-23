/** Measure the actual undoable edit, excluding fixture generation and UI time. Run with Node 24+. */
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {decodeProject} from "../platform/project.ts";
import {createHistory,dispatch,undo} from "../core/history.ts";
import {taskTree} from "../features/task-finder.ts";
import {appointments} from "../features/calendar-notes.ts";
import {reviseTask,requireTask} from "../features/task-linking.ts";

const sample=decodeProject(readFileSync(new URL("../docs/fixtures/Task-Links.mgcanvas",import.meta.url),"utf8")).document;
function project(n){
  const keys=Array.from({length:n},(_,i)=>"leaf"+i),links=keys.map(key=>({key,group:"g"+key}));
  const date="2026-12-15",topics={root:{id:"root",text:"项目",collapsed:true,childIds:keys}},tasks=[],entries=[];
  for(const [i,key] of keys.entries()){
    const text="分区"+i+" 验收";
    topics[key]={id:key,text,collapsed:false,childIds:[],date};
    tasks.push({id:key,text,date});
    entries.push({...links[i],text,date,progress:0});
  }
  const plan={...sample.objects.plan,rootId:"root",topics,taskLinks:links};
  const schedule={...sample.objects.schedule,tasks,taskLinks:links,height:152+n*38};
  const month={...sample.objects.month,taskLinks:entries};
  return createHistory({...sample,order:["plan","schedule","month"],objects:{plan,schedule,month}});
}
function measure(n,repeats){
  const state=project(n),d=state.doc;
  function apply(key){
    const ref={id:"plan",key},v=requireTask(d.objects.plan,key);
    return dispatch(state,reviseTask(d,ref,{...v,progress:100})).state;
  }
  function timing(run,check){
    const samples=[];
    for(let i=0;i<repeats;i++){
      const t=performance.now(),value=run();
      samples.push(performance.now()-t);check(value);
    }
    return +samples.sort((a,b)=>a-b)[Math.floor(samples.length/2)].toFixed(2);
  }
  const find=timing(()=>taskTree(d.objects.plan).find("项目 分区"+(n-1)+" 验收"),v=>assert.equal(v.length,1));
  const month=timing(()=>Array.from({length:31},(_,i)=>appointments(d.objects.month,"2026-12-"+String(i+1).padStart(2,"0")).length),
    v=>assert.equal(v[14],n));
  const one=timing(()=>apply("leaf0"),s=>assert.equal(s.doc.objects.month.taskLinks[0].progress,100));
  const all=timing(()=>apply("root"),s=>{
    assert(s.doc.objects.month.taskLinks.every(m=>m.progress===100));
    assert(s.doc.objects.schedule.tasks.every(m=>m.progress===100));
    assert.equal(undo(s).state.doc,d);
  });
  return {leaves:n,repeats,searchMs:find,monthLookupMs:month,oneEditMs:one,branchEditMs:all};
}
measure(32,2);
const sizes=process.argv.slice(2).map(Number);
for(const n of sizes.length?sizes:[250,1000,2000]){
  if(!Number.isSafeInteger(n)||n<1||n>5000)throw new Error("Choose a leaf count from 1 through 5000");
  console.log(JSON.stringify(measure(n,3)));
}
