import type {Id,MindMap} from "../core/document.ts";
import {STRUCTURE_CHOICES,type MindStructureOptions} from "../core/mind-structure.ts";
import {withBranchOption,withMindStructureOption} from "../features/mindmap.ts";

const layoutOptions:Partial<Record<MindMap["layout"],readonly (keyof MindStructureOptions)[]>>={
  tree:["treeDirection"],logic:["logicDirection"],org:["orgDirection"],bracket:["bracketDirection"],
  grid:["gridAlignment","gridColumns"],fishbone:["fishboneDirection"],
  timeline:["timelineFlow","timelineScale","timelineTicks"],
};

/** A layout may remember settings for several other structures. Reset only
 * the visible layout, and never turn an independent branch into an inherited one. */
export function layoutOverrides(map:MindMap,root:Id){
  const whole=root===map.rootId,branch=map.topics[root]?.branchStructure;
  const layout=whole?map.layout:branch?.layout;
  if(!layout)return [];
  const options=whole?map.structureOptions:branch?.options;
  return (layoutOptions[layout]??[]).filter(key=>{
    const value=whole&&key==="fishboneDirection"?map.fishboneDirection:options?.[key];
    return value!==undefined&&(key==="gridColumns"||value!==STRUCTURE_CHOICES[key][0]);
  });
}

export function resetLayoutOptions(map:MindMap,root:Id):MindMap{
  let next=map;
  for(const key of layoutOverrides(map,root)){
    const change=root===map.rootId?withMindStructureOption(next,key,undefined):withBranchOption(next,root,key,undefined);
    if(!change)return map;
    next=change;
  }
  return next;
}

/** Collapse controls affect only reachable rows. Different cuts, or an open
 * branch at the same level as a cut, are a custom expansion. */
export function visibleDepthChoice(map:MindMap,root:Id):""|"0"|"1"|"2"|"3"|"all"{
  const pending=[{id:root,depth:0}];
  let cut:number|undefined,deepest=-1;
  while(pending.length){
    const {id,depth}=pending.pop()!,topic=map.topics[id];
    if(!topic.childIds.length)continue;
    if(topic.collapsed){
      if(depth>3||cut!==undefined&&cut!==depth)return "";
      cut=depth;
    }else{
      deepest=Math.max(depth,deepest);
      for(const child of topic.childIds)pending.push({id:child,depth:depth+1});
    }
    if(cut!==undefined&&cut<=deepest)return "";
  }
  return cut===undefined?"all":(["0","1","2","3"] as const)[cut];
}
