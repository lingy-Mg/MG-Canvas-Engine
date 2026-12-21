import type {Point} from "../core/geometry.ts";
import {pinchDelta,wheelZoomFactor} from "../session/navigation.ts";
import {wheelIntent,webkitPinch,type WheelMode} from "./canvas-navigation.ts";

/** Read-only navigation shared by HTML exports and the workbench's preview mode. */
export function bindViewerGestures(surface:HTMLElement,mode:()=>WheelMode,
    zoomAt:(at:Point,factor:number)=>void,pan:(delta:Point)=>void,signal?:AbortSignal){
  const local=(event:MouseEvent)=>{
    const rect=surface.getBoundingClientRect();
    return {x:event.clientX-rect.left,y:event.clientY-rect.top};
  };
  const pointers=new Map<number,{at:Point;type:string}>();
  const gesturing=webkitPinch(surface,()=>!!pointers.size,zoomAt,signal);
  surface.addEventListener("wheel",event=>{
    event.preventDefault();
    if(gesturing()||pointers.size)return;
    const intent=wheelIntent(event,{x:surface.clientWidth,y:surface.clientHeight},mode());
    if(!intent)return;
    const {zoom,delta}=intent;
    if(zoom)zoomAt(local(event),wheelZoomFactor(delta.y));
    else pan({x:-delta.x,y:-delta.y});
  },{passive:false,signal});
  surface.addEventListener("contextmenu",event=>event.preventDefault(),{signal});
  const suppressMiddleDefault=(event:MouseEvent)=>{if(event.button===1)event.preventDefault();};
  surface.addEventListener("mousedown",suppressMiddleDefault,{signal});
  surface.addEventListener("auxclick",suppressMiddleDefault,{signal});
  surface.addEventListener("pointerdown",event=>{
    const mousePan=event.pointerType==="mouse"&&(event.button===1||event.button===2);
    if((event.button!==0&&!mousePan)||pointers.size>=2||pointers.has(event.pointerId))return;
    if(pointers.size&&(event.pointerType!=="touch"||pointers.values().next().value?.type!=="touch"))return;
    try{surface.setPointerCapture(event.pointerId);}catch{return;}
    pointers.set(event.pointerId,{at:local(event),type:event.pointerType});
    surface.setAttribute("data-panning","");
  },{signal});
  const move=(event:PointerEvent)=>{
    const held=pointers.get(event.pointerId);
    if(!held)return;
    const from=held.at,to=local(event);
    if(from.x===to.x&&from.y===to.y)return;
    held.at=to;
    if(pointers.size===2){
      const other=[...pointers.values()].find(p=>p!==held)!;
      const {previous,next,scale}=pinchDelta(from,to,other.at);
      zoomAt(previous,scale);
      pan({x:next.x-previous.x,y:next.y-previous.y});
    }else pan({x:to.x-from.x,y:to.y-from.y});
  };
  const reset=()=>{
    for(const id of pointers.keys())if(surface.hasPointerCapture(id))surface.releasePointerCapture(id);
    pointers.clear();
    surface.removeAttribute("data-panning");
  };
  surface.addEventListener("pointermove",move,{signal});
  surface.addEventListener("pointerup",event=>{
    move(event);pointers.delete(event.pointerId);
    if(!pointers.size)surface.removeAttribute("data-panning");
  },{signal});
  for(const name of ["pointercancel","lostpointercapture"] as const)surface.addEventListener(name,event=>{
    if(pointers.has(event.pointerId))reset();
  },{signal});
  window.addEventListener("blur",reset,{signal});
  window.addEventListener("pagehide",reset,{signal});
  document.addEventListener("visibilitychange",reset,{signal});
  signal?.addEventListener("abort",reset,{once:true});
}
