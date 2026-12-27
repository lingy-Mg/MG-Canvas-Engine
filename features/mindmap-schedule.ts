import {calendarDate,calendarDay,offsetCalendarDate,validDateRange} from "../core/calendar-date.ts";
import type {Id,MindMap,Topic} from "../core/document.ts";
import {completedTopicIds} from "./mindmap-completion.ts";
import {MAX_TOPIC_LENGTH} from "./plain-text.ts";

export type TopicDates=Pick<Topic,"date"|"endDate">;
export type ScheduleRow={topic:Topic;depth:number;parent:string;completed:boolean};
export type ScheduleAction={kind:"shift"|"duration";days:number}|{kind:"sequence";start:string;days:number}|
  {kind:"chain";start:string;days:number;weekdayStart:boolean}|{kind:"clear"|"milestone"|"rollup"};
export type ScheduledAddition=TopicDates&{text:string};

/** A nested layout shares its root with the enclosing timeline, but owns its descendants. */
export function scheduleRows(map:MindMap,rootId:Id):ScheduleRow[]{
  const rows:ScheduleRow[]=[],completed=completedTopicIds(map);
  const stack=[{id:rootId,depth:0,parent:""}];
  while(stack.length){
    const {id,depth,parent}=stack.pop()!,topic=map.topics[id];
    if(depth){
      rows.push({topic,depth,parent,completed:completed.has(id)});
      if(topic.branchStructure)continue;
    }
    for(let i=topic.childIds.length-1;i>=0;i--)stack.push({id:topic.childIds[i],depth:depth+1,parent:topic.text});
  }
  return rows;
}

export function durationDays({date,endDate}:TopicDates):number|undefined{
  if(!endDate||!validDateRange(date,endDate))return;
  return calendarDay(endDate)!-calendarDay(date)!+1;
}

export function scheduleEnd(date:string,days:number):string|undefined{
  if(Number.isSafeInteger(days)&&days>=1)return offsetCalendarDate(date,days-1);
}

export function scheduleStatus({date,endDate}:TopicDates,completed:boolean,today:string){
  if(!validDateRange(date,endDate))return "日期有误";
  if(completed)return "已完成";
  if(!date)return "未排期";
  if((endDate??date)<today)return "已逾期";
  if(date>today)return "未开始";
  return endDate?"进行中":"今天";
}

/** Match visible timeline inheritance while counting the entire scope, including folded tasks. */
export function scheduleOverview(rows:readonly ScheduleRow[],draft:ReadonlyMap<Id,TopicDates>,today:string){
  let count=0,done=0,overdue=0,changed=0,unscheduled=0,first="",last="",invalid:ScheduleRow|undefined;
  const inherited=new Map<Id,string>(),ancestors:(string|undefined)[]=[];
  for(const row of rows){
    const {topic,depth}=row,{date,endDate}=draft.get(topic.id)??topic;
    if(row.completed)done++;
    if(topic.date!==date||topic.endDate!==endDate)changed++;
    if(!validDateRange(date,endDate)){invalid??=row;ancestors[depth]=undefined;continue;}
    ancestors[depth]=date??ancestors[depth-1];
    if(!date){
      if(ancestors[depth])inherited.set(topic.id,ancestors[depth]!);
      else unscheduled++;
      continue;
    }
    count++;
    if(!first||date<first)first=date;
    if((endDate??date)>last)last=endDate??date;
    if((endDate??date)<today&&!row.completed)overdue++;
  }
  return {count,done,overdue,changed,unscheduled,first,last,invalid,inherited};
}

/** Filter the snapshot taken when the editor opens. Following topics keep
 * their place alongside the dated parent without acquiring an explicit date. */
export function visibleScheduleRows(rows:readonly ScheduleRow[],inherited:ReadonlyMap<Id,string>,
    {query,filter,byDate,today}:{query:string;filter:string;byDate:boolean;today:string}){
  const text=query.trim().toLowerCase();
  const day=(topic:Topic)=>topic.date??inherited.get(topic.id);
  const list=rows.filter(({topic,completed})=>{
    if(text&&![topic.text,day(topic),topic.endDate].some(value=>value?.toLowerCase().includes(text)))return false;
    if(filter==="全部")return true;
    if(filter==="未排期")return !day(topic);
    if(filter==="随父项")return inherited.has(topic.id);
    if(filter==="已排期")return !!topic.date;
    if(filter==="里程碑")return !!topic.date&&!topic.endDate;
    if(filter==="时间段")return !!topic.endDate;
    return scheduleStatus(topic,completed,today)===filter;
  });
  if(byDate)list.sort((a,b)=>{
    const x=day(a.topic)??"~",y=day(b.topic)??"~";
    return x===y?0:x<y?-1:1;
  });
  return list;
}

/** Fold the outline bottom-up. If a parent and its child are both selected,
 * propagate the new child dates, never an old parent range that has just been replaced. */
