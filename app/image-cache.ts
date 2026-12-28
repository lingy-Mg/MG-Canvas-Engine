import { AssetVault,inspectImage } from "../features/image-assets.ts";
import type { ImageHeader } from "../features/image-assets.ts";
import type { Decoded } from "../features/standalone.ts";
import type { Id } from "../core/document.ts";
import {isImageAsset} from "../core/document.ts";
import {PhotoPreviews} from "../renderers/canvas2d/photo-preview.ts";
import type {PreviewBudget} from "../renderers/canvas2d/preview-budget.ts";

export type Bitmap = ImageBitmap | HTMLImageElement | HTMLCanvasElement;
export function releaseBitmap(image:Bitmap):void {
  if("close" in image)image.close();
  else if("getContext" in image){image.width=0;image.height=0;}
  else image.removeAttribute("src");
}
const MAX_BITMAP_PIXELS=1_500_000;
export const MAX_CACHE_PIXELS=30_000_000;
function renderShape(width:number,height:number,limit=MAX_BITMAP_PIXELS):[number,number]{
  const scale=Math.min(1,Math.sqrt(limit/(width*height)));
  const side=(length:number)=>Math.min(limit,Math.max(1,Math.floor(length*scale)));
  return [side(width),side(height)];
}
function reduceBitmap(source:Bitmap,width:number,height:number,freeze=false,limit?:number):Bitmap{
  const [w,h]=renderShape(width,height,limit);
  if(w===width&&h===height&&!freeze)return source;
  const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext("2d");
  if(!ctx){releaseBitmap(source);throw new Error("无法创建图片预览。");}
  try{ctx.drawImage(source,0,0,w,h);return canvas;}
  finally{releaseBitmap(source);}
}
// File validation, direct import and viewport demand use one native decoder at a time.
let decoderReady:Promise<void>=Promise.resolve();
type DecodeOptions={signal?:AbortSignal;exportRaster?:boolean;scaler?:PreviewScaler;pixelLimit?:number;previews?:PhotoPreviews};
type DecodedPhoto=Decoded<Bitmap>&{preview?:ImageBitmap};
export function decodeBrowserImage(bytes:Uint8Array,header:ImageHeader,options:DecodeOptions={}):Promise<DecodedPhoto>{
  const result=decoderReady.then(()=>{
    options.signal?.throwIfAborted();
    return decodeBitmap(bytes,header,options);
  });
  decoderReady=result.then(()=>{},()=>{});
  return result;
}
function pngPreview(bytes:Uint8Array,header:ImageHeader,limit=MAX_BITMAP_PIXELS,previews?:PhotoPreviews){
  if(header.mime!=="image/png"||header.exif||header.animated)return;
  const [resizeWidth,resizeHeight]=renderShape(header.width,header.height,limit);
  const thumbnail=previews?.quarter(resizeWidth,resizeHeight);
  const resize:ImageBitmapOptions|undefined=header.width*header.height>limit?{resizeWidth,resizeHeight,resizeQuality:"high"}:undefined;
  if(!resize&&!thumbnail)return;
  const png=inspectImage(bytes);
  // An unrotated PNG has authoritative dimensions in IHDR. Keep native dimensions for EXIF.
  if(png.mime!==header.mime||png.exif||png.animated||png.width!==header.width||png.height!==header.height)return;
  return {resize,thumbnail};
}
// In Chromium, createImageBitmap can run its high-quality resize on the calling thread.
// Keep one worker for a run of visible large PNGs. The decoder queue serializes requests.
const scaleSource=`onmessage=async({data})=>{
  if(typeof createImageBitmap!=="function"){postMessage(undefined);return;}
  let bitmap;
  try{bitmap=await (data.resize?createImageBitmap(data.source,data.resize):createImageBitmap(data.source));}
  catch{postMessage(null);return;}
  if(data.thumbnail){
    let preview;
    try{
      const {width,height}=data.thumbnail,canvas=new OffscreenCanvas(width,height);
      canvas.getContext("2d").drawImage(bitmap,0,0,width,height);
      preview=canvas.transferToImageBitmap();
      postMessage({bitmap,preview},[bitmap,preview]);return;
    }catch{preview?.close();}
  }
  try{postMessage(bitmap,[bitmap]);}catch{bitmap.close();postMessage(null);}
};`;
type WorkerPhoto={bitmap:ImageBitmap;preview?:ImageBitmap};
class PreviewScaler {
  private worker?:Worker;
  private unavailable=false;
  close(){this.worker?.terminate();this.worker=undefined;}
  get available(){return !this.unavailable&&typeof Worker!=="undefined";}
  async scale(source:Blob,plan:NonNullable<ReturnType<typeof pngPreview>>,signal?:AbortSignal){
    if(!this.available)return;
    let cancel:(()=>void)|undefined;
    try{
      if(!this.worker){
        const url=URL.createObjectURL(new Blob([scaleSource],{type:"text/javascript"}));
        try{this.worker=new Worker(url);}finally{URL.revokeObjectURL(url);}
      }
      const worker=this.worker;
      const result=await new Promise<WorkerPhoto|null|undefined>((resolve,reject)=>{
        cancel=()=>reject(signal?.reason);
        signal?.addEventListener("abort",cancel,{once:true});
        worker.onerror=event=>{event.preventDefault();resolve(undefined);};
        worker.onmessageerror=()=>resolve(undefined);
        worker.onmessage=({data})=>{
          const photo:WorkerPhoto|null|undefined=data&&!("bitmap" in data)?{bitmap:data}:data;
          if(signal?.aborted){photo?.bitmap.close();photo?.preview?.close();}
          else resolve(photo);
        };
        worker.postMessage({source,...plan});
      });
      if(result!==undefined)return result;
    }catch{
      this.close();
      signal?.throwIfAborted();
    }finally{
      if(cancel)signal?.removeEventListener("abort",cancel);
    }
    this.unavailable=true;this.close();
  }
}
async function decodeBitmap(bytes:Uint8Array,header:ImageHeader,{signal,exportRaster,scaler,pixelLimit,previews}:DecodeOptions):Promise<DecodedPhoto>{
  const blobBytes=bytes.buffer instanceof ArrayBuffer?bytes as Uint8Array<ArrayBuffer>:Uint8Array.from(bytes);
  const source=new Blob([blobBytes],{type:header.mime});
  const vector=header.mime==="image/svg+xml";
  if(!vector&&typeof createImageBitmap==="function"){
    const plan=exportRaster?undefined:pngPreview(bytes,header,pixelLimit,scaler?.available?previews:undefined);
    const resize=plan?.resize;
    const scaled=plan&&scaler?await scaler.scale(source,plan,signal):undefined;
    if(scaled===null)throw new Error("图片解码失败。");
    if(!scaled)signal?.throwIfAborted();
    const image=scaled?.bitmap??await (resize?createImageBitmap(source,resize):createImageBitmap(source));
    if(signal?.aborted){releaseBitmap(image);scaled?.preview?.close();signal.throwIfAborted();}
    const {width,height}=image;
    if(plan&&width===(resize?.resizeWidth??header.width)&&height===(resize?.resizeHeight??header.height)){
      return {width:header.width,height:header.height,handle:image,preview:scaled?.preview};
    }
    scaled?.preview?.close();
    return {width,height,handle:reduceBitmap(image,width,height,false,pixelLimit)};
  }
  const url=URL.createObjectURL(source), image=vector?new Image(...renderShape(header.width,header.height,pixelLimit)):new Image();
  try{
    // Decoding SVG as an image keeps its document out of the workspace DOM and retains vector drawing.
    image.src=url;
    await image.decode();
    signal?.throwIfAborted();
    if(vector)return {width:header.width,height:header.height,handle:image};
    const {naturalWidth:width,naturalHeight:height}=image;
    return {width,height,handle:reduceBitmap(image,width,height,header.mime==="image/gif"||header.mime==="image/webp"||header.mime==="image/avif",pixelLimit)};
  }catch(error){releaseBitmap(image);throw error;}
  finally{URL.revokeObjectURL(url);}
}
type PendingDecode={id:Id;pixels:number;controller:AbortController;notify:boolean;
  next?:{ids:ReadonlySet<Id>;vault:AssetVault;remaining:number}};
