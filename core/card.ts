import {isId} from "./id.ts";
import {isTextFamily} from "./text-style.ts";
import type {TextFace} from "./text-style.ts";

/** Both cards use a rectangle's geometry and ports. The label holds Markdown source or literal sticky text. */
export type CardKind="markdown"|"sticky";
// A target is relative to the original note. Never persist a host file path.
export type CardMedia=Readonly<{path:string;assetId:string;name:string;width?:number;height?:number}>;
export const MAX_CARD_MEDIA=512;
function validMedia(value:unknown){
  if(!Array.isArray(value)||!value.length||value.length>MAX_CARD_MEDIA)return false;
  const paths=new Set<string>();
  return value.every(m=>{
    if(!m||typeof m!=="object"||!isId(m.assetId)||typeof m.path!=="string"||!m.path||m.path.length>2048||
      /^(?:[\\/]|[a-z]+:)|[\x00-\x1f]/i.test(m.path)||paths.has(m.path)||typeof m.name!=="string"||!m.name||
      /[\\/\x00-\x1f]/.test(m.name)||m.name.length>255||Object.keys(m).some(k=>!["path","assetId","name","width","height"].includes(k)))return false;
    paths.add(m.path);
    return m.width===undefined&&m.height===undefined||[m.width,m.height].every(n=>Number.isSafeInteger(n)&&n>0);
  });
}
export type CardStyle=TextFace & Readonly<{kind:CardKind;media?:readonly CardMedia[];fontSize:number;color?:string;align?:"left"|"center"|"right";strike?:boolean;underline?:boolean}>;
export const MAX_CARD_TEXT=262144;
export function validCardStyle(value:unknown):value is CardStyle{
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  const v=value as Record<string,unknown>;
  return Object.keys(v).every(k=>["kind","media","fontSize","color","fontFamily","fontWeight","italic","align","strike","underline"].includes(k))&&
    (v.media===undefined||v.kind==="markdown"&&validMedia(v.media))&&
    (v.kind==="markdown"||v.kind==="sticky")&&typeof v.fontSize==="number"&&Number.isFinite(v.fontSize)&&v.fontSize>=6&&v.fontSize<=160&&
    (v.color===undefined||typeof v.color==="string"&&/^#[0-9a-f]{6}$/i.test(v.color))&&
    (v.fontFamily===undefined||isTextFamily(v.fontFamily))&&(v.fontWeight===undefined||[400,500,600,700].includes(v.fontWeight as number))&&
    (v.align===undefined||["left","center","right"].includes(v.align as string))&&
    ["italic","strike","underline"].every(k=>v[k]===undefined||typeof v[k]==="boolean");
}
