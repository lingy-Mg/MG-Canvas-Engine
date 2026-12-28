import {IMAGE_MIMES,isCard,objectById,type BoardObject,type Id} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import type {ClipboardFragment} from "../features/clipboard.ts";
import {isComponentOrGantt} from "../features/components.ts";
import type {TopicRef} from "../features/mindmap.ts";
import type {EditorSession} from "../session/editor.ts";

export const imageFileTypes=[...IMAGE_MIMES,".png",".jpg",".jpeg",".webp",".avif",".avifs",".gif",".bmp",".svg"].join(",");
export type PictureTarget={kind:"node";id:Id}|{kind:"topic";id:Id;topicId:Id};

// Recognize a locked destination too. It must not silently turn into a canvas paste.
export function pictureTarget(item:BoardObject|undefined,topicId?:Id):PictureTarget|undefined{
  if(item?.kind==="shape"&&!isCard(item)&&!isComponentOrGantt(item))return {kind:"node",id:item.id};
  if(item?.kind==="mindmap"&&topicId&&Object.hasOwn(item.topics,topicId))return {kind:"topic",id:item.id,topicId};
}

export function editablePictureTarget(editor:EditorSession,target:PictureTarget):boolean{
  const {id}=target;
  return editor.isInEditingScope(id)&&!editor.isHidden(id)&&!editor.isLocked(id)&&!editor.groupAt(id)&&
    pictureTarget(objectById(editor.doc,id),target.kind==="topic"?target.topicId:undefined)?.kind===target.kind;
}

/** The system picker, queue and image decoder may all outlive the original selection.
 * A topic change can leave both the map id and the canvas selection unchanged. */
export function watchPictureTarget(editor:EditorSession,target:PictureTarget,focus:()=>TopicRef|undefined){
  const {generation,selectedIds,selectedTopics,lockRevision,visibilityRevision}=editor;
  const before=editor.doc.objects[target.id],topic=focus();
  return ()=>editor.generation===generation&&editor.doc.objects[target.id]===before&&
    editor.selectedIds===selectedIds&&editor.selectedTopics===selectedTopics&&focus()===topic&&
    editor.lockRevision===lockRevision&&editor.visibilityRevision===visibilityRevision&&editablePictureTarget(editor,target);
}

export function picturePaste(editor:EditorSession,topic:TopicRef|undefined,files:readonly File[],
    fragment:ClipboardFragment|undefined,pasteAt:Point|undefined,isPicture:(file:File)=>boolean){
  if(pasteAt||editor.selectedIds.length!==1||editor.selectedElementCount!==1)return;
  const id=editor.selectedIds[0],target=pictureTarget(editor.doc.objects[id],topic?.mapId===id?topic.topicId:undefined);
  if(!target)return;
  // Editable objects take precedence over any PNG/SVG preview. Only a single
  // independent image may contribute its original bytes, including a pending copy.
  if(fragment){
    const {document,assets}=fragment;
    if(fragment.topic||document.order.length!==1)return;
    const item=document.objects[document.order[0]];
    if(item.kind!=="image")return;
    const source=assets.find(a=>a.meta.id===item.assetId)?.bytes;
    if(source)return {target,source};
  }else if(files.length===1&&isPicture(files[0]))return {target,source:files[0]};
}
