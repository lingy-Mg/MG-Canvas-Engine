import type {CalendarObject} from "../core/calendar.ts";
import {calendarGrid,localDay} from "../features/calendar.ts";
import {textRows} from "../features/text-layout.ts";
import {contrastInk,mixHexColor,paintWithContrast} from "../platform/theme.ts";
import type {Primitive} from "./board.ts";

function palette(item:CalendarObject,dark:boolean){
  const paper=item.background??(dark?"#222120":"#ffffff"),base=contrastInk(paper);
  const ink=item.color??mixHexColor(paper,base,.88);
  const tag=mixHexColor(paper,item.accent,dark ? .2 : .12);
  return {paper,ink,tag,accent:item.accent,onAccent:contrastInk(item.accent),
    edge:mixHexColor(paper,base,.15),weekend:mixHexColor(paper,base,.04),
    muted:paintWithContrast(mixHexColor(paper,base,.54),paper),
    label:item.color??paintWithContrast(mixHexColor(ink,item.accent,.35),tag)};
}
type Paint=keyof ReturnType<typeof palette>;

/** Keep only the visible month in exported primitives. Zoom never changes the document or hit boxes. */
export function calendarLayout(item:CalendarObject){
  const {width:w,height:h,at,weekStart}=item;
  const {cw,rh,rows,head,top,unit:u,step,start,cells,title}=calendarGrid(item);
  const light=palette(item,false),dark=palette(item,true);
  const cache=new Map<number,Primitive[]>();
  let date="";
  return (zoom=Infinity,today=localDay())=>{
    if(date!==today){cache.clear();date=today;}
    const level=cw*u<67||rh<60*u||zoom*u<.68?0:Number.isFinite(zoom)&&zoom>=1.5?2:1;
    const prior=cache.get(level);
    if(prior)return prior;
    const items:Primitive[]=[];
    const pos=(x:number,y:number)=>({x:at.x+x,y:at.y+y});
    function rect(x:number,y:number,width:number,height:number,tone:Paint,radius=0,border=false){
      items.push({kind:"box",box:{at:pos(x,y),width,height,rotation:0},shape:"rect",radius:radius*u,
        fill:light[tone],darkFill:dark[tone],stroke:border?light.edge:"transparent",darkStroke:border?dark.edge:"transparent",
        strokeWidth:border?u:0,decoration:true});
    }
    function label(text:string,x:number,y:number,size:number,tone:Paint="ink",weight=500,align:"left"|"center"="left",maxWidth?:number){
      items.push({kind:"text",text,at:pos(x,y),size:size*u,weight,align,color:light[tone],darkColor:dark[tone],maxWidth});
    }
    rect(0,0,w,h,"paper",12,true);
    label(title,16*u,head/2,19,"ink",600,"left",start-24*u);
    rect(start+5*u,head/2-15*u,step*1.6-10*u,30*u,"paper",6,true);
    label("今天",start+step*.8,head/2,13,"ink",500,"center");
    for(const side of [-1,1]){
      const x=start+step*(2.6+.5*side),y=head/2;
      items.push({kind:"path",points:[pos(x-side*3*u,y-6*u),pos(x+side*3*u,y),pos(x-side*3*u,y+6*u)],
        color:light.ink,darkColor:dark.ink,width:1.8*u});
    }
    for(let i=0;i<7;i++){
      const dow=(i+weekStart)%7,x=i*cw;
      if(item.weekends&&(dow===0||dow===6))rect(x+u,top,cw-2*u,h-top-2*u,"weekend",3);
      if(i)rect(x-.5*u,top,u,h-top,"edge");
      label("日一二三四五六"[dow],x+(level?18*u:cw/2),(head+top)/2,13,"muted",500,"center");
    }
    for(let row=0;row<rows;row++)rect(0,top+rh*row,w,u,"edge");
    for(const {day,number,x,y} of cells){
      const cx=x+(level?18*u:cw/2),cy=y+(level?17:14)*u;
      if(today===day)rect(cx-12*u,cy-12*u,24*u,24*u,"accent",12);
      label(String(number),cx,cy,14,today===day?"onAccent":"ink",today===day?700:500,"center");
      const notes=item.entries[day]?.split("\n");
      if(!notes)continue;
      if(!level){
        const count=Math.min(3,notes.length);
        for(let i=0;i<count;i++)rect(cx+((i-(count-1)/2)*8-2.5)*u,y+27*u,5*u,5*u,"accent",3);
        continue;
      }
      const pitch=(level===2?17:21)*u;
      const available=rh-34*u,limit=item.lines+(level===2?2:0);
      const capacity=Math.min(limit,Math.floor(available/pitch));
      const shown=notes.length>capacity?Math.min(capacity,Math.floor((available-15*u)/pitch)):notes.length;
      const size=level===2?11:13;
      for(let i=0;i<shown;i++){
        const row=y+32*u+i*pitch;
        rect(x+6*u,row,cw-12*u,pitch-2*u,"tag",3);
        rect(x+6*u,row,2*u,pitch-2*u,"accent",1);
        const max=cw-23*u;
        const [text]=textRows(notes[i],max,size*u,{maxLines:1});
        label(text,x+12*u,row+pitch/2-u,size,"label",400,"left",max);
      }
      if(shown<notes.length)label("另 "+(notes.length-shown)+" 条",x+9*u,y+40*u+shown*pitch,11,"muted",500,"left",cw-16*u);
    }
    cache.set(level,items);
    return items;
  };
}
