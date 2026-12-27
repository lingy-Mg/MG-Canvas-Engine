// Layout slots can move the original button outside #main-tools. Route events
// at the workspace and measure the rail the button actually belongs to.
const rails="#main-tools,[data-layout-zone]";
const sheets="#creation-tools[data-open],.layout-overflow,#table-options";
function dockButton(target:EventTarget|null){
  if(!(target instanceof Element)||target.closest(sheets))return;
  const button=target.closest<HTMLButtonElement>("button[data-dock-hint]");
  if(!button?.closest(rails))return;
  return button.id==="table-picker"?button.parentElement!.querySelector<HTMLButtonElement>("#tool-table")!:button;
}

function navigate(event:KeyboardEvent){
  const origin=event.target;
  if(!(origin instanceof HTMLElement)||!origin.matches("button,summary")||event.defaultPrevented||event.isComposing||event.keyCode===229||
     event.altKey||event.metaKey||event.ctrlKey||event.shiftKey||origin.closest(".layout-overflow,.header-popover,[data-layout-editing]"))return;
  const group=origin.closest("#creation-tools[data-open],#main-tools,#layout-center");
  if(!group)return;
  const key=event.key,grid=group.id==="creation-tools";
  if(!grid&&key==="ArrowUp"&&origin.matches("#toggle-creation[aria-expanded=false],#tool-table[aria-expanded=false]")){
    event.preventDefault();origin.click();return;
  }
  const vertical=grid&&(key==="ArrowUp"||key==="ArrowDown");
  if(!vertical&&!["Home","End","ArrowLeft","ArrowRight"].includes(key))return;
  const choices=Array.from(group.querySelectorAll<HTMLElement>("button:enabled,summary"))
    .filter(b=>b.tabIndex>=0&&b.getClientRects().length&&!b.closest(".layout-overflow,.header-popover")&&(grid||!b.closest("#creation-tools[data-open]")))
    .map(button=>({button,box:button.getBoundingClientRect()}))
    .sort((a,b)=>grid&&Math.abs(a.box.y-b.box.y)>1?a.box.y-b.box.y:a.box.x-b.box.x);
  const index=choices.findIndex(c=>c.button===origin);
  if(index<0)return;
  event.preventDefault();
  if(vertical){
    const {box}=choices[index],delta=key==="ArrowUp"?-1:1;
    const offset=(r:DOMRect)=>Math.abs(r.left+r.width/2-box.left-box.width/2);
    const next=choices.filter(c=>delta*(c.box.y-box.y)>1)
      .sort((a,b)=>delta*(a.box.y-b.box.y)||offset(a.box)-offset(b.box))[0];
    next?.button.focus();
  }else{
    const n=choices.length;
    const next=key==="Home"?0:key==="End"?n-1:(index+(key==="ArrowLeft"?-1:1)+n)%n;
    choices[next].button.focus();
  }
}

