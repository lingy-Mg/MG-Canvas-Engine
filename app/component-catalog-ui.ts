import type {Host} from "./interaction-ui.ts";
import {allocateId} from "../core/id.ts";
import {isImageAsset,type ComponentDefinition,type BoardDocument} from "../core/document.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {buildScene,groupBounds} from "../scene/board.ts";
import {insertFragment,componentPatches} from "../features/component-definitions.ts";
import {portableComponent,stageComponent} from "../features/portable-component.ts";
import {addLocalComponent,readLocalComponent} from "../platform/component-catalog.ts";
import {screenToWorld,type Point} from "../core/geometry.ts";

export function boundsOf(members:BoardDocument){
  const scene=buildScene(members),bounds=groupBounds(scene);
  if(!bounds)throw new Error("组件没有可见内容");
  const width=Math.ceil(bounds.max.x)-Math.floor(bounds.min.x),height=Math.ceil(bounds.max.y)-Math.floor(bounds.min.y);
  return {scene,bounds,width,height};
}

function resourceVault(host:Host){
  const vault=host.componentVault?.();
  if(!vault)throw new Error("当前工作台无法访问资源库");
  return vault;
}

// Keep thumbnails out of the document and load media lazily. The display
// preview may use an animation's first frame; the original bytes stay intact.
const cache=new WeakMap<ComponentDefinition,Promise<string>>();
export function previewOf(host:Host,def:ComponentDefinition){
  const hit=cache.get(def);
  if(hit)return hit;
  const promise=renderThumbnail(host,def);
  cache.set(def,promise);
  promise.catch(()=>cache.delete(def));
  return promise;
}

async function renderThumbnail(host:Host,def:ComponentDefinition){
  const {members}=def,{bounds,scene,width,height}=boundsOf(members);
  const w=260,h=144,zoom=Math.min((w-16)/Math.max(width,1),(h-16)/Math.max(height,1));
  const offset={x:(w-zoom*(bounds.max.x+bounds.min.x))/2,y:(h-zoom*(bounds.max.y+bounds.min.y))/2};
  const canvas=document.createElement("canvas"),images=new Map<string,ImageBitmap>(),vault=host.componentVault?.();
  const view=new CanvasView(canvas,{background:"none",cardPlaceholders:true,overviewDetail:true});
  try{
    for(const meta of Object.values(members.assets)){
      if(!isImageAsset(meta)||!vault)continue;
      const payload=vault.get(meta.id);
      if(!payload)continue;
      try{
        const image=await createImageBitmap(new Blob([payload.bytes],{type:meta.mime}),
          {resizeWidth:Math.min(meta.pixelWidth,w),resizeHeight:Math.min(meta.pixelHeight,h)});
        images.set(meta.id,image);
      }catch{/* The renderer provides a file placeholder for unavailable decoders. */}
    }
    view.size(w,h,1);
    view.draw(scene,{zoom,offset},[],undefined,id=>images.get(id));
    return canvas.toDataURL("image/png");
  }finally{for(const image of images.values())image.close();}
}

export function tile(host:Host,name:string,source:ComponentDefinition|string){
  const image=document.createElement("img");
  image.alt=name;image.draggable=false;
  if(typeof source==="string"){
    if(source.startsWith("data:image/png;base64,"))image.src=source;
  }else{
    // Do not build every scene when a library or a shelf is opened.
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){
        observer.disconnect();
        void previewOf(host,source).then(url=>image.src=url).catch(()=>{image.alt="暂无预览";});
      }else if(!image.isConnected)observer.disconnect();
    });
    observer.observe(image);
  }
  return image;
}

export async function copyToLocal(host:Host,doc:BoardDocument,name:string,def:ComponentDefinition){
  const {width,height}=boundsOf(def.members),preview=await previewOf(host,def);
  if(host.editor.doc!==doc||host.signal.aborted)throw new Error("画板已变化，请重新选择组件");
  await addLocalComponent({name,width,height,count:def.members.order.length,preview},portableComponent(doc,def,resourceVault(host)));
}

