import {calendarDay} from "../core/calendar-date.ts";
import {MAX_DAY_TEXT,type CalendarObject} from "../core/calendar.ts";
import type {TaskMember} from "../core/task-links.ts";
import {calendarMonth,editDay} from "./calendar.ts";

const calendars=new WeakMap<readonly TaskMember[],Map<string,TaskMember[]>>();
export function appointments(o:CalendarObject,day:string):readonly TaskMember[]{
  const links=o.taskLinks;
  if(!links)return [];
  if(links.length<12||!Object.isFrozen(links))return links.filter(m=>m.date===day);
  let days=calendars.get(links);
  if(!days){
    days=new Map();
    for(const m of links){
      if(!m.date)continue;
      let rows=days.get(m.date);
      if(!rows)days.set(m.date,rows=[]);
      rows.push(m);
    }
    calendars.set(links,days);
  }
  return days.get(day)??[];
}

// Text markers stay readable in v11 files, clipboard text and Markdown.
export const noteColors=[
  {mark:"",name:"默认"},
  {mark:"🔵",name:"蓝色",ink:"#3982e6"},
  {mark:"🟢",name:"绿色",ink:"#20a16b"},
  {mark:"🔴",name:"红色",ink:"#df4848"},
  {mark:"🟣",name:"紫色",ink:"#9763dc"},
] as const;

export function calendarNote(line:string){
  const done=line.startsWith("✓ ");
  const body=done?line.slice(2):line;
  const color=noteColors.find(c=>c.mark&&body.startsWith(c.mark+" "))??noteColors[0];
  return {done,color,text:color.mark?body.slice(color.mark.length+1):body};
}

export function noteLines(value:string){
  return value.split("\n").map((line,index)=>({line:line.trim(),index})).filter(row=>row.line);
}

/** A quick edit changes one physical line. Keep the prefix and any unsaved adjacent lines intact. */
export function writeNote(value:string,index:number|undefined,text:string){
  const lines=value.split("\n"),body=text.trim();
  if(/[\r\n]/.test(body))throw new Error("多行日程请使用批量编辑");
  if(index===undefined){
    if(!body)return value;
    if(!value)return checkedNote(body);
    lines.push(body);
  }else{
    const line=lines[index]?.trim();
    if(!line)throw new Error("未找到要编辑的日程");
    const note=calendarNote(line);
    if(note.text===body)return value;
    if(!body)lines.splice(index,1);
    else lines[index]=line.slice(0,line.length-note.text.length)+body;
  }
  return checkedNote(lines.join("\n"));
}

function checkedNote(text:string){
  if(text.length>MAX_DAY_TEXT)throw new Error("本次输入超过 4000 字，已保留原文。请分到其他日期。");
  return text;
}

export function markNote(value:string,index:number,change:{done?:boolean;mark?:string}){
  const lines=value.split("\n"),line=lines[index]?.trim();
  if(!line)throw new Error("请先输入日程内容");
  const {done,color,text}=calendarNote(line);
  const mark=change.mark??color.mark;
  if(!noteColors.some(c=>c.mark===mark))throw new Error("日程颜色无效");
  lines[index]=((change.done??done)?"✓ ":"")+(mark?mark+" ":"")+text;
  const result=lines.join("\n");
  if(result.length>MAX_DAY_TEXT)throw new Error("标记后超出 4000 字限制，请先精简日程");
  return result;
}

/** Apply both dates and the visible month in one putObject, or change nothing. */
export function transferNote(item:CalendarObject,day:string,value:string,index:number,to:string,copy:boolean){
  if(calendarDay(to)===undefined||day===to)throw new Error("请选择另一个有效日期");
  const lines=value.split("\n"),line=lines[index]?.trim();
  if(!line)throw new Error("未找到要改期的日程");
  const target=[item.entries[to],line].filter(Boolean).join("\n");
  if(target.length>MAX_DAY_TEXT)throw new Error("目标日期的日程将超过 4000 字，请换一天");
  if(!copy)lines.splice(index,1);
  const source=editDay(item,day,lines.join("\n"));
  return calendarMonth(editDay(source,to,target),to.slice(0,7));
}

type CalendarHit={date:string;line:string}&({key:string;index?:never}|{key?:never;index:number});
export function* searchCalendar(item:CalendarObject,keyword:string,day:string,value:string):Generator<CalendarHit>{
  const needle=keyword.trim().toLowerCase();
  const days=new Set(Object.keys(item.entries));
  days.add(day);
  for(const t of item.taskLinks??[])if(t.date)days.add(t.date);
  for(const date of [...days].sort()){
    for(const t of appointments(item,date)){
      if(!needle||[t.text,t.owner,t.date,t.endDate].some(field=>field?.toLowerCase().includes(needle)))
        yield {date,line:t.text!,key:t.key};
    }
    const content=date===day?value:item.entries[date];
    if(!content)continue;
    if(!date.includes(needle)&&!content.toLowerCase().includes(needle))continue;
    for(const {line,index} of noteLines(content)){
      if(date.includes(needle)||line.toLowerCase().includes(needle))yield {date,line,index};
    }
  }
}
