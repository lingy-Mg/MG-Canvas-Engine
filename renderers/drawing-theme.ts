import type {DrawingRole,Primitive} from "../scene/board.ts";
import type {TextFamily} from "../core/text-style.ts";
import {defaultFont,textFallback} from "../platform/text-metrics.ts";
import {handFamilies,runningHand,installedWriting,type Hand} from "../platform/handwriting.ts";
import {fineline,manuscript} from "./pen-palettes.ts";
import {blueprintPen,inkPen,markerPen,sketchPen,finelinePen,manuscriptPen} from "./sketch-pen.ts";
import {block,blueprint,ink,marker,mist,press,type DrawingPalette} from "./drawing-palette.ts";

export type Frame=Extract<Primitive,{kind:"box"}>&{readonly hatchInk?:string};
export type Line=Extract<Primitive,{kind:"path"}>;
export type PenPath=Pick<CanvasPath,"moveTo"|"lineTo"|"bezierCurveTo"|"closePath">;
// Both Canvas and SVG consume these same paths. Frames are local to their
// top-left corner. Lines use the original route's coordinate system.
export type DrawingPen=Readonly<{
  frame:(path:PenPath,item:Frame,variant:number)=>void;
  line:(path:PenPath,item:Line,variant:number)=>void;
  outline?:(fill:string,stroke:string)=>string;
  heads?:(path:PenPath,item:Line,variant:number)=>void;
  lettering?:string;
  handwriting?:Hand;
  uniform?:boolean;
  hatch?:Readonly<{selective?:boolean;size:number;path:string;width:number;opacity:Partial<Record<DrawingRole,number>>}>;
}>;
export type DrawingTheme=Readonly<{id:string;label:string;pen?:DrawingPen;palette?:DrawingPalette}>;

/** Stable document tokens. An unrecognized token is displayed using the
 * default, but remains intact until an explicit change by the author. */
export const drawingThemes:readonly DrawingTheme[]=[
  {id:"paper",label:"默认"},
  {id:fineline.id,label:"轻线白板",palette:fineline,pen:finelinePen},
  {id:manuscript.id,label:"蓝墨手稿",palette:manuscript,pen:manuscriptPen},
  {id:"sketch",label:"手绘",pen:sketchPen},
  {id:press.id,label:"黑白印刷",palette:press},
  {id:block.id,label:"彩色直角",palette:block},
  {id:mist.id,label:"柔雾彩色",palette:mist},
  {id:blueprint.id,label:"工程蓝图",palette:blueprint,pen:blueprintPen},
  {id:ink.id,label:"钢笔淡彩",palette:ink,pen:inkPen},
  {id:marker.id,label:"荧光手账",palette:marker,pen:markerPen},
];
export function drawingTheme(token?:string){
  return drawingThemes.find(theme=>theme.id===token)??drawingThemes[0];
}

/** Preserve explicit fonts and custom workspace defaults. Code, formulas and
 * editing surfaces keep their own fonts and measured advances. */
export function lettering(pen:DrawingPen|undefined,family?:TextFamily,face=pen?.lettering){
  if(!face||family&&family!=="system"||defaultFont()!=="system-sans")return;
  return pen?.handwriting&&installedWriting(pen.handwriting)?handStacks[pen.handwriting]:face;
}
// The fully loaded face has its own layout and zoom-tile cache key.
function handStack(hand:Hand){
  const {latin,chinese}=handFamilies[hand],script=hand==="manuscript"?'"'+runningHand+'", ':"";
  return script+`"${latin}", "${chinese}", "Segoe Print", KaiTi, STKaiti, "Kaiti SC", ${textFallback}`;
}
const handStacks={draft:handStack("draft"),journal:handStack("journal"),
  fineline:handStack("fineline"),manuscript:handStack("manuscript")};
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
  if(pen.hatch?.selective&&!item.hatchInk)return 0;
  return pen.hatch?.opacity[role]??0;
}
