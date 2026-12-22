import {english} from "./english.ts";
import {readLanguage,saveLanguage,type Language} from "./workspace-language.ts";
export type {Language} from "./workspace-language.ts";

type Listener=()=>void;
// Read the preference before any module builds its static UI. The optional
// workbench inherits the live document language even if storage was blocked.
declare const __INHERIT_LANGUAGE__:boolean;
export let englishMode=typeof __INHERIT_LANGUAGE__!=="undefined"&&__INHERIT_LANGUAGE__
  ?document.documentElement.lang==="en":readLanguage()==="en";
export const language=():Language=>englishMode?"en":"zh-CN";

// Production builds replace literal calls with a choice between two literals.
// Only built-in lists such as font names and palettes need dynamic lookup.
export function tr(key:keyof typeof english):string{
  return englishMode?english[key]:key;
}
export function optionLabel(key:string):string{
  return englishMode&&Object.hasOwn(english,key)?english[key as keyof typeof english]:key;
}

const tables:Listener[]=[];
const listeners=new Set<Listener>();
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
export function applyLanguage(next:Language){
  if(language()===next)return;
  englishMode=next==="en";
  for(const refresh of tables)refresh();
  for(const listener of listeners)listener();
}
export function chooseLanguage(next:string){
  if(next!=="en"&&next!=="zh-CN")return false;
  document.documentElement.lang=next;
  applyLanguage(next);
  return saveLanguage(next);
}
