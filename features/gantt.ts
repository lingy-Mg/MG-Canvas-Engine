import type {GanttObject} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";
import {calendarDate,dayFromCalendarDate} from "../core/calendar-date.ts";

export {isGantt,type GanttObject} from "../core/document.ts";
export const initialGanttBox={width:616,height:286};
export const minimumGanttBox={width:260,height:120};
export function createGantt(at:Point,id=allocateId("gantt")):GanttObject{
  return {kind:"shape",shape:"rect",id,at,...initialGanttBox,label:"任务甘特图",rotation:0,cornerRadius:10,
    fill:"#FFFFFF",stroke:"#ABA9A5",interaction:{kind:"gantt",version:1}};
}

/** Positions are fractions of the same inclusive day range used for the bars.
 * In month mode advance to real month boundaries, including leap years. */
export function ganttTicks(first:number,span:number,scale="auto",capacity=6){
  const mode=scale==="auto"?span>100?"month":span>20?"week":"day":scale;
  const every=mode==="day"?1:mode==="week"?7:30;
  const step=Math.max(1,Math.ceil(span/every/capacity));
  const ticks:{fraction:number;label:string}[]=[];
  const end=first+span;
  for(let day=first;day<end;){
    const date=calendarDate(day),fraction=(day-first)/span;
    if(!ticks.length||fraction-ticks.at(-1)!.fraction>=.9/capacity&&1-fraction>=.88/capacity)
      ticks.push({fraction,label:mode==="month"?date.toISOString().slice(0,7):date.toISOString().slice(5,10)});
    if(mode==="month"){
      date.setUTCMonth(date.getUTCMonth()+step,1);day=dayFromCalendarDate(date);
    }else day+=step*every;
  }
  return ticks;
}
