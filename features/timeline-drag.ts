import {calendarDate,calendarDay,MAX_CALENDAR_DATE,MIN_CALENDAR_DATE} from "../core/calendar-date.ts";
import type {Box,Point} from "../core/geometry.ts";
import type {Topic} from "../core/document.ts";
import {timelineCoordinate,timelineDayAt,timelineDayDelta,type TimelineAxis} from "./mindmap-timeline.ts";

export type TimelineTick=Readonly<{at:number;box:Box}>;
type DropZone=Readonly<{min:number;max:number;ticks:readonly TimelineTick[]}>;

/** Coordinates are local to the map. Keep the ruler fixed until pointer release. */
export type TimelineGrip=Readonly<{
  axis:TimelineAxis;along:"x"|"y";cross:number;offset:number;
  mode:"move"|"start"|"end"|"create"|"assign";bar?:boolean;resizable?:boolean;
  drop?:DropZone;
}>;
export type TimelineDrag=Readonly<{
  grip:TimelineGrip;grab:number;
}&({first:number;last:number;range:boolean}|{drop:DropZone})>;
export type TimelinePreview=Readonly<{
  date?:string;endDate?:string;days:number;delta:number;from:Point;to:Point;assign?:boolean;
}>;
const minimum=calendarDay(MIN_CALENDAR_DATE)!,maximum=calendarDay(MAX_CALENDAR_DATE)!;
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const iso=(day:number)=>calendarDate(day).toISOString().slice(0,10);

/** A printed date is an exact target for both clicks and drops. */
export function timelineTickAt(ticks:readonly TimelineTick[],along:"x"|"y",point:Point):number|undefined{
  let tick:number|undefined;
  for(const {at,box} of ticks){
    if(point.x<box.at.x||point.x>box.at.x+box.width||point.y<box.at.y||point.y>box.at.y+box.height)continue;
    if(tick===undefined||Math.abs(point[along]-at)<Math.abs(point[along]-tick))tick=at;
  }
  return tick;
}

export function beginTimelineDrag(grip:TimelineGrip,topic:Topic,point:Point,addDate?:string):TimelineDrag|undefined{
  if(grip.mode==="assign"){
    if(topic.date||!grip.axis.undated||!grip.drop)return;
    return {grip,grab:point[grip.along]-grip.offset,drop:grip.drop};
  }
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

export function previewTimelineDrag(drag:TimelineDrag,displacement:number,lateral=drag.grip.cross):TimelinePreview{
  const {grip,grab}=drag,{axis,along,cross,offset,mode}=grip;
  const position=(at:number,other=cross):Point=>along==="x"?{x:offset+at,y:other}:{x:other,y:offset+at};
  if("drop" in drag){
    // An undated dot has no date to shift. Only a release over the ruler
    // or a label assigns a day. Dragging back to the waiting area cancels.
    const raw=grab+displacement,{min,max,ticks}=drag.drop;
    const tick=timelineTickAt(ticks,along,position(raw,lateral)),at=tick===undefined?raw:tick-offset;
    const assign=at>=axis.start-1e-6&&at<=axis.end+1e-6&&lateral>=min&&lateral<=max;
    const day=assign?timelineDayAt(axis,clamp(at,axis.start,axis.end)):undefined;
    const from=position(day===undefined?at:timelineCoordinate(axis,day));
    return {assign,date:day===undefined?undefined:iso(day),days:assign?1:0,delta:0,from,to:from};
  }
  const {first,last}=drag;
  const shift=timelineDayDelta(axis,grab,displacement);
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
  return {date:iso(start),endDate:drag.range||start!==end?iso(end):undefined,days:end-start+1,
    delta:mode==="end"?end-last:start-first,
    from:position(timelineCoordinate(axis,start)),to:position(timelineCoordinate(axis,end))};
}
