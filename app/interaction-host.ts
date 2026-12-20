import {finishTimelineDraft,finishTopicDraft,topicDraft} from "../features/mindmap.ts";
import {hostActions} from "../features/interaction-host.ts";
import type {Host} from "./interaction-ui.ts";
import type {CellRange} from "../features/table.ts";

type ClipboardCommand="cut"|"copy"|"paste"|"copy-board-markdown";
export type WorkbenchSource=Omit<Host,"selection"|"request"|"locate"|"child">&{
  tables:{readonly table?:{id:string};readonly range?:CellRange;select:(range:CellRange)=>void};
  ui:{control:(id:string)=>{read:()=>{hidden?:boolean;disabled?:boolean}};dispatch:(id:string,event:"click",native:Event)=>void};
  desktop:boolean;sharing:boolean;
  locate:(id:string,topicId?:string)=>void;
  blocked:()=>boolean;canExport:()=>boolean;
  download:(id:string)=>void;clipboard:(name:ClipboardCommand)=>void;
  shortcut:(name:string,event:KeyboardEvent)=>void;text:()=>void;
};

/** Only the deferred workbench can translate an approved request into a native UI action. */
export function workbenchHost(source:WorkbenchSource):Host{
  const {editor,ui,tables,canvas,signal,notify,outline,hit,mask,native}=source;
  return {editor,canvas,signal,notify,outline,hit,mask,native,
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
      if(source.blocked()||!Object.values(hostActions).some(([id])=>id===action))return false;
      if(action==="attachment"){
        if(!attachment)return false;
        source.download(attachment);
      }else if(action==="cut"||action==="copy"||action==="paste"||action==="copy-board-markdown"){
        if(action==="cut"&&(!editor.selectedIds.length||editor.selectionLocked))return false;
        source.clipboard(action);
      }else if(action==="tool-text")source.text();
      else if(action==="layout-downstream"||action==="copy-markdown"||action==="select-section-contents"||action==="board-notes"){
        const item=editor.selectedIds.length===1&&editor.selection?editor.doc.objects[editor.selection]:undefined;
        if(action==="layout-downstream"&&(item?.kind!=="shape"||editor.selectionLocked)||
          action==="copy-markdown"&&!item||action==="select-section-contents"&&item?.kind!=="section")return false;
        source.shortcut(action,new KeyboardEvent("keydown"));
      }else{
        const mapFile=action.startsWith("mind-export-");
        if((action.startsWith("desktop-")||mapFile)&&!source.desktop||mapFile&&!source.canExport()||
          action==="desktop-share"&&!source.sharing)return false;
        const state=ui.control(action).read();
        if(state.disabled||action==="mind-add-time"&&state.hidden)return false;
        ui.dispatch(action,"click",new Event("click"));
      }
      return true;
    }
  };
}
