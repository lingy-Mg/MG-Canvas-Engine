import type {Plugin,TFile} from "obsidian";
import {StartupQueue} from "./startup-queue.ts";
import {boardStamp,readBoard} from "./storage.ts";

type Receiver={
  start(data:ArrayBuffer,ready:()=>void,failed:(message:string)=>void):void;
  error(message:string,retry:()=>void):void;
  clear():void;
  theme():void;
};
type Watch={
  intersecting:boolean;
  visible(show:boolean):void;
  refresh():void;
  theme():void;
};
type Read={path:string;stamp:string;bytes:Promise<ArrayBuffer>;waiting:number};
type Source={
  watches:Set<Watch>;version:number;
  refresh?:ReturnType<typeof setTimeout>;
  deadline?:number;
  pending?:Read;
  cached?:{stamp:string;path:string;data:ArrayBuffer;timer:ReturnType<typeof setTimeout>};
};

const maxCachedBytes=8*1024*1024;
const pools=new WeakMap<Plugin,WeakMap<Document,PreviewPool>>();

// Reading mode, Live Preview, and Bases share one set of listeners per
// window. Preview startup slots are separate from editable board tabs.
export function watchPreview(plugin:Plugin,element:HTMLElement,file:TFile,receiver:Receiver) {
  const doc=element.ownerDocument;
  let windows=pools.get(plugin);
  if(!windows)pools.set(plugin,windows=new WeakMap());
  let pool=windows.get(doc);
  if(!pool)windows.set(doc,pool=new PreviewPool(plugin,doc,()=>windows.delete(doc)));
  return pool.watch(element,file,receiver);
}

class PreviewPool {
  private readonly files=new Map<TFile,Source>();
  private readonly elements=new Map<HTMLElement,Watch>();
  private readonly vault:Plugin["app"]["vault"];
  private readonly doc:Document;
  private readonly observer:IntersectionObserver;
  private readonly queue:StartupQueue;
  private readonly close:()=>void;
  private retained=0;

  constructor(plugin:Plugin,doc:Document,empty:()=>void){
    const {vault,workspace}=plugin.app,win=doc.defaultView!;
    this.vault=vault;
    this.doc=doc;
    this.queue=new StartupQueue(callback=>win.requestAnimationFrame(callback));
    this.observer=new win.IntersectionObserver(entries=>{
      for(const entry of entries){
        const watch=this.elements.get(entry.target as HTMLElement);
        if(!watch)continue;
        watch.intersecting=entry.isIntersecting;
        watch.visible(!doc.hidden&&watch.intersecting);
      }
    },{rootMargin:"150px"});
    const visibility=()=>{
      for(const watch of this.elements.values())if(watch.intersecting)watch.visible(!doc.hidden);
    };
    doc.addEventListener("visibilitychange",visibility);
    const change=vault.on("modify",file=>{
      const source=this.files.get(file as TFile);
      if(!source)return;
      // Invalidate immediately, including same-size writes with unchanged
      // timestamps. Debounce the expensive rebuild once per source file.
      source.version++;
      source.pending=undefined;
      this.forget(source);
      clearTimeout(source.refresh);
      source.deadline??=Date.now()+3000;
      source.refresh=setTimeout(()=>{
        source.deadline=undefined;
        for(const watch of source.watches)watch.refresh();
      },Math.min(500,Math.max(0,source.deadline-Date.now())));
    });
    let dark=doc.body.classList.contains("theme-dark");
    const css=workspace.on("css-change",()=>{
      const next=doc.body.classList.contains("theme-dark");
      if(dark===next)return;
      dark=next;
      for(const watch of this.elements.values())watch.theme();
    });
    this.close=()=>{
      this.observer.disconnect();
      doc.removeEventListener("visibilitychange",visibility);
      vault.offref(change);
      workspace.offref(css);
      empty();
    };
  }

  private forget(source:Source){
    if(!source.cached)return;
    clearTimeout(source.cached.timer);
    this.retained-=source.cached.data.byteLength;
    source.cached=undefined;
  }

  private async read(file:TFile,source:Source,cancelled:()=>boolean) {
    const {path}=file,stamp=boardStamp(file),version=source.version;
    if(this.vault.getFileByPath(path)!==file)throw new Error("画板已移除或替换。");
    if(source.cached){
      if(source.cached.path===path&&stamp===source.cached.stamp)return source.cached.data.slice(0);
      this.forget(source);
    }
    let job=source.pending;
    if(!job||job.path!==path||job.stamp!==stamp)
      job=source.pending={path,stamp,bytes:readBoard(this.vault,file),waiting:0};
    job.waiting++;
    try{
      const data=await job.bytes;
      if(cancelled()||source.version!==version||this.files.get(file)!==source)return;
      if(this.vault.getFileByPath(path)!==file||boardStamp(file)!==stamp)throw new Error("画板已更改，请重试。");
      // Loading the iframe transfers (detaches) its buffer. A single reader
      // takes ownership directly. Only duplicates retain a short, bounded copy
      // to share with later startup batches, never an editor's save baseline.
      if(!source.cached&&source.watches.size>1&&stamp&&this.retained+data.byteLength<=maxCachedBytes){
        this.retained+=data.byteLength;
        source.cached={data,stamp,path,timer:setTimeout(()=>this.forget(source),3000)};
      }
      return source.cached||job.waiting>1?data.slice(0):data;
    }finally{
      job.waiting--;
      if(!job.waiting&&source.pending===job)source.pending=undefined;
    }
  }

  watch(element:HTMLElement,file:TFile,receiver:Receiver){
    const source:Source=this.files.get(file)??{version:0,watches:new Set()};
    this.files.set(file,source);
    let shown=false,ready=false,started=-1,revision=0;
    let cancel:(()=>void)|undefined,idle:ReturnType<typeof setTimeout>|undefined;
    const stop=(keepFrame=false)=>{
      clearTimeout(idle);
      if(started<0)return;
      revision++;
      started=-1;
      ready=false;
      cancel?.();
      cancel=undefined;
      if(!keepFrame)receiver.clear();
    };
    const start=()=>{
      stop(ready);
      const current=revision;
      started=source.version;
      cancel=this.queue.enqueue(()=>shown&&element.isConnected&&!this.doc.hidden?1:0,async release=>{
        started=source.version;
        const fail=(text:string)=>{
          release();
          if(current!==revision)return;
          if(!ready)receiver.clear();
          receiver.error(text,()=>{if(shown&&current===revision)start();});
        };
        try{
          const data=await this.read(file,source,()=>current!==revision);
          if(!data||current!==revision||started!==source.version||!element.isConnected){release();return;}
          receiver.start(data,()=>{
            release();
            if(current===revision)ready=true;
          },fail);
        }catch(error){fail("无法预览画板 · "+String(error));}
      });
    };
    const watch:Watch={
      intersecting:false,
      visible:show=>{
        if(shown===show)return;
        shown=show;
        clearTimeout(idle);
        if(show)watch.refresh();
        else if(ready)idle=setTimeout(stop,1000);
        else stop();
      },
      refresh:()=>{if(shown&&started!==source.version)start();},
      theme:receiver.theme,
    };
    source.watches.add(watch);
    this.elements.set(element,watch);
    this.observer.observe(element);
    return ()=>{
      if(this.elements.get(element)!==watch)return;
      this.observer.unobserve(element);
      this.elements.delete(element);
      source.watches.delete(watch);
      if(source.watches.size<2)this.forget(source);
      if(!source.watches.size){
        clearTimeout(source.refresh);
        this.files.delete(file);
      }
      stop();
      if(!this.elements.size)this.close();
    };
  }
}
