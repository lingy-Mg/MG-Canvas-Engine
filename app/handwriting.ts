import {drawingTheme} from "../renderers/drawing-theme.ts";
import {installedWriting,installWriting,type Hand,type Handwriting} from "../platform/handwriting.ts";
import {cachedWritingFiles,downloadsWriting,windowsWriting,writingFiles} from "../platform/windows-writing.ts";

declare const __WINDOWS_WRITING__:"editor"|"png";
type State="missing"|"downloading"|"failed"|"ready";
const states=new Map<Hand,State>();
const subscribers=new Set<()=>void>();
export function writingState(hand?:Hand):State{
  if(!downloadsWriting||!hand||installedWriting(hand))return "ready";
  return states.get(hand)??"missing";
}
function setState(hand:Hand,state:State){
  states.set(hand,state);
  subscribers.forEach(fn=>fn());
}
export function subscribeWriting(fn:()=>void){
  subscribers.add(fn);
  return ()=>{subscribers.delete(fn);};
}
export async function refreshWriting(){
  if(!downloadsWriting)return;
  const cached=await cachedWritingFiles().catch(():string[]=>[]);
  for(const hand of Object.keys(writingFiles) as Hand[]){
    if(installedWriting(hand)||states.get(hand)==="downloading")continue;
    if(writingFiles[hand].every(file=>cached.includes(file)))setState(hand,"ready");
    else if(states.get(hand)!=="failed")setState(hand,"missing");
  }
}

const pending=new Map<Hand,Promise<Handwriting|undefined>>();
// Settings tiles observe the active font. Simply opening the panel must
// not import or decode the Chinese fonts for every available style.
const listeners=new Map<Hand,Set<()=>void>>();
export function onWritingReady(token:string,paint:()=>void){
  const hand=drawingTheme(token).pen?.handwriting;
  if(!hand||installedWriting(hand))return;
  let group=listeners.get(hand);
  if(!group)listeners.set(hand,group=new Set());
  group.add(paint);
  return ()=>{group.delete(paint);};
}
/** Coalesce editor, settings and export requests. An unavailable font must
 * never prevent a document from opening with system fallbacks. */
export function prepareWriting(token?:string,download=false):Promise<Handwriting|undefined>|undefined{
  const hand=drawingTheme(token).pen?.handwriting;
  if(!hand||typeof FontFace==="undefined")return;
  const ready=installedWriting(hand);
  if(ready)return Promise.resolve(ready);
  let job=pending.get(hand);
  if(!job){
    if(download&&downloadsWriting&&writingState(hand)!=="ready")setState(hand,"downloading");
    job=loadWriting(hand,download).then(async data=>{
      if(!data)return;
      await installWriting(data);
      return installedWriting(hand);
    }).catch(()=>undefined);
    pending.set(hand,job);
    job.then(font=>{
      pending.delete(hand);
      if(downloadsWriting&&(download||font))setState(hand,font?"ready":"failed");
      if(!font)return;
      const group=listeners.get(hand);
      listeners.delete(hand);
      group?.forEach(paint=>paint());
    });
  }else if(download&&downloadsWriting&&writingState(hand)!=="downloading"){
    // A cache-only preview may have raced the user's first request.
    return job.then(font=>font??prepareWriting(token,true));
  }
  return job;
}

async function loadWriting(hand:Hand,download:boolean){
  if(typeof __WINDOWS_WRITING__!=="undefined")return windowsWriting(hand,download);
  const {default:data}=await (hand==="fineline"?import("../platform/fineline-data.ts"):
    hand==="manuscript"?import("../platform/manuscript-data.ts"):import("../platform/handwriting-data.ts"));
  if(data)return {hand,latin:hand==="journal"?data.journal!:data.draft,chinese:data.chinese,script:data.script,license:data.license};
}
