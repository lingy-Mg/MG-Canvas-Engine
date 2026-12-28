import type {Id,MindMap} from "../core/document.ts";
import {STRUCTURE_CHOICES,type MindStructureOptions} from "../core/mind-structure.ts";
import {withBranchOption,withMindStructureOption} from "../features/mindmap.ts";

const layoutOptions:Partial<Record<MindMap["layout"],readonly (keyof MindStructureOptions)[]>>={
  tree:["treeDirection"],logic:["logicDirection"],org:["orgDirection"],bracket:["bracketDirection"],
  grid:["gridAlignment","gridColumns"],fishbone:["fishboneDirection","fishboneFlow"],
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

/** A preset describes the visible cut. Folded descendants still contribute
 * to the number of available levels, but cannot change the current preset. */
export function mindDepthState(map:MindMap,root:Id){
  const pending=[{id:root,depth:0,shown:true}];
  let cut:number|undefined,open=-1,mixed=false,visible=0,total=0,deepest=0;
  while(pending.length){
    const {id,depth,shown}=pending.pop()!,topic=map.topics[id];
    total++;
    if(shown)visible++;
    deepest=Math.max(deepest,depth);
    if(!topic.childIds.length)continue;
    if(shown){
      if(topic.collapsed){
        if(cut!==undefined&&cut!==depth)mixed=true;
        cut=depth;
      }else open=Math.max(open,depth);
    }
    for(const child of topic.childIds)pending.push({id:child,depth:depth+1,shown:shown&&!topic.collapsed});
  }
  const choice=cut===undefined?"all":mixed||open>=cut?"":String(cut);
  return {choice,visible,total,deepest};
}
