import {screenToWorld,worldToScreen,localToWorld} from "../core/geometry.ts";
import {componentPlayback} from "./component-playback.ts";
import type {Point} from "../core/geometry.ts";
import type {Reference} from "../core/interactions.ts";
import {allocateId} from "../core/id.ts";
import {boardSchedule,isTaskSource} from "../features/task-view.ts";
import {fromLibrary,type LibraryItem} from "../features/component-library.ts";
import {families,matchFamily,componentName,type Family} from "../features/component-catalog.ts";
import {controlGlyph,panelSearch} from "./component-glyphs.ts";
import {isComponent,type Component} from "../features/components.ts";
import {btn,el,input,type Host} from "./interaction-ui.ts";
import {canvasDropTarget} from "./component-catalog-ui.ts";
import {openComponents} from "./component-drawer.ts";
import {openAppTemplates} from "./my-components.ts";
import {openLibrary} from "./code-library.ts";
import {componentPanel,type ComponentActions} from "./component-panel.ts";
import {drawFace} from "./component-face.ts";
import {componentGestures} from "./component-gestures.ts";

export function componentSurface(host:Host,actions:ComponentActions){
  const {editor:e,canvas,signal}=host,view=canvas.parentElement!;
  const layer=el("div","","mc-layer"),shelf=el("div","","mc-shelf"),strip=el("div","","mc-strip");
  const message=el("div","","mc-tip"),ghost=el("div","","mc-ghost");
  const openers="#tool-interactions,#phone-interactions";
  layer.setAttribute("aria-label","画布组件");shelf.id="component-shelf";
  shelf.setAttribute("role","toolbar");shelf.setAttribute("aria-label","插入组件");
  canvas.after(layer);
  view.append(shelf,ghost,message);shelf.hidden=ghost.hidden=message.hidden=true;
  let pending:LibraryItem|undefined,previewItem:{width:number;height:number}|undefined;
  const enabled=e.programmingEnabled;
  const active=(id:string)=>isComponent(e.doc.objects[id])&&(enabled||e.doc.objects[id].interaction?.kind==="gantt");
  const cells=new Map<string,{node:HTMLElement;item:Component}>();
  const controls=new Set(e.doc.order.filter(active));
  const playback=componentPlayback(host,id=>cells.get(id)?.node,redraw,controls,()=>panel.inspect());
  const faceActions=enabled?{...actions,intercept:playback.intercept,runtime:playback}:actions;
  const panel=componentPanel(host,faceActions),arrange=document.getElementById("arrange-menu");
  function redraw(id:string){
    const cell=cells.get(id),item=e.doc.objects[id];
    if(!cell||!isComponent(item)||cell.item!==item)return;
    drawFace(cell.node,item,host,faceActions,()=>{if(enabled&&!e.isLocked(id)){e.select(id);panel.show(item,true);}});
  }
  componentGestures(host,layer,item=>{if(enabled)panel.show(item,true);});
  function tip(text:string){
    message.replaceChildren(el("span",text),btn("取消",cancel));message.hidden=false;
  }
  function cancel(){
    pending=undefined;previewItem=undefined;
    delete view.dataset.componentPick;
    ghost.hidden=message.hidden=true;
    layer.inert=!host.ready();
    for(const b of view.querySelectorAll(".mc-strip button,.mc-control-entry"))b.setAttribute("aria-pressed","false");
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
    view.querySelector<HTMLButtonElement>("#component-drawer .mi-close")?.click();
    panel.hide();showShelf(true);
    if(!cards.length)buildStrip();
    filter("常用");strip.querySelector<HTMLButtonElement>("button:not([hidden])")?.focus({preventScroll:true});
  }
  function arm(entry:LibraryItem,b:HTMLElement){
    cancel();panel.hide();
    pending=entry;view.dataset.componentPick=entry.kind;
    previewItem=fromLibrary(entry,"preview",{x:0,y:0});
    b.setAttribute("aria-pressed","true");
    layer.inert=true;if(shelf.contains(b))tip("在画布上放置"+b.title);
    ghost.textContent=b.title;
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
    counter.textContent=count+" 项";empty.hidden=!!count;strip.scrollLeft=0;
    updateArrows();
  }
  for(const family of ["常用","输入","选择","日期时间","数值","操作","导航","展示"]){
    tabs.append(btn(family,()=>filter(family)));
  }
  search.oninput=()=>filter(currentCategory,search.value);
  search.onkeydown=ev=>{
    if(ev.isComposing||ev.keyCode===229)return;
    if(ev.key==="Enter"){
      ev.preventDefault();
      const first=cards.find(x=>!x.button.hidden);
      if(first){arm(first.entry,first.button);canvas.focus({preventScroll:true});}
    }
  };
  const library=btn("组件面板",()=>{hideShelf();openComponents(host);},"mc-library-open");
  library.title="打开左侧组件面板 · 素材库与可编程控件";
  library.setAttribute("aria-controls","component-drawer");
  bar.append(library,tabs,search,counter);
  function buildStrip(){
    for(const family of families){
      const {entry,label}=family,{kind:k,variant}=entry;
      // The table picker owns insertion. Keep the family for existing boards, scripts and the inspector.
      if(k==="gantt")continue;
      const b=btn("",()=>{arm(card.entry,b);canvas.focus({preventScroll:true});});
      const svg=controlGlyph(k,variant);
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
  function enableDrag(b:HTMLElement,begin:()=>void,drawer?:{root:HTMLElement;close:()=>void}){
      let drag:{id:number;at:Point;live:boolean}|undefined;
      b.onpointerdown=event=>{
        if(event.button||!event.isPrimary||(!drawer&&event.pointerType==="touch"))return;
        drag={id:event.pointerId,at:local(event),live:false};b.setPointerCapture(event.pointerId);
      };
      b.onpointermove=event=>{
        if(drag?.id!==event.pointerId)return;
        const p=local(event);
        if(!drag.live&&Math.hypot(p.x-drag.at.x,p.y-drag.at.y)>6){drag.live=true;drawer?.root.classList.add("mc-dragging");begin();}
        if(drag.live)preview(p);
      };
      b.onpointerup=event=>{
        if(drag?.id!==event.pointerId)return;
        if(drag.live){
          const p=local(event),target=document.elementFromPoint(event.clientX,event.clientY);
          drawer?.root.classList.remove("mc-dragging");
          if(pending&&inside(p)&&canvasDropTarget(canvas,target)){
            place(p);
            if(drawer&&window.innerWidth<=720)drawer.close();
          }else cancel();
          b.addEventListener("click",ev=>ev.stopImmediatePropagation(),{capture:true,once:true,signal:AbortSignal.timeout(150)});
        }
        drag=undefined;
      };
      b.onpointercancel=b.onlostpointercapture=()=>{
        if(!drag)return;
        drawer?.root.classList.remove("mc-dragging");drag=undefined;cancel();
      };
  }
  // The quick strip and the sidebar share one entry per family and the
  // same placement path. Style variants stay in the inspector.
  if(enabled)host.browseControls=(container,close,scope)=>{
    if(!cards.length)buildStrip();
    const find=input("","search","搜索控件或属性");
    find.setAttribute("aria-label","搜索控件或属性");
    const result=el("div","","mc-drawer-results"),none=el("p","没有匹配的控件","mc-empty-catalog");
    const sections=new Map<string,HTMLElement>();
    const entries=cards.map(card=>{
      const {family}=card;
      let section=sections.get(family.entry.category);
      if(!section){
        section=el("section","","mc-control-category");
        section.append(el("h3",family.entry.category));
        sections.set(family.entry.category,section);result.append(section);
      }
      let entry=family.entry;
      const begin=()=>arm(entry,b);
      const b=el("div","","mc-control-entry");
      b.append(card.button.querySelector("svg")!.cloneNode(true),el("span",family.label));
      b.dataset.family=family.label;b.title=family.label;
      b.setAttribute("aria-pressed","false");
      section.append(b);enableDrag(b,begin,{root:container.parentElement!,close});
      return (q:string)=>{
        const match=q?matchFamily(family,q):family.entry;
        b.hidden=!match;
        if(match){entry=match;b.title=family.label+(match!==family.entry?" · "+match.label:"");}
      };
    });
    find.oninput=()=>{
      cancel();
      for(const filter of entries)filter(find.value.trim().toLowerCase());
      for(const s of sections.values())s.hidden=!s.querySelector(".mc-control-entry:not([hidden])");
      none.hidden=!!result.querySelector(".mc-control-entry:not([hidden])");
      result.scrollTop=0;
    };
    none.hidden=true;result.append(none);
    container.append(panelSearch(find),result,el("small","将控件拖到画布"));
    scope.addEventListener("abort",cancel,{once:true});
  };
  const more=el("details","","mc-more"),menu=el("div");
  more.append(el("summary","管理"),menu);
  function populate(){
    const run=(fn:()=>void)=>()=>{more.open=false;hideShelf();fn();};
    menu.replaceChildren(btn("应用模板",run(()=>openAppTemplates(host))),btn("编程对象",run(actions.objects)),btn("组件列表",run(actions.list)),btn("共享代码库",run(()=>openLibrary(host))),btn("表格绑定",run(actions.table)),btn("任务甘特图",run(actions.gantt)),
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
    if(target.closest("#component-drawer")){
      if(pending)cancel();
      if(!shelf.hidden)hideShelf();
      return;
    }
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
      if(enabled&&id)playback.intercept(id,field.value,true);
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
        const edit=()=>{if(enabled&&!e.isLocked(id)){e.select(id);panel.show(item,true);}};
        drawFace(node,item,host,faceActions,edit);cell.item=item;
      }
      node.classList.toggle("selected",e.selectedIds.includes(id));
      Object.assign(node.style,{width:width+"px",height:height+"px",transform:"translate("+at.x+"px,"+at.y+"px) rotate("+rotation+"rad) scale("+z+")"});
    }
    for(const [id,{node}] of cells)if(!faces.has(id)){node.remove();cells.delete(id);}
    host.nativeFaces(faces);
    if(enabled)playback.syncControls();
    if(enabled&&!pending&&!e.busy&&shelf.hidden&&arrange?.hidden!==false)panel.sync();
    painted=e.doc;dirty=tasksChanged=false;
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(sync);}
  const unsub=e.listen(change=>{
    if(generation!==e.generation)playback.clear();
    else if(doc!==e.doc||locks!==e.lockRevision||visibility!==e.visibilityRevision)
      playback.reconcile(locks!==e.lockRevision||visibility!==e.visibilityRevision);
    if(generation!==e.generation||doc!==e.doc&&!change){
      dirty=true;generation=e.generation;controls.clear();hideShelf();panel.hide();
      for(const id of e.doc.order)if(active(id))controls.add(id);
    }else if(change){
      tasksChanged||=change.orderChanged||change.updated.some(id=>isTaskSource(doc.objects[id])||isTaskSource(e.doc.objects[id]));
      for(const id of change.removed)controls.delete(id);
      for(const id of [...change.added,...change.updated]){
        if(active(id))controls.add(id);else controls.delete(id);
      }
    }
    dirty||=locks!==e.lockRevision||visibility!==e.visibilityRevision;
    locks=e.lockRevision;visibility=e.visibilityRevision;doc=e.doc;schedule();
  });
  const resize=new ResizeObserver(()=>{schedule();panel.reveal();});resize.observe(canvas);
  signal.addEventListener("abort",()=>{
    unsub();resize.disconnect();cancelAnimationFrame(frame);hideShelf();host.nativeFaces(new Set());
    for(const node of [layer,panel.root,shelf,message,ghost])node.remove();
  },{once:true});
  sync();return {toggle,playback};
}
