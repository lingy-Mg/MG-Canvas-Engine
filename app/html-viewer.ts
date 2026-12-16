import {wheelIntent,wheelPreference,webkitPinch} from "./canvas-navigation.ts";
import {pinchDelta,wheelZoomFactor} from "../session/navigation.ts";
import {panBy,screenToWorld,ZOOM} from "../core/geometry.ts";
import type {Point} from "../core/geometry.ts";
import {MAX_IMAGE_BYTES} from "../features/image-assets.ts";
import {decodeBase64} from "../platform/project.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {fitBounds,groupBounds} from "../scene/board.ts";
import {decodeBrowserImage} from "./image-cache.ts";
import type {Bitmap} from "./image-cache.ts";
import type {ViewerBoard} from "./html-export.ts";

// The offline viewer allows local image blobs only. Keep the tab icon inside that policy.
declare const __BRAND_PNG__:string;
const icon=document.createElement("link");
icon.rel="icon";
icon.type="image/png";
icon.href=URL.createObjectURL(new Blob([decodeBase64(__BRAND_PNG__,MAX_IMAGE_BYTES)],{type:icon.type}));
document.head.append(icon);

const canvas=document.querySelector<HTMLCanvasElement>("#board")!;
const status=document.getElementById("canvas-notice")!;
const controls=document.querySelectorAll<HTMLButtonElement>("#canvas-navigation button");
const zoomOut=document.querySelector<HTMLButtonElement>("#zoom-out")!;
const zoomIn=document.querySelector<HTMLButtonElement>("#zoom-in")!;
const actualSize=document.querySelector<HTMLButtonElement>("#zoom-reset")!;
const zoomRead=document.getElementById("zoom-read")!;
const fitButton=document.querySelector<HTMLButtonElement>("#fit")!;
const source=document.getElementById("board-data")!;

