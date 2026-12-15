import {normalizeWheel} from "../core/geometry.ts";
import type {Point} from "../core/geometry.ts";

export type WheelMode="pan"|"zoom";
export function wheelPreference(surface:"editor"|"viewer"){
  const key="mgcanvas."+surface+".wheel";
  let mode:WheelMode="pan";
  try{if(window.localStorage.getItem(key)==="zoom")mode="zoom";}catch{/* Private or file origin. */}
  return {
    get mode(){return mode;},
    set(value:string){
      mode=value==="zoom"?"zoom":"pan";
      try{window.localStorage.setItem(key,mode);}catch{/* Use the preference for this session. */}
    },
  };
}

type WheelSample=Pick<WheelEvent,"deltaMode"|"deltaX"|"deltaY"|"ctrlKey"|"metaKey"|"shiftKey">;
export function wheelIntent(event:WheelSample,page:Point,mode:WheelMode){
  // Read the unit first. A device can send small fractional and diagonal deltas.
  const unit=event.deltaMode;
  if(unit!==0&&unit!==1&&unit!==2||!(page.x>0&&page.y>0))return;
  const delta=normalizeWheel({x:event.deltaX,y:event.deltaY},unit,16,page);
  if(!Number.isFinite(delta.x)||!Number.isFinite(delta.y))return;
  const modified=event.ctrlKey||event.metaKey;
  const zoom=modified||mode==="zoom"&&!event.shiftKey&&Math.abs(delta.y)>Math.abs(delta.x);
  if(zoom?!delta.y:!delta.x&&!delta.y)return;
  return {zoom,delta:!zoom&&event.shiftKey&&!delta.x?{x:delta.y,y:0}:delta};
}

// WebKit trackpads can deliver cumulative GestureEvent scales instead of Ctrl+wheel.
// Direct screen contacts belong to the pointer handler, including on iPad.
export function webkitPinch(canvas:HTMLCanvasElement,busy:()=>boolean,zoom:(at:Point,factor:number)=>void,signal?:AbortSignal){
  let previous:number|undefined;
  const reset=()=>{previous=undefined;};
  const onGesture=(raw:Event)=>{
    const e=raw as MouseEvent&{scale:number};
    if(e.cancelable)e.preventDefault();
    if(e.type==="gestureend"||busy()){reset();return;}
    if(e.type==="gesturestart"){previous=1;return;}
    if(previous===undefined||!(e.scale>0&&Number.isFinite(e.scale)))return;
    const rect=canvas.getBoundingClientRect(),factor=e.scale/previous;
    previous=e.scale;
    const point=Number.isFinite(e.clientX)&&Number.isFinite(e.clientY)?
      {x:e.clientX-rect.left,y:e.clientY-rect.top}:{x:rect.width/2,y:rect.height/2};
    if(factor!==1&&Number.isFinite(factor))zoom(point,factor);
  };
  for(const name of ["gesturestart","gesturechange","gestureend"])
    canvas.addEventListener(name,onGesture,{passive:false,signal});
  for(const name of ["blur","pagehide"])window.addEventListener(name,reset,{signal});
  document.addEventListener("visibilitychange",reset,{signal});
  canvas.addEventListener("pointerdown",reset,{signal});
  return ()=>previous!==undefined;
}
