import {invoke,isTauri} from "@tauri-apps/api/core";
import {decodeBase64} from "../platform/project.ts";
import {MAX_BOARD_ASSET_BYTES} from "../features/image-assets.ts";
import {IMAGE_MIMES} from "../core/document.ts";
import {androidClipboard,isAndroidApp,saveAndroidFile} from "./android-files.ts";

export const isMacApp=()=>isTauri()&&/^Mac/i.test(navigator.platform)&&!isAndroidApp();
type Contents={text?:string;html?:string;mime?:string;data?:string};
export type NativeWrite=(data:Record<string,Blob>,signal?:AbortSignal)=>Promise<void>;

let pending=Promise.resolve();
export const writeNativeClipboard:NativeWrite=(data,signal=new AbortController().signal)=>{
  const next=pending.then(()=>publish(data,signal));
  pending=next.catch(()=>{});
  return next;
};

async function publish(data:Record<string,Blob>,signal:AbortSignal){
  signal.throwIfAborted();
  const parts:[string,number][]=Object.entries(data).map(([mime,blob])=>[mime,blob.size]);
  const body=new Blob(Object.values(data));
  if(isAndroidApp()){
    if(body.size<=256*1024&&parts.every(([mime])=>mime.startsWith("text/"))){
      const text=await data["text/plain"]?.text()??"",html=await data["text/html"]?.text();
      signal.throwIfAborted();
      await androidClipboard({text,html});
    }else await saveAndroidFile(body,"clipboard",signal,{parts});
    return;
  }
  const bytes=await body.arrayBuffer();
  signal.throwIfAborted();
  await invoke("macos_clipboard",bytes,{headers:{"x-mgcanvas-parts":JSON.stringify(parts)}});
}

export function writeNativeText(text:string,html?:string){
  return writeNativeClipboard({"text/plain":new Blob([text]),...(html?{"text/html":new Blob([html])}:{})});
}

export async function readNativeClipboard(){
  const source:Contents|undefined=isAndroidApp()?await androidClipboard():await invoke<Contents>("macos_clipboard");
  const transfer=new DataTransfer();
  if(source?.text)transfer.setData("text/plain",source.text);
  if(source?.html)transfer.setData("text/html",source.html);
  const mime=IMAGE_MIMES.find(type=>type===source?.mime);
  if(mime&&source?.data){
    const bytes=decodeBase64(source.data,MAX_BOARD_ASSET_BYTES);
    transfer.items.add(new File([bytes],"image."+mime.split("/")[1].split("+")[0],{type:mime}));
  }
  return transfer;
}

export const macNameHeader=(name:string)=>JSON.stringify(name.toWellFormed()).replace(/[^\x20-\x7e]/g,c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"));

export async function saveMacFile(file:Blob,name:string,signal:AbortSignal,owner?:string){
  const bytes=await file.arrayBuffer();
  signal.throwIfAborted();
  const headers:Record<string,string>={"x-mgcanvas-name":macNameHeader(name)};
  if(owner){
    headers["x-mgcanvas-owner"]=owner;
    headers["x-mgcanvas-format"]="attachment";
    headers["x-mgcanvas-confirmed"]="1";
  }
  return invoke<string|null>("macos_export",bytes,{headers});
}
