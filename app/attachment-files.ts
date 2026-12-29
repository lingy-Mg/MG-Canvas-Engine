import {blobBytes} from "../platform/blob.ts";
import {invoke} from "@tauri-apps/api/core";
import {absoluteSource,filePath,referenceTo} from "../core/attachment-reference.ts";
import type {AttachmentObject,BoardDocument} from "../core/document.ts";
import {attachments,hasReferences,linkedFile,safeFilename,type Companion} from "../features/attachment-references.ts";
import {attachmentSizeLabel} from "../features/attachments.ts";
import {tr} from "./i18n.ts";

type Status={size:number;revision:string;error?:never}|{error:"busy"|"missing"|"denied";size?:never};
const action=<T>(kind:string,options:object={})=>invoke<T>("attachment_action",{action:{kind,...options}});
async function transfer(options:{source?:string;ticket?:string;name?:string;extract?:boolean},bytes?:Uint8Array){
  const header=new TextEncoder().encode(JSON.stringify(options)),size=new Uint8Array(4);
  new DataView(size.buffer).setUint32(0,header.length,true);
  const frame=new Blob([size,header,...bytes?[blobBytes(bytes)]:[]]);
  return new Uint8Array(await invoke<ArrayBuffer>("attachment_data",await frame.arrayBuffer()));
}

function droppedFile(file:File):Promise<string|undefined>{
  const host=(window as any).chrome?.webview;
  if(!host?.postMessageWithAdditionalObjects)return Promise.resolve(undefined);
  return new Promise(resolve=>{
    const key=crypto.randomUUID();
    const done=(path?:string)=>{
      clearTimeout(timer);
      window.removeEventListener("mg-attachment-file",receive);
      resolve(path);
    };
    function receive(event:Event){
      const [id,path]=(event as CustomEvent).detail;
      if(id===key)done(path);
    }
    const timer=setTimeout(done,2500);
    window.addEventListener("mg-attachment-file",receive);
    try{host.postMessageWithAdditionalObjects(JSON.stringify({mg_attachment:key}),[file]);}
    catch{done();}
  });
}
function temporaryFiles(folder:boolean):Promise<File[]>{
  return new Promise(resolve=>{
    const input=document.createElement("input");
    input.type="file";input.webkitdirectory=folder;
    input.onchange=()=>resolve(Array.from(input.files??[]));
    input.oncancel=()=>resolve([]);
    input.click();
  });
}

