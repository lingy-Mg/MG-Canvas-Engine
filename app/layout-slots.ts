import {hidePopup,openPopover,popupAttribute} from "./popovers.ts";
import {language,tr} from "./i18n.ts";
import {dockDisplay} from "./dock-style.ts";
import {foldedDockItems} from "./dock-overflow.ts";
import {desktopItems,zoneIds,type DesktopLayout,type LayoutItem,type ZoneId} from "./desktop-layout.ts";

// Leave room for the menu itself. Settings participates in the saved order but
// is reserved first, even when it was placed behind the overflow boundary.
export function visibleItems(widths:readonly number[],limit:number,settings:number,more:number){
  if(widths.reduce((a,b)=>a+b,0)<=limit)return widths.length;
  let free=limit-more-(widths[settings]??0);
  for(let i=0;i<widths.length;i++){
    if(i!==settings)free-=widths[i];
    if(free<0)return i;
  }
  return widths.length;
}

const selectors:Record<string,string>={
  home:"#desktop-start",file:"#desktop-file",edit:"[data-desktop-menu=edit]",arrange:"[data-desktop-menu=arrange]",
  export:"#desktop-export",
  filename:".desktop-name-anchor",status:".desktop-save-state",share:"#desktop-share",zen:"#zen-mode",
  fullscreen:"#fullscreen",settings:"#desktop-settings-open",properties:".canvas-panel-toggle",
  undo:'#desktop-history [data-workbench-command="undo"]',redo:'#desktop-history [data-workbench-command="redo"]',
  announcement:"#desktop-announcement-toggle",theme:"#desktop-theme-toggle",customize:"#customize-dock",
  "tool-table":".table-tool-group",
};
function commandButton(item:LayoutItem){
  const button=document.createElement("button");
  button.type="button";button.className="workspace-command layout-shortcut";
  button.dataset.layoutCommand=item.id.slice(4);
  const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.classList.add("ui-icon");
  const use=document.createElementNS(ns,"use"),name="glyph-"+item.icon;
  use.setAttribute("href","#"+(document.getElementById(name)?name:"layers"));svg.append(use);
  const text=document.createElement("span");text.textContent=item.label;
  button.append(svg,text);
  return button;
}

function placePopup(panel:HTMLElement,trigger:HTMLElement){
  const r=trigger.getBoundingClientRect(),up=r.top>innerHeight/2;
  const space=(up?r.top:innerHeight-r.bottom)-14;
  panel.style.maxHeight=Math.max(80,space)+"px";
  panel.style.top=up?"auto":r.bottom+6+"px";
  panel.style.bottom=up?innerHeight-r.top+6+"px":"auto";
  panel.style.left=Math.max(6,Math.min(innerWidth-panel.offsetWidth-6,r.left+r.width/2-panel.offsetWidth/2))+"px";
}

