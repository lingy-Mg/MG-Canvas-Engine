import type {BoardObject} from "../core/document.ts";
import {bindTouchMenu} from "./touch-menu.ts";
import type {Host} from "./interaction-ui.ts";

/** Buttons activate on release. Defer dragging until the pointer has travelled,
 * then transfer capture to the canvas for snapping, cancellation and one undo. */
export function componentGestures<T extends BoardObject>(
  host:Pick<Host,"canvas"|"editor"|"signal"|"ready"|"componentMenu">,layer:HTMLElement,
  accepts:(item:BoardObject|undefined)=>item is T,edit:(item:T)=>void){
  const {canvas,editor:e,signal}=host;
  let press:{id:number;key:string;x:number;y:number;shift:boolean;select:boolean;generation:number}|undefined;
  const reset=()=>{press=undefined;};
  const widget=(event:Event)=>(event.target as Element).closest<HTMLElement>(".mc-widget");
  bindTouchMenu(layer,".mc-widget",signal);
  layer.addEventListener("contextmenu",event=>{
    if(event.pointerType==="touch"&&(event.target as Element).closest("textarea,select,input:not([type=checkbox],[type=radio])"))return;
    const id=widget(event)?.dataset.id;
    if(!id)return;
    event.preventDefault();reset();
    if(host.ready())host.componentMenu(id,{x:event.clientX,y:event.clientY});
  },{signal});
  layer.addEventListener("pointerdown",event=>{
    if(!event.isPrimary||event.button!==0||!host.ready())return;
    const target=event.target as Element,key=widget(event)?.dataset.id;
    if(!key||target.closest(".mc-edit")||e.isLocked(key))return;
    const force=event.ctrlKey||event.metaKey;
    // Native text selection, pickers, range dragging and scrollbars keep capture.
    if(!force&&target.closest("select,textarea,input:not([type=checkbox],[type=radio])"))return;
    if(!force&&target.closest(".mc-options,.mc-todo-list")&&!target.closest("label,button"))return;
    const select=force||event.shiftKey||!target.closest("button,label,input,[role=button]");
    if(select)event.preventDefault();
    (select&&!target.closest(".mc-todo-head")?layer:target).setPointerCapture(event.pointerId);
    press={id:event.pointerId,key,x:event.clientX,y:event.clientY,shift:event.shiftKey,select,generation:e.generation};
  },{signal});
  layer.addEventListener("pointermove",event=>{
    if(press?.id!==event.pointerId)return;
    const {id,key,x,y,shift,generation}=press;
    if(Math.hypot(event.clientX-x,event.clientY-y)<(event.pointerType==="touch"?8:5))return;
    reset();
    if(!(event.buttons&1)||generation!==e.generation||!host.ready()||e.isLocked(key)||e.isHidden(key)||!accepts(e.doc.objects[key]))return;
    const box=canvas.getBoundingClientRect();
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(id);
    // On a touch screen an unselected canvas object normally starts a pan.
    // The component handle explicitly requests a move on first contact.
    if(event.pointerType==="touch"&&!e.selectedIds.includes(key))e.select(key);
    e.down(id,event.pointerType,{x:x-box.left,y:y-box.top},key,false,shift);
    e.move(id,{x:event.clientX-box.left,y:event.clientY-box.top},event.shiftKey,event.altKey);
  },{signal});
  layer.addEventListener("pointerup",event=>{
    if(press?.id!==event.pointerId)return;
    const {key,select,shift,generation}=press;
    reset();
    if(!select||generation!==e.generation||!host.ready())return;
    canvas.focus({preventScroll:true});
    const item=e.doc.objects[key];
    if(!accepts(item)||e.isHidden(key)||e.isLocked(key))return;
    e.select(key,shift);
    if(!shift&&e.selectedIds.length===1)edit(item);
  },{signal});
  for(const type of ["lostpointercapture","pointercancel"] as const)
    layer.addEventListener(type,event=>{if(press?.id===event.pointerId)reset();},{signal});
  window.addEventListener("blur",reset,{signal});
}
