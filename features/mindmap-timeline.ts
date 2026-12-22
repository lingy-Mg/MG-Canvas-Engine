import {calendarDate,calendarDay,dayFromCalendarDate,MAX_CALENDAR_DATE,MIN_CALENDAR_DATE} from "../core/calendar-date.ts";
import type {Id,Topic} from "../core/document.ts";
import {halfGridGap} from "../core/grid-metrics.ts";
import {durationDays} from "./mindmap-schedule.ts";
import type {MindStructureOptions} from "../core/mind-structure.ts";
import type {MeasuredTopic} from "./mindmap-structures.ts";

export type TimelineAxis=Readonly<{
  start:number;end:number;firstDay:number;lastDay:number;
  ticks:readonly {x:number;label:string}[];undated?:{start:number;end:number};
  stops?:readonly number[];
  ranges:readonly {topicId:Id;start:number;end:number;lane:number}[];
  rangeHeight:number;
}>;
export const TIMELINE_DATE_HEIGHT=21;
export const TIMELINE_TICK_FONT=11;
export const TIMELINE_LANE=14;
export function timelineCaption(topic:Topic):string{
  const {date,endDate}=topic;
  if(!date||!endDate)return date??"";
  const finish=date.slice(0,4)===endDate.slice(0,4)?endDate.slice(5):endDate;
  return `${date} – ${finish}  ·  ${durationDays(topic)} 天`;
}
export const branchLane=(branch:number)=>branch%2===0?-1:1;
export const timelineSide=(flow:MindStructureOptions["timelineFlow"],branch:number)=>flow==="horizontal"?-1:branchLane(branch);

/** Extrapolate the first/last interval during drags. A click stays on the printed ruler. */
export function timelineDayAt(axis:TimelineAxis,coordinate:number):number{
  const fraction=(coordinate-axis.start)/(axis.end-axis.start);
  const stops=axis.stops??[axis.firstDay,axis.lastDay],position=fraction*(stops.length-1);
  const i=Math.max(0,Math.min(stops.length-2,Math.floor(position)));
  return stops[i]+Math.round((position-i)*(stops[i+1]-stops[i]));
}

export function timelineCoordinate(axis:TimelineAxis,day:number):number{
  const stops=axis.stops??[axis.firstDay,axis.lastDay];
  let lo=0,hi=stops.length-1;
  while(hi-lo>1){
    const mid=(lo+hi)>>1;
    if(stops[mid]<=day)lo=mid;else hi=mid;
  }
  const position=lo+(day-stops[lo])/Math.max(1,stops[hi]-stops[lo]);
  return axis.start+(axis.end-axis.start)*position/(stops.length-1);
}

export function timelineDateAt(axis:TimelineAxis,coordinate:number):string{
  const day=timelineDayAt(axis,Math.max(axis.start,Math.min(axis.end,coordinate)));
  return calendarDate(day).toISOString().slice(0,10);
}

const cadences=[
  ["day",1,1],["day",2,2],["week",1,7],["week",2,14],
  ["month",1,30],["month",2,61],["month",3,91],["month",6,183],
  ["year",1,365],["year",2,730],["year",5,1826],["year",10,3652],["year",20,7305],
  ["year",50,18262],["year",100,36524],["year",250,91311],["year",500,182621],["year",1000,365243],["year",5000,1826212],
] as const;
type Cadence=readonly ["day"|"week"|"month"|"year",number,number];
const minDay=calendarDay(MIN_CALENDAR_DATE)!,maxDay=calendarDay(MAX_CALENDAR_DATE)!;

function rulerTick(day:number,[unit,step]:Cadence,advance=0):number{
  if(unit==="day"||unit==="week"){
    const offset=unit==="week"?3:0,period=step*(unit==="week"?7:1);
    return (Math.floor((day+offset)/period)+advance)*period-offset;
  }
  const date=calendarDate(day),months=unit==="year"?step*12:step;
  const index=(Math.floor((12*date.getUTCFullYear()+date.getUTCMonth())/months)+advance)*months;
  date.setUTCFullYear(Math.floor(index/12),index%12,1);
  return dayFromCalendarDate(date);
}

