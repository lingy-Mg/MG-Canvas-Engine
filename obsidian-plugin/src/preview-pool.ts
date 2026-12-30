import type {Plugin,TFile} from "obsidian";
import {StartupQueue} from "./startup-queue.ts";
import {boardStamp,readBoard} from "./storage.ts";

type Receiver={
  start(data:ArrayBuffer,ready:()=>void,issue:(message:string,stillLoading?:boolean)=>void,interrupted:()=>void):void;
  error(message:string,retry:()=>void):void;
  clear():void;
  theme():void;
};
type Watch={
  intersecting:boolean;
  visible(show:boolean,hiddenTab:boolean):void;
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
const hiddenBudget={limit:3,delay:30000};
const scrollBudget={limit:2,delay:1000};
const pools=new WeakMap<Plugin,WeakMap<Document,PreviewPool>>();

// Reading mode, Live Preview, and Bases share one set of listeners per
// window. Preview startup slots are separate from editable board tabs.
export function watchPreview(plugin:Plugin,element:HTMLElement,file:TFile,receiver:Receiver) {
  let windows=pools.get(plugin);
  if(!windows)pools.set(plugin,windows=new WeakMap());
  let dispose:(()=>void)|undefined;
  const attach=()=>{
    dispose?.();
    const doc=element.ownerDocument;
    let pool=windows.get(doc);
    if(!pool)windows.set(doc,pool=new PreviewPool(plugin,doc,()=>windows.delete(doc)));
    dispose=pool.watch(element,file,receiver,attach);
  };
  attach();
  return ()=>dispose?.();
}

class PreviewPool {
  private readonly files=new Map<TFile,Source>();
  private readonly elements=new Map<HTMLElement,Watch>();
  private readonly hidden=new Set<()=>void>();
  private readonly scrolled=new Set<()=>void>();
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
        // Obsidian hides inactive leaves with display:none. Scrolling a
        // preview offscreen keeps its layout box. Use the observer snapshot
        // rather than forcing layout for every embed on a tab switch.
        const box=entry.boundingClientRect;
        watch.visible(!doc.hidden&&watch.intersecting,doc.hidden||(box.width===0&&box.height===0));
      }
    },{rootMargin:"150px"});
    const visibility=()=>{
      for(const watch of this.elements.values())if(watch.intersecting)watch.visible(!doc.hidden,doc.hidden);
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

  watch(element:HTMLElement,file:TFile,receiver:Receiver,moveWindow:()=>void){
    const source:Source=this.files.get(file)??{version:0,watches:new Set()};
    this.files.set(file,source);
    let shown=false,started=-1,revision=0;
    let frame:"none"|"loading"|"ready"="none";
    let cancel:(()=>void)|undefined,idle:ReturnType<typeof setTimeout>|undefined;
    const resume=()=>{
      clearTimeout(idle);
      this.hidden.delete(stop);
      this.scrolled.delete(stop);
    };
    const stop=(keepFrame=false)=>{
      resume();
      if(started<0)return;
      revision++;
      started=-1;
      frame="none";
      cancel?.();
      cancel=undefined;
      if(!keepFrame)receiver.clear();
    };
    const park=(hiddenTab:boolean)=>{
      if(!element.isConnected||frame==="none"||(!hiddenTab&&frame==="loading")){stop();return;}
      // A mounted preview can still finish in the background, but must
      // not delay the next visible note. Releasing a lease is idempotent.
      cancel?.();
      const pool=hiddenTab?this.hidden:this.scrolled;
      const budget=hiddenTab?hiddenBudget:scrollBudget;
      pool.add(stop);
      idle=setTimeout(stop,budget.delay);
      if(pool.size>budget.limit)pool.values().next().value?.();
    };
    const start=()=>{
      stop(frame==="ready");
      const current=revision;
      started=source.version;
      cancel=this.queue.enqueue(()=>shown&&element.isConnected&&!this.doc.hidden?1:0,async release=>{
        started=source.version;
        const fail=(text:string,stillLoading=false)=>{
          release();
          if(current!==revision)return;
          if(!stillLoading&&frame!=="ready"){
            frame="none";
            if(!shown){stop();return;}
            receiver.clear();
          }
          receiver.error(text,()=>{if(shown&&current===revision)start();});
        };
        try{
          const data=await this.read(file,source,()=>current!==revision);
          if(!data||current!==revision||started!==source.version||!element.isConnected){release();return;}
          frame="loading";
          receiver.start(data,()=>{
            release();
            if(current===revision)frame="ready";
          },fail,()=>{
            if(current!==revision)return;
            if(element.ownerDocument!==this.doc){moveWindow();return;}
            stop();
            // A moved iframe loses its document even if the embed is still
            // in view. Ask for a fresh intersection before starting again.
            shown=watch.intersecting=false;
            this.observer.unobserve(element);
            this.observer.observe(element);
          });
        }catch(error){fail("无法预览画板 · "+String(error));}
      });
    };
    const watch:Watch={
      intersecting:false,
      visible:(show,hiddenTab)=>{
        if(shown===show)return;
        shown=show;
        if(show){resume();watch.refresh();}
        else park(hiddenTab);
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
