import type {ShapeObject,Id} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import type {Point} from "../core/geometry.ts";
import {localToWorld} from "../core/geometry.ts";
import type {Lookup} from "../features/interaction-values.ts";
import type {Primitive} from "./board.ts";
import {boardSchedule,scheduleRows} from "../features/task-view.ts";
import {calendarDay} from "../core/calendar-date.ts";
import {controlField,controlLabel,controlSource,readField} from "../features/interaction-values.ts";

const point=(x:number,y:number)=>({x,y});
type Line=(p:Point[],color:string,width:number,arrow?:undefined,curved?:boolean,pick?:boolean)=>void;
export function controlLayout(id:Id,object:ShapeObject,action:Interaction,lookup:Lookup,items:Primitive[],line:Line,
                              order:readonly Id[],hidden?:ReadonlySet<Id>){
  const caption=controlLabel(id,object.label,action,lookup);
  if(action.kind==="progress"&&object.shape==="rect"&&object.width>=44&&object.height>=26){
    const value=Number(readField(lookup,controlSource(id,action),controlField(action)));
    if(Number.isFinite(value)){
      const at=(x:number)=>localToWorld(point(x,object.height-7),object);
      line([at(12),at(object.width-12)],"#C1CDDC",3,undefined,false,false);
      if(value>0)line([at(12),at(12+(object.width-24)*Math.min(100,value)/100)],"#238566",3,undefined,false,false);
    }
  }
  if(action.kind==="gantt"&&object.rotation===0&&object.width>=200&&object.height>=70){
    const rows=scheduleRows(lookup,order,action,Math.min(24,Math.floor((object.height-36)/24)),hidden);
    const x=object.at.x,y=object.at.y,w=object.width;
    const label=(text:string,dx:number,dy:number,maxWidth:number,weight=500)=>items.push({kind:"text",fontFamily:object.fontFamily,text,
      at:point(x+dx,y+dy),size:12,color:"#243751",darkColor:"#DCEBFF",align:"left",weight,maxWidth});
    label(caption+"  ↗",12,17,w-24,700);
    const days=rows.flatMap(t=>t.date?[calendarDay(t.date)!,calendarDay(t.endDate??t.date)!]:[]);
    const first=Math.min(...days),span=Math.max(...days)-first+1;
    if(!rows.length)label(boardSchedule(action)?"暂无任务":"请检查任务引用",12,44,w-24);
    for(const [i,t] of rows.entries()){
      const pct=Number(readField(lookup,t.ref,"progress")),top=43+i*24,left=x+w*.52,right=x+w-14;
      label((pct===100?"☑ ":"☐ ")+t.name,12+Math.min(20,t.depth*8),top,w*.36-22);
      label(pct+"%",w*.39,top,w*.13);
      line([point(left,y+top),point(right,y+top)],"#CAD2DE",2,undefined,false,false);
      if(!t.date)continue;
      const a=left+(calendarDay(t.date)!-first)*(right-left)/span;
      const b=left+(calendarDay(t.endDate??t.date)!-first+1)*(right-left)/span;
      const draw=(end:number,color:string)=>line([point(a,y+top),point(end,y+top)],color,8,undefined,false,false);
      draw(t.endDate?b:a+2,"#87A7DD");if(pct)draw(t.endDate?a+(b-a)*pct/100:a+2,"#238566");
    }
    return '';
  }
  return caption;
}