function calendarRuler(first:number,last:number,start:number,width:number,scale:number,setting:MindStructureOptions["timelineTicks"]){
  const divisions=Math.max(3,Math.min(256,Math.floor(width/(96*scale)))),range=last-first;
  let cadence:Cadence=cadences.find(([, ,days])=>days>=Math.max(1,range/divisions))??cadences.at(-1)!;
  if(setting&&setting!=="auto"){
    const unit=setting==="quarter"?"month":setting,step=setting==="quarter"?3:1;
    const days={day:1,week:7,month:30,year:365}[unit]*step;
    cadence=[unit,step*Math.max(1,Math.ceil(range/divisions/days)),days];
  }
  const pad=range<=2&&cadence[0]==="day"?1:0;
  const from=Math.max(minDay,rulerTick(first-pad,cadence));
  const to=Math.min(maxDay,rulerTick(last+pad,cadence,1));
  const xAt=(day:number)=>start+width*(day-from)/Math.max(1,to-from);
  const ticks:TimelineAxis["ticks"][number][]=[];
  for(let day=rulerTick(from,cadence);day<=to;day=rulerTick(day,cadence,1)){
    if(day<from)continue;
    const end=cadence[0]==="year"?4:cadence[0]==="month"?7:10;
    const x=xAt(day);
    const date=calendarDate(day),iso=date.toISOString();
    const label=setting==="quarter"?iso.slice(0,4)+" Q"+(Math.floor(date.getUTCMonth()/3)+1):iso.slice(0,end);
    if(!ticks.length||x-ticks.at(-1)!.x>=86*scale)ticks.push({x,label});
  }
  return {xAt,ticks,start,end:start+width,firstDay:from,lastDay:to};
}

function equalRuler(days:Set<number>,start:number,width:number,minStep:number){
  const stops=Array.from(days).sort((a,b)=>a-b);
  const step=Math.max(minStep,width/(stops.length-1));
  const positions=new Map(stops.map((day,i)=>[day,start+step*i]));
  const xAt=(day:number)=>positions.get(day)!;
  const ticks=stops.map(day=>({x:xAt(day),label:calendarDate(day).toISOString().slice(0,10)}));
  return {xAt,ticks,start,end:ticks.at(-1)!.x,firstDay:stops[0],lastDay:stops.at(-1)!,stops};
}

function timelineDates(rows:readonly MeasuredTopic[]){
  const root=rows[0],rootDay=calendarDay(root.topic.date),days=new Map<Id,number>();
  const entries:{row:MeasuredTopic;day:number|undefined;hasDate:boolean}[]=[];
  const stops=new Set<number>();
  let first=Infinity,last=-Infinity;
  function include(day:number|undefined){
    if(day===undefined)return;
    stops.add(day);first=Math.min(first,day);last=Math.max(last,day);
  }
  include(rootDay);include(calendarDay(root.topic.endDate));
  for(const row of rows.slice(1)){
    const own=calendarDay(row.topic.date);
    const day=own??(row.parent===undefined?undefined:days.get(row.parent));
    if(day!==undefined)days.set(row.topic.id,day);
    include(own);include(calendarDay(row.topic.endDate));
    entries.push({row,day,hasDate:own!==undefined});
  }
  if(first===Infinity)return;
  // Keep the tree order for ties. An undated subtopic follows its nearest dated ancestor.
  entries.sort((a,b)=>(a.day??Infinity)===(b.day??Infinity)?0:(a.day??Infinity)-(b.day??Infinity));
  return {entries,first,last,rootDay,stops};
}

type Slot={row:MeasuredTopic;anchor:number};
/** Minimize displacement from true dates. After subtracting card widths and gaps,
 * non-overlap is just a non-decreasing sequence of offsets (pooled adjacent means). */
function packLane(slots:Slot[],start:number,end:number,gap:number){
  const blocks:{first:number;sum:number;count:number}[]=[];
  let width=0;
  for(const [i,{row,anchor}] of slots.entries()){
    row.x=width;
    const current={first:i,sum:anchor-width-row.size.width/2,count:1};
    while(blocks.length){
      const prior=blocks.at(-1)!;
      if(prior.sum/prior.count<=current.sum/current.count)break;
      current.sum+=prior.sum;current.count+=prior.count;current.first=prior.first;blocks.pop();
    }
    blocks.push(current);width+=row.size.width+gap;
  }
  for(const {first,sum,count} of blocks){
    const shift=Math.max(start,Math.min(end-width+gap,sum/count));
    for(let i=first;i<first+count;i++)slots[i].row.x+=shift;
  }
}

