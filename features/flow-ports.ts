import {objectAnchorPoint,objectById,TOPIC_PORT_IDS,zeroLengthConnector} from "../core/document.ts";
import type {Anchor,BoardDocument,BoardObject,Connector,Endpoint,Id,MindMap,PortAnchor,ShapeObject} from "../core/document.ts";
import {gridPoint,PORT_IDS,portWorld} from "../core/geometry.ts";
import type {Box,Point,PortId,Rect,ShapeKind} from "../core/geometry.ts";
import {similarity} from "../core/similarity.ts";
import {restoreConnectorSpan} from "../core/document-grid.ts";
import {incidentConnectorIds} from "../core/history.ts";
import type {Patch} from "../core/history.ts";
import {layoutIndex,layoutMap,parentIndex,topicCornerRadius,topicSidePort,topicUnderlined,topicWorldBox} from "./mindmap-layout.ts";
import type {LocalTopic} from "./mindmap-layout.ts";
import {routedFlowPath} from "./flow-route.ts";
import {textFrame} from "./plain-text.ts";
import {isComponentOrGantt} from "./components.ts";

export type Port=Readonly<{end:PortAnchor;point:Point}>;
export type SnapTarget=Readonly<{end:Anchor;point:Point}>;
export type TopicRows=(id:Id)=>readonly LocalTopic[]|undefined;
export type PortSurface=Readonly<{objectId:Id;topicId?:Id;box:Box;shape:ShapeKind;cornerRadius:number;underlined?:boolean}>;

function shapeSurface(shape:ShapeObject):PortSurface{
  if(shape.imageSettings?.only)return {objectId:shape.id,box:shape,shape:"rect",cornerRadius:0};
  return {objectId:shape.id,box:shape,shape:shape.shape,cornerRadius:shape.cornerRadius};
}
function topicSurface(map:MindMap,row:LocalTopic):PortSurface{
  const underlined=topicUnderlined(row.scopeLayout??map.layout,row.depth,row.topic);
  return {objectId:map.id,topicId:row.topic.id,box:topicWorldBox(map,row.box),shape:"rect",underlined,
    cornerRadius:underlined||row.topic.image?.only?0:topicCornerRadius(map,row)};
}
function portPoint(surface:PortSurface,portId:PortId):Point{
  return surface.topicId===undefined?portWorld(surface.box,surface.shape,portId):
    topicSidePort(surface.box,portId==="west",surface.underlined);
}
export function surfacePorts(surface:PortSurface):Port[]{
  const {objectId,topicId}=surface;
  const ids=topicId===undefined?PORT_IDS:TOPIC_PORT_IDS;
  return ids.map(portId=>({
    end:{kind:"anchor",objectId,portId,...(topicId===undefined?{}:{topicId})},
    point:portPoint(surface,portId),
  }));
}
/** Cards share the shape model, but only flow nodes offer fixed connection ports. */
export function hasShapePorts(item:BoardObject|undefined):item is ShapeObject & {content?:never}{
  return item?.kind==="shape"&&item.content===undefined;
}
export function isFlowNode(item:BoardObject|undefined):item is ShapeObject & {content?:never}{
  return hasShapePorts(item)&&!isComponentOrGantt(item);
}
export function shapePorts(shape:ShapeObject):Port[]{return hasShapePorts(shape)?surfacePorts(shapeSurface(shape)):[];}

/** Topic rows are stored in map-local coordinates and visited in reverse paint order. */
export function* portSurfaces(item:BoardObject|undefined,area?:Rect,rows?:readonly LocalTopic[]):Iterable<PortSurface>{
  if(hasShapePorts(item)){yield shapeSurface(item);return;}
  if(item?.kind!=="mindmap")return;
  const local=rows??layoutMap(item),pose=item.boardTransform;
  // The candidate window must be in the same axes as the unprojected topic rows.
  const bounds=area&&pose?similarity(item.origin,pose.rotation,pose.scale).bounds(area,true):area;
  const x=pose?0:item.origin.x,y=pose?0:item.origin.y;
  for(let i=local.length-1;i>=0;i--){
    const row=local[i],{at,width,height}=row.box;
    if(bounds&&(at.x+x>bounds.max.x||at.y+y>bounds.max.y||at.x+x+width<bounds.min.x||at.y+y+height<bounds.min.y))continue;
    yield topicSurface(item,row);
  }
}
export function portSearchArea(point:Point,radius:number):Rect{
  const {x,y}=point;
  return {min:{x:x-radius,y:y-radius},max:{x:x+radius,y:y+radius}};
}
export function pickPort(doc:BoardDocument,point:Point,tolerance:number,allow?:ReadonlySet<Id>,ordered:readonly Id[]=doc.order,
  includeTopics=true,topicRows?:TopicRows):Port|undefined{
  let nearest:Port|undefined,best=tolerance;
  const area=portSearchArea(point,tolerance);
  for(let i=ordered.length-1;i>=0;i--){
    const id=ordered[i];
    if(allow&&!allow.has(id))continue;
    const item=doc.objects[id];
    if(!includeTopics&&item?.kind==="mindmap")continue;
    for(const surface of portSurfaces(item,area,topicRows?.(id)))for(const port of surfacePorts(surface)){
      const d=Math.hypot(point.x-port.point.x,point.y-port.point.y);
      if(d<best||(!nearest&&d===best)){best=d;nearest=port;}
    }
  }
  return nearest;
}

