import {isCard,isGantt,type BoardDocument,type BoardObject,type Id,type MindMap} from "../core/document.ts";
import {isTextFamily,type TextFamily} from "../core/text-style.ts";
import {withTopicAppearances} from "./mindmap.ts";
import {branchSelection} from "./mindmap-branches.ts";
import {fittedCard} from "./card-content.ts";
import {planTextStyle} from "./standalone.ts";
import {formatCells,rangeFormatting} from "./table.ts";

type TopicSelection=ReadonlyMap<Id,ReadonlySet<Id>>;
export type MindFontScope="topic"|"branch"|"map";

export function mindFontTopics(map:MindMap,topicId:Id,scope:MindFontScope):TopicSelection{
  if(scope==="map")return new Map();
  const selected=new Set([topicId]);
  const ids=scope==="branch"?branchSelection(map,selected)?.all:selected;
  return new Map([[map.id,ids??new Set<Id>()]]);
}

function fontTarget(item?:BoardObject){
  switch(item?.kind){
    case "shape":return item.content?.kind==="tier"||item.content?.kind==="calculator"||item.content?.kind==="todo"||isGantt(item)?undefined:item;
    case "text":case "connector":case "mindmap":case "table":case "calendar":case "section":return item;
  }
}

export function hasFont(item:BoardObject){
  return !!fontTarget(item);
}

/** A map selection covers all topics, including folded branches. A topic selection is explicit. */
export function selectionFamily(doc:BoardDocument,ids:readonly Id[],topics:TopicSelection){
  let first:TextFamily|undefined;
  function match(family:TextFamily="system"){
    first??=family;
    return first===family;
  }
  for(const id of ids){
    const item=fontTarget(doc.objects[id]);
    if(!item)continue;
    if(item.kind==="mindmap"){
      for(const key of topics.get(id)??Object.keys(item.topics)){
        if(!match(item.topics[key].appearance?.fontFamily))return;
      }
    }else if(item.kind==="table"){
      const format=rangeFormatting(item);
      if(format.mixed.has("fontFamily")||!match(format.appearance.fontFamily))return;
    }else if(isCard(item)){
      if(!match(item.content.fontFamily))return;
    }else if(!match(item.fontFamily))return;
  }
  return first;
}

function withFont<T extends {fontFamily?:TextFamily}>(style:T,fontFamily:TextFamily):T{
  if((style.fontFamily??"system")===fontFamily)return style;
  const next:T={...style,fontFamily};
  if(fontFamily==="system")delete next.fontFamily;
  return next;
}

export function planSelectionFont(doc:BoardDocument,ids:readonly Id[],topics:TopicSelection,fontFamily:TextFamily){
  if(!isTextFamily(fontFamily))return;
  const changes=new Map<Id,BoardObject>();
  for(const id of ids){
    const item=fontTarget(doc.objects[id]);
    if(!item)continue;
    let next:BoardObject|undefined=item;
    if(item.kind==="mindmap"){
      next=withTopicAppearances(item,topics.get(id)??Object.keys(item.topics),style=>withFont(style??{},fontFamily));
    }else if(item.kind==="table")next=formatCells(item,undefined,{fontFamily});
    else if(isCard(item)){
      const content=withFont(item.content,fontFamily);
      if(content!==item.content)next=fittedCard({...item,content});
    }else if(item.kind==="text"){
      if((item.fontFamily??"system")!==fontFamily)next=planTextStyle(item,{...item,fontFamily});
    }else next=withFont(item,fontFamily);
    if(!next)return;
    if(next!==item)changes.set(id,next);
  }
  return changes;
}
