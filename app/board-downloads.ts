import type {BoardDocument} from "../core/document.ts";

const DOWNLOAD_LIFETIME=30_000;
type Download={url:string;key:string;versions:Map<string,Download>;timer?:ReturnType<typeof setTimeout>};

/** Keep the URL available while the browser takes ownership of each download. */
export class BoardDownloads{
  private versions=new WeakMap<BoardDocument,Map<string,Download>>();
  private active=new Set<Download>();

  repeat(doc:BoardDocument,key:string,name:string):boolean{
    const entry=this.versions.get(doc)?.get(key);
    if(!entry)return false;
    this.start(entry,name);
    return true;
  }
  download(doc:BoardDocument,key:string,type:string,name:string,content:()=>string|Blob){
    if(this.repeat(doc,key,name))return;
    const data=content();
    const url=URL.createObjectURL(typeof data==="string"?new Blob([data],{type}):data);
    let versions=this.versions.get(doc);
    if(!versions){versions=new Map();this.versions.set(doc,versions);}
    const entry={url,key,versions};
    versions.set(key,entry);this.active.add(entry);
    this.start(entry,name);
  }
  private start(entry:Download,name:string){
    clearTimeout(entry.timer);
    entry.timer=setTimeout(()=>this.release(entry),DOWNLOAD_LIFETIME);
    const link=document.createElement("a");
    link.href=entry.url;link.download=name;
    document.body.append(link);
    try{link.click();}finally{link.remove();}
  }
  private release(entry:Download){
    clearTimeout(entry.timer);
    entry.versions.delete(entry.key);this.active.delete(entry);
    URL.revokeObjectURL(entry.url);
  }
  dispose(){for(const entry of this.active)this.release(entry);}
}
