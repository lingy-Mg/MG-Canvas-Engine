import {tr} from "./i18n.ts";
import {invoke,isTauri} from "@tauri-apps/api/core";
import {encodeBase64} from "../platform/project.ts";
import type {ClipboardContents} from "../platform/canvas-clipboard.ts";

export const isAndroidApp=()=>isTauri()&&/\bAndroid\b/i.test(navigator.userAgent);

export async function androidClipboard(contents?:ClipboardContents){
  try{
    const {text,html,mime,data}=await invoke<{text?:string;html?:string;mime?:string;data?:string}>("android_clipboard",contents);
    if(text!=null||html!=null||data)return {text:text??"",html:html??undefined,mime,data};
  }
  catch(error){throw new Error(String(error));}
}

const CHUNK_BYTES=256*1024;
let exporting=false;

export async function saveAndroidFile(file:Blob,name:string,signal:AbortSignal,parts?:[string,number][]):Promise<string|null>{
  if(exporting)throw new Error(tr("正在传输文件，请稍后重试。"));
  signal.throwIfAborted();
  exporting=true;
  const send=(request:Record<string,unknown>)=>invoke<string|null>("android_export",{request});
  try{
    await send({kind:"begin",name,mime:file.type,size:file.size});
    // Android WebView's Tauri transport uses JSON. Transfer bounded chunks to keep the file off the native UI thread.
    for(let offset=0;offset<file.size;offset+=CHUNK_BYTES){
      const chunk=new Uint8Array(await file.slice(offset,offset+CHUNK_BYTES).arrayBuffer());
      signal.throwIfAborted();
      await send({kind:"append",offset,data:encodeBase64(chunk)});
    }
    signal.throwIfAborted();
    return await send(parts?{kind:"clipboard",parts}:{kind:"finish"});
  }catch(error){
    await send({kind:"cancel"}).catch(()=>{});
    throw error;
  }finally{exporting=false;}
}
