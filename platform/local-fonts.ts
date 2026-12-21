import {invoke,isTauri} from "@tauri-apps/api/core";
import {isLocalFontName} from "../core/text-style.ts";

type FontWindow=Window&{queryLocalFonts?:()=>Promise<readonly {family:string}[]>};
let families:readonly string[]|undefined;
export const cachedFonts=()=>families;
export function normalizeFamilies(names:readonly string[]){
  return [...new Set(names.filter(isLocalFontName))].sort(new Intl.Collator("zh-CN",{numeric:true}).compare);
}

/** Only called from the font panel. Keep the font inventory in this window, never in the project. */
export async function installedFamilies(){
  const browser=window as FontWindow;
  const names=isTauri()?await invoke<string[]>("desktop_fonts"):
    (await browser.queryLocalFonts?.())?.map(row=>row.family);
  if(!names?.length)throw new Error("无法读取本机字体");
  return families=normalizeFamilies(names);
}
