import {language,optionLabel,subscribeLanguage,tr} from "./i18n.ts";
import {screenToWorld,worldToScreen,localToWorld} from "../core/geometry.ts";
import {componentPlayback} from "./component-playback.ts";
import {motionScroll} from "./motion-preference.ts";
import {widgetClip,widgetClips} from "./wireframe-clip.ts";
import {observeViewportVisibility} from "./viewport-lifecycle.ts";
import type {Point} from "../core/geometry.ts";
import type {Reference} from "../core/interactions.ts";
import {allocateId} from "../core/id.ts";
import {fromLibrary,type LibraryItem} from "../features/component-library.ts";
import {webSize} from "../features/web-component.ts";
import {prototypeShapes,prototypeCategories} from "../features/prototype-catalog.ts";
import {insertPrototype,type PrototypeShape} from "../features/prototype-shapes.ts";
import {placementBox} from "../features/placement.ts";
import {prototypeGlyph} from "./prototype-glyph.ts";
import {insertWireframe,wireframes,type Wireframe} from "../features/wireframes.ts";
import {isTodo} from "../features/todo.ts";
import {families,matchFamily,componentName,type Family} from "../features/component-catalog.ts";
import {controlGlyph,panelGlyph,panelSearch} from "./component-glyphs.ts";
import {isComponent,type Component} from "../features/components.ts";
import {btn,el,input,type Host} from "./interaction-ui.ts";
import {canvasDropTarget} from "./component-catalog-ui.ts";
import {openComponents,dismissShelf} from "./component-drawer.ts";
import {openAppTemplates} from "./my-components.ts";
import {openLibrary} from "./code-library.ts";
import {componentPanel,type ComponentActions} from "./component-panel.ts";
import {drawFace} from "./component-face.ts";
import {componentGestures} from "./component-gestures.ts";

function setHidden(node:HTMLElement,hidden:boolean){
  if(node.hidden!==hidden)node.hidden=hidden;
}

function findControl(family:Family,needle:string){
  const match=matchFamily(family,needle);
  if(match||language()!=="en")return match;
  if([family.label,family.entry.category].some(key=>optionLabel(key).toLowerCase().includes(needle)))return family.entry;
  for(const mode of family.modes){
    const entry=mode.entries.find(item=>optionLabel(item.label).toLowerCase().includes(needle));
    if(entry)return entry;
  }
}

