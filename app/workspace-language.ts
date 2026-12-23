export type Language="zh-CN"|"en";
export const languageKey="mg-canvas:workspace-language";

export function readLanguage():Language{
  try{
    if(typeof window==="undefined")return "zh-CN";
    const saved=window.localStorage.getItem(languageKey);
    if(saved===null&&/^en(?:-|$)/i.test(window.navigator?.language??""))return "en";
    return saved==="en"?"en":"zh-CN";
  }
  catch{return "zh-CN";}
}

export function saveLanguage(next:Language):boolean{
  try{window.localStorage.setItem(languageKey,next);return true;}
  catch{return false;}
}
