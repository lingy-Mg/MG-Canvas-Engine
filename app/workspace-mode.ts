import type {BoardObject} from "../core/document.ts";
import type {MenuEntry} from "./react/workspace-ui.ts";
import {creationSections,type DockLayout} from "./dock-preferences.ts";

// The choice belongs to this window. Storage supplies the initial value for
// future windows only. Neither layouts nor document preferences are rewritten.
export type WorkspaceMode="lite"|"pro";
export const modeKey="mg-canvas:workspace-mode";
export function readMode():WorkspaceMode{
  try{return window.localStorage.getItem(modeKey)==="pro"?"pro":"lite";}
  catch{return "lite";}
}
export function rememberMode(mode:WorkspaceMode){
  try{window.localStorage.setItem(modeKey,mode);return true;}
  catch{return false;}
}
const order:DockLayout["order"]=["sticky","shapes","connect","mind","ink"];
export const liteDock:DockLayout={
  order,hidden:["hand","element-notes","labels","keys",...creationSections.flat().map(tool=>tool.id).filter(id=>!order.includes(id))],
};
const basicTools=new Set(["select","hand","multi","text","image",...liteDock.order]);
const professional=new Set([
  "board-notes","add-section","wrap-section","convert-markdown","import-markdown","place-table","place-task-gantt",
  "customize-interface","mind-add-time","mind-schedule","mind-grid-columns","mind-outline","mind-import-file",
  "outline-toggle","toggle-mind-properties","toggle-layers","frame-debug","shortcut-settings",
  "copy-markdown","copy-board-markdown","project-export-editable","project-export-markdown","project-export-html",
  "mind-export-pdf","mind-export-svg","mind-export-pptx","layer-hide","path-edit","path-insert","path-convert","path-close",
]);
export function liteCommand(id:string){
  if(id.startsWith("tool-"))return basicTools.has(id.slice(5));
  return !professional.has(id)&&!id.startsWith("map-layout-")&&!id.startsWith("branch-layout-");
}

// Used only at creation entry points. Never filter an opened document,
// a history operation, a renderer or a running board by object type.
export function professionalObject(item:BoardObject){
  return !!item.interaction||!!item.taskLinks?.length||item.kind==="gantt"||item.kind==="table"||item.kind==="calendar"||item.kind==="timer"||item.kind==="section"||
    item.kind==="path"||item.kind==="attachment"||item.kind==="shape"&&(item.content?.kind==="tier"||item.content?.kind==="markdown"||item.content?.kind==="calculator"||item.content?.kind==="todo");
}

const basicItems=new Set([
  "mind-summary-add","mind-summary-sources","mind-summary-rename","mind-summary-copy","mind-summary-reset",
  "left","center","right","top","middle","bottom","distribute-x","distribute-y",
  "select-table","chart","select-connector","copy-selection",
  "copy","cut","paste","lock","unlock","unlock-all","duplicate","delete-selection","delete-topic","pin",
  "edit","edit-topic","child-topic","sibling-topic","select-map","completion","convert-text","image-ratio",
  "topic-parent","topic-indent","topic-outdent",
  "image-restore","download-attachment","copy-selection-png","select-all","all","fit","write","insert-image",
  "desktop-pins","pin-selection",
  "group-group","group-ungroup","group-enter","group-leave","switch-mode","clear-cells",
]);
export function liteMenu(entries:readonly MenuEntry[],advanced=false):MenuEntry[]{
  const result:MenuEntry[]=[];
  for(const item of entries){
    if(item.hidden)continue;
    if(item.separator){if(result.length&&!result.at(-1)?.separator)result.push(item);continue;}
    if(item.children){
      const children=liteMenu(item.children,advanced);
      if(children.length===1)result.push(children[0]);
      else if(children.length)result.push({...item,children});
    }else if(item.dropNode||item.quick||item.group||item.danger||basicItems.has(item.key)){
      if(advanced&&(item.key==="duplicate"||item.key==="edit"||item.key==="cut"))continue;
      result.push(item);
    }
  }
  if(result.at(-1)?.separator)result.pop();
  return result;
}
