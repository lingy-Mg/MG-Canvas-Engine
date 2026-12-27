import type {Box,Camera,Point} from "../core/geometry.ts";
import {worldToScreen} from "../core/geometry.ts";
import {customPictureLimit} from "../features/node-picture.ts";
import type {PictureTarget} from "./picture-target.ts";
import {tr} from "./i18n.ts";

export type PictureFocus={box:Box;assetId:string;localScale:number;maxWidth?:number};
type Current=PictureFocus&{camera:Camera;target:PictureTarget;revision:object};
type Drag={id:number;start:Point;sign:Point;initial:Current;url?:string;size?:number};
type Host={viewport:HTMLElement;canvas:HTMLElement;signal:AbortSignal;
  source:(id:string)=>Blob|undefined;resize:(target:PictureTarget,width:number)=>void};

/** An image has its own selection inside the still-selected node. During a drag only
 * the ghost moves. A single release recalculates the surrounding tree and routes. */
export function createPictureGrips(host:Host){
  const layer=document.createElement("div"),ghost=document.createElement("img"),readout=document.createElement("output");
  layer.className="node-picture-grips";layer.hidden=ghost.hidden=readout.hidden=true;
  ghost.alt="";ghost.draggable=false;
  layer.append(ghost,readout);host.viewport.append(layer);
  let focus:PictureTarget|undefined,current:Current|undefined,drag:Drag|undefined;
  function place(box:Box,camera:Camera){
    const center=worldToScreen({x:box.at.x+box.width/2,y:box.at.y+box.height/2},camera);
    layer.style.left=center.x+"px";layer.style.top=center.y+"px";
    layer.style.width=box.width*camera.zoom+"px";layer.style.height=box.height*camera.zoom+"px";
    layer.style.transform="translate(-50%, -50%) rotate("+box.rotation+"rad)";
    layer.style.setProperty("--grip-area",Math.max(8,Math.min(24,box.width*camera.zoom*.75,box.height*camera.zoom*.75))+"px");
    layer.hidden=false;
  }
  function finish(commit=false){
    const d=drag;if(!d)return;
    drag=undefined;ghost.hidden=readout.hidden=true;
    if(d.url){ghost.removeAttribute("src");URL.revokeObjectURL(d.url)}
    for(const b of handles)if(b.hasPointerCapture(d.id))b.releasePointerCapture(d.id);
    if(current)place(current.box,current.camera);
    if(commit&&d.size!==undefined&&current?.revision===d.initial.revision)host.resize(d.initial.target,d.size);
    host.canvas.focus({preventScroll:true});
  }
  function update(e:PointerEvent){
    if(!drag||drag.id!==e.pointerId)return;
    const {start,sign,initial}=drag,{box,camera,localScale}=initial;
    const dx=e.clientX-start.x,dy=e.clientY-start.y;
    if(Math.hypot(dx,dy)<2&&!drag.url)return;
    if(!drag.url){
      const blob=host.source(initial.assetId);
      if(!blob){finish();return}
      ghost.src=drag.url=URL.createObjectURL(blob);ghost.hidden=readout.hidden=false;
    }
    const c=Math.cos(box.rotation),s=Math.sin(box.rotation);
    const vx=sign.x*box.width*c-sign.y*box.height*s,vy=sign.x*box.width*s+sign.y*box.height*c;
    const raw=1+(vx*dx+vy*dy)/(camera.zoom*(vx*vx+vy*vy));
    const cap=Math.min(customPictureLimit*box.width/Math.max(box.width,box.height),initial.maxWidth??Infinity);
    const width=Math.max(1,Math.min(cap,Math.max(Math.min(8,box.width/localScale),Math.round(raw*box.width/localScale))));
    const ratio=width*localScale/box.width,w=box.width*ratio,h=box.height*ratio;
    const x=box.at.x+(box.width-w+vx*(ratio-1))/2,y=box.at.y+(box.height-h+vy*(ratio-1))/2;
    place({at:{x,y},width:w,height:h,rotation:box.rotation},camera);
    readout.textContent=Math.round(width)+" × "+Math.round(h/localScale);
    drag.size=Math.abs(width-box.width/localScale)<.5?undefined:width;
  }
  const handles=["nw","ne","sw","se"].map(corner=>{
    const b=document.createElement("button");b.type="button";b.dataset.corner=corner;
    b.setAttribute("aria-label",tr("等比缩放图片")+" "+corner.toUpperCase());
    b.addEventListener("pointerdown",e=>{
      if(!current||drag||e.button!==0)return;
      e.preventDefault();e.stopPropagation();
      b.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,start:{x:e.clientX,y:e.clientY},initial:current,
        sign:{x:corner.endsWith("e")?1:-1,y:corner.startsWith("s")?1:-1}};
    });
    b.addEventListener("pointermove",update);
    b.addEventListener("pointerup",e=>{if(drag?.id===e.pointerId){update(e);finish(true)}});
    for(const name of ["pointercancel","lostpointercapture"] as const)b.addEventListener(name,e=>{if(drag?.id===e.pointerId)finish()});
    b.addEventListener("keydown",e=>{
      if(!current||drag||!["ArrowRight","ArrowLeft","ArrowUp","ArrowDown"].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      const {target,box,localScale,maxWidth}=current;
      const amount=(e.key==="ArrowRight"||e.key==="ArrowUp"?1:-1)*(e.shiftKey?10:1);
      host.resize(target,Math.max(1,Math.min(customPictureLimit*box.width/Math.max(box.width,box.height),
        maxWidth??Infinity,Math.round(box.width/localScale)+amount)));
    });
    layer.append(b);return b;
  });
  window.addEventListener("keydown",e=>{
    if(e.key!=="Escape"||(!drag&&(layer.hidden||e.target!==host.canvas&&!layer.contains(e.target as Node))))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(drag)finish();else{focus=current=undefined;layer.hidden=true;host.canvas.focus({preventScroll:true})}
  },{capture:true,signal:host.signal});
  window.addEventListener("blur",()=>finish(),{signal:host.signal});
  host.signal.addEventListener("abort",()=>{finish();layer.remove()},{once:true});
  return {
    get target(){return focus},
    get dragging(){return !!drag},
    select(target?:PictureTarget){finish();focus=target;current=undefined;layer.hidden=true},
    render(info:PictureFocus|undefined,camera:Camera,revision:object){
      if(drag&&(drag.initial.revision!==revision||drag.initial.camera!==camera||!info))finish();
      if(drag)return;
      if(!focus||!info||info.box.width<=0||info.box.height<=0){current=undefined;layer.hidden=true;return;}
      current={...info,camera,target:focus,revision};
      place(info.box,camera);
    }
  };
}
