import type {BoardDocument,BoardObject,Id,MindMap} from "../core/document.ts";
import type {Point,Rect} from "../core/geometry.ts";
import {pushApart,shiftedBounds,objectGap,touches} from "../features/avoidance.ts";
import type {Obstacle,Footprint} from "../features/avoidance.ts";
import type {DrawGroup} from "./board.ts";
import type {SceneProjection} from "./projector.ts";
import {SceneGrid} from "./spatial-grid.ts";

type Geometry=Pick<typeof import("../core/flow-groups.ts"),"groupUnit"|"selectionGroupOf">&
  Pick<typeof import("../core/geometry.ts"),"boxBounds"|"shapeOutlinePoints">&
  Pick<typeof import("./board.ts"),"projectGeometry"|"mergeBounds">;

export function solid(item:BoardObject){
  return item.kind!=="connector"&&item.kind!=="section"&&item.kind!=="ink"&&
    (item.kind!=="path"||item.closed&&!!item.fill&&item.fill!=="transparent");
}
function mapChanged(a:MindMap,b:MindMap){
  return a.origin.x!==b.origin.x||a.origin.y!==b.origin.y||
    a.boardTransform!==b.boardTransform||a.topics!==b.topics||a.layout!==b.layout||a.structureOptions!==b.structureOptions||
    a.spacing!==b.spacing||a.density!==b.density||a.scale!==b.scale||a.skin!==b.skin||a.fishboneDirection!==b.fishboneDirection;
}
export function geometryChanged(a:BoardObject|undefined,b:BoardObject){
  if(!solid(b)||a===b)return false;
  if(!a||a.kind!==b.kind)return true;
  if(b.kind==="mindmap"&&a.kind==="mindmap")return mapChanged(a,b);
  if(b.kind==="path"||!("width" in a)||!("width" in b))return true;
  return a.at.x!==b.at.x||a.at.y!==b.at.y||a.width!==b.width||a.height!==b.height||a.rotation!==b.rotation||
    (b.kind==="shape"&&a.kind==="shape"&&(a.shape!==b.shape||a.strokeWidth!==b.strokeWidth))||
    (b.kind==="text"&&a.kind==="text"&&(a.text!==b.text||a.fontSize!==b.fontSize));
}
export type Footprints=WeakMap<DrawGroup,readonly Footprint[]>;
export function footprint(item:BoardObject,g:DrawGroup,geometry:Geometry,cache?:Footprints):readonly Footprint[]{
  const cached=cache?.get(g);if(cached)return cached;
  const {boxBounds,shapeOutlinePoints}=geometry;
  const parts:Footprint[]=[];
  if(item.kind==="mindmap"&&(g.topicCount??0)<=4096){
    for(const p of g.items)if(p.kind==="box"||p.kind==="image"||p.kind==="nodeLabel"&&!p.topicId||p.kind==="tableGrid"){
      const r=boxBounds(p.box);
      const pad=p.kind==="box"?(p.strokeWidth??0)/2:0;
      parts.push(pad?shiftedBounds(r,{x:0,y:0},pad):r);
    }
  }else if(item.kind==="shape"&&!item.content&&(item.rotation||item.shape!=="rect")){
    parts.push({...g.bounds,outline:shapeOutlinePoints(item,item.shape),stroke:(item.strokeWidth??2)/2});
  }else if("rotation" in item&&item.rotation&&item.kind!=="text"&&item.kind!=="shape"){
    parts.push({...g.bounds,outline:shapeOutlinePoints(item,"rect")});
  }
  if(!parts.length)parts.push(g.bounds);
  cache?.set(g,parts);
  return parts;
}
export type AvoidContext={doc:BoardDocument;scene:SceneProjection;geometry:Geometry;scope?:Id;cache?:Footprints;protected:(id:Id)=>boolean};
type Unit=Obstacle&{members:readonly Id[]};
export type Displacement=Readonly<{ids:readonly Id[];delta:Point}>;

/** Certify a corridor for a rigid selection once. Empty space can be reused
 * for either direction, without reading the lazy preview object dictionary. */
