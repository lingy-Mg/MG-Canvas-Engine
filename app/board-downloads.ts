import type {BoardDocument} from "../core/document.ts";

const DOWNLOAD_LIFETIME=30_000;
type Download={file:Blob;url?:string;key:string;versions:Map<string,Download>;timer?:ReturnType<typeof setTimeout>};
type SaveFile=(file:Blob,name:string)=>Promise<string|null>;

/** Keep the URL available while the browser takes ownership of each download. */
export class BoardDownloads{
  private versions=new WeakMap<BoardDocument,Map<string,Download>>();
  private active=new Set<Download>();
  private saveFile?:SaveFile;
  constructor(saveFile?:SaveFile){this.saveFile=saveFile;}

  repeat(doc:BoardDocument,key:string,name:string):Promise<string|null>|undefined{
    const entry=this.versions.get(doc)?.get(key);
    return entry&&this.start(entry,name);
  }
  download(doc:BoardDocument,key:string,type:string,name:string,content:()=>string|Blob){
    const existing=this.repeat(doc,key,name);
    if(existing)return existing;
    const data=content();
    const file=typeof data==="string"?new Blob([data],{type}):data;
    let versions=this.versions.get(doc);
    if(!versions){versions=new Map();this.versions.set(doc,versions);}
    const entry={file,key,versions};
    versions.set(key,entry);this.active.add(entry);
    return this.start(entry,name);
  }
  private start(entry:Download,name:string){
    clearTimeout(entry.timer);
    entry.timer=setTimeout(()=>this.release(entry),DOWNLOAD_LIFETIME);
    if(this.saveFile)return this.saveFile(entry.file,name);
    const link=document.createElement("a");
    link.href=entry.url??=URL.createObjectURL(entry.file);link.download=name;
    document.body.append(link);
    try{link.click();}finally{link.remove();}
    return Promise.resolve(name);
  }
  private release(entry:Download){
    clearTimeout(entry.timer);
    entry.versions.delete(entry.key);this.active.delete(entry);
    if(entry.url)URL.revokeObjectURL(entry.url);
  }
  dispose(){for(const entry of this.active)this.release(entry);}
}
