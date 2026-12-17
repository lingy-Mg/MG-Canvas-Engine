import {getDocument,PDFWorker} from "pdfjs-dist";
import {previewScale,type PreviewSource} from "./preview-source.ts";

declare const __PSD_WORKER_SOURCE__:string;
declare const __PDF_WORKER_SOURCE__:string;
declare const __PDF_CMAPS__:Record<string,string>;

function localWorker(source:string){
  const url=URL.createObjectURL(new Blob([source],{type:"text/javascript"}));
  try{return new Worker(url);}
  finally{URL.revokeObjectURL(url);}
}

// PDF.js requests character maps by filename, e.g. for Chinese text without an embedded map.
const maps=__PDF_CMAPS__;
class LocalPdfData{
  async fetch({kind,filename}:{kind:string;filename:string}){
    if(kind!=="cMapUrl"||!Object.hasOwn(maps,filename))throw new Error("缺少内嵌 PDF 资源");
    return Uint8Array.from(atob(maps[filename]),c=>c.charCodeAt(0));
  }
}

async function composite(bytes:Uint8Array,signal:AbortSignal):Promise<PreviewSource>{
  const worker=localWorker(__PSD_WORKER_SOURCE__);
  try{
    const image=await new Promise<ImageBitmap>((resolve,reject)=>{
      signal.addEventListener("abort",()=>reject(signal.reason),{once:true});
      worker.onmessage=event=>event.data?resolve(event.data):reject(new Error());
      worker.onerror=reject;
      worker.postMessage(bytes,[bytes.buffer]);
    });
    if(signal.aborted){image.close();signal.throwIfAborted();}
    signal.addEventListener("abort",()=>image.close(),{once:true});
    return {count:1,aspect:image.width/image.height,render:async()=>image};
  }finally{worker.terminate();}
}

export async function openDesignPreview(format:"ai"|"pdf"|"psd",bytes:Uint8Array,signal:AbortSignal):Promise<PreviewSource>{
  signal.throwIfAborted();
  if(format==="psd")return composite(bytes,signal);
  if(!new TextDecoder().decode(bytes.subarray(0,1024)).includes("%PDF-"))throw new Error();
  const port=localWorker(__PDF_WORKER_SOURCE__);
  const worker=PDFWorker.create({port,verbosity:0});
  const task=getDocument({data:bytes,worker,verbosity:0,enableXfa:false,useWorkerFetch:false,useWasm:false,
    disableWorkerRendering:true,BinaryDataFactory:LocalPdfData,maxImageSize:24_000_000,canvasMaxAreaInBytes:32*1024*1024});
  signal.addEventListener("abort",()=>{
    // PDF.js normally acknowledges destruction and releases document fonts.
    // Bound shutdown even when a busy or unresponsive worker cannot reply.
    const kill=()=>{if(!worker.destroyed)worker.destroy();port.terminate();};
    const timer=setTimeout(kill,50);
    void task.destroy().catch(()=>{}).finally(()=>{clearTimeout(timer);kill();});
  },{once:true});
  const pdf=await Promise.race([task.promise,new Promise<never>((_,reject)=>{
    port.onerror=reject;
  })]);
  signal.throwIfAborted();
  const first=await pdf.getPage(1),size=first.getViewport({scale:1});
  previewScale(size.width,size.height,1);
  return {count:pdf.numPages,aspect:size.width/size.height,async render(index,width){
    const page=await pdf.getPage(index+1),size=page.getViewport({scale:1});
    signal.throwIfAborted();
    const viewport=page.getViewport({scale:previewScale(size.width,size.height,width)});
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
    const job=page.render({canvas,viewport});
    const cancel=()=>{job.cancel();canvas.width=canvas.height=0;};
    signal.addEventListener("abort",cancel,{once:true});
    try{await job.promise;return canvas;}
    finally{signal.removeEventListener("abort",cancel);page.cleanup();}
  }};
}
