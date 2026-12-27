import {isId,isMindSummary,isRecord} from "../core/document.ts";
import type {Id,MindMap,MindSummary} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";

/** Sources are a set. Clicking them in a different order is not a history entry. */
export function putMindSummary(map:MindMap,summary:MindSummary):MindMap{
  if(!summary||!Array.isArray(summary.topicIds))return map;
  if(summary.topicIds.length&&"anchor" in summary){
    const {anchor,...rest}=summary;
    summary=rest;
  }
  if(!isMindSummary(summary,map.topics,map.rootId))return map;
  const rows=map.summaries??[],index=rows.findIndex(s=>s.id===summary.id),old=rows[index];
  const ids=new Set(summary.topicIds);
  const sameSources=old&&old.topicIds.length===ids.size&&old.topicIds.every(id=>ids.has(id));
  if(!sameSources&&ids.size<2)return map;
  if(sameSources&&old.text===summary.text&&(old.offsetY??0)===(summary.offsetY??0)&&
    old.anchor?.x===summary.anchor?.x&&old.anchor?.y===summary.anchor?.y)return map;
  const summaries=[...rows];
  summaries[old?index:rows.length]=sameSources?{...summary,topicIds:old.topicIds}:summary;
  return {...map,summaries};
}

export function removeMindSummary(map:MindMap,id:Id):MindMap{
  if(!map.summaries?.some(s=>s.id===id))return map;
  const {summaries,...rest}=map;
  return summaries.length===1?rest:{...map,summaries:summaries.filter(s=>s.id!==id)};
}

/** Deleting a topic never silently discards user-authored summary text. */
export function pruneMindSummaries(before:MindMap,after:MindMap,position?:(map:MindMap,id:Id)=>Point|undefined):MindMap{
  if(!before.summaries)return after;
  if(before.summaries===after.summaries&&before.summaries.every(s=>s.topicIds.every(id=>Object.hasOwn(after.topics,id))))return after;
  const summaries=before.summaries.map(s=>{
    const topicIds=s.topicIds.filter(id=>Object.hasOwn(after.topics,id));
    if(topicIds.length===s.topicIds.length)return s;
    if(topicIds.length)return {...s,topicIds};
    const anchor=position?.(before,s.id)??{x:before.layout==="left"?-220:220,y:s.offsetY??0};
    return {id:s.id,text:s.text,topicIds,anchor};
  });
  return {...after,summaries};
}

export function remapMindSummaries(summaries:readonly MindSummary[],ids:ReadonlyMap<Id,Id>,allocate=allocateId){
  return summaries.map(s=>({...s,id:allocate("summary"),topicIds:s.topicIds.map(id=>ids.get(id)!)}));
}

/** A topic selection may project one map into several standalone trees.
 * Keep shared annotations outside those trees until they are pasted together. */
export type SplitSummary=Readonly<{summary:MindSummary;owners:readonly Id[]}>;

/** A balanced root alternates sides by insertion slot. Trees linked by one or
 * more summaries share the first such slot, without shifting unrelated trees. */
export function summaryPasteSlots(trees:readonly MindMap[],split:readonly SplitSummary[]):number[]{
  const indices=new Map(trees.map((tree,i)=>[tree.id,i]));
  const slots=trees.map((_,i)=>i);
  function first(i:number):number{
    while(slots[i]!==i){slots[i]=slots[slots[i]];i=slots[i];}
    return i;
  }
  for(const {owners} of split){
    let slot=first(indices.get(owners[0])!);
    for(const id of owners){
      const other=first(indices.get(id)!);
      slots[Math.max(slot,other)]=Math.min(slot,other);
      slot=Math.min(slot,other);
    }
  }
  return slots.map((_,i)=>first(i));
}

export function projectedSummaries(map:MindMap,trees:readonly MindMap[],split?:SplitSummary[]):MindMap[]{
  const owner=new Map<Id,MindMap>(),local=new Map<MindMap,MindSummary[]>();
  if(map.summaries){
    for(const tree of trees)for(const id of Object.keys(tree.topics))owner.set(id,tree);
    for(const summary of map.summaries){
      const ids=summary.topicIds,tree=owner.get(ids[0]);
      if(!tree||!ids.every(id=>owner.has(id)))continue;
      if(ids.every(id=>id!==tree.rootId&&owner.get(id)===tree)){
        const list=local.get(tree)??[];list.push(summary);local.set(tree,list);
      }else split?.push({summary,owners:ids.map(id=>owner.get(id)!.id)});
    }
  }
  return trees.map(tree=>{
    const summaries=local.get(tree);
    if(summaries)return {...tree,summaries};
    if(!tree.summaries)return tree;
    const {summaries:_omitted,...rest}=tree;
    return rest;
  });
}

export function validSplitSummaries(input:unknown,trees:readonly MindMap[]):input is SplitSummary[]{
  if(!Array.isArray(input)||!input.length)return false;
  const byId=new Map(trees.map(tree=>[tree.id,tree]));
  for(const row of input){
    if(!isRecord(row)||Object.keys(row).length!==2||!Array.isArray(row.owners)||!isRecord(row.summary))return false;
    const ids=row.summary.topicIds;
    if(!Array.isArray(ids)||!ids.length||ids.length!==row.owners.length)return false;
    const topics=Object.create(null);
    for(const [i,id] of ids.entries()){
      const tree=byId.get(row.owners[i]);
      if(!tree||!isId(id)||!Object.hasOwn(tree.topics,id))return false;
      topics[id]=true;
    }
    if(!isMindSummary(row.summary,topics,""))return false;
  }
  return true;
}
