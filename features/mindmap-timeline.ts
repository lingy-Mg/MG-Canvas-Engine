import {calendarDate,calendarDay,dayFromCalendarDate,MAX_CALENDAR_DATE,MIN_CALENDAR_DATE} from "../core/calendar-date.ts";
import type {Id} from "../core/document.ts";
import type {MindStructureOptions} from "../core/mind-structure.ts";
import type {MeasuredTopic} from "./mindmap-structures.ts";

export type TimelineAxis=Readonly<{
  start:number;end:number;firstDay:number;lastDay:number;
  ticks:readonly {x:number;label:string}[];undated?:{start:number;end:number};
}>;
export const TIMELINE_DATE_HEIGHT=17;
export const TIMELINE_TICK_FONT=10;
export const branchLane=(branch:number)=>branch%2===0?-1:1;
export const timelineSide=(flow:MindStructureOptions["timelineFlow"],branch:number)=>flow==="horizontal"?-1:branchLane(branch);

export function timelineDateAt(axis:TimelineAxis,coordinate:number):string{
  const fraction=Math.max(0,Math.min(1,(coordinate-axis.start)/(axis.end-axis.start)));
  const day=axis.firstDay+Math.round(fraction*(axis.lastDay-axis.firstDay));
  return calendarDate(day).toISOString().slice(0,10);
}

const cadences=[
  ["day",1,1],["day",2,2],["week",1,7],["week",2,14],
  ["month",1,30],["month",2,61],["month",3,91],["month",6,183],
  ["year",1,365],["year",2,730],["year",5,1826],["year",10,3652],["year",20,7305],
  ["year",50,18262],["year",100,36524],["year",250,91311],["year",500,182621],["year",1000,365243],["year",5000,1826212],
] as const;
type Cadence=typeof cadences[number];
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

function calendarRuler(first:number,last:number,start:number,width:number,scale:number){
  const divisions=Math.max(3,Math.min(10,Math.floor(width/(90*scale)))),range=last-first;
  const cadence=cadences.find(([, ,days])=>days>=Math.max(1,range/divisions))??cadences.at(-1)!;
  const from=Math.max(minDay,rulerTick(first-(range<=2?1:0),cadence));
  const to=Math.min(maxDay,rulerTick(last+(range<=2?1:0),cadence,1));
  const xAt=(day:number)=>start+width*(day-from)/Math.max(1,to-from);
  const ticks:TimelineAxis["ticks"][number][]=[];
  for(let day=rulerTick(from,cadence);day<=to;day=rulerTick(day,cadence,1)){
    if(day<from)continue;
    const end=cadence[0]==="year"?4:cadence[0]==="month"?7:10;
    ticks.push({x:xAt(day),label:calendarDate(day).toISOString().slice(0,end)});
  }
  return {xAt,ticks,start,end:start+width,firstDay:from,lastDay:to};
}

function timelineDates(rows:readonly MeasuredTopic[]){
  const root=rows[0],rootDay=calendarDay(root.topic.date),days=new Map<Id,number>();
  const entries:{row:MeasuredTopic;day:number|undefined;hasDate:boolean}[]=[];
  let first=rootDay??Infinity,last=rootDay??-Infinity;
  for(const row of rows.slice(1)){
    const own=calendarDay(row.topic.date);
    const day=own??(row.parent===undefined?undefined:days.get(row.parent));
    if(day!==undefined){days.set(row.topic.id,day);first=Math.min(first,day);last=Math.max(last,day);}
    entries.push({row,day,hasDate:own!==undefined});
  }
  if(first===Infinity)return;
  // Keep the tree order for ties. An undated subtopic follows its nearest dated ancestor.
  entries.sort((a,b)=>(a.day??Infinity)===(b.day??Infinity)?0:(a.day??Infinity)-(b.day??Infinity));
  return {entries,first,last,rootDay};
}

export function placeTimeline(rows:MeasuredTopic[],scale:number,spacing:number,flow:MindStructureOptions["timelineFlow"]){
  const root=rows[0],dated=timelineDates(rows),heights:number[]=[],gap=(14+spacing)*scale,cardGap=(24+spacing)*scale;
  for(const {depth,size} of rows)heights[depth]=Math.max(heights[depth]??0,size.height);
  const offsets=[0,((dated?(flow==="vertical"?104:52):36)+spacing)*scale+(heights[1]??0)/2];
  for(let i=2;i<heights.length;i++)offsets[i]=offsets[i-1]+(heights[i-1]+heights[i])/2+gap;
  const shape=(row:MeasuredTopic,left:number)=>{
    const side=timelineSide(flow,row.branch),depth=row.depth;
    row.x=left;row.y=side*offsets[depth]-row.size.height/2;
    if(depth>1)row.timelineRail=side*(offsets[depth-1]+heights[depth-1]/2+gap/2);
  };
  let left=-root.size.width/2;
  if(!dated){
    for(const row of rows){shape(row,left);left+=row.size.width+cardGap;}
    return;
  }
  shape(root,left);left+=root.size.width+cardGap;
  const {entries,first,last,rootDay}=dated;
  const length=entries.reduce((n,{row,day})=>day===undefined?n:n+row.size.width+cardGap,0);
  const axis=calendarRuler(first,last,root.size.width/2+56*scale,Math.max(520*scale,length),scale);
  if(rootDay!==undefined)root.timelineMark=axis.xAt(rootDay);
  let undatedStart:number|undefined;
  for(const {row,day,hasDate} of entries){
    if(day===undefined){
      if(undatedStart===undefined){undatedStart=Math.max(left,axis.end+78*scale);left=undatedStart+18*scale;}
    }else{
      const anchor=axis.xAt(day);
      left=Math.max(left,anchor-row.size.width/2);
      if(hasDate)row.timelineMark=anchor;
    }
    shape(row,left);left+=row.size.width+cardGap;
  }
  const {xAt:_xAt,...ruler}=axis;
  root.timelineAxis={...ruler,...(undatedStart===undefined?{}:{undated:{start:undatedStart,end:left}})};
  rows.length=1;
  for(const {row} of entries)rows.push(row);
}
