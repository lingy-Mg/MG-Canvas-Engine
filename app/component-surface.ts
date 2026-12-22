import {screenToWorld,worldToScreen,localToWorld} from "../core/geometry.ts";
import {componentPlayback} from "./component-playback.ts";
import type {Point} from "../core/geometry.ts";
import type {Reference} from "../core/interactions.ts";
import {allocateId} from "../core/id.ts";
import {boardSchedule,isTaskSource} from "../features/task-view.ts";
import {fromLibrary,type LibraryItem} from "../features/component-library.ts";
import {families,matchFamily,componentName,type Family} from "../features/component-catalog.ts";
import {isComponent,type InsertKind,type Component} from "../features/components.ts";
import {btn,el,input,type Host} from "./interaction-ui.ts";
import {groupBounds,buildScene} from "../scene/board.ts";
import {componentPatches,insertComponent} from "../features/component-definitions.ts";
import {localComponents,type LocalComponentLabel} from "../platform/component-catalog.ts";
import {tile,useLocal} from "./component-catalog-ui.ts";
import {openComponents} from "./my-components.ts";
import {openLibrary} from "./code-library.ts";
import {componentPanel,type ComponentActions} from "./component-panel.ts";
import {drawFace} from "./component-face.ts";
import {componentGestures} from "./component-gestures.ts";