export class AttachmentFiles{
  // Keep one base for the session, including its undo frames. Only serialized
  // snapshots use the latest destination after Save As.
  base?:string;
  target?:string;
  seen=false;
  private statuses=new Map<string,Status>();
  private temporary=new Map<string,File>();
  private timer?:number;
  private remember=false;
  private epoch=0;
  private revision=0;
  private opening?:Promise<void>;
  private touched=false;
  private native:boolean;
  private doc:()=>BoardDocument;
  private changed:(keys:Set<string>)=>void;
  private signal:AbortSignal;
  constructor(native:boolean,doc:()=>BoardDocument,changed:(keys:Set<string>)=>void,signal:AbortSignal){
    this.native=native;this.doc=doc;this.changed=changed;this.signal=signal;
    const resume=()=>{if(this.seen&&!document.hidden)this.sync();};
    window.addEventListener("focus",resume,{signal});
    window.addEventListener("mg-attachment-change",()=>{
      if(!document.hidden&&this.seen)this.sync();
    },{signal});
    document.addEventListener("visibilitychange",resume,{signal});
    signal.addEventListener("abort",()=>{clearTimeout(this.timer);this.epoch++;this.revision++;},{once:true});
  }
  reset(){
    const reset=this.touched;
    this.epoch++;this.revision++;this.seen=false;this.touched=false;this.remember=false;
    this.base=this.target=undefined;
    this.temporary.clear();this.statuses.clear();clearTimeout(this.timer);
    this.opening=reset?action("reset").then(()=>{}).catch(()=>{}):undefined;
  }
  async ready(){
    if(!this.native)return;
    if(!this.touched){
      this.touched=true;
      const epoch=this.epoch;
      this.opening=Promise.resolve(this.opening).then(()=>action<{path?:string}>("base")).then(({path})=>{
        if(epoch===this.epoch&&path)this.base=this.target=filePath(path);
      });
    }
    await this.opening;
  }
  async desktop(){
    const {desktop}=await action<{desktop:string}>("base");
    return filePath(desktop)+"/board.mgcanvas";
  }
  saved(path:string){
    this.target=filePath(path);
    if(!this.base&&this.seen&&!attachments(this.doc()).some(o=>o.reference?.kind==="relative"))this.base=this.target;
    if(this.seen)this.sync(true);
  }
  path(item:AttachmentObject){
    return item.reference&&absoluteSource(item.reference,this.base);
  }
  state(item:AttachmentObject){
    return item.reference&&this.statuses.get(item.reference.path);
  }
  issue(item:AttachmentObject){
    const state=this.state(item);
    if(!state||state.error==="denied")return tr("等待授权，请重新定位或选择附件文件夹");
    if(state.error==="missing")return tr("缺少源文件，请重新定位");
    if(state.error==="busy")return tr("更新中，请稍后重试");
  }
  description(item:AttachmentObject){
    return this.issue(item)??attachmentSizeLabel(this.state(item)!.size!);
  }
  sync(remember=false,force=false){
    clearTimeout(this.timer);
    this.revision++;
    if(this.signal.aborted)return;
    if(!hasReferences(this.doc())){
      if(this.native&&this.seen)void action("suspend").catch(()=>{});
      return;
    }
    this.seen=true;
    if(!this.native)return;
    this.remember||=remember;
    this.timer=window.setTimeout(()=>void this.check(remember,force).catch(()=>{}),remember?80:0);
  }
  async check(remember=false,force=false){
    if(!this.native)return;
    clearTimeout(this.timer);
    const version=++this.revision,epoch=this.epoch;
    this.seen=true;
    try{
      await this.ready();
      if(version!==this.revision)return;
      const pairs=new Map<string,string>();
      for(const item of attachments(this.doc())){
        const source=this.path(item);
        if(source)pairs.set(item.reference!.path,source);
      }
      if(!pairs.size)return;
      const paths=[...new Set(pairs.values())];
      const next=await action<Status[]>("probe",{paths,remember:remember||this.remember});
      if(version!==this.revision)return;
      this.remember=false;
      const result=new Map(paths.map((path,i)=>[path,next[i]]));
      const keys=new Set<string>();
      for(const [key,path] of pairs){
        const state=result.get(path)!,old=this.statuses.get(key);
        if(force||JSON.stringify(old)!==JSON.stringify(state)){
          this.statuses.set(key,state);
          if(state.error!=="busy"||!old)keys.add(key);
        }
      }
      if(keys.size){
        if(!force)await new Promise(resolve=>setTimeout(resolve,300));
        if(epoch===this.epoch&&!this.signal.aborted)this.changed(keys);
      }
    }finally{
      if(version===this.revision&&!this.signal.aborted&&hasReferences(this.doc()))
        this.timer=window.setTimeout(()=>{if(!document.hidden)this.sync();},1200);
    }
  }
  async read(item:AttachmentObject){
    const temp=this.temporary.get(item.reference!.path);
    if(temp)return new Uint8Array(await temp.arrayBuffer());
    const source=this.path(item);
    if(!this.native||!source||this.issue(item))throw new Error(this.issue(item)??tr("附件数据缺失。"));
    return transfer({source});
  }
  async fromDrop(file:File){
    await this.ready();
    const path=await droppedFile(file);
    return path?referenceTo(path,this.base):undefined;
  }
  async pick(){
    await this.ready();
    const path=await action<string|null>("pick");
    return path?referenceTo(path,this.base):undefined;
  }
  async locate(items:AttachmentObject[],folder:boolean){
    const epoch=this.epoch;
    const key=(item:AttachmentObject)=>folder&&item.reference!.kind==="relative"?item.reference!.path.slice(2):item.reference!.path.split("/").pop()!;
    const paths=[...new Set(items.map(key))];
    if(folder&&!window.confirm(tr("仅连接所选文件夹中以下路径对应的文件。")+"\n"+paths.join("\n")))return;
    if(this.native){
      await this.ready();
      const found=folder?await action<Record<string,string>|null>("folder",{paths}):{[paths[0]]:await action<string|null>("pick")};
      if(epoch!==this.epoch||!found||!folder&&!found[paths[0]])return;
      const matches=items.flatMap(item=>{
        const path=found[key(item)];
        if(typeof path!=="string")return [];
        const ref=referenceTo(path,this.base);
        return [ref.path===item.reference!.path?item:linkedFile(item,ref,ref.path.split("/").pop())];
      });
      if(!matches.length)throw new Error(tr("所选文件夹没有匹配的附件。"));
      return matches;
    }
    const files=await temporaryFiles(folder);
    if(epoch!==this.epoch||!files.length)return;
    const sources=new Map(files.map(file=>[folder?file.webkitRelativePath.split("/").slice(1).join("/"):paths[0],file]));
    const changed=new Set<string>();
    for(const item of items){
      const file=sources.get(key(item)),path=item.reference!.path;
      if(!file)continue;
      this.temporary.set(path,file);
      this.statuses.set(path,{size:file.size,revision:String(file.lastModified)});
      changed.add(path);
    }
    if(!changed.size)throw new Error(tr("所选文件夹没有匹配的附件。"));
    this.changed(changed);
  }
  async prepare(name:string,pack:boolean,save=false){
    await this.ready();
    const id=crypto.randomUUID(),path=await action<string|null>("prepare",{name:safeFilename(name),pack,save,id});
    return path?{id,path:filePath(path)}:undefined;
  }
  async stage(ticket:string,{name,item}:Companion,bytes?:Uint8Array){
    const source=this.path(item);
    if(!source&&!bytes)throw new Error(item.name+" · "+tr("附件数据缺失。"));
    await transfer({source,ticket,name},bytes);
  }
  async extract(item:AttachmentObject,bytes?:Uint8Array){
    await this.ready();
    const source=this.path(item);
    if(!source&&!bytes)throw new Error(tr("附件数据缺失。"));
    const path=new TextDecoder().decode(await transfer({extract:true,name:safeFilename(item.name),source},bytes));
    return path?referenceTo(path,this.base):undefined;
  }
  finish(id:string,commit:boolean){return action<string>("finish",{id,commit});}
  reveal(){return action("reveal");}
}
