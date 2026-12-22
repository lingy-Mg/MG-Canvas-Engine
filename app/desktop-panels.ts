import {subscribeLanguage,tr} from "./i18n.ts";
import type {DesktopLayout} from "./desktop-layout.ts";

type Side="left"|"right";
type Kind="components"|"properties";
export type DesktopPanels=DesktopLayout["panels"];
const kinds=["components","properties"] as const;
const sides=["left","right"] as const;

/** Fold a pair into a single tab strip without changing either saved side. */
export function panelPlacement(layout:DesktopPanels,components:boolean,properties:boolean,active:Kind,compact:boolean){
  const joined=components&&properties&&(compact||layout.components===layout.properties);
  return {
    joined,
    components:components&&(!joined||active==="components")?layout.components:undefined,
    properties:properties&&(!joined||active==="properties")?(joined?layout.components:layout.properties):undefined,
  };
}

export function panelInsets(width:number,left:number,right:number){
  // On very small windows the panel floats. Fitting to a sliver would make a board unreadable.
  return width-left-right<180?{left:0,right:0}:{left,right};
}

const sessions=new WeakMap<HTMLElement,ReturnType<typeof createPanels>>();
export function desktopPanelSession(workspace:HTMLElement,signal:AbortSignal){
  let session=sessions.get(workspace);
  if(!session){
    session=createPanels(workspace,signal);
    sessions.set(workspace,session);
    signal.addEventListener("abort",()=>sessions.delete(workspace),{once:true});
  }
  return session;
}
export function mountDesktopPanels(workspace:HTMLElement,signal:AbortSignal){
  return desktopPanelSession(workspace,signal).apply;
}

