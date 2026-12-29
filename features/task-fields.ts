import type {BoardObject} from "../core/document.ts";
import {offsetCalendarDate,validDateRange} from "../core/calendar-date.ts";
import {validWork,type Field,type TaskRecord,type Reference,type Work} from "../core/interactions.ts";
import {statusNames,type Lookup} from "./interaction-values.ts";

const fail=(message:string):never=>{throw new Error(message);};
export const integer=(value:string,min:number,max:number)=>{
  if(!/^-?\d+$/.test(value)||Number(value)<min||Number(value)>max)fail("需要 "+min+" 至 "+max+" 的整数");
  return Number(value);
};
export function offset(start:string,days:number){
  return offsetCalendarDate(start,days)??fail("日期超出范围");
}
type Values=Partial<Record<Field,string>>;
function withProgress(task:TaskRecord,v:Values){
  const result={...task};
  let done:boolean|undefined;
  if(v.completed!==undefined){
    if(!["true","false"].includes(v.completed))fail("完成状态应为 true 或 false");
    done=v.completed==="true";
  }
  const progress=v.progress===undefined?undefined:integer(v.progress,0,100);
  const status=v.status;
  if(status!==undefined&&!Object.hasOwn(statusNames,status))fail("无效的任务状态");
  const fromStatus=status===undefined?undefined:status==="done";
  const fromProgress=progress===undefined?undefined:progress===100;
  if([done,fromStatus,fromProgress]
    .filter(x=>x!==undefined).some((x,_,all)=>x!==all[0])||status==="todo"&&progress)fail("完成、状态与进度冲突");
  done??=fromStatus??fromProgress;
  if(done===true)result.completed=true;
  if(done===false){
    delete result.completed;
    if(status==="todo"||status==="active"||status==="blocked")result.stage=status;
    else if(progress!==undefined&&result.stage!=="blocked")result.stage=progress?"active":"todo";
    if(status==="todo")delete result.progress;
    else if(progress!==undefined)result.progress=progress;
  }
  return result;
}
export function updateTask(task:TaskRecord,v:Values):TaskRecord{
  const result=withProgress(task,v);
  for(const key of ["owner","priority","tags"] as const){
    if(v[key]!==undefined){if(v[key])result[key]=v[key];else delete result[key];}
  }
  if(v.date!==undefined){
    if(v.date)result.date=v.date;
    else {delete result.date;delete result.endDate;}
  }
  if(v.endDate!==undefined){
    if(v.endDate)result.endDate=v.endDate;else delete result.endDate;
  }
  if(v.duration!==undefined){
    if(!result.date||v.endDate!==undefined)throw new Error("设置工期需要开始日，且不能同时设置结束日");
    result.endDate=offset(result.date,integer(v.duration,1,3652059)-1);
  }
  if(!validDateRange(result.date,result.endDate)||!validWork(result,true))fail("请检查日期范围和任务字段长度");
  return result;
}

type Entry=Work&{date?:string;endDate?:string};
const key=(ref:Reference)=>ref.id+"/"+(ref.topicId??"");
export function scheduleEntry(get:Lookup,ref:Reference):Entry|undefined{
  if(ref.lost||ref.row!==undefined)return;
  const item=get(ref.id);
  if(!ref.topicId)return item?.interaction?.task;
  if(item?.kind!=="mindmap")return;
  const t=item.topics[ref.topicId];
  if(t)return {...t.work,date:t.date,endDate:t.endDate};
}

/** Validate the proposed chain only. Calendar conflicts are proposals, never implicit edits. */
export function setPredecessor(get:Lookup,ref:Reference,after?:Reference,gap=0):BoardObject{
  if(!Number.isInteger(gap)||gap<0||gap>36500)throw new Error("间隔应为 0 至 36500 的整数天");
  if(!scheduleEntry(get,ref))throw new Error("任务已失效");
  const seen=new Set([key(ref)]);
  for(let cursor=after;cursor;){
    if(seen.has(key(cursor)))throw new Error("前置关系形成循环");
    seen.add(key(cursor));
    const entry=scheduleEntry(get,cursor);
    if(!entry)throw new Error("前置任务已失效");
    cursor=entry.after;
  }
  const item=get(ref.id);
  const update=(current?:Work)=>{
    const next={...current};
    delete next.after;delete next.gap;
    if(after){next.after=after;if(gap)next.gap=gap;}
    return next;
  };
  if(ref.topicId&&item?.kind==="mindmap"&&item.topics[ref.topicId]){
    const t={...item.topics[ref.topicId]},work=update(t.work);
    if(Object.keys(work).length)t.work=work;else delete t.work;
    return {...item,topics:{...item.topics,[t.id]:t}};
  }
  if(!ref.topicId&&item?.interaction?.task)return {...item,interaction:{...item.interaction,task:update(item.interaction.task)}};
  throw new Error("任务已失效");
}
