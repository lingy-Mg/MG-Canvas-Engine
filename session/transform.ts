import type { BoardDocument, BoardObject, Connector, Endpoint, Id, MindMap } from "../core/document.ts";
import type { Point, Rect } from "../core/geometry.ts";
import {flowGroupOf} from "../core/flow-groups.ts";
import { gridPoint } from "../core/geometry.ts";
import type { Patch } from "../core/history.ts";
import {incidentConnectorIds} from "../core/history.ts";

type MovingPins=Readonly<{from:boolean;to:boolean;waypoints:ReadonlySet<number>}>;
export type MovePlan = Readonly<{ movers: readonly BoardObject[]; connectors: readonly Connector[];partialRoutes?:ReadonlyMap<Id,MovingPins> }>;
export type MovePreview = Readonly<{ ids: readonly Id[]; objects: ReadonlyMap<Id, BoardObject> }>;
export type ObjectCopies = MovePreview & {automationPatches?:readonly Patch[];outlineGroups?:ReadonlyMap<Id,Id>;groupPatch?:Extract<Patch,{op:"setFlowGroups"}>};
const shifted=(p:Point,d:Point):Point=>({x:p.x+d.x,y:p.y+d.y});

export function objectOrigin(object:BoardObject):Point|undefined {
  return object.kind==="connector"?undefined:object.kind==="mindmap"?object.origin:object.at;
}

/** Translate the entire selection once, using editable origins rather than stroke extents. */
export function moveGridOrigin(plan:MovePlan):Point|undefined{
  let anchor:Point|undefined;
  for(const item of plan.movers){
    const p=objectOrigin(item);
    if(p)anchor=anchor?{x:Math.min(anchor.x,p.x),y:Math.min(anchor.y,p.y)}:p;
  }
  if(anchor)return anchor;
  const line=plan.connectors[0];
  if(line?.from.kind==="free")return line.from.point;
  if(line?.to.kind==="free")return line.to.point;
}

function collectAnchors(document:BoardDocument,selectedIds:ReadonlySet<Id>,hidden?:ReadonlySet<Id>){
  const movers: BoardObject[]=[];
  const movingAnchors=new Set<Id>();
  let selectedLine=false;
  for(const id of selectedIds){
    const object=document.objects[id];
    if(!object||hidden?.has(id))continue;
    if(object.kind==="connector"){selectedLine=true;continue;}
    movingAnchors.add(id);
    movers.push(object);
  }
  return {movers,movingAnchors,selectedLine};
}
function relatedLines(document:BoardDocument,selectedIds:ReadonlySet<Id>,incident:(id:Id)=>Iterable<Id>|undefined){
  const linked=new Set<Connector>();
  for(const id of selectedIds){
    const item=document.objects[id];
    if(item?.kind==="connector")linked.add(item);
    for(const key of incident(id)??[])linked.add(document.objects[key] as Connector);
  }
  return linked;
}
function movingPins(object:Connector,from:boolean,to:boolean,inside:(point:Point)=>boolean):MovingPins|undefined{
  // A crossing line keeps its remote end and outside bends fixed. Bound ends follow their owners.
  const waypoints=new Set<number>();
  object.waypoints.forEach((p,i)=>{if(inside(p))waypoints.add(i);});
  if(from&&object.from.kind==="free"||to&&object.to.kind==="free"||waypoints.size)return {from,to,waypoints};
}

function movingEnds(line:Connector,selectedIds:ReadonlySet<Id>,movingAnchors:ReadonlySet<Id>,inside:(p:Point)=>boolean){
  const from=line.from.kind==="anchor"?movingAnchors.has(line.from.objectId):inside(line.from.point);
  const to=line.to.kind==="anchor"?movingAnchors.has(line.to.objectId):inside(line.to.point);
  const wholeSelection=selectedIds.has(line.id)&&(line.from.kind==="free"||from)&&(line.to.kind==="free"||to);
  return {from,to,wholeSelection};
}

/** An indexed caller supplies its incident and explicitly selected connectors.
 * Other callers use the same eligibility rules against the document. */
