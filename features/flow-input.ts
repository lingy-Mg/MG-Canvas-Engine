import { objectById, sameAnchor, zeroLengthConnector } from "../core/document.ts";
import { pointDistance, gridPoint, rectBetween, screenToWorld } from "../core/geometry.ts";
import type { BoardObject, Connector, Endpoint, Id, ShapeObject } from "../core/document.ts";
import type { Box, Camera, Point, Rect } from "../core/geometry.ts";
import type { EditorSession } from "../session/editor.ts";
import {isNodeBox,nodeButton,nodeProbe,type NodeBox} from "../session/node-handles.ts";
import { DEFAULT_FLOW_ROUTE,addWaypoint, anchoredFlowPath, connectDroppedNode, connectFlow, connectToNewNode, createFlowNode, flowHandles, free, connectorOrange, isFlowPreset, pickFlowHandle, planConnectedNode, removeWaypoint, setConnectorEnd, setWaypoint } from "./flow.ts";
import {hasShapePorts,pickPort,portSearchArea,portSurfaces,resolveFlowEndpoint,shapePorts,surfacePorts} from "./flow-ports.ts";
import type {Port,TopicRows} from "./flow-ports.ts";
import {placementBox,placementDragged} from "./placement.ts";
import {insertPrototype,prototypeLineStyle,type PrototypeShape} from "./prototype-shapes.ts";
import {isBasicShape,placementStyle,wirePaint} from "./flow.ts";
import {directionalTarget,endpointTarget} from "./flow-target.ts";
import {dependentLines,objectTarget} from "./object-snap.ts";
import type { ConnectorPaint, DropNode, FlowHandle, NewLineStyle, Preset } from "./flow.ts";

export const shapeModes=["rectangle","circle","triangle","capsule","solid","dashed","process","decision","line","arrow"] as const;
export type FlowMode=typeof shapeModes[number]|"connect";
export type ConnectionOptions=Readonly<{
  snap:boolean; routing:"auto"|Connector["routing"]; arrow:Connector["arrow"];
  arrowhead:NonNullable<Connector["arrowhead"]>; linePattern:NonNullable<Connector["linePattern"]>;
}>;
const defaults:ConnectionOptions={snap:true,routing:"auto",arrow:"end",arrowhead:"triangle",linePattern:"solid"};
type Action=Readonly<{kind:"new";from:Endpoint;style:NewLineStyle;generation:symbol}
  | {kind:"rebind";id:Id;field:"from"|"to";exclude:ReadonlySet<Id>;generation:symbol}
  | {kind:"waypoint";id:Id;index:number;generation:symbol}
  | {kind:"shape";preset:Preset;generation:symbol}>;
