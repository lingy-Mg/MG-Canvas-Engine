import {isCard,objectById,validElementNote} from "../core/document.ts";
import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import type {EditorSession} from "../session/editor.ts";
import {normalizeBreaks} from "./text-layout.ts";

export type ElementNoteRef=Readonly<{objectId:Id;topicId?:Id}>;

export function elementNoteTarget(doc:BoardDocument,{objectId,topicId}:ElementNoteRef){
  const item=objectById(doc,objectId);
  if(topicId!==undefined)return item?.kind==="mindmap"&&Object.hasOwn(item.topics,topicId)?item.topics[topicId]:undefined;
  if(item?.kind==="connector"||item?.kind==="shape"&&!isCard(item))return item;
}

export function saveElementNote(editor:EditorSession,ref:ElementNoteRef,text:string,generation:symbol,previous?:string):boolean{
  const {objectId,topicId}=ref,doc=editor.doc;
  const target=elementNoteTarget(doc,ref);
  if(editor.generation!==generation||editor.busy||editor.isLocked(objectId)||editor.isHidden(objectId)||
    !target||target.note!==previous)return false;
  const normalized=normalizeBreaks(text),note=normalized.trim()?normalized:undefined;
  if(note!==undefined&&!validElementNote(note))return false;
  if(note===previous)return true;
  const {note:_old,...rest}=target;
  const updated=note===undefined?rest:{...rest,note};
  let value:BoardObject;
  if("kind" in updated)value=updated;
  else{
    const map=doc.objects[objectId];
    if(map.kind!=="mindmap"||topicId===undefined)return false;
    value={...map,topics:{...map.topics,[topicId]:updated}};
  }
  return editor.commitEdit({label:note===undefined?"删除备注":"保存备注",patches:[{op:"putObject",value}]},generation);
}
