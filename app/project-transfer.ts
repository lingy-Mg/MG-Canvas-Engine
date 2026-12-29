import {assertDocument,freezeData,objectKeys,rememberMatchingOrder} from "../core/document.ts";
import type {BoardDocument,BoardObject,Id,ValidatedDocument} from "../core/document.ts";
import {isValidatedHistoryDocument} from "../core/history.ts";
import type {AssetVault} from "../features/image-assets.ts";
import {encodeProject,encodeValidatedProject} from "../platform/project.ts";
import type {ProjectNames} from "../platform/project.ts";
import {isProjectArchiveWire,projectArchiveWire,readRecoverableProjectInput,readStartupArchive,readValidatedProjectInput,writeProjectArchive,writeProjectManifest} from "../platform/project-archive.ts";
import type {ProjectInput,ProjectPreview,ValidatedProjectPackage} from "../platform/project-archive.ts";
import type {ProjectFileEncoding,ProjectReply,ProjectWork} from "../platform/project-worker.ts";
import type {BackgroundWrite,WorkspaceFrame} from "../platform/workspace-store.ts";

declare const __PROJECT_WORKER_SOURCE__:string;
const WORKER_MIN_CHARS=256*1024;
const WRITE_BATCH=1024;
const WRITE_SLICE_MS=6;
export type OpenProjectPackage=ValidatedProjectPackage;

export function yieldToEditor():Promise<void>{
  const scheduler=(globalThis as {scheduler?:{yield?:()=>Promise<void>}}).scheduler;
  return scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0));
}

/** The worker is embedded so the same path serves the desktop, HTTP and an offline HTML file. */
function createProjectWorker(){
  if(typeof Worker==="undefined"||typeof __PROJECT_WORKER_SOURCE__==="undefined")return;
  let url:string|undefined;
  try{
    url=URL.createObjectURL(new Blob([__PROJECT_WORKER_SOURCE__],{type:"text/javascript"}));
    return new Worker(url);
  }catch{return;}
  finally{if(url)URL.revokeObjectURL(url);}
}

let prepared:Worker|undefined;
let idleTimer:ReturnType<typeof setTimeout>|undefined;
function idleWorker(worker:Worker){
  if(prepared){worker.terminate();return;}
  worker.onmessage=worker.onmessageerror=null;
  prepared=worker;
  const discard=()=>{if(prepared===worker){prepared=undefined;worker.terminate();}};
  worker.onerror=discard;
  idleTimer=setTimeout(discard,5000);
}
export function preloadProjectWorker(){
  if(prepared)return;
  const worker=createProjectWorker();
  if(worker)idleWorker(worker);
}

async function exchange<T>(signal:AbortSignal,read:(reply:ProjectReply,resume:(work:Promise<ProjectWork>)=>void)=>T|undefined,
    send:(worker:Worker,active:()=>boolean)=>void|Promise<void>):Promise<T|undefined>{
  signal.throwIfAborted();
  const worker=prepared??createProjectWorker();
  clearTimeout(idleTimer);
  prepared=undefined;
  if(!worker)return;
  let active=true,reusable=false;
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
          const result=read(reply,work=>{
            void work.then(message=>{
              if(!active)return;
              const transfer=message.kind==="prefix"&&message.data instanceof ArrayBuffer?[message.data]:[];
              worker.postMessage(message,transfer);
            }).catch(reject);
          });
          if(result!==undefined){
            // Only these terminal replies have no outstanding reads, row
            // buffers or open databases. Never reuse a cancelled worker.
            reusable=reply.kind==="written"||reply.kind==="verified";
            active=false;resolve(result);
          }
        }catch(error){active=false;reject(error);}
      };
      Promise.resolve(send(worker,()=>active)).catch(error=>{active=false;reject(error);});
    });
  }finally{
    active=false;
    signal.removeEventListener("abort",onAbort);
    if(reusable&&!signal.aborted)idleWorker(worker);
    else worker.terminate();
  }
}

/** Large, object-only checkpoints reuse the same token-checked IndexedDB
 * transaction. Keep the accepted write alive even if the viewport unmounts. */