/** Existing card port bindings still resolve. A folded topic follows its closest visible ancestor. */
export function anchorSurface(item:BoardObject|undefined,end:PortAnchor,rows?:readonly LocalTopic[]):PortSurface|undefined{
  if(item?.kind==="shape"&&end.topicId===undefined)return shapeSurface(item);
  if(item?.kind!=="mindmap"||end.topicId===undefined||!Object.hasOwn(item.topics,end.topicId))return;
  const index=layoutIndex(rows??layoutMap(item));
  const visible=index.get(end.topicId);
  if(visible)return topicSurface(item,visible);
  const parents=parentIndex(item);
  for(let id=parents.get(end.topicId);id;id=parents.get(id)){
    const row=index.get(id);
    if(row)return topicSurface(item,row);
  }
}
type Lookup=(id:Id)=>BoardObject|undefined;
type FlowPathOptions=Readonly<{portCurve?:boolean;straightenSmallOffsets?:boolean;topicRows?:TopicRows}>;
export function anchoredFlowPath(from:Point,to:Point,routing:Connector["routing"],manual:readonly Point[],
  fromEnd:Endpoint|undefined,toEnd:Endpoint|undefined,lookup:Lookup,options:FlowPathOptions|boolean={}):readonly Point[]{
  const settings:FlowPathOptions=typeof options==="boolean"?{straightenSmallOffsets:options}:options;
  return routedFlowPath(from,to,routing,manual,fromEnd,toEnd,
    end=>anchorSurface(lookup(end.objectId),end,settings.topicRows?.(end.objectId)),settings);
}
export function pointAlong(points:readonly Point[],fraction:number):Point{
  if(fraction===0)return points[0];
  if(fraction===1)return points[points.length-1];
  const length=(i:number)=>Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y);
  let total=0;
  for(let i=1;i<points.length;i++)total+=length(i);
  let remaining=total*fraction;
  for(let i=1;i<points.length;i++){
    const d=length(i);
    if(d&&remaining<=d){
      const a=points[i-1],b=points[i],t=remaining/d;
      return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
    }
    remaining-=d;
  }
  return points[points.length-1];
}
function directPoint(end:Endpoint,lookup:Lookup,topicRows?:TopicRows):Point|undefined{
  if(end.kind==="free")return end.point;
  const item=lookup(end.objectId);
  if(end.relative&&item?.kind==="text")return objectAnchorPoint({...item,...textFrame(item)},end);
  if(!end.topicId)return objectAnchorPoint(item,end);
  const surface=anchorSurface(item,end,topicRows?.(end.objectId));
  if(surface)return portPoint(surface,end.portId);
}

/** Scoped to one immutable document or preview. Resolve shared upstream lines once,
 * iteratively, so a deep chain never consumes the JavaScript call stack. */
