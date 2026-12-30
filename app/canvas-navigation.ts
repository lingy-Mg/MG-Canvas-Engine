import {normalizeWheel} from "../core/geometry.ts";
import type {Point} from "../core/geometry.ts";
import {wheelZoomFactor} from "../session/navigation.ts";

export const zoomStep=1.25;
export function zoomLabel(zoom:number){
  // A whole-board fit may go well below the manual zoom floor.
  if(zoom<.0001)return "<0.01%";
  const precision=zoom<.01?100:zoom<.1?10:1;
  return Math.round(zoom*100*precision)/precision+"%";
}

const zoomButtons="#zoom-in,#zoom-out,#zoom-reset";
export function isCanvasNavigation(target:EventTarget|null){
  return target instanceof Element&&!!target.closest(".canvas-zoom-bar,#fit,"+zoomButtons);
}

// Bind the buttons themselves. Custom layouts can move them to different corners.
export function bindZoomWheel(root:ParentNode,page:()=>Point,zoomBy:(factor:number)=>void,signal?:AbortSignal){
  const scroll=(event:WheelEvent)=>{
    if(event.defaultPrevented)return;
    const intent=wheelIntent(event,page(),"zoom");
    if(!intent?.zoom)return;
    event.preventDefault();
    zoomBy(wheelZoomFactor(intent.delta.y));
  };
  for(const button of root.querySelectorAll<HTMLElement>(zoomButtons))
    button.addEventListener("wheel",scroll,{passive:false,signal});
}

export type WheelMode="pan"|"zoom";
export function wheelPreference(surface:"editor"|"viewer",guest=false){
  const key="mgcanvas."+surface+".wheel";
  let mode:WheelMode="pan";
  if(!guest)try{if(window.localStorage.getItem(key)==="zoom")mode="zoom";}catch{/* Private or file origin. */}
  return {
    get mode(){return mode;},
    apply(value:string){mode=value==="zoom"?"zoom":"pan";},
    set(value:string){
      if(guest)return;
      this.apply(value);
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
export function webkitPinch(canvas:HTMLElement,busy:()=>boolean,zoom:(at:Point,factor:number)=>void,signal?:AbortSignal){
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
