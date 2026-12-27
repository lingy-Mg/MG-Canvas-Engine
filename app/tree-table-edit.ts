import type {TextObject} from "../core/document.ts";
import type {Box} from "../core/geometry.ts";
import {MAX_MIND_CELL_VALUE,MAX_MIND_DIMENSION_TITLE,validDimensionTitle} from "../core/mind-structure.ts";
import {commitMindTableChange,getMap} from "../features/mindmap.ts";
import type {TopicRef} from "../features/mindmap.ts";
import {changeTreeTableColumn,withTreeTableValue} from "../features/mindmap-table-data.ts";
import {normalizeBreaks} from "../features/text-layout.ts";
import {canvasThemes} from "../platform/theme.ts";
import {treeTableTarget} from "../scene/tree-table-picks.ts";
import type {TreeTableTarget} from "../scene/tree-table-picks.ts";
import type {EditorSession} from "../session/editor.ts";
import type {TextOverlay} from "./text-editor.ts";

type Host=Readonly<{focus:(ref:TopicRef)=>void;reveal:(box:Box)=>void;refresh:()=>void;restore:()=>void;invalid:()=>void}>;

export function openTreeTableEdit(editor:EditorSession,overlay:TextOverlay,target:TreeTableTarget,host:Host):boolean{
  const {mapId,rootId,topicId,columnId,header}=target;
  const allowed=()=>!editor.busy&&editor.isInEditingScope(mapId)&&!editor.groupAt(mapId)&&!editor.isLocked(mapId)&&!editor.isHidden(mapId);
  if(overlay.active||!allowed())return false;
  const map=getMap(editor,mapId),generation=editor.generation;
  const cell=map&&treeTableTarget(map,target);
  if(!map||!cell)return false;
  const root=map.topics[rootId],column=root.structureData?.columns?.find(c=>c.id===columnId);
  if(!column)return false;
  const text=header?column.title:map.topics[topicId].structureData?.cells?.[columnId]??"";
  const item:TextObject={...cell.box,kind:"text",id:topicId,text,fontSize:cell.fontSize,fontWeight:header?700:500,
    fontFamily:root.appearance?.fontFamily,align:"center",color:canvasThemes.light.ink,colorMode:"auto"};
  host.focus({mapId,topicId});
  host.reveal(cell.box);
  let advance=false;
  overlay.show(item,(value,_follow,outside)=>{
    if(generation!==editor.generation)return;
    if(value!==undefined&&getMap(editor,mapId)===map&&allowed()){
      const entered=header&&value!==text?value.replace(/[\r\n]+/gu," ").trim():normalizeBreaks(value);
      if(entered===normalizeBreaks(text))advance=true;
      else if(header&&!validDimensionTitle(entered))host.invalid();
      else{
        const next=header?changeTreeTableColumn(map,rootId,"rename",columnId,entered):
          withTreeTableValue(map,rootId,topicId,columnId,entered);
        advance=commitMindTableChange(editor,next,header?"修改树型表格列标题":"修改树型表格单元格");
      }
    }
    if(!outside)host.restore();
    host.refresh();
  },{kind:"cell",maxLength:header?MAX_MIND_DIMENSION_TITLE:MAX_MIND_CELL_VALUE,next:step=>{
    if(!advance||generation!==editor.generation||!allowed())return;
    const current=getMap(editor,mapId),neighbor=current&&treeTableTarget(current,cell,step);
    if(neighbor)openTreeTableEdit(editor,overlay,neighbor,host);
  }},true,{kind:"tree-cell",mapId,rootId,id:topicId,columnId,header});
  host.refresh();
  return true;
}
