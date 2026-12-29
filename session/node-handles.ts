import {localToWorld,screenToWorld,worldToLocal,worldToScreen} from "../core/geometry.ts";
import type {Box,Camera,Point,PortId,ShapeKind} from "../core/geometry.ts";
import type {ShapeObject} from "../core/document.ts";
import {isComponentOrGantt} from "../features/components.ts";
import type {ResizeHandle} from "./resize.ts";

/** Flow nodes only. Cards share kind:"shape" but have their own editing grips. */
export type NodeBox=Box&{kind:"shape";shape:ShapeKind;cornerRadius:number;content?:never;imageSettings?:ShapeObject["imageSettings"]};
export function isNodeBox(box:Box&{kind?:string;content?:unknown}):box is NodeBox{
  return box.kind==="shape"&&box.content===undefined&&!isComponentOrGantt(box as ShapeObject);
}
export type NodeControl=ResizeHandle|"rotate";
export type NodeFeedback=Readonly<{box:NodeBox;touch:boolean;turn:boolean;hot?:NodeControl;resizing:boolean}>;
type Probe={control?:NodeControl;turn?:boolean;port?:PortId;onPort?:boolean};
const offset=(touch:boolean)=>touch?44:24;
const reach=(touch:boolean)=>touch?22:13;

// The button is displaced in local screen axes. Its position is never used
// as a document anchor, including for the triangular node's inset side ports.
export function nodeButton(box:Box,camera:Camera,key:PortId|"rotate",touch:boolean):Point{
  const d=offset(touch)/camera.zoom;
  const x=key==="rotate"||key==="east"?box.width+d:key==="west"?-d:box.width/2;
  const y=key==="rotate"||key==="north"?-d:key==="south"?box.height+d:box.height/2;
  return worldToScreen(localToWorld({x,y},box),camera);
}
export function nodeRadius(box:NodeBox,zoom:number){
  return box.shape==="rect"?Math.min(box.cornerRadius,box.width/2,box.height/2)*zoom:0;
}
function edgeProbe(dx:number,dy:number,w:number,h:number,limitY:number,right:boolean,top:boolean,touch:boolean):Probe{
  const hit=reach(touch);
  // Narrow the inward strip at low zoom. The outside half remains usable.
  const band=touch?21:8;
  if(dx>=-Math.min(band,w*.38)&&dx<=band&&dy<0&&(Math.abs(dx)<=Math.abs(dy)||dy<limitY))
    return {control:right?"e":"w",port:right?"east":"west"};
  if(dy>=-Math.min(band,h*.38)&&dy<=band&&dx<0)
    return {control:top?"n":"s",port:top?"north":"south"};
  // The corridor from an edge to its button must also keep the button visible.
  if(dx>=-Math.min(22,w*.7)&&dy<=hit&&dx>dy)return {port:right?"east":"west"};
  if(dy>=-Math.min(22,h*.7)&&dx<=hit)return {port:top?"north":"south"};
  return {};
}
/** Probe once in the unrotated frame. Keep the visible arc and the old
 * corner draggable, without taking away the middle of small nodes. */
export function nodeProbe(box:NodeBox,camera:Camera,screen:Point,touch=false):Probe{
  const p=worldToLocal(screenToWorld(screen,camera),box),z=camera.zoom;
  const w=box.width*z/2,h=box.height*z/2,x=p.x*z-w,y=p.y*z-h;
  const dx=Math.abs(x)-w,dy=Math.abs(y)-h,d=offset(touch),hit=reach(touch);
  if(Math.max(dx,dy)>d+hit+1)return {};
  const right=x>=0,top=y<0;
  const across=Math.hypot(dx-d,y),vertical=Math.hypot(x,dy-d);
  const turnDistance=Math.hypot(x-w-d,y+h+d);
  if(turnDistance<=hit&&turnDistance<Math.min(across,vertical))return {control:"rotate",turn:true};
  if(Math.min(across,vertical)<=hit)return {port:across<vertical?(right?"east":"west"):(top?"north":"south"),onPort:true};

  const inset=nodeRadius(box,z)*(1-Math.SQRT1_2);
  const limitX=Math.max(-w*.55,-hit-inset),limitY=Math.max(-h*.55,-hit-inset);
  const corner=dx>=limitX&&dy>=limitY&&dx<=hit&&dy<=hit;
  const turn=top&&right&&(corner||dx>=Math.max(-4,limitX)&&dy>=Math.max(-4,limitY)&&Math.abs(dx-dy)<=hit+3);
  if(corner)return {control:top?(right?"ne":"nw"):(right?"se":"sw"),turn};
  if(turn)return {turn};
  return edgeProbe(dx,dy,w,h,limitY,right,top,touch);
}