/** Reuse the earliest finishing track, including for a large group of overlapping tasks. */
function rangeTracks(rows:MeasuredTopic[],xAt:(day:number)=>number,scale:number){
  const ranges:TimelineAxis["ranges"][number][]=[],heap:{lane:number;end:number}[]=[];
  for(const row of rows){
    const {id,date,endDate}=row.topic;
    if(!date||!endDate)continue;
    const start=xAt(calendarDay(date)!),end=xAt(calendarDay(endDate)!);
    ranges.push({topicId:id,start,end,lane:0});
  }
  ranges.sort((a,b)=>a.start-b.start||a.end-b.end);
  for(const range of ranges){
    const reuse=heap.length&&heap[0].end+12*scale<=range.start;
    range.lane=reuse?heap[0].lane:heap.length;
    let i=reuse?0:heap.length;
    if(reuse){
      while(i*2+1<heap.length){
        let child=i*2+1;
        if(child+1<heap.length&&heap[child+1].end<heap[child].end)child++;
        if(heap[child].end>=range.end)break;
        heap[i]=heap[child];i=child;
      }
    }else{
      while(i&&heap[(i-1)>>1].end>range.end){heap[i]=heap[(i-1)>>1];i=(i-1)>>1;}
    }
    heap[i]=range;
  }
  return {ranges,rangeHeight:heap.length*TIMELINE_LANE*scale};
}

export function placeTimeline(rows:MeasuredTopic[],scale:number,spacing:number,options:MindStructureOptions={}){
  const {timelineFlow:flow,timelineScale,timelineTicks}=options;
  const root=rows[0],dated=timelineDates(rows),heights:number[]=[],gap=halfGridGap((14+spacing)*scale),cardGap=halfGridGap((24+spacing)*scale);
  for(const {depth,size} of rows)heights[depth]=Math.max(heights[depth]??0,size.height);
  root.x=-root.size.width/2;root.y=-root.size.height/2;
  if(!dated){
    let left=root.size.width/2+cardGap;
    for(const row of rows.slice(1)){row.x=left;left+=row.size.width+cardGap;}
  }else{
    const {entries,first,last,rootDay,stops}=dated;
    const start=root.size.width/2+64*scale,lanes=new Map<number,Slot[]>(),widths=new Map<number,number>();
    let width=560*scale;
    for(const {row,day,hasDate} of entries){
      if(day===undefined)continue;
      const lane=timelineSide(flow,row.branch)*row.depth;
      const span=(widths.get(lane)??0)+row.size.width+cardGap;
      widths.set(lane,span);width=Math.max(width,span);
      if(!lanes.has(lane))lanes.set(lane,[]);
      lanes.get(lane)!.push({row,anchor:day});
      if(hasDate)row.timelineMark=day;
    }
    const {xAt,...ruler}=timelineScale==="equal"&&stops.size>1?equalRuler(stops,start,width,(flow==="vertical"?48:112)*scale):
      calendarRuler(first,last,start,width,scale,timelineScale==="equal"?undefined:timelineTicks);
    if(rootDay!==undefined)root.timelineMark=xAt(rootDay);
    for(const lane of lanes.values()){
      for(const slot of lane){
        slot.anchor=xAt(slot.anchor);
        if(slot.row.timelineMark!==undefined)slot.row.timelineMark=slot.anchor;
      }
      packLane(lane,start-24*scale,ruler.end+24*scale,cardGap);
    }
    const tracks=rangeTracks(rows,xAt,scale);
    const undatedStart=ruler.end+94*scale;
    let left=undatedStart;
    rows.length=1;
    for(const {row,day} of entries){
      if(day===undefined){row.x=left;left+=row.size.width+cardGap;}
      rows.push(row);
    }
    root.timelineAxis={...ruler,...tracks,...(left>undatedStart?{undated:{start:undatedStart,end:left}}:{})};
  }
  const offsets=[0,heights[1]/2];
  for(let i=2;i<heights.length;i++)offsets[i]=offsets[i-1]+(heights[i-1]+heights[i])/2+gap;
  for(const row of rows.slice(1)){
    const side=timelineSide(flow,row.branch),depth=row.depth;
    const margin=dated?(side>0&&flow==="vertical"?110:56):36;
    const base=halfGridGap((margin+spacing)*scale)+(side<0?root.timelineAxis?.rangeHeight??0:0);
    row.y=side*(base+offsets[depth])-row.size.height/2;
    if(depth>1)row.timelineRail=side*(base+offsets[depth-1]+heights[depth-1]/2+gap/2);
  }
}