export function attachDockInteractions(rail:HTMLElement,hint:HTMLElement){
  const workspace=rail.closest<HTMLElement>("#workspace")!;
  const lifetime=new AbortController(),{signal}=lifetime;
  const label=hint.querySelector("strong")!,detail=hint.querySelector("small")!,key=hint.querySelector("kbd")!;
  let shown:HTMLButtonElement|undefined,timer=0,warmUntil=0;
  let touch:{id:number;x:number;y:number}|undefined;
  let consumed:HTMLButtonElement|undefined;
  function hide(){
    clearTimeout(timer);
    if(!shown)return;
    if(shown.getAttribute("aria-describedby")===hint.id)shown.removeAttribute("aria-describedby");
    shown=undefined;hint.hidden=true;
    warmUntil=performance.now()+260;
  }
  function place(){
    if(!shown)return;
    const bar=shown.closest(rails)?.getBoundingClientRect(),face=shown.getBoundingClientRect();
    if(!bar||!face.width||face.right<=bar.left||face.left>=bar.right||shown.closest(sheets)){hide();return;}
    const w=hint.offsetWidth,h=hint.offsetHeight;
    const left=Math.max(8,Math.min(innerWidth-w-8,face.left+(face.width-w)/2));
    const above=bar.top>innerHeight/2;
    let top=above?bar.top-h-8:bar.bottom+8;
    for(const other of workspace.querySelectorAll(".secondary-tools:not([hidden]),#text-format-bar:not([hidden])")){
      const r=other.getBoundingClientRect();
      if(r.width&&left+w>r.left&&left<r.right&&top+h+4>r.top&&top<r.bottom+4)top=above?r.top-h-6:r.bottom+6;
    }
    hint.style.left=Math.round(left)+"px";
    hint.style.top=Math.max(6,Math.min(innerHeight-h-6,Math.round(top)))+"px";
  }
  function show(button:HTMLButtonElement){
    hide();
    if(!button.isConnected||button.closest(sheets+",[data-layout-editing]")||
      button.matches("#toggle-creation[aria-expanded=true],#tool-table[aria-expanded=true]"))return;
    const {dockDetail,dockKey,dockHint}=button.dataset;
    const name=button.matches("[data-box-command],[data-current-tool]")?button.getAttribute("aria-label"):
      button.querySelector(":scope > span")?.textContent||button.getAttribute("aria-label")||dockHint;
    if(!name)return;
    label.textContent=name;
    key.textContent=dockKey??"";key.hidden=!dockKey;
    const description=dockDetail??dockHint;
    detail.hidden=!description||description===name;
    detail.textContent=detail.hidden?"":description!;
    if(!button.hasAttribute("aria-describedby"))button.setAttribute("aria-describedby",hint.id);
    shown=button;hint.hidden=false;place();
  }
  workspace.addEventListener("pointerover",e=>{
    if(e.pointerType==="touch"||e.buttons||touch)return;
    const b=dockButton(e.target);
    if(!b||b===dockButton(e.relatedTarget)||b===shown)return;
    hide();
    timer=window.setTimeout(()=>show(b),performance.now()<warmUntil?45:260);
  },{signal});
  workspace.addEventListener("pointerout",e=>{
    if(e.pointerType==="touch")return;
    const b=dockButton(e.target);
    if(b&&b!==dockButton(e.relatedTarget))hide();
  },{signal});
  workspace.addEventListener("focusin",e=>{
    const b=dockButton(e.target);
    if(b?.matches(":focus-visible")&&!touch)show(b);
  },{signal});
  workspace.addEventListener("focusout",e=>{if(shown===e.target)hide();},{signal});
  workspace.addEventListener("keydown",e=>{
    if(e.key==="Escape"||e.key==="Enter"||e.key===" ")hide();
    navigate(e);
  },{signal});
  // Holding identifies a tool without arming it. A fresh press, a scroll or a
  // second pointer cancels the pending preview. Keyboard clicks stay native.
  workspace.addEventListener("pointerdown",e=>{
    hide();touch=undefined;consumed=undefined;
    const button=dockButton(e.target);
    if(!button||e.pointerType!=="touch"||!e.isPrimary)return;
    touch={id:e.pointerId,x:e.clientX,y:e.clientY};
    timer=window.setTimeout(()=>{
      show(button);
      if(shown===button)consumed=button;
    },430);
  },{signal,capture:true});
  function release(){
    if(touch){touch=undefined;hide();}
  }
  workspace.addEventListener("pointermove",e=>{
    if(touch&&e.pointerId===touch.id&&Math.hypot(e.clientX-touch.x,e.clientY-touch.y)>9)release();
  },{signal,passive:true});
  for(const type of ["pointerup","pointercancel"] as const)workspace.addEventListener(type,release,{signal,capture:true});
  workspace.addEventListener("click",e=>{
    if(consumed&&e.detail&&consumed===dockButton(e.target)){
      e.preventDefault();e.stopPropagation();consumed=undefined;
    }
  },{signal,capture:true});
  workspace.addEventListener("contextmenu",e=>{
    if((touch||consumed)&&dockButton(e.target))e.preventDefault();
  },{signal});
  workspace.addEventListener("scroll",()=>{release();place();},{signal,capture:true,passive:true});
  window.addEventListener("resize",hide,{signal});
  window.addEventListener("blur",()=>{release();hide();},{signal});
  return ()=>{hide();lifetime.abort();};
}