export function selectionCorridor(doc:BoardDocument,scene:SceneProjection,movers:readonly BoardObject[]){
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  const moving=new Set<Id>();
  for(const item of movers){
    if(doc.objects[item.id]!==item)return;
    moving.add(item.id);
    if(!solid(item))continue;
    const b=scene.group(item.id)?.bounds;
    if(!b)return;
    left=Math.min(left,b.min.x);top=Math.min(top,b.min.y);
    right=Math.max(right,b.max.x);bottom=Math.max(bottom,b.max.y);
  }
  if(left===Infinity)return ()=>true;
  const source={min:{x:left,y:top},max:{x:right,y:bottom}};
  // Query at most once per step of 256 units, even if a stationary body is
  // close. Only small candidate lists can be tested repeatedly.
  let range=-1,neighbors:Rect[]|undefined;
  return (delta:Point)=>{
    const travel=Math.max(Math.abs(delta.x),Math.abs(delta.y));
    if(travel>range){
      range=Math.ceil(travel/256)*256;
      const ids=new Set<Id>();
      neighbors=undefined;
      if(!scene.nearby(shiftedBounds(source,{x:0,y:0},range+objectGap),ids,
        {probes:16384,memberships:Math.min(250000,movers.length*5+1024)}))return false;
      const nearby:Rect[]=[];
      for(const id of ids){
        if(moving.has(id)||!solid(doc.objects[id]))continue;
        const r=scene.group(id)?.bounds;
        if(r)nearby.push(r);
        if(nearby.length>512)return false;
      }
      neighbors=nearby;
    }
    if(!neighbors)return false;
    for(const r of neighbors){
      if(r.max.x+objectGap>left+Math.min(delta.x,0)&&r.min.x<right+Math.max(delta.x,0)+objectGap&&
        r.max.y+objectGap>top+Math.min(delta.y,0)&&r.min.y<bottom+Math.max(delta.y,0)+objectGap)return false;
    }
    return true;
  };
}
/** Static membership stays in the mounted scene. The second grid holds only
 * the speculative positions, including bodies displaced beyond the viewport. */
export function displacement(ctx:AvoidContext,active:ReadonlyMap<Id,BoardObject>,travel:Point,
  removed?:ReadonlySet<Id>,sweep=false):Displacement[]|"dense"|"blocked"{
  const {doc,scene,scope}=ctx;
  const {groupUnit,selectionGroupOf,projectGeometry,mergeBounds}=ctx.geometry;
  const owner=(id:Id)=>selectionGroupOf(doc,id,scope)??id;
  const units=new Map<Id,Unit>(),overlay=new SceneGrid(),overrides=new Map<Id,Rect>();
  const relocate=(unit:Obstacle,d:Point)=>{
    const old=overrides.get(unit.id);
    if(old)overlay.remove(unit.id,old);
    let area:Rect|undefined;
    for(const r of unit.parts)area=mergeBounds(area,shiftedBounds(r,d,objectGap));
    if(area){overrides.set(unit.id,area);overlay.add(unit.id,area);}
  };
  const changed=[...active.keys()].filter(id=>geometryChanged(doc.objects[id],active.get(id)!));
  if(!changed.length||changed.length===doc.order.length&&changed.every(id=>!!doc.objects[id]))return [];
  if(changed.length>4096)return "dense";
  const projected=projectGeometry(doc,{objects:active},changed);
  const parts:Footprint[]=[];
  for(const g of projected){
    const item=active.get(g.id)!;
    parts.push(...footprint(item,g,ctx.geometry));
    if(parts.length>4096)return "dense";
  }
  if(!parts.length)return [];
  const root={id:owner(changed[0]),parts,fixed:true,members:changed};
  for(const id of changed)units.set(owner(id),root);
  relocate(root,{x:0,y:0});
  // A hot bucket must be rejected before collecting thousands of IDs.
  const budget={probes:16384,memberships:32768};
  const near=(area:Rect)=>{
    const ids=new Set<Id>(),local=new Set<Id>();
    const portion={probes:Math.min(512,budget.probes),memberships:Math.min(1024,budget.memberships)};
    const {probes,memberships}=portion;
    if(!scene.nearby(area,ids,portion)||!overlay.collect(area,overrides.size,local))return;
    budget.probes-=probes-portion.probes;budget.memberships-=memberships-portion.memberships;
    const hits=new Set<Unit>();
    for(const key of local)hits.add(units.get(key)!);
    for(const id of ids){
      const item=doc.objects[id];
      if(removed?.has(id)||!solid(item))continue;
      const key=owner(id);
      if(overrides.has(key))continue;
      let unit=units.get(key);
      if(!unit){
        const members=key===id?[id]:groupUnit(doc,key);
        if(members.length>4096)return;
        const parts:Footprint[]=[];
        for(const member of members){
          const object=doc.objects[member],group=scene.group(member);
          if(group&&solid(object))parts.push(...footprint(object,group,ctx.geometry,ctx.cache));
          if(parts.length>4096)return;
        }
        unit={id:key,members,parts,fixed:members.some(ctx.protected)};
        units.set(key,unit);
      }
      hits.add(unit);
    }
    return hits;
  };
  const result=pushApart([root],near,travel,relocate,sweep);
  if(typeof result==="string")return result;
  return Array.from(result,([key,delta])=>({ids:units.get(key)!.members,delta}));
}

