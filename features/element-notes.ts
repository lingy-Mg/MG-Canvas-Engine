import {isCard,objectById,validElementNote} from "../core/document.ts";
import type {BoardDocument,BoardObject,Id,Topic} from "../core/document.ts";
import type {EditorSession} from "../session/editor.ts";
import {normalizeBreaks} from "./text-layout.ts";

export type ElementNoteRef=Readonly<{objectId:Id;topicId?:Id}>;
export type ElementNoteSnapshot=Readonly<{ref:ElementNoteRef;note?:string}>;

export const elementNoteKey=({objectId,topicId}:ElementNoteRef)=>JSON.stringify([objectId,topicId]);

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
  if(note===undefined)return deleteElementNotes(editor,[{ref,note:previous}],generation);
  const updated={...target,note};
  let value:BoardObject;
  if("kind" in updated)value=updated;
  else{
    const map=doc.objects[objectId];
    if(map.kind!=="mindmap"||topicId===undefined)return false;
    value={...map,topics:{...map.topics,[topicId]:updated}};
  }
  return editor.commitEdit({label:"保存备注",patches:[{op:"putObject",value}]},generation);
}

export function deleteElementNotes(editor:EditorSession,notes:readonly ElementNoteSnapshot[],generation:symbol):boolean{
  if(!notes.length||generation!==editor.generation||editor.busy)return false;
  const doc=editor.doc,values=new Map<Id,BoardObject>(),changedTopics=new Map<Id,Record<Id,Topic>>();
  for(const {ref,note} of notes){
    const {objectId,topicId}=ref,item=doc.objects[objectId],target=elementNoteTarget(doc,ref);
    if(!note||target?.note!==note||editor.isLocked(objectId)||editor.isHidden(objectId))return false;
    const {note:_old,...rest}=target;
    if("kind" in rest)values.set(objectId,rest);
    else{
      if(item.kind!=="mindmap"||topicId===undefined)return false;
      let topics=changedTopics.get(objectId);
      if(!topics){
        topics={...item.topics};changedTopics.set(objectId,topics);
        values.set(objectId,{...item,topics});
      }
      topics[topicId]=rest;
    }
  }
  return editor.commitEdit({label:"删除备注",patches:[...values.values()].map(value=>({op:"putObject",value}))},generation);
}