export const writeCheckpoint:BackgroundWrite=async(entry,base,head,doc)=>{
  if(!base||!isValidatedHistoryDocument(doc))return;
  const {objects,order,...header}=doc;
  try{
    return await exchange<boolean>(new AbortController().signal,r=>r.kind==="saved"?r.matched:undefined,async(worker,active)=>{
      let start=performance.now();
      for(let i=0;i<order.length&&active();i+=512){
        const items=order.slice(i,i+512).map(id=>objects[id]);
        worker.postMessage({kind:"rows",items} satisfies ProjectWork);
        // scheduler.yield continuations can outrank the next paint for the
        // entire transfer. A timer gives input and rendering a turn too.
        if(performance.now()-start>=1.5){
          await new Promise(resolve=>setTimeout(resolve,0));start=performance.now();
        }
      }
      if(active())worker.postMessage({kind:"checkpoint",entry,base,head,header} satisfies ProjectWork);
    });
  }catch{
    // Some hosts disallow IndexedDB in workers. The original transaction
    // rechecks the same parent token, including after a failed transfer.
    return;
  }
};

type StartupArchive={prefixSize:number;readPrefix:(offset:number)=>Promise<Blob|ArrayBuffer>;preview:ProjectPreview;originalsChecked?:boolean};
export async function readProjectForOpen(encoded:ProjectInput,signal:AbortSignal,startup?:StartupArchive,rescue=false):Promise<OpenProjectPackage>{
  // A small compressed file can expand to a large manifest.
  if(typeof encoded!=="string"||encoded.length>=WORKER_MIN_CHARS||isProjectArchiveWire(encoded)){
    let doc:ValidatedDocument|undefined;
    let objects:Record<Id,BoardObject>=Object.create(null);
    const result=await exchange<OpenProjectPackage>(signal,(reply,resume)=>{
      if(reply.kind==="prefix"&&startup){
        const {offset}=reply;
        resume(startup.readPrefix(offset).then(data=>({kind:"prefix",offset,data})));
      }else if(reply.kind==="objects"){
        for(const [id,item] of reply.entries)objects[id]=freezeData(item);
      }else if(reply.kind==="manifest"){
        // Only the private codec worker can supply these converted, validated objects.
        // Structured clone drops frozen state, so freeze each batch before publishing.
        doc=Object.freeze({...freezeData(reply.header),objects:Object.freeze(objects)}) as ValidatedDocument;
        // A late asset failure can replace a split startup preview with a repaired snapshot.
        objects=Object.create(null);
        if(reply.ordered)rememberMatchingOrder(doc);
        startup?.preview(doc,reply.view);
      }else if(reply.kind==="read-end"&&doc){
        return {...reply.names,encoding:reply.encoding,document:doc,assets:reply.assets,
          ...(reply.rescueIssues?.length&&{rescueIssues:reply.rescueIssues}),
          ...(reply.recoveredVersion!==undefined&&{recoveredVersion:reply.recoveredVersion}),
          ...(reply.historyWarning&&{historyWarning:reply.historyWarning})};
      }
    },worker=>worker.postMessage({kind:"read",encoded,prefixSize:startup?.prefixSize,originalsChecked:startup?.originalsChecked,rescue} satisfies ProjectWork));
    if(result)return result;
    if(startup&&encoded instanceof Blob)return readStartupArchive(encoded,startup.prefixSize,startup.readPrefix,startup.preview,signal,startup.originalsChecked,rescue);
  }
  return (rescue?readRecoverableProjectInput:readValidatedProjectInput)(encoded,signal);
}
// Versions use content-based deduplication. No per-attempt timestamp and
// no previous ZIP. Only a boolean comes back from each strict read check.
export async function encodeVersion({doc,names,vault}:WorkspaceFrame,capture:()=>ReadonlyMap<Id,Uint8Array>){
  if(isValidatedHistoryDocument(doc)&&(doc.order.length>=2048||vault.byteLength>=1024*1024||Object.keys(doc.assets).length>=32)){
    const result=await writeWithWorker(doc,names??{},"version",new AbortController().signal,capture);
    if(result)return result;
  }
  return writeProjectArchive(doc,capture(),names);
}
export async function verifyVersion(data:Blob){
  if(data.size>=1024*1024||(prepared&&data.size>=64*1024)){
    const result=await exchange<boolean>(new AbortController().signal,r=>r.kind==="verified"?r.intact:undefined,
      worker=>worker.postMessage({kind:"verify",data} satisfies ProjectWork));
    if(result!==undefined)return result;
  }
  return (await readValidatedProjectInput(data)).recoveredVersion===undefined;
}

