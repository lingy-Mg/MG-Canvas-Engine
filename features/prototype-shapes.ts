import type {Connector,ShapeObject,VectorPath} from "../core/document.ts";
import {gridBox,gridPoint,type Box} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";
import type {EditorSession} from "../session/editor.ts";
import type {CreationStyles} from "./creation-styles.ts";
import {free,newConnector,wirePaint,type NewLineStyle} from "./flow.ts";

export type PrototypeShape=Readonly<{
  kind:"prototype";label:string;category:string;keywords:string;width:number;height:number;
  mode:"rectangle"|"triangle"|"circle"|"capsule"|"decision"|"solid"|"dashed"|"polygon";
  paint?:"tint"|"filled"|"dash";
  radius?:number;square?:boolean;
  /** Vertices in a 100 × 100 box, shared with the catalog and drag preview. */
  points?:readonly (readonly [number,number])[];
  ellipse?:boolean;
  arrow?:Connector["arrow"];pattern?:Connector["linePattern"];
}>;
export const isPrototypeLine=(entry:PrototypeShape)=>entry.mode==="solid"||entry.mode==="dashed";
export function prototypeRadius(entry:PrototypeShape,width:number,height:number){
  const limit=Math.min(width,height)/2;
  return entry.mode==="circle"||entry.mode==="capsule"?limit:Math.min(limit,entry.radius??0);
}
export function prototypeLineStyle(entry:PrototypeShape,styles:CreationStyles):NewLineStyle{
  const {linePattern,arrowhead,...saved}=styles.connector??{};
  return {stroke:wirePaint.stroke,...saved,routing:"straight",arrow:entry.arrow??"none",
    ...(entry.pattern&&entry.pattern!=="solid"?{linePattern:entry.pattern}:{})};
}

type Bounds=Pick<Box,"at"|"width"|"height">;
export function prototypePaint(entry:PrototypeShape,styles:CreationStyles):Pick<ShapeObject,"shape"|"stroke"|"fill"|"linePattern">&{strokeWidth:number}{
  const shape=entry.mode==="triangle"?"triangle":entry.mode==="decision"?"diamond":"rect";
  const saved=entry.points||entry.ellipse?styles.closedPath:styles[shape];
  const stroke=saved?.stroke??wirePaint.stroke;
  const fill=entry.paint==="filled"?stroke:entry.paint==="tint"?"#e5ecf5":"transparent";
  return {shape,stroke,fill,strokeWidth:saved?.strokeWidth||2,...(entry.paint==="dash"?{linePattern:"dashed" as const}:{})};
}

export function prototypeObject(entry:PrototypeShape,box:Bounds,styles:CreationStyles):ShapeObject|VectorPath|Connector{
  const {at,width:w,height:h}=gridBox({...box,rotation:0});
  if(isPrototypeLine(entry)){
    const y=at.y+h/2;
    return newConnector(free({x:at.x,y}),free({x:at.x+w,y}),prototypeLineStyle(entry,styles));
  }
  const {shape,fill,...paint}=prototypePaint(entry,styles);
  if(entry.points||entry.ellipse){
    const path:VectorPath={kind:"path",id:allocateId("path"),at,closed:true,...paint,
      ...(fill!=="transparent"?{fill}:{}),vertices:entry.points?.map(([x,y])=>gridPoint({x:w*x/100,y:h*y/100}))??[]};
    if(!entry.ellipse)return path;
    const x=Math.round(w/2),y=Math.round(h/2),a=Math.round(w*.276142375),b=Math.round(h*.276142375);
    return {...path,vertices:[{x,y:0},{x:w,y},{x,y:h},{x:0,y}],curves:{
      0:{out:{x:a,y:0},in:{x:0,y:-b}},1:{out:{x:0,y:b},in:{x:a,y:0}},
      2:{out:{x:-a,y:0},in:{x:0,y:b}},3:{out:{x:0,y:-b},in:{x:-a,y:0}}
    }};
  }
  const {linePattern,...saved}:Partial<ShapeObject>=styles[shape]??{};
  return {...saved,kind:"shape",id:allocateId("node"),at,width:w,height:h,rotation:0,shape,label:"",fill,...paint,
    ...(fill!=="transparent"?{nodeStyle:{...saved.nodeStyle,keepFill:true}}:{}),cornerRadius:prototypeRadius(entry,w,h)};
}

/** A free polygon starts a path draft. All other entries are single native objects. */
export function insertPrototype(editor:EditorSession,entry:PrototypeShape,box:Bounds){
  if(entry.mode==="polygon")return false;
  const item=prototypeObject(entry,box,editor.creationStyles);
  return editor.commitEdit({label:"绘制"+entry.label,patches:[{op:"putObject",value:item}]},editor.generation,[item.id]);
}
