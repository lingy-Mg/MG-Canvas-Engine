import type {english} from "./english.ts";

export type Language="zh-CN"|"en";
type Dictionary=typeof english;
type Listener=()=>void;

// Only UI-owned literals and labels belong here. Never pass through document
// text, file names, script output or strings read from the DOM.
let messages:Dictionary|undefined;
const tables:Listener[]=[];
const listeners=new Set<Listener>();
export const language=():Language=>messages?"en":"zh-CN";
export const languagePack=()=>messages;
export function tr(key:keyof Dictionary):string{
  return messages?.[key]??key;
}

/** Labels from built-in palettes and option lists may have a wider string type. */
export function optionLabel(key:string):string{
  return messages&&Object.hasOwn(messages,key)?messages[key as keyof Dictionary]:key;
}

// Fixed-shape UI tables are built once per language, before notifying views.
// Keep the container identity for existing imports. For module constants only.
export function localized<T extends object>(build:()=>T):T{
  const value=build();
  tables.push(()=>Object.assign(value,build()));
  return value;
}
export function subscribeLanguage(listener:Listener){
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
export function applyLanguage(next:Dictionary|undefined){
  if(messages===next)return;
  messages=next;
  for(const refresh of tables)refresh();
  for(const listener of listeners)listener();
}
