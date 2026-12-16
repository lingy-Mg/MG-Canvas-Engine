import {objectById} from "../core/document.ts";
import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import {flowPresets} from "../features/flow.ts";

const CHECKPOINT_DELAY=300;
const RETRY_DELAY=5000;
export const DESKTOP_CLOSE_SETTING="mg-canvas:untitled-close";
export type UntitledClose="desktop"|"choose";
export const untitledClose=(value:unknown):UntitledClose=>value==="choose"?"choose":"desktop";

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

/** Keep one write in flight and give the first edit in a burst a fixed deadline. */
export class DesktopAutosave {
  private revision=0;
  private durable=0;
  private timer?:ReturnType<typeof setTimeout>;
  private running?:Promise<boolean>;
  private epoch=0;
  private stopped=false;
  private readonly write:()=>Promise<string|null>;
  private readonly held:()=>boolean;
  private readonly report:()=>void;
  error?:string;
  fallback?:string;
  get pending(){return this.durable!==this.revision;}
  get writing(){return this.running!==undefined;}
  constructor(write:()=>Promise<string|null>,held:()=>boolean,report:()=>void){
    this.write=write;this.held=held;this.report=report;
  }
  changed(){this.revision++;this.schedule();}
  schedule(){
    if(this.timer!==undefined||this.running||this.stopped||!this.pending||this.held())return;
    this.timer=setTimeout(()=>{
      this.timer=undefined;
      if(!this.held()&&!this.stopped)void this.checkpoint();
    },this.error?RETRY_DELAY:CHECKPOINT_DELAY);
  }
  private stopTimer(){clearTimeout(this.timer);this.timer=undefined;}
  private checkpoint(){
    if(this.running)return this.running;
    const epoch=this.epoch,revision=this.revision;
    this.running=Promise.resolve().then(this.write).then(fallback=>{
      if(epoch===this.epoch){this.durable=revision;this.error=undefined;this.fallback=fallback??undefined;}
      return true;
    },error=>{
      if(epoch===this.epoch)this.error=error instanceof Error?error.message:String(error);
      return false;
    }).finally(()=>{this.running=undefined;this.schedule();this.report();});
    this.report();return this.running;
  }
  waitForWrite(){return this.running;}
  async flush():Promise<boolean>{
    this.stopTimer();
    while(!this.stopped&&(this.running||this.pending)){
      if(!await this.checkpoint())return false;
      this.stopTimer();
    }
    return !this.stopped;
  }
  reset(){
    this.stopTimer();this.epoch++;this.durable=++this.revision;this.error=undefined;this.fallback=undefined;
  }
  dispose(){this.stopped=true;this.reset();}
}
