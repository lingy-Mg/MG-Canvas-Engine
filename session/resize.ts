import {gridPoint,gridSize,localToWorld,worldToScreen} from "../core/geometry.ts";
import type {Box,Camera,Point} from "../core/geometry.ts";
import {gridTarget,type CanvasGrid} from "../scene/canvas-grid.ts";
import {isCard,isGantt,type BoardObject,type Id,type TextObject,type VectorPath} from "../core/document.ts";
import {isTierCard,minimumTierHeight,minimumTierBox} from "../features/tier-list.ts";
import {minimumTimerBox} from "../features/placement.ts";
import {minimumCalendarBox} from "../features/calendar.ts";
import {ganttMinimum} from "../features/gantt-chart.ts";
import {SECTION_MIN} from "../core/section.ts";
import {stretchPath} from "../core/path-transform.ts";
import {cardLayout,minimumCardWidth,minimumTodoBox} from "../features/card-content.ts";
import {textFrame} from "../features/plain-text.ts";
import type {TextEdge} from "./text-width.ts";
import type {TableDivider} from "../features/table-geometry.ts";
import {PREVIEW_MIN,previewFormat} from "../features/file-preview.ts";
export type ResizeSide="n"|"e"|"s"|"w";
export type ResizeHandle="nw"|"ne"|"sw"|"se"|ResizeSide;
export type Resizable=Extract<BoardObject,{kind:"shape"|"image"|"table"|"calendar"|"timer"|"gantt"|"section"|"attachment"}>;
export type ResizeOptions=Readonly<{id:Id;corner:ResizeHandle;lockRatio:boolean}>;
export type BoxHandle=(ResizeOptions&{groupBox?:Box})|Readonly<{id:Id;rotate:true;groupBox?:Box}>|Readonly<{id:Id;textEdge:TextEdge}>|Readonly<{id:Id;divider:TableDivider}>;
export const RESIZE_CORNERS:readonly ResizeHandle[]=["nw","ne","sw","se"];
export const resizable=(item:BoardObject|undefined):item is Resizable=>item?.kind==="shape"||item?.kind==="image"||item?.kind==="table"||item?.kind==="calendar"||item?.kind==="timer"||item?.kind==="gantt"||item?.kind==="section"||
  item?.kind==="attachment"&&(!!item.web||!!previewFormat(item.name));
export const rotatable=(item:Resizable)=>item.kind==="shape"||item.kind==="image";
function signs(corner:ResizeHandle){
  return {x:corner.includes("e")?1:corner.includes("w")?-1:0,y:corner.includes("s")?1:corner.includes("n")?-1:0};
}
export function isResizeSide(handle:ResizeHandle):handle is ResizeSide{return handle.length===1;}
export function cornerPoint(box:Box,corner:ResizeHandle,other=false):Point{
  const sign=signs(corner),step=other? -1:1;
  return localToWorld({x:(1+sign.x*step)*box.width/2,y:(1+sign.y*step)*box.height/2},box);
}
/** Reserve edge centers for flow ports and table dividers. Cards use normal
 * centered grips. All offsets are in CSS pixels. */
