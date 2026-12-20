import {calendarDay,offsetCalendarDate} from "../core/calendar-date.ts";
import type {BoardObject} from "../core/document.ts";
import type {Work,Reference} from "../core/interactions.ts";
import type {Lookup} from "./interaction-values.ts";
import type {Write} from "./interaction-edits.ts";

type Entry=Work&{date?:string;endDate?:string};
const key=(ref:Reference)=>ref.id+"/"+(ref.topicId??"");
export function scheduleEntry(get:Lookup,ref:Reference):Entry|undefined{
  if(ref.lost||ref.columnId||ref.row!==undefined)return;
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

/** Iterative topological order. Bounded writes share the same final transaction as controls. */
export function previewDependencies(get:Lookup,refs:readonly Reference[]){
  const rows=new Map<string,{ref:Reference;entry:Entry;children:string[]}>(),ready:string[]=[];
  const changes:{target:Reference;from:string;to:string;end?:string}[]=[],writes:Write[]=[];
  let missing=0,unscheduled=0;
  for(const ref of refs){
    const entry=scheduleEntry(get,ref);
    if(entry)rows.set(key(ref),{ref,entry,children:[]});
  }
  for(const [id,{entry}] of rows){
    const parent=entry.after&&!entry.after.lost?rows.get(key(entry.after)):undefined;
    if(parent)parent.children.push(id);
    else{if(entry.after)missing++;ready.push(id);}
  }
  for(let i=0;i<ready.length;i++){
    const parent=rows.get(ready[i])!,end=parent.entry.endDate??parent.entry.date;
    for(const id of parent.children){
      ready.push(id);
      const child=rows.get(id)!,{date,endDate,gap}=child.entry;
      if(!date||!end){unscheduled++;continue;}
      const delay=calendarDay(end)!+1+(gap??0)-calendarDay(date)!;
      if(delay<=0)continue;
      const shifted=offsetCalendarDate(date,delay),last=endDate?offsetCalendarDate(endDate,delay):undefined;
      if(!shifted||endDate&&!last)throw new Error("顺延日期超出范围");
      const target=child.ref;
      changes.push({target,from:date,to:shifted,end:last});
      writes.push({target,field:"date",value:shifted});
      if(last)writes.push({target,field:"endDate",value:last});
      if(writes.length>256)throw new Error("顺延超过 256 个日期字段，请分批调整排期");
      child.entry={...child.entry,date:shifted,endDate:last};
    }
  }
  if(ready.length!==rows.size)throw new Error("前置关系存在循环，请先解除循环");
  return {changes,writes,missing,unscheduled};
}