function unitFootprint(ctx:AvoidContext,members:readonly Id[]){
  const {doc,scene}=ctx,{mergeBounds}=ctx.geometry;
  const parts:Footprint[]=[];
  let bounds:Rect|undefined;
  for(const member of members){
    const g=scene.group(member),item=doc.objects[member];
    if(!g||!solid(item))continue;
    parts.push(...footprint(item,g,ctx.geometry));bounds=mergeBounds(bounds,g.bounds);
  }
  return {parts,bounds};
}

/** Explicit cleanup reserves fixed objects first, then accepts whole groups
 * in paint order. Yield between units so a stale session can abandon the job. */
export function* separateOverlaps(ctx:AvoidContext,selected:readonly Id[]):Generator<void,Displacement[]|"blocked">{
  const {doc,scene,scope}=ctx,chosen=new Set(selected);
  const {groupUnit,selectionGroupOf}=ctx.geometry;
  const grid=new SceneGrid(),placed=new Map<Id,{parts:readonly Footprint[];at:Point}>();
  const moves:Displacement[]=[],seen=new Set<Id>();
  // Consecutive identical boxes used to retry all occupied positions. Extend
  // a square of slots instead, still verifying every slot against the grid.
  let stack:Rect|undefined,slot=0;
  const origin={x:0,y:0};
  function startSlot(bounds:Rect,canStack:boolean){
    let at=origin;
    if(canStack){
      if(stack&&bounds.min.x===stack.min.x&&bounds.min.y===stack.min.y&&
          bounds.max.x===stack.max.x&&bounds.max.y===stack.max.y){
        const edge=Math.floor(Math.sqrt(++slot)),i=slot-edge*edge;
        at={x:(i<edge?edge:i-edge)*Math.ceil(bounds.max.x-bounds.min.x+objectGap),
            y:(i<edge?i:edge)*Math.ceil(bounds.max.y-bounds.min.y+objectGap)};
      }else{stack=bounds;slot=0;}
    }else stack=undefined;
    return at;
  }
  for(const fixed of [true,false]){
    seen.clear();
    for(const id of doc.order){
      yield;
      if(!solid(doc.objects[id])||!scene.group(id))continue;
      const key=selectionGroupOf(doc,id,scope)??id;
      if(seen.has(key))continue;
      seen.add(key);
      const members=key===id?[id]:groupUnit(doc,key);
      const pinned=members.some(ctx.protected)||!!chosen.size&&!members.some(k=>chosen.has(k));
      if(pinned!==fixed)continue;
      const {parts,bounds}=unitFootprint(ctx,members);
      if(!bounds)continue;
      let at=startSlot(bounds,!pinned&&parts.length===1&&parts[0]===bounds);
      for(let attempt=0;;attempt++){
        if(attempt>1024)return "blocked";
        const ids=new Set<Id>();
        if(!grid.collect(shiftedBounds(bounds,at,objectGap),placed.size,ids))return "blocked";
        let right=0,down=0,checks=0;
        for(const neighbor of ids){
          const b=placed.get(neighbor)!;
          for(const r of parts)for(const s of b.parts){
            if(++checks%512===0)yield;
            if(!touches(r,at,s,b.at))continue;
            if(pinned){
              if(!chosen.size||members.some(k=>chosen.has(k)))return "blocked";
              continue;
            }
            right=Math.max(right,Math.ceil(s.max.x+b.at.x+objectGap-r.min.x-at.x));
            down=Math.max(down,Math.ceil(s.max.y+b.at.y+objectGap-r.min.y-at.y));
          }
        }
        if(!right&&!down)break;
        at=at.x+right<=at.y+down?{...at,x:at.x+right}:{...at,y:at.y+down};
        yield;
      }
      if(at!==origin)moves.push({ids:members,delta:at});
      placed.set(key,{at,parts});
      grid.add(key,shiftedBounds(bounds,at));
    }
  }
  return moves;
}
