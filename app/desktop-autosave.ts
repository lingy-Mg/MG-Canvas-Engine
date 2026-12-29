import {tr} from "./i18n.ts";
import {objectById} from "../core/document.ts";
import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import {flowPresets} from "../features/flow.ts";

const CHECKPOINT_DELAY=300;
const RETRY_DELAY=5000;
export const DESKTOP_IDLE_SAVE_MS=5000;
export const DESKTOP_CLOSE_SETTING="mg-canvas:untitled-close";
export const DESKTOP_INTERVAL_SETTING="mg-canvas:desktop-save-interval";
export const DESKTOP_MAX_SAVE_MS=60_000;
export type UntitledClose="local"|"desktop"|"choose";
export const untitledClose=(value:unknown):UntitledClose=>value==="choose"||value==="desktop"?value:"local";
export const saveInterval=(value:unknown)=>["0","5","10","30"].includes(String(value))?Number(value)*1000:DESKTOP_IDLE_SAVE_MS;
export const needsClearConfirmation=(previous:number,current:number)=>previous>0&&current===0;

export function noteName(doc:BoardDocument,uncommitted?:string){
  const line=(value?:string)=>Array.from(value?.trim().split(/\r?\n/,1)[0]??"").slice(0,48).join("");
  for(const id of doc.order){
    const item=doc.objects[id];
    const title=line(item.kind==="mindmap"?item.topics[item.rootId].text:
      item.kind==="text"?item.text:"label" in item?item.label:undefined);
    if(title)return title;
  }
  return line(uncommitted);
}

export function desktopFileStem(input:string){
  const name=input.trim().replace(/\.mgcanvas$/i,"").trim();
  if(!name||/^[.]|[.]$|[<>:"/\\|?*\p{Cc}]/u.test(name))return;
  const first=name.split(".",1)[0].trimEnd();
  if(/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³])$/i.test(first))return;
  if(Array.from(name).length<=110)return name;
}

const isNamingNode=(item:BoardObject|undefined)=>item?.kind==="mindmap"||item?.kind==="shape"&&!item.content;
export function desktopNamingNode(doc:BoardDocument,current?:Id,confirmed?:Id){
  const id=current&&isNamingNode(objectById(doc,current))?current:doc.order.find(id=>isNamingNode(doc.objects[id]));
  const node=id?doc.objects[id]:undefined;
  if(node?.kind==="mindmap")return {id:node.id,name:node.topics[node.rootId].text.trim().replace(/\s+/gu," ")||undefined};
  if(node?.kind==="shape"){
    const preset=Object.values(flowPresets).some(style=>style.shape===node.shape&&style.label===node.label);
    return {id:node.id,name:preset&&node.id!==confirmed?undefined:node.label.trim()||undefined};
  }
}

/** Return undefined for drafts without a publishable checkpoint, or "busy" to try again later. */
type PublishCheckpoint=()=>Promise<void>|"busy"|undefined;

/** Checkpoint from the first edit in a burst, publish only after the last. Both share one writer. */
export class DesktopAutosave {
  private revision=0;
  private durable=0;
  private idleAt=0;
  private firstAt?:number;
  private interval=DESKTOP_IDLE_SAVE_MS;
  setInterval(ms:number){
    if(ms===this.interval)return;
    this.interval=ms;
    if(!this.publish)return;
    this.stopTimer();
    if(!ms)this.idleAt=0;
    else if(this.firstAt!==undefined)this.idleAt=Math.min(Date.now()+ms,this.firstAt+DESKTOP_MAX_SAVE_MS);
    this.schedule();
  }
  private timer?:ReturnType<typeof setTimeout>;
  private running?:Promise<boolean>;
  private epoch=0;
  private stopped=false;
  private readonly write:()=>Promise<string|null>;
  private readonly held:()=>boolean;
  private readonly report:()=>void;
  private readonly publish?:PublishCheckpoint;
  error?:string;
  fallback?:string;
  get pending(){return this.durable!==this.revision;}
  get writing(){return this.running!==undefined;}
  constructor(write:()=>Promise<string|null>,held:()=>boolean,report:()=>void,publish?:PublishCheckpoint){
    this.write=write;this.held=held;this.report=report;this.publish=publish;
  }
  changed(){
    if(!this.pending)this.stopTimer();
    this.revision++;
    if(this.publish){
      const now=Date.now();
      this.firstAt??=now;
      if(this.interval)this.idleAt=Math.min(now+this.interval,this.firstAt+DESKTOP_MAX_SAVE_MS);
    }
    this.schedule();
  }
  schedule(){
    if(this.timer!==undefined||this.running||this.stopped||this.held()||!this.pending&&!this.idleAt)return;
    const delay=this.pending?(this.error?RETRY_DELAY:CHECKPOINT_DELAY):Math.max(0,this.idleAt-Date.now());
    this.timer=setTimeout(()=>{
      this.timer=undefined;
      if(this.held()||this.stopped)return;
      if(this.pending)void this.checkpoint();
      else this.publishWhenIdle();
    },delay);
  }
  private stopTimer(){clearTimeout(this.timer);this.timer=undefined;}
  private track(write:Promise<boolean>){
    this.running=write.finally(()=>{this.running=undefined;this.schedule();this.report();});
    this.report();return this.running;
  }
  private checkpoint(){
    if(this.running)return this.running;
    const epoch=this.epoch,revision=this.revision;
    return this.track(Promise.resolve().then(this.write).then(fallback=>{
      if(epoch===this.epoch){
        this.durable=revision;this.error=undefined;this.fallback=fallback??undefined;
        if(fallback&&revision===this.revision){this.idleAt=0;this.firstAt=undefined;}
      }
      return true;
    },error=>{
      if(epoch===this.epoch)this.error=error instanceof Error?error.message:String(error);
      return false;
    }));
  }
  private publishWhenIdle(){
    this.idleAt=0;this.firstAt=undefined;
    const epoch=this.epoch,revision=this.revision;
    const task=this.publish?.();
    if(!task)return;
    if(task==="busy"){
      if(this.interval)this.idleAt=Date.now()+RETRY_DELAY;this.schedule();return;
    }
    this.track(task.then(()=>{
      if(epoch===this.epoch)this.fallback=undefined;
      return true;
    },error=>{
      if(epoch===this.epoch&&revision===this.revision){
        this.fallback=tr("写回工程失败 · ")+(error instanceof Error?error.message:String(error));
        if(this.interval)this.idleAt=Date.now()+RETRY_DELAY;
      }
      // A flush only requires the recovery checkpoint, which is already durable.
      return true;
    }));
  }
  waitForWrite(){return this.running;}
  async flush():Promise<boolean>{
    while(!this.stopped&&(this.running||this.pending)){
      this.stopTimer();
      if(!await this.checkpoint())return false;
    }
    return !this.stopped;
  }
  reset(){
    this.stopTimer();this.firstAt=undefined;this.idleAt=0;this.epoch++;this.durable=++this.revision;this.error=undefined;this.fallback=undefined;
  }
  dispose(){this.stopped=true;this.reset();}
}
