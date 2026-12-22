import type {TableCell} from "../core/table.ts";
import type {TextFace} from "../core/text-style.ts";
import {resolvedFont} from "../platform/text-metrics.ts";
import {wrapPlainText} from "./plain-text.ts";

export const cellPaddingX=(width=Infinity)=>Math.min(8,width/6);
export const cellPaddingY=(height=Infinity)=>Math.min(4,height/6);
export const cellLineHeight=(size:number)=>size*1.4;

type Font=TextFace & {fontSize:number};
const wrapped=new WeakMap<TableCell,Font & {width:number;lines:readonly string[]}>();

/** One measurement per immutable cell, shared by screen layout, export and auto-fit.
 * Moving the table or changing its inks never changes a line break. */
export function cellLines(cell:TableCell,width:number,font:Font):readonly string[]{
  const last=wrapped.get(cell),{fontSize,fontWeight,italic}=font;
  const fontFamily=resolvedFont(font.fontFamily);
  if(last&&last.width===width&&last.fontSize===fontSize&&last.fontFamily===fontFamily&&
    last.fontWeight===fontWeight&&last.italic===italic)return last.lines;
  const lines=wrapPlainText(cell.text,width-2*cellPaddingX(width),fontSize,font);
  wrapped.set(cell,{width,fontSize,fontFamily,fontWeight,italic,lines});
  return lines;
}
