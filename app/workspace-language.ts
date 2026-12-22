import {applyLanguage,language,type Language} from "./i18n.ts";

export const languageKey="mg-canvas:workspace-language";
export function readLanguage():Language{
  try{return window.localStorage.getItem(languageKey)==="en"?"en":"zh-CN";}
  catch{return "zh-CN";}
}

// Delay the English module until requested, including in the offline preview.
// A newer choice supersedes a pending import. Never reload a live editor.
let request=0;
export async function chooseLanguage(next:Language,persist=true){
  if(next!=="en"&&next!=="zh-CN")return false;
  const token=++request;
  const pack=next==="en"?(await import("./english.ts")).english:undefined;
  if(token!==request)return false;
  document.documentElement.lang=next;
  applyLanguage(pack);
  if(persist){
    try{window.localStorage.setItem(languageKey,language());}
    catch{return false;}
  }
  return true;
}
