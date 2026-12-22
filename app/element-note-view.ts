import {chromeText} from "./chrome-text.ts";
import {tr} from "./i18n.ts";
import {objectById} from "../core/document.ts";
import type {Endpoint,Id,MindMap,Topic} from "../core/document.ts";
import {walkTopics} from "../core/topic-tree.ts";
import {elementNoteTarget} from "../features/element-notes.ts";
import type {ElementNoteRef,ElementNoteSnapshot} from "../features/element-notes.ts";
import {parentIndex} from "../features/mindmap.ts";
import type {EditorSession} from "../session/editor.ts";
import {layerName} from "./layer-search.ts";

export type NoteEntry=Readonly<{ref:ElementNoteRef;name:string;context:string;note?:string;readOnly?:string;canLocate:boolean}>;
export type NoteAction="save"|"cancel"|"delete"|"locate"|"list";
export type ElementNoteView=Readonly<{
  mode:"list";entries:readonly NoteEntry[];open:(ref:ElementNoteRef)=>void;remove:(notes:readonly ElementNoteSnapshot[])=>boolean;
}|{
  mode:"edit";entry:NoteEntry;finish:(action:NoteAction,focus?:boolean)=>boolean;
}>;

export function noteToolState(editor:EditorSession,ref?:ElementNoteRef,editing?:ElementNoteRef){
  const target=ref&&!editor.isHidden(ref.objectId)?elementNoteTarget(editor.doc,ref):undefined;
  const locked=ref&&editor.isLocked(ref.objectId);
  const disabled=!target||!!locked&&!target.note;
  const expanded=!!ref&&editing?.objectId===ref.objectId&&editing.topicId===ref.topicId;
  const title=!target?chromeText.noteSelect:
    expanded?locked?chromeText.noteDismiss:chromeText.noteCommit:
    locked?target.note?chromeText.noteLocked:chromeText.noteUnlock:
    target.note?chromeText.noteEdit:chromeText.noteAdd;
  return {disabled,"data-dock-hint":title,"aria-label":title,"aria-expanded":expanded,"data-has-note":target?.note?"true":undefined};
}

function layerNoteAccess(editor:EditorSession,id:Id,topic=false){
  const hidden=editor.isHidden(id),locked=editor.isLocked(id);
  return {
    readOnly:hidden?tr("图层已隐藏"):locked?tr("图层已锁定"):undefined,
    canLocate:!hidden&&(!topic||!locked),
  };
}

const topicName=(topic:Topic)=>topic.text.trim()||tr("未命名主题");
function topicNoteEntry(editor:EditorSession,map:MindMap,topic:Topic,parent:Id|null|undefined):NoteEntry{
  const root=topicName(map.topics[map.rootId]);
  const context=parent?
    [tr("脑图"),root,...(parent===map.rootId?[]:[topicName(map.topics[parent])])].join(" / "):tr("脑图根主题");
  return {ref:{objectId:map.id,topicId:topic.id},name:topicName(topic),context,note:topic.note,...layerNoteAccess(editor,map.id,true)};
}

export function noteEntry(editor:EditorSession,ref:ElementNoteRef):NoteEntry|undefined{
  const item=objectById(editor.doc,ref.objectId),target=elementNoteTarget(editor.doc,ref);
  if(!item||!target)return;
  if(item.kind==="mindmap"&&!("kind" in target))return topicNoteEntry(editor,item,target,parentIndex(item).get(target.id));
  if(!("kind" in target))return;
  const endpointName=(end:Endpoint)=>{
    if(end.kind==="free")return tr("自由端");
    const node=objectById(editor.doc,end.objectId);
    if(node?.kind==="mindmap"&&end.topicId)return topicName(node.topics[end.topicId]);
    return node?layerName(node):tr("端点");
  };
  const route=target.kind==="connector"?endpointName(target.from)+" → "+endpointName(target.to):undefined;
  const context=route?tr("连接线 · ")+route:tr("流程节点");
  return {ref,name:target.label.trim()||route||tr("未命名流程节点"),context,note:target.note,...layerNoteAccess(editor,target.id)};
}

export function boardNoteEntries(editor:EditorSession):NoteEntry[]{
  const entries:NoteEntry[]=[];
  for(const id of editor.doc.order){
    const item=editor.doc.objects[id];
    if(item.kind==="mindmap"){
      for(const {topic,parentId} of walkTopics(item))if(topic.note)entries.push(topicNoteEntry(editor,item,topic,parentId));
    }else if((item.kind==="shape"||item.kind==="connector")&&item.note){
      const entry=noteEntry(editor,{objectId:id});
      if(entry)entries.push(entry);
    }
  }
  return entries;
}
