import {screenToWorld,worldToScreen,localToWorld} from "../core/geometry.ts";
import type {Point} from "../core/geometry.ts";
import type {Reference} from "../core/interactions.ts";
import {allocateId} from "../core/id.ts";
import {isComponent,newComponent,presets,type ComponentKind,type Component} from "../features/components.ts";
import {btn,el,kinds,type Host} from "./interaction-ui.ts";
import {componentPanel,type ComponentActions} from "./component-panel.ts";
import {drawFace} from "./component-face.ts";
import {componentGestures} from "./component-gestures.ts";

const icons:Record<ComponentKind,string>={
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
  variable:"M8 3Q5 3 5 7v2l-3 3 3 3v2q0 4 3 4M16 3q3 0 3 4v2l3 3-3 3v2q0 4-3 4M10 10l4 4M14 10l-4 4",
  form:"M5 3h14v18H5zM8 7h8M8 11h8M8 16h4",gantt:"M3 3v18h18M7 6h7v2H7zM10 12h10v2H10zM7 17h5"
};
export function componentSurface(host:Host,actions:ComponentActions){
  const {editor:e,canvas,signal}=host,view=canvas.parentElement!;
  const layer=el("div","","mc-layer"),shelf=el("div","","mc-shelf"),strip=el("div","","mc-strip");
  const message=el("div","","mc-tip"),ghost=el("div","","mc-ghost");
  const opener=document.getElementById("tool-interactions");
  layer.setAttribute("aria-label","画布组件");shelf.id="component-shelf";
  shelf.setAttribute("role","toolbar");shelf.setAttribute("aria-label","插入组件");
  canvas.after(layer);
  view.append(shelf,ghost,message);shelf.hidden=ghost.hidden=message.hidden=true;
  let pending:ComponentKind|undefined;
  const panel=componentPanel(host,actions),arrange=document.getElementById("arrange-menu");
  componentGestures(host,layer,item=>panel.show(item,true));
  function tip(text:string){
    message.replaceChildren(el("span",text),btn("取消",cancel));message.hidden=false;
  }
  function cancel(){
    pending=undefined;
    delete view.dataset.componentPick;
    ghost.hidden=message.hidden=true;
    layer.inert=!host.ready();
    for(const b of strip.querySelectorAll("button"))b.setAttribute("aria-pressed","false");
  }
  function hideShelf(){
    cancel();shelf.hidden=true;more.open=false;opener?.setAttribute("aria-expanded","false");
  }
  function toggle(){
    if(!shelf.hidden){hideShelf();return;}
    panel.hide();shelf.hidden=false;opener?.setAttribute("aria-expanded","true");
    strip.scrollLeft=0;strip.querySelector("button")?.focus({preventScroll:true});
  }
  function arm(kind:ComponentKind,b:HTMLButtonElement){
    cancel();panel.hide();
    pending=kind;view.dataset.componentPick=kind;
    b.setAttribute("aria-pressed","true");
    layer.inert=true;tip("在画布上放置"+kinds[kind]);
    ghost.textContent=presets[kind][0];
  }
  const local=(event:PointerEvent)=>{
    const box=canvas.getBoundingClientRect();
    return {x:event.clientX-box.left,y:event.clientY-box.top};
  };
  const inside=(p:Point)=>p.x>=0&&p.x<canvas.clientWidth&&p.y>=0&&p.y<canvas.clientHeight;
  function preview(p:Point){
    if(!pending)return;
    const [,w,h]=presets[pending],z=e.camera.zoom;
    ghost.hidden=!inside(p);
    Object.assign(ghost.style,{width:w+"px",height:h+"px",transform:"translate("+(p.x-w*z/2)+"px,"+(p.y-h*z/2)+"px) scale("+z+")"});
  }
  function place(p:Point){
    if(!pending||!inside(p)||!host.ready())return;
    const [,w,h]=presets[pending],pos=screenToWorld(p,e.camera);
    const item=newComponent(pending,allocateId("control"),{x:Math.round(pos.x-w/2),y:Math.round(pos.y-h/2)});
    hideShelf();
    if(e.commitEdit({label:"添加"+kinds[item.interaction.kind],patches:[{op:"putObject",value:item}]},e.generation,[item.id])){
      panel.show(item,true);canvas.focus({preventScroll:true});
    }else host.notify("未能放置组件",true);
  }
  for(const k of Object.keys(presets) as ComponentKind[]){
    const b=btn("",()=>arm(k,b));
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",icons[k]);
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.append(path);
    b.append(svg,el("span",kinds[k]));b.dataset.component=k;b.title=kinds[k];b.setAttribute("aria-pressed","false");
    if(["text","task","form"].includes(k))b.className="mc-divider";
    strip.append(b);
    let drag:{id:number;at:Point;live:boolean}|undefined;
    b.onpointerdown=event=>{
      if(event.button||event.pointerType==="touch")return;
      drag={id:event.pointerId,at:local(event),live:false};b.setPointerCapture(event.pointerId);
    };
    b.onpointermove=event=>{
      if(drag?.id!==event.pointerId)return;
      const p=local(event);
      if(!drag.live&&Math.hypot(p.x-drag.at.x,p.y-drag.at.y)>6){drag.live=true;arm(k,b);}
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
    menu.replaceChildren(btn("编程对象",run(actions.objects)),btn("组件列表",run(actions.list)),btn("表格绑定",run(actions.table)),btn("任务甘特图",run(actions.gantt)),
      actions.authorized()?btn("撤销脚本授权",run(actions.revoke)):btn("审核自动脚本",run(actions.authorize)));
  }
  more.ontoggle=populate;
  function scroll(direction:number){
    const b=btn(direction===1?"›":"‹",()=>strip.scrollBy({left:direction*strip.clientWidth*.65,behavior:"smooth"}),"mc-arrow");
    b.setAttribute("aria-label",direction===1?"更多组件":"前面的组件");return b;
  }
  shelf.append(scroll(-1),strip,scroll(1),more,btn("×",hideShelf,"mc-close"));
  strip.onwheel=ev=>{if(ev.deltaY&&!ev.ctrlKey){strip.scrollLeft+=ev.deltaY;ev.preventDefault();}};
  const opts={capture:true,signal};
  window.addEventListener("keydown",event=>{
    if(event.isComposing||event.keyCode===229||document.querySelector("dialog[open]"))return;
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
    if(shelf.contains(target)||opener?.contains(target)||message.contains(target))return;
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
  const cells=new Map<string,{node:HTMLElement;item:Component}>();
  let generation=e.generation,doc=e.doc,frame=0,dirty=true,locks=e.lockRevision,visibility=e.visibilityRevision;
  // Compare against the last painted frame so a burst of edits never loses a dependency.
  let painted=e.doc;
  function sourceChanged({interaction:c}:Component){
    if(painted===e.doc)return false;
    const changed=({id}:Reference)=>painted.objects[id]!==e.doc.objects[id];
    return !!(c.target&&changed(c.target)||c.aliases&&Object.values(c.aliases).some(changed));
  }
  const controls=new Set(doc.order.filter(id=>isComponent(doc.objects[id])));
  let moving:typeof e.dragTranslation,movers=new Set<string>();
  function sync(){
    frame=0;
    layer.inert=!!pending||!host.ready();
    // Follow the drag in DOM without materializing the large-selection preview.
    const drag=e.dragTranslation;
    if(drag?.plan!==moving?.plan)movers=new Set(drag?.plan.movers.map(item=>item.id));
    moving=drag;
    const camera=e.camera,z=camera.zoom,w=canvas.clientWidth,h=canvas.clientHeight;
    const keep=new Set<string>(),faces=new Set<string>();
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
      keep.add(id);
      faces.add(id);
      let cell=cells.get(id);
      if(!cell){
        const node=el("div","","mc-widget");
        node.dataset.id=id;
        layer.append(node);cell={node,item};cells.set(id,cell);
      }
      const node=cell.node;
      if(!node.childElementCount||item!==cell.item||dirty||sourceChanged(item)&&!node.querySelector("textarea:focus,input[type=text]:focus")){
        const edit=()=>{if(!e.isLocked(id)){e.select(id);panel.show(item,true);}};
        drawFace(node,item,host,actions,edit);cell.item=item;
      }
      node.classList.toggle("selected",e.selectedIds.includes(id));
      Object.assign(node.style,{width:width+"px",height:height+"px",transform:"translate("+at.x+"px,"+at.y+"px) rotate("+rotation+"rad) scale("+z+")"});
    }
    for(const [id,{node}] of cells)if(!keep.has(id)){node.remove();cells.delete(id);}
    host.nativeFaces(faces);
    if(!pending&&!e.busy&&shelf.hidden&&arrange?.hidden!==false)panel.sync();
    painted=e.doc;dirty=false;
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(sync);}
  const unsub=e.listen(change=>{
    if(generation!==e.generation||doc!==e.doc&&!change){
      dirty=true;generation=e.generation;controls.clear();hideShelf();panel.hide();
      for(const id of e.doc.order)if(isComponent(e.doc.objects[id]))controls.add(id);
    }else if(change){
      for(const id of change.removed)controls.delete(id);
      for(const id of [...change.added,...change.updated]){
        if(isComponent(e.doc.objects[id]))controls.add(id);else controls.delete(id);
      }
    }
    dirty||=locks!==e.lockRevision||visibility!==e.visibilityRevision;
    locks=e.lockRevision;visibility=e.visibilityRevision;doc=e.doc;schedule();
  });
  const resize=new ResizeObserver(schedule);resize.observe(canvas);
  signal.addEventListener("abort",()=>{
    unsub();resize.disconnect();cancelAnimationFrame(frame);
    for(const node of [layer,panel.root,shelf,message,ghost])node.remove();
  },{once:true});
  sync();return {toggle};
}
