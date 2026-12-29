import {memberOf} from "../core/task-links.ts";
import type {CalendarObject} from "../core/calendar.ts";
import {calendarGrid,localDay} from "../features/calendar.ts";
import {calendarHoliday} from "../features/calendar-holidays.ts";
import {appointments,calendarNote,noteColors} from "../features/calendar-notes.ts";
import {worldToLocal,localToWorld,type Point} from "../core/geometry.ts";
import {textRows} from "../features/text-layout.ts";
import {contrastInk,mixHexColor,paintWithContrast} from "../platform/theme.ts";
import type {Primitive} from "./board.ts";

function palette(item:CalendarObject,dark:boolean){
  const paper=item.background??(dark?"#222120":"#ffffff"),base=contrastInk(paper);
  const ink=item.color??mixHexColor(paper,base,.88);
  const tag=mixHexColor(paper,item.accent,dark ? .2 : .12);
  return {paper,ink,tag,accent:item.accent,onAccent:contrastInk(item.accent),
    holiday:paintWithContrast("#168455",paper),
    edge:mixHexColor(paper,base,.15),weekend:mixHexColor(paper,base,.04),
    muted:paintWithContrast(mixHexColor(paper,base,.54),paper),
    label:item.color??paintWithContrast(mixHexColor(ink,item.accent,.35),tag)};
}
type Paint=keyof ReturnType<typeof palette>;
export type CalendarTone=Paint|"sheet"|"heading"|"navigation"|"done";

function preview(grid:ReturnType<typeof calendarGrid>,zoom:number,lines:number){
  const {cw,rh,unit}=grid;
  const scale=Math.min(unit,cw/82,rh/78);
  const level=scale*zoom<.68||cw*zoom<64||rh*zoom<50?0:Number.isFinite(zoom)&&scale*zoom>=1.45?2:1;
  const pitch=(level===2?16:21)*scale;
  const space=rh-34*scale;
  const capacity=Math.min(lines+(level===2?2:0),Math.floor(space/pitch));
  const visible=(total:number)=>!level?0:total<=capacity?total:Math.min(capacity,Math.floor((space-15*scale)/pitch));
  return {level,scale,pitch,visible};
}

export function calendarTaskBox(item:CalendarObject,key:string,zoom:number){
  const day=memberOf(item,key)?.date;
  if(!day||!day.startsWith(item.month))return;
  const grid=calendarGrid(item),cell=grid.cells.find(c=>c.day===day);
  if(!cell)return;
  const tasks=appointments(item,day);
  const {scale,pitch,visible}=preview(grid,zoom,item.lines);
  const shown=visible(tasks.length+(item.entries[day]?.split("\n").length??0));
  const index=tasks.slice(0,shown).findIndex(t=>t.key===key);
  if(index<0)return;
  return {at:localToWorld({x:cell.x+6*scale,y:cell.y+32*scale+index*pitch},item),
    width:grid.cw-12*scale,height:pitch-2*scale,rotation:item.rotation};
}

/** Only the painted strips can initiate a note edit or drag. Return the original line index. */
export function calendarDayView(item:CalendarObject,day:string,point:Point,zoom:number){
  const grid=calendarGrid(item),cell=grid.cells.find(c=>c.day===day);
  if(!cell)return "write";
  const {level,scale,pitch,visible}=preview(grid,zoom,item.lines);
  const local=worldToLocal(point,item),x=local.x-cell.x,y=local.y-cell.y;
  if(!level||x<0||x>=grid.cw||y<0||y>=grid.rh)return "write";
  if(calendarHoliday(day,item)&&x>=34*scale&&y<=31*scale)return "holiday";
  const tasks=appointments(item,day),total=tasks.length+(item.entries[day]?.split("\n").length??0),shown=visible(total);
  const row=Math.floor((y-32*scale)/pitch);
  if(row>=0&&row<shown&&x>=6*scale&&x<grid.cw-6*scale&&y<30*scale+(row+1)*pitch)
    return row<tasks.length?{key:tasks[row].key,toggle:x<30*scale}:row-tasks.length;
  return shown<total&&Math.abs(y-40*scale-shown*pitch)<=9*scale?"list":"write";
}

