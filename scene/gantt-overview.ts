import type {Id,ShapeObject} from "../core/document.ts";
import {calendarDay} from "../core/calendar-date.ts";
import type {Interaction} from "../core/interactions.ts";
import {ganttTicks} from "../features/gantt-overview.ts";
import {boardSchedule,scheduleRows} from "../features/task-view.ts";
import {controlLabel,readField,type Lookup} from "../features/interaction-values.ts";
import {graphemePrefix} from "../features/text-layout.ts";
import {diagramInk,labelSurface,mixHexColor} from "../platform/theme.ts";
import type {Primitive} from "./board.ts";

/** Use the same bounded set and row heights for painting and picking. */
export function ganttRows(h:number,c:Interaction,get:Lookup,order:readonly Id[],hidden?:ReadonlySet<Id>){
  const head=h<84?34:58;
  const limit=Math.min(24,Math.max(1,Math.floor((h-head-2)/20)));
  const rows=scheduleRows(get,order,c,limit,hidden);
  const step=Math.min(c.settings?.variant==="compact"?22:26,Math.floor((h-head-2)/Math.max(1,rows.length)));
  return {head,rows,step};
}

export function ganttLayout(item:ShapeObject,c:Interaction,get:Lookup,order:readonly Id[],hidden:ReadonlySet<Id>|undefined,
                            darkFill:string,items:Primitive[]){
  const {at,width:w,height:h}=item;
  const point=(x:number,y:number)=>({x:x+at.x,y:y+at.y});
  const palette=(fill:string,theme:"light"|"dark")=>{
    const paper=labelSurface(fill,theme),ink=diagramInk(paper,theme);
    return {ink,muted:mixHexColor(paper,ink,.73),grid:mixHexColor(paper,ink,.15),head:mixHexColor(paper,ink,.055)};
  };
  const light=palette(item.fill,"light"),dark=palette(darkFill,"dark");
  function label(text:string,x:number,y:number,width:number,size=12,weight=500,right=false,muted=false){
    const short=graphemePrefix(text,Math.max(1,Math.floor(width/size*1.85)));
    items.push({kind:"text",at:point(x,y),fontFamily:item.fontFamily,size,weight,align:right?"right":"left",maxWidth:width,
      text:short.length<text.length?short+"…":text,color:muted?light.muted:light.ink,darkColor:muted?dark.muted:dark.ink});
  }
  function rule(x:number,y:number,endX:number,endY:number){
    items.push({kind:"path",points:[point(x,y),point(endX,endY)],width:1,color:light.grid,darkColor:dark.grid});
  }
  function block(x:number,y:number,width:number,height:number,fill:string,darkFill=fill,diamond=false){
    items.push({kind:"box",shape:diamond?"diamond":"rect",box:{at:point(x,y),width,height,rotation:0},
      radius:height>16?0:Math.min(3,width/2),fill,darkFill,stroke:"transparent",strokeWidth:0});
  }
  const {head,rows,step}=ganttRows(h,c,get,order,hidden);
  const dates=rows.flatMap(t=>t.date?[t.date,t.endDate??t.date]:[]).sort();
  const range=dates.length&&w>=350?dates[0]+" — "+dates.at(-1):"";
  label(controlLabel(item.id,item.label,c,get)||"甘特图",12,17,w-(range?220:48),14,700);
  if(range)label(range,w-36,17,164,12,500,true,true);
  label("↗",w-11,17,18,16,700,true);
  const split=Math.round(Math.min(252,w*.43)),left=split+8,width=w-12-left;
  if(head>34){
    block(1,34,w-2,24,light.head,dark.head);
    rule(1,34,w-1,34);
    label("任务",12,46,40,12,600,false,true);
    label("进度",split-9,46,34,12,600,true,true);
  }
  rule(1,head,w-1,head);rule(split,34,split,h-1);
  const first=dates.length?calendarDay(dates[0])!:0;
  const span=dates.length?calendarDay(dates.at(-1))!-first+1:1;
  if(dates.length){
    const capacity=Math.max(1,Math.floor(width/(c.settings?.scale==="month"||span>100?58:43)));
    for(const {fraction,label:text} of ganttTicks(first,span,c.settings?.scale,capacity)){
      const x=left+width*fraction;
      if(head>34)label(text,x,46,Math.min(53,w-x-3),12,500,false,true);
      rule(x,head,x,h-1);
    }
  }else{
    if(head>34)label("工期",left,46,width,12,600,false,true);
    for(let i=1;i<5;i++)rule(left+width*i/5,head,left+width*i/5,h-1);
  }
  if(!rows.length)label(boardSchedule(c)?"暂无任务":"请检查任务引用",12,head+16,split-18,12,500,false,true);
  for(const [i,t] of rows.entries()){
    const y=head+(i+.5)*step,x=12+Math.min(24,t.depth*10);
    const progress=Number(readField(get,t.ref,"progress"))||0;
    label(t.name||"—",x,y,Math.max(18,split-x-48),12,t.branch?700:500);
    label(progress+"%",split-9,y,36,12,500,true,true);
    if(y+step/2<h-3)rule(1,y+step/2,w-1,y+step/2);
    if(!t.date){label("未排期",left+4,y,width-6,12,500,false,true);continue;}
    const unit=width/span,start=left+(calendarDay(t.date)!-first)*unit;
    if(!t.endDate){
      block(start+unit/2-5,y-5,10,10,progress===100?"#219875":"#ED812D",undefined,true);
      continue;
    }
    const length=Math.max(2,(calendarDay(t.endDate)!-calendarDay(t.date)!+1)*unit);
    const a=Math.min(start,left+width-length);
    block(a,y-5,length,10,"#B4CEF9","#415B84");
    if(progress)block(a,y-5,length*progress/100,10,progress===100?"#219875":"#356FDB",progress===100?"#40C8A0":"#79AAFF");
  }
}