/** A decoded package already owns the original bytes. Copy only the buffers
 * transferred to the codec, so the in-progress open can still adopt them. */
export async function archiveForOpen(project:OpenProjectPackage,names:ProjectNames,signal:AbortSignal,previous?:Blob){
  const {document:doc,assets}=project;
  const capture=()=>new Map(assets.map(({meta,bytes})=>[meta.id,new Uint8Array(bytes)]));
  const result=await writeWithWorker(doc,names,"archive",signal,capture,previous);
  if(result)return result;
  signal.throwIfAborted();
  return writeProjectArchive(doc,new Map(assets.map(({meta,bytes})=>[meta.id,bytes])),names,signal,previous,Date.now());
}

export async function projectDownload(doc:BoardDocument,vault:AssetVault,names:ProjectNames,
    encoding:ProjectFileEncoding,signal:AbortSignal,pinned?:()=>ReadonlyMap<Id,Uint8Array>,previous?:Blob):Promise<Blob>{
  signal.throwIfAborted();
  if(vault.largeAssets)names={...names,largeAssets:true};
  const validated=isValidatedHistoryDocument(doc);
  if(!validated){
    if(encoding!=="archive")return new Blob([encodeProject(doc,vault,names,encoding)],{type:"application/json"});
    assertDocument(doc);
    return writeProjectArchive(doc,pinned?.()??vault.capture(doc),names,signal,previous,Date.now());
  }
  const capture=pinned??vault.captureSnapshot(doc);
  if(encoding==="archive"||doc.order.length>=WRITE_BATCH||Object.keys(doc.assets).length){
    const result=await writeWithWorker(doc,names,encoding,signal,capture,previous);
    if(result)return result;
  }
  signal.throwIfAborted();
  const assets=capture();
  if(encoding==="archive")return writeProjectArchive(doc,assets,names,signal,previous,Date.now());
  return new Blob([encodeValidatedProject(doc,assets,names,encoding)],{type:"application/json"});
}

export async function projectManifestDownload(doc:BoardDocument,names:ProjectNames,signal:AbortSignal):Promise<Blob>{
  if(isValidatedHistoryDocument(doc)){
    const result=await writeWithWorker(doc,names,"manifest",signal);
    if(result)return result;
  }else assertDocument(doc);
  return writeProjectManifest(doc,names,signal);
}

function writeWithWorker(doc:ValidatedDocument,names:ProjectNames,encoding:ProjectFileEncoding|"manifest"|"version",signal:AbortSignal,
    capture?:()=>ReadonlyMap<Id,Uint8Array>,previous?:Blob){
  return exchange<Blob>(signal,reply=>reply.kind==="written"?
    Object.assign(reply.blob,reply.historyWarning?{historyWarning:reply.historyWarning}:{}):undefined,async(worker,active)=>{
    const assets=capture?.()??new Map<Id,Uint8Array>(),transfer=[...assets.values()].map(bytes=>bytes.buffer);
    if(doc.order.length<WRITE_BATCH){
      worker.postMessage({kind:"write",doc,assets,names,encoding,previous} satisfies ProjectWork,transfer);
      return;
    }
    const {objects,...header}=doc;
    worker.postMessage({kind:"write-start",header,assets,names,encoding,previous} satisfies ProjectWork,transfer);
    await yieldToEditor();
    if(!active())return;
    let slice=performance.now();
    const ids=objectKeys(doc);
    for(let start=0;start<ids.length;start+=WRITE_BATCH){
      if(!active())return;
      const entries=ids.slice(start,start+WRITE_BATCH).map(id=>[id,objects[id]] as const);
      worker.postMessage({kind:"objects",entries} satisfies ProjectWork);
      if(start+WRITE_BATCH<ids.length&&performance.now()-slice>=WRITE_SLICE_MS){
        await yieldToEditor();
        slice=performance.now();
      }
    }
    if(active())worker.postMessage({kind:"write-end"} satisfies ProjectWork);
  });
}

export async function desktopProjectWire(doc:BoardDocument,vault:AssetVault,names:ProjectNames,signal:AbortSignal){
  return projectArchiveWire(await projectDownload(doc,vault,names,"archive",signal));
}
