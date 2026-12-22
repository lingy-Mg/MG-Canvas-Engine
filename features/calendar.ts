import {calendarDate,calendarDay} from "../core/calendar-date.ts";
import {MAX_DAY_TEXT,validMonth,type CalendarObject} from "../core/calendar.ts";
import {gridPoint,worldToLocal,localToWorld,type Point} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";
import {gridDimensions} from "../core/grid-metrics.ts";

export const initialCalendarBox=gridDimensions(38,28);
export const minimumCalendarBox={width:294,height:276};
const pad=(d:number)=>String(d).padStart(2,"0");
export const localDay=(now=new Date())=>String(now.getFullYear()).padStart(4,"0")+"-"+pad(now.getMonth()+1)+"-"+pad(now.getDate());
export function createCalendar(at:Point,month=localDay().slice(0,7)):CalendarObject{
  return {kind:"calendar",id:allocateId("calendar"),at:gridPoint(at),rotation:0,...initialCalendarBox,
    month,weekStart:1,weekends:true,lines:2,accent:"#ff6000",entries:{}};
}
export function shiftMonth(month:string,delta:number){
  const index=Number(month.slice(0,4))*12+Number(month.slice(5))-1+delta;
  return index<12||index>=120000?month:String(Math.floor(index/12)).padStart(4,"0")+"-"+pad(index%12+1);
}
export function calendarMonth(item:CalendarObject,month:string){
  return validMonth(month)&&month!==item.month?{...item,month}:item;
}
export function editDay(item:CalendarObject,day:string,input:string):CalendarObject{
  if(calendarDay(day)===undefined||input.length>MAX_DAY_TEXT)throw new Error("日程日期或长度无效");
  const text=input.split(/\r\n?|\n/).map(s=>s.trim()).filter(Boolean).join("\n");
  if((item.entries[day]??"")===text)return item;
  const entries={...item.entries};
  if(text)entries[day]=text;else delete entries[day];
  return {...item,entries};
}

/** One layout for painting and pointer hit testing, including months with six weeks. */
export function calendarGrid(item:CalendarObject){
  const {month,width,height,weekStart}=item,first=calendarDay(month+"-01")!;
  const lead=(calendarDate(first).getUTCDay()-weekStart+7)%7;
  const count=month==="9999-12"?31:calendarDay(shiftMonth(month,1)+"-01")!-first;
  const rows=Math.ceil((count+lead)/7);
  const unit=Math.min(1,width/minimumCalendarBox.width,height/minimumCalendarBox.height);
  const head=48*unit,top=head+26*unit,cw=width/7,rh=(height-top)/rows;
  const step=40*unit,start=width-step*3.6;
  const title=Number(month.slice(0,4))+" 年 "+Number(month.slice(5))+" 月";
  const date=(n:number)=>month+"-"+pad(n);
  const cells=Array.from({length:count},(_,i)=>{
    const pos=i+lead,col=pos%7,row=Math.floor(pos/7);
    return {day:date(i+1),number:i+1,x:col*cw,y:top+row*rh};
  });
  return {lead,count,rows,unit,head,top,cw,rh,step,start,title,cells};
}
export function calendarCell(item:CalendarObject,day:string){
  const {cw,rh,cells}=calendarGrid(item),cell=cells.find(c=>c.day===day);
  if(cell)return {at:localToWorld(cell,item),width:cw,height:rh,rotation:item.rotation};
}
export function calendarHit(item:CalendarObject,point:Point){
  const {x,y}=worldToLocal(point,item);
  if(x<0||y<0||x>=item.width||y>=item.height)return;
  const {head,top,step,start,cw,rh,cells,lead}=calendarGrid(item);
  if(y<head&&x>=start){
    if(x<start+step*1.6)return {month:localDay().slice(0,7),today:true};
    return {month:shiftMonth(item.month,x<start+step*2.6?-1:1)};
  }
  if(y<top)return;
  const cell=cells[Math.floor((y-top)/rh)*7+Math.floor(x/cw)-lead];
  if(cell)return {day:cell.day};
}
