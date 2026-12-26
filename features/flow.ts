import { DEFAULT_CONNECTOR_STROKE,MAX_CONNECTOR_STROKE,connectorHeads,connectorPatterns,isHexPaint,objectById,sameAnchor,zeroLengthConnector } from "../core/document.ts";
import {MAX_LABEL_LENGTH} from "./plain-text.ts";
import {withoutSelectedTopics} from "./mindmap.ts";
import {boundedTextEdit,normalizeBreaks} from "./text-layout.ts";
import { allocateId } from "../core/id.ts";
import { gridBox, gridPoint } from "../core/geometry.ts";
import {gridDimensions} from "../core/grid-metrics.ts";
import { gridEndpoint } from "../core/document-grid.ts";
import type { BoardDocument, Connector, Endpoint, Id, MindMap, ShapeObject } from "../core/document.ts";
import type { Box, Point } from "../core/geometry.ts";
import type { Patch } from "../core/history.ts";
import {incidentConnectorIds} from "../core/history.ts";
import type { EditorSession } from "../session/editor.ts";
import {releaseObjectAssets} from "./image-assets.ts";
import {anchoredFlowPath,detachEndpoints,isFlowNode,missingTopic,resolveFlowEndpoint,shapePorts} from "./flow-ports.ts";
import type {Port,TopicRows} from "./flow-ports.ts";
export {anchoredFlowPath,pickPort,shapePorts} from "./flow-ports.ts";
export {flowPath} from "./flow-route.ts";
export type {Port} from "./flow-ports.ts";

