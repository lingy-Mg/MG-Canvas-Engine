export type Language="zh-CN"|"en";
export const languageKey="mg-canvas:workspace-language";

export function readLanguage():Language{
  try{return typeof window!=="undefined"&&window.localStorage.getItem(languageKey)==="en"?"en":"zh-CN";}
  catch{return "zh-CN";}
}

export function saveLanguage(next:Language):boolean{
  try{window.localStorage.setItem(languageKey,next);return true;}
  catch{return false;}
}
