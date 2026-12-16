import {captureStyle,readStyles,styleKey,styleKeys,styleNames,type CreationStyles} from "../features/creation-styles.ts";
import type {EditorSession} from "../session/editor.ts";
import type {ControlState,WorkspaceUI} from "./react/workspace-ui.ts";
import type {CellAddress} from "../features/table.ts";

const storageKey="mg-canvas:creation-preferences:v1";
type Preferences={doubleClick:"text"|"sticky";keepEmpty:boolean;styles:CreationStyles};

function parse(raw:string|null):Preferences{
  let value;
  try{value=JSON.parse(raw??"null");}catch{/* Ignore damaged preferences. */}
  return {doubleClick:value?.doubleClick==="sticky"?"sticky":"text",keepEmpty:value?.keepEmpty===true,styles:readStyles(value?.styles)};
}

/** One preference set per local workspace, independent of the board and undo history. */
export function bindCreationPreferences(ui:WorkspaceUI,editor:EditorSession,signal:AbortSignal,
  cell:()=>CellAddress|undefined,applyStyles:(styles:CreationStyles,previous:CreationStyles)=>void){
  let raw=null;
  try{raw=window.localStorage.getItem(storageKey);}catch{/* Private browsing. */}
  let current=parse(raw);
  function patch(id:string,state:ControlState){
    ui.patch(id,state);
    ui.patch("phone-"+id,state);
  }
  function on(id:string,event:"click"|"change",handler:(event:Event)=>void){
    ui.on(id,event,handler);
    ui.on("phone-"+id,event,handler);
  }
  const selected=()=>editor.selectedIds.length===1?editor.doc.objects[editor.selectedIds[0]]:undefined;
  function syncSelection(){
    const item=selected(),key=item&&styleKey(item);
    patch("save-creation-style",{disabled:!key,caption:key?"将所选"+styleNames[key]+"设为默认样式":"请先选中一个可设置样式的元素"});
  }
  function sync(message=""){
    const previous=editor.creationStyles;
    editor.creationStyles=current.styles;
    applyStyles(current.styles,previous);
    patch("canvas-double-click",{value:current.doubleClick});
    patch("keep-empty-text",{"aria-checked":current.keepEmpty});
    for(const key of styleKeys)patch("reset-style-"+key,{hidden:!current.styles[key]});
    patch("creation-status",{caption:message,hidden:!message});
    syncSelection();
  }
  function change(next:Preferences,message=""){
    const serialized=JSON.stringify(next);
    const checked=parse(serialized);
    if(Object.keys(checked.styles).length!==Object.keys(next.styles).length){
      patch("creation-status",{caption:"此样式无法用作新元素的默认样式。",hidden:false});return;
    }
    current=checked;
    try{window.localStorage.setItem(storageKey,serialized);}
    catch{message="无法保存到本机，本次设置仅在当前窗口有效。";}
    sync(message);
  }
  on("canvas-double-click","change",e=>change({...current,doubleClick:(e.target as HTMLSelectElement).value==="sticky"?"sticky":"text"}));
  on("keep-empty-text","click",()=>change({...current,keepEmpty:!current.keepEmpty}));
  on("save-creation-style","click",()=>{
    const item=selected(),key=item&&styleKey(item);
    if(!item||!key)return;
    change({...current,styles:{...current.styles,...captureStyle(item,cell())}},"已保存"+styleNames[key]+"的默认样式");
  });
  for(const key of styleKeys)on("reset-style-"+key,"click",()=>{
    const styles={...current.styles};delete styles[key];
    change({...current,styles},"已恢复"+styleNames[key]+"的内置样式");
  });
  window.addEventListener("storage",event=>{
    if(event.key===storageKey||event.key===null){current=parse(event.newValue);sync();}
  },{signal});
  sync();
  return {get doubleClick(){return current.doubleClick;},get keepEmpty(){return current.keepEmpty;},syncSelection};
}