const area=(bitmap:Bitmap)=>bitmap.width*bitmap.height;

export class ImageCache {
  private scaler=new PreviewScaler();
  private previews:PhotoPreviews;
  private images=new Map<Id,Bitmap>();
  private pixels=0;
  private visible:ReadonlySet<Id>=new Set();
  private loading?:PendingDecode;
  private failed=new Set<Id>();
  private invalidate:(decoded?:Id)=>void;
  private onFailure?:()=>void;
  constructor(invalidate:(decoded?:Id)=>void,onFailure?:()=>void,budget?:PreviewBudget){
    this.invalidate=invalidate;this.onFailure=onFailure;this.previews=new PhotoPreviews(budget);
  }
  get(id:Id):Bitmap|undefined{return this.images.get(id);}
  private store(id:Id,image:Bitmap,preview?:ImageBitmap){
    this.images.set(id,image);this.pixels+=area(image);this.previews.track(image,preview);
  }
  private drop(id:Id,image:Bitmap):void{
    this.previews.release(image);
    this.images.delete(id);this.pixels-=area(image);releaseBitmap(image);
  }
  /** Retain visible residents. Evict in admission order, only if the entire request fits. */
  private makeRoom(extra:number):boolean{
    let excess=this.pixels+extra-MAX_CACHE_PIXELS;
    if(excess<=0)return true;
    const victims:[Id,Bitmap][]=[];
    for(const entry of this.images){
      if(this.visible.has(entry[0]))continue;
      victims.push(entry);excess-=area(entry[1]);
      if(excess<=0){for(const [id,image] of victims)this.drop(id,image);return true;}
    }
    return false;
  }
  /** A newly imported, already decoded image shares the resident budget with pending previews. */
  add(id:Id,bitmap:Bitmap,notify=true):void{
    const existing=this.images.get(id),size=area(bitmap);
    if(existing){if(existing!==bitmap)releaseBitmap(bitmap);return;}
    this.failed.delete(id);
    if(!Number.isSafeInteger(size)||size<=0||size>MAX_BITMAP_PIXELS||!this.makeRoom(size+(this.loading?.pixels??0))){
      releaseBitmap(bitmap);return;
    }
    this.store(id,bitmap);
    if(notify)this.invalidate();
  }
  retain(ids:ReadonlySet<Id>):void{
    for(const [id,image] of this.images)if(!ids.has(id))this.drop(id,image);
    for(const id of this.failed)if(!ids.has(id))this.failed.delete(id);
    if(this.loading){
      this.loading.next=undefined;
      if(!ids.has(this.loading.id))this.loading.controller.abort();
    }
  }
  reset():void{
    this.retain(new Set());this.visible=new Set();this.scaler.close();
  }
  cancelPending():void{
    // Keep the decoder and its pixel reservation until it drains. A discarded
    // result must not invalidate the camera raster during a cached gesture.
    if(this.loading){this.loading.notify=false;this.loading.controller.abort();}
    this.scaler.close();
  }
  /** IDs come from bitmap lookups performed by this paint, including cache hits. */
  updateVisible(ids:ReadonlySet<Id>,vault:AssetVault,batch=1):void{
    this.visible=ids;
    if(this.loading){
      // The settled viewport may arrive before the cancelled decoder returns.
      if(ids.size)this.loading.notify=true;
      if(!ids.has(this.loading.id))this.loading.controller.abort();
      return;
    }
    let available=MAX_CACHE_PIXELS;
    for(const id of ids){const image=this.images.get(id);if(image)available-=area(image);}
    if(available<=0){this.scaler.close();return;}
    for(const id of ids){
      if(this.images.has(id)||this.failed.has(id))continue;
      const meta=vault.metadata(id);if(!isImageAsset(meta))continue;
      const [w,h]=renderShape(meta.pixelWidth,meta.pixelHeight),pixels=w*h;
      if(pixels>available)continue;
      const payload=vault.get(id);if(!payload||!this.makeRoom(pixels))continue;
      const job:PendingDecode={id,pixels,controller:new AbortController(),notify:true};this.loading=job;
      if(batch>1)job.next={ids,vault,remaining:batch-1};
      void this.decode(job,payload.bytes,{mime:meta.mime,width:meta.pixelWidth,height:meta.pixelHeight});
      return;
    }
    this.scaler.close();
  }
  private async decode(job:PendingDecode,bytes:Uint8Array,header:ImageHeader):Promise<void>{
    const {signal}=job.controller;
    let decoded:Id|undefined;
    try{
      const result=await decodeBrowserImage(bytes,header,{signal,scaler:this.scaler,previews:this.previews});
      const stale=signal.aborted||this.images.has(job.id);
      if(stale||result.width!==header.width||result.height!==header.height||area(result.handle)!==job.pixels){
        releaseBitmap(result.handle);result.preview?.close();
        if(!stale)this.failed.add(job.id);
      }else{
        this.store(job.id,result.handle,result.preview);
        decoded=job.id;
      }
    }catch{if(!signal.aborted&&!this.images.has(job.id))this.failed.add(job.id);}
    finally{
      this.loading=undefined;
      if(job.notify){
        this.invalidate(decoded);
        // Keep the single decoder busy until the requested repaint. Several
        // images can then appear together without a full draw per result.
        const next=job.next;
        if(next&&!signal.aborted&&next.ids===this.visible&&!this.loading)this.updateVisible(next.ids,next.vault,next.remaining);
      }
      if(this.failed.has(job.id))this.onFailure?.();
    }
  }
}