export function componentSurface(host:Host,actions:ComponentActions){
  const {editor:e,canvas,signal}=host,view=canvas.parentElement!;
  const layer=el("div","","mc-layer"),shelf=el("div","","mc-shelf"),strip=el("div","","mc-strip");
  const plane=el("div","","mc-plane");
  layer.append(plane);
  const message=el("div","","mc-tip"),ghost=el("div","","mc-ghost");
  const openers="#tool-interactions,#phone-interactions";
  layer.setAttribute("aria-label",tr("画布组件"));
  shelf.setAttribute("role","toolbar");shelf.setAttribute("aria-label",tr("插入组件"));
  canvas.after(layer);
  view.append(ghost,message);ghost.hidden=message.hidden=true;
  type Entry=LibraryItem|Wireframe|PrototypeShape|{kind:"web";category:"展示";label:"Web 组件"};
  let pending:Entry|undefined,previewItem:{width:number;height:number}|undefined;
  const enabled=e.programmingEnabled,canAuthor=()=>host.workspaceMode.read()==="pro";
  const active=(id:string)=>enabled&&isComponent(e.doc.objects[id]);
  type Cell={node:HTMLElement;item:Component;width?:number;height?:number;x?:number;y?:number;angle?:number};
  const cells=new Map<string,Cell>();
  const controls=new Set(e.doc.order.filter(active));
  const playback=componentPlayback(host,id=>cells.get(id)?.node,redraw,controls,()=>panel.inspect());
  const faceActions=enabled?{...actions,intercept:playback.intercept,runtime:playback,run}:actions;
  function run(id:string,value?:string,end?:string){
    const before=e.doc;
    actions.run(id,value,end);
    // A second key event can arrive before the next animation frame. Refresh
    // a focused list after a write so that event edits the new value.
    const cell=cells.get(id),item=e.doc.objects[id];
    if(e.doc!==before&&cell&&isComponent(item)&&isTodo(item.interaction)&&cell.node.contains(document.activeElement)){
      cell.item=item;
      redraw(id);
    }
  }
  const panel=componentPanel(host,faceActions),arrange=document.getElementById("arrange-menu");
  function renderComponent(node:HTMLElement,item:Component){
    drawFace(node,item,host,faceActions,()=>{
      if(enabled&&canAuthor()&&!e.isLocked(item.id)){e.select(item.id);panel.show(item,true);}
    });
  }
  function redraw(id:string){
    const cell=cells.get(id),item=e.doc.objects[id];
    if(!cell||!isComponent(item)||cell.item!==item)return;
    renderComponent(cell.node,item);
  }
  componentGestures(host,layer,isComponent,item=>{if(enabled&&canAuthor())panel.show(item,true);});
  function tip(text:string){
    message.replaceChildren(el("span",text),btn(tr("取消"),cancel));message.hidden=false;
  }
  function cancel(){
    pending=undefined;previewItem=undefined;
    delete view.dataset.componentPick;
    ghost.hidden=message.hidden=true;
    layer.inert=!host.ready();
    for(const b of view.querySelectorAll('.mc-strip button[aria-pressed="true"],.mc-control-entry[aria-pressed="true"],.mc-prototype[aria-pressed="true"]'))b.setAttribute("aria-pressed","false");
  }
  const unsubscribeMode=host.workspaceMode.subscribe(()=>{if(!canAuthor()){cancel();panel.hide();}});
  signal.addEventListener("abort",unsubscribeMode,{once:true});
  function hideShelf(){
    cancel();more.open=false;dismissShelf(host);
  }
  function toggle(){openComponents(host);}
  function arm(entry:Entry,b:HTMLElement,drag=false){
    if(!canAuthor())return;
    cancel();host.prepareComponentDrag?.();
    // Keep a covered inspector mounted so a new drag does not shift the shared tabs.
    if(host.componentDock.desktop?.visible("properties")!==false)panel.hide();
    if(entry.kind==="prototype"&&!drag){
      hideShelf();
      host.drawPrototype?.(entry);
      return;
    }
    pending=entry;view.dataset.componentPick=entry.kind;
    previewItem=entry.kind==="web"?webSize:entry.kind==="frame"||entry.kind==="prototype"?entry:fromLibrary(entry,"preview",{x:0,y:0});
    b.setAttribute("aria-pressed","true");
    layer.inert=true;if(shelf.contains(b))tip(tr("在画布上放置")+b.title);
    ghost.classList.toggle("mc-shape-ghost",entry.kind==="prototype");
    if(entry.kind==="prototype"&&entry.mode==="polygon"){
      previewItem={width:8,height:8};
      ghost.replaceChildren(el("span","","mc-first-vertex"));
    }else ghost.replaceChildren(entry.kind==="prototype"?prototypeGlyph(entry):b.title);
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
    const shape=pending.kind==="prototype"?pending:undefined,vertex=shape?.mode==="polygon";
    const scale=vertex?1:z;
    const origin=shape&&!vertex?worldToScreen(placementBox("rectangle",p,e.camera,undefined,e.activeGrid,shape).at,e.camera):
      {x:p.x-w*scale/2,y:p.y-h*scale/2};
    Object.assign(ghost.style,{width:w+"px",height:h+"px",transform:"translate("+origin.x+"px,"+origin.y+"px) scale("+scale+")"});
  }
  function place(p:Point){
    if(!pending||!inside(p))return;
    if(!host.ready()){cancel();return;}
    const {width:w,height:h}=previewItem!,pos=screenToWorld(p,e.camera);
    const at={x:Math.round(pos.x-w/2),y:Math.round(pos.y-h/2)};
    if(pending.kind==="prototype"){
      const entry=pending;
      hideShelf();
      if(entry.mode==="polygon")host.drawPrototype?.(entry,pos);
      else{
        const box=placementBox("rectangle",p,e.camera,undefined,e.activeGrid,entry);
        if(!insertPrototype(e,entry,box))host.notify(tr("未能放置组件"),true);
      }
      canvas.focus({preventScroll:true});return;
    }
    if(pending.kind==="web"){
      hideShelf();host.placeWeb?.(at);canvas.focus({preventScroll:true});return;
    }
    if(pending.kind==="frame"){
      const frame=pending;
      hideShelf();
      if(!insertWireframe(e,frame,at,tr("添加")+optionLabel(frame.label)))host.notify(tr("未能放置组件"),true);
      canvas.focus({preventScroll:true});return;
    }
    const item=fromLibrary(pending,allocateId("control"),at);
    const generation=e.generation,purpose=componentName(item.interaction);
    // New labels describe the purpose even after a switch from stars to hearts.
    const placed=pending.variant==="default"||pending.label!==item.label?item:{...item,label:purpose};
    hideShelf();
    if(e.commitEdit({label:tr("添加")+purpose,patches:[{op:"putObject",value:placed}]},generation,[placed.id])){
      // A placement updates the inspector without stealing the library tab.
      panel.show(placed,!host.componentDock.desktop);canvas.focus({preventScroll:true});
    }else host.notify(tr("未能放置组件"),true);
  }
  const bar=el("div","","mc-filters"),tabs=el("div","","mc-families");
  const search=input("","search",tr("搜索图形、控件或属性")),counter=el("span","","mc-found");
  search.setAttribute("aria-label",tr("搜索图形、控件或属性"));
  counter.setAttribute("role","status");
  type Card={family:{entry:Entry;label:string;common:boolean};entry:Entry;button:HTMLButtonElement;hint:HTMLElement;
    find:(needle:string)=>Entry|undefined};
  const cards:Card[]=[];
  let currentCategory="常用";
  const empty=el("span",tr("没有匹配的图形或控件"),"mc-none");
  function filter(group:string,query=""){
    if(pending)cancel();
    if(!query)search.value="";
    const needle=query.trim().toLowerCase();
    currentCategory=group;
    for(const node of tabs.querySelectorAll("button"))node.setAttribute("aria-pressed",String(!needle&&node.dataset.category===group));
    let count=0;
    for(const card of cards){
      const {button,family,hint}=card;
      const match=needle?card.find(needle):
        (group==="常用"?family.common:family.entry.category===group)?family.entry:undefined;
      setHidden(button,!match);
      if(!match)continue;
      count++;card.entry=match;
      const detail=match!==family.entry?optionLabel(match.label):"";
      if(hint.textContent!==detail)hint.textContent=detail;
      setHidden(hint,!detail);
      const title=optionLabel(family.label)+(detail?" · "+detail:"");
      if(button.title!==title)button.title=title;
    }
    counter.textContent=count+tr(" 项");empty.hidden=!!count;strip.scrollLeft=0;
    updateArrows();
  }
  for(const family of ["常用","原型外框",...prototypeCategories,"输入","选择","日期时间","数值","操作","导航","展示"]){
    const tab=btn(optionLabel(family),()=>filter(family));
    tab.dataset.category=family;tabs.append(tab);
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
  bar.append(tabs,search,counter);
  function buildStrip(){
    for(const entry of wireframes){
      const button=btn("",()=>{arm(entry,button);canvas.focus({preventScroll:true});}),hint=el("small");
      button.dataset.frame=entry.variant;button.setAttribute("aria-pressed","false");
      button.append(panelGlyph(entry.variant),el("span",optionLabel(entry.label)),hint);
      cards.push({family:{entry,label:entry.label,common:false},entry,button,hint,
        find:q=>[entry.label,entry.category,entry.keywords,optionLabel(entry.label),"wireframe"].some(s=>s.toLowerCase().includes(q))?entry:undefined});
      strip.append(button);enableDrag(button,()=>arm(entry,button));
    }
    for(const entry of prototypeShapes){
      const button=btn("",()=>arm(entry,button)),hint=el("small");
      button.dataset.prototype=entry.label;
      button.append(prototypeGlyph(entry),el("span",optionLabel(entry.label)),hint);
      cards.push({family:{entry,label:entry.label,common:false},entry,button,hint,
        find:q=>[entry.label,entry.category,entry.keywords,optionLabel(entry.label),optionLabel(entry.category),"图形 shapes 原型 prototype"]
          .some(s=>s.toLowerCase().includes(q))?entry:undefined});
      strip.append(button);enableDrag(button,()=>arm(entry,button,true));
    }
    for(const family of families){
      const {entry,label}=family,{kind:k,variant}=entry;
      const b=btn("",()=>{arm(card.entry,b);canvas.focus({preventScroll:true});});
      const svg=controlGlyph(k,variant);
      const hint=el("small");
      const card:Card={family,entry,button:b,hint,find:q=>findControl(family,q)};
      b.append(svg,el("span",optionLabel(label)),hint);b.setAttribute("aria-pressed","false");
      if(variant==="default")b.dataset.component=k;
      else b.dataset.preset=k+"."+variant;
      cards.push(card);
      strip.append(b);
      enableDrag(b,()=>arm(card.entry,b));
    }
    if(host.placeWeb){
      const entry:Entry={kind:"web",category:"展示",label:"Web 组件"};
      const button=btn("",()=>{arm(entry,button);canvas.focus({preventScroll:true});}),hint=el("small");
      button.dataset.component="web";button.setAttribute("aria-pressed","false");
      button.append(panelGlyph("web"),el("span",tr("Web 组件")),hint);
      cards.push({family:{entry,label:entry.label,common:true},entry,button,hint,
        find:q=>("web 组件 html iframe 网页 网址 网站 项目 展示 "+tr("Web 组件")).toLowerCase().includes(q)?entry:undefined});
      strip.append(button);enableDrag(button,()=>arm(entry,button));
    }
  }
  function enableDrag(b:HTMLElement,begin:()=>void,drawer?:HTMLElement){
      let drag:{id:number;at:Point;live:boolean}|undefined;
      b.onpointerdown=event=>{
        if(event.button||!event.isPrimary||(!drawer&&event.pointerType==="touch"))return;
        drag={id:event.pointerId,at:local(event),live:false};b.setPointerCapture(event.pointerId);
      };
      b.onpointermove=event=>{
        if(drag?.id!==event.pointerId)return;
        const p=local(event);
        if(!drag.live&&Math.hypot(p.x-drag.at.x,p.y-drag.at.y)>6){drag.live=true;drawer?.classList.add("mc-dragging");begin();}
        if(drag.live)preview(p);
      };
      b.onpointerup=event=>{
        if(drag?.id!==event.pointerId)return;
        if(drag.live){
          const p=local(event),target=document.elementFromPoint(event.clientX,event.clientY);
          drawer?.classList.remove("mc-dragging");
          if(pending&&inside(p)&&canvasDropTarget(canvas,target)){
            place(p);
          }else cancel();
          b.addEventListener("click",ev=>ev.stopImmediatePropagation(),{capture:true,once:true,signal:AbortSignal.timeout(150)});
        }
        drag=undefined;
      };
      b.onpointercancel=b.onlostpointercapture=()=>{
        if(!drag)return;
        drawer?.classList.remove("mc-dragging");drag=undefined;cancel();
      };
  }
  // The quick strip and the sidebar share the same catalog and placement tools.
  if(enabled)host.browseControls=(container,scope)=>{
    if(!cards.length)buildStrip();
    const find=input("","search",tr("搜索图形、控件或属性"));
    const field=panelSearch(find),hint=el("small",tr("拖到画布放置，或点选图形开始绘制"));
    find.setAttribute("aria-label",tr("搜索图形、控件或属性"));
    const result=el("div","","mc-drawer-results"),none=el("p",tr("没有匹配的图形或控件"),"mc-empty-catalog");
    const groups=el("div","","mc-prototype-filters");
    let group="all";
    const filters=[["all",()=>tr("全部")],["shapes",()=>tr("图形")],["controls",()=>tr("交互控件")]] as const;
    for(const [id,label] of filters){
      const tab=btn(label(),()=>{group=id;find.value="";filterLeft();});
      tab.dataset.filter=id;groups.append(tab);
    }
    function tileLabel(label:string){
      if(language()==="en")return optionLabel(label);
      return label==="虚线圆角矩形"?"虚线圆角":label==="实心圆角矩形"?"实心圆角":label==="双向虚线箭头"?"双向虚线":label;
    }
    const sections=new Map<string,HTMLElement>();
    const entries=cards.map(card=>{
      const {family}=card,shape=family.entry.kind==="prototype";
      const graphic=shape||family.entry.kind==="frame";
      let section=sections.get(family.entry.category);
      if(!section){
        section=el("section","","mc-control-category");
        if(shape)section.classList.add("mc-prototype-grid");
        section.append(el("h3",optionLabel(family.entry.category)));
        sections.set(family.entry.category,section);result.append(section);
      }
      let entry=family.entry;
      const b=shape?btn("",()=>arm(entry,b),"mc-prototype"):el("div","","mc-control-entry");
      if(shape)b.dataset.prototype=family.label;
      if(shape)b.setAttribute("aria-label",optionLabel(family.label));
      b.append(card.button.querySelector("svg")!.cloneNode(true),el("span",tileLabel(family.label)));
      b.dataset.family=family.label;b.title=optionLabel(family.label);
      b.setAttribute("aria-pressed","false");
      section.append(b);enableDrag(b,()=>arm(entry,b,true),container.parentElement!);
      return (q:string)=>{
        const match=q?card.find(q):group==="all"||graphic===(group==="shapes")?family.entry:undefined;
        setHidden(b,!match);
        if(!match)return;
        entry=match;
        const title=optionLabel(family.label)+(match!==family.entry?" · "+optionLabel(match.label):"");
        if(b.title!==title)b.title=title;
        return section;
      };
    });
    function filterLeft(){
      if(pending)cancel();
      const query=find.value.trim().toLowerCase(),matches=new Set<HTMLElement>();
      for(const tab of groups.querySelectorAll("button"))tab.setAttribute("aria-pressed",String(!query&&tab.dataset.filter===group));
      for(const filter of entries){
        const section=filter(query);
        if(section)matches.add(section);
      }
      for(const s of sections.values())setHidden(s,!matches.has(s));
      setHidden(none,!!matches.size);
      result.scrollTop=0;
    };
    find.oninput=filterLeft;
    find.onkeydown=event=>{
      if(event.key==="Enter"&&find.value.trim()&&!event.isComposing&&event.keyCode!==229){
        const first=result.querySelector<HTMLButtonElement>(".mc-prototype:not([hidden])");
        if(first){event.preventDefault();first.click();}
      }
    };
    const refresh=subscribeLanguage(()=>{
      find.placeholder=tr("搜索图形、控件或属性");find.setAttribute("aria-label",find.placeholder);
      hint.textContent=tr("拖到画布放置，或点选图形开始绘制");none.textContent=tr("没有匹配的图形或控件");
      filters.forEach(([,label],i)=>groups.children[i].textContent=label());
      for(const [key,section] of sections)section.querySelector("h3")!.textContent=optionLabel(key);
      for(const entry of result.querySelectorAll<HTMLElement>("[data-family]")){
        const label=entry.dataset.family!;
        entry.querySelector("span")!.textContent=tileLabel(label);
        if(entry.dataset.prototype)entry.setAttribute("aria-label",optionLabel(label));
      }
      if(!field.hidden)filterLeft();
    });
    scope.addEventListener("abort",refresh,{once:true});
    none.hidden=true;result.append(none);
    container.append(field,groups,result,hint,shelf);
    filter("常用");
    scope.addEventListener("abort",()=>{
      cancel();more.open=false;more.remove();shelf.remove();
    },{once:true});
    return {menu:more,cancel,layout(left:boolean){
      cancel();more.open=false;
      if(left){
        find.value=search.value;
        filterLeft();
      }else{
        search.value=find.value;
        filter(currentCategory,search.value);
      }
      shelf.hidden=left;field.hidden=groups.hidden=result.hidden=hint.hidden=!left;
    }};
  };
  const more=el("details","","mc-more"),menu=el("div");
  const tools=el("summary");
  tools.title=tr("管理");tools.setAttribute("aria-label",tr("管理"));tools.append(panelGlyph("more"));
  more.append(tools,menu);
  function populate(){
    const run=(fn:()=>void)=>()=>{more.open=false;hideShelf();fn();};
    menu.replaceChildren(btn(tr("应用模板"),run(()=>openAppTemplates(host))),btn(tr("编程对象"),run(actions.objects)),btn(tr("组件列表"),run(actions.list)),btn(tr("共享代码库"),run(()=>openLibrary(host))),btn(tr("表格绑定"),run(actions.table)),
      actions.authorized()?btn(tr("撤销脚本授权"),run(actions.revoke)):btn(tr("审核自动脚本"),run(actions.authorize)));
  }
  more.ontoggle=populate;
  function scroll(direction:number){
    const b=btn(direction===1?"›":"‹",()=>motionScroll(strip,{left:direction*strip.clientWidth*.65}),"mc-arrow");
    b.setAttribute("aria-label",direction===1?tr("更多组件"):tr("前面的组件"));return b;
  }
  const tray=el("div","","mc-tray");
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
  tray.append(prev,strip,next);
  shelf.append(bar,tray);filter("常用");
  const stopLanguage=subscribeLanguage(()=>{
    layer.setAttribute("aria-label",tr("画布组件"));
    shelf.setAttribute("aria-label",tr("插入组件"));
    search.placeholder=tr("搜索图形、控件或属性");search.setAttribute("aria-label",search.placeholder);
    empty.textContent=tr("没有匹配的图形或控件");
    tools.title=tr("管理");tools.setAttribute("aria-label",tools.title);
    prev.setAttribute("aria-label",tr("前面的组件"));next.setAttribute("aria-label",tr("更多组件"));
    for(const tab of tabs.querySelectorAll("button"))tab.textContent=optionLabel(tab.dataset.category!);
    for(const card of cards)card.button.querySelector("span")!.textContent=optionLabel(card.family.label);
    filter(currentCategory,search.value);
    panel.refreshLabels();
  });
  signal.addEventListener("abort",stopLanguage,{once:true});
  strip.onwheel=ev=>{if(ev.deltaY&&!ev.ctrlKey){strip.scrollLeft+=ev.deltaY;ev.preventDefault();}};
  const opts={capture:true,signal};
  window.addEventListener("keydown",event=>{
    if(event.isComposing||event.keyCode===229||document.querySelector("dialog[open]"))return;
    if(event.key==="Escape"&&event.target===search&&search.value){
      event.preventDefault();event.stopImmediatePropagation();filter(currentCategory);return;
    }
    if(event.key==="Escape"&&pending){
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
    if(target.closest(".mc-drawer")){
      if(pending)cancel();
      return;
    }
    if(target.closest(openers)||message.contains(target))return;
    if(target!==canvas||!pending){
      if(target.closest(".mc-face")&&!target.closest(".mc-widget.selected"))panel.hide();
      return;
    }
    event.stopImmediatePropagation();event.preventDefault();
    if(event.button!==0||!event.isPrimary){cancel();return;}
    place(local(event));
  },opts);
  canvas.addEventListener("pointermove",ev=>{if(pending)preview(local(ev));},{signal});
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
  let painted=e.doc;
  function sourceChanged({interaction:c}:Component){
    if(painted===e.doc)return false;
    const changed=({id}:Reference)=>painted.objects[id]!==e.doc.objects[id];
    return !!(c.target&&changed(c.target)||c.aliases&&Object.values(c.aliases).some(changed));
  }
  let moving:typeof e.dragTranslation,movers=new Set<string>();
  let base:Point={x:0,y:0};
  let near:{left:number;right:number;top:number;bottom:number;ids:string[]}|undefined;
  let selection:readonly string[]=[],selected:Set<string>|undefined;
  // Retain a margin around the viewport for ordinary pan/zoom. Membership,
  // rotations, scope and the exact screen edges are still checked in sync.
  function candidates(width:number,height:number){
    if(controls.size<=192||e.preview||moving)return controls;
    const a=screenToWorld({x:0,y:0},e.camera),b=screenToWorld({x:width,y:height},e.camera);
    if(near&&a.x>=near.left&&a.y>=near.top&&b.x<=near.right&&b.y<=near.bottom)return near.ids;
    const dx=(b.x-a.x)/2,dy=(b.y-a.y)/2;
    const left=a.x-dx,right=b.x+dx,top=a.y-dy,bottom=b.y+dy,ids:string[]=[];
    for(const id of controls){
      const item=e.doc.objects[id];
      if(!isComponent(item))continue;
      const {at,width:w,height:h,rotation}=item;
      if(rotation||at.x<=right&&at.y<=bottom&&at.x+w>=left&&at.y+h>=top)ids.push(id);
    }
    near={left,right,top,bottom,ids};
    return ids;
  }
  function sync(){
    frame=0;
    const inert=!!pending||!host.ready();
    if(layer.inert!==inert)layer.inert=inert;
    // Follow the drag in DOM without materializing the large-selection preview.
    const drag=e.dragTranslation;
    if(drag?.plan!==moving?.plan)movers=new Set(drag?.plan.movers.map(item=>item.id));
    moving=drag;
    const camera=e.camera,z=camera.zoom;
    const faces=new Set<string>();
    // Keep actual faces in a fit-to-window overview of a form or style sheet.
    // A dense dashboard still switches to the lighter canvas pass before zooming out.
    const showFaces=controls.size&&(z>=.35||(z>=.15&&controls.size<=192));
    const w=showFaces?canvas.clientWidth:0,h=showFaces?canvas.clientHeight:0;
    if(selection!==e.selectedIds){
      selection=e.selectedIds;
      selected=selection.length>32?new Set(selection):undefined;
    }
    // The layer clips in screen pixels. Move its contents as one unit, keeping
    // widget coordinates close to zero even on boards far from the origin.
    function placePlane(){
      let p=worldToScreen(base,camera);
      if(!cells.size||Math.abs(p.x)>4096||Math.abs(p.y)>4096){
        base=screenToWorld({x:0,y:0},camera);
        p=worldToScreen(base,camera);
      }
      plane.style.transform="translate("+p.x+"px,"+p.y+"px) scale("+z+")";
    }
    if(showFaces)placePlane();
    const clips=showFaces?widgetClips(e):undefined;
    function syncFace(id:string){
      const item=e.doc.objects[id];
      if(!isComponent(item)||!e.isInEditingScope(id)||e.isHidden(id)||host.covered(id))return;
      const preview=drag?undefined:e.preview?.objects.get(id);
      const box=isComponent(preview)?preview:item;
      const {width,height,rotation}=box,origin=rotation?localToWorld({x:0,y:0},box):box.at;
      const point=drag&&movers.has(id)?{x:origin.x+drag.delta.x,y:origin.y+drag.delta.y}:origin;
      const at=worldToScreen(point,camera);
      const radius=rotation?Math.hypot(width,height)*z:0;
      if(at.x-radius>w||at.y-radius>h||at.x+width*z+radius<0||at.y+height*z+radius<0)return;
      faces.add(id);
      function updateCell(item:Component){
        let cell=cells.get(id);
        if(!cell){
          const node=el("div","","mc-widget");
          node.dataset.id=id;
          plane.append(node);cell={node,item};cells.set(id,cell);
        }
        const node=cell.node;
        if(!node.childElementCount||item!==cell.item||dirty||sourceChanged(item)&&!node.querySelector("textarea:focus,input:focus:not([type=checkbox],[type=radio],[type=range],[role=combobox])")){
          renderComponent(node,item);cell.item=item;
        }
        node.classList.toggle("selected",selected?.has(id)??selection.includes(id));
        const clip=clips?.get(id);
        if(clip||node.style.clipPath)node.style.clipPath=clip?widgetClip(clip,point,rotation):"";
        if(cell.width!==width){node.style.width=width+"px";cell.width=width;}
        if(cell.height!==height){node.style.height=height+"px";cell.height=height;}
        const x=point.x-base.x,y=point.y-base.y;
        if(cell.x!==x||cell.y!==y||cell.angle!==rotation){
          node.style.transform="translate("+x+"px,"+y+"px) rotate("+rotation+"rad)";
          cell.x=x;cell.y=y;cell.angle=rotation;
        }
      }
      updateCell(item);
    }
    if(showFaces)for(const id of candidates(w,h))syncFace(id);
    for(const [id,{node}] of cells)if(!faces.has(id)){node.remove();cells.delete(id);}
    host.nativeFaces(faces);
    if(enabled)playback.syncControls();
    if(enabled&&canAuthor()&&!pending&&!e.busy&&!view.querySelector("#component-shelf")&&arrange?.hidden!==false)panel.sync();
    painted=e.doc;dirty=false;
  }
  let suspended=false;
  function schedule(){
    if(frame||suspended||signal.aborted)return;
    // Opening a library or the program editor need not put any controls on
    // the board. Once the last face has been removed, stop following pans.
    if(!controls.size&&!cells.size&&!dirty&&panel.root.hidden){painted=e.doc;return;}
    frame=requestAnimationFrame(sync);
  }
  const unsub=e.listen(change=>{
    if(doc!==e.doc||generation!==e.generation)near=undefined;
    if(generation!==e.generation)playback.clear();
    else if(doc!==e.doc||locks!==e.lockRevision||visibility!==e.visibilityRevision)
      playback.reconcile(locks!==e.lockRevision||visibility!==e.visibilityRevision);
    if(generation!==e.generation||doc!==e.doc&&!change){
      dirty=true;generation=e.generation;controls.clear();cancel();panel.hide();
      for(const id of e.doc.order)if(active(id))controls.add(id);
    }else if(change){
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
    unsub();resize.disconnect();cancelAnimationFrame(frame);cancel();host.nativeFaces(new Set());
    for(const node of [layer,panel.root,shelf,message,ghost])node.remove();
  },{once:true});
  observeViewportVisibility(hidden=>{
    suspended=hidden;
    if(hidden){cancelAnimationFrame(frame);frame=0;}
    else sync();
  },signal);
  return {toggle,playback,face:(id:string)=>cells.get(id)?.node};
}
