import {isId} from "./id.ts";
import {isTextFamily} from "./text-style.ts";
import type {TextFace} from "./text-style.ts";
import {validTierList,type TierList} from "./tier-list.ts";

/** The label holds the original multiline source. Computed results are never persisted. */
export type CardKind="markdown"|"sticky"|"calculator"|"todo"|"tier";
export const MAX_CARD_TITLE=96;
export const MAX_CALCULATOR_TITLE=MAX_CARD_TITLE;
// A target is relative to the original note. Never persist a host file path.
export type CardMedia=Readonly<{path:string;assetId:string;name:string;width?:number;height?:number}>;
export const MAX_CARD_MEDIA=512;
function validMedia(value:unknown):value is CardMedia[]{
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
export type CardStyle=TextFace & Readonly<{kind:CardKind;ranking?:TierList;readOnly?:boolean;title?:string;media?:readonly CardMedia[];fontSize:number;color?:string;align?:"left"|"center"|"right";strike?:boolean;underline?:boolean}>;
export const MAX_CARD_TEXT=262144;
export const MAX_TODO_TEXT=12000;
function validCardContent(v:Record<string,unknown>){
  return (v.media===undefined||(v.kind==="markdown"||v.kind==="tier")&&validMedia(v.media))&&
    (v.kind==="tier"?validTierList(v.ranking,v.media):!("ranking" in v))&&
    (v.readOnly===undefined||v.kind==="todo"&&typeof v.readOnly==="boolean")&&
    (v.title===undefined||(v.kind==="calculator"||v.kind==="todo")&&typeof v.title==="string"&&v.title.length<=MAX_CARD_TITLE&&!/[\r\n]/.test(v.title))&&
    (v.kind==="markdown"||v.kind==="sticky"||v.kind==="calculator"||v.kind==="todo"||v.kind==="tier");
}
export function validCardStyle(value:unknown):value is CardStyle{
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  const v=value as Record<string,unknown>;
  return Object.keys(v).every(k=>["kind","ranking","readOnly","title","media","fontSize","color","fontFamily","fontWeight","italic","align","strike","underline"].includes(k))&&
    validCardContent(v)&&typeof v.fontSize==="number"&&Number.isFinite(v.fontSize)&&v.fontSize>=6&&v.fontSize<=160&&
    (v.color===undefined||typeof v.color==="string"&&/^#[0-9a-f]{6}$/i.test(v.color))&&
    (v.fontFamily===undefined||isTextFamily(v.fontFamily))&&(v.fontWeight===undefined||typeof v.fontWeight==="number"&&[400,500,600,700].includes(v.fontWeight))&&
    (v.align===undefined||typeof v.align==="string"&&["left","center","right"].includes(v.align))&&
    ["italic","strike","underline"].every(k=>v[k]===undefined||typeof v[k]==="boolean");
}
