import {tr} from "./i18n.ts";
import {boxIntersectsRect,worldToLocal} from "../core/geometry.ts";
import type {AttachmentFiles} from "./attachment-files.ts";
import type {AttachmentObject,BoardDocument,Id} from "../core/document.ts";
import type {Box,Point,Rect} from "../core/geometry.ts";
import {clampScroll,pageControls,pageLayout,pagePosition,previewFormat,type FileHover,type PreviewFormat} from "../features/file-preview.ts";
import type {AssetVault} from "../features/image-assets.ts";
import type {PageBitmap,PreviewSource} from "../platform/preview-source.ts";
import {openOfficePreview} from "../platform/office-preview.ts";
import {openProjectPreview} from "./project-preview.ts";
import type {DrawGroup,Scene} from "../scene/board.ts";

export type FilePosition=Readonly<{id:Id;assetId:Id;position:number}>;
type Entry={
  linked?:AttachmentObject;
  id:Id;assetId:Id;format:PreviewFormat;box:Box;position:number;controller:AbortController;
  source?:PreviewSource;pages:Map<number,PageBitmap|null>;width:number;busy?:boolean;hover?:FileHover;error?:string;projectLabel?:string;
};
type Hit={entry:Entry;layout:ReturnType<typeof pageLayout>;track:boolean;y:number};
type Drag={id:number;type:string;current:Point;entry:Entry;start:Point;factor:number;position:number};
const MAX_READERS=12,MAX_JOBS=2;

// Scene queries also include selected objects and a margin around the viewport.
// Test the preview itself on both sets of axes, including rotated groups.
function inView(box:Box,view:Rect,scale:number){
  return box.width*scale>=48&&boxIntersectsRect(box,view);
}

// The PSD reader owns its ImageBitmap and closes it on abort. Page canvases
// belong to this cache and can release their backing stores immediately.
function discard(page:PageBitmap|null){
  if(page&&!("close" in page))page.width=page.height=0;
}
function discardPages(entry:Entry){
  for(const page of entry.pages.values())discard(page);
  entry.pages.clear();
}

const failure=(format:PreviewFormat)=>format==="ai"?tr("无法预览，请用 AI 另存为 PDF 兼容文件"):
  format==="psd"?tr("无法读取 PSD 合成图，可下载原件"):tr("无法预览此文件，可下载原件");

async function readFile(entry:Entry,vault:AssetVault,external?:AttachmentFiles){
  const {format,controller:{signal}}=entry;
  const bytes=entry.linked?await external!.read(entry.linked):undefined;
  signal.throwIfAborted();
  if(format==="mgcanvas")return openProjectPreview(vault,entry.assetId,signal,bytes);
  const design=format==="ai"||format==="pdf"||format==="psd";
  const reader=design?await import("../platform/design-preview.ts"):undefined;
  signal.throwIfAborted();
  const file=bytes?{bytes}:vault.get(entry.assetId);
  if(!file)throw new Error();
  if(design)return reader!.openDesignPreview(format,file.bytes,signal);
  return openOfficePreview(format,file.bytes,signal);
}

/** Scroll positions are independent of decoding, document history and saved assets. */
export class FilePreviews{
  private active=new Map<Id,Entry>();
  private positions=new Map<Id,FilePosition>();
  onScroll?:(value:FilePosition)=>void;
  get hasFrames(){return this.active.size>0;}
  private vault?:AssetVault;
  private running=0;
  private refresh:()=>void;
  drag?:Drag;
  private external?:AttachmentFiles;
  constructor(refresh:()=>void,external?:AttachmentFiles){this.refresh=refresh;this.external=external;}
  refreshReferences(paths:Set<string>){
    for(const entry of this.active.values())if(entry.linked?.reference&&paths.has(entry.linked.reference.path))this.release(entry);
    this.refresh();
  }