function slot(key:ZoneId){
  const el=document.createElement("div"),menu=document.createElement("div"),more=document.createElement("button");
  el.dataset.layoutZone=key;el.id="layout-"+key;
  el.setAttribute("role","group");
  const zh=language()!=="en",names=zh?["菜单栏左侧","菜单栏右侧","左上角","右上角","左下角","右下角","居中工具栏"]:
    ["Menu left","Menu right","Top left","Top right","Bottom left","Bottom right","Center toolbar"];
  el.setAttribute("aria-label",names[zoneIds.indexOf(key)]);
  more.type="button";more.className="workspace-command layout-more";more.textContent="•••";
  more.title=tr("更多");more.setAttribute("aria-label",more.title);
  more.setAttribute("aria-expanded","false");more.setAttribute("aria-controls",el.id+"-more");
  menu.id=el.id+"-more";menu.className="layout-overflow";menu.setAttribute(popupAttribute,"auto");
  menu.setAttribute("role","group");menu.setAttribute("aria-label",more.title);
  more.setAttribute("popovertarget",menu.id);
  const enabled=()=>Array.from(menu.querySelectorAll<HTMLElement>("button:enabled,summary")).filter(b=>b.getClientRects().length);
  menu.addEventListener("toggle",()=>{
    const open=menu.matches(openPopover);
    more.setAttribute("aria-expanded",String(open));
    if(open){placePopup(menu,more);enabled()[0]?.focus({preventScroll:true});}
    else for(const details of menu.querySelectorAll("details"))details.open=false;
  });
  menu.addEventListener("beforetoggle",event=>{
    if((event as ToggleEvent).newState==="open")queueMicrotask(()=>{if(menu.matches(openPopover))placePopup(menu,more);});
  });
  menu.addEventListener("keydown",e=>{
    if(e.defaultPrevented||e.isComposing)return;
    if(e.key==="Escape"){
      e.preventDefault();hidePopup(menu);more.focus({preventScroll:true});return;
    }
    if(!["ArrowDown","ArrowUp","Home","End"].includes(e.key))return;
    e.preventDefault();
    const list=enabled(),at=list.indexOf(document.activeElement as HTMLElement);
    const i=e.key==="End"?-1:e.key==="Home"?0:e.key==="ArrowDown"?at+1:at-1;
    list.at(i%list.length)?.focus({preventScroll:true});
  });
  menu.addEventListener("click",event=>{
    if(!(event.target instanceof Element)||!event.target.closest("button")||event.target.closest(".desktop-name-anchor"))return;
    // React's delegated handler still needs the visible trigger for its anchor.
    queueMicrotask(()=>{hidePopup(menu);});
  });
  el.append(more,menu);
  return {el,menu,more,key,nodes:[] as HTMLElement[]};
}
type Slot=ReturnType<typeof slot>;

