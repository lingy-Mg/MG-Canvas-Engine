import {isRecord} from "../core/document.ts";
import {MAX_PROJECT_CHARS} from "./project.ts";

const CHUNK=160*1024;
const MAX_MESSAGE=MAX_PROJECT_CHARS+1024*1024;
const invalid=()=>new Error("共享消息过大或不完整。");

/** Keep large assets below IPC frame limits. Do not split a UTF-16 pair. */
export function* frames(json:string,realtime=false){
  if(json.length>MAX_MESSAGE)throw invalid();
  // Give previews a chance between shorter reliable chunks on slow links.
  const chunk=realtime?48*1024:CHUNK;
  let offset=0;
  while(json.length-offset>chunk){
    let end=offset+chunk;
    const code=json.charCodeAt(end-1);
    if(code>=0xd800&&code<=0xdbff)end--;
    yield "+"+json.slice(offset,end);
    offset=end;
  }
  yield "."+json.slice(offset);
}

export class ShareStream {
  readonly realtime:boolean;
  receivedLength=0;
  private partial="";
  private queue:string[]=[];
  private size=0;
  // Pointer samples use member numbers. File previews use object IDs. Neither
  // should build up a backlog while a reliable asset transfer is in progress.
  private latest=new Map<number|string,string>();
  private sending=false;
  private closed=false;
  private write:(data:string)=>Promise<void>;
  private failed:()=>void;
  constructor(write:(data:string)=>Promise<void>,failed:()=>void,realtime=false){
    this.write=write;this.failed=failed;
    this.realtime=realtime;
  }
  receive(data:string):Record<string,unknown>|undefined{
    if(this.closed)return;
    if(data.length<2||data.length>CHUNK+1||this.partial.length+data.length-1>MAX_MESSAGE)throw invalid();
    if(data[0]==="+"){this.partial+=data.slice(1);return;}
    if(data[0]!==".")throw invalid();
    const json=this.partial+data.slice(1);
    this.receivedLength=json.length;
    const value:unknown=JSON.parse(json);
    this.partial="";
    if(!isRecord(value)||typeof value.kind!=="string")throw invalid();
    return value;
  }
  send(message:object,key?:number|string){
    this.sendJSON(JSON.stringify(message),key);
  }
  sendJSON(json:string,key?:number|string){
    if(this.closed)return;
    if(key!==undefined)this.latest.set(key,json);
    else{
      this.size+=json.length;
      if(this.size>MAX_MESSAGE*2||this.queue.length>=256){this.close();this.failed();return;}
      this.queue.push(json);
    }
    if(!this.sending)void this.flush();
  }
  close(){this.closed=true;this.partial="";this.queue=[];this.latest.clear();}
  private async flush(){
    this.sending=true;
    try{
      while(!this.closed&&(this.queue.length||this.latest.size)){
        const next=this.queue.shift();
        const key=this.latest.keys().next().value!;
        const data=next??this.latest.get(key)!;
        if(next)this.size-=next.length;else this.latest.delete(key);
        for(const frame of frames(data,this.realtime)){
          if(this.closed)return;
          await this.write(frame);
        }
      }
    }catch{if(!this.closed){this.close();this.failed();}}
    finally{this.sending=false;}
  }
}

type Entry<T>={peer:number;message:T;size:number;latest?:string;prepare?:()=>Promise<void>;checking?:boolean};
type InboxHooks<T>={blocked:(message:T)=>boolean;apply:(peer:number,message:T)=>void;failed:(peer:number)=>void};

export const withinInboxLimit=(messages:number,chars:number)=>messages<=256&&chars<=MAX_PROJECT_CHARS+8*1024*1024;

/** Preserve order per connection while a different member is decoding images.
 * A guest only has one source, so host sequence numbers always stay ordered. */
export class EditInbox<T> {
  private hooks:InboxHooks<T>;
  private queue:Entry<T>[]=[];
  private size=0;
  private timer?:ReturnType<typeof setTimeout>;
  private closed=false;
  constructor(hooks:InboxHooks<T>){this.hooks=hooks;}
  push(entry:Entry<T>){
    if(this.closed)return;
    if(entry.latest!==undefined){
      const i=this.queue.findIndex(old=>old.peer===entry.peer&&old.latest===entry.latest);
      if(i>=0)this.size-=this.queue.splice(i,1)[0].size;
    }
    if(!withinInboxLimit(this.queue.length+1,this.size+entry.size)){
      this.hooks.failed(entry.peer);return;
    }
    this.queue.push(entry);this.size+=entry.size;
    this.drain();
  }
  remove(peer:number){
    this.queue=this.queue.filter(item=>{
      if(item.peer!==peer)return true;
      this.size-=item.size;return false;
    });
  }
  close(){
    this.closed=true;clearTimeout(this.timer);
    this.queue=[];this.size=0;
  }
  private schedule(delay:number){
    this.timer=setTimeout(()=>{this.timer=undefined;this.drain();},delay);
  }
  private async prepare(entry:Entry<T>){
    entry.checking=true;
    try{
      await entry.prepare!();
      entry.prepare=undefined;entry.checking=false;
    }catch{
      if(this.queue.includes(entry))this.hooks.failed(entry.peer);
      return;
    }
    this.drain();
  }
  private drain(){
    if(this.closed||this.timer!==undefined)return;
    const deadline=performance.now()+6;
    const waiting=new Set<number>();
    for(let i=0;i<this.queue.length;){
      const entry=this.queue[i];
      if(waiting.has(entry.peer)){i++;continue;}
      if(entry.prepare){
        waiting.add(entry.peer);
        if(!entry.checking)void this.prepare(entry);
        i++;continue;
      }
      if(this.hooks.blocked(entry.message)){this.schedule(16);return;}
      this.queue.splice(i,1);this.size-=entry.size;
      try{this.hooks.apply(entry.peer,entry.message);}
      catch{this.hooks.failed(entry.peer);}
      if(this.closed)return;
      if(performance.now()>=deadline&&this.queue.length){this.schedule(0);return;}
    }
  }
}
