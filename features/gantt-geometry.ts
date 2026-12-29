import {calendarDay} from "../core/calendar-date.ts";
import type {GanttObject} from "../core/gantt.ts";
import {worldToLocal,type Point} from "../core/geometry.ts";
import {dayMax,dayMin,isoDay,weekday,type Bar} from "./gantt-calendar.ts";
import {dragDates,ganttPlan,type DragMode} from "./gantt.ts";
import {chartHeight,datedTask,ganttFrame,localToday,replaceTask,type CellField} from "./gantt-chart.ts";

export {ganttFrame};
export const ganttColumns=[
  {field:"text",x:38,right:202,label:"任务名称"},{field:"owner",x:202,right:267,label:"负责人"},
  {field:"date",x:267,right:335,label:"开始"},{field:"duration",x:335,right:382,label:"工期"},
  {field:"progress",x:382,right:435,label:"进度"},
] as const;

export type GanttDrag={index:number;mode:DragMode|"draw";day:number;fraction:number;step:number};
export type ChartHit=
  | {kind:"cell";index:number;field:CellField;x:number;y:number;w:number;h:number}
  | {kind:"open";index:-1;resolve?:boolean}
  | {kind:"complete"|"details";index:number}
  | {kind:"bar";index:number;drag:GanttDrag};
const layouts=new WeakMap<GanttObject,ReturnType<typeof layout>>();

/** One geometry for the screen, hit tests and exports. During a gesture keep the original time axis. */
export function chartLayout(chart:GanttObject,original?:GanttObject):ReturnType<typeof layout>{
  const cached=layouts.get(chart),today=localToday();
  if(cached?.plan.today===today&&!original)return cached;
  const result=layout(chart,today,original&&original.tasks!==chart.tasks?chartLayout(original).axis:undefined);
  if(!original)layouts.set(chart,result);
  return result;
}
function layout(chart:GanttObject,today:string,fixed?:{start:number;end:number}){
  const {left,pad}=ganttFrame,plan=ganttPlan(chart,today);
  const height=chartHeight(plan.rows.length),sy=chart.height/height;
  const width=Math.min(2000,Math.max(920,chart.width/sy)),sx=chart.width/width;
  const first=calendarDay(plan.first||today)!,last=calendarDay(plan.last||today)!;
  const start0=Math.max(dayMin,first-Math.max(1,weekday(first)));
  const days=Math.max(14,Math.ceil((last-start0+2)/7)*7);
  const saved=chart.range&&plan.first>=chart.range[0]&&plan.last<=chart.range[1]?chart.range:undefined;
  const end=fixed?.end??(saved?calendarDay(saved[1])!:Math.min(dayMax,start0+days-1));
  const start=fixed?.start??(saved?calendarDay(saved[0])!:Math.max(dayMin,end-days+1)),zoom=(width-pad-left)/(end-start+1);
  const axis={start,end,zoom};
  const bars=plan.rows.map(({start:date,finish,topic,summary}):Bar|undefined=>{
    if(!date||!finish)return;
    const a=left+(calendarDay(date)!-start)*zoom,b=left+(calendarDay(finish)!+1-start)*zoom;
    const milestone=!summary&&!topic.endDate;
    const w=milestone?16:Math.min(width-pad-left,Math.max(12,b-a-Math.min(6,zoom*.16)));
    return {x:Math.min(width-pad-w,Math.max(left,(a+b-w)/2)),width:w,milestone};
  });
  return {plan,width,height,sx,sy,axis,bars};
}

function chartHeaderHit(x:number,width:number):ChartHit|undefined{
  if(x>width-100)return {kind:"open",index:-1};
  if(x>=42&&x<360)return {kind:"cell",field:"title",index:-1,x:42,y:8,w:318,h:40};
}
export function chartHit(item:GanttObject,world:Point):ChartHit|undefined{
  const {sx,sy,width,height,bars,plan,axis}=chartLayout(item),p=worldToLocal(world,item);
  const x=p.x/sx,y=p.y/sy,{top,left,row,footer,pad}=ganttFrame;
  if(x<0||y<0||x>width||y>height)return;
  if(y<56)return chartHeaderHit(x,width);
  if(y<top)return;
  if(y>=height-footer){
    if(x<210)return {kind:"cell",field:"add",index:plan.rows.length,x:12,y:height-footer+4,w:240,h:36};
    if(x>width-205&&plan.conflicts)return {kind:"open",index:-1,resolve:true};
    return;
  }
  const index=Math.floor((y-top)/row),entry=plan.rows[index],bar=bars[index];
  if(x<38)return {kind:"complete",index};
  const field=ganttColumns.find(c=>x>=c.x&&x<c.right);
  if(field){
    if(field.field==="progress"&&entry.topic.childIds.length||entry.summary&&["date","duration"].includes(field.field))
      return {kind:"details",index};
    return {kind:"cell",index,field:field.field,x:field.x,y:top+row*index,w:field.right-field.x,h:row};
  }
  if(x<left)return {kind:"details",index};
  if(x>width-pad)return;
  const column=(x-left)/axis.zoom,day=Math.min(axis.end,axis.start+Math.floor(column));
  const drag=(mode:GanttDrag["mode"]):ChartHit=>({kind:"bar",index,
    drag:{index,mode,day,fraction:column-Math.floor(column),step:axis.zoom*sx}});
  if(bar&&x>=bar.x-2&&x<=bar.x+bar.width+2&&Math.abs(y-(top+row*(index+.5)))<15){
    if(entry.summary)return {kind:"details",index};
    if(!bar.milestone){
      const edge=Math.min(9,bar.width*.24);
      if(x<bar.x+edge)return drag("start");
      if(x>bar.x+bar.width-edge)return drag("finish");
    }
    return drag("move");
  }
  if(!entry.summary&&x<width-pad)return drag("draw");
}

export function previewSchedule(chart:GanttObject,{index,mode,day}:GanttDrag,days:number){
  const task=chart.tasks[index];
  if(!task||!Number.isSafeInteger(days))return chart;
  const to=Math.max(dayMin,Math.min(dayMax,day+days));
  const dates=mode==="draw"?{date:isoDay(Math.min(day,to)),endDate:isoDay(Math.max(day,to))}:dragDates(task,mode,days);
  if(!dates)return chart;
  const next=replaceTask(chart,index,datedTask(task,dates));
  if(next===chart)return chart;
  const {axis}=chartLayout(chart);
  return {...next,range:[isoDay(axis.start),isoDay(axis.end)] as const};
}
