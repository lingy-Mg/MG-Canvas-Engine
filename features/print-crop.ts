import type {Point,Rect} from "../core/geometry.ts";

export const cropHandles=["nw","n","ne","e","se","s","sw","w"] as const;
export type CropHandle=typeof cropHandles[number];
export type CropAction=CropHandle|"draw"|"move";
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
export const span=(box:Rect,axis:"x"|"y")=>box.max[axis]-box.min[axis];

// The map is a separate camera. Its coordinates are fractions of its CSS box.
export function cropPoint(view:Rect,p:Point):Point{
  return {x:view.min.x+p.x*span(view,"x"),y:view.min.y+p.y*span(view,"y")};
}

export function cropWindow(base:Rect,anchor:Point,at:Point,scale:number):Rect{
  const zoom=clamp(scale,1,Math.max(8,Math.min(1e8,Math.max(span(base,"x"),span(base,"y"))*2)));
  if(zoom===1)return base;
  const w=span(base,"x")/zoom,h=span(base,"y")/zoom;
  const x=clamp(anchor.x-w*at.x,base.min.x,base.max.x-w);
  const y=clamp(anchor.y-h*at.y,base.min.y,base.max.y-h);
  return {min:{x,y},max:{x:x+w,y:y+h}};
}

// Move as a rigid rectangle. A resize keeps the opposite edge fixed, even
// when the pointer crosses it or started slightly off the handle's center.
export function adjustCrop(bounds:Rect,box:Rect,action:CropAction,from:Point,to:Point):Rect{
  function axis(k:"x"|"y",start:string,end:string){
    const a=bounds.min[k],b=bounds.max[k],lo=box.min[k],hi=box.max[k],delta=to[k]-from[k];
    if(action==="move"){
      const shift=clamp(delta,a-lo,b-hi);
      return [lo+shift,hi+shift];
    }
    let u=lo,v=hi;
    if(action==="draw"){u=from[k];v=to[k];}
    else if(action.includes(start))u+=delta;
    else if(action.includes(end))v+=delta;
    return [clamp(Math.min(u,v),a,b),clamp(Math.max(u,v),a,b)];
  }
  const [left,right]=axis("x","w","e"),[top,bottom]=axis("y","n","s");
  return {min:{x:left,y:top},max:{x:right,y:bottom}};
}