type Pointer={id:number;type:string;start:Point;current:Point;action:Action;continuation:boolean;dragged:boolean};
type LinkAction=Extract<Action,{kind:"new"|"rebind"}>;
type Destination={end:Endpoint;point:Point;node?:ShapeObject;autoTarget?:boolean};
type PortState={screen:Point|undefined;action:Action|undefined;allowed:ReadonlySet<Id>|undefined;hover:Port|undefined;target:Destination|undefined};
export type ConnectionDrop=Readonly<{from:Port["end"];point:Point;style:NewLineStyle;history:EditorSession["history"];generation:symbol}>;
export type FlowMarker=Readonly<{kind:"output"|"input"|"origin"|"endpoint"|"waypoint";point:Point;active?:boolean;selected?:boolean;floating?:boolean}>;
export type FlowDecor=Readonly<{markers:readonly FlowMarker[];draft?:readonly Point[];suggestion?:boolean}> & Partial<ConnectorPaint>;
/** Connectable object IDs overlapping the rectangle, in bottom-to-top order. */
type PortCandidates=(world:Rect)=>readonly Id[];
const PORT_TOUCH_RADIUS=17, PORT_MOUSE_RADIUS=9;
const TARGET_MOUSE_RADIUS=20,TARGET_TOUCH_RADIUS=30;
// Suggestions measure port-to-port distance on the board. Pointer tolerances above are CSS pixels.
const SUGGESTION_RADIUS_WORLD=280;
type ObjectQuery=(screen:Point,touch?:boolean)=>Id|undefined;
const dragMoved=(from:Point,to:Point,type:string)=>pointDistance(from,to)>=(type==="touch"?9:3);
function shapeOutline(box:Pick<Box,"at"|"width"|"height">,preset:Preset):Point[]{
  const {x,y}=box.at,w=box.width,h=box.height;
  if(preset==="circle"||preset==="capsule"){
    const r=Math.min(w,h)/2,points:Point[]=[];
    for(let side=0;side<4;side++){
      const cx=side===0||side===3?w-r:r,cy=side<2?h-r:r;
      for(let i=0;i<=8;i++){
        const angle=(side+i/8)*Math.PI/2;
        points.push({x:x+cx+r*Math.cos(angle),y:y+cy+r*Math.sin(angle)});
      }
    }
    return [...points,points[0]];
  }
  const corners=preset==="decision"?[[x+w/2,y],[x+w,y+h/2],[x+w/2,y+h],[x,y+h/2]]:
    preset==="triangle"?[[x+w/2,y],[x+w,y+h],[x,y+h]]:
    [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
  return [...corners,corners[0]].map(([x,y])=>({x,y}));
}

/** Gesture state, no DOM and no document edits before a completed gesture. */
export class FlowInput {
  mode:Preset|"connect"|undefined;
  private basicLine?:ShapeObject["linePattern"];
  prototypeShape?:PrototypeShape;
  private pattern?:ShapeObject["linePattern"];
  get paletteTool(){return this.basicLine??this.shapeTool;}
  get paletteOpen(){return !this.prototypeShape&&(this.mode==="process"||this.mode==="decision");}
  get outlinePattern(){
    if(this.prototypeShape)return this.prototypeShape.paint==="dash"?"dashed":"solid";
    return (isBasicShape(this.shapeTool)?this.pattern:undefined)??(this.shapeTool&&placementStyle(this.shapeTool,this.editor.creationStyles).linePattern)??"solid";
  }
  togglePattern(){
    if(this.working)return;
    const dashed=this.outlinePattern==="solid";
    if(this.prototypeShape&&!this.basicLine)this.prototypeShape={...this.prototypeShape,paint:dashed?"dash":undefined};
    else this.pattern=dashed?"dashed":"solid";
  }
  private settings=defaults;
  get options(){return this.settings;}
  get freeDrawing(){return this.mode==="connect"&&!this.settings.snap;}
  configure(change:Partial<ConnectionOptions>){
    if(this.mode!=="connect"||this.working)return;
    this.settings={...this.settings,...change};
    this.clearHover();
  }
  pointer:Pointer|undefined;
  pending:Action|undefined;
  private released?:ConnectionDrop;
  private focusedPin?:{line:Connector;index:number;selection:readonly Id[];generation:symbol};
  private screen?:Point;
  private overGrip=false;
  private hovered?:Id;
  private touch=false;
  private pen=false;
  get touchControls(){return this.touch||this.pen;}
  private editor:EditorSession;
  private hit:ObjectQuery;
  private candidates?:PortCandidates;
  private topicRows?:TopicRows;
  constructor(editor:EditorSession,hit:ObjectQuery,candidates?:PortCandidates,topicRows?:TopicRows){
    this.editor=editor;this.hit=hit;this.candidates=candidates;this.topicRows=topicRows;
  }
  setMode(mode?:FlowMode,prototypeShape?:PrototypeShape){
    this.cancel();
    this.prototypeShape=prototypeShape;
    this.basicLine=mode==="solid"||mode==="dashed"?mode:undefined;
    if(mode==="solid"||mode==="dashed"){
      this.mode="connect";
      this.settings={...defaults,snap:false,routing:"straight",arrow:prototypeShape?.arrow??"none",linePattern:prototypeShape?.pattern??mode};
      return;
    }
    const shortcut=mode==="arrow"||mode==="line";
    this.mode=shortcut?"connect":mode;
    const base=this.connectionDefaults();
    this.settings=shortcut?{...base,snap:mode==="arrow",arrow:mode==="line"?"none":"end"}:base;
  }
  private connectionDefaults():ConnectionOptions{
    const saved=this.editor.creationStyles.connector;
    return saved?{...defaults,routing:saved.routing,arrow:saved.arrow,
      linePattern:saved.linePattern??"solid",arrowhead:saved.arrowhead??"triangle"}:defaults;
  }
  private startLine(from:Endpoint):Extract<Action,{kind:"new"}>{
    const {routing,arrow,arrowhead,linePattern}=this.mode==="connect"?this.settings:this.connectionDefaults();
    if(this.prototypeShape&&this.basicLine)return {kind:"new",from,style:prototypeLineStyle(this.prototypeShape,this.editor.creationStyles),generation:this.editor.generation};
    const saved=this.editor.creationStyles.connector;
    const base:Omit<NewLineStyle,"routing"|"arrow">=saved??(arrow==="none"?{stroke:this.basicLine?wirePaint.stroke:"#617797"}:{stroke:connectorOrange,strokeWidth:2.5});
    const {linePattern:_pattern,arrowhead:_head,...paint}=base;
    const style:NewLineStyle={
      ...paint,
      routing:routing==="auto"?(from.kind==="anchor"&&from.portId?DEFAULT_FLOW_ROUTE:"straight"):routing,arrow,
      ...(linePattern!=="solid"?{linePattern}:{}),
      ...(arrow!=="none"&&arrowhead!=="triangle"?{arrowhead}:{})
    };
    return {kind:"new",from,style,generation:this.editor.generation};
  }
  // Keep a previously confirmed two-tap origin, but drop the live drag and hover.
  cancelPointer(){
    this.pointer=undefined;this.focusedPin=undefined;this.clearHover();
  }
  cancel(clearMode=false){
    this.pointer=undefined;this.pending=undefined;this.released=undefined;this.focusedPin=undefined;this.screen=undefined;
    this.hovered=undefined;this.touch=this.pen=this.overGrip=false;
    if(clearMode){this.mode=undefined;this.basicLine=undefined;this.prototypeShape=undefined;}
  }
  clearHover(){if(!this.pointer){this.screen=undefined;this.hovered=undefined;}}
  get drop():ConnectionDrop|undefined{
    const drop=this.released;
    if(drop&&(drop.history!==this.editor.history||drop.generation!==this.editor.generation||this.editor.isHidden(drop.from.objectId)))this.released=undefined;
    return this.released;
  }
  get working():boolean{return Boolean(this.pointer||this.pending||this.drop);}
  get shapeTool(){return isFlowPreset(this.mode)?this.mode:undefined;}
  get shapePointer(){return this.pointer?.action.kind==="shape"?this.pointer:undefined;}
  finishDrop(drop:ConnectionDrop,preset?:DropNode):boolean{
    if(this.drop!==drop)return false;
    this.released=undefined;
    return Boolean(preset?connectDroppedNode(this.editor,drop.from,drop.point,preset,drop.style):
      connectFlow(this.editor,drop.from,free(drop.point),drop.style));
  }
  private single():Id|undefined{return this.editor.selectedIds.length===1&&!this.editor.selectionLocked?this.editor.selection:undefined;}
  get selectedWaypoint(){
    const pin=this.focusedPin;
    if(pin&&(pin.generation!==this.editor.generation||pin.selection!==this.editor.selectedIds||
      this.single()!==pin.line.id||this.editor.doc.objects[pin.line.id]!==pin.line))this.focusedPin=undefined;
    return this.focusedPin;
  }
  selectWaypoint(id:Id,index:number):boolean{
    const line=objectById(this.editor.doc,id);
    if(this.single()!==id||line?.kind!=="connector"||line.routing==="straight"||!Number.isInteger(index)||!line.waypoints[index])return false;
    this.focusedPin={line,index,selection:this.editor.selectedIds,generation:this.editor.generation};
    return true;
  }
  removeSelectedWaypoint():boolean{
    const pin=this.selectedWaypoint;
    if(!pin||this.working)return false;
    const removed=removeWaypoint(this.editor,pin.line.id,pin.index);
    if(removed)this.focusedPin=undefined;
    return removed;
  }
  private sourceIds():ReadonlySet<Id>|undefined{
    if(this.mode==="connect"||this.working)return undefined;
    const ids=new Set<Id>();
    const single=this.single();if(single)ids.add(single);
    if(this.hovered&&!this.editor.isHidden(this.hovered)&&!this.editor.isLocked(this.hovered)&&this.editor.isInEditingScope(this.hovered)&&!this.editor.groupAt(this.hovered))ids.add(this.hovered);
    return ids;
  }
  private nearby(point:Point,r:number):readonly Id[]{
    const ids=this.candidates?.(portSearchArea(point,r))??this.editor.doc.order;
    return this.editor.editingGroup||this.editor.hiddenIds.size?ids.filter(id=>this.editor.isInEditingScope(id)&&!this.editor.isHidden(id)):ids;
  }
  /** A floating button starts an ordinary port gesture, not a free line at
   * the displaced screen point. Explicit Connect still uses real anchors. */
  private buttonPort(screen:Point,touch:boolean,allowed:ReadonlySet<Id>){
    for(const id of allowed){
      const item=objectById(this.editor.doc,id);
      if(!hasShapePorts(item)||!isNodeBox(item))continue;
      if(touch?id!==this.single():this.hovered&&this.hovered!==id)continue;
      const hit=nodeProbe(item,this.editor.camera,screen,touch);
      if(hit.onPort)return shapePorts(item).find(p=>p.end.portId===hit.port);
    }
  }
  get overButton(){
    if(!this.screen||this.touchControls||this.mode||this.working)return false;
    return !!this.buttonPort(this.screen,false,this.sourceIds()!);
  }
  private port(screen:Point,touch:boolean,allow?:ReadonlySet<Id>,press=false):Port|undefined{
    if(allow?.size===0)return undefined;
    if(allow){
      const button=this.buttonPort(screen,touch||this.pen,allow);
      if(button)return button;
    }
    const point=screenToWorld(screen,this.editor.camera);
    const body=press&&!this.mode?objectById(this.editor.doc,this.hit(screen,touch)??""):undefined;
    const radius=hasShapePorts(body)?(touch?6:5):(touch?PORT_TOUCH_RADIUS:PORT_MOUSE_RADIUS);
    const r=radius/this.editor.camera.zoom;
    const port=pickPort(this.editor.doc,point,r,allow,this.nearby(point,r),this.mode==="connect",this.topicRows);
    // At overview zoom even the centre can be within the old port tolerance.
    // Keep a movable interior, including when a node is shorter than the hit area.
    if(port&&hasShapePorts(body)&&body.id===port.end.objectId&&isNodeBox(body)){
      const local=nodeProbe(body,this.editor.camera,screen,touch);
      if(!local.port&&!local.control&&pointDistance(point,port.point)*this.editor.camera.zoom>1e-6)return;
    }
    return port;
  }
  private objectStart(screen:Point,touch:boolean){
    if(this.mode!=="connect"||this.freeDrawing)return;
    const {camera,doc}=this.editor,point=screenToWorld(screen,camera);
    const front=objectById(doc,this.hit(screen,touch)??"");
    if(front?.kind==="mindmap"||hasShapePorts(front))return;
    const radius=(touch?TARGET_TOUCH_RADIUS:TARGET_MOUSE_RADIUS)/camera.zoom;
    const edgeRadius=(touch?PORT_TOUCH_RADIUS:PORT_MOUSE_RADIUS)/camera.zoom;
    return objectTarget(doc,this.nearby(point,radius),point,radius,edgeRadius,this.topicRows);
  }
  private directional(source:Port):Port|undefined{
    const ids=this.nearby(source.point,SUGGESTION_RADIUS_WORLD);
    return directionalTarget(this.editor.doc,ids,source,SUGGESTION_RADIUS_WORLD,this.topicRows);
  }
  /** Preview and release resolve the same final screen sample, including a release
   * with no preceding move event or a change of camera during two-tap input. */
  private destination(action:LinkAction,screen:Point,touch:boolean,pointer?:Pointer):Destination|undefined{
    const doc=this.editor.doc,camera=this.editor.camera,point=screenToWorld(screen,camera);
    const empty={end:free(point),point:gridPoint(point)};
    const line=action.kind==="rebind"?objectById(doc,action.id):undefined;
    const fixed=action.kind==="new"?action.from:line?.kind==="connector"?line[action.field==="from"?"to":"from"]:undefined;
    if(fixed?.kind==="anchor"&&this.editor.isHidden(fixed.objectId))return;
    const origin=fixed&&resolveFlowEndpoint(doc,fixed,this.topicRows);
    if(!fixed||!origin)return;
    const tap=pointer&&!pointer.dragged&&!dragMoved(pointer.start,screen,pointer.type);
    if(action.kind==="new"&&fixed.kind==="free"){
      if(pointDistance(origin,empty.point)===0||tap&&!pointer?.continuation)return;
      if(this.freeDrawing)return empty;
    }
    if(action.kind==="new"&&fixed.kind==="anchor"&&tap&&!pointer?.continuation){
      if(!fixed.portId)return;
      if(!touch||this.mode!=="connect"){
        const target=this.directional({end:fixed,point:origin});
        return target&&{...target,autoTarget:true};
      }
      return;
    }
    if(this.returnedToPort(action,fixed,pointer,screen))return;
    return this.snapDestination(action,{screen,touch,pointer,fixed,origin,point,empty,line,tap});
  }

  private returnedToPort(action:LinkAction,fixed:Endpoint,pointer:Pointer|undefined,screen:Point){
    const {doc,camera}=this.editor;
    if(!this.mode&&action.kind==="new"&&pointer?.dragged&&!pointer.continuation&&fixed.kind==="anchor"&&fixed.portId){
      const box=objectById(doc,fixed.objectId);
      if(hasShapePorts(box)&&isNodeBox(box)){
        const back=nodeProbe(box,camera,screen,this.touchControls);
        if(back.onPort&&back.port===fixed.portId&&nodeProbe(box,camera,pointer.start,this.touchControls).onPort)return true;
      }
    }
    return false;
  }

  private snapDestination(action:LinkAction,probe:{screen:Point;touch:boolean;pointer?:Pointer;fixed:Endpoint;
      origin:Point;point:Point;empty:Destination;line?:BoardObject;tap?:boolean}):Destination|undefined{
    const {screen,touch,pointer,fixed,origin,point,empty,line,tap}=probe;
    const {doc,camera}=this.editor;
    const pins=line?.kind==="connector"&&line.routing!=="straight"?line.waypoints:[];
    const approach=action.kind==="rebind"?(action.field==="from"?pins[0]:pins.at(-1))??origin:origin;
    const radius=(touch?TARGET_TOUCH_RADIUS:TARGET_MOUSE_RADIUS)/camera.zoom;
    const route=action.kind==="new"?action.style.routing:line?.kind==="connector"?line.routing:DEFAULT_FLOW_ROUTE;
    const allowLoop=!zeroLengthConnector(origin,origin,route,pins);
    const portRadius=(touch?PORT_TOUCH_RADIUS:PORT_MOUSE_RADIUS)/camera.zoom;
    const target=endpointTarget(doc,this.nearby(point,radius),point,radius,portRadius,fixed,approach,allowLoop,this.topicRows,
      action.kind==="rebind"?action.exclude:undefined);
    if(target){
      if(!allowLoop&&pointDistance(origin,target.point)===0)return;
      return {...target,autoTarget:pointDistance(point,target.point)>portRadius};
    }
    // The explicit two-tap Connect tool also offers its existing add-a-node
    // operation on blank space. A continuous drag previews its free endpoint.
    if(action.kind==="new"&&fixed.kind==="anchor"&&fixed.portId&&this.mode==="connect"&&(pointer?pointer.continuation&&tap:this.pending===action)){
      if(this.hit(screen,touch))return;
      const plan=planConnectedNode(doc,action.from,point,"process","~preview-node","~preview-line");
      if(!plan)return;
      const port=shapePorts(plan.node).find(p=>sameAnchor(plan.line.to,p.end))!;
      return {...port,node:plan.node};
    }
    if(!zeroLengthConnector(origin,empty.point,route,pins))return empty;
  }
  private handle(screen:Point,touch:boolean):FlowHandle|undefined{
    if(this.shapeTool||this.freeDrawing)return undefined;
    return pickFlowHandle(flowHandles(this.editor.doc,this.single(),undefined,this.topicRows),screenToWorld(screen,this.editor.camera),(touch?15:8)/this.editor.camera.zoom);
  }
  waypointAt(screen:Point,touch:boolean){
    const handle=this.handle(screen,touch);
    return handle?.kind==="waypoint"?handle:undefined;
  }
  private actionForHandle(hit:FlowHandle):Action{
    const generation=this.editor.generation;
    return hit.kind==="endpoint"?{kind:"rebind",id:hit.id,field:hit.field,generation,exclude:dependentLines(this.editor.doc,hit.id)}:
      {kind:"waypoint",id:hit.id,index:hit.index,generation};
  }
  beginRebind(id:Id,field:"from"|"to"):boolean{
    if(!this.editor.isInEditingScope(id)||this.editor.isHidden(id)||this.editor.isLocked(id)||objectById(this.editor.doc,id)?.kind!=="connector")return false;
    this.setMode("connect");this.pending={kind:"rebind",id,field,generation:this.editor.generation,exclude:dependentLines(this.editor.doc,id)};return true;
  }
  down(id:number,type:string,screen:Point):boolean{
    if(this.pointer||this.drop)return false;
    this.focusedPin=undefined;
    const generation=this.editor.generation,touch=type==="touch";
    this.touch=touch;this.pen=type==="pen";this.overGrip=false;
    const world=screenToWorld(screen,this.editor.camera);
    const continuation=Boolean(this.pending);
    let action=this.pending;
    if(!action){
      if(isFlowPreset(this.mode))action={kind:"shape",preset:this.mode,generation};
      else if(this.basicLine)action=this.startLine(free(world));
      else{
        const port=!this.freeDrawing&&this.port(screen,touch,this.sourceIds(),true);
        const handle=this.handle(screen,touch);
        if(port&&(this.mode==="connect"||!handle))action=this.startLine(port.end);
        else{
          const start=this.objectStart(screen,touch);
          if(start)action=this.startLine(start.end);
          else if(handle)action=this.actionForHandle(handle);
          else if(this.mode==="connect"&&(this.freeDrawing||!this.hit(screen,touch)))action=this.startLine(free(world));
        }
      }
    }
    if(!action)return false;
    if(action.kind==="waypoint")this.selectWaypoint(action.id,action.index);
    this.screen=screen;this.touch=touch;
    this.pointer={id,type,start:screen,current:screen,action,continuation,dragged:false};
    return true;
  }
  move(id:number,screen:Point,touch=false,overGrip=false){
    if(this.drop||this.pointer&&this.pointer.id!==id)return;
    this.screen=screen;this.touch=touch;this.overGrip=overGrip;
    if(!this.pointer)this.pen=false;
    if(this.pointer){
      this.pointer.current=screen;
      this.pointer.dragged||=this.pointer.action.kind==="shape"?placementDragged(this.pointer.start,screen):dragMoved(this.pointer.start,screen,this.pointer.type);
      return;
    }
    if(this.mode)return;
    const idAt=this.hit(screen,touch), shape=idAt?objectById(this.editor.doc,idAt):undefined;
    if(hasShapePorts(shape))this.hovered=shape.id;
    else if(this.hovered){
      const previous=objectById(this.editor.doc,this.hovered);
      if(!hasShapePorts(previous)||!nodeProbe(previous,this.editor.camera,screen,touch).port)this.hovered=undefined;
    }
  }
  up(id:number,screen:Point):boolean {
    const pointer=this.pointer;
    if(!pointer||pointer.id!==id)return false;
    this.pointer=undefined;this.screen=screen;
    const {action,type,start,continuation}=pointer;
    const moved=dragMoved(start,screen,type), world=screenToWorld(screen,this.editor.camera);
    if(action.generation!==this.editor.generation){this.cancel(true);return true;}
    if(action.kind==="shape"){
      const dragged=pointer.dragged||placementDragged(start,screen);
      const bounds=placementBox(action.preset,screen,this.editor.camera,dragged?start:undefined,this.editor.activeGrid,this.prototypeShape);
      if(this.prototypeShape)insertPrototype(this.editor,this.prototypeShape,bounds);
      else createFlowNode(this.editor,action.preset,world,{...bounds,rotation:0},isBasicShape(action.preset)?this.pattern:undefined);
      this.setMode();
      return true;
    }
    if(action.kind==="waypoint"){
      if(moved&&this.selectedWaypoint&&setWaypoint(this.editor,action.id,action.index,world))this.selectWaypoint(action.id,action.index);
      return true;
    }
    const target=this.destination(action,screen,type==="touch",pointer);
    if(!continuation&&!pointer.dragged&&!moved&&(action.kind==="rebind"||target?.end.kind!=="anchor")){
      this.pending=action;return true;
    }
    this.pending=undefined;
    if(!target)return true;
    if(action.kind==="rebind")setConnectorEnd(this.editor,action.id,action.field,target.end);
    else if(target.node)connectToNewNode(this.editor,action.from,world,"process",action.style);
    else if(action.from.kind==="anchor"&&action.from.portId&&target.end.kind==="free"&&(moved||pointer.dragged)&&!this.hit(screen,type==="touch")){
      this.released={from:action.from,point:world,style:action.style,history:this.editor.history,generation:action.generation};
    }
    else{
      const placed=connectFlow(this.editor,action.from,target.end,action.style,target.autoTarget);
      if(placed&&this.basicLine)this.setMode();
      this.clearHover();
    }
    return true;
  }
  addWaypointAt(screen:Point):boolean{
    const id=this.single();
    return Boolean(id&&!this.handle(screen,false)&&this.hit(screen)===id&&addWaypoint(this.editor,id,screenToWorld(screen,this.editor.camera)));
  }
  private portState():PortState{
    const screen=this.screen;
    let action=this.pointer?.action??this.pending;
    const allowed=this.sourceIds(),touch=this.pointer?this.pointer.type==="touch":this.touch;
    const hover=screen&&!action&&!this.overGrip&&!this.freeDrawing?this.port(screen,touch,allowed,!this.mode):undefined;
    let target:Destination|undefined;
    if(screen&&action&&(action.kind==="new"||action.kind==="rebind"))target=this.destination(action,screen,touch,this.pointer);
    else if(hover&&!touch&&(this.mode==="connect"||!this.handle(screen!,false))){
      target=this.directional(hover);
      if(target)action=this.startLine(hover.end);
    }
    return {screen,action,allowed,hover,target};
  }

  private addNodeButtons(markers:FlowMarker[],item:ShapeObject & NodeBox,id:Id,state:PortState,camera:Camera){
    const {hover,screen}=state;
    // Passive selection shows just the approached side. A touch selection
    // has no hover phase, so all four buttons remain available after a tap.
    const focused=hover?.end.objectId===id?hover.end.portId:undefined;
    const buttons=this.touchControls;
    const near=screen&&nodeProbe(item,camera,screen,buttons);
    const side=focused??near?.port;
    if(buttons?id!==this.single():!side||!focused&&this.hovered&&this.hovered!==id)return;
    for(const p of shapePorts(item)){
      const key=p.end.portId;
      if(!buttons&&key!==side)continue;
      const point=screenToWorld(nodeButton(item,camera,key,buttons),camera);
      markers.push({point,kind:"output",active:key===focused,floating:true});
    }
  }

  private addSurfacePorts(markers:FlowMarker[],item:BoardObject,id:Id,state:PortState,source:Endpoint|undefined,bounds:Rect|undefined){
    const {allowed,target,action,hover}=state;
    for(const surface of portSurfaces(item,bounds,this.topicRows?.(id))){
      if(allowed&&surface.topicId!==undefined&&
        (target?.end.kind!=="anchor"||target.end.objectId!==id||target.end.topicId!==surface.topicId))continue;
      for(const p of surfacePorts(surface)){
        if(bounds&&(p.point.x<bounds.min.x||p.point.x>bounds.max.x||p.point.y<bounds.min.y||p.point.y>bounds.max.y))continue;
        const origin=sameAnchor(source,p.end);
        if(!this.mode&&action&&!origin&&!sameAnchor(target?.end,p.end))continue;
        markers.push({point:p.point,kind:origin?"origin":action?"input":"output",active:sameAnchor(action?target?.end:hover?.end,p.end)});
      }
    }
  }

  private addPortMarkers(markers:FlowMarker[],state:PortState,viewport?:Readonly<{width:number;height:number}>){
    const {action,allowed,target}=state,doc=this.editor.doc;
    const source=action?.kind==="new"?action.from:undefined;
    const pad=PORT_TOUCH_RADIUS, camera=this.editor.camera;
    const bounds=viewport?rectBetween(screenToWorld({x:-pad,y:-pad},camera),
      screenToWorld({x:viewport.width+pad,y:viewport.height+pad},camera)):undefined;
    // During a passive drag only the source and snapped destination need marks.
    const ids=!this.mode&&action?new Set([source,target?.end].flatMap(end=>end?.kind==="anchor"?[end.objectId]:[])):
      allowed??(bounds&&this.candidates?.(bounds))??doc.order;
    for(const id of ids){
      if(this.editor.isHidden(id))continue;
      const item=objectById(doc,id);
      if(!hasShapePorts(item)&&item?.kind!=="mindmap")continue;
      if(allowed&&hasShapePorts(item)&&isNodeBox(item)&&(!action||source?.kind==="anchor"&&source.objectId===id)){
        this.addNodeButtons(markers,item,id,state,camera);
      }else this.addSurfacePorts(markers,item,id,state,source,bounds);
    }
  }

  private addHandleMarkers(markers:FlowMarker[],id:Id|undefined,state:PortState,preview?:Connector){
    const {screen,action}=state,{doc,camera}=this.editor;
    const hot=screen?this.handle(screen,this.pointer?.type==="touch"):undefined;
    const selected=this.selectedWaypoint;
    const editingHandles=this.mode!=="connect"||action?.kind==="rebind"||action?.kind==="waypoint"||!action&&hot;
    for(const handle of editingHandles?flowHandles(doc,id,preview,this.topicRows):[]){
      const active=hot?.id===handle.id&&(hot.kind==="endpoint"&&handle.kind==="endpoint"&&hot.field===handle.field||
        hot.kind==="waypoint"&&handle.kind==="waypoint"&&hot.index===handle.index);
      if(handle.kind==="waypoint"&&selected?.index===handle.index&&selected.line.id===handle.id){
        const dragging=this.pointer?.action.kind==="waypoint"&&this.pointer;
        const point=dragging&&dragMoved(dragging.start,dragging.current,dragging.type)?gridPoint(screenToWorld(dragging.current,camera)):handle.point;
        markers.push({point,kind:"waypoint",active:true,selected:true});
      }else markers.push({point:handle.point,kind:handle.kind,active});
    }
  }

  decor(viewport?:Readonly<{width:number;height:number}>,preview?:Connector):FlowDecor{
    const doc=this.editor.doc, id=this.single();
    const drop=this.drop;
    if(drop){
      const origin=resolveFlowEndpoint(doc,drop.from,this.topicRows)!;
      return {markers:[{kind:"origin",point:origin}],...drop.style,
        draft:anchoredFlowPath(origin,gridPoint(drop.point),drop.style.routing,[],drop.from,undefined,key=>objectById(doc,key),
          {portCurve:true,topicRows:this.topicRows})};
    }
    if(this.shapeTool)return {markers:[],draft:this.draft()};
    const state=this.portState(),{action,target,hover}=state;
    const draft=this.draft(target,action);
    if(this.freeDrawing)return {markers:[],draft,...(action?.kind==="new"?action.style:{})};
    const markers:FlowMarker[]=[];
    this.addPortMarkers(markers,state,viewport);
    this.addHandleMarkers(markers,id,state,preview);
    if(target?.node)markers.push({point:target.point,kind:"input",active:true});
    if(action?.kind==="new")return {markers,draft,...action.style,...(hover?{suggestion:true}:{})};
    const line=action&&(action.kind==="rebind"||action.kind==="waypoint")?objectById(doc,action.id):undefined;
    if(line?.kind==="connector"){
      const {stroke,strokeWidth,arrow,arrowhead,linePattern}=line;
      return {markers,draft,stroke,strokeWidth,arrow,arrowhead,linePattern};
    }
    return {markers,draft};
  }
  private draft(target?:Destination,a=this.pointer?.action??this.pending):readonly Point[]|undefined{
    const screen=this.screen;
    if(!a||!screen)return;
    const world=gridPoint(screenToWorld(screen,this.editor.camera));
    if(a.kind==="shape"){
      const p=this.pointer;
      if(!p?.dragged)return;
      return shapeOutline(placementBox(a.preset,screen,this.editor.camera,p.start,this.editor.activeGrid),a.preset);
    }
    const lookup=(id:Id)=>id===target?.node?.id?target.node:objectById(this.editor.doc,id);
    if(a.kind==="new"){
      if(!target)return;
      const origin=resolveFlowEndpoint(this.editor.doc,a.from,this.topicRows);
      if(origin)return anchoredFlowPath(origin,target.point,a.style.routing,[],a.from,target.end,lookup,
        {portCurve:true,topicRows:this.topicRows});
      return;
    }
    const line=objectById(this.editor.doc,a.id);
    if(line?.kind!=="connector")return;
    let from=resolveFlowEndpoint(this.editor.doc,line.from,this.topicRows),to=resolveFlowEndpoint(this.editor.doc,line.to,this.topicRows);
    if(!from||!to)return;
    let waypoints=line.waypoints;
    if(a.kind==="rebind"){
      if(!target)return;
      if(a.field==="from")from=target.point;
      else to=target.point;
    }else waypoints=waypoints.map((p,i)=>i===a.index?world:p);
    return anchoredFlowPath(from,to,line.routing,waypoints,
      a.kind==="rebind"&&a.field==="from"?target?.end:line.from,
      a.kind==="rebind"&&a.field==="to"?target?.end:line.to,lookup,{portCurve:line.portCurve,topicRows:this.topicRows});
  }
}
