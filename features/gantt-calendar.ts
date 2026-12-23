import {calendarDate,calendarDay,dayFromCalendarDate,MAX_CALENDAR_DATE,MIN_CALENDAR_DATE} from "../core/calendar-date.ts";
import type {GanttRow} from "./gantt.ts";

export const dayMin=calendarDay(MIN_CALENDAR_DATE)!,dayMax=calendarDay(MAX_CALENDAR_DATE)!;
export const isoDay=(day:number)=>calendarDate(day).toISOString().slice(0,10);
export const weekday=(day:number)=>(calendarDate(day).getUTCDay()+6)%7;
export const ganttScales={"日":36,"周":12,"月":3.5,"季":1,"全览":0};
export type GanttScale=keyof typeof ganttScales;
export type CalendarTick={day:number;end:number;label:string;group:string;weekend:boolean};
export function calendarZoom(scale:GanttScale,span:number,viewport:number){
  return ganttScales[scale]||Math.min(36,Math.max(36,viewport-64)/span);
}

/** Use a bounded scroll surface even at day scale on a millennia-long plan. */
export function ganttAxis(first:number,last:number,zoom:number,anchor:number,viewport:number){
  const pad=Math.max(30,Math.ceil(viewport/zoom)),radius=Math.ceil(4_000_000/zoom);
  const start=Math.max(dayMin,anchor-radius,Math.min(first,anchor)-pad);
  const end=Math.min(dayMax,anchor+radius,Math.max(last,anchor)+pad);
  return {start,end,zoom,width:Math.round((end-start+1)*zoom)};
}
export type Axis=ReturnType<typeof ganttAxis>;

function yearStart(year:number){
  const d=calendarDate(0);d.setUTCFullYear(year,0,1);
  return dayFromCalendarDate(d);
}

/** Generate only the visible calendar bands. Weeks always start on Monday. */
export function calendarTicks(left:number,right:number,zoom:number){
  const ticks:CalendarTick[]=[];
  const unit=zoom>=28?"day":zoom>=8?"week":zoom>=1.9?"month":zoom>=.62?"quarter":"year";
  let d=Math.max(dayMin,Math.floor(left));
  const yearStep=[1,2,5,10,20,50,100,200,500,1000,2000,5000,10000].find(n=>365*n*zoom>=64)??10000;
  if(unit==="week")d-=weekday(d);
  if(unit==="month"||unit==="quarter"){
    const date=calendarDate(d);
    date.setUTCDate(1);
    if(unit==="quarter")date.setUTCMonth(Math.floor(date.getUTCMonth()/3)*3);
    d=dayFromCalendarDate(date);
  }
  if(unit==="year")d=yearStart(Math.floor((calendarDate(d).getUTCFullYear()-1)/yearStep)*yearStep+1);
  for(;d<=Math.min(dayMax,right);){
    const date=calendarDate(d),year=date.getUTCFullYear(),month=date.getUTCMonth()+1,number=date.getUTCDate();
    let end:number,label:string,group=year+" 年";
    if(unit==="day"){
      end=d+1;label=number+" "+"一二三四五六日"[weekday(d)];group=year+" 年 "+month+" 月";
    }else if(unit==="week"){
      end=d+7;label=month+"/"+number;group=year+" 年 "+month+" 月";
    }else if(unit==="month"||unit==="quarter"){
      const quarter=unit==="quarter";
      date.setUTCMonth(month-1+(quarter?3:1));
      end=dayFromCalendarDate(date);label=quarter?"Q"+Math.ceil(month/3):month+" 月";
    }else{
      group="年份";label=String(year);end=yearStart(year+yearStep);
    }
    ticks.push({day:d,end,label,group,weekend:unit==="day"&&weekday(d)>=5});
    d=end;
  }
  return ticks;
}

export function tickGroups(ticks:CalendarTick[]){
  const groups:{day:number;end:number;label:string}[]=[];
  for(const tick of ticks){
    const last=groups.at(-1);
    if(last?.label===tick.group)last.end=tick.end;
    else groups.push({day:tick.day,end:tick.end,label:tick.group});
  }
  return groups;
}

export function ganttBar(row:GanttRow,axis:Axis){
  if(!row.start||!row.finish)return;
  const {start,zoom}=axis,left=(calendarDay(row.start)!-start)*zoom,right=(calendarDay(row.finish)!+1-start)*zoom;
  const milestone=!row.summary&&!row.topic.endDate;
  const width=milestone?16:Math.max(7,right-left-Math.min(6,zoom*.16));
  const x=(left+right-width)/2;
  return {x,width,milestone};
}
export type Bar=NonNullable<ReturnType<typeof ganttBar>>;

export function dependencyPath(a:Bar,y1:number,b:Bar,y2:number,rowHeight:number){
  const x1=Math.round(a.x+a.width),x2=Math.round(b.x);
  const turn=Math.min(x1+14,Math.round((x1+x2)/2));
  const middle=y1+Math.sign(y2-y1)*rowHeight/2;
  return x2-x1>18?"M"+x1+" "+y1+"H"+turn+"V"+y2+"H"+(x2-1):
    "M"+x1+" "+y1+"h8V"+middle+"H"+(x2-10)+"V"+y2+"H"+(x2-1);
}

export const branchColors=["#4876dc","#088b82","#8c62d6","#c47728","#c25480","#408cb3"];