async function openBoard(){
  const {title,theme,scene,images}=JSON.parse(source.textContent!) as ViewerBoard;
  document.title=title;
  document.documentElement.dataset.workspaceTheme=theme;
  const view=new CanvasView(canvas,{cardPlaceholders:true,overviewDetail:true});
  view.setTheme(theme);
  const bounds=groupBounds(scene),bitmaps=new Map<string,Bitmap>();
  for(const {id,header,base64} of images){
    const {handle}=await decodeBrowserImage(decodeBase64(base64,MAX_IMAGE_BYTES),header);
    bitmaps.set(id,handle);
  }
  await document.fonts.ready;

  let width=canvas.clientWidth,height=canvas.clientHeight;
  let fit=fitBounds(bounds,width,height),camera=fit,followingFit=true;
  let frame=0;
  const center=()=>({x:width/2,y:height/2});
  const minZoom=()=>Math.min(fit.zoom,ZOOM.min);
  const draw=()=>{
    frame=0;
    view.size(width,height,window.devicePixelRatio||1);
    view.draw(scene,camera,[],undefined,id=>bitmaps.get(id));
    const percent=camera.zoom*100;
    zoomRead.textContent=percent<1?"<1%":Math.round(percent)+"%";
    zoomOut.disabled=camera.zoom<=minZoom();
    zoomIn.disabled=camera.zoom>=ZOOM.max;
  };
  const redraw=()=>{if(!frame)frame=requestAnimationFrame(draw);};
  const fitBoard=()=>{
    camera=fit;followingFit=true;redraw();
  };
  const magnify=(zoom:number,anchor=center())=>{
    const target=Math.max(minZoom(),Math.min(ZOOM.max,zoom));
    if(target===camera.zoom)return;
    const at=screenToWorld(anchor,camera);
    camera={zoom:target,offset:{x:anchor.x-at.x*target,y:anchor.y-at.y*target}};
    followingFit=false;redraw();
  };
  const pan=(delta:Point)=>{
    camera=panBy(camera,delta);followingFit=false;redraw();
  };
  const resize=()=>{
    const before=center();
    width=canvas.clientWidth;height=canvas.clientHeight;fit=fitBounds(bounds,width,height);
    const after=center();
    camera=followingFit?fit:panBy(camera,{x:after.x-before.x,y:after.y-before.y});
    redraw();
  };
  const local=(event:MouseEvent)=>{
    const rect=canvas.getBoundingClientRect();
    return {x:event.clientX-rect.left,y:event.clientY-rect.top};
  };
  zoomOut.onclick=()=>magnify(camera.zoom/1.25);
  zoomIn.onclick=()=>magnify(camera.zoom*1.25);
  actualSize.onclick=()=>magnify(1);
  fitButton.onclick=fitBoard;
  new ResizeObserver(resize).observe(canvas);
  window.addEventListener("resize",resize);

  const prefs=wheelPreference("viewer");
  const mode=document.querySelector<HTMLButtonElement>("#viewer-wheel")!;
  const showMode=()=>{
    mode.textContent=prefs.mode==="pan"?"滚动平移":"滚动缩放";
    mode.setAttribute("aria-pressed",String(prefs.mode==="zoom"));
  };
  mode.onclick=()=>{prefs.set(prefs.mode==="pan"?"zoom":"pan");showMode();};
  showMode();
  const pointers=new Map<number,{at:Point;type:string}>();
  const gesturing=webkitPinch(canvas,()=>!!pointers.size,(at,factor)=>magnify(camera.zoom*factor,at));
  canvas.addEventListener("wheel",event=>{
    event.preventDefault();
    if(gesturing()||pointers.size)return;
    const intent=wheelIntent(event,{x:width,y:height},prefs.mode);
    if(!intent)return;
    const {zoom,delta}=intent;
    if(zoom)magnify(camera.zoom*wheelZoomFactor(delta.y),local(event));
    else pan({x:-delta.x,y:-delta.y});
  },{passive:false});
  canvas.addEventListener("contextmenu",event=>event.preventDefault());
  const suppressMiddleDefault=(event:MouseEvent)=>{if(event.button===1)event.preventDefault();};
  canvas.addEventListener("mousedown",suppressMiddleDefault);
  canvas.addEventListener("auxclick",suppressMiddleDefault);
  canvas.addEventListener("pointerdown",event=>{
    const mousePan=event.pointerType==="mouse"&&(event.button===1||event.button===2);
    if((event.button!==0&&!mousePan)||pointers.size>=2||pointers.has(event.pointerId))return;
    if(pointers.size&&(event.pointerType!=="touch"||pointers.values().next().value?.type!=="touch"))return;
    try{canvas.setPointerCapture(event.pointerId);}catch{return;}
    pointers.set(event.pointerId,{at:local(event),type:event.pointerType});
    canvas.setAttribute("data-panning","");
  });
  const move=(event:PointerEvent)=>{
    const held=pointers.get(event.pointerId);
    if(!held)return;
    const from=held.at,to=local(event);
    if(from.x===to.x&&from.y===to.y)return;
    held.at=to;
    if(pointers.size===2){
      const other=[...pointers.values()].find(p=>p!==held)!;
      const {previous,next,scale}=pinchDelta(from,to,other.at);
      magnify(camera.zoom*scale,previous);
      pan({x:next.x-previous.x,y:next.y-previous.y});
    }else pan({x:to.x-from.x,y:to.y-from.y});
  };
  const reset=()=>{
    for(const id of pointers.keys())if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    pointers.clear();
    canvas.removeAttribute("data-panning");
  };
  canvas.addEventListener("pointermove",move);
  canvas.addEventListener("pointerup",event=>{
    move(event);pointers.delete(event.pointerId);
    if(!pointers.size)canvas.removeAttribute("data-panning");
  });
  for(const name of ["pointercancel","lostpointercapture"] as const)canvas.addEventListener(name,event=>{
    if(pointers.has(event.pointerId))reset();
  });
  window.addEventListener("blur",reset);
  window.addEventListener("pagehide",reset);
  document.addEventListener("visibilitychange",reset);
  window.addEventListener("keydown",event=>{
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    switch(event.key){
      case "+":case "=":magnify(camera.zoom*1.25);break;
      case "-":magnify(camera.zoom/1.25);break;
      case "0":fitBoard();break;
      case "1":magnify(1);break;
      case "ArrowLeft":pan({x:48,y:0});break;
      case "ArrowRight":pan({x:-48,y:0});break;
      case "ArrowUp":pan({x:0,y:48});break;
      case "ArrowDown":pan({x:0,y:-48});break;
      default:return;
    }
    event.preventDefault();
  });
  controls.forEach(button=>{button.disabled=false;});
  status.hidden=true;
  draw();
}

status.hidden=false;
status.textContent="正在打开画板…";
void openBoard().catch(()=>{status.textContent="无法读取此画板。";});
