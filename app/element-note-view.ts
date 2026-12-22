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
  const title=!target?"请先单选一个脑图主题、流程节点或连线，再添加备注":
    expanded?locked?"收起备注":"保存并收起备注":
    locked?target.note?"查看备注（已锁定，只读）":"请先解锁元素再添加备注":
    target.note?"在画布上编辑备注":"在画布上添加备注";
  return {disabled,"data-dock-hint":title,"aria-label":title,"aria-expanded":expanded,"data-has-note":target?.note?"true":undefined};
}

function layerNoteAccess(editor:EditorSession,id:Id,topic=false){
  const hidden=editor.isHidden(id),locked=editor.isLocked(id);
  return {
    readOnly:hidden?"图层已隐藏":locked?"图层已锁定":undefined,
    canLocate:!hidden&&(!topic||!locked),
  };
}

const topicName=(topic:Topic)=>topic.text.trim()||"未命名主题";
function topicNoteEntry(editor:EditorSession,map:MindMap,topic:Topic,parent:Id|null|undefined):NoteEntry{
  const root=topicName(map.topics[map.rootId]);
  const context=parent?
    ["脑图",root,...(parent===map.rootId?[]:[topicName(map.topics[parent])])].join(" / "):"脑图根主题";
  return {ref:{objectId:map.id,topicId:topic.id},name:topicName(topic),context,note:topic.note,...layerNoteAccess(editor,map.id,true)};
}

export function noteEntry(editor:EditorSession,ref:ElementNoteRef):NoteEntry|undefined{
  const item=objectById(editor.doc,ref.objectId),target=elementNoteTarget(editor.doc,ref);
  if(!item||!target)return;
  if(item.kind==="mindmap"&&!("kind" in target))return topicNoteEntry(editor,item,target,parentIndex(item).get(target.id));
  if(!("kind" in target))return;
  const endpointName=(end:Endpoint)=>{
    if(end.kind==="free")return "自由端";
    const node=objectById(editor.doc,end.objectId);
    if(node?.kind==="mindmap"&&end.topicId)return topicName(node.topics[end.topicId]);
    return node?layerName(node):"端点";
  };
  const route=target.kind==="connector"?endpointName(target.from)+" → "+endpointName(target.to):undefined;
  const context=route?"连接线 · "+route:"流程节点";
  return {ref,name:target.label.trim()||route||"未命名流程节点",context,note:target.note,...layerNoteAccess(editor,target.id)};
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
