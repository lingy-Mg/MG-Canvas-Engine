// Older Android WebViews throw on :popover-open even when the panel is closed.
// Keep the fallback local to the workbench, without changing DOM prototypes.
const native=typeof HTMLElement!=="undefined"&&typeof HTMLElement.prototype.showPopover==="function"&&
  typeof HTMLElement.prototype.hidePopover==="function"&&CSS.supports("selector(:popover-open)");
export const openPopover=native?":popover-open":"[data-popup-open]";
export const popupAttribute=native?"popover":"data-popup";
export const autoPopup=native?{popover:"auto" as const}:{"data-popup":"auto"};
const automatic='[data-popup="auto"][data-popup-open]';
const triggers=new WeakMap<HTMLElement,HTMLElement>();

function notify(panel:HTMLElement,type:string,opening:boolean){
  // Like native toggle, this event is non-bubbling. React panels listen in capture.
  panel.dispatchEvent(Object.assign(new Event(type),{
    oldState:opening?"closed":"open",newState:opening?"open":"closed",
  }));
}
function toggle(panel:HTMLElement,opening:boolean){
  notify(panel,"beforetoggle",opening);
  panel.toggleAttribute("data-popup-open",opening);
  queueMicrotask(()=>{
    if(panel.isConnected&&panel.matches(openPopover)===opening)notify(panel,"toggle",opening);
  });
}
export function hidePopup(panel?:HTMLElement|null){
  if(!panel||!panel.matches(openPopover))return;
  if(native){panel.hidePopover();return;}
  const trigger=triggers.get(panel),restore=panel.contains(document.activeElement);
  triggers.delete(panel);
  toggle(panel,false);
  if(restore&&trigger?.isConnected)trigger.focus({preventScroll:true});
}
export function showPopup(panel:HTMLElement,trigger?:HTMLElement|null){
  if(panel.matches(openPopover))return;
  if(native){panel.showPopover();return;}
  if(panel.getAttribute(popupAttribute)==="auto"){
    for(const other of document.querySelectorAll<HTMLElement>(automatic))hidePopup(other);
    if(trigger)triggers.set(panel,trigger);
  }
  toggle(panel,true);
}

export function bindSelectPickers(){
  if(!CSS.supports("selector(select:open)"))return;
  // Unlike OS menus, customizable pickers dispatch DOM key events on the
  // focused option (or on the select after clicking the picker's padding).
  // Keep browser defaults, but don't also navigate/dismiss the parent panel.
  window.addEventListener("keydown",event=>{
    if(event.target instanceof Element&&event.target.closest("select:open"))event.stopPropagation();
  },true);
  // A group heading or disabled row shouldn't take focus from the active option.
  window.addEventListener("pointerdown",event=>{
    const target=event.target;
    if((target instanceof HTMLOptGroupElement||target instanceof HTMLOptionElement&&target.matches(":disabled"))&&
        target.closest("select:open"))event.preventDefault();
  },true);
}

export function bindPopupFallback(root:HTMLElement){
  if(native)return;
  root.setAttribute("data-popup-fallback","");
  function button(target:EventTarget|null){
    return target instanceof Element?target.closest<HTMLButtonElement>("button[popovertarget]:enabled"):null;
  }
  root.addEventListener("click",event=>{
    const source=button(event.target);
    if(!source||event.defaultPrevented)return;
    const id=source.getAttribute("popovertarget");
    const panel=id?document.getElementById(id):null;
    if(!panel?.hasAttribute(popupAttribute)||!root.contains(panel))return;
    event.preventDefault();
    const action=source.getAttribute("popovertargetaction");
    if(action==="hide"||action!=="show"&&panel.matches(openPopover))hidePopup(panel);
    else showPopup(panel,source);
  });
  document.addEventListener("pointerdown",event=>{
    const panel=root.querySelector<HTMLElement>(automatic);
    if(panel&&!panel.contains(event.target as Node)&&button(event.target)?.getAttribute("popovertarget")!==panel.id)
      hidePopup(panel);
  },true);
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape"||event.isComposing||event.defaultPrevented)return;
    const panel=root.querySelector<HTMLElement>(automatic);
    if(panel){event.preventDefault();event.stopPropagation();hidePopup(panel);}
  },true);
}
