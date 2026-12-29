import {panBy,worldToScreen,zoomAt,ZOOM,type Camera,type Rect} from "../core/geometry.ts";
import type {CanvasControl} from "./canvas-fit.ts";

export type SearchArea={left:number;top:number;right:number;bottom:number};

/** All chrome is measured relative to the viewport, in CSS pixels. */
export function searchArea(area:SearchArea,controls:readonly CanvasControl[],panel?:SearchArea){
  let {left,right,top,bottom}=area;
  if(panel){
    if(panel.left-left>=240&&panel.right-panel.left<(right-left)*.65)right=Math.min(right,panel.left);
    else bottom=Math.min(bottom,panel.top);
  }
  for(const bar of controls){
    if(bar.right<=left||bar.left>=right)continue;
    if(bar.edge==="top"&&bar.bottom<=bottom-76)top=Math.max(top,bar.bottom);
    if(bar.edge==="bottom"&&bar.top>=top+76)bottom=Math.min(bottom,bar.top);
  }
  return {left,top,right,bottom};
}

export function searchCamera(camera:Camera,bounds:Rect,area:SearchArea){
  const {left,top,right,bottom}=area,w=right-left,h=bottom-top;
  if(w<36||h<36)return camera;
  const {min,max}=bounds,margin=Math.min(28,w/8,h/8);
  // Allow the position tag to stay beside the first or last visible row.
  const vertical=Math.min(44,h/7);
  const width=Math.max(1,max.x-min.x),height=Math.max(1,max.y-min.y);
  // Don't zoom out for a wide row until the actual field would be clipped.
  const fit=Math.min((w-2*margin)/width,(h-2*vertical)/height);
  const readable=Math.max(.82,Math.min(2,26/height));
  const zoom=Math.max(ZOOM.min,Math.min(fit,Math.max(camera.zoom,readable)));
  const next=zoom===camera.zoom?camera:zoomAt(camera,worldToScreen({x:min.x+width/2,y:min.y+height/2},camera),zoom);
  const a=worldToScreen(min,next),b=worldToScreen(max,next);
  const shift=(lo:number,hi:number,start:number,end:number,gap:number)=>
    lo<start+gap?start+gap-lo:Math.min(0,end-gap-hi);
  const x=shift(a.x,b.x,left,right,margin),y=shift(a.y,b.y,top,bottom,vertical);
  return Math.abs(x)+Math.abs(y)<.01?next:panBy(next,{x,y});
}
