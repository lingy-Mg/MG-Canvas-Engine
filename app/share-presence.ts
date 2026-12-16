import {isRecord} from "../core/document.ts";
import {worldToScreen} from "../core/geometry.ts";
import type {Camera,Point,Rect} from "../core/geometry.ts";
import type {InkGeometry} from "../features/ink.ts";

export type Presence={at:Point;action:"select"|"move"|"draw"|"write"|"press";boxes:Rect[];stroke:Point[]};
export type PointerView=Presence&{member:number};
export const memberLabel=(member:number)=>member===0?"主持人":"成员 "+member;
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
    !["select","move","draw","write","press"].includes(value.action)||
    !Array.isArray(value.boxes)||value.boxes.length>16||
    !value.boxes.every(r=>isRecord(r)&&point(r.min)&&point(r.max))||
    !Array.isArray(value.stroke)||value.stroke.length>192||!value.stroke.every(point))
    throw new Error("指针数据无效。");
  const copy=({x,y}:Point)=>({x,y});
  return {at:copy(value.at),action:value.action as Presence["action"],
    boxes:value.boxes.map(({min,max})=>({min:copy(min),max:copy(max)})),stroke:value.stroke.map(copy)};
}

export function projectPointer(member:number,p:Presence,camera:Camera):PointerView{
  const screen=(point:Point)=>worldToScreen(point,camera);
  return {member,at:screen(p.at),action:p.action,stroke:p.stroke.map(screen),
    boxes:p.boxes.map(box=>({min:screen(box.min),max:screen(box.max)}))};
}
