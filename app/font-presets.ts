import {optionLabel,tr} from "./i18n.ts";
import {isTextFamily,type TextFamily} from "../core/text-style.ts";
import {fontChoice} from "../platform/text-metrics.ts";

const key="mgcanvas.quick-fonts.v1";
export const defaultQuickFonts=["simhei","simsun","kaiti","yahei"] as const;
export const quickFontName=(family:TextFamily)=>family==="simsun"?tr("宋体"):family.startsWith("local:")?fontChoice(family).label:optionLabel(fontChoice(family).label);

// An installed font may also appear among the built-in choices, e.g. Arial.
const shortcutKey=(family:TextFamily)=>quickFontName(family).toLowerCase();
export function validQuickFonts(list:unknown):list is TextFamily[]{
  return Array.isArray(list)&&list.length===defaultQuickFonts.length&&list.every(isTextFamily)&&
    new Set(list.map(shortcutKey)).size===list.length;
}

export function readQuickFonts():readonly TextFamily[]{
  try{
    const saved:unknown=JSON.parse(localStorage.getItem(key)??"null");
    const list=Array.isArray(saved)?saved.map(f=>f==="system"?"system-sans":f):null;
    if(validQuickFonts(list))return list;
  }catch{/* A blocked or damaged preference must not prevent opening the inspector. */}
  return defaultQuickFonts;
}

export function saveQuickFonts(list:readonly TextFamily[]){
  if(!validQuickFonts(list))return false;
  try{
    if(list.every((font,i)=>font===defaultQuickFonts[i]))localStorage.removeItem(key);
    else localStorage.setItem(key,JSON.stringify(list));
    return true;
  }catch{return false;}
}

/** Picking a shortcut already in the row is also how the user reorders it. */
export function replaceQuickFont(list:readonly TextFamily[],slot:number,font:TextFamily){
  const next=[...list],key=shortcutKey(font),previous=next.findIndex(item=>shortcutKey(item)===key);
  if(previous>=0)next[previous]=next[slot];
  next[slot]=font;
  return next;
}
