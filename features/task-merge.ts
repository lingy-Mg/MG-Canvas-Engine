import type {BoardDocument,BoardObject,Topic} from "../core/document.ts";
import type {Reference,TaskRecord} from "../core/interactions.ts";
import type {Transaction} from "../core/history.ts";
import {mapReferences} from "../core/interactions.ts";
import {lookup} from "./interaction-edits.ts";
import {setPredecessor} from "./task-dependencies.ts";

export type Choice="text"|"completed"|"stage"|"date"|"owner"|"priority"|"tags"|"after";
function topicRecord(topic:Topic):TaskRecord{
  return {...topic.work,...(topic.completed?{completed:true}:{}),...(topic.date?{date:topic.date}:{}),
    ...(topic.endDate?{endDate:topic.endDate}:{})};
}
/** Keep the shape (and its geometry, anchors and group) as a view after removing its independent record. */
export function mergeTask(doc:BoardDocument,id:string,ref:Reference,useLocal:ReadonlySet<Choice>):Transaction{
  const source=doc.objects[id],map=doc.objects[ref.id],c=source?.interaction;
  if(source?.kind!=="shape"||!c?.task||ref.lost||ref.columnId||!ref.topicId||map?.kind!=="mindmap")throw new Error("请选择独立任务和脑图任务");
  const topic=map.topics[ref.topicId];
  if(!topic||topic.childIds.length)throw new Error("只能合并到末级主题");
  const a=c.task,b=topicRecord(topic),select=(key:Choice)=>useLocal.has(key)?a:b;
  const state=select("stage"),schedule=select("date"),pred=select("after");
  const work={...(state.stage?{stage:state.stage}:{}),...(state.progress!==undefined?{progress:state.progress}:{}),
    ...Object.fromEntries((["owner","priority","tags"] as const).flatMap(k=>select(k)[k]?[[k,select(k)[k]]]:[])),
    ...(pred.after?{after:pred.after,...(pred.gap?{gap:pred.gap}:{})}:{})};
  const {completed,date,endDate,work:previous,...rest}=topic;
  const next:Topic={...rest,text:useLocal.has("text")?source.label:topic.text,
    ...(select("completed").completed?{completed:true}:{}),...(schedule.date?{date:schedule.date}:{}),
    ...(schedule.endDate?{endDate:schedule.endDate}:{}),...(Object.keys(work).length?{work}:{})};
  const {task,template,...config}=c;
  const changed=new Map<string,BoardObject>([[map.id,{...map,topics:{...map.topics,[next.id]:next}}],
    [id,{...source,label:next.text,interaction:{...config,kind:"checkbox",field:"completed",target:ref,command:"toggle"}}]]);
  const rebind=(r:Reference)=>!r.lost&&r.id===id&&!r.topicId&&r.row===undefined?ref:r;
  for(const key of doc.order){
    const item=changed.get(key)??doc.objects[key];
    if(item.interaction){
      const interaction=mapReferences(item.interaction,rebind);
      if(interaction!==item.interaction)changed.set(key,{...item,interaction});
    }
    if(item.kind!=="mindmap")continue;
    let topics:Record<string,Topic>|undefined;
    for(const row of Object.values(item.topics)){
      if(!row.work?.after||row.work.after===rebind(row.work.after))continue;
      (topics??={...item.topics})[row.id]={...row,work:{...row.work,after:ref}};
    }
    if(topics)changed.set(key,{...item,...changed.get(key),topics} as BoardObject);
  }
  const get=lookup(doc),read=(key:string)=>changed.get(key)??get(key);
  const final=read(map.id);
  if(final?.kind==="mindmap"){
    const pred=final.topics[next.id].work?.after;
    if(pred)setPredecessor(read,ref,pred);
  }
  return {label:"独立任务合并到主题",patches:Array.from(changed.values(),value=>({op:"putObject" as const,value}))};
}
export function detachTask(doc:BoardDocument,id:string):Transaction{
  const source=doc.objects[id],c=source?.interaction,ref=c?.target;
  const map=ref&&doc.objects[ref.id];
  if(source?.kind!=="shape"||c?.kind!=="checkbox"||ref?.lost||ref?.columnId||!ref?.topicId||map?.kind!=="mindmap")throw new Error("请选择绑定到主题的复选框");
  const topic=map.topics[ref.topicId];
  if(!topic||topic.childIds.length)throw new Error("请选择末级主题");
  const {target,template,trigger,script,...plain}=c;
  return {label:"复制为独立任务",patches:[{op:"putObject",value:{...source,label:topic.text,
    interaction:{...plain,kind:"task",field:"completed",command:"toggle",task:topicRecord(topic)}}}]};
}
