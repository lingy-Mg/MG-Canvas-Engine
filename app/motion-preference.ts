export const motionPreferenceKey="mg-canvas:workspace-reduce-motion";
const attribute="data-reduce-motion";
const reduceEvent="mgcanvas-motion-reduced";
const systemMotion=()=>window.matchMedia?.("(prefers-reduced-motion: reduce)");
function savedPreference(){
  try{return window.localStorage.getItem(motionPreferenceKey)==="on";}
  catch{return false;} // Sandboxed previews may not have storage.
}

// Also covers portals, dialogs outside #workspace and separately bundled tools.
export const motionAllowed=()=>!document.documentElement.hasAttribute(attribute);
export function prepareMotionPreference(preview=false){
  document.documentElement.toggleAttribute(attribute,preview||savedPreference()||!!systemMotion()?.matches);
}

type Workspace={
  root:HTMLElement;
  preview?:boolean;
  bind:(update:(checked:boolean)=>void)=>void;
  changed:(reduced:boolean)=>void;
};

/** The saved switch is independent of the OS. Only their combined result controls motion. */
export function bindMotionPreference(signal?:AbortSignal,workspace?:Workspace){
  const system=systemMotion();
  let checked=false,previous:boolean|undefined;
  function sync(){
    const reduced=checked||!!system?.matches||!!workspace?.preview;
    if(previous===reduced)return;
    const initial=previous===undefined;
    previous=reduced;
    document.documentElement.toggleAttribute(attribute,reduced);
    workspace?.root.toggleAttribute(attribute,reduced);
    if(!initial){
      if(reduced)window.dispatchEvent(new Event(reduceEvent));
      workspace?.changed(reduced);
    }
  }
  const update=(value:boolean)=>{checked=value;sync();};
  if(workspace)workspace.bind(update);
  else{
    // A standalone window (e.g. a desktop pin) has no settings UI of its own.
    update(savedPreference());
    window.addEventListener("storage",event=>{
      if(event.key===motionPreferenceKey||event.key===null)update(savedPreference());
    },{signal});
  }
  system?.addEventListener("change",sync,{signal});
}

// Short, interruptible reveals only. Never compete with a manual scroll or queue
// multiple animations when the arrow is clicked repeatedly.
const scrolling=new WeakMap<HTMLElement,()=>void>();
export function motionScroll(element:HTMLElement,{top=0,left=0}:{top?:number;left?:number}){
  scrolling.get(element)?.();
  if(!motionAllowed()){element.scrollBy({top,left,behavior:"instant"});return;}
  const x=element.scrollLeft,y=element.scrollTop,start=performance.now();
  let lastX=x,lastY=y;
  const interrupted=()=>!element.isConnected||element.scrollLeft!==lastX||element.scrollTop!==lastY;
  function cancel(){
    cancelAnimationFrame(id);
    scrolling.delete(element);
    window.removeEventListener(reduceEvent,settle);
  }
  function settle(){
    cancel();
    if(!interrupted())element.scrollTo({left:x+left,top:y+top,behavior:"instant"});
  }
  function frame(now:number){
    if(interrupted())return cancel();
    const t=Math.max(0,(now-start)/120);
    if(t>=1||!motionAllowed())return settle();
    const fraction=1-(1-t)**3;
    element.scrollTo({left:x+left*fraction,top:y+top*fraction,behavior:"instant"});
    lastX=element.scrollLeft;lastY=element.scrollTop;
    id=requestAnimationFrame(frame);
  }
  let id=requestAnimationFrame(frame);
  scrolling.set(element,cancel);
  window.addEventListener(reduceEvent,settle);
}
