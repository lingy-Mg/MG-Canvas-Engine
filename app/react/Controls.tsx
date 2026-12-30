import {webGuestBlocked} from "../web-guest.ts";
import {Children,cloneElement,createContext,createElement,isValidElement,useContext,useState,useSyncExternalStore} from "react";
import type {ElementType,ReactElement,ReactNode,HTMLAttributes} from "react";
import type {Binding} from "../shortcuts.ts";
import type {WorkspaceUI,ViewState} from "./workspace-ui.ts";

export const WorkspaceContext=createContext<WorkspaceUI|null>(null);
export function useWorkspace(){
  const ui=useContext(WorkspaceContext);
  if(!ui)throw new Error("Workspace provider missing");
  return ui;
}
export function useView<T>(view:ViewState<T>){return useSyncExternalStore(view.subscribe,view.read,view.read);}
const aliases:Record<string,string>={"selection-group":"group","selection-ungroup":"ungroup","selection-enter":"enter",
  "selection-leave":"cancel","selection-lock":"lock","selection-unlock":"lock","paper-transparent":"tool-text","topic-quick-child":"mind-child","topic-quick-sibling":"mind-sibling",
  "topic-quick-sibling-before":"mind-before","desktop-theme-toggle":"theme-toggle","desktop-settings-open":"settings","desktop-close":"window-close",
  "settings-drag-snap":"drag-snap"};
const noBinding=()=>undefined;
const noSubscription=()=>()=>{};
export function useShortcut(id:string,enabled=true){
  const keys=useWorkspace().shortcuts;
  // The shapes button starts a rectangle unless the user assigned the tool its own key.
  const get=()=>keys.read().binding(aliases[id]??id)??(id==="tool-shapes"?keys.read().binding("shape-process"):undefined);
  return useSyncExternalStore(enabled?keys.subscribe:noSubscription,enabled?get:noBinding,noBinding);
}
// A hidden tool strip needs its anchor for layout, but its controls can
// subscribe on first use. Keep them mounted thereafter, including on a switch.
function StripContents({hidden,children}:{hidden:boolean;children:ReactNode}){
  const [mounted,setMounted]=useState(!hidden);
  if(!mounted&&!hidden)setMounted(true);
  return mounted?children:null;
}
type Props=HTMLAttributes<HTMLElement>&{as?:ElementType;id:string;children?:ReactNode;deferChildren?:boolean;dock?:boolean;[name:string]:unknown};
function applyShortcut(props:Record<string,unknown>,binding:Binding,caption:string|undefined,children:ReactNode){
  let label=props.title??caption??props["aria-label"];
  if(label==null){
    const span=Children.toArray(children).find(child=>isValidElement(child)&&child.type==="span") as ReactElement<{children?:ReactNode}>|undefined;
    label=span?.props.children??children;
  }
  if(typeof label==="string")props.title=label+"（"+binding.label+"）";
  props["aria-keyshortcuts"]=binding.keys;
}
/** Session commands run from React events. Each control subscribes only to its own presentation. */
export function Control({as:Tag="div",id,children,className,deferChildren,dock,...initial}:Props){
  const ui=useWorkspace(),{caption,selected,shortcut,...state}=useView(ui.control(id));
  const binding=useShortcut(id,Tag==="button"&&shortcut!==false);
  const props:Record<string,unknown>={...initial,...state,id,className,...ui.controlEvents};
  if(ui.webGuest&&webGuestBlocked(id)){props.hidden=true;props.disabled=true;}
  if(selected!==undefined){
    props.className=[className?.split(" ").filter(c=>c!=="selected").join(" "),selected?"selected":""].filter(Boolean).join(" ");
    props["aria-pressed"]=selected;
  }
  if(state.value!==undefined)delete props.defaultValue;
  if(state.checked!==undefined)delete props.defaultChecked;
  if(Tag==="input"||Tag==="use"||Tag==="circle"||Tag==="path")return createElement(Tag,props);
  let content=children;
  const isTool=Tag==="button"&&className?.split(" ").includes("tool");
  if(caption!==undefined){
    content=isTool?Children.map(children,child=>isValidElement<{children?:ReactNode}>(child)&&child.type==="span"?cloneElement(child,{},caption):child):caption;
  }
  const detail=props.title??props["data-dock-hint"];
  if(Tag==="button"&&binding&&shortcut!==false){
    applyShortcut(props,binding,caption,children);
    if(isTool&&(binding.keycap.length<=5||!ui.shortcuts.read().changed(binding.id)))
      content=<>{content}<kbd className="dock-key" aria-hidden="true">{binding.keycap}</kbd></>;
  }
  if(dock){
    // The rail supplies one tooltip for mouse, keyboard and touch. Leave the
    // actual shortcut on the control even when its permanent keycap is off.
    props["data-dock-hint"]=props.title??detail;
    props["data-dock-detail"]=detail;
    props["data-dock-key"]=binding?.label;
    delete props.title;
  }
  return createElement(Tag,props,deferChildren?<StripContents hidden={!!props.hidden}>{content}</StripContents>:content);
}
