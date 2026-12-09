import {MAX_CARD_TEXT} from "../core/card.ts";
import {isCard,objectById} from "../core/document.ts";
import type {Id} from "../core/document.ts";
import {flowGroupOf} from "../core/flow-groups.ts";
import {incidentConnectorIds} from "../core/history.ts";
import type {EditorSession} from "../session/editor.ts";
import {newCard} from "./card-content.ts";
import {markdownOutline,mindMapMarkdown} from "./mindmap-markdown.ts";
import {getMap,newMindDraft,withTopicRows} from "./mindmap.ts";
import type {TopicRef} from "./mindmap.ts";

export function convertMindMapToMarkdown(editor:EditorSession,id:Id):boolean{
  if(editor.busy||editor.isLocked(id)||editor.isHidden(id))return false;
  const map=getMap(editor,id);
  if(!map)return false;
  if(incidentConnectorIds(editor.doc,id).length)throw new Error("请先解除脑图的连线。");
  const source=mindMapMarkdown(map,map.rootId,MAX_CARD_TEXT);
  // Check the outline import limits before replacing the editable tree.
  markdownOutline(source);
  const card={...newCard("markdown",map.origin,source),id};
  return editor.commitEdit({label:"脑图转换为 Markdown 文档",patches:[{op:"putObject",value:card}]},editor.generation,[id]);
}

export function convertMarkdownToMindMap(editor:EditorSession,id:Id):TopicRef|undefined{
  if(editor.busy||editor.isLocked(id)||editor.isHidden(id))return;
  const card=objectById(editor.doc,id);
  if(!isCard(card)||card.content.kind!=="markdown")return;
  if(flowGroupOf(editor.doc,id))throw new Error("请先取消 Markdown 文档所在的流程分组。");
  if(incidentConnectorIds(editor.doc,id).length)throw new Error("请先解除 Markdown 文档的连线。");
  const map=withTopicRows(newMindDraft(editor,card.at,id).map,markdownOutline(card.label,true));
  if(!map)throw new Error("Markdown 文档中没有可转换的主题。");
  if(editor.commitEdit({label:"Markdown 文档转换为脑图",patches:[{op:"putObject",value:map}]},editor.generation,[id])){
    return {mapId:id,topicId:map.rootId};
  }
}