export type DropNode="process"|"decision";
export const DEFAULT_FLOW_ROUTE="curve" as const;
export const connectorOrange="#ff6000";
export type ConnectorPaint=Pick<Connector,"arrow"|"stroke"|"strokeWidth"|"linePattern"|"arrowhead">;
export type NewLineStyle=ConnectorPaint & Pick<Connector,"routing"|"labelFontSize"|"labelFontWeight">;
export type Preset=DropNode|"triangle";
export const flowPresets={
  process:{shape:"rect",...gridDimensions(6,3),cornerRadius:9,fill:"#dee9fd",stroke:"#627ba8",label:"流程步骤"},
  decision:{shape:"diamond",...gridDimensions(5,4),cornerRadius:0,fill:"#f6e7cf",stroke:"#a27842",label:"需要判断？"},
  triangle:{shape:"triangle",...gridDimensions(5,4),cornerRadius:0,fill:"#d8efe9",stroke:"#37877c",label:""},
} as const;
export const isFlowPreset=(tool?:string):tool is Preset=>tool==="process"||tool==="decision"||tool==="triangle";
export type FlowHandle = Readonly<{kind:"endpoint";id:Id;field:"from"|"to";point:Point}|{kind:"waypoint";id:Id;index:number;point:Point}>;
export const free=(point:Point):Endpoint=>({kind:"free",point:gridPoint(point)});
const add=(a:Point,b:Point):Point=>({x:a.x+b.x,y:a.y+b.y});
const midpoint=(a:Point,b:Point):Point=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const same=(a:Point,b:Point):boolean=>a.x===b.x&&a.y===b.y;
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
export function shapePreset(preset:Preset,center:Point,id:Id=allocateId("node")):ShapeObject{
  const style=flowPresets[preset];
  return {id,kind:"shape",...style,at:gridPoint({x:center.x-style.width/2,y:center.y-style.height/2}),rotation:0};
}
export function createFlowNode(editor:EditorSession,preset:Preset,point:Point,bounds?:Box):ShapeObject|undefined{
  const shape=shapePreset(preset,point);
  const item={...shape,...editor.creationStyles[shape.shape],...(bounds&&gridBox(bounds))};
  if(editor.commitEdit({label:"创建图形",patches:[{op:"putObject",value:item}]},editor.generation,[item.id]))return item;
}
function editedLabel(value:string,original:string,multiline:boolean):string{
  const normalized=normalizeBreaks(value);
  if(normalized===normalizeBreaks(original))return original;
  return boundedTextEdit(original,multiline?normalized:normalized.replace(/\n/g," "),Math.max(MAX_LABEL_LENGTH,original.length));
}
export function withFlowNodeLabel(item:ShapeObject,value:string):ShapeObject{
  const label=editedLabel(value,item.label,item.shape!=="diamond");
  return label===item.label?item:{...item,label};
}
export function setFlowNodeLabel(editor:EditorSession,id:Id,value:string):boolean{
  const item=objectById(editor.doc,id);
  if(item?.kind!=="shape")return false;
  return editor.commitEdit({label:"修改节点文字",patches:[{op:"putObject",value:withFlowNodeLabel(item,value)}]},editor.generation);
}
function facingPort(shape:ShapeObject,from:Point):Port {
  const ports=shapePorts(shape);
  return ports.reduce((best,port)=>distance(port.point,from)<distance(best.point,from)?port:best);
}
export function newConnector(from:Endpoint,to:Endpoint,style:Connector["routing"]|NewLineStyle,id:Id=allocateId("line")):Connector {
  const paint=typeof style==="string"?{routing:style,arrow:style==="straight"?"none" as const:"end" as const,stroke:"#617797"}:style;
  return {id,kind:"connector",from:gridEndpoint(from),to:gridEndpoint(to),...paint,
    ...(paint.routing==="curve"?{portCurve:true as const}:{}),waypoints:[],label:"",unedited:true};
}
export function connectFlow(editor:EditorSession,from:Endpoint,to:Endpoint,style:Connector["routing"]|NewLineStyle=editor.creationStyles.connector??DEFAULT_FLOW_ROUTE,
  autoTarget=false):Connector|undefined{
  if(sameAnchor(from,to))return;
  const line={...newConnector(from,to,style),
    ...(autoTarget&&to.kind==="anchor"&&to.portId&&to.topicId===undefined?{autoPorts:"to" as const}:{})};
  if(!hasFlowSpan(editor.doc,line))return;
  if(editor.commitEdit({label:"创建连接线",patches:[{op:"putObject",value:line}]},editor.generation,[line.id]))return line;
}
export function connectToNewNode(editor:EditorSession,from:Endpoint,center:Point,preset:Preset="process",style:NewLineStyle|undefined=editor.creationStyles.connector):Connector|undefined{
  const plan=planConnectedNode(editor.doc,from,center,preset,undefined,undefined,style);
  if(plan)return commitConnectedNode(editor,plan);
}
export function planConnectedNode(doc:BoardDocument,from:Endpoint,center:Point,preset:Preset,nodeId?:Id,connectorId?:Id,style?:NewLineStyle){
  const origin=resolveFlowEndpoint(doc,from);
  if(!origin||distance(origin,center)<24)return;
  return linkToNode(from,origin,shapePreset(preset,center,nodeId),connectorId,style);
}
function linkToNode(from:Endpoint,origin:Point,node:ShapeObject,connectorId?:Id,style?:NewLineStyle){
  const target=facingPort(node,origin);
  return {node,line:{...newConnector(from,target.end,style??DEFAULT_FLOW_ROUTE,connectorId),autoPorts:"to" as const}};
}
export function connectDroppedNode(editor:EditorSession,from:Endpoint,point:Point,preset:DropNode,style:NewLineStyle|undefined=editor.creationStyles.connector):Connector|undefined{
  const origin=resolveFlowEndpoint(editor.doc,from),center=gridPoint(point);
  if(!origin||same(origin,center))return;
  let node=shapePreset(preset,center);
  const dx=center.x-origin.x,dy=center.y-origin.y;
  // On a short drag the default box would cover the source port. Let the
  // new node begin at the release point so even this link has a visible span.
  if(Math.abs(dx)<=node.width/2&&Math.abs(dy)<=node.height/2){
    const horizontal=Math.abs(dx)*node.height>=Math.abs(dy)*node.width;
    const shift=horizontal?{x:Math.sign(dx)*node.width/2,y:0}:{x:0,y:Math.sign(dy)*node.height/2};
    node={...node,at:add(node.at,shift)};
  }
  return commitConnectedNode(editor,linkToNode(from,origin,node,undefined,style));
}
export function commitConnectedNode(editor:EditorSession,{node,line}:{node:ShapeObject;line:Connector}):Connector|undefined{
  if(editor.creationStyles[node.shape])node={...node,...editor.creationStyles[node.shape]};
  if(editor.commitEdit({label:"创建节点并连接",patches:[{op:"putObject",value:node},{op:"putObject",value:line}]},editor.generation,[node.id]))return line;
}
function editLine(editor:EditorSession,id:Id,label:string,fn:(line:Connector)=>Connector):boolean{
  const line=objectById(editor.doc,id);
  if(line?.kind!=="connector")return false;
  return editor.commitEdit({label,patches:[{op:"putObject",value:fn(line)}]},editor.generation);
}
function explicitEnd(line:Connector,field:"from"|"to",end:Endpoint):Connector{
  const {autoPorts,...base}=line,other=field==="from"?"to":"from";
  return {...base,[field]:end,...(autoPorts==="both"||autoPorts===other?{autoPorts:other}:{})};
}
export function setConnectorEnd(editor:EditorSession,id:Id,field:"from"|"to",end:Endpoint):boolean{
  return editLine(editor,id,"重绑或分离端点",line=>{
    const next=explicitEnd(line,field,gridEndpoint(end));
    return hasFlowSpan(editor.doc,next)?next:line;
  });
}
export function detachConnectorEnd(editor:EditorSession,id:Id,field:"from"|"to"):boolean{
  return editLine(editor,id,"重绑或分离端点",line=>explicitEnd(line,field,detachEndpoints(editor.doc,line,(_,end)=>end===field)[field]));
}
export type ConnectorStyle=Pick<Connector,"label"|"arrow"|"routing"|"linePattern"|"arrowhead"|"strokeWidth"> & Readonly<{stroke?:string}>;
function hasFlowSpan(doc:BoardDocument,line:Connector):boolean{
  const from=resolveFlowEndpoint(doc,line.from),to=resolveFlowEndpoint(doc,line.to);
  return Boolean(from&&to&&!zeroLengthConnector(from,to,line.routing,line.waypoints));
}
/** Style changes preserve stored pins and bindings, and reject routes with zero length. */
export function planConnectorStyle(doc:BoardDocument,line:Connector,style:ConnectorStyle):Connector|undefined{
  const {label,routing,arrow,stroke,strokeWidth,linePattern,arrowhead}=style;
  if(objectById(doc,line.id)!==line||typeof label!=="string"||!["straight","orthogonal","curve"].includes(routing)||
    !["none","start","end","both"].includes(arrow)||(stroke!==undefined&&!isHexPaint(stroke))||
    (linePattern!==undefined&&!connectorPatterns.includes(linePattern))||(arrowhead!==undefined&&!connectorHeads.includes(arrowhead))||
    (strokeWidth!==undefined&&(!Number.isFinite(strokeWidth)||strokeWidth<.25||strokeWidth>MAX_CONNECTOR_STROKE)))return;
  if(routing!==line.routing&&!hasFlowSpan(doc,{...line,routing}))return;
  const nextLabel=editedLabel(label,line.label,false),nextStroke=stroke??line.stroke;
  const nextWidth=strokeWidth===undefined||(line.strokeWidth===undefined&&strokeWidth===DEFAULT_CONNECTOR_STROKE)?line.strokeWidth:strokeWidth;
  const changePattern=linePattern!==undefined&&linePattern!==(line.linePattern??"solid");
  const changeHead=arrowhead!==undefined&&arrowhead!==(line.arrowhead??"triangle");
  if(!changePattern&&!changeHead&&routing===line.routing&&arrow===line.arrow&&nextStroke===line.stroke&&nextWidth===line.strokeWidth&&nextLabel===line.label)return line;
  const {portCurve,...base}=line;
  const usePortCurve=routing==="curve"&&(portCurve||line.routing!=="curve");
  return {...base,routing,...(usePortCurve?{portCurve:true as const}:{}),arrow,stroke:nextStroke,label:nextLabel,
    ...(changePattern?{linePattern}:{}),...(changeHead?{arrowhead}:{}),...(nextWidth===undefined?{}:{strokeWidth:nextWidth})};
}
export function styleConnector(editor:EditorSession,id:Id,style:ConnectorStyle):boolean{
  const line=objectById(editor.doc,id);
  if(line?.kind!=="connector")return false;
  const next=planConnectorStyle(editor.doc,line,style);
  return Boolean(next&&next!==line&&editor.commitEdit({label:"修改连线样式",patches:[{op:"putObject",value:next}]},editor.generation));
}
export function setWaypoint(editor:EditorSession,id:Id,index:number,point:Point):boolean{
  return editLine(editor,id,"移动拐点",line=>{
    if(!Number.isInteger(index)||index<0||index>=line.waypoints.length)return line;
    return {...line,waypoints:line.waypoints.map((p,i)=>i===index?gridPoint(point):p)};
  });
}
export function removeWaypoint(editor:EditorSession,id:Id,index:number):boolean{
  return editLine(editor,id,"删除拐点",line=>({...line,waypoints:line.waypoints.filter((_,i)=>i!==index)}));
}
export function addWaypoint(editor:EditorSession,id:Id,requested?:Point):boolean{
  const line=objectById(editor.doc,id);
  if(line?.kind!=="connector")return false;
  const from=resolveFlowEndpoint(editor.doc,line.from),to=resolveFlowEndpoint(editor.doc,line.to);
  if(!from||!to||line.waypoints.length>=128)return false;
  const skeleton=[from,...line.waypoints,to];
  let index=0, score=Infinity;
  for(let i=0;i<skeleton.length-1;i++){
    const a=skeleton[i],b=skeleton[i+1], m=midpoint(a,b);
    const current=requested?distance(m,requested):-distance(a,b);
    if(current<score){score=current;index=i;}
  }
  const point=gridPoint(requested??midpoint(skeleton[index],skeleton[index+1]));
  if(same(point,skeleton[index])||same(point,skeleton[index+1]))return false;
  return editLine(editor,id,"增加拐点",line=>{
    const waypoints=[...line.waypoints];waypoints.splice(index,0,point);
    return {...line,waypoints,routing:line.routing==="straight"?"orthogonal":line.routing};
  });
}
export function flowHandles(doc:BoardDocument,id?:Id,preview?:Connector,topicRows?:TopicRows):FlowHandle[]{
  if(!id)return [];
  const line=preview?.id===id?preview:objectById(doc,id);
  if(line?.kind!=="connector")return [];
  const controls:FlowHandle[]=[];
  for(const field of ["from","to"] as const){
    const point=resolveFlowEndpoint(doc,line[field],topicRows);
    if(point)controls.push({kind:"endpoint",id,field,point});
  }
  if(line.routing!=="straight")line.waypoints.forEach((point,index)=>controls.push({kind:"waypoint",point,id,index}));
  return controls;
}
export function pickFlowHandle(handles:readonly FlowHandle[],point:Point,tolerance:number):FlowHandle|undefined{
  let found:FlowHandle|undefined,best=tolerance;
  for(const h of handles){
    const d=distance(h.point,point);
    if(d<best||(!found&&d===best)){found=h;best=d;}
  }
  return found;
}

