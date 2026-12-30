import {language,optionLabel,tr} from "./i18n.ts";
import {captureStyle,readStyles,styleKey,styleKeys,styleNames,type CreationStyles} from "../features/creation-styles.ts";
import type {EditorSession} from "../session/editor.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";
import type {CellAddress} from "../features/table.ts";

const storageKey="mg-canvas:creation-preferences:v1";
type Preferences={doubleClick:"text"|"sticky";keepEmpty:boolean;styles:CreationStyles};

/** A per-kind creation preset may specify size, weight and color, but new text
 * always starts linked to the global family. Keep the stored preset intact. */
export function inheritCreationFont(styles:CreationStyles):CreationStyles{
  const next={...styles};
  for(const key of ["text","sticky","markdown"] as const){
    const card=styles[key];
    if(!card?.content.fontFamily)continue;
    const {fontFamily,...content}=card.content;
    next[key]={...card,content};
  }
  if(styles.table?.fontFamily){
    const {fontFamily,...table}=styles.table;
    next.table=table;
  }
  return next;
}

function parse(raw:string|null):Preferences{
  let value;
  try{value=JSON.parse(raw??"null");}catch{/* Ignore damaged preferences. */}
  return {doubleClick:value?.doubleClick==="sticky"?"sticky":"text",keepEmpty:value?.keepEmpty===true,styles:readStyles(value?.styles)};
}

/** One preference set per local workspace, independent of the board and undo history. */
export function bindCreationPreferences(ui:WorkspaceUI,editor:EditorSession,signal:AbortSignal,
  cell:()=>CellAddress|undefined,applyStyles:(styles:CreationStyles,previous:CreationStyles)=>void){
  let raw=null;
  if(!ui.webGuest)try{raw=window.localStorage.getItem(storageKey);}catch{/* Private browsing. */}
  let current=parse(raw);
  const selected=()=>editor.selectedIds.length===1?editor.doc.objects[editor.selectedIds[0]]:undefined;
  function syncSelection(){
    const item=selected(),key=item&&styleKey(item);
    ui.patch("save-creation-style",{disabled:!key,caption:key?tr("将所选")+optionLabel(styleNames[key])+tr("设为默认样式"):tr("请先选中一个可设置样式的元素")});
  }
  function sync(message=""){
    const previous=editor.creationStyles;
    editor.creationStyles=inheritCreationFont(current.styles);
    applyStyles(editor.creationStyles,previous);
    ui.patch("canvas-double-click",{value:current.doubleClick});
    ui.patch("keep-empty-text",{"aria-checked":current.keepEmpty});
    for(const key of styleKeys)ui.patch("reset-style-"+key,{hidden:!current.styles[key]});
    ui.patch("creation-status",{caption:message,hidden:!message});
    syncSelection();
  }
  function change(next:Preferences,message=""){
    if(ui.webGuest)return;
    const serialized=JSON.stringify(next);
    const checked=parse(serialized);
    if(Object.keys(checked.styles).length!==Object.keys(next.styles).length){
      ui.patch("creation-status",{caption:tr("此样式无法用作新元素的默认样式。"),hidden:false});return;
    }
    current=checked;
    try{window.localStorage.setItem(storageKey,serialized);}
    catch{message=tr("无法保存到本机，本次设置仅在当前窗口有效。");}
    sync(message);ui.preferences.changed();
  }
  ui.on("canvas-double-click","change",e=>change({...current,doubleClick:(e.target as HTMLSelectElement).value==="sticky"?"sticky":"text"}));
  ui.on("keep-empty-text","click",()=>change({...current,keepEmpty:!current.keepEmpty}));
  ui.on("save-creation-style","click",()=>{
    const item=selected(),key=item&&styleKey(item);
    if(!item||!key)return;
    change({...current,styles:{...current.styles,...captureStyle(item,cell())}},tr("已保存")+(language()==="en"?" ":"")+optionLabel(styleNames[key])+tr("的默认样式"));
  });
  for(const key of styleKeys)ui.on("reset-style-"+key,"click",()=>{
    const styles={...current.styles};delete styles[key];
    change({...current,styles},tr("已恢复")+optionLabel(styleNames[key])+tr("的内置样式"));
  });
  ui.preferences.bind("creation",()=>JSON.stringify(current),raw=>{current=parse(raw);sync();});
  if(!ui.webGuest)window.addEventListener("storage",event=>{
    if(event.key===storageKey||event.key===null){current=parse(event.newValue);sync();ui.preferences.changed();}
  },{signal});
  sync();
  return {get doubleClick(){return current.doubleClick;},get keepEmpty(){return current.keepEmpty;},syncSelection};
}
