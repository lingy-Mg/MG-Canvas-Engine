import type {Component} from "../features/components.ts";
import type {Host} from "./interaction-ui.ts";
import type {ComponentPlayback} from "./component-playback.ts";
import {drawFace} from "./component-face.ts";
import {localToWorld} from "../core/geometry.ts";
import {wireframeClips} from "../features/wireframe-content.ts";
import {widgetClip} from "./wireframe-clip.ts";

const noop=()=>{};

// Use the same DOM and CSS as the native overlay, even for objects outside
// the viewport or below its level-of-detail threshold. Only the copy is
// attached to the print document. cloneNode drops the live event handlers.
export function printFace(item:Component,editor:Host["editor"],canvas:HTMLCanvasElement,
  live?:HTMLElement,runtime?:ComponentPlayback){
  const source=live??document.createElement("div");
  if(!live){
    source.className="mc-widget";
    drawFace(source,item,{editor,canvas,ready:()=>false},{runtime,run:noop},noop);
  }
  const copy=source.cloneNode(true) as HTMLElement;
  copy.inert=true;
  copy.removeAttribute("data-id");
  copy.classList.remove("selected");
  copy.style.removeProperty("transform");
  copy.style.width=copy.style.height="100%";
  // Selection and indeterminate checkboxes are DOM properties. Also detach
  // radio names before insertion so printed copies cannot uncheck live ones.
  const fields=source.querySelectorAll("input,select");
  copy.querySelectorAll("input,select").forEach((field,i)=>{
    const original=fields[i];
    if(field instanceof HTMLSelectElement&&original instanceof HTMLSelectElement)
      field.selectedIndex=original.selectedIndex;
    if(field instanceof HTMLInputElement&&original instanceof HTMLInputElement)
      field.indeterminate=original.indeterminate;
  });
  for(const node of copy.querySelectorAll(".mc-edit,.mc-pick-list"))node.remove();
  for(const node of copy.querySelectorAll("[id],[name],[aria-describedby],[aria-controls]")){
    for(const key of ["id","name","aria-describedby","aria-controls"])node.removeAttribute(key);
  }
  const {at,width,height,rotation}=item;
  const clip=wireframeClips(editor.doc).get(item.id);
  copy.style.clipPath=clip?widgetClip(clip,localToWorld({x:0,y:0},item),rotation):"";
  const layer=document.createElementNS("http://www.w3.org/2000/svg","foreignObject");
  layer.classList.add("paper-control");
  layer.setAttribute("x",String(at.x));layer.setAttribute("y",String(at.y));
  layer.setAttribute("width",String(width));layer.setAttribute("height",String(height));
  if(rotation)layer.setAttribute("transform",`rotate(${rotation*180/Math.PI} ${at.x+width/2} ${at.y+height/2})`);
  layer.append(copy);
  return layer;
}