export function createLayoutSlots(workspace:HTMLElement,signal:AbortSignal,changed:()=>void,run:(id:string,event:Event)=>void){
  const viewport=workspace.querySelector<HTMLElement>("#viewport")!;
  const bar=workspace.querySelector<HTMLElement>(".desktop-toolbar")!;
  const moreMenu=bar.querySelector<HTMLElement>("#desktop-more-menu");
  const moreButton=bar.querySelector<HTMLElement>("#desktop-more");
  const drag=bar.querySelector<HTMLElement>(".desktop-toolbar-project")!;
  const toolbox=workspace.querySelector<HTMLElement>("#table-options")!;
  const hidden=document.createElement("div");hidden.hidden=true;hidden.className="layout-storage";
  const slots=Object.fromEntries(zoneIds.map(id=>[id,slot(id)])) as Record<ZoneId,Slot>;
  const all=zoneIds.map(k=>slots[k]),{menuLeft,menuRight,topLeft,topRight,bottomLeft,bottomRight,center}=slots;
  const nodes=new Map<string,HTMLElement>(),origins=new Map<HTMLElement,Comment>();
  const shortcuts=new Map<string,HTMLButtonElement>();
  // React continues to own the stable controls (and their subscriptions). Move
  // only their outer hosts. In particular the editable filename and conditional
  // properties button can replace their own children without losing their slot.
  function captureRows(){
    // The default rail can exchange buttons with More between projections.
    for(const {id} of desktopItems()){
      if(id.startsWith("cmd:"))continue;
      const node=workspace.querySelector<HTMLElement>(selectors[id]??"#"+id);
      if(!node)continue;
      nodes.set(id,node);
      const marker=document.createComment(id);
      node.before(marker);origins.set(node,marker);
    }
  }
  const control=(id:string)=>nodes.get(id);
  let active:DesktopLayout|undefined;
  let editing=false,frame=0,lastWidth=0,lastHeight=0;
  const on=(node:EventTarget,type:string,handler:EventListener,capture=false)=>node.addEventListener(type,handler,{capture,signal});
  const announcement=workspace.querySelector<HTMLElement>("#desktop-announcement");
  function placeAnnouncement(){
    if(!active||!announcement?.matches(openPopover))return;
    const button=control("announcement")!;
    // Overflow closes when the command runs. Its launcher stays in the row.
    const more=button.closest(".layout-overflow")?.parentElement?.querySelector<HTMLElement>(".layout-more");
    placePopup(announcement,more??button);
  }
  if(announcement)on(announcement,"toggle",placeAnnouncement);
  on(workspace,"toggle",event=>{
    const el=event.target;
    if(!active||!(el instanceof HTMLDetailsElement)||!el.open||!el.dataset.desktopMenu)return;
    const popup=el.querySelector<HTMLElement>(".header-popover")!;
    queueMicrotask(()=>{if(el.open)placePopup(popup,el.querySelector("summary")!);});
  },true);
  const submenus=()=>workspace.querySelectorAll<HTMLDetailsElement>("details[data-desktop-menu]");
  function dismiss(){
    hidePopup(announcement);hidePopup(toolbox);hidePopup(moreMenu);
    for(const {menu} of all)hidePopup(menu);
    for(const detail of submenus())detail.open=false;
  }
  function restore(){
    if(!active)return;
    active=undefined;dismiss();
    for(const [node,placeholder] of origins){
      placeholder.replaceWith(node);
      delete node.dataset.layoutId;
      delete node.dataset.layoutLabel;
    }
    origins.clear();
    control("status")?.toggleAttribute("data-tauri-drag-region",drag.hasAttribute("data-tauri-drag-region"));
    announcement?.removeAttribute("style");
    for(const detail of submenus())detail.querySelector<HTMLElement>(".header-popover")?.removeAttribute("style");
    for(const {el,menu} of all){el.remove();menu.replaceChildren();}
    hidden.remove();
    shortcuts.clear();
    delete workspace.dataset.layoutActive;
    delete workspace.dataset.layoutLabels;
    delete workspace.dataset.layoutKeys;
    delete workspace.dataset.layoutEdge;
    delete workspace.dataset.layoutEditing;
    for(const name of ["--layout-upper","--layout-lower"])viewport.style.removeProperty(name);
    changed();
  }
  function flow(){
    if(frame)cancelAnimationFrame(frame);
    frame=0;
    if(!active||workspace.hasAttribute("data-zen"))return;
    const {labels,keys}=dockDisplay(active,workspace.dataset.dockStyle==="classic"?"classic":"icons");
    workspace.dataset.layoutLabels=String(labels);
    workspace.dataset.layoutKeys=String(keys);
    const focused=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const wasMore=all.find(s=>s.more===focused);
    const saved=focused?.closest<HTMLElement>("[data-layout-id]");
    function restoreRows(){
      // Widths are read in one batch after restoring the full rows. No resize
      // observer runs per button and neither drawing nor panning calls this path.
      for(const s of all){
        hidePopup(s.menu);
        s.more.hidden=false;
        // Overflow can leave holes anywhere in the saved order. Restore from
        // the end so visible controls (including the focused one) stay put.
        let before:HTMLElement=s.more;
        for(let i=s.nodes.length-1;i>=0;i--){
          const node=s.nodes[i];
          if(node.nextElementSibling!==before)s.el.insertBefore(node,before);
          before=node;
        }
      }
    }
    restoreRows();
    const view=viewport.getBoundingClientRect(),toolbar=bar.getBoundingClientRect();
    lastWidth=view.width;lastHeight=view.height;
    const panel=getComputedStyle(viewport);
    let left=parseFloat(panel.getPropertyValue("--layout-panel-left"))||0,right=parseFloat(panel.getPropertyValue("--layout-panel-right"))||0;
    // During customization, panel handles sit below the targets. Keep the
    // drop positions stable as the user changes a panel's side.
    if(editing||view.width-left-right<238)left=right=0;
    const width=Math.max(1,view.width-left-right-20);
    const caption=bar.querySelector<HTMLElement>(".desktop-window-controls")?.offsetWidth??0;
    const headerWidth=Math.max(1,toolbar.width-caption-(moreButton?.offsetWidth||0)-52);
    const measurements=new Map(all.map(s=>{
      const sizes=s.nodes.map(n=>n.offsetWidth+2),heights=s.nodes.map(n=>n.offsetHeight);
      const more=s.more.offsetWidth+2;
      const desired=sizes.reduce((v,w)=>v+w,0);
      return [s,{sizes,heights,more,moreHeight:s.more.offsetHeight,height:s.el.offsetHeight,
        desired:editing?Math.max(desired,66):desired}];
    }));
    const wanted=(s:Slot)=>measurements.get(s)!.desired;
    const limits=new Map<Slot,number>();
    function pair(a:Slot,b:Slot,total:number){
      const half=total/2;
      limits.set(a,Math.max(half,total-wanted(b)));
      limits.set(b,Math.max(half,total-wanted(a)));
    }
    pair(menuLeft,menuRight,headerWidth);
    pair(topLeft,topRight,width-32);
    pair(bottomLeft,bottomRight,width-32);
    const top=workspace.dataset.layoutEdge==="top";
    if(editing){
      // Leave room for the opposite center target and its two gutters.
      const cornerWidth=(width-104-24)/2-10;
      for(const s of top?[bottomLeft,bottomRight]:[topLeft,topRight])limits.set(s,cornerWidth);
    }
    const side=Math.max(...(top?[topLeft,topRight]:[bottomLeft,bottomRight]).map(wanted));
    const available=width-2*(side?side+18:0);
    const split=!!side&&!!wanted(center)&&available<Math.min(330,wanted(center)+12);
    limits.set(center,Math.max(80,(split?width:available)-10));
    function placeOverflow(){
      let fallback:HTMLElement|undefined;
      for(const s of all){
        const {el,menu,more,nodes}=s,limit=limits.get(s)!;
        const row=measurements.get(s)!,settings=nodes.indexOf(control("settings")!);
        const folded=!editing&&s===center&&!top?
          foldedDockItems(nodes.map((node,i)=>({id:node.dataset.layoutId!,width:row.sizes[i]})),limit,row.more):undefined;
        const count=editing||folded?nodes.length:visibleItems(row.sizes,limit,settings,row.more);
        let visibleHeight=0;
        for(const [i,node] of nodes.entries()){
          if(folded?folded.has(node.dataset.layoutId!):i>=count&&i!==settings){
            if(saved===node)fallback=more;
            menu.append(node);
          }else visibleHeight=Math.max(visibleHeight,row.heights[i]);
        }
        more.hidden=!menu.childElementCount;
        // Reuse the measured height of the frame and the remaining children.
        // Reading the row after moving overflow items would force a second layout.
        if(nodes.length&&!editing){
          const frameHeight=row.height-Math.max(row.moreHeight,...row.heights);
          row.height=frameHeight+Math.max(more.hidden?0:row.moreHeight,visibleHeight);
        }
        el.style.maxWidth=Math.max(42,Math.floor(limit)+(s===menuLeft||s===menuRight?0:10))+"px";
        el.hidden=!editing&&!nodes.length;
        if(wasMore===s&&more.hidden)fallback=el.querySelector<HTMLElement>("button:enabled,summary")??undefined;
      }
      return fallback;
    }
    const fallback=placeOverflow();
    function alignRows(){
      const height=(s:Slot)=>measurements.get(s)!.height;
      const upper=Math.max(height(topLeft),height(topRight)),lower=Math.max(height(bottomLeft),height(bottomRight));
      const gap=split?(top?upper:lower)+8:0;
      const h=height(center)+gap;
      for(const s of [topLeft,bottomLeft])s.el.style.left=left+10+"px";
      for(const s of [topRight,bottomRight])s.el.style.right=right+10+"px";
      center.el.style.left=left+10+"px";
      center.el.style.right=right+10+"px";
      center.el.style.setProperty("--slot-offset",gap+"px");
      viewport.style.setProperty("--layout-upper",Math.max(top?h:0,upper)+"px");
      viewport.style.setProperty("--layout-lower",Math.max(top?0:h,lower)+"px");
    }
    alignRows();
    placeAnnouncement();
    if(fallback)fallback.focus({preventScroll:true});
    else if(saved&&focused&&focused.getClientRects().length&&!focused.matches(":focus"))focused.focus({preventScroll:true});
  }
  function schedule(){
    if(active&&!frame)frame=requestAnimationFrame(flow);
  }
  function project(layout:DesktopLayout,edit:boolean){
    const offsets=editing&&edit?all.map(s=>s.el.scrollLeft):undefined;
    editing=edit;
    dismiss();
    if(!active){
      captureRows();
      drag.before(menuLeft.el);drag.after(menuRight.el);
      viewport.append(topLeft.el,topRight.el,bottomLeft.el,bottomRight.el,center.el);
      workspace.append(hidden);
    }
    workspace.dataset.layoutActive="";
    control("status")?.removeAttribute("data-tauri-drag-region");
    workspace.toggleAttribute("data-layout-editing",edit);
    active=layout;
    workspace.dataset.layoutEdge=layout.edge;
    center.el.dataset.layoutEdge=layout.edge;
    for(const s of [topLeft,topRight,bottomLeft,bottomRight,center]){
      const isTop=s===topLeft||s===topRight||s===center&&layout.edge==="top";
      s.el.toggleAttribute("data-canvas-top",isTop);
      s.el.toggleAttribute("data-canvas-bottom",!isTop);
    }
    const items=new Map(desktopItems().map(item=>[item.id,item]));
    const used=new Set<string>();
    shortcuts.clear();
    const box=layout.toolbox.filter(id=>!layout.hidden.includes(id));
    function take(id:string){
      const item=items.get(id);
      if(!item||used.has(id)||layout.hidden.includes(id)&&id!=="settings")return;
      let node=control(id);
      if(id.startsWith("cmd:")){
        if(!node){
          node=commandButton(item);nodes.set(id,node);
          node.addEventListener("click",e=>run(id.slice(4),e),{signal});
        }
        const button=node as HTMLButtonElement;shortcuts.set(id.slice(4),button);
        button.setAttribute("aria-label",item.label);button.title=item.label;button.querySelector("span")!.textContent=item.label;
      }
      if(!node)return;
      used.add(id);node.dataset.layoutLabel=item.label;
      return node;
    }
    for(const id of box){
      const node=take(id);
      if(!node)continue;
      delete node.dataset.layoutId;
      toolbox.append(node);
    }
    if(moreMenu)for(const id of layout.more??[]){
      const node=take(id);
      if(!node)continue;
      node.dataset.layoutId=id;
      moreMenu.append(node);
    }
    for(const s of all){
      s.nodes=[];
      for(const id of layout.zones[s.key]){
        const node=take(id);
        if(!node)continue;
        node.dataset.layoutId=id;
        s.nodes.push(node);
        s.el.insertBefore(node,s.more);
      }
      s.el.hidden=!s.nodes.length&&!edit;
    }
    for(const [id,node] of nodes)if(!used.has(id)){
      delete node.dataset.layoutId;
      hidden.append(node);
    }
    flow();
    offsets?.forEach((offset,i)=>{if(offset)all[i].el.scrollLeft=offset;});
    changed();
  }
  const observer=new ResizeObserver(([{contentRect}])=>{
    if(lastWidth!==contentRect.width||lastHeight!==contentRect.height)schedule();
  });
  observer.observe(viewport);
  on(workspace,"desktop-panels-change",schedule);
  on(window,"resize",schedule);
  signal.addEventListener("abort",()=>{
    if(frame)cancelAnimationFrame(frame);observer.disconnect();restore();
    for(const marker of origins.values())marker.remove();
  },{once:true});
  return {project,restore,shortcuts,schedule,get viewportSize(){return {width:Math.round(lastWidth),height:Math.round(lastHeight)};}};
}