  private hovered?:Entry;
  hover(id?:Id,action?:FileHover){
    const next=id?this.active.get(id):undefined;
    if(next===this.hovered&&(!next||next.hover===action))return;
    if(this.hovered)this.hovered.hover=undefined;
    this.hovered=next;
    if(next)next.hover=action;
    this.refresh();
  }
  frame=(id:Id)=>this.active.get(id);
  status(id:Id,asset:Id,name:string){
    const entry=this.active.get(id);
    if(!entry||!entry.linked&&entry.assetId!==asset||entry.format!==previewFormat(name))return {state:"inactive"};
    if(entry.error)return {state:"failed",error:entry.error};
    if(!entry.source)return {state:"loading"};
    const {current,first,last}=pageLayout(entry.box,entry.source,entry.position);
    const bitmap=entry.pages.get(current);
    return {state:bitmap===null?"failed":bitmap?"ready":"loading",page:current+1,pageCount:entry.source.count,
      firstPage:first+1,lastPage:last+1,position:entry.position};
  }
  snapshot(doc:BoardDocument){
    return Array.from(this.positions.values()).filter(({id,assetId})=>{
      const item=doc.objects[id];
      return item?.kind==="attachment"&&item.assetId===assetId;
    });
  }
  /** Apply a room update even before a reader opens. Never re-publish a remote scroll. */
  receive(doc:BoardDocument,value:FilePosition){
    if(!value||typeof value.id!=="string"||typeof value.assetId!=="string")return false;
    const {id,assetId,position}=value,item=doc.objects[id];
    if(item?.kind!=="attachment"||item.assetId!==assetId||!previewFormat(item.name)||
      !Number.isFinite(position)||position<0||position>1)return false;
    this.remember({id,assetId,position});
    const entry=this.active.get(id);
    if(entry?.assetId===assetId&&entry.position!==position){
      entry.position=position;
      this.refresh();
    }
    return true;
  }
  private remember(value:FilePosition){
    if(value.position)this.positions.set(value.id,value);else this.positions.delete(value.id);
  }
  private release(entry:Entry){
    this.active.delete(entry.id);
    if(this.hovered===entry)this.hovered=undefined;
    entry.controller.abort();
    entry.source=undefined;
    discardPages(entry);
    if(this.drag?.entry===entry)this.drag=undefined;
  }
  suspend(){
    for(const entry of this.active.values())this.release(entry);
  }
  clear(){
    this.suspend();this.positions.clear();this.vault=undefined;
  }
  hasVisible(scene:Scene,view:Rect,scale:number){
    return scene.some(({filePreview})=>filePreview&&inView(filePreview,view,scale));
  }
  /** Cached and partial paints only need to inspect the open readers, never the full scene. */
  cull(view:Rect,scale:number,lookup:(id:Id)=>DrawGroup|undefined){
    for(const entry of this.active.values()){
      const box=lookup(entry.id)?.filePreview;
      if(!box||!inView(box,view,scale))this.release(entry);
    }
  }
  sync(scene:Scene,doc:BoardDocument,vault:AssetVault,scale:number,view:Rect){
    if(this.vault&&this.vault!==vault)this.clear();
    this.vault=vault;
    let keep:Set<Id>|undefined;
    // Prioritize the topmost files, including the one just dropped.
    for(let i=scene.length-1;i>=0&&(keep?.size??0)<MAX_READERS;i--){
      const {id,filePreview:box}=scene[i];
      if(!box||!inView(box,view,scale))continue;
      const file=doc.objects[id];
      if(file?.kind!=="attachment")continue;
      const format=previewFormat(file.name);
      if(!format)continue;
      (keep??=new Set()).add(id);
      const width=Math.min(1536,Math.ceil(box.width*scale*1.5/384)*384);
      let entry=this.active.get(id);
      const key=file.reference?"file:"+file.reference.path:file.assetId;
      if(!entry||entry.assetId!==key||entry.format!==format){
        if(entry)this.release(entry);
        const prior=this.positions.get(id);
        const position=prior?.assetId===key?prior.position:0;
        entry={id,assetId:key,linked:file.reference?file:undefined,format,box,position,controller:new AbortController(),pages:new Map(),width};
        this.active.set(id,entry);
      }
      entry.box=box;
      if(format==="mgcanvas")entry.projectLabel=tr("只读预览");
      if(width>entry.width&&format!=="psd"&&!entry.busy){
        entry.width=width;discardPages(entry);
      }
    }
    if(!keep){this.suspend();return;}
    for(const [id,entry] of this.active)if(!keep.has(id))this.release(entry);
    this.fill();
  }

