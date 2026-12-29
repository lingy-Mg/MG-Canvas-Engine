import {BOARD_PNG_SCALES,MAX_PNG_EDGE,MAX_PNG_PADDING,type PngResolution} from "../features/png-layout.ts";
import type {PngBackground} from "./png-export.ts";

export type PngSettings={
  size:PngResolution;padding:number;kind:PngBackground["kind"];color:string;grid:boolean;texture?:boolean;
};
export type PngPreset=PngSettings&{name:string};
const key="mg-canvas:png-presets-v1";
export const maxPresets=24;

function validSize(size:PngResolution){
  if(typeof size==="number")return BOARD_PNG_SCALES.some(n=>n===size);
  if(!size||typeof size!=="object")return false;
  const pixels="long" in size?size.long:size.axis==="width"||size.axis==="height"?size.pixels:0;
  return Number.isSafeInteger(pixels)&&pixels>0&&pixels<=MAX_PNG_EDGE;
}
export function validPngPreset(item:PngPreset){
  return item&&typeof item.name==="string"&&item.name.length<=32&&!!item.name.trim()&&validSize(item.size)&&
    Number.isInteger(item.padding)&&item.padding>=0&&item.padding<=MAX_PNG_PADDING&&
    ["current","solid","transparent"].includes(item.kind)&&typeof item.color==="string"&&
    /^#[a-f0-9]{6}$/i.test(item.color)&&typeof item.grid==="boolean"&&(item.texture===undefined||typeof item.texture==="boolean");
}
export function readPngPresets():PngPreset[]{
  try{
    const list=JSON.parse(localStorage.getItem(key)??"[]");
    if(Array.isArray(list))return list.slice(0,maxPresets).filter(validPngPreset);
  }catch{/* An inaccessible preference must never block export. */}
  return [];
}
export function savePngPresets(list:readonly PngPreset[]){
  if(list.length>maxPresets||!list.every(validPngPreset))return false;
  try{localStorage.setItem(key,JSON.stringify(list));return true;}
  catch{return false;}
}
