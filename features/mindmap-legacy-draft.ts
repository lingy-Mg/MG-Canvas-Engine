import type {Id,Topic} from "../core/document.ts";
import type {EditorSession} from "../session/editor.ts";
import {getMap,topicDraft,type TopicDraft} from "./mindmap.ts";
import {matrixBands,pinLegacyRows} from "./mindmap-table-data.ts";

export type LegacyMatrixDraftTarget={kind:"matrix-cell";id:Id;mapId:Id;rootId:Id;columnId:Id;rowSlot:number};

/** Older recoveries stored a row slot even when the original document had
 * no row IDs. Resolve the slot against the saved tree before adding any text. */
export function recoverLegacyMatrixDraft(editor:EditorSession,target:LegacyMatrixDraftTarget):TopicDraft|undefined{
  const {mapId,rootId,columnId,rowSlot,id}=target,map=getMap(editor,mapId);
  if(!map||editor.busy||editor.isLocked(mapId)||editor.isHidden(mapId)||!editor.isInEditingScope(mapId)||editor.groupAt(mapId))return;
  const root=map.topics[rootId],column=map.topics[columnId];
  if(!root||root.collapsed||(rootId===map.rootId?map.layout:root.branchStructure?.layout)!=="matrix"||
    !column||column.branchStructure||!root.childIds.includes(columnId))return;
  const {bands,byTopic}=matrixBands(map,rootId);
  if(!Number.isSafeInteger(rowSlot)||!bands[rowSlot])return;
  const existing=column.childIds.find(child=>byTopic.get(child)===rowSlot);
  if(existing!==undefined&&existing!==id)return;
  const plan=topicDraft(editor,{mapId,topicId:existing??columnId},existing?undefined:"child",id);
  if(!plan)return;

  // Keep inferred and shared rows stable if the draft changes the text used
  // to infer them. This is a preview until the normal topic edit commits.
  const topics:Record<Id,Topic>={...plan.map.topics};
  if(existing&&column.collapsed)topics[columnId]={...column,collapsed:false};
  if(!existing){topics[id]={...topics[id],text:""};byTopic.set(id,rowSlot);}
  return {...plan,map:pinLegacyRows({...plan.map,topics},rootId,{bands,byTopic})};
}
