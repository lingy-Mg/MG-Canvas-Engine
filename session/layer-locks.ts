import {flowGroupOf,groupUnit} from "../core/flow-groups.ts";
import {objectAssetIds} from "../core/document.ts";
import type {BoardDocument,Id} from "../core/document.ts";
import type {ChangeSet} from "../core/history.ts";

/** Unlocked layers may reorder between locked ones. Adding or deleting other
 * layers may change an index without crossing a surviving layer. */
export function preservesLockedOrder(before:readonly Id[],after:readonly Id[],locks:ReadonlySet<Id>):boolean{
  if(!locks.size||before===after)return true;
  const bands=new Map<Id,Id|undefined>(),barriers:Id[]=[];
  let preceding:Id|undefined;
  for(const id of before){
    if(locks.has(id)){barriers.push(id);preceding=id;}
    else bands.set(id,preceding);
  }
  preceding=undefined;let index=0;
  for(const id of after){
    if(locks.has(id)){
      if(barriers[index++]!==id)return false;
      preceding=id;
    }else if(bands.has(id)&&bands.get(id)!==preceding)return false;
  }
  return index===barriers.length;
}
function preservesProgramScopes(before:BoardDocument,after:BoardDocument,locks:ReadonlySet<Id>){
  const prior=before.automation?.nodes,next=after.automation?.nodes;
  for(const id of new Set([...Object.keys(prior??{}),...Object.keys(next??{})])){
    if(before.objects[id]||after.objects[id]||prior?.[id]===next?.[id])continue;
    const scope=new Set([...groupUnit(before,id),...groupUnit(after,id),
      ...prior?.[id]?.members??[],...next?.[id]?.members??[]]);
    for(const member of scope){
      if(locks.has(member))return false;
      if(before.objects[member]||after.objects[member])continue;
      for(const child of before.flowGroups?.members[member]??after.flowGroups?.members[member]??
        prior?.[member]?.members??next?.[member]?.members??[])scope.add(child);
    }
  }
  return true;
}
/** Check the completed proposal, including implicit group dissolution and
 * connector detachment. A bound endpoint may still follow its node on screen. */
export function preservesLayerLocks(before:BoardDocument,after:BoardDocument,change:ChangeSet,locks:ReadonlySet<Id>):boolean{
  if(!locks.size)return true;
  for(const ids of [change.updated,change.removed,change.added])if(ids.some(id=>locks.has(id)))return false;
  if(change.automationChanged&&!preservesProgramScopes(before,after,locks))return false;
  if(change.groupsChanged||change.assetsChanged.length){
    const assets=new Set(change.assetsChanged),checkedGroups=new Set<Id>();
    for(const id of locks){
      if(change.groupsChanged){
        let child=id;
        while(true){
          const group=flowGroupOf(before,child);
          if(group!==flowGroupOf(after,child))return false;
          if(!group||checkedGroups.has(group))break;
          const old=before.flowGroups!.members[group],next=after.flowGroups!.members[group];
          if(old.length!==next.length||old.some((node,i)=>node!==next[i]))return false;
          checkedGroups.add(group);child=group;
        }
      }
      if(objectAssetIds(before.objects[id]).some(asset=>assets.has(asset)))return false;
    }
  }
  return !change.orderChanged||preservesLockedOrder(before.order,after.order,locks);
}
