import {pointDistance,portNormal,worldToLocal} from "../core/geometry.ts";
import type {Box,Point,PortId} from "../core/geometry.ts";
import {insideVector,nearestParameter,segmentPoint} from "../core/path-geometry.ts";
import type {BoardDocument,Endpoint,Id} from "../core/document.ts";
import {anchorSurface,portSearchArea,portSurfaces,resolveFlowEndpoint,surfacePorts} from "./flow-ports.ts";
import type {Port,PortSurface,SnapTarget,TopicRows} from "./flow-ports.ts";
import {objectTarget} from "./object-snap.ts";

/** Negative inside the painted outline. The AABB used for spatial lookup is
 * deliberately not the final hit surface for a rotated, slanted or rounded node. */
function outlineDistance(surface:PortSurface,q:Point):number{
  const w=surface.box.width,h=surface.box.height;
  if(surface.shape==="rect"){
    const r=Math.min(surface.cornerRadius,w/2,h/2);
    const x=Math.abs(q.x-w/2)-w/2+r,y=Math.abs(q.y-h/2)-h/2+r;
    return Math.hypot(Math.max(0,x),Math.max(0,y))+Math.min(Math.max(x,y),0)-r;
  }
  const points=surface.shape==="diamond"?[{x:w/2,y:0},{x:w,y:h/2},{x:w/2,y:h},{x:0,y:h/2}]:
    [{x:w/2,y:0},{x:w,y:h},{x:0,y:h}];
  const edges=points.map((from,i)=>({from,to:points[(i+1)%points.length]}));
  const gap=Math.min(...edges.map(edge=>pointDistance(q,segmentPoint(edge,nearestParameter(edge,q)))));
  return insideVector(edges,q)?-gap:gap;
}

function facingSide(box:Box,local:Point,horizontal:boolean):PortId{
  const x=local.x/box.width-.5,y=local.y/box.height-.5;
  if(horizontal||Math.abs(x)>Math.abs(y))return x>0?"east":"west";
  return y>0?"south":"north";
}

/** A deliberate port hit wins on the same surface. Near the outline use the
 * approached side; inside the node use the side facing the adjoining line. */
export function endpointTarget(doc:BoardDocument,ids:readonly Id[],point:Point,radius:number,portRadius:number,
  fixed:Endpoint,approach:Point,allowCoincident=false,topicRows?:TopicRows,exclude?:ReadonlySet<Id>):SnapTarget|undefined{
  let best:Port|undefined,bestGap=Infinity,bestPortDistance=Infinity;
  const origin=resolveFlowEndpoint(doc,fixed,topicRows),area=portSearchArea(point,radius);
  const usable=(port:Port)=>allowCoincident||port.point.x!==origin?.x||port.point.y!==origin?.y;
  for(let i=ids.length-1;i>=0;i--){
    const id=ids[i];
    for(const surface of portSurfaces(doc.objects[id],area,topicRows?.(id))){
      const {box,topicId}=surface;
      const local=worldToLocal(point,box),signed=outlineDistance(surface,local),gap=Math.max(0,signed);
      if(gap>radius||gap>bestGap)continue;
      const sameNode=fixed.kind==="anchor"&&fixed.objectId===id&&fixed.topicId===topicId;
      const ports=surfacePorts(surface);
      let exact:Port|undefined,portDistance=Infinity;
      for(const port of ports){
        // Rank the starting port too. FlowInput cancels a zero-length hit
        // instead of falling back to another port or a rounded free end.
        if(!sameNode&&!usable(port))continue;
        const d=pointDistance(point,port.point);
        if(d<=portRadius&&d<portDistance){exact=port;portDistance=d;}
      }
      // A source can form an intentional loop at a different explicit port.
      if(sameNode&&!exact)continue;
      if(gap===bestGap&&portDistance>=bestPortDistance)continue;
      const side=facingSide(box,signed< -portRadius?worldToLocal(approach,box):local,topicId!==undefined);
      const candidate=exact??ports.find(p=>p.end.portId===side)!;
      if(!sameNode&&!usable(candidate))continue;
      best=candidate;
      bestGap=gap;bestPortDistance=portDistance;
    }
  }
  // Returning towards the origin must not mask a closer object boundary.
  if(best&&bestPortDistance<=portRadius&&usable(best))return best;
  const hit=objectTarget(doc,ids,point,radius,portRadius,topicRows,exclude);
  if(hit&&(!best||hit.gap<bestGap||hit.gap===bestGap&&ids.lastIndexOf(hit.end.objectId)>ids.lastIndexOf(best.end.objectId))){
    return {end:hit.end,point:hit.point};
  }
  return best;
}

/** Offer the nearest reachable node in the outward cone of the pressed handle.
 * The receiving anchor must face back toward the origin. Z order breaks exact ties. */
export function directionalTarget(doc:BoardDocument,ids:readonly Id[],source:Port,radius:number,topicRows?:TopicRows):Port|undefined{
  const {objectId,topicId,portId}=source.end;
  const origin=anchorSurface(doc.objects[objectId],source.end,topicRows?.(objectId));
  if(!origin)return;
  const direction=portNormal(origin.box,portId),area=portSearchArea(source.point,radius);
  let best:Port|undefined,bestGap=Infinity,bestLength=Infinity;
  for(let i=ids.length-1;i>=0;i--){
    const id=ids[i];
    for(const surface of portSurfaces(doc.objects[id],area,topicRows?.(id))){
      if(id===objectId&&surface.topicId===topicId)continue;
      const gap=outlineDistance(surface,worldToLocal(source.point,surface.box));
      if(gap<0||gap>radius||gap>bestGap)continue;
      for(const port of surfacePorts(surface)){
        const dx=port.point.x-source.point.x,dy=port.point.y-source.point.y;
        const forward=dx*direction.x+dy*direction.y,lateral=dx*direction.y-dy*direction.x;
        if(forward<=0||Math.abs(lateral)>forward+1e-8)continue;
        const facing=portNormal(surface.box,port.end.portId),length=Math.hypot(dx,dy);
        if(facing.x*dx+facing.y*dy>=-1e-8||length>radius)continue;
        if(gap<bestGap||length<bestLength){
          best=port;bestGap=gap;bestLength=length;
        }
      }
    }
  }
  return best;
}
