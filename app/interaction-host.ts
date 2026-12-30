import {webGuestBlocked} from "./web-guest.ts";
import {tr} from "./i18n.ts";
import {finishTimelineDraft,finishTopicDraft,topicDraft} from "../features/mindmap.ts";
import type {BoardObject} from "../core/document.ts";
import {isCard} from "../core/document.ts";
import {textConversionTarget} from "../features/text-conversion.ts";
import {hostActions} from "../features/interaction-host.ts";
import type {Host} from "./interaction-ui.ts";
import type {CellRange} from "../features/table.ts";

type Topic={mapId:string;topicId:string};
type CanvasCommand="duplicate"|"cut"|"copy"|"paste"|"copy-board-markdown";
export type WorkbenchSource=Omit<Host,"selection"|"request"|"locate"|"child"|"guard"|"outline">&{
  tables:{readonly table?:{id:string};readonly range?:CellRange;select:(range:CellRange)=>void;startEdit:()=>void};
  ui:{control:(id:string)=>{read:()=>{hidden?:boolean;disabled?:boolean}};dispatch:(id:string,event:"click",native:Event)=>void};
  desktop:boolean;sharing:boolean;
  locate:(id:string,topicId?:string)=>void;
  blocked:()=>boolean;canExport:()=>boolean;
  download:(id:string)=>void;command:(name:CanvasCommand)=>void;
  outlineEditor:{readonly active:boolean;open:()=>void;find:()=>void;query:(value:string)=>void};
  focusOutlineTopic:(topic:Topic)=>boolean;selectedTopic:()=>Topic|undefined;
  editCaption:(item:BoardObject)=>void;
  shortcut:(name:string,event:KeyboardEvent)=>void;text:()=>void;
};

const selectionActions=new Set(["cut","copy","paste","duplicate","edit","convert-text","convert-markdown","copy-markdown",
  "select-section-contents","tool-element-notes","layout-downstream","mind-add-time","mind-export-svg","mind-export-pdf","mind-export-pptx"]);
/** A selection may change without advancing document history. Capture it only for a pending native request. */
function selectionGuard(source:WorkbenchSource,action:string){
  if(!selectionActions.has(action))return;
  const {editor,tables}=source,ids=editor.selectedIds,topics=editor.selectedTopics,range=tables.range,topic=source.selectedTopic();
  const cells=range?" · R"+(range.anchor.row+1)+"C"+(range.anchor.col+1)+" → R"+(range.focus.row+1)+"C"+(range.focus.col+1):"";
  const target=topic?tr(" · 主题 ")+topic.topicId:cells;
  const summary=tr("当前选择 ")+ids.length+tr(" 项 · ")+ids.slice(0,6).join("、")+(ids.length>6?"…":"")+target;
  return {summary,check(){
    const latest=source.selectedTopic();
    if(editor.selectedIds!==ids||editor.selectedTopics!==topics||tables.range!==range||
      latest?.mapId!==topic?.mapId||latest?.topicId!==topic?.topicId)throw new Error(tr("选区已变化，请重新预演"));
  }};
}

/** Only the deferred workbench can translate an approved request into a native UI action. */
export function workbenchHost(source:WorkbenchSource):Host{
  const {editor,ui,tables,canvas,signal,notify,outlineEditor,hit,mask,native}=source;
  function editSelection(action:"edit"|"convert-text"|"convert-markdown"){
    const item=editor.selectedIds.length===1&&editor.selection?editor.doc.objects[editor.selection]:undefined;
    if(!item||editor.selectionLocked||editor.isHidden(item.id))return false;
    if(action==="edit"){
      if(item.kind==="table")tables.startEdit();
      else if(["calendar","shape","text","section","connector"].includes(item.kind))source.editCaption(item);
      else return false;
    }else{
      if(action==="convert-text"?!textConversionTarget(item):item.kind!=="mindmap"&&(!isCard(item)||item.content.kind!=="markdown"))return false;
      source.shortcut(action,new KeyboardEvent("keydown"));
    }
    return true;
  }
  function shortcut(action:"layout-downstream"|"copy-markdown"|"select-section-contents"|"board-notes"){
    const item=editor.selectedIds.length===1&&editor.selection?editor.doc.objects[editor.selection]:undefined;
    if(action==="layout-downstream"&&(item?.kind!=="shape"||editor.selectionLocked)||
      action==="copy-markdown"&&!item||action==="select-section-contents"&&item?.kind!=="section")return false;
    source.shortcut(action,new KeyboardEvent("keydown"));
    return true;
  }
  function dispatchControl(action:Parameters<Host["request"]>[0]){
    const mapFile=action.startsWith("mind-export-");
    if((action.startsWith("desktop-")||mapFile)&&!source.desktop||mapFile&&!source.canExport()||
      action==="desktop-share"&&!source.sharing)return false;
    const state=ui.control(action).read();
    if(state.disabled||action==="mind-add-time"&&state.hidden)return false;
    ui.dispatch(action,"click",new Event("click"));
    return true;
  }
  return {editor,canvas,signal,notify,hit,mask,native,showGantt:source.showGantt,ready:source.ready,nativeFaces:source.nativeFaces,covered:source.covered,
    webGuest:source.webGuest,workspaceMode:source.workspaceMode,reserveDrawer:source.reserveDrawer,componentDock:source.componentDock,prepareComponentDrag:source.prepareComponentDrag,drawPrototype:source.drawPrototype,
    componentGeometry:source.componentGeometry,componentInspector:source.componentInspector,componentBitmap:source.componentBitmap,componentVault:source.componentVault,
    animation:source.animation,copyPackage:source.copyPackage,sampleFrames:source.sampleFrames,placeWeb:source.placeWeb,web:source.web,
    componentMenu:source.componentMenu,guard:action=>selectionGuard(source,action),
    outline(ref,query){
      if(!ref.topicId)return;
      source.locate(ref.id,ref.topicId);
      if(!outlineEditor.active)outlineEditor.open();
      if(source.focusOutlineTopic({mapId:ref.id,topicId:ref.topicId})&&query){
        outlineEditor.find();outlineEditor.query(query);
      }
    },
    selection:id=>tables.table?.id===id?tables.range:undefined,
    locate(ref,range){
      source.locate(ref.id,ref.topicId);
      if(range&&tables.table?.id===ref.id)tables.select(range);
    },
    child(ref,name,date,end){
      const draft=ref.topicId&&topicDraft(editor,{mapId:ref.id,topicId:ref.topicId},"child");
      return !!draft&&(date?finishTimelineDraft(editor,draft,date,name,end||undefined):!end&&finishTopicDraft(editor,draft,name));
    },
    request(action,attachment){
      if(source.webGuest&&(action==="attachment"||webGuestBlocked(action)))return false;
      if(source.blocked()||!Object.values(hostActions).some(([id])=>id===action))return false;
      if(action==="attachment"){
        if(!attachment)return false;
        source.download(attachment);
      }else if(action==="edit"||action==="convert-text"||action==="convert-markdown")return editSelection(action);
      else if(action==="duplicate"||action==="cut"||action==="copy"||action==="paste"||action==="copy-board-markdown"){
        if((action==="cut"||action==="duplicate")&&(!editor.selectedIds.length||editor.selectionLocked))return false;
        source.command(action);
      }else if(action==="tool-text")source.text();
      else if(action==="layout-downstream"||action==="copy-markdown"||action==="select-section-contents"||action==="board-notes")return shortcut(action);
      else return dispatchControl(action);
      return true;
    }
  };
}
