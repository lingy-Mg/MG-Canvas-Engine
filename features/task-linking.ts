import type {BoardDocument,BoardObject} from "../core/document.ts";
import type {Transaction} from "../core/history.ts";
import {allocateId} from "../core/id.ts";
import {calendarDay,offsetCalendarDate} from "../core/calendar-date.ts";
import {assignGroup,memberOf,setMembers,taskBranch,taskGroups,taskValue,writeTask} from "../core/task-links.ts";
import type {TaskMember,TaskPoint,TaskValue} from "../core/task-links.ts";
import {calendarNote,writeNote} from "./calendar-notes.ts";
import {editDay} from "./calendar.ts";
import {ganttFrame} from "./gantt-geometry.ts";

export type Destination=
  | {kind:"calendar";id:string;day:string}
  | {kind:"gantt";id:string}
  | {kind:"existing";id:string;key:string;keep:"source"|"target"}
  | {kind:"note";id:string;day:string;index:number;keep:"source"|"target"};
export function linkedPoints(doc:BoardDocument,point:TaskPoint){
  const group=memberOf(doc.objects[point.id],point.key)?.group;
  return group?taskGroups(doc.objects).get(group)??[]:[];
}
export function atDay(value:TaskValue,day:string):TaskValue{
  if(calendarDay(day)===undefined)throw new Error("需要有效日期");
  const endDate=value.endDate&&value.date?offsetCalendarDate(day,calendarDay(value.endDate)!-calendarDay(value.date)!):undefined;
  if(value.endDate&&!endDate)throw new Error("结束日期超出范围");
  return {...value,date:day,endDate};
}
export function requireTask(o:BoardObject,key:string){
  const v=o&&taskValue(o,key);
  if(!v)throw new Error("任务已经移除，请重新选择");
  return v;
}
const plan=(label:string,...objects:BoardObject[]):Transaction=>({label,patches:objects.map(value=>({op:"putObject",value}))});
export function reviseTask(doc:BoardDocument,ref:TaskPoint,value:TaskValue){
  return plan("编辑任务",writeTask(doc.objects[ref.id],ref.key,value));
}
export function detachTask(doc:BoardDocument,ref:TaskPoint,remove=false){
  const item=doc.objects[ref.id];
  if(remove&&item.kind!=="calendar")throw new Error("只能移除日历日程");
  if(!memberOf(item,ref.key))throw new Error("未找到任务");
  return remove?plan("移除日程",setMembers(item,item.taskLinks!.filter(m=>m.key!==ref.key))):
    plan("解除任务绑定",assignGroup(item,ref.key));
}
function record(key:string,value:TaskValue):TaskMember{
  return {key,text:value.text,progress:value.progress,date:value.date!,...(value.endDate?{endDate:value.endDate}:{}),
    ...(value.owner?{owner:value.owner}:{})};
}
function appendRow(o:BoardObject,value:TaskValue,key:string):BoardObject{
  if(o.kind!=="gantt")throw new Error("请选择甘特图");
  const added={id:key,text:value.text,...(value.date?{date:value.date}:{}),...(value.endDate?{endDate:value.endDate}:{}),
    ...(value.owner?{owner:value.owner}:{}),...(value.progress?{progress:value.progress}:{})};
  const {top,footer,row}=ganttFrame;
  const height=Math.round(o.height*(1+row/(top+footer+o.tasks.length*row)));
  return {...o,height,tasks:[...o.tasks,added]};
}
function bindCalendar(target:BoardObject,to:Extract<Destination,{kind:"calendar"|"note"}>,old:TaskPoint|undefined,value:TaskValue){
  let dest=target;
  if(target.kind!=="calendar")throw new Error("请选择日历");
  if(to.kind==="note"){
    if(old)throw new Error("这张日历已有该任务");
    const previous=target.entries[to.day],line=previous?.split("\n")[to.index];
    if(!line)throw new Error("日程已更新");
    const note=calendarNote(line);
    if(to.keep==="target")value={...value,text:note.text,progress:note.done?100:0};
    dest=editDay(target,to.day,writeNote(previous,to.index,""));
  }
  value=atDay(value,to.day);
  const key=old?.key??allocateId("entry");
  if(!old)dest=setMembers(dest,[...(dest.taskLinks??[]),record(key,value)]);
  return {dest,key,value};
}
export function bindTask(doc:BoardDocument,from:TaskPoint,to:Destination):Transaction{
  const start=doc.objects[from.id],target=doc.objects[to.id];
  if(!target||!start||start.id===target.id)throw new Error("请选择另一张图或日历");
  let value=requireTask(start,from.key);
  const peers=linkedPoints(doc,from),old=peers.find(p=>p.id===to.id);
  const group=memberOf(start,from.key)?.group??allocateId("tasklink");
  if(!value.text.trim())value={...value,text:"未命名任务"};
  let dest=target,key="";
  if(to.kind==="existing"){
    key=to.key;
    const current=requireTask(target,key);
    if(old?.key===key)throw new Error("这两处已绑定");
    const existing=memberOf(target,key)?.group;
    if(existing&&!peers.length)return bindTask(doc,{id:to.id,key},{kind:"existing",...from,keep:to.keep==="source"?"target":"source"});
    if(old||existing)throw new Error("已有其他绑定，请先解除，原任务会保留");
    const original=value;
    if(to.keep==="target")value=current;
    if(!value.date){
      const dated=target.kind==="calendar"?current:start.kind==="calendar"||peers.some(p=>doc.objects[p.id].kind==="calendar")?original:undefined;
      if(dated)value={...value,date:dated.date,endDate:dated.endDate};
    }
  }else if(to.kind==="gantt"){
    if(old)throw new Error("这个任务已在甘特图中");
    key=allocateId("row");dest=appendRow(target,value,key);
  }else{
    ({dest,key,value}=bindCalendar(target,to,old,value));
  }
  if(taskBranch(target,key)&&[from,...peers].some(p=>taskBranch(doc.objects[p.id],p.key)))
    throw new Error("汇总分支请关联到单项任务");
  const a=assignGroup(writeTask(start,from.key,value),from.key,group);
  const b=assignGroup(writeTask(dest,key,value),key,group);
  return plan(old?"调整绑定日程":"绑定任务",a,b);
}
