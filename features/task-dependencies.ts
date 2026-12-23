import {calendarDay,offsetCalendarDate} from "../core/calendar-date.ts";
import type {Reference} from "../core/interactions.ts";
import type {Lookup} from "./interaction-values.ts";
import type {Write} from "./interaction-edits.ts";

import {scheduleEntry} from "./task-fields.ts";
export {scheduleEntry,setPredecessor} from "./task-fields.ts";
type Entry=NonNullable<ReturnType<typeof scheduleEntry>>;
const key=(ref:Reference)=>ref.id+"/"+(ref.topicId??"");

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
