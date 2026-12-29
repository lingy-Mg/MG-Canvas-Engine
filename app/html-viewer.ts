import {bindZoomWheel,wheelPreference,zoomLabel,zoomStep} from "./canvas-navigation.ts";
import {bindViewerGestures} from "./viewer-gestures.ts";
import {panBy,screenToWorld,ZOOM} from "../core/geometry.ts";
import type {Point} from "../core/geometry.ts";
import {MAX_BOARD_ASSET_BYTES} from "../features/image-assets.ts";
import {decodeBase64} from "../platform/project.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {fitBounds,groupBounds} from "../scene/board.ts";
import {decodeBrowserImage} from "./image-cache.ts";
import type {Bitmap} from "./image-cache.ts";
import type {ViewerBoard} from "./html-export.ts";
import {installWriting} from "../platform/handwriting.ts";

// The offline viewer allows local image blobs only. Keep the tab icon inside that policy.
declare const __BRAND_PNG__:string;
const icon=document.createElement("link");
icon.rel="icon";
icon.type="image/png";
icon.href=URL.createObjectURL(new Blob([decodeBase64(__BRAND_PNG__,MAX_BOARD_ASSET_BYTES)],{type:icon.type}));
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
  const {title,theme,drawingTheme,scene,images,writing}=JSON.parse(source.textContent!) as ViewerBoard;
  if(writing)await installWriting(writing);
  document.title=title;
  document.documentElement.dataset.workspaceTheme=theme;
  const view=new CanvasView(canvas,{cardPlaceholders:true,overviewDetail:true});
  view.setTheme(theme);
  view.setDrawingTheme(drawingTheme);
  const bounds=groupBounds(scene),bitmaps=new Map<string,Bitmap>();
  for(const {id,header,base64} of images){
    const {handle}=await decodeBrowserImage(decodeBase64(base64,MAX_BOARD_ASSET_BYTES),header);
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
    zoomRead.textContent=zoomLabel(camera.zoom);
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
  zoomOut.onclick=()=>magnify(camera.zoom/zoomStep);
  zoomIn.onclick=()=>magnify(camera.zoom*zoomStep);
  bindZoomWheel(document,()=>({x:width,y:height}),factor=>magnify(camera.zoom*factor));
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
  bindViewerGestures(canvas,()=>prefs.mode,(at,factor)=>magnify(camera.zoom*factor,at),pan);
  window.addEventListener("keydown",event=>{
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    switch(event.key){
      case "+":case "=":magnify(camera.zoom*zoomStep);break;
      case "-":magnify(camera.zoom/zoomStep);break;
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
