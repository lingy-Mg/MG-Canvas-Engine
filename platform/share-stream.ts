import {isRecord} from "../core/document.ts";
import {MAX_PROJECT_CHARS} from "./project.ts";

const CHUNK=160*1024;
const MAX_MESSAGE=MAX_PROJECT_CHARS+1024*1024;
const invalid=()=>new Error("共享消息过大或不完整。");

/** Keep large assets below IPC frame limits. Do not split a UTF-16 pair. */
export function* frames(json:string){
  if(json.length>MAX_MESSAGE)throw invalid();
  let offset=0;
  while(json.length-offset>CHUNK){
    let end=offset+CHUNK;
    const code=json.charCodeAt(end-1);
    if(code>=0xd800&&code<=0xdbff)end--;
    yield "+"+json.slice(offset,end);
    offset=end;
  }
  yield "."+json.slice(offset);
}

export class ShareStream {
  private partial="";
  private queue:string[]=[];
  private size=0;
  private pointers=new Map<number,string>();
  private sending=false;
  private closed=false;
  private write:(data:string)=>Promise<void>;
  private failed:()=>void;
  constructor(write:(data:string)=>Promise<void>,failed:()=>void){
    this.write=write;this.failed=failed;
  }
  receive(data:string):Record<string,unknown>|undefined{
    if(this.closed)return;
    if(data.length<2||data.length>CHUNK+1||this.partial.length+data.length-1>MAX_MESSAGE)throw invalid();
    if(data[0]==="+"){this.partial+=data.slice(1);return;}
    if(data[0]!==".")throw invalid();
    const value:unknown=JSON.parse(this.partial+data.slice(1));
    this.partial="";
    if(!isRecord(value)||typeof value.kind!=="string")throw invalid();
    return value;
  }
  send(message:object,pointer?:number){
    if(this.closed)return;
    const json=JSON.stringify(message);
    if(pointer!==undefined)this.pointers.set(pointer,json);
    else{
      this.size+=json.length;
      if(this.size>MAX_MESSAGE*2||this.queue.length>=256){this.close();this.failed();return;}
      this.queue.push(json);
    }
    if(!this.sending)void this.flush();
  }
  close(){this.closed=true;this.partial="";this.queue=[];this.pointers.clear();}
  private async flush(){
    this.sending=true;
    try{
      while(!this.closed&&(this.queue.length||this.pointers.size)){
        const next=this.queue.shift();
        const member=this.pointers.keys().next().value!;
        const data=next??this.pointers.get(member)!;
        if(next)this.size-=next.length;else this.pointers.delete(member);
        for(const frame of frames(data)){
          if(this.closed)return;
          await this.write(frame);
        }
      }
    }catch{if(!this.closed){this.close();this.failed();}}
    finally{this.sending=false;}
  }
}
