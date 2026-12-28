import {boardVersions,type BoardVersions} from "../platform/board-versions.ts";
import type {WorkspaceFrame} from "../platform/workspace-store.ts";
import {encodeVersion,verifyVersion} from "./project-transfer.ts";

// Do not trust an imported title or document ID to select a recovery file.
// Only native file grants can identify a lost external file unambiguously.
export const versionSetting="mg-canvas:board-versions:enabled";
export function versionsEnabled(){
  try{return window.localStorage.getItem(versionSetting)==="1";}
  catch{return false;}
}
export function setVersionsEnabled(value:boolean){
  window.localStorage.setItem(versionSetting,value?"1":"0");
  if(versionsEnabled()!==value)throw new Error();
}
export const androidVersionKey=(key:string)=>"provider/"+key;
export function versionSource(frame:Pick<WorkspaceFrame,"androidOrigin"|"androidBoardId"|"names"|"doc">){
  const {androidOrigin,androidBoardId,names,doc}=frame;
  const key=androidOrigin?androidVersionKey(androidOrigin.key):androidBoardId?"android/"+androidBoardId:
    "workspace/"+JSON.stringify([location.pathname,doc.id,names?.fileName]);
  return {key,title:names?.title||names?.fileName||doc.id};
}
export function localVersionLibrary(allowed:()=>boolean,failed:()=>void):BoardVersions|undefined{
  try{
    if(!window.indexedDB)return;
    return boardVersions(window.indexedDB,{enabled:()=>allowed()&&versionsEnabled(),identify:versionSource,failed,
      encode:encodeVersion,decode:verifyVersion});
  }catch{return;}
}