/** An automatic orthogonal route can have several collinear segments or a real turn. */
function isUneditedStraightLink(doc:BoardDocument,line:Connector):boolean{
  if(!line.unedited||line.waypoints.length)return false;
  if(line.routing==="straight")return true;
  const from=resolveFlowEndpoint(doc,line.from)!,to=resolveFlowEndpoint(doc,line.to)!;
  const length=distance(from,to);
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

export function deleteFlowSelection(editor:EditorSession):boolean{
  const ids=new Set(editor.selectedIds);
  if(!ids.size)return false;
  for(const id of ids){const item=objectById(editor.doc,id);if(item?.kind!=="shape"&&item?.kind!=="connector")return false;}
  return deleteBoardSelection(editor);
}
export function deleteBoardSelection(editor:EditorSession):boolean{
  if(editor.selectionLocked)return false;
  const ids=new Set(editor.selectedIds);
  if(!ids.size)return false;
  const patches:Patch[]=[],removed=new Set<Id>(),maps=new Map<Id,MindMap>();
  for(const id of ids){
    const range=editor.selectedTopics.get(id),item=editor.doc.objects[id];
    if(range&&item.kind==="mindmap"){
      const onlyRoot=ids.size===1&&range.size===1&&range.has(item.rootId);
      const rest=onlyRoot?undefined:withoutSelectedTopics(item,range);
      if(rest){
        if(rest!==item){patches.push({op:"putObject",value:rest});maps.set(id,rest);}
        continue;
      }
    }
    removed.add(id);
    patches.push({op:"removeObject",id});
  }
  if(!patches.length)return false;
  patches.push(...removedEndpointPatches(editor.doc,removed,maps));
  patches.push(...releaseObjectAssets(editor.doc,removed));
  return editor.commitEdit({label:"删除所选对象",patches},editor.generation,[]);
}
export function removedEndpointPatches(doc:BoardDocument,ids:ReadonlySet<Id>,maps?:ReadonlyMap<Id,MindMap>):Patch[]{
  const patches:Patch[]=[];
  const removed=new Set(ids),lines=new Set<Id>();
  for(const id of [...ids,...(maps?.keys()??[])]){
    for(const key of incidentConnectorIds(doc,id))if(!ids.has(key))lines.add(key);
  }
  // A link between flow nodes belongs to both, even after rerouting or editing.
  // Annotations attached to a removed link only lose that binding.
  for(const key of lines){
    const item=doc.objects[key] as Connector;
    const ends=[item.from,item.to];
    const lost=ends.filter(e=>e.kind==="anchor"&&(ids.has(e.objectId)||missingTopic(e,maps?.get(e.objectId))));
    if(!lost.length||!lost.every(e=>e.kind==="anchor"&&e.portId&&!e.topicId))continue;
    if(ends.every(e=>e.kind==="anchor"&&e.portId&&isFlowNode(doc.objects[e.objectId]))||isUneditedStraightLink(doc,item)){
      removed.add(key);
      patches.push({op:"removeObject",id:key});
      for(const child of incidentConnectorIds(doc,key))if(!ids.has(child))lines.add(child);
    }
  }
  for(const key of lines)if(!removed.has(key)){
    const item=doc.objects[key] as Connector;
    const next=detachEndpoints(doc,item,end=>removed.has(end.objectId)||missingTopic(end,maps?.get(end.objectId)));
    if(next!==item)patches.push({op:"putObject",value:next,automaticDetach:true});
  }
  return patches;
}

function labelBesideSegment(a:Point,b:Point,p:Point,size:number){
  return Math.abs(b.x-a.x)>=Math.abs(b.y-a.y)?{point:{x:p.x,y:p.y-size/2-4},align:"center" as const}:
    {point:{x:p.x+Math.max(8,size*.6),y:p.y},align:"left" as const};
}
export function flowLabelAnchor(path:readonly Point[],centerOnCurve=false,size=10):Readonly<{point:Point;align:"center"|"left"}>|undefined{
  if(centerOnCurve){
    let half=0;
    for(let i=1;i<path.length;i++)half+=distance(path[i-1],path[i])/2;
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i],length=distance(a,b);
      if(length&&half<=length){
        const t=half/length,p={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
        return labelBesideSegment(a,b,p,size);
      }
      half-=length;
    }
  }
  let best:Readonly<{a:Point;b:Point;score:number}>|undefined;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],length=distance(a,b);
    if(length===0)continue;
    const score=length+(a.y===b.y&&length>=28?24:0);
    if(!best||score>best.score)best={a,b,score};
  }
  if(!best)return;
  return labelBesideSegment(best.a,best.b,midpoint(best.a,best.b),size);
}
