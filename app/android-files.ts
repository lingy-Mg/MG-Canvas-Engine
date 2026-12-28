import {tr} from "./i18n.ts";
import {invoke,isTauri} from "@tauri-apps/api/core";
import {decodeBase64,encodeBase64,MAX_PROJECT_CHARS} from "../platform/project.ts";
import {validDigest,type AndroidOrigin,type DocumentAccess,type DocumentState} from "../platform/android-document.ts";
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
let exporting:Promise<void>|undefined;

type Destination={parts?:[string,number][];origin?:AndroidOrigin};
export async function saveAndroidFile(file:Blob,name:string,signal:AbortSignal,{parts,origin}:Destination={}):Promise<string|null>{
  // Automatic writes share the bounded native transfer slot with exports and large clipboard data.
  while(exporting&&origin)await exporting;
  if(exporting)throw new Error(tr("正在传输文件，请稍后重试。"));
  signal.throwIfAborted();
  let release!:()=>void;
  exporting=new Promise(resolve=>{release=resolve;});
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
    return await send(origin?{kind:"commit",key:origin.key,expected:origin.hash}:parts?{kind:"clipboard",parts}:{kind:"finish"});
  }catch(error){
    await send({kind:"cancel"}).catch(()=>{});
    if(String(error).includes("COPY_REQUIRES_NEW_FILE"))throw new Error(tr("导出请选择新文件名，不能覆盖已有文件。"));
    if(String(error).includes("EXPORT_UNVERIFIED"))throw new Error(tr("无法确认导出文件完整，请换个位置重新导出。"));
    throw error;
  }finally{exporting=undefined;release();}
}

export type AndroidOpen="next"|"pick"|"reopen"|"backup"|"authorize";
type Response=DocumentAccess&{error?:string;token?:string;size:number;name:string;data?:string;changed?:boolean;shared?:boolean};
async function documentRequest(request:Record<string,unknown>,dequeued?:()=>void){
  const result=await invoke<Response>("android_document",{request});
  // A native error consumes one intent. A failed IPC call consumes none that we can confirm.
  if(result.error||result.token||result.backup||result.previous)dequeued?.();
  if(result.error==="NOT_BOARD")throw new Error(tr("请选择 .mgcanvas 画板文件。"));
  if(result.error==="TOO_LARGE")throw new Error(tr("项目文件过大。"));
  if(result.error)throw new Error(tr("无法读取原文件，请检查授权或重新选择文件。"));
  return result;
}
export const probeAndroidDocument=(key:string)=>documentRequest({kind:"probe",key});
export const androidDocumentChanged=async(key:string)=>(await documentRequest({kind:"hint",key})).changed===true;
export const recoveredAndroidBackup=(key:string,hash:string)=>documentRequest({kind:"recovered",key,token:hash});
export const releaseAndroidDocument=(token:string)=>documentRequest({kind:"release",token}).catch(()=>{});
export async function acceptAndroidDocument(info:Response){
  const {persisted}=await documentRequest({kind:"accept",token:info.token,key:info.key});
  return {...info,persisted};
}

export async function readAndroidDocument(kind:AndroidOpen,signal:AbortSignal,key?:string,dequeued?:()=>void){
  const info=await documentRequest({kind:kind==="authorize"?"pick":kind,key},dequeued);
  const {token,size,name}=info;
  if(kind!=="backup"&&validDigest(info.key)){
    if(!token&&info.backup)return {unconfirmed:info.key};
    if(info.previous&&(!token||size===0)){
      if(token)await releaseAndroidDocument(token);
      return {unconfirmed:info.key,previous:true};
    }
  }
  if(!token)return;
  try{
    if(!Number.isSafeInteger(size)||size<=0||size>MAX_PROJECT_CHARS||!validDigest(info.hash)||
      kind!=="backup"&&!info.shared&&!validDigest(info.key))throw new Error(tr("无法打开工程。"));
    const chunks:Uint8Array<ArrayBuffer>[]=[];
    for(let offset=0;offset<size;offset+=CHUNK_BYTES){
      signal.throwIfAborted();
      const {data}=await documentRequest({kind:"chunk",token,offset});
      const bytes=decodeBase64(data,CHUNK_BYTES);
      if(bytes.length!==Math.min(CHUNK_BYTES,size-offset))throw new Error(tr("无法打开工程。"));
      chunks.push(bytes as Uint8Array<ArrayBuffer>);
    }
    return {file:new File(chunks,name),access:info};
  }catch(error){await releaseAndroidDocument(token);throw error;}
}

export function androidDocumentStatus(state:DocumentState,persisted:boolean){
  switch(state){
    case "checking":return tr("正在核对原文件");
    case "linked":return persisted?tr("原文件已连接 · 自动写回"):tr("本次打开可自动写回");
    case "pending":return tr("等待写回原文件");
    case "writing":return tr("正在写回原文件");
    case "saved":return tr("已写回原文件");
    case "readonly":return tr("原文件只读 · 仅在应用内编辑");
    case "unavailable":return tr("无法访问原文件 · 已暂停写回");
    case "conflict":return tr("原文件已更改 · 已暂停写回");
    case "backup":return tr("写回未确认 · 可恢复写入前版本");
    case "copy":return tr("无法安全写回 · 原文件未改动，请另存副本");
    case "failed":return tr("写回失败 · 请重试或另存副本");
  }
}
