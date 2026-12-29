import {tr} from "./i18n.ts";
import {isRecord} from "../core/document.ts";
import {worldToScreen} from "../core/geometry.ts";
import type {Camera,Point,Rect} from "../core/geometry.ts";
import type {InkGeometry} from "../features/ink.ts";
import type {Member} from "./share-views.ts";

export type Presence={at:Point;action:"select"|"move"|"draw"|"write"|"press";boxes:Rect[];stroke:Point[]};
export type PointerView=Presence&{member:number};
const actions=["select","move","draw","write","press"] as const;
export function memberLabel(member:number,people:readonly Member[]){
  if(member===0)return tr("主持人");
  const name=people.find(p=>p.id===member)?.name;
  return name?name+" #"+member:tr("成员 ")+member;
}
const colors=["#127365","#3457c5","#a32d6c","#7b43bb","#b64c12","#06719c","#537524","#b5303c",
  "#126480","#8d553b","#384094","#8c2f9e","#175c45","#c22c54","#476695","#90651a","#6952ae"];
export const memberColor=(member:number)=>colors[member%colors.length];

export function sketch(ink?:Pick<InkGeometry,"at"|"samples">):Point[]{
  if(!ink)return [];
  const count=Math.min(192,ink.samples.length);
  return Array.from({length:count},(_,i)=>{
    const [dx,dy]=ink.samples[Math.round(i*(ink.samples.length-1)/Math.max(1,count-1))];
    return {x:ink.at.x+dx,y:ink.at.y+dy};
  });
}

export function readPresence(value:unknown):Presence|null{
  if(value===null)return null;
  const coord=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=1e9;
  const point=(p:unknown):p is Point=>isRecord(p)&&coord(p.x)&&coord(p.y);
  if(!isRecord(value)||!point(value.at)||typeof value.action!=="string"||
    !actions.includes(value.action as Presence["action"])||
    !Array.isArray(value.boxes)||value.boxes.length>16||
    !value.boxes.every(r=>isRecord(r)&&point(r.min)&&point(r.max))||
    !Array.isArray(value.stroke)||value.stroke.length>192||!value.stroke.every(point))
    throw new Error(tr("指针数据无效。"));
  const copy=({x,y}:Point)=>({x,y});
  return {at:copy(value.at),action:value.action as Presence["action"],
    boxes:value.boxes.map(({min,max})=>({min:copy(min),max:copy(max)})),stroke:value.stroke.map(copy)};
}

// Only temporary samples are quantized. At 16x zoom the maximum error is
// 1/8 CSS pixel. Each packet stands alone, even when intervening ones are lost.
const scale=64;
export function encodePointer(member:number,p:Presence|null):string{
  if(!p)return JSON.stringify([member]);
  const grid=(n:number)=>Math.round(n*scale);
  let x=grid(p.at.x),y=grid(p.at.y);
  const values=[member,actions.indexOf(p.action),x,y,p.boxes.length];
  for(const {min,max} of p.boxes)values.push(grid(min.x)-x,grid(min.y)-y,grid(max.x)-x,grid(max.y)-y);
  for(const point of p.stroke){
    const nx=grid(point.x),ny=grid(point.y);
    values.push(nx-x,ny-y);x=nx;y=ny;
  }
  return JSON.stringify(values);
}

export function decodePointers(data:string):{member:number;presence:Presence|null}[]{
  const invalid=():never=>{throw Error(tr("指针数据无效。"));};
  const samples:unknown=JSON.parse(data);
  if(!Array.isArray(samples)||!samples.length||samples.length>17)return invalid();
  return samples.map(sample=>{
    if(!Array.isArray(sample)||!sample.length||sample.length>5+16*4+192*2||
      !sample.every(Number.isSafeInteger))return invalid();
    const [member,index,x,y,count]=sample;
    if(member<0||member>0xffffffff)return invalid();
    if(sample.length===1)return {member,presence:null};
    const start=5+count*4;
    if(sample.length<5||!actions[index]||count<0||count>16||sample.length<start||
      sample.length>start+384||sample.length%2!==1)return invalid();
    const point=(x:number,y:number)=>{
      if(Math.abs(x)>1e9*scale||Math.abs(y)>1e9*scale)return invalid();
      return {x:x/scale,y:y/scale};
    };
    const at=point(x,y),boxes:Rect[]=[],stroke:Point[]=[];
    for(let i=5;i<start;i+=4)boxes.push({min:point(x+sample[i],y+sample[i+1]),max:point(x+sample[i+2],y+sample[i+3])});
    let dx=x,dy=y;
    for(let i=start;i<sample.length;i+=2)stroke.push(point(dx+=sample[i],dy+=sample[i+1]));
    return {member,presence:{at,action:actions[index],boxes,stroke}};
  });
}

export function projectPointer(member:number,p:Presence,camera:Camera):PointerView{
  const screen=(point:Point)=>worldToScreen(point,camera);
  return {member,at:screen(p.at),action:p.action,stroke:p.stroke.map(screen),
    boxes:p.boxes.map(box=>({min:screen(box.min),max:screen(box.max)}))};
}

/** One track per peer. Render ordinary LAN samples immediately. Ease sparse
 * movement toward the most recent position, never beyond it or across tools. */
export class PointerTrack {
  target:Presence;
  private member:number;
  private at:number;
  private from?:Presence;
  private duration=0;
  private projected?:PointerView;
  private camera?:Camera;
  constructor(member:number,target:Presence,time:number){
    this.member=member;this.target=target;this.at=time;
  }
  update(next:Presence,time:number,smooth:boolean){
    const gap=time-this.at,previous=this.sample(time);
    this.duration=smooth&&gap>22&&gap<160&&previous.action===next.action&&
      (next.action==="select"||next.action==="move")&&previous.boxes.length===next.boxes.length?
      Math.min(36,gap*.5):0;
    this.from=this.duration?previous:undefined;
    this.target=next;this.at=time;this.projected=undefined;
  }
  private sample(time:number):Presence{
    const from=this.from,to=this.target;
    if(!from||time>=this.at+this.duration){this.from=undefined;return to;}
    const t=.35+.65*Math.max(0,time-this.at)/this.duration;
    const mix=(a:Point,b:Point)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
    return {...to,at:mix(from.at,to.at),boxes:to.boxes.map(({min,max},i)=>({
      min:mix(from.boxes[i].min,min),max:mix(from.boxes[i].max,max),
    }))};
  }
  project(camera:Camera,time:number,smooth=true){
    if(!this.projected||this.camera!==camera||this.from){
      if(!smooth)this.from=undefined;
      this.camera=camera;
      this.projected=projectPointer(this.member,this.sample(time),camera);
    }
    return this.projected;
  }
  get moving(){return !!this.from;}
}
