import {worldToLocal} from "../core/geometry.ts";
import type {BoardDocument,Id} from "../core/document.ts";
import type {Box,Point} from "../core/geometry.ts";
import {clampScroll,pageLayout,previewFormat,type PreviewFormat} from "../features/file-preview.ts";
import type {AssetVault} from "../features/image-assets.ts";
import type {PageBitmap,PreviewSource} from "../platform/preview-source.ts";
import {openOfficePreview} from "../platform/office-preview.ts";
import type {DrawGroup,Scene} from "../scene/board.ts";

type Entry={
  assetId:Id;format:PreviewFormat;box:Box;position:number;controller:AbortController;
  source?:PreviewSource;pages:Map<number,PageBitmap|null>;width:number;busy?:boolean;error?:string;
};
type Hit={entry:Entry;layout:ReturnType<typeof pageLayout>;track:boolean;y:number};
type Drag={id:number;type:string;current:Point;entry:Entry;start:Point;factor:number;position:number};
const MAX_READERS=12,MAX_JOBS=2;

const failure=(format:PreviewFormat)=>format==="ai"?"无法预览，请用 AI 另存为 PDF 兼容文件":
  format==="psd"?"无法读取 PSD 合成图，可下载原件":"无法预览此文件，可下载原件";

async function readFile(entry:Entry,vault:AssetVault){
  const {format,controller:{signal}}=entry;
  const file=vault.get(entry.assetId);
  if(!file)throw new Error();
  if(format==="ai"||format==="pdf"||format==="psd"){
    const {openDesignPreview}=await import("../platform/design-preview.ts");
    return openDesignPreview(format,file.bytes,signal);
  }
  return openOfficePreview(format,file.bytes,signal);
}

/** Only the editor owns readers and local scroll positions. No changes to history or saved assets. */
export class FilePreviews{
  private active=new Map<Id,Entry>();
  private positions=new Map<Id,number>();
  private vault?:AssetVault;
  private running=0;
  private refresh:()=>void;
  drag?:Drag;
  constructor(refresh:()=>void){this.refresh=refresh;}

  frame=(id:Id)=>this.active.get(id);
  clear(){
    for(const entry of this.active.values())entry.controller.abort();
    this.drag=undefined;this.active.clear();this.positions.clear();this.vault=undefined;
  }
  sync(scene:Scene,doc:BoardDocument,vault:AssetVault,scale:number){
    if(this.vault!==vault){this.clear();this.vault=vault;}
    if(!this.active.size&&!scene.some(group=>group.filePreview))return;
    const keep=new Set<Id>();
    // Prioritize the topmost files, including the one just dropped.
    for(let i=scene.length-1;i>=0&&keep.size<MAX_READERS;i--){
      const {id,filePreview:box}=scene[i];
      if(!box||box.width*scale<48)continue;
      const file=doc.objects[id];
      if(file?.kind!=="attachment")continue;
      const format=previewFormat(file.name);
      if(!format)continue;
      keep.add(id);
      const width=Math.min(1536,Math.ceil(box.width*scale*1.5/384)*384);
      let entry=this.active.get(id);
      if(!entry||entry.assetId!==file.assetId||entry.format!==format){
        entry?.controller.abort();
        entry={assetId:file.assetId,format,box,position:this.positions.get(id)??0,controller:new AbortController(),pages:new Map(),width};
        this.active.set(id,entry);
      }
      entry.box=box;
      if(width>entry.width&&format!=="psd"&&!entry.busy){
        entry.width=width;entry.pages.clear();
      }
    }
    for(const [id,entry] of this.active){
      if(keep.has(id))continue;
      if(this.drag?.entry===entry)this.drag=undefined;
      if(entry.position)this.positions.set(id,entry.position);else this.positions.delete(id);
      entry.controller.abort();this.active.delete(id);
    }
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
        for(const key of entry.pages.keys())if(key<first||key>last)entry.pages.delete(key);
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
      if(index===undefined)entry.source=await Promise.race([readFile(entry,vault),stopped]);
      else entry.pages.set(index,await Promise.race([entry.source!.render(index,entry.width),stopped]));
    }catch{
      if(index===undefined||controller.signal.aborted){
        entry.error=failure(entry.format);entry.source=undefined;controller.abort();
      }else entry.pages.set(index,null);
    }finally{clearTimeout(timeout);signal.removeEventListener("abort",stop!);}
  }

  hit(group:DrawGroup|undefined,point:Point):Hit|undefined{
    const box=group?.filePreview,entry=group&&this.active.get(group.id);
    if(!box||!entry?.source||entry.source.count<=1)return;
    const {x,y}=worldToLocal(point,box);
    if(x<0||x>box.width||y<0||y>box.height)return;
    const layout=pageLayout(box,entry.source,entry.position);
    return {entry,layout,track:x>=layout.available,y};
  }
  private scroll(entry:Entry,value:number){
    const position=clampScroll(value);
    if(position!==entry.position){entry.position=position;this.refresh();}
  }
  wheel(hit:Hit,delta:number){this.scroll(hit.entry,hit.entry.position+delta/hit.layout.range);}
  begin(hit:Hit,id:number,type:string,point:Point,zoom:number){
    const {entry,layout,track,y}=hit;
    const travel=entry.box.height-layout.thumb;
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