export function connectorRoutes(lookup:Lookup,topicRows?:TopicRows){
  const paths=new Map<Id,readonly Point[]>();
  function point(end:Endpoint){
    if(end.kind!=="anchor"||end.along===undefined)return directPoint(end,lookup,topicRows);
    const path=paths.get(end.objectId);
    return path&&pointAlong(path,end.along);
  }
  function project(line:Connector){
    const a=point(line.from),b=point(line.to);
    if(!a||!b)return;
    const path=zeroLengthConnector(a,b,line.routing,line.waypoints)?[a]:
      anchoredFlowPath(a,b,line.routing,line.waypoints,line.from,line.to,lookup,{portCurve:line.portCurve,topicRows});
    paths.set(line.id,path);
    return path;
  }
  const unresolved=(e:Endpoint)=>e.kind==="anchor"&&e.along!==undefined&&!paths.has(e.objectId);
  return (line:Connector):readonly Point[]|undefined=>{
    const known=paths.get(line.id);
    if(known)return known;
    if(!unresolved(line.from)&&!unresolved(line.to))return project(line);
    const stack=[line],visiting=new Set([line.id]);
    while(stack.length){
      const current=stack[stack.length-1];
      const parent=[current.from,current.to].find(unresolved);
      if(parent?.kind==="anchor"){
        const owner=lookup(parent.objectId);
        if(owner?.kind!=="connector"||visiting.has(owner.id))return;
        visiting.add(owner.id);stack.push(owner);continue;
      }
      if(!project(current))return;
      stack.pop();
    }
    return paths.get(line.id);
  };
}
export function endpointPoint(end:Endpoint,lookup:Lookup,topicRows?:TopicRows):Point|undefined{
  if(end.kind!=="anchor"||end.along===undefined)return directPoint(end,lookup,topicRows);
  const owner=lookup(end.objectId);
  const path=owner?.kind==="connector"&&connectorRoutes(lookup,topicRows)(owner);
  if(path)return pointAlong(path,end.along);
}
export function resolveFlowEndpoint(doc:BoardDocument,end:Endpoint,topicRows?:TopicRows):Point|undefined{
  return endpointPoint(end,id=>objectById(doc,id),topicRows);
}

export function rotatedFlowNode(doc:BoardDocument,item:BoardObject|undefined){
  if(!isFlowNode(item))return;
  const old=doc.objects[item.id];
  if(old?.kind==="shape"&&old.rotation!==item.rotation)return item;
}

/** A visible manual bend determines the approach instead of the far end.
 * Compare world positions and keep the current port on ties. */
function nearestRotatedPort(line:Connector,field:"from"|"to",node:ShapeObject,current:PortId,far:Point){
  const pin=line.routing==="straight"?undefined:line.waypoints.at(field==="from"?0:-1);
  const target=pin??far;
  let portId=current,best=Infinity;
  for(const side of PORT_IDS){
    const point=portWorld(node,node.imageSettings?.only?"rect":node.shape,side);
    if(zeroLengthConnector(point,far,line.routing,line.waypoints))continue;
    const distance=Math.hypot(point.x-target.x,point.y-target.y);
    if(distance<best-1e-8||side===current&&distance<=best+1e-8){portId=side;best=distance;}
  }
  return portId;
}

/** Explicit line edits take precedence. A group turning as a unit keeps its internal ports. */
export function rotatedFlowLinks(doc:BoardDocument,objects:ReadonlyMap<Id,BoardObject|undefined>,editable:(id:Id)=>boolean){
  const routes:Connector[]=[],lookup=(id:Id)=>objects.has(id)?objects.get(id):doc.objects[id];
  for(const item of objects.values()){
    const node=rotatedFlowNode(doc,item);
    if(!node)continue;
    for(const id of incidentConnectorIds(doc,node.id)){
      const line=doc.objects[id];
      if(line.kind!=="connector"||!line.autoPorts||objects.has(id)||!editable(id))continue;
      const field=line.from.kind==="anchor"&&line.from.objectId===node.id?"from":"to";
      if(line.autoPorts!=="both"&&line.autoPorts!==field)continue;
      const end=line[field],other=field==="from"?line.to:line.from;
      if(end.kind!=="anchor"||!end.portId||other.kind==="anchor"&&rotatedFlowNode(doc,objects.get(other.objectId)))continue;
      const far=endpointPoint(other,lookup);
      if(!far)continue;
      const portId=nearestRotatedPort(line,field,node,end.portId,far);
      if(portId!==end.portId)routes.push({...line,[field]:{...end,portId}});
    }
  }
  return routes;
}

