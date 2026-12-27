import type {Id,MindMap,Topic} from "../core/document.ts";
import type {EditorSession} from "../session/editor.ts";
import {isDirectionalMindLayout} from "../core/document.ts";
import {layoutIndex,layoutMap,parentIndex} from "./mindmap-layout.ts";
import {mindSpacing} from "./mindmap-density.ts";
import {canvasOrder} from "./mindmap-navigation.ts";
import {canvasSiblings,getMap,planTopicMove,revealTopicPath,withBranchLayout,type TopicRef,type TopicDrop} from "./mindmap.ts";

/** Depth is relative to the chosen topic. Leave hidden descendants untouched
 * so opening an individual branch later restores its previous detail. */
export function withVisibleDepth(map:MindMap,rootId:Id,limit?:number):MindMap{
  if(!Object.hasOwn(map.topics,rootId)||limit!==undefined&&(!Number.isSafeInteger(limit)||limit<0))return map;
  const pending=[{id:rootId,depth:0}];
  let topics:Record<Id,Topic>|undefined;
  while(pending.length){
    const {id,depth}=pending.pop()!,topic=map.topics[id];
    if(!topic.childIds.length)continue;
    const collapsed=depth===limit;
    if(collapsed!==topic.collapsed){
      topics??={...map.topics};
      topics[id]={...topic,collapsed};
    }
    if(!collapsed)for(const child of topic.childIds)pending.push({id:child,depth:depth+1});
  }
  return topics?{...map,topics}:map;
}

/** Balance visible heights, not just the number of branches. Keep the native
 * outline and color slots intact. Only an explicit command changes sides. */
export function withBalancedSides(map:MindMap,rootId=map.rootId):MindMap{
  const root=map.topics[rootId],layout=rootId===map.rootId?map.layout:root?.branchStructure?.layout;
  if(!root||root.childIds.length<2||!isDirectionalMindLayout(layout))return map;
  const base=rootId===map.rootId?map.layout==="balanced"?map:{...map,layout:"balanced" as const}:
    withBranchLayout(map,rootId,"balanced")!;
  const gap=mindSpacing(base)*(base.scale??1);
  function measure(source:MindMap){
    const path=revealTopicPath(source,rootId);
    const visible=root.collapsed?{...path,topics:{...path.topics,[rootId]:{...path.topics[rootId],collapsed:false}}}:path;
    const boxes=layoutIndex(layoutMap(visible));
    const ranges={left:{min:Infinity,max:-Infinity},right:{min:Infinity,max:-Infinity}};
    const branches=root.childIds.map((id,i)=>{
      let top=Infinity,bottom=-Infinity;
      const pending=[id];
      while(pending.length){
        const row=boxes.get(pending.pop()!);
        if(!row)continue;
        const {box,topic}=row;
        top=Math.min(top,box.at.y);bottom=Math.max(bottom,box.at.y+box.height);
        if(!topic.collapsed)for(const child of topic.childIds)pending.push(child);
      }
      const prior=source.topics[id].side??(i%2?"left":"right");
      const range=ranges[prior];
      range.min=Math.min(range.min,top);range.max=Math.max(range.max,bottom);
      return {id,i,prior,height:Math.max(1,bottom-top)+gap};
    });
    const span=({min,max}:typeof ranges.left)=>Math.max(0,max-min);
    return {branches,difference:Math.abs(span(ranges.left)-span(ranges.right))};
  }
  const {branches,difference}=measure(base);
  if(difference<.01)return base;
  const sum={left:0,right:0};
  let topics:Record<Id,Topic>|undefined;
  for(const {id,prior,height} of branches.sort((a,b)=>b.height-a.height||a.i-b.i)){
    const topic=base.topics[id];
    const side=sum.right===sum.left?prior:sum.right<sum.left?"right":"left";
    sum[side]+=height;
    if(side!==prior){
      topics??={...base.topics};topics[id]={...topic,side};
    }
  }
  if(!topics)return base;
  // Account for actual layout gaps and mixed structures before applying a heuristic.
  const next={...base,topics};
  return measure(next).difference<difference-.01?next:base;
}

/** On the canvas, use the same neighboring topic as the visible reorder
 * controls. Never indent under a hidden sibling on the opposite side. */
export function levelDrop(map:MindMap,id:Id,indent:boolean):TopicDrop|undefined{
  const parent=parentIndex(map).get(id);
  if(!parent)return;
  if(!indent)return parent===map.rootId?undefined:{target:parent,place:canvasOrder(map,parent).reverse?"before":"after"};
  const peers=canvasSiblings(map,id),previous=peers[peers.indexOf(id)-1];
  if(previous)return {target:previous,place:"child"};
}

export function changeTopicLevel(editor:EditorSession,{mapId,topicId}:TopicRef,indent:boolean):boolean{
  if(editor.busy||editor.isLocked(mapId)||editor.isHidden(mapId))return false;
  const map=getMap(editor,mapId),drop=map&&levelDrop(map,topicId,indent);
  if(!map||!drop)return false;
  const next=planTopicMove(map,topicId,drop);
  return !!next&&next!==map&&editor.commitEdit({label:indent?"降级为子主题":"提升一级",
    patches:[{op:"putObject",value:next}]},editor.generation,[mapId]);
}