function rollupSchedule(rows:readonly ScheduleRow[],draft:ReadonlyMap<Id,TopicDates>,selected:ReadonlySet<Id>){
  type Span={date:string;endDate:string};
  const branches:(Span|undefined)[]=[],result=new Map(draft);
  function include(span:Span|undefined,{date,endDate}:TopicDates){
    if(!date)return span;
    const until=endDate??date;
    if(!span)return {date,endDate:until};
    return {date:date<span.date?date:span.date,endDate:until>span.endDate?until:span.endDate};
  }
  let found=false;
  for(let i=rows.length-1;i>=0;i--){
    const {topic,depth}=rows[i];
    let span=branches[depth];
    branches[depth]=undefined;
    if(span&&selected.has(topic.id)){
      result.set(topic.id,span);found=true;
    }else{
      const dates=draft.get(topic.id)??topic;
      if(!validDateRange(dates.date,dates.endDate))return;
      span=include(span,dates);
    }
    if(depth>1&&span)branches[depth-1]=include(branches[depth-1],span);
  }
  return found?result:undefined;
}

/** Chain in outline order. Only start days may skip weekends. Durations are always inclusive calendar days. */
function weekdayOnOrAfter(date:string){
  const day=calendarDay(date);
  if(day===undefined)return;
  const weekday=calendarDate(day).getUTCDay();
  return weekday===0||weekday===6?offsetCalendarDate(date,weekday===6?2:1):date;
}

/** Plan against the draft, failing the entire operation at calendar limits. */
export function reschedule(rows:readonly ScheduleRow[],draft:ReadonlyMap<Id,TopicDates>,selected:ReadonlySet<Id>,action:ScheduleAction){
  if(action.kind==="rollup")return rollupSchedule(rows,draft,selected);
  if("days" in action&&(!Number.isSafeInteger(action.days)||action.kind!=="shift"&&action.days<0||action.kind==="duration"&&!action.days))return;
  const result=new Map(draft);
  let index=0,previousFinish:string|undefined;
  for(const {topic} of rows){
    if(!selected.has(topic.id))continue;
    if(action.kind==="clear"){result.set(topic.id,{});continue;}
    const previous=draft.get(topic.id)??topic;
    if(action.kind==="milestone"){
      if(previous.date)result.set(topic.id,{date:previous.date});
      continue;
    }
    if(!validDateRange(previous.date,previous.endDate))return;
    let date:string|undefined;
    if(action.kind==="sequence")date=offsetCalendarDate(action.start,index++*action.days);
    else if(action.kind==="chain"){
      date=previousFinish?offsetCalendarDate(previousFinish,1+action.days):action.start;
      if(date&&action.weekdayStart)date=weekdayOnOrAfter(date);
    }else{
      if(!previous.date)continue;
      date=action.kind==="shift"?offsetCalendarDate(previous.date,action.days):previous.date;
    }
    if(!date)return;
    const duration=action.kind==="duration"?action.days:durationDays(previous);
    const endDate=duration?scheduleEnd(date,duration):undefined;
    if(duration&&!endDate||!validDateRange(date,endDate))return;
    previousFinish=endDate??date;
    result.set(topic.id,{date,endDate});
  }
  return result;
}

export function withSchedule(map:MindMap,changes:ReadonlyMap<Id,TopicDates>):MindMap|undefined{
  let topics:Record<Id,Topic>|undefined;
  for(const [id,{date,endDate}] of changes){
    if(!Object.hasOwn(map.topics,id)||!validDateRange(date,endDate))return;
    const {date:start,endDate:end,...topic}=map.topics[id];
    if(start===date&&end===endDate)continue;
    (topics??={...map.topics})[id]={...topic,...(date?{date}:{}),...(endDate?{endDate}:{})};
  }
  return topics?{...map,topics}:map;
}

/** Space-separated milestones and spreadsheet rows with an optional blank end column. */
export function parseSchedule(text:string):ScheduledAddition[]{
  const additions:ScheduledAddition[]=[];
  for(const [i,line] of text.split(/\r\n?|\n/u).entries()){
    if(!line.trim())continue;
    const match=/^(\S+)\s+(?:(\d{4}-\d{2}-\d{2})\s+)?(.+)$/u.exec(line.trim());
    const cells=line.split("\t").map(cell=>cell.trim());
    const [,date,end,title]=cells.length>=3?["",cells[0],cells[1],cells.slice(2).join(" ")]:match??[];
    const endDate=end||undefined;
    if(!date||!validDateRange(date,endDate)||!title?.trim()||title.length>MAX_TOPIC_LENGTH)
      throw new Error(`第 ${i+1} 行有误，请检查日期、先后顺序和主题（最多 ${MAX_TOPIC_LENGTH} 字）。`);
    additions.push({date,...(endDate?{endDate}:{}),text:title.trim()});
  }
  return additions;
}