  private fill(){
    const vault=this.vault;
    if(!vault)return;
    for(const [id,entry] of this.active){
      if(this.running>=MAX_JOBS)return;
      if(entry.busy||entry.error)continue;
      let index:number|undefined;
      if(entry.source){
        const {first,last}=pageLayout(entry.box,entry.source,entry.position);
        for(const [key,page] of entry.pages)if(key<first||key>last){
          discard(page);entry.pages.delete(key);
        }
        for(let i=first;i<=last;i++)if(!entry.pages.has(i)){index=i;break;}
        if(index===undefined)continue;
      }
      entry.busy=true;this.running++;
      void this.load(entry,vault,index).finally(()=>{
        entry.busy=false;this.running--;
        if(this.active.get(id)===entry)this.refresh();
        this.fill();
      });
    }
  }

  private async load(entry:Entry,vault:AssetVault,index?:number){
    const {controller}=entry,{signal}=controller;
    // A worker can fail before sending a reply. Always free the queue slot on cancellation.
    let stop:()=>void;
    const stopped=new Promise<never>((_,reject)=>{
      stop=()=>reject(signal.reason);
      signal.addEventListener("abort",stop,{once:true});
    });
    const timeout=setTimeout(()=>controller.abort(),20000);
    try{
      if(index===undefined){
        const source=await Promise.race([readFile(entry,vault,this.external),stopped]);
        if(!signal.aborted)entry.source=source;
      }else{
        const render=entry.source!.render(index,entry.width).then(page=>{
          if(signal.aborted)discard(page);else entry.pages.set(index,page);
        });
        await Promise.race([render,stopped]);
      }
    }catch{
      if(index===undefined||controller.signal.aborted){
        entry.error=(entry.linked&&this.external?.issue(entry.linked))??failure(entry.format);entry.source=undefined;controller.abort();
      }else entry.pages.set(index,null);
    }finally{clearTimeout(timeout);signal.removeEventListener("abort",stop!);}
  }

  navigation(id:Id,point:Point){
    const entry=this.active.get(id);
    if(!entry?.source||entry.source.count<2)return;
    const {box,source}=entry,{x,y}=worldToLocal(point,box);
    if(y>=0&&y<box.height-32)return;
    const layout=pageLayout(box,source,entry.position);
    const button=pageControls(box,source,layout).find(b=>x>=b.x&&x<b.x+b.width&&y>=b.y&&y<b.y+b.height);
    if(!button||button.page<0||button.page>=source.count)return;
    const {key,page,label}=button;
    return {id,hover:key,hint:label??(key==="previous"?tr("上一页"):tr("下一页")),run:()=>{
      if(this.active.get(id)===entry&&source===entry.source)this.scroll(entry,pagePosition(layout,page));
    }};
  }
  hit(group:DrawGroup|undefined,point:Point):Hit|undefined{
    const box=group?.filePreview,entry=group&&this.active.get(group.id);
    if(!box||!entry?.source||entry.source.count<=1)return;
    const {x,y}=worldToLocal(point,box);
    if(x<0||x>box.width||y<0||y>box.height)return;
    const layout=pageLayout(box,entry.source,entry.position);
    if(y>=layout.height)return;
    return {entry,layout,track:x>=layout.available,y};
  }
  private scroll(entry:Entry,ratio:number){
    const position=clampScroll(ratio);
    if(!Number.isFinite(position)||position===entry.position)return;
    entry.position=position;
    const value={id:entry.id,assetId:entry.assetId,position};
    this.remember(value);
    this.refresh();
    if(!entry.linked)this.onScroll?.(value);
  }
  wheel(hit:Hit,delta:number){this.scroll(hit.entry,hit.entry.position+delta/hit.layout.range);}
  begin(hit:Hit,id:number,type:string,point:Point,zoom:number){
    const {entry,layout,track,y}=hit;
    const travel=layout.height-layout.thumb;
    if(track&&(y<layout.thumbY||y>layout.thumbY+layout.thumb))this.scroll(entry,(y-layout.thumb/2)/travel);
    this.drag={id,type,current:point,entry,start:point,position:entry.position,factor:(track?1/travel:-1/layout.range)/zoom};
  }
  move(id:number,point:Point){
    const drag=this.drag;
    if(!drag||drag.id!==id)return false;
    drag.current=point;
    const angle=drag.entry.box.rotation;
    const dy=(point.y-drag.start.y)*Math.cos(angle)-(point.x-drag.start.x)*Math.sin(angle);
    this.scroll(drag.entry,drag.position+dy*drag.factor);
    return true;
  }
}