function createPanels(workspace:HTMLElement,signal:AbortSignal){
  const view=workspace.querySelector<HTMLElement>("#viewport")!;
  const inspector=view.querySelector<HTMLElement>("#mind-quick-panel")!;
  const outline=view.querySelector<HTMLElement>("#mind-workbench")!;
  const compact=window.matchMedia("(max-width: 880px)");
  const bars:Partial<Record<Side,HTMLElement>>={};
  let layout:DesktopPanels={components:"left",properties:"right",hideComponents:false,hideProperties:false};
  let applied=layout;
  let active:Kind="components",editing=false,drawer:HTMLElement|undefined,control:HTMLElement|undefined;
  let propertiesVisible=false,componentsVisible=false,lastView="",insets={left:0,right:0};
  const explicit=new Set<Kind>();
  const hidden=(kind:Kind)=>kind==="properties"?layout.hideProperties:layout.hideComponents;
  const label=(kind:Kind)=>kind==="properties"?tr("属性面板"):tr("组件面板");

  function select(kind:Kind){
    active=kind;
    if(hidden(kind))explicit.add(kind);
    sync();
  }
  function bar(side:Side,panels:Kind[],selected?:Kind){
    bars[side]?.remove();
    if(!panels.length){delete bars[side];return;}
    const row=document.createElement("div");
    row.className="desktop-panel-tabs";
    row.dataset.panelSide=side;
    row.setAttribute("role",editing?"group":"tablist");
    row.setAttribute("aria-label",panels.map(label).join(" / "));
    for(const kind of panels){
      const button=document.createElement("button");
      button.type="button";
      button.textContent=label(kind);
      if(editing){
        button.dataset.layoutPanel=kind;
        if(hidden(kind)){
          button.textContent+=" · "+tr("已隐藏");
          button.dataset.panelOff="";
        }
      }else{
        button.setAttribute("role","tab");
        button.setAttribute("aria-controls",kind==="components"?drawer!.id:control?.id??inspector.id);
        button.setAttribute("aria-selected",String(kind===selected));
        button.tabIndex=kind===selected?0:-1;
        button.onclick=()=>{if(active!==kind){select(kind);focusTab(side);}};
        button.onkeydown=event=>{
          if(event.isComposing||event.altKey||event.metaKey||event.ctrlKey||event.shiftKey)return;
          if(event.key==="Escape"){
            event.preventDefault();event.stopPropagation();
            view.querySelector<HTMLElement>("#canvas")?.focus({preventScroll:true});return;
          }
          if(!["ArrowRight","ArrowLeft","Home","End"].includes(event.key))return;
          event.preventDefault();event.stopPropagation();
          select(event.key==="Home"?"components":event.key==="End"?"properties":kind==="components"?"properties":"components");
          focusTab(side);
        };
      }
      row.append(button);
    }
    view.append(row);bars[side]=row;
  }
  function focusTab(side:Side){
    bars[side]?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({preventScroll:true});
  }
  function place(element:HTMLElement|undefined,side:Side|undefined,tabbed:boolean){
    if(!element)return;
    element.toggleAttribute("data-panel-covered",!side);
    if(!side)return;
    element.dataset.panelSide=side;
    if(element===drawer)element.dataset.dock=side;
    element.toggleAttribute("data-panel-tabbed",tabbed);
  }
  function measure(force=false){
    let left=0,right=0;
    if(componentsVisible||propertiesVisible){
      const bounds=view.getBoundingClientRect();
      for(const item of [componentsVisible&&drawer,propertiesVisible&&(control??inspector)]){
        if(!item)continue;
        const rect=item.getBoundingClientRect();
        if(!rect.width)continue;
        if(item.dataset.panelSide==="left")left=Math.ceil(rect.right-bounds.left)+8;
        else right=Math.ceil(bounds.right-rect.left)+8;
      }
    }
    if(!force&&left===insets.left&&right===insets.right)return;
    const next={left,right};
    for(const side of sides)if(insets[side]!==next[side])view.style.setProperty("--layout-panel-"+side,next[side]+"px");
    insets=next;
    view.dispatchEvent(new Event("desktop-panels-change",{bubbles:true}));
  }
  function sync(){
    if(signal.aborted)return;
    const zen=workspace.hasAttribute("data-zen"),inOutline=outline.hasAttribute("data-open");
    const components=!!drawer&&!zen&&!inOutline&&(!layout.hideComponents||!editing&&explicit.has("components"));
    const properties=!(control??inspector).hidden&&(!layout.hideProperties||!editing&&explicit.has("properties"))&&
      (!control||(!zen&&!inOutline&&!view.hasAttribute("data-placing")));
    const current=panelPlacement(layout,components,properties,active,compact.matches);
    const key=[components,properties,control?.id,active,current.joined,layout.components,layout.properties,
      layout.hideComponents,layout.hideProperties,editing,zen,inOutline].join("/");
    if(key===lastView)return;
    lastView=key;
    componentsVisible=!!current.components;
    propertiesVisible=!!current.properties;
    for(const side of sides){
      const handles=editing?kinds.filter(k=>layout[k]===side):
        current.joined&&layout.components===side?[...kinds]:[];
      bar(side,handles,active);
    }
    place(drawer,current.components,current.joined||editing);
    place(control??inspector,current.properties,current.joined||editing);
    view.toggleAttribute("data-panel-editing",editing);
    view.toggleAttribute("data-panels-joined",current.joined);
    measure(true);
  }
  function apply(next:DesktopPanels,preview:boolean){
    // A cancelled layout preview must restore any manually opened panels.
    if(!preview){
      if(applied.hideProperties!==next.hideProperties)explicit.delete("properties");
      if(applied.hideComponents!==next.hideComponents)explicit.delete("components");
      applied=next;
    }
    layout=next;editing=preview;sync();
  }
  const resize=new ResizeObserver(()=>measure());
  const changes=new MutationObserver(sync);
  changes.observe(inspector,{attributes:true,attributeFilter:["hidden"]});
  changes.observe(outline,{attributes:true,attributeFilter:["data-open"]});
  changes.observe(workspace,{attributes:true,attributeFilter:["data-zen"]});
  changes.observe(view,{attributes:true,attributeFilter:["data-placing"]});
  compact.addEventListener("change",sync,{signal});
  const unsubscribe=subscribeLanguage(()=>{lastView="";sync();});
  signal.addEventListener("abort",()=>{
    resize.disconnect();changes.disconnect();unsubscribe();
    for(const side of sides){
      bars[side]?.remove();
      view.style.removeProperty("--layout-panel-"+side);
    }
    for(const element of [inspector,control,drawer])if(element){
      delete element.dataset.panelCovered;delete element.dataset.panelSide;delete element.dataset.panelTabbed;
    }
    delete view.dataset.panelsJoined;delete view.dataset.panelEditing;
  },{once:true});
  return {
    apply,select,sync,hidden,
    visible:(kind:Kind)=>kind==="properties"?propertiesVisible:componentsVisible,
    insets:(width:number)=>panelInsets(width,insets.left,insets.right),
    close(kind:Kind){explicit.delete(kind);sync();},
    drawer(element?:HTMLElement){
      if(drawer)resize.unobserve(drawer);
      drawer=element;
      if(drawer){resize.observe(drawer);active="components";}
      else explicit.delete("components");
      lastView="";sync();
    },
    control(element?:HTMLElement){
      if(element===control)return;
      if(control)resize.unobserve(control);
      control=element;
      if(control)resize.observe(control);
      lastView="";sync();
    },
    observe(){resize.observe(inspector);resize.observe(view);},
  };
}
