import type {DrawingRole,Primitive} from "../scene/board.ts";
import type {TextFamily} from "../core/text-style.ts";
import {defaultFont,textFallback} from "../platform/text-metrics.ts";
import {sketchPen} from "./sketch-pen.ts";

export type Frame=Extract<Primitive,{kind:"box"}>;
export type Line=Extract<Primitive,{kind:"path"}>;
export type PenPath=Pick<CanvasPath,"moveTo"|"lineTo"|"bezierCurveTo"|"closePath">;
// Both Canvas and SVG consume these same paths. Frames are local to their
// top-left corner. Lines use the original route's coordinate system.
export type DrawingPen=Readonly<{
  frame:(path:PenPath,item:Frame,variant:number)=>void;
  line:(path:PenPath,item:Line,variant:number)=>void;
  outline:(fill:string,stroke:string)=>string;
  lettering?:string;
  hatch?:Readonly<{size:number;path:string;width:number;opacity:Partial<Record<DrawingRole,number>>}>;
}>;
export type DrawingTheme=Readonly<{id:string;label:string;pen?:DrawingPen}>;

/** Stable document tokens. An unrecognized token is displayed using the
 * default, but remains intact until an explicit change by the author. */
export const drawingThemes:readonly DrawingTheme[]=[
  {id:"paper",label:"默认"},
  {id:"sketch",label:"手绘",pen:sketchPen},
];
export function drawingTheme(token?:string){
  return drawingThemes.find(theme=>theme.id===token)??drawingThemes[0];
}

/** Preserve explicit fonts and custom workspace defaults. Code, formulas and
 * editing surfaces keep their own fonts and measured advances. */
export function lettering(pen:DrawingPen|undefined,family?:TextFamily){
  return pen?.lettering&&(!family||family==="system")&&defaultFont()==="system-sans"?pen.lettering:undefined;
}
export function letteredFont(font:string,stack?:string){
  return stack&&font.endsWith(textFallback)?font.slice(0,-textFallback.length)+stack:font;
}

// A small set of stroke variants lets equal-sized objects share their local
// paths. Never use position, viewport order, zoom or wall time for variation.
export function penVariant(id:string){
  let value=0;
  for(let i=0;i<id.length;i++)value=Math.imul(value,31)+id.charCodeAt(i);
  return (value^(value>>>8))&31;
}

export function hatchOpacity(pen:DrawingPen,role:DrawingRole,item:Frame,fill:string){
  if(item.rule||item.underline||fill==="transparent"||Math.min(item.box.width,item.box.height)<16)return 0;
  return pen.hatch?.opacity[role]??0;
}