/** Detaching a derived port turns it into a stored grid point. Keep the surviving end fixed. */
export function detachEndpoints(doc:BoardDocument,line:Connector,detach:(end:Anchor,field:"from"|"to")=>boolean):Connector{
  const freeFrom=line.from.kind==="anchor"&&detach(line.from,"from");
  const freeTo=line.to.kind==="anchor"&&detach(line.to,"to");
  if(!freeFrom&&!freeTo)return line;
  const originalFrom=resolveFlowEndpoint(doc,line.from)!,originalTo=resolveFlowEndpoint(doc,line.to)!;
  const from=freeFrom?gridPoint(originalFrom):originalFrom,to=freeTo?gridPoint(originalTo):originalTo;
  const next:Connector={...line,from:freeFrom?{kind:"free",point:from}:line.from,to:freeTo?{kind:"free",point:to}:line.to};
  return zeroLengthConnector(from,to,next.routing,next.waypoints)
    ?restoreConnectorSpan(next,from,originalFrom,originalTo,freeTo?"to":"from"):next;
}
export function missingTopic(end:Anchor,map:MindMap|undefined):boolean{
  return end.topicId!==undefined&&map!==undefined&&!Object.hasOwn(map.topics,end.topicId);
}

/** An automatic orthogonal route can have several collinear segments or a real turn. */
function isUneditedStraightLink(doc:BoardDocument,line:Connector):boolean{
  if(!line.unedited||line.waypoints.length)return false;
  if(line.routing==="straight")return true;
  const from=resolveFlowEndpoint(doc,line.from)!,to=resolveFlowEndpoint(doc,line.to)!;
  const length=Math.hypot(to.x-from.x,to.y-from.y);
  if(!Number.isFinite(length)||length===0)return false;
  // A display-only simplification must not make an existing link newly eligible for deletion.
  const path=anchoredFlowPath(from,to,line.routing,line.waypoints,line.from,line.to,id=>objectById(doc,id),{portCurve:line.portCurve,straightenSmallOffsets:false});
  const dx=(to.x-from.x)/length,dy=(to.y-from.y)/length;
  const epsilon=Math.min(1e-6,16*Number.EPSILON*Math.max(1,length,Math.abs(from.x),Math.abs(from.y),Math.abs(to.x),Math.abs(to.y)));
  let previous=0;
  for(const point of path){
    const x=point.x-from.x,y=point.y-from.y,along=x*dx+y*dy;
    if(!(Math.abs(x*dy-y*dx)<=epsilon&&along>=previous-epsilon))return false;
    previous=along;
  }
  return true;
}

function followsRemoval(doc:BoardDocument,line:Connector):boolean{
  if(line.from.kind==="anchor"&&line.to.kind==="anchor")return true;
  // Keep the existing cleanup of untouched straight stubs from a shape port.
  const end=line.from.kind==="anchor"?line.from:line.to;
  return end.kind==="anchor"&&!!end.portId&&!end.topicId&&isUneditedStraightLink(doc,line);
}

type EndpointPatch=Extract<Patch,{op:"putObject"|"removeObject"}>;
/** Only visit bindings lost by this edit. Resolve any surviving annotations against the original routes. */
export function removedEndpointPatches(doc:BoardDocument,ids:ReadonlySet<Id>,deleteConnectedLines=true,maps?:ReadonlyMap<Id,MindMap>):EndpointPatch[]{
  const patches:EndpointPatch[]=[],removed=new Set(ids),lines=new Set<Id>();
  const collect=(id:Id)=>{
    for(const key of incidentConnectorIds(doc,id))if(!removed.has(key))lines.add(key);
  };
  for(const id of ids)collect(id);
  for(const [id,map] of maps??[]){
    for(const key of incidentConnectorIds(doc,id)){
      if(removed.has(key))continue;
      const line=doc.objects[key] as Connector;
      if([line.from,line.to].some(end=>end.kind==="anchor"&&end.objectId===id&&missingTopic(end,map)))lines.add(key);
    }
  }
  // The set doubles as a queue for connectors bound to other connectors.
  if(deleteConnectedLines)for(const key of lines){
    if(!followsRemoval(doc,doc.objects[key] as Connector))continue;
    removed.add(key);
    patches.push({op:"removeObject",id:key});
    collect(key);
  }
  for(const key of lines)if(!removed.has(key)){
    const line=doc.objects[key] as Connector;
    const next=detachEndpoints(doc,line,end=>removed.has(end.objectId)||missingTopic(end,maps?.get(end.objectId)));
    if(next!==line)patches.push({op:"putObject",value:next,automaticDetach:true});
  }
  return patches;
}

export function removedTopicEndpointPatches(doc:BoardDocument,map:MindMap,deleteConnectedLines:boolean){
  return removedEndpointPatches(doc,new Set(),deleteConnectedLines,new Map([[map.id,map]]));
}