export function planMove(document:BoardDocument,selected:Iterable<Id>,related?:Iterable<Connector>,hidden?:ReadonlySet<Id>,
  areas:readonly Rect[]=[],incident:(id:Id)=>Iterable<Id>|undefined=id=>incidentConnectorIds(document,id)):MovePlan {
  const selectedIds = new Set(selected);
  const {movers,movingAnchors,selectedLine}=collectAnchors(document,selectedIds,hidden);
  const connectors:Connector[]=[];
  if(!movingAnchors.size&&!selectedLine&&!areas.length)return {movers,connectors};
  if(!related&&!areas.length)related=relatedLines(document,selectedIds,incident);
  const inside=(p:Point)=>areas.some(({min,max})=>min.x<=p.x&&p.x<=max.x&&min.y<=p.y&&p.y<=max.y);
  const partialRoutes=new Map<Id,MovingPins>();
  const candidates=related?[...related]:Object.values(document.objects);
  for(const object of candidates){
    if(object.kind!=="connector"||hidden?.has(object.id)||movingAnchors.has(object.id))continue;
    // A free line in a group that straddles a section must stay with its siblings.
    if(areas.length&&!selectedIds.has(object.id)&&object.from.kind==="free"&&object.to.kind==="free"&&flowGroupOf(document,object.id))continue;
    const {from,to,wholeSelection}=movingEnds(object,selectedIds,movingAnchors,inside);
    if(wholeSelection||from&&to){
      movingAnchors.add(object.id);
      if(!partialRoutes.delete(object.id))connectors.push(object);
      // Revisit dependents once their parent translates, regardless of layer order.
      for(const key of incident(object.id)??[])candidates.push(document.objects[key] as Connector);
      continue;
    }
    if(!areas.length||!from&&!to)continue;
    const pins=movingPins(object,from,to,inside);
    if(pins){
      if(!partialRoutes.has(object.id))connectors.push(object);
      partialRoutes.set(object.id,pins);
    }
  }
  return partialRoutes.size?{movers,connectors,partialRoutes}:{movers,connectors};
}

export function moveObjects(plan:MovePlan, delta:Point):ReadonlyMap<Id,BoardObject>{
  const out=new Map<Id,BoardObject>();
  delta=gridPoint(delta);
  if(!Number.isFinite(delta.x)||!Number.isFinite(delta.y)||(!delta.x&&!delta.y))return out;
  for(const item of plan.movers){
    if(item.kind==="mindmap")out.set(item.id,{...item,origin:shifted(item.origin,delta)});
    else if(item.kind!=="connector")out.set(item.id,{...item,at:shifted(item.at,delta)});
  }
  const endpoint=(e:Endpoint):Endpoint=>e.kind==="free"?{...e,point:shifted(e.point,delta)}:e;
  for(const line of plan.connectors){
    if(line.from.kind!=="free"&&line.to.kind!=="free"&&!line.waypoints.length)continue;
    const parts=plan.partialRoutes?.get(line.id);
    out.set(line.id,{...line,from:!parts||parts.from?endpoint(line.from):line.from,to:!parts||parts.to?endpoint(line.to):line.to,
      waypoints:line.waypoints.map((p,i)=>!parts||parts.waypoints.has(i)?shifted(p,delta):p)});
  }
  return out;
}

/** Position fields specify the root center in world coordinates. Keep all topic data shared. */
export function planMapOrigin(map:MindMap,x:number|undefined,y:number|undefined):ReadonlyMap<Id,BoardObject>|undefined{
  if(x===undefined||y===undefined||!Number.isFinite(x)||!Number.isFinite(y))return;
  const origin=gridPoint({x,y});
  return new Map(origin.x===map.origin.x&&origin.y===map.origin.y?[]:[[map.id,{...map,origin}]]);
}

export function movePatches(objects:ReadonlyMap<Id,BoardObject>): readonly Patch[]{
  return [...objects.values()].map(value=>({op:"putObject",value}));
}
