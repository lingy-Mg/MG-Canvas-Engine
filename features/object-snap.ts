import {DEFAULT_CONNECTOR_STROKE,isCard,objectAnchorPoint} from "../core/document.ts";
import type {BoardDocument,BoardObject,Id,ObjectAnchor} from "../core/document.ts";
import {pointDistance,worldToLocal,type Point} from "../core/geometry.ts";
import {incidentConnectorIds} from "../core/history.ts";
import {closestSegment,insideVector,nearestParameter,pathSegments,segmentPoint} from "../core/path-geometry.ts";
import {connectorRoutes,pointAlong,type TopicRows} from "./flow-ports.ts";
import {inkPoints} from "./ink.ts";
import {textFrame} from "./plain-text.ts";
import {sectionHeaderHeight} from "./sections.ts";

type Hit={point:Point;gap:number};
type Target=Hit&{end:ObjectAnchor};
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));

/** Nearest point on a rounded rectangle in its unrotated local frame. */
function border(p:Point,w:number,h:number,radius:number):Hit{
  const r=Math.min(radius,w/2,h/2);
  const x=clamp(p.x,r,w-r),y=clamp(p.y,r,h-r);
  const d=Math.hypot(p.x-x,p.y-y);
  if(d)return {gap:d-r,point:{x:x+(p.x-x)*r/d,y:y+(p.y-y)*r/d}};
  const inset=Math.min(x,w-x,y,h-y);
  const point=inset===x?{x:0,y}:inset===w-x?{x:w,y}:inset===y?{x,y:0}:{x,y:h};
  return {gap:-inset,point};
}

function strokeTarget(item:Extract<BoardObject,{kind:"ink"|"path"}>,point:Point,radius:number):Hit|undefined{
  if(item.kind==="path"){
    const segments=pathSegments(item),pad=item.strokeWidth/2;
    const index=closestSegment(segments,point,radius+pad);
    if(index!==undefined){
      const s=segments[index],p=segmentPoint(s,nearestParameter(s,point));
      return {point:p,gap:Math.max(0,pointDistance(point,p)-pad)};
    }
    if(item.closed&&item.fill&&insideVector(segments,point))return {point,gap:0};
    return;
  }
  const samples=inkPoints(item);
  let best:Hit|undefined;
  for(let i=0;i<samples.length;i++){
    const a=samples[i],b=samples[i+1]??a;
    const segment={from:a,to:b},t=nearestParameter(segment,point),p=segmentPoint(segment,t);
    const gap=Math.max(0,pointDistance(p,point)-(a.radius+(b.radius-a.radius)*t));
    if(gap<=radius&&(!best||gap<best.gap))best={point:p,gap};
    if(!gap)break;
  }
  return best;
}

function lineTarget(line:Extract<BoardObject,{kind:"connector"}>,path:readonly Point[],point:Point,radius:number):Target|undefined{
  let total=0,nearest=Infinity,at=0;
  for(let i=1;i<path.length;i++){
    const segment={from:path[i-1],to:path[i]},length=pointDistance(segment.from,segment.to);
    const t=nearestParameter(segment,point),gap=pointDistance(point,segmentPoint(segment,t));
    if(gap<nearest){nearest=gap;at=total+t*length;}
    total+=length;
  }
  const gap=Math.max(0,nearest-(line.strokeWidth??DEFAULT_CONNECTOR_STROKE)/2);
  if(!total||gap>radius)return;
  const along=at/total;
  return {gap,point:pointAlong(path,along),end:{kind:"anchor",objectId:line.id,along}};
}

/** Rebinding to this line or any line that already depends on it would form a cycle. */
export function dependentLines(doc:BoardDocument,id:Id):ReadonlySet<Id>{
  const excluded=new Set([id]);
  for(const key of excluded)for(const other of incidentConnectorIds(doc,key))excluded.add(other);
  return excluded;
}

function boxTarget(item:Exclude<BoardObject,{kind:"mindmap"|"connector"|"ink"|"path"}>,id:Id,
  point:Point,radius:number,edgeRadius:number):Target|undefined{
  const box=item.kind==="text"?{...item,...textFrame(item)}:item;
  const local=worldToLocal(point,box);
  const corner=item.kind==="shape"?item.cornerRadius:item.kind==="attachment"||item.kind==="section"?9:0;
  const edge=border(local,box.width,box.height,corner);
  if(edge.gap>radius)return;
  const onEdge=edge.gap>=-edgeRadius;
  // A section's open work area remains usable as blank canvas.
  if(item.kind==="section"&&!onEdge&&local.y>sectionHeaderHeight(item))return;
  const p=onEdge?edge.point:local;
  const relative={x:clamp(p.x/box.width,0,1),y:clamp(p.y/box.height,0,1)};
  const end={kind:"anchor",objectId:id,relative} as const;
  return {end,point:objectAnchorPoint(box,end)!,gap:Math.max(0,edge.gap)};
}

/** Input is already culled and in paint order. Keep a solid object's border
 * reachable even when incoming lines meet it or a section sits underneath. */
export function objectTarget(doc:BoardDocument,ids:readonly Id[],point:Point,radius:number,edgeRadius:number,
  topicRows?:TopicRows,exclude?:ReadonlySet<Id>):Target|undefined{
  let best:Target|undefined,line:Target|undefined,section:Target|undefined;
  let route:ReturnType<typeof connectorRoutes>|undefined;
  for(let i=ids.length-1;i>=0;i--){
    const id=ids[i],item=doc.objects[id];
    if(!item||exclude?.has(id)||item.kind==="mindmap"||item.kind==="shape"&&!isCard(item))continue;
    if(item.kind==="connector"){
      route??=connectorRoutes(key=>doc.objects[key],topicRows);
      const points=route(item);
      const hit=points&&lineTarget(item,points,point,edgeRadius);
      if(hit&&(!line||hit.gap<line.gap))line=hit;
      continue;
    }
    let hit:Target|undefined;
    if(item.kind==="path"||item.kind==="ink"){
      const stroke=strokeTarget(item,point,edgeRadius);
      if(!stroke)continue;
      const relative={x:stroke.point.x-item.at.x,y:stroke.point.y-item.at.y};
      hit={...stroke,end:{kind:"anchor",objectId:id,relative}};
    }else hit=boxTarget(item,id,point,radius,edgeRadius);
    if(!hit)continue;
    if(item.kind==="section"){
      if(!section||hit.gap<section.gap)section=hit;
    }else if(!best||hit.gap<best.gap){
      best=hit;
      if(!best.gap)break;
    }
  }
  return best??line??section;
}