const icons:Record<InsertKind,string>={
  button:"M2 5h20v14H2z M7 12h10",checkbox:"M3 3h18v18H3z M7 12l3 3 7-7",
  switch:"M8 6h8a6 6 0 0 1 0 12H8A6 6 0 1 1 8 6M15 9a3 3 0 1 1 0 6 3 3 0 1 1 0-6",
  select:"M2 5h20v14H2z M6 12h5 M15 11l2 2 2-2",
  radio:"M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6",
  multi:"M2 6l2 2 4-4 M2 16l2 2 4-4 M12 7h10 M12 17h10",
  text:"M4 7V4h16v3 M12 4v16 M8 20h8",textarea:"M3 5h18M3 10h14M3 15h18M3 20h11",
  number:"M10 3L6 21M18 3l-4 18M4 9h17M3 15h17",
  range:"M2 12h10M18 12h4M15 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6",
  date:"M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M8 15h2",dates:"M2 5h20v16H2zM2 10h20M7 3v4M17 3v4M7 15h10M15 13l2 2-2 2",
  task:"M7 5H4v16h16V5h-3M8 3h8v4H8zM8 14l3 3 5-6",
  progress:"M3 8h18v8H3zM6 11v2M9 11v2M12 11v2",display:"M2 4h20v13H2zM8 21h8M12 17v4M7 10h10",
  form:"M5 3h14v18H5zM8 7h8M8 11h8M8 16h4",gantt:"M3 3v18h18M7 6h7v2H7zM10 12h10v2H10zM7 17h5"
};
const styleIcon:Record<string,string>={
  rating:"m12 2 3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z",
  color:"M12 2Q4 11 4 14a8 8 0 0 0 16 0Q20 11 12 2ZM8 14q0 3 3 4",
  time:"M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0M12 6v6l4 2",datetime:"M3 5h18v8M3 5v16h9M3 10h12M8 3v4M16 3v4M22 17a5 5 0 1 0-10 0 5 5 0 0 0 10 0M17 14v3l2 1",
  month:"M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M7 14h2m3 0h2m3 0h1M7 17h2m3 0h2",
  week:"M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M6 14h12v3H6z",
  otp:"M2 7h5v10H2ZM10 7h4v10h-4ZM17 7h5v10h-5Z",tags:"M3 3h9l9 9-9 9-9-9ZM8 7v1",
  tree:"M4 4h5v5H4ZM14 10h6v4h-6Zm0 8h6v4h-6ZM6 9v11h8M6 12h8",
  transfer:"M2 4h5v16H2ZM17 4h5v16h-5ZM9 9h6l-2-2m2 8H9l2 2",
  tabs:"M3 18h18M4 14V6h7v8m3 0V8h6v6",breadcrumb:"m3 9 3 3-3 3M10 9l3 3-3 3m7-6 3 3-3 3",
  steps:"M7 12a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0Zm10 0a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0ZM7 12h10",
  pagination:"m6 9-3 3 3 3M18 9l3 3-3 3M9 7h6v10H9Z",collapse:"M3 4h18v16H3zM3 12h18M6 8h5M15 7l2 2 2-2M6 16h10",
  timeline:"M5 4v16M3 6h4M3 12h4M3 18h4M11 6h9m-9 6h6m-6 6h9",
  spinner:"M12 3a9 9 0 1 0 9 9",divider:"M2 12h6m8 0h6m-10-5v10"
};
export function componentSurface(host:Host,actions:ComponentActions){
  const {editor:e,canvas,signal}=host,view=canvas.parentElement!;
  const layer=el("div","","mc-layer"),shelf=el("div","","mc-shelf"),strip=el("div","","mc-strip");
  const message=el("div","","mc-tip"),ghost=el("div","","mc-ghost");
  const openers="#tool-interactions,#phone-interactions";
  layer.setAttribute("aria-label","画布组件");shelf.id="component-shelf";
  shelf.setAttribute("role","toolbar");shelf.setAttribute("aria-label","插入组件");
  canvas.after(layer);
  view.append(shelf,ghost,message);shelf.hidden=ghost.hidden=message.hidden=true;
  type Custom={name:string;dx:number;dy:number;global?:boolean};
  let pending:LibraryItem|Custom|undefined,previewItem:{width:number;height:number}|undefined;
  const cells=new Map<string,{node:HTMLElement;item:Component}>();
  const controls=new Set(e.doc.order.filter(id=>isComponent(e.doc.objects[id])));
  const playback=componentPlayback(host,id=>cells.get(id)?.node,redraw,controls,()=>panel.inspect());
  const faceActions={...actions,intercept:playback.intercept,runtime:playback};
  const panel=componentPanel(host,faceActions),arrange=document.getElementById("arrange-menu");
  function redraw(id:string){
    const cell=cells.get(id),item=e.doc.objects[id];
    if(!cell||!isComponent(item)||cell.item!==item)return;
    drawFace(cell.node,item,host,faceActions,()=>{if(!e.isLocked(id)){e.select(id);panel.show(item,true);}});
  }
  componentGestures(host,layer,item=>panel.show(item,true));
  function tip(text:string){
    message.replaceChildren(el("span",text),btn("取消",cancel));message.hidden=false;
  }
  function cancel(){
    pending=undefined;previewItem=undefined;
    delete view.dataset.componentPick;
    ghost.hidden=message.hidden=true;
    layer.inert=!host.ready();
    for(const b of strip.querySelectorAll("button"))b.setAttribute("aria-pressed","false");
  }
  function showShelf(visible:boolean){
    shelf.hidden=!visible;
    for(const button of document.querySelectorAll(openers))button.setAttribute("aria-expanded",String(visible));
  }
  function hideShelf(){
    cancel();showShelf(false);more.open=false;
  }
  function toggle(){
    if(!shelf.hidden){hideShelf();return;}
    panel.hide();showShelf(true);
    if(!cards.length)buildStrip();
    refreshCustom();
    filter("常用");strip.querySelector<HTMLButtonElement>("button:not([hidden])")?.focus({preventScroll:true});
  }
  function arm(entry:LibraryItem,b:HTMLButtonElement){
    cancel();panel.hide();
    pending=entry;view.dataset.componentPick=entry.kind;
    previewItem=fromLibrary(entry,"preview",{x:0,y:0});
    b.setAttribute("aria-pressed","true");
    layer.inert=true;tip("在画布上放置"+b.title);
    ghost.textContent=b.title;
  }
  function armCustom(name:string,b:HTMLButtonElement,local?:LocalComponentLabel){
    if(local){
      cancel();panel.hide();
      pending={name,dx:0,dy:0,global:true};
      previewItem={width:local.width,height:local.height};
      view.dataset.componentPick="custom";
      b.setAttribute("aria-pressed","true");
      layer.inert=true;tip("放置全局组件「"+name+"」");ghost.textContent=name;
      return;
    }
    const def=e.doc.componentDefinitions?.[name];
    if(!def)return;
    const {owner,members}=def,main=members.objects[owner];
    if(def.kind!=="fragment"&&!isComponent(main))return;
    const box=groupBounds(buildScene(members),new Set(members.order));
    if(!box)return;
    cancel();panel.hide();
    pending=def.kind==="fragment"||!isComponent(main)?{name,dx:0,dy:0}:
      {name,dx:main.at.x-box.min.x,dy:main.at.y-box.min.y};
    view.dataset.componentPick="custom";
    previewItem={width:box.max.x-box.min.x,height:box.max.y-box.min.y};
    b.setAttribute("aria-pressed","true");
    layer.inert=true;tip("放置「"+name+"」 · 独立副本");ghost.textContent=name;
  }
  const local=(event:PointerEvent)=>{
    const box=canvas.getBoundingClientRect();
    return {x:event.clientX-box.left,y:event.clientY-box.top};
  };
  const inside=(p:Point)=>p.x>=0&&p.x<canvas.clientWidth&&p.y>=0&&p.y<canvas.clientHeight;
  function preview(p:Point){
    if(!pending)return;
    const {width:w,height:h}=previewItem!,z=e.camera.zoom;
    ghost.hidden=!inside(p);
    Object.assign(ghost.style,{width:w+"px",height:h+"px",transform:"translate("+(p.x-w*z/2)+"px,"+(p.y-h*z/2)+"px) scale("+z+")"});
  }
  function place(p:Point){
    if(!pending||!inside(p)||!host.ready())return;
    const {width:w,height:h}=previewItem!,pos=screenToWorld(p,e.camera);
    if("dx" in pending){
      const {name,dx,dy}=pending,newId=allocateId("control");
      if(pending.global){
        hideShelf();
        void useLocal(host,name,false,{x:Math.round(pos.x-w/2),y:Math.round(pos.y-h/2)}).then(()=>{
          panel.sync();canvas.focus({preventScroll:true});
        }).catch(error=>host.notify(error.message,true));
        return;
      }
      try{
        const doc=e.doc,copy=insertComponent(doc,{name,newId,x:Math.round(pos.x-w/2+dx),y:Math.round(pos.y-h/2+dy)},
          key=>!!doc.objects[key]&&!e.isLocked(key)&&!e.isHidden(key)&&!host.covered(key));
        hideShelf();
        const selection=doc.componentDefinitions?.[name]?.kind==="fragment"?copy.objects.map(item=>item.id):[newId];
        if(!e.commitEdit({label:"放置"+name,patches:componentPatches(doc,copy)},e.generation,selection))throw new Error("未能放置组件");
        panel.sync();canvas.focus({preventScroll:true});
      }catch(error){cancel();host.notify((error as Error).message,true);}
      return;
    }
    const item=fromLibrary(pending,allocateId("control"),{x:Math.round(pos.x-w/2),y:Math.round(pos.y-h/2)});
    const purpose=componentName(item.interaction);
    // New labels describe the purpose even after a switch from stars to hearts.
    const placed=pending.variant==="default"||pending.label!==item.label?item:{...item,label:purpose};
    hideShelf();
    if(e.commitEdit({label:"添加"+purpose,patches:[{op:"putObject",value:placed}]},e.generation,[placed.id])){
      panel.show(placed,true);canvas.focus({preventScroll:true});
    }else host.notify("未能放置组件",true);
  }
  const bar=el("div","","mc-filters"),tabs=el("div","","mc-families");
  const search=input("","search","搜索组件或属性"),counter=el("span","","mc-found");
  search.setAttribute("aria-label","搜索组件或属性");
  counter.setAttribute("role","status");
  type Card={family:Family;entry:LibraryItem;button:HTMLButtonElement;hint:HTMLElement};
  const cards:Card[]=[];
  const custom=new Map<string,HTMLButtonElement>();
  const mine=btn("项目",()=>filter("项目"));
  const globalTab=btn("全局",()=>filter("全局"));
  let shelfGeneration=0;
  function refreshCustom(){
    const token=++shelfGeneration;
    for(const b of custom.values())b.remove();
    custom.clear();
    for(const name of Object.keys(e.doc.componentDefinitions??{})){
      const b=btn("",()=>{armCustom(name,b);canvas.focus({preventScroll:true});});
      b.dataset.definition=name;b.title=name;
      b.append(tile(host,name,e.doc.componentDefinitions![name]),el("span",name));
      enableDrag(b,()=>armCustom(name,b));
      custom.set(name,b);strip.append(b);
    }
    mine.hidden=!custom.size;
    globalTab.hidden=true;
    void localComponents().then(rows=>{
      if(signal.aborted||token!==shelfGeneration||!rows.length)return;
      globalTab.hidden=false;
      for(const entry of rows){
        const {name}=entry;
        const b=btn("",()=>{armCustom(name,b,entry);canvas.focus({preventScroll:true});});
        b.dataset.global=name;b.title=name+" · 全局";b.hidden=true;
        b.append(tile(host,name,entry.preview),el("span",name));
        enableDrag(b,()=>armCustom(name,b,entry));
        custom.set("global\n"+name,b);strip.append(b);
      }
      if(!pending&&search.value)filter(currentCategory,search.value);
    }).catch(()=>{ /* The project shelf stays usable when local storage is unavailable. */ });
  }
  let currentCategory="常用";
  const empty=el("span","未找到组件，试试“下拉”或“评分”","mc-none");
  function filter(group:string,query=""){
    if(pending)cancel();
    if(!query)search.value="";
    const needle=query.trim().toLowerCase();
    currentCategory=group;
    for(const node of tabs.querySelectorAll("button"))node.setAttribute("aria-pressed",String(!needle&&node.textContent===group));
    let count=0;
    for(const card of cards){
      const {button,family,hint}=card;
      const match=needle?matchFamily(family,needle):
        (group==="常用"?family.common:family.entry.category===group)?family.entry:undefined;
      button.hidden=!match;
      if(!match)continue;
      count++;card.entry=match;
      const detail=match!==family.entry?match.label:"";
      hint.textContent=detail;hint.hidden=!detail;
      button.title=family.label+(detail?" · "+detail:"");
    }
    for(const [name,b] of custom){
      const label=b.dataset.global??name;
      b.hidden=needle?!label.toLowerCase().includes(needle):group!==(b.dataset.global?"全局":"项目");
      if(!b.hidden)count++;
    }
    counter.textContent=count+" 项";empty.hidden=!!count;strip.scrollLeft=0;
    updateArrows();
  }
  for(const family of ["常用","输入","选择","日期时间","数值","操作","导航","展示"]){
    tabs.append(btn(family,()=>filter(family)));
  }
  tabs.append(mine,globalTab);
  search.oninput=()=>filter(currentCategory,search.value);
  search.onkeydown=ev=>{
    if(ev.isComposing||ev.keyCode===229)return;
    if(ev.key==="Enter"){
      ev.preventDefault();
      const first=cards.find(x=>!x.button.hidden);
      if(first){arm(first.entry,first.button);canvas.focus({preventScroll:true});}
      else strip.querySelector<HTMLButtonElement>("button[data-definition]:not([hidden]),button[data-global]:not([hidden])")?.click();
    }
  };
  const library=btn("组件库",()=>{hideShelf();openComponents(host);},"mc-library-open");
  bar.append(tabs,search,counter,library);
  function buildStrip(){
    for(const family of families){
      const {entry,label}=family,{kind:k,variant}=entry;
      // The table picker owns insertion. Keep the family for existing boards, scripts and the inspector.
      if(k==="gantt")continue;
      const b=btn("",()=>{arm(card.entry,b);canvas.focus({preventScroll:true});});
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",styleIcon[variant]??icons[k]);
      svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.append(path);
      const hint=el("small");
      const card:Card={family,entry,button:b,hint};
      b.append(svg,el("span",label),hint);b.setAttribute("aria-pressed","false");
      if(variant==="default")b.dataset.component=k;
      else b.dataset.preset=k+"."+variant;
      cards.push(card);
      strip.append(b);
      enableDrag(b,()=>arm(card.entry,b));
    }
  }
  function enableDrag(b:HTMLButtonElement,begin:()=>void){
      let drag:{id:number;at:Point;live:boolean}|undefined;
      b.onpointerdown=event=>{
        if(event.button||event.pointerType==="touch")return;
        drag={id:event.pointerId,at:local(event),live:false};b.setPointerCapture(event.pointerId);
      };
      b.onpointermove=event=>{
        if(drag?.id!==event.pointerId)return;
        const p=local(event);
        if(!drag.live&&Math.hypot(p.x-drag.at.x,p.y-drag.at.y)>6){drag.live=true;begin();}
        if(drag.live)preview(p);
      };
      b.onpointerup=event=>{
        if(drag?.live){
          const p=local(event);if(inside(p)&&p.y<shelf.offsetTop)place(p);else cancel();
          b.addEventListener("click",ev=>ev.stopImmediatePropagation(),{capture:true,once:true,signal:AbortSignal.timeout(150)});
        }
        drag=undefined;
      };
      b.onpointercancel=()=>{drag=undefined;cancel();};
  }
  const more=el("details","","mc-more"),menu=el("div");
  more.append(el("summary","管理"),menu);
  function populate(){
    const run=(fn:()=>void)=>()=>{more.open=false;hideShelf();fn();};
    menu.replaceChildren(btn("我的组件",run(()=>openComponents(host))),btn("编程对象",run(actions.objects)),btn("组件列表",run(actions.list)),btn("共享代码库",run(()=>openLibrary(host))),btn("表格绑定",run(actions.table)),btn("任务甘特图",run(actions.gantt)),
      actions.authorized()?btn("撤销脚本授权",run(actions.revoke)):btn("审核自动脚本",run(actions.authorize)));
  }
  more.ontoggle=populate;
  function scroll(direction:number){
    const b=btn(direction===1?"›":"‹",()=>strip.scrollBy({left:direction*strip.clientWidth*.65,behavior:"smooth"}),"mc-arrow");
    b.setAttribute("aria-label",direction===1?"更多组件":"前面的组件");return b;
  }
  const tray=el("div","","mc-tray"),close=btn("×",hideShelf,"mc-close");
  close.setAttribute("aria-label","关闭组件栏");
  strip.append(empty);
  const prev=scroll(-1),next=scroll(1);
  function updateArrows(){
    const max=strip.scrollWidth-strip.clientWidth;
    prev.disabled=strip.scrollLeft<1;
    next.disabled=strip.scrollLeft>=max-1;
  }
  strip.onscroll=updateArrows;
  const overflow=new ResizeObserver(updateArrows);
  overflow.observe(strip);
  signal.addEventListener("abort",()=>overflow.disconnect(),{once:true});
  tray.append(prev,strip,next,more,close);
  shelf.append(bar,tray);filter("常用");
  strip.onwheel=ev=>{if(ev.deltaY&&!ev.ctrlKey){strip.scrollLeft+=ev.deltaY;ev.preventDefault();}};
  const opts={capture:true,signal};
  window.addEventListener("keydown",event=>{
    if(event.isComposing||event.keyCode===229||document.querySelector("dialog[open]"))return;
    if(event.key==="Escape"&&event.target===search&&search.value){
      event.preventDefault();event.stopImmediatePropagation();filter(currentCategory);return;
    }
    if(event.key==="Escape"&&(pending||!shelf.hidden)){
      event.preventDefault();event.stopImmediatePropagation();hideShelf();canvas.focus();return;
    }
    if(pending&&event.key==="Enter"&&event.target===canvas){event.preventDefault();place({x:canvas.clientWidth/2,y:canvas.clientHeight/2});}
    if(event.target===canvas&&(event.key==="Alt"||event.key==="Shift"||event.code==="Space"))layer.inert=true;
  },opts);
  window.addEventListener("keyup",event=>{
    if(["Alt","Shift"," "].includes(event.key))schedule();
  },{signal});
  // Ending inline text edits and switching drawing tools need not change the document.
  view.addEventListener("focusout",schedule,{signal});
  window.addEventListener("pointerup",()=>{if(layer.inert!==!host.ready())schedule();},{signal});
  window.addEventListener("click",()=>{if(layer.inert!==!host.ready())schedule();},{signal});
  window.addEventListener("blur",()=>{cancel();schedule();},{signal});
  window.addEventListener("pointerdown",event=>{
    const target=event.target as Element;
    if(!shelf.contains(target))more.open=false;
    if(shelf.contains(target)||target.closest(openers)||message.contains(target))return;
    if(target!==canvas||!pending){
      if(target.closest(".mc-face")&&!target.closest(".mc-widget.selected"))panel.hide();
      if(!shelf.hidden)hideShelf();
      return;
    }
    event.stopImmediatePropagation();event.preventDefault();
    if(event.button!==0||!event.isPrimary){cancel();return;}
    place(local(event));
  },opts);
  canvas.addEventListener("pointermove",ev=>preview(local(ev)),{signal});
  canvas.addEventListener("pointerleave",()=>{ghost.hidden=true;},{signal});
  canvas.addEventListener("pointercancel",cancel,{signal});
  layer.addEventListener("input",event=>{
    const field=event.target;
    if(field instanceof HTMLInputElement&&field.type==="range"&&!field.disabled&&host.ready()){
      const id=field.closest<HTMLElement>(".mc-widget")?.dataset.id;
      if(id)playback.intercept(id,field.value,true);
    }
  },{signal});
  let generation=e.generation,doc=e.doc,frame=0,dirty=true,locks=e.lockRevision,visibility=e.visibilityRevision;
  // Compare against the last painted frame so a burst of edits never loses a dependency.
  let painted=e.doc,tasksChanged=false;
  function sourceChanged({interaction:c}:Component){
    if(painted===e.doc)return false;
    if(tasksChanged&&boardSchedule(c))return true;
    const changed=({id}:Reference)=>painted.objects[id]!==e.doc.objects[id];
    return !!(c.target&&changed(c.target)||c.aliases&&Object.values(c.aliases).some(changed));
  }
  let moving:typeof e.dragTranslation,movers=new Set<string>();
  function sync(){
    frame=0;
    layer.inert=!!pending||!host.ready();
    // Follow the drag in DOM without materializing the large-selection preview.
    const drag=e.dragTranslation;
    if(drag?.plan!==moving?.plan)movers=new Set(drag?.plan.movers.map(item=>item.id));
    moving=drag;
    const camera=e.camera,z=camera.zoom,w=canvas.clientWidth,h=canvas.clientHeight;
    const faces=new Set<string>();
    // Keep actual faces in a fit-to-window overview of a form or style sheet.
    // A dense dashboard still switches to the lighter canvas pass before zooming out.
    const showFaces=z>=.35||(z>=.15&&controls.size<=192);
    if(showFaces)for(const id of controls){
      const item=e.doc.objects[id];
      if(!isComponent(item)||e.isHidden(id)||host.covered(id))continue;
      const preview=drag?undefined:e.preview?.objects.get(id);
      const box=isComponent(preview)?preview:item;
      const {width,height,rotation}=box,origin=localToWorld({x:0,y:0},box);
      const at=worldToScreen(drag&&movers.has(id)?{x:origin.x+drag.delta.x,y:origin.y+drag.delta.y}:origin,camera);
      const radius=rotation?Math.hypot(width,height)*z:0;
      if(at.x-radius>w||at.y-radius>h||at.x+width*z+radius<0||at.y+height*z+radius<0)continue;
      faces.add(id);
      let cell=cells.get(id);
      if(!cell){
        const node=el("div","","mc-widget");
        node.dataset.id=id;
        layer.append(node);cell={node,item};cells.set(id,cell);
      }
      const node=cell.node;
      if(!node.childElementCount||item!==cell.item||dirty||sourceChanged(item)&&!node.querySelector("textarea:focus,input:focus:not([type=checkbox],[type=radio],[type=range],[role=combobox])")){
        const edit=()=>{if(!e.isLocked(id)){e.select(id);panel.show(item,true);}};
        drawFace(node,item,host,faceActions,edit);cell.item=item;
      }
      node.classList.toggle("selected",e.selectedIds.includes(id));
      Object.assign(node.style,{width:width+"px",height:height+"px",transform:"translate("+at.x+"px,"+at.y+"px) rotate("+rotation+"rad) scale("+z+")"});
    }
    for(const [id,{node}] of cells)if(!faces.has(id)){node.remove();cells.delete(id);}
    host.nativeFaces(faces);
    playback.syncControls();
    if(!pending&&!e.busy&&shelf.hidden&&arrange?.hidden!==false)panel.sync();
    painted=e.doc;dirty=tasksChanged=false;
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(sync);}
  const unsub=e.listen(change=>{
    if(generation!==e.generation)playback.clear();
    else if(doc!==e.doc||locks!==e.lockRevision||visibility!==e.visibilityRevision)
      playback.reconcile(locks!==e.lockRevision||visibility!==e.visibilityRevision);
    if(generation!==e.generation||doc!==e.doc&&!change){
      dirty=true;generation=e.generation;controls.clear();hideShelf();panel.hide();
      for(const id of e.doc.order)if(isComponent(e.doc.objects[id]))controls.add(id);
    }else if(change){
      tasksChanged||=change.orderChanged||change.updated.some(id=>isTaskSource(doc.objects[id])||isTaskSource(e.doc.objects[id]));
      for(const id of change.removed)controls.delete(id);
      for(const id of [...change.added,...change.updated]){
        if(isComponent(e.doc.objects[id]))controls.add(id);else controls.delete(id);
      }
    }
    dirty||=locks!==e.lockRevision||visibility!==e.visibilityRevision;
    locks=e.lockRevision;visibility=e.visibilityRevision;doc=e.doc;schedule();
  });
  const resize=new ResizeObserver(()=>{schedule();panel.reveal();});resize.observe(canvas);
  signal.addEventListener("abort",()=>{
    unsub();resize.disconnect();cancelAnimationFrame(frame);
    for(const node of [layer,panel.root,shelf,message,ghost])node.remove();
  },{once:true});
  sync();return {toggle,playback};
}
