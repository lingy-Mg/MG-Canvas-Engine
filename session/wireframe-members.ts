import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import {groupUnit,selectionGroupOf} from "../core/flow-groups.ts";
import {boxIntersectsRect,worldToLocal,type Box,type Rect} from "../core/geometry.ts";
import type {ChangeSet,Patch} from "../core/history.ts";
import {wireframeList} from "../features/wireframe-content.ts";
import type {WireframeInfo} from "../features/wireframes.ts";
import {alignmentBounds,projectGeometry} from "../scene/board.ts";

function translated(a:BoardObject,b:BoardObject){
  if(a.kind==="connector"||b.kind==="connector"){
    if(a.kind!=="connector"||b.kind!=="connector")return false;
    return (["from","to"] as const).some(side=>{
      const start=a[side],end=b[side];
      return start.kind==="free"&&end.kind==="free"&&(start.point.x!==end.point.x||start.point.y!==end.point.y);
    });
  }
  const start=a.kind==="mindmap"?a.origin:a.at,end=b.kind==="mindmap"?b.origin:b.at;
  return start.x!==end.x||start.y!==end.y;
}

function contains(box:Box,{min,max}:Rect){
  return [min,max,{x:min.x,y:max.y},{x:max.x,y:min.y}].every(p=>{
    const {x,y}=worldToLocal(p,box);
    return x>=-1e-6&&x<=box.width+1e-6&&y>=-1e-6&&y<=box.height+1e-6;
  });
}

function overlaps(box:Box,{min,max}:Rect){
  // Straight horizontal and vertical paths can have zero area.
  return boxIntersectsRect(box,{min,max:{x:Math.max(min.x+1e-6,max.x),y:Math.max(min.y+1e-6,max.y)}});
}

function candidateUnits(doc:BoardDocument,ids:Iterable<Id>,chrome:Set<Id>,hidden:ReadonlySet<Id>,fixed:Set<WireframeInfo>,owners:Map<Id,WireframeInfo>){
  const units=new Map<Id,readonly Id[]>(),candidates:Id[]=[];
  for(const id of ids){
    if(chrome.has(id)||hidden.has(id))continue;
    const group=selectionGroupOf(doc,id),key=group??id;
    if(units.has(key))continue;
    const unit=group?groupUnit(doc,group):[id];
    if(unit.some(key=>chrome.has(key)||hidden.has(key)||doc.objects[key].kind==="section"||fixed.has(owners.get(key)!)))continue;
    units.set(key,unit);
    for(const key of unit)candidates.push(key);
  }
  return {units,candidates};
}

function removeOrphanFrames(before:BoardDocument,doc:BoardDocument,frames:readonly WireframeInfo[],patches:Patch[]){
  const valid=new Set(frames.map(f=>f.outline.id));
  for(const frame of wireframeList(before)){
    const path=doc.objects[frame.outline.id];
    if(path?.kind!=="path"||!path.wireframe||valid.has(path.id))continue;
    const {wireframe,...value}=path;
    patches.push({op:"putObject",value});
  }
}

/** Resolve membership from the validated drop, never from a transient preview.
 * Only enabling follow scans existing artwork. Moving or shrinking the frame
 * itself must neither pick up neighbours nor release hidden contents. */
export function wireframeMembershipPatches(before:BoardDocument,doc:BoardDocument,change:ChangeSet,
  hidden:ReadonlySet<Id>,editable:(id:Id)=>boolean):Patch[]{
  const patches:Patch[]=[];
  const frames=wireframeList(doc),active=frames.filter(f=>f.outline.wireframe);
  if(change.groupsChanged)removeOrphanFrames(before,doc,frames,patches);
  if(!active.length)return patches;
  const changed=new Set([...change.added,...change.updated.filter(id=>translated(before.objects[id],doc.objects[id]))]);
  const enabled=new Set<WireframeInfo>(),owners=new Map<Id,WireframeInfo>(),fixed=new Set<WireframeInfo>();
  for(const frame of active){
    const previous=before.objects[frame.outline.id];
    if(previous?.kind==="path"&&!previous.wireframe)enabled.add(frame);
    if(!previous||!editable(frame.outline.id)||translated(previous,frame.outline))fixed.add(frame);
  }
  if(!changed.size&&!enabled.size||fixed.size===active.length)return patches;
  const chrome=new Set(frames.flatMap(frame=>frame.ids));
  for(const frame of active){
    for(const id of frame.outline.wireframe!.contents)owners.set(id,frame);
  }
  if(changed.size)for(const id of change.invalidatedConnectors)if(doc.objects[id])changed.add(id);
  const {units,candidates}=candidateUnits(doc,enabled.size?doc.order:changed,chrome,hidden,fixed,owners);
  if(!candidates.length)return patches;
  const bounds=new Map(projectGeometry(doc,undefined,candidates).map(row=>[row.id,alignmentBounds(doc.objects[row.id],row.bounds)]));
  const updates=new Map<WireframeInfo,Set<Id>>();
  function contents(frame:WireframeInfo){
    let members=updates.get(frame);
    if(!members){members=new Set(frame.outline.wireframe!.contents);updates.set(frame,members);}
    return members;
  }
  // Prefer the smallest containing frame where two viewports overlap.
  const destinations=active.filter(f=>!fixed.has(f)).sort((a,b)=>
    a.content.width*a.content.height-b.content.width*b.content.height);
  for(const unit of units.values()){
    if(unit.some(id=>!bounds.has(id)))continue;
    const moved=unit.some(id=>changed.has(id));
    const prior=owners.get(unit[0]);
    if(unit.some(id=>owners.get(id)!==prior))continue;
    if(prior){
      if(!moved||unit.some(id=>overlaps(prior.content,bounds.get(id)!)))continue;
      for(const id of unit)contents(prior).delete(id);
    }
    const next=destinations.find(frame=>(moved||enabled.has(frame))&&unit.every(id=>contains(frame.content,bounds.get(id)!)));
    if(next)for(const id of unit)contents(next).add(id);
  }
  for(const [{outline},ids] of updates){
    patches.push({op:"putObject",value:{...outline,wireframe:{...outline.wireframe,contents:[...ids]}}});
  }
  return patches;
}