type GripBox=Box&{kind?:string;content?:unknown;resizableGroup?:boolean;contour?:Pick<Box,"width"|"height">};
export function sideGrips(box:GripBox,camera:Camera){
  const grips:{side:ResizeSide;center:Point;horizontal:boolean}[]=[];
  if(box.kind==="group"&&!box.resizableGroup)return grips;
  for(const side of ["n","e","s","w"] as const){
    const {x,y}=signs(side),horizontal=x!==0;
    if(horizontal&&box.kind==="text")continue;
    if(box.contour&&(horizontal?box.contour.width:box.contour.height)<1e-8)continue;
    const span=(horizontal?box.height:box.width)*camera.zoom;
    const normal=(horizontal?box.width:box.height)*camera.zoom;
    const base=worldToScreen(cornerPoint(box,side),camera);
    const reserved=box.kind==="shape"&&!box.content||box.kind==="table";
    const offset=reserved&&span>=68?18:0;
    const extension=Math.max(0,16-normal/2,reserved&&!offset?19:span<34?15:0);
    const dx=x*extension+(horizontal?0:offset),dy=y*extension+(horizontal?offset:0);
    const cos=Math.cos(box.rotation),sin=Math.sin(box.rotation);
    const center={x:base.x+dx*cos-dy*sin,y:base.y+dx*sin+dy*cos};
    grips.push({side,center,horizontal});
  }
  return grips;
}
export function hitResizeSide(box:GripBox,camera:Camera,screen:Point,touch=false):ResizeSide|undefined{
  let nearest:ResizeSide|undefined,best=touch?15:8;
  for(const {side,center} of sideGrips(box,camera)){
    const d=Math.hypot(center.x-screen.x,center.y-screen.y);
    if(d<=best){best=d;nearest=side;}
  }
  return nearest;
}
export function hitResizeHandle(box:Box,camera:Camera,screen:Point,touch=false):ResizeHandle|undefined{
  let nearest:ResizeHandle|undefined,best=touch?22:8;
  for(const corner of RESIZE_CORNERS){
    const p=worldToScreen(cornerPoint(box,corner),camera),d=Math.hypot(p.x-screen.x,p.y-screen.y);
    if(d<best||(!nearest&&d===best)){nearest=corner;best=d;}
  }
  return nearest;
}
/** The stem and the hit target use CSS pixels at every zoom and device pixel ratio. */
export function rotationHandle(box:Box,camera:Camera){
  const base=worldToScreen(localToWorld({x:box.width/2,y:0},box),camera);
  const knob={x:base.x+42*Math.sin(box.rotation),y:base.y-42*Math.cos(box.rotation)};
  return {base,knob};
}
export function hitRotationHandle(box:Box,camera:Camera,screen:Point,touch=false):boolean{
  const {knob}=rotationHandle(box,camera);
  return Math.hypot(screen.x-knob.x,screen.y-knob.y)<=(touch?18:9);
}
/** Preserve the initial grab offset. A point on the pivot has no direction. */
export function dragRotation(initial:number,pivot:Point,start:Point,current:Point,previous=initial):number|undefined{
  const x=current.x-pivot.x,y=current.y-pivot.y;
  if(Math.hypot(x,y)<1)return;
  const delta=Math.atan2(y,x)-Math.atan2(start.y-pivot.y,start.x-pivot.x);
  // Use the equivalent orientation nearest the previous sample across the ±π seam.
  const wrapped=initial+Math.atan2(Math.sin(delta),Math.cos(delta));
  return wrapped+Math.round((previous-wrapped)/(2*Math.PI))*(2*Math.PI);
}
export function constrainRotation(raw:number,initial:number,snap:boolean):number{
  const step=Math.PI/12,remainder=raw%step;
  const rotation=snap?raw-remainder+Math.round(remainder/step)*step:raw;
  return Math.abs(Math.sin((rotation-initial)/2))<1e-12?initial:rotation;
}
export function resizeAroundOpposite(box:Box,corner:ResizeHandle,delta:Point,lockRatio:boolean,minimum={width:8,height:8},lockSides=false):Box{
  if(!Number.isFinite(delta.x)||!Number.isFinite(delta.y)||(!delta.x&&!delta.y))return box;
  const fixed=cornerPoint(box,corner,true), moving=cornerPoint(box,corner),sign=signs(corner);
  const dx=moving.x+delta.x-fixed.x,dy=moving.y+delta.y-fixed.y;
  const c=Math.cos(box.rotation),s=Math.sin(box.rotation);
  const requestedWidth=sign.x*(dx*c+dy*s),requestedHeight=sign.y*(-dx*s+dy*c);
  const max=1_000_000;
  let width=Math.min(max,Math.max(minimum.width,requestedWidth)),height=Math.min(max,Math.max(minimum.height,requestedHeight));
  const proportional=lockRatio&&(lockSides||!isResizeSide(corner));
  if(proportional){
    const w=box.width,h=box.height,diagonal=Math.hypot(w,h);
    const ratio=!sign.x?requestedHeight/h:!sign.y?requestedWidth/w:
      (requestedWidth*(w/diagonal)+requestedHeight*(h/diagonal))/diagonal;
    if(!Number.isFinite(ratio))return box;
    const floor=Math.min(1,Math.max(minimum.width/w,minimum.height/h)),ceil=Math.max(1,Math.min(max/w,max/h));
    const scale=Math.min(ceil,Math.max(floor,ratio));
    width=w*scale;height=h*scale;
  }
  width=sign.x||proportional?gridSize(width):box.width;height=sign.y||proportional?gridSize(height):box.height;
  if(width===box.width&&height===box.height)return box;
  const x=sign.x*width/2,y=sign.y*height/2;
  return {at:gridPoint({x:fixed.x+x*c-y*s-width/2,y:fixed.y+x*s+y*c-height/2}),width,height,rotation:box.rotation};
}