/** Keep only the visible month in exported primitives. Zoom never changes the document or hit boxes. */
export function calendarLayout(item:CalendarObject){
  const {width:w,height:h,at,weekStart}=item;
  const grid=calendarGrid(item);
  const {cw,rh,rows,head,top,unit:u,step,start,cells,title}=grid;
  const light=palette(item,false),dark=palette(item,true);
  const cache=new Map<number,Primitive[]>();
  let date="";
  return (zoom=Infinity,today=localDay())=>{
    if(date!==today){cache.clear();date=today;}
    const {level,scale,pitch,visible}=preview(grid,zoom,item.lines);
    const prior=cache.get(level);
    if(prior)return prior;
    const items:Primitive[]=[];
    const pos=(x:number,y:number)=>({x:at.x+x,y:at.y+y});
    function rect(x:number,y:number,width:number,height:number,calendarTone:Paint|"sheet"|"done",radius=0,border=false,ink?:string,darkInk=ink,eventDot=false){
      const tone=calendarTone==="sheet"?"paper":calendarTone==="done"?"weekend":calendarTone;
      items.push({kind:"box",calendarTone,...(calendarTone==="sheet"?{calendarHeader:head}:{}),box:{at:pos(x,y),width,height,rotation:0},shape:"rect",radius:radius*u,
        fill:ink??light[tone],darkFill:darkInk??dark[tone],stroke:border?light.edge:"transparent",darkStroke:border?dark.edge:"transparent",
        strokeWidth:border?u:0,decoration:true,...(eventDot?{eventDot:true as const}:{}),...(tone==="edge"?{rule:true as const}:{}),
        ...(calendarTone==="weekend"?{chartRole:"weekend" as const}:
          calendarTone==="accent"&&width<height?{chartRole:"value" as const}:{})});
    }
    type Caption=Extract<Primitive,{kind:"text"}>;
    function label(text:string,x:number,y:number,size:number,calendarTone:Paint|"heading"="ink",weight=500,align:"left"|"center"="left",maxWidth?:number,
        calendarFit?:Caption["calendarFit"],calendarDate?:Caption["calendarDate"]){
      const tone=calendarTone==="heading"?"ink":calendarTone;
      items.push({kind:"text",calendarTone,calendarDate,calendarFit,text,fontFamily:item.fontFamily,at:pos(x,y),size:size*u,weight,align,color:light[tone],darkColor:dark[tone],maxWidth});
    }
    rect(0,0,w,h,"sheet",12,true);
    // Keep the compact month readable even at phone fit-to-content zoom. Use a
    // bounded scale per grid, so the cached level never depends on exact zoom.
    const gain=Math.min(1.55,Math.max(1,(start-24*u)/(150*u))),compact=level?1:gain;
    // A small month exported with all its notes still has room for centered
    // headings and dates. Leave the note strips, holidays and today's badge in place.
    const small=level>0&&(cw<64||rh<50);
    const fit=(x:number,y:number,size:number)=>small?{at:pos(x,y),size}:undefined;
    label(title,16*u,head/2,19*compact,"heading",600,"left",start-24*u,fit(16*u,head/2,19*gain*u));
    rect(start+5*u,head/2-15*u,step*1.6-10*u,30*u,"paper",6,true);
    label("今天",start+step*.8,head/2,13*compact,"ink",500,"center",undefined,fit(start+step*.8,head/2,13*gain*u));
    for(const side of [-1,1]){
      const x=start+step*(2.6+.5*side),y=head/2;
      items.push({kind:"path",calendarTone:"navigation",points:[pos(x-side*3*u,y-6*u),pos(x+side*3*u,y),pos(x-side*3*u,y+6*u)],
        color:light.ink,darkColor:dark.ink,width:1.8*u});
    }
    for(let i=0;i<7;i++){
      const dow=(i+weekStart)%7,x=i*cw;
      if(item.weekends&&(dow===0||dow===6))rect(x+u,top,cw-2*u,h-top-2*u,"weekend",3);
      if(i)rect(x-.5*u,top,u,h-top,"edge");
      label("日一二三四五六"[dow],x+(level?18*scale:cw/2),(head+top)/2,13*compact,"muted",500,"center",undefined,fit(x+cw/2,(head+top)/2,13*gain*u));
    }
    for(let row=0;row<rows;row++)rect(0,top+rh*row,w,u,"edge");
    const monthScale=Math.min(2.6*u,cw/32,rh/35);
    function drawDay({day,number,x,y}:typeof cells[number]){
      const s=level?scale:monthScale;
      const holiday=calendarHoliday(day,item);
      const cx=x+(level?18*s:cw/2),cy=y+(level?17*s:rh/2-3*s);
      if(today===day)rect(cx-12*s,cy-12*s,24*s,24*s,"accent",12*s/u);
      const tasks=appointments(item,day),notes=item.entries[day]?.split("\n")??[];
      const total=tasks.length+notes.length;
      label(String(number),cx,cy,14*s/u,today===day?"onAccent":"ink",today===day?700:500,"center",undefined,
        holiday||today===day?undefined:fit(x+cw/2,total?cy:y+rh/2,total?14*s:17*monthScale),
        level?(total?"event":"day"):(total?"compactEvent":"compact"));
      if(holiday&&level){
        const max=cw-40*s;
        const [text]=textRows(holiday,max,11*s,{maxLines:1});
        const labelWidth=Math.min(max,Array.from(text).length*11*s);
        label(text,x+cw-7*s-labelWidth/2,cy,11*s/u,"holiday",500,"center",labelWidth);
      }
      if(!total)return;
      drawNotes(tasks,notes,day,x,y,cx,cy,s);
    }
    function drawNotes(tasks:ReturnType<typeof appointments>,notes:string[],day:string,x:number,y:number,cx:number,cy:number,s:number){
      const total=tasks.length+notes.length;
      // Checkmarks and color prefixes only encode state for plain notes, never for task names.
      const noteAt=(i:number)=>i<tasks.length?{done:tasks[i].progress===100,text:tasks[i].text!,color:noteColors[0]}:
        calendarNote(notes[i-tasks.length]);
      if(!level){
        const count=Math.min(3,total);
        for(let i=0;i<count;i++){
          const note=noteAt(i);
          rect(cx+((i-(count-1)/2)*8-2.5)*s,cy+13*s,5*s,5*s,note.done?"muted":"accent",3*s/u,false,
            !note.done&&"ink" in note.color?note.color.ink:undefined,undefined,count===1&&!note.done&&today!==day);
        }
        return;
      }
      const shown=visible(total),size=(level===2?11:13)*s;
      for(let i=0;i<shown;i++){
        const row=y+32*s+i*pitch,note=noteAt(i);
        const task=tasks[i];
        const ink=task?"#168778":"ink" in note.color?note.color.ink:undefined;
        const tint=note.done?undefined:ink;
        rect(x+6*s,row,cw-12*s,pitch-2*s,note.done?"done":"tag",3*s/u,false,
          tint&&mixHexColor(light.paper,tint,.12),tint&&mixHexColor(dark.paper,tint,.2));
        rect(x+6*s,row,3*s,pitch-2*s,note.done?"muted":"accent",s/u,false,ink);
        const max=cw-(task?42:23)*s;
        if(task)label(task.progress===100?"✓":"☐",x+20*s,row+pitch/2-s,14*s/u,"label",600,"center",16*s);
        const [text]=textRows(task?task.text!.replace(/[\r\n]/g," "):(note.done?"✓ ":"")+note.text,max,size,{maxLines:1});
        label(text,x+(task?31:13)*s,row+pitch/2-s,size/u,note.done?"muted":tint?"ink":"label",task?600:400,"left",max);
      }
      if(shown<total)label("另 "+(total-shown)+" 条",x+9*s,y+40*s+shown*pitch,11*s/u,"muted",500,"left",cw-16*s);
    }
    for(const cell of cells)drawDay(cell);
    cache.set(level,items);
    return items;
  };
}
