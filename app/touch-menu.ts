/** Match the canvas hold gesture on DOM-backed objects, including WebViews
 * that never synthesize a contextmenu event. Keep native editing and scrolling. */
export function bindTouchMenu(root:HTMLElement,selector:string,signal:AbortSignal){
  const options={capture:true,signal};
  let press:PointerEvent|undefined,handled=false;
  const reset=()=>{press=undefined;handled=false;};
  root.addEventListener("pointerdown",event=>{
    reset();
    const target=event.target;
    if(event.pointerType==="touch"&&event.isPrimary&&event.button===0&&target instanceof Element&&
      target.closest(selector)&&!target.closest('textarea,select,input:not([type=checkbox],[type=radio]),[contenteditable=true],.mc-edit,.mind-outline-grip,.mc-todo-grip'))
      press=event;
  },options);
  root.addEventListener("pointermove",event=>{
    if(press?.pointerId===event.pointerId&&Math.hypot(event.clientX-press.clientX,event.clientY-press.clientY)>=8)press=undefined;
  },options);
  root.addEventListener("contextmenu",event=>{
    if(!press&&!handled)return;
    if(handled){event.preventDefault();event.stopImmediatePropagation();}
    handled=true;
  },options);
  root.addEventListener("pointerup",event=>{
    if(press?.pointerId!==event.pointerId)return;
    const start=press,target=start.target;
    if(!handled&&event.timeStamp-start.timeStamp>=500&&Math.hypot(event.clientX-start.clientX,event.clientY-start.clientY)<8&&
      target instanceof Element&&root.contains(target)){
      target.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,button:2,clientX:event.clientX,clientY:event.clientY}));
    }
    press=undefined;
  },options);
  // A release over a checkbox, button or layer row must not also activate it.
  root.addEventListener("click",event=>{
    if(handled&&event.detail){event.preventDefault();event.stopImmediatePropagation();reset();}
  },options);
  root.addEventListener("pointercancel",reset,options);
  window.addEventListener("blur",reset,{signal});
}
