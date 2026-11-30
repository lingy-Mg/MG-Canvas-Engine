import {assertDocument,freezeData} from "../core/document.ts";
import type {BoardDocument,BoardObject,Id,ValidatedDocument} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import type {ProjectEncoding,ProjectNames,ProjectPackage} from "../platform/project.ts";
import type {ProjectReply,ProjectWork} from "../platform/project-worker.ts";

declare const __PROJECT_WORKER_SOURCE__:string;
const WORKER_MIN_CHARS=256*1024;
const WRITE_BATCH=1024;
export type OpenProjectPackage=Omit<ProjectPackage,"document">&{document:ValidatedDocument};

export function yieldToEditor():Promise<void>{
  const scheduler=(globalThis as {scheduler?:{yield?:()=>Promise<void>}}).scheduler;
  return scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0));
}

/** The worker is embedded so the same path serves the desktop, HTTP and an offline HTML file. */
async function exchange<T>(signal:AbortSignal,read:(reply:ProjectReply)=>T|undefined,
    send:(worker:Worker,active:()=>boolean)=>void|Promise<void>):Promise<T|undefined>{
  signal.throwIfAborted();
  if(typeof Worker==="undefined"||typeof __PROJECT_WORKER_SOURCE__==="undefined")return;
  const url=URL.createObjectURL(new Blob([__PROJECT_WORKER_SOURCE__],{type:"text/javascript"}));
  let worker:Worker;
  try{worker=new Worker(url);}catch{URL.revokeObjectURL(url);return;}
  let active=true;
  let onAbort:()=>void=()=>{};
  try{
    return await new Promise<T|undefined>((resolve,reject)=>{
      onAbort=()=>{active=false;reject(signal.reason);};
      signal.addEventListener("abort",onAbort,{once:true});
      worker.onerror=event=>{event.preventDefault();active=false;resolve(undefined);};
      worker.onmessageerror=()=>{active=false;resolve(undefined);};
      worker.onmessage=(event:MessageEvent<ProjectReply>)=>{
        const reply=event.data;
        try{
          if(reply.kind==="invalid")throw new Error(reply.message);
          const result=read(reply);
          if(result!==undefined){active=false;resolve(result);}
        }catch(error){active=false;reject(error);}
      };
      Promise.resolve(send(worker,()=>active)).catch(error=>{active=false;reject(error);});
    });
  }finally{
    active=false;
    signal.removeEventListener("abort",onAbort);
    worker.terminate();
    URL.revokeObjectURL(url);
  }
}

export async function readProjectForOpen(encoded:string,signal:AbortSignal):Promise<OpenProjectPackage>{
  if(encoded.length>=WORKER_MIN_CHARS){
    let header:Extract<ProjectReply,{kind:"read-start"}>|undefined;
    const objects:Record<Id,BoardObject>=Object.create(null);
    const result=await exchange<OpenProjectPackage>(signal,reply=>{
      if(reply.kind==="read-start")header=reply;
      else if(reply.kind==="objects"){
        for(const [id,item] of reply.entries)objects[id]=freezeData(item);
      }else if(reply.kind==="read-end"&&header){
        // Only the private codec worker can supply these converted, validated objects.
        // Structured clone drops frozen state, so freeze each batch before publishing.
        const doc=Object.freeze({...freezeData(header.header),objects:Object.freeze(objects)}) as ValidatedDocument;
        return {...header.names,encoding:header.encoding,document:doc,assets:header.assets};
      }
    },worker=>worker.postMessage({kind:"read",encoded} satisfies ProjectWork));
    if(result)return result;
  }
  signal.throwIfAborted();
  const project=decodeProject(encoded.replace(/^\uFEFF/,""));
  assertDocument(project.document);
  return {...project,document:project.document as ValidatedDocument};
}
export async function projectDownload(doc:BoardDocument,vault:AssetVault,names:ProjectNames,
    encoding:ProjectEncoding,signal:AbortSignal):Promise<Blob>{
  if(doc.order.length>=WRITE_BATCH||Object.keys(doc.assets).length){
    // Hold one private byte snapshot so that a worker failure can retry after later edits.
    const assets=[...vault.capture(doc)].map(([id,bytes])=>({meta:doc.assets[id],bytes}));
    const result=await exchange<Blob>(signal,reply=>reply.kind==="written"?reply.blob:undefined,async(worker,active)=>{
      const {objects,...header}=doc;
      worker.postMessage({kind:"write-start",header,assets,names,encoding} satisfies ProjectWork);
      const ids=Object.keys(objects);
      for(let start=0;start<ids.length;start+=WRITE_BATCH){
        if(!active())return;
        const entries=ids.slice(start,start+WRITE_BATCH).map(id=>[id,objects[id]] as const);
        worker.postMessage({kind:"objects",entries} satisfies ProjectWork);
        if(start+WRITE_BATCH<ids.length)await yieldToEditor();
      }
      if(active())worker.postMessage({kind:"write-end"} satisfies ProjectWork);
    });
    if(result)return result;
    vault=new AssetVault(assets);
  }
  signal.throwIfAborted();
  return new Blob([encodeProject(doc,vault,names,encoding)],{type:"application/json"});
}
