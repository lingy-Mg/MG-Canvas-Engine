import {calendarDate,calendarDay,MAX_CALENDAR_DATE,MIN_CALENDAR_DATE} from "../core/calendar-date.ts";
import type {Point} from "../core/geometry.ts";
import type {Topic} from "../core/document.ts";
import {timelineCoordinate,timelineDayAt,type TimelineAxis} from "./mindmap-timeline.ts";

/** Coordinates are local to the map. Keep the ruler fixed until pointer release. */
export type TimelineGrip=Readonly<{
  axis:TimelineAxis;along:"x"|"y";cross:number;offset:number;
  mode:"move"|"start"|"end"|"create";bar?:boolean;resizable?:boolean;
}>;
export type TimelineDrag=Readonly<{
  grip:TimelineGrip;first:number;last:number;range:boolean;grab:number;
}>;
export type TimelinePreview=Readonly<{
  date:string;endDate?:string;days:number;delta:number;from:Point;to:Point;
}>;
const minimum=calendarDay(MIN_CALENDAR_DATE)!,maximum=calendarDay(MAX_CALENDAR_DATE)!;
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const iso=(day:number)=>calendarDate(day).toISOString().slice(0,10);

export function beginTimelineDrag(grip:TimelineGrip,topic:Topic,point:Point,addDate?:string):TimelineDrag|undefined{
  const create=grip.mode==="create",first=calendarDay(create?addDate:topic.date);
  if(first===undefined)return;
  const end=create?undefined:calendarDay(topic.endDate),last=end??first;
  if(end===undefined&&(grip.mode==="end"||grip.mode==="start"))return;
  const startAt=timelineCoordinate(grip.axis,first),endAt=timelineCoordinate(grip.axis,last);
  // Preserve the grab offset, even when distinct days have equal spacing on the ruler.
  const grab=grip.mode==="end"?endAt:grip.mode==="move"&&grip.bar?
    clamp(point[grip.along]-grip.offset,startAt,endAt):startAt;
  return {grip,first,last,range:end!==undefined,grab};
}

export function previewTimelineDrag(drag:TimelineDrag,displacement:number):TimelinePreview{
  const {first,last,grip,grab}=drag,{axis,along,cross,offset,mode}=grip;
  const shift=timelineDayAt(axis,grab+displacement)-timelineDayAt(axis,grab);
  let start=first,end=last;
  if(mode==="move"){
    const days=clamp(shift,minimum-first,maximum-last);
    start+=days;end+=days;
  }else if(mode==="start")start=clamp(first+shift,minimum,last);
  else if(mode==="end")end=clamp(last+shift,first,maximum);
  else{
    const other=clamp(first+shift,minimum,maximum);
    start=Math.min(first,other);end=Math.max(first,other);
  }
  const position=(day:number):Point=>{
    const at=offset+timelineCoordinate(axis,day);
    return along==="x"?{x:at,y:cross}:{x:cross,y:at};
  };
  return {date:iso(start),endDate:drag.range||start!==end?iso(end):undefined,days:end-start+1,
    delta:mode==="end"?end-last:start-first,from:position(start),to:position(end)};
}
