import { AssetVault,inspectImage } from "../features/image-assets.ts";
import type { ImageHeader } from "../features/image-assets.ts";
import type { Decoded } from "../features/standalone.ts";
import type { Id } from "../core/document.ts";
import {isImageAsset} from "../core/document.ts";

export type Bitmap = ImageBitmap | HTMLImageElement | HTMLCanvasElement;
export function releaseBitmap(image:Bitmap):void {
  if("close" in image)image.close();
  else if("getContext" in image){image.width=0;image.height=0;}
  else image.removeAttribute("src");
}
const MAX_BITMAP_PIXELS=1_500_000;
export const MAX_CACHE_PIXELS=30_000_000;
function renderShape(width:number,height:number):[number,number]{
  const scale=Math.min(1,Math.sqrt(MAX_BITMAP_PIXELS/(width*height)));
  const side=(length:number)=>Math.min(MAX_BITMAP_PIXELS,Math.max(1,Math.floor(length*scale)));
  return [side(width),side(height)];
}
function reduceBitmap(source:Bitmap,width:number,height:number,freeze=false):Bitmap{
  const [w,h]=renderShape(width,height);
  if(w===width&&h===height&&!freeze)return source;
  const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext("2d");
  if(!ctx){releaseBitmap(source);throw new Error("无法创建图片预览。");}
  try{ctx.drawImage(source,0,0,w,h);return canvas;}
  finally{releaseBitmap(source);}
}
// File validation, direct import and viewport demand use one native decoder at a time.
let decoderReady:Promise<void>=Promise.resolve();
type DecodeOptions={signal?:AbortSignal;exportRaster?:boolean};
export function decodeBrowserImage(bytes:Uint8Array,header:ImageHeader,options:DecodeOptions={}):Promise<Decoded<Bitmap>>{
  const result=decoderReady.then(()=>{
    options.signal?.throwIfAborted();
    return decodeBitmap(bytes,header,options);
  });
  decoderReady=result.then(()=>{},()=>{});
  return result;
}
function pngPreviewSize(bytes:Uint8Array,header:ImageHeader):ImageBitmapOptions|undefined {
  if(header.mime!=="image/png"||header.width*header.height<=MAX_BITMAP_PIXELS)return;
  const png=inspectImage(bytes);
  // An unrotated PNG has authoritative dimensions in IHDR. Keep native dimensions for EXIF.
  if(png.exif||png.width!==header.width||png.height!==header.height)return;
  const [resizeWidth,resizeHeight]=renderShape(png.width,png.height);
  return {resizeWidth,resizeHeight,resizeQuality:"high"};
}
async function decodeBitmap(bytes:Uint8Array,header:ImageHeader,{signal,exportRaster}:DecodeOptions):Promise<Decoded<Bitmap>>{
  const blobBytes=bytes.buffer instanceof ArrayBuffer?bytes as Uint8Array<ArrayBuffer>:Uint8Array.from(bytes);
  const source=new Blob([blobBytes],{type:header.mime});
  const vector=header.mime==="image/svg+xml";
  if(!vector&&typeof createImageBitmap==="function"){
    const resize=exportRaster?undefined:pngPreviewSize(bytes,header);
    const image=await (resize?createImageBitmap(source,resize):createImageBitmap(source));
    if(signal?.aborted){releaseBitmap(image);signal.throwIfAborted();}
    const {width,height}=image;
    if(resize&&width===resize.resizeWidth&&height===resize.resizeHeight){
      return {width:header.width,height:header.height,handle:image};
    }
    return {width,height,handle:reduceBitmap(image,width,height)};
  }
  const url=URL.createObjectURL(source), image=vector?new Image(...renderShape(header.width,header.height)):new Image();
  try{
    // Decoding SVG as an image keeps its document out of the workspace DOM and retains vector drawing.
    image.src=url;
    await image.decode();
    signal?.throwIfAborted();
    if(vector)return {width:header.width,height:header.height,handle:image};
    const {naturalWidth:width,naturalHeight:height}=image;
    return {width,height,handle:reduceBitmap(image,width,height,header.mime==="image/gif"||header.mime==="image/webp"||header.mime==="image/avif")};
  }catch(error){releaseBitmap(image);throw error;}
  finally{URL.revokeObjectURL(url);}
}
type PendingDecode={id:Id;pixels:number;controller:AbortController};
const area=(bitmap:Bitmap)=>bitmap.width*bitmap.height;

export class ImageCache {
  private images=new Map<Id,Bitmap>();
  private pixels=0;
  private visible:ReadonlySet<Id>=new Set();
  private loading?:PendingDecode;
  private failed=new Set<Id>();
  private invalidate:()=>void;
  constructor(invalidate:()=>void){this.invalidate=invalidate;}
  get(id:Id):Bitmap|undefined{return this.images.get(id);}
  private drop(id:Id,image:Bitmap):void{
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
    this.images.set(id,bitmap);this.pixels+=size;
    if(notify)this.invalidate();
  }
  retain(ids:ReadonlySet<Id>):void{
    for(const [id,image] of this.images)if(!ids.has(id))this.drop(id,image);
    for(const id of this.failed)if(!ids.has(id))this.failed.delete(id);
    if(this.loading&&!ids.has(this.loading.id))this.loading.controller.abort();
  }
  reset():void{
    this.retain(new Set());this.visible=new Set();
  }
  /** IDs come from bitmap lookups performed by this paint, including cache hits. */
  updateVisible(ids:ReadonlySet<Id>,vault:AssetVault):void{
    this.visible=ids;
    if(this.loading){
      if(!ids.has(this.loading.id))this.loading.controller.abort();
      return;
    }
    let available=MAX_CACHE_PIXELS;
    for(const id of ids){const image=this.images.get(id);if(image)available-=area(image);}
    if(available<=0)return;
    for(const id of ids){
      if(this.images.has(id)||this.failed.has(id))continue;
      const meta=vault.metadata(id);if(!isImageAsset(meta))continue;
      const [w,h]=renderShape(meta.pixelWidth,meta.pixelHeight),pixels=w*h;
      if(pixels>available)continue;
      const payload=vault.get(id);if(!payload||!this.makeRoom(pixels))continue;
      const job:PendingDecode={id,pixels,controller:new AbortController()};this.loading=job;
      void this.decode(job,payload.bytes,{mime:meta.mime,width:meta.pixelWidth,height:meta.pixelHeight});
      return;
    }
  }
  private async decode(job:PendingDecode,bytes:Uint8Array,header:ImageHeader):Promise<void>{
    const {signal}=job.controller;
    try{
      const result=await decodeBrowserImage(bytes,header,{signal});
      if(signal.aborted||this.images.has(job.id))releaseBitmap(result.handle);
      else if(result.width!==header.width||result.height!==header.height||area(result.handle)!==job.pixels){
        releaseBitmap(result.handle);this.failed.add(job.id);
      }else{
        this.images.set(job.id,result.handle);this.pixels+=job.pixels;
      }
    }catch{if(!signal.aborted&&!this.images.has(job.id))this.failed.add(job.id);}
    finally{this.loading=undefined;this.invalidate();}
  }
}