/** Commit insertion or import as one transaction, including deduplicated media.
 * A catalogue entry never links back to the device that supplied it. */
export async function useLocal(host:Host,name:string,saveToProject:boolean,position?:Point){
  const {editor:e}=host,doc=e.doc,revision=e.generation,vault=resourceVault(host);
  if(saveToProject&&doc.componentDefinitions?.[name])throw new Error("项目中已有同名组件，请先重命名");
  const entry=await readLocalComponent(name);
  if(host.signal.aborted||doc!==e.doc||revision!==e.generation||vault!==resourceVault(host))
    throw new Error("画板已变化，请重新放置组件");
  const newId=allocateId("element");
  const ok=stageComponent(doc,name,entry,vault,(def,patches)=>{
    if(saveToProject){
      patches.push({op:"setComponentDefinition",name,value:def});
      return e.commitEdit({label:"存入项目组件库",patches},revision);
    }
    const copy=insertFragment(doc,def,{...position,name,newId});
    patches.push(...componentPatches(doc,copy));
    return e.commitEdit({label:"放置"+name,patches},revision,copy.objects.map(o=>o.id));
  },()=>e.doc);
  if(!ok)throw new Error("未能保存，请重新打开组件库");
  return newId;
}

/** The modal retains pointer capture while the board is visible underneath.
 * Only release inside the canvas creates a transaction. Clicking a thumbnail
 * still uses the same automatic placement as the adjacent keyboard button. */
export function dragFromCatalogue(host:Host,dialog:HTMLDialogElement,thumb:HTMLButtonElement,
                                  size:()=>{width:number;height:number},drop:(position:Point)=>void){
  let start:Point|undefined,pointer:number|undefined,ghost:HTMLImageElement|undefined;
  function clear(){
    ghost?.remove();ghost=undefined;
    dialog.classList.remove("mc-dragging");pointer=undefined;start=undefined;
  }
  thumb.onpointerdown=evt=>{
    if(evt.button!==0||!evt.isPrimary)return;
    pointer=evt.pointerId;
    start={x:evt.clientX,y:evt.clientY};
    thumb.setPointerCapture(pointer);
  };
  thumb.onpointermove=evt=>{
    if(evt.pointerId!==pointer||!start)return;
    if(!ghost){
      if(Math.hypot(evt.clientX-start.x,evt.clientY-start.y)<7)return;
      const {width,height}=size(),zoom=host.editor.camera.zoom;
      ghost=thumb.querySelector("img")!.cloneNode() as HTMLImageElement;
      ghost.className="mc-catalog-drag";
      ghost.style.width=Math.max(8,width*zoom)+"px";
      ghost.style.height=Math.max(8,height*zoom)+"px";
      dialog.append(ghost);
      dialog.classList.add("mc-dragging");
    }
    ghost.style.left=evt.clientX+"px";
    ghost.style.top=evt.clientY+"px";
  };
  thumb.onpointerup=evt=>{
    if(evt.pointerId!==pointer)return;
    const dragging=!!ghost;
    clear();
    if(!dragging||!dialog.open)return;
    thumb.addEventListener("click",ev=>ev.stopImmediatePropagation(),{capture:true,once:true,signal:AbortSignal.timeout(200)});
    const rect=host.canvas.getBoundingClientRect();
    if(evt.clientX<rect.left||evt.clientY<rect.top||evt.clientX>=rect.right||evt.clientY>=rect.bottom)return;
    const p=screenToWorld({x:evt.clientX-rect.left,y:evt.clientY-rect.top},host.editor.camera);
    const {width,height}=size();
    drop({x:Math.round(p.x-width/2),y:Math.round(p.y-height/2)});
  };
  thumb.onpointercancel=thumb.onlostpointercapture=clear;
}