function minimumSize(item:Resizable){
  if(isTierCard(item))return {width:minimumTierBox.width,height:minimumTierHeight(item.width,item.content.ranking)};
  if(isGantt(item))return ganttMinimum;
  return item.kind==="gantt"?ganttMinimum:item.kind==="calendar"?minimumCalendarBox:item.kind==="timer"?minimumTimerBox:item.kind==="attachment"?PREVIEW_MIN:item.kind==="section"?SECTION_MIN:item.kind==="table"?{width:item.cells[0].length*32,height:item.cells.length*24}:
    isCard(item)&&item.content.kind==="todo"?minimumTodoBox:isCard(item)?{width:minimumCardWidth(item.content.kind),height:48}:{width:8,height:8};
}

export function gridResizeDelta(item:Resizable,corner:ResizeHandle,delta:Point,grid:CanvasGrid){
  const direction=signs(corner);
  if(!(direction.x&&delta.x||direction.y&&delta.y))return delta;
  const start=cornerPoint(item,corner),fixed=cornerPoint(item,corner,true);
  const end=gridTarget({x:start.x+delta.x,y:start.y+delta.y},grid,{fixed,direction,minimum:minimumSize(item)});
  return {x:direction.x?end.x-start.x:0,y:direction.y?end.y-start.y:0};
}

export function resizeObject(item:Resizable|VectorPath|TextObject,corner:ResizeHandle,delta:Point,lockRatio:boolean):BoardObject|undefined{
  if(item.kind==="path")return stretchPath(item,corner==="e"||corner==="w",corner==="e"||corner==="s",delta);
  if(item.kind==="text"){
    const frame=textFrame(item),box=resizeAroundOpposite(frame,corner,delta,false,{width:1,height:1});
    return box===frame?item:{...item,...box,heightMode:"fixed"};
  }
  const minimum=minimumSize(item);
  const only=item.kind==="shape"&&item.imageSettings?.only;
  let geometry=resizeAroundOpposite(item,corner,delta,!!only||lockRatio,minimum,!!only);
  if(isCard(item)&&item.content.kind!=="todo"&&geometry!==item){
    const requiredHeight=(width:number)=>isTierCard(item)?minimumTierHeight(width,item.content.ranking):cardLayout({...item,width}).height;
    const height=requiredHeight(geometry.width);
    if(height>geometry.height){
      if(corner==="e"||corner==="w"){
        // Find the nearest fitting width without clipping lines or moving the other axis.
        let good=item.width,bad=geometry.width;
        while(Math.abs(good-bad)>1){
          const width=Math.round(good/2+bad/2);
          if(width===good||width===bad)break;
          if(requiredHeight(width)<=item.height)good=width;else bad=width;
        }
        if(good===item.width)return item;
        const travel=(good-item.width)*(corner==="e"?1:-1);
        geometry=resizeAroundOpposite(item,corner,{x:travel*Math.cos(item.rotation),y:travel*Math.sin(item.rotation)},false,minimum);
      }else geometry=resizeAroundOpposite(item,corner,delta,lockRatio,{width:minimum.width,height});
    }
  }
  if(geometry===item)return item;
  const changed={...item,at:geometry.at,width:geometry.width,height:geometry.height};
  if(!only&&changed.kind==="shape"&&!isCard(changed)&&changed.shape==="rect"&&changed.cornerRadius===Math.min(item.width,item.height)/2)
    return {...changed,cornerRadius:Math.min(changed.width,changed.height)/2};
  if(only&&changed.kind==="shape")return {...changed,imageSettings:Math.max(changed.width,changed.height)<=1600?
    {only:true,width:changed.width}:{only:true}};
  return changed;
}
