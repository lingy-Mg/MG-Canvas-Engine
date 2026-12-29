import {blobBytes} from "../platform/blob.ts";
import {tr} from "./i18n.ts";
import type {BoardDocument} from "../core/document.ts";
import type {NativeWrite} from "./native-clipboard.ts";
import type {ClipboardFragment} from "../features/clipboard.ts";
import {canvasClipboardContents,setClipboardContents} from "../platform/canvas-clipboard.ts";
import type {ClipboardContents} from "../platform/canvas-clipboard.ts";
import {groupBounds} from "../scene/board.ts";
import type {Scene} from "../scene/board.ts";
import {boardPngFrame} from "./png-render.ts";
import {clipboardPngFrame,scenePng,selectionSvg} from "./selection-image.ts";

// A user-initiated copy also works in HTTP previews and sandboxed editors.
export function copyThroughEvent(contents:ClipboardContents){
  let copied=false;
  const copy=(event:ClipboardEvent)=>{
    if(!event.clipboardData)return;
    setClipboardContents(event.clipboardData,contents);
    event.preventDefault();event.stopPropagation();copied=true;
  };
  document.addEventListener("copy",copy,true);
  try{
    if(!document.execCommand?.("copy")||!copied)throw new Error(tr("当前环境没有可写的剪贴板。"));
  }finally{document.removeEventListener("copy",copy,true);}
}

type CopySource={
  doc:BoardDocument;key:string;title:string;
  original?:boolean;
  native?:NativeWrite;
  capture:()=>ClipboardFragment|undefined;
  scene:()=>Scene;
};
type CopyCache={doc:BoardDocument;key:string;fragment:ClipboardFragment;data:Record<string,Blob>};
const yieldTask=()=>new Promise<void>(resolve=>setTimeout(resolve,0));

function prepareCopy(source:CopySource,fragment:ClipboardFragment,signal:AbortSignal){
  const svg=!!source.native||ClipboardItem.supports?.("image/svg+xml");
  const contents=yieldTask().then(()=>{
    signal.throwIfAborted();
    return canvasClipboardContents(fragment);
  });
  const data:Record<string,Promise<Blob>>={
    "text/plain":contents.then(({text})=>new Blob([text],{type:"text/plain"})),
    "text/html":contents.then(({html})=>new Blob([html!],{type:"text/html"})),
  };
  if(source.original){
    const {meta,bytes}=fragment.assets[0],mime=meta.mime;
    const blob=Promise.resolve(new Blob([blobBytes(bytes)],{type:mime}));
    // A custom web format keeps the encoded bytes even when the browser
    // sanitizes its matching standard image representation.
    const images:Record<string,Promise<Blob>>={};
    if(mime==="image/png"||ClipboardItem.supports?.(mime))images[mime]=blob;
    if(ClipboardItem.supports?.("web "+mime))images["web "+mime]=blob;
    return {...images,...data};
  }
  const previews=contents.then(async()=>{
    await yieldTask();
    await document.fonts.ready;
    signal.throwIfAborted();
    const scene=source.scene(),bounds=groupBounds(scene);
    if(!bounds)throw new Error(tr("选区没有可绘制内容。"));
    const frame=boardPngFrame(bounds,1,source.doc.theme);
    const assets=new Map(fragment.assets.map(item=>[item.meta.id,item]));
    const read=(id:string)=>assets.get(id);
    const png=await scenePng(scene,clipboardPngFrame(frame),read,false,signal);
    signal.throwIfAborted();
    const images:Record<string,Blob>={"image/png":png};
    if(svg)images["image/svg+xml"]=new Blob([selectionSvg(scene,source.title,frame,read)],{type:"image/svg+xml"});
    return images;
  });
  data["image/png"]=previews.then(images=>images["image/png"]);
  if(svg)data["image/svg+xml"]=previews.then(images=>images["image/svg+xml"]);
  return data;
}

/** One clipboard transaction per gesture. Promise-valued formats let us claim
 * user activation before layout, bitmap decoding or PNG encoding. */
export class SelectionClipboard{
  private previous?:CopyCache;
  private expiry?:ReturnType<typeof setTimeout>;
  private active?:AbortController;
  pending?:ClipboardFragment;

  cancel(){
    this.active?.abort();
    this.active=undefined;
    this.pending=undefined;
  }
  dispose(){
    this.cancel();
    clearTimeout(this.expiry);
    this.previous=undefined;
  }

  async writeOriginal(fragment:ClipboardFragment,write:(bytes:Uint8Array,mime:string,signal:AbortSignal)=>Promise<void>){
    this.dispose();
    const task=this.active=new AbortController();
    this.pending=fragment;
    try{
      const {meta,bytes}=fragment.assets[0];
      await write(bytes,meta.mime,task.signal);
      return !task.signal.aborted;
    }finally{
      if(this.active===task)this.cancel();
    }
  }

  async write(clipboard:Clipboard|undefined,source:CopySource){
    this.cancel();
    const {doc,key}=source;
    const cached=this.previous?.doc===doc&&this.previous.key===key?this.previous:undefined;
    const fragment=cached?.fragment??source.capture();
    if(!fragment)return;
    const task=this.active=new AbortController(),{signal}=task;
    this.pending=fragment;
    try{
      if(!cached)this.previous=undefined;
      const data=cached?.data??prepareCopy(source,fragment,signal);
      // Consume all promises even if the clipboard rejects the item immediately.
      const write=async(formats:Record<string,Blob|Promise<Blob>>)=>{
        const ready=Promise.all(Object.values(formats));
        if(!source.native){
          const publish=async()=>clipboard!.write([new ClipboardItem(formats)]);
          const [blobs]=await Promise.all([ready,publish()]);
          return blobs;
        }
        const blobs=await ready;
        signal.throwIfAborted();
        await source.native(Object.fromEntries(Object.keys(formats).map((key,i)=>[key,blobs[i]])),signal);
        return blobs;
      };
      let blobs:Blob[];
      try{
        blobs=await write(data);
      }catch{
        if(signal.aborted)return;
        const [text,html]=await Promise.all([data["text/plain"],data["text/html"]]);
        if(signal.aborted)return;
        await write({"text/plain":text,"text/html":html});
        return signal.aborted?undefined:"native";
      }
      if(signal.aborted)return;
      if(!cached&&blobs.reduce((sum,blob)=>sum+blob.size,0)<=8*1024*1024){
        this.previous={doc,key,fragment,data:Object.fromEntries(Object.keys(data).map((type,i)=>[type,blobs[i]]))};
        clearTimeout(this.expiry);
        this.expiry=setTimeout(()=>{this.previous=undefined;},10000);
      }
      return source.original&&Object.keys(data).length===2?"native":"full";
    }finally{
      if(this.active===task)this.cancel();
    }
  }
}
