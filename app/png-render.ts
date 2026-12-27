import { isId,isImageAsset,isRecord,objectById } from "../core/document.ts";
import type {BoardDocument,Id} from "../core/document.ts";
import type {AssetPayload} from "../features/image-assets.ts";
import {PNG_PADDING as padding,type PngFrame} from "../features/png-layout.ts";
import {readProjectInput} from "../platform/project-archive.ts";
import { buildScene, groupBounds } from "../scene/board.ts";
import type {Scene} from "../scene/board.ts";
import { CanvasView } from "../renderers/canvas2d/canvas.ts";
import {prepareWriting} from "./handwriting.ts";
import { decodeBrowserImage, MAX_CACHE_PIXELS, releaseBitmap } from "./image-cache.ts";
import type { Bitmap } from "./image-cache.ts";

export {BOARD_PNG_SCALES,boardPngFrame} from "../features/png-layout.ts";

export class RenderFailure extends Error {
  code:string;
  constructor(code:string,message:string){super(message);this.code=code;}
}
function readRegion(region:unknown){
  const invalid=()=>new RenderFailure("INVALID","Expected a finite PNG region with positive width and height");
  if(!isRecord(region))throw invalid();
  const {x,y,width,height}=region;
  if(typeof x!=="number"||typeof y!=="number"||typeof width!=="number"||typeof height!=="number"||
    ![x,y,width,height,x+width,y+height].every(Number.isFinite)||x+width<=x||y+height<=y)throw invalid();
  return {min:{x,y},max:{x:x+width,y:y+height}};
}
export async function renderPng(canvas:HTMLCanvasElement,encodedProject:string,options:unknown) {
  if(!isRecord(options))throw new RenderFailure("INVALID","Expected PNG render options");
  const {id,scale:requested,region}=options;
  if(id!==undefined&&!isId(id))throw new RenderFailure("INVALID","Expected a valid board object ID");
  if(id!==undefined&&region!==undefined)throw new RenderFailure("INVALID","Use an object ID or a world region");
  const regionBounds=region===undefined?undefined:readRegion(region);
  const project=await readProjectInput(encodedProject);
  if(id!==undefined&&!objectById(project.document,id))throw new RenderFailure("NOT_FOUND","Unknown object ID");
  if(requested!==undefined&&(typeof requested!=="number"||!Number.isFinite(requested)||requested<0.05||requested>8))
    throw new RenderFailure("INVALID","Scale must be between 0.05 and 8 pixels per world unit");
  const {png,metadata}=await renderBoardPng(canvas,project.document,project.assets,id===undefined?undefined:[id],requested,regionBounds);
  const scope=regionBounds?{kind:"region"}:id===undefined?{kind:"board"}:{kind:"object",id};
  return {png,metadata:{...metadata,scope}};
}

export async function renderBoardPng(canvas:HTMLCanvasElement,doc:BoardDocument,assets:readonly AssetPayload[],ids?:readonly Id[],requested?:number,
  region?:NonNullable<PngFrame["bounds"]>){
  await document.fonts.ready;
  const board=buildScene(doc,undefined,ids);
  const scene=region?board.filter(({bounds})=>bounds.min.x<=region.max.x&&bounds.max.x>=region.min.x&&
    bounds.min.y<=region.max.y&&bounds.max.y>=region.min.y):board;
  const bounds=region??groupBounds(scene),pad=region?0:padding;
  const spanX=bounds?bounds.max.x-bounds.min.x:0,spanY=bounds?bounds.max.y-bounds.min.y:0;
  const scale=requested??Math.min(1,(1600-2*pad)/Math.max(1,spanX),(1200-2*pad)/Math.max(1,spanY));
  function extent(span:number,limit:number){
    const pixels=Math.max(1,Math.ceil(span*scale))+2*pad;
    // A limiting extent can round a fraction of a pixel above its integral cap.
    return requested===undefined?Math.min(limit,pixels):pixels;
  }
  const width=bounds?extent(spanX,1600):256,height=bounds?extent(spanY,1200):192;
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width>4096||height>4096||width*height>8388608)
    throw new RenderFailure("TOO_LARGE","PNG exceeds the pixel limit. Use auto scale, a smaller scale or a smaller region.");
  const offset=bounds?{x:pad-bounds.min.x*scale,y:pad-bounds.min.y*scale}:{x:width/2,y:height/2};
  if(!Number.isFinite(offset.x)||!Number.isFinite(offset.y))throw new RenderFailure("INVALID","PNG coordinates exceed the supported scale");
  const byId=new Map(assets.map(asset=>[asset.meta.id,asset]));
  return paintBoardPng(canvas,scene,id=>byId.get(id),{width,height,scale,offset,bounds,drawingTheme:doc.theme});
}

export async function paintBoardPng(canvas:HTMLCanvasElement,scene:Scene,
  asset:(id:Id)=>AssetPayload|undefined,{width,height,scale,offset,bounds,drawingTheme}:PngFrame,ratio=1,backgroundGrid=true,signal?:AbortSignal){
  const view=new CanvasView(canvas,{background:backgroundGrid?"dots":"none"});
  if(backgroundGrid||scene.some(group=>group.drawing)){
    const writing=prepareWriting(drawingTheme);
    if(writing)await writing;
    view.setDrawingTheme(drawingTheme);
  }
  const images=await pngImages(scene,asset,signal);
  try{
    view.setTheme("light");view.sizePixels(width,height,ratio);
    if(canvas.width!==width||canvas.height!==height)throw new Error("Canvas cannot allocate the requested PNG dimensions");
    view.draw(scene,{zoom:scale/ratio,offset:{x:offset.x/ratio,y:offset.y/ratio}},[],undefined,images.get);
    const png=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
    if(!png)throw new Error("Canvas PNG encoding failed");
    return {png,metadata:{width,height,scale,offset,bounds:bounds??null,background:view.backgroundColor,
      objectCount:scene.length,imageCount:images.count}};
  }finally{images.release();}
}

/** Freeze each image once for the entire render. For file exports give small
 * sources their native size first, then divide the remaining budget equally.
 * CLI and clipboard callers retain their existing per-bitmap sampling. */
export async function pngImages(scene:Scene,asset:(id:Id)=>AssetPayload|undefined,signal?:AbortSignal,budget?:number){
  const needed=new Set<string>();
  for(const group of scene)for(const item of group.items)if(item.kind==="image")needed.add(item.assetId);
  const images=[...needed].map(id=>{
    const source=asset(id);
    if(!source||!isImageAsset(source.meta))throw new RenderFailure("INVALID","Missing image data for "+id);
    return {meta:source.meta,bytes:source.bytes,pixels:source.meta.pixelWidth*source.meta.pixelHeight};
  });
  if(budget!==undefined)images.sort((a,b)=>a.pixels-b.pixels);
  const bitmaps=new Map<string,Bitmap>();
  const release=()=>{for(const bitmap of bitmaps.values())releaseBitmap(bitmap);bitmaps.clear();};
  try{
    let pixels=0;
    for(const {meta,bytes} of images){
      const pixelLimit=budget===undefined?undefined:Math.max(1,Math.floor((budget-pixels)/(images.length-bitmaps.size)));
      const decoded=await decodeBrowserImage(bytes,{mime:meta.mime,width:meta.pixelWidth,height:meta.pixelHeight},
        {exportRaster:budget===undefined,signal,pixelLimit});
      bitmaps.set(meta.id,decoded.handle);
      if(decoded.width!==meta.pixelWidth||decoded.height!==meta.pixelHeight)throw new RenderFailure("INVALID","Decoded image dimensions differ for "+meta.id);
      pixels+=decoded.handle.width*decoded.handle.height;
      if(pixels>MAX_CACHE_PIXELS)throw new RenderFailure("TOO_LARGE","Image bitmap budget exceeded. Render an individual object.");
    }
    return {get:(id:Id)=>bitmaps.get(id),count:bitmaps.size,release};
  }catch(error){release();throw error;}
}
export function renderPngFailure(error:unknown) {
  return {ok:false,code:error instanceof RenderFailure?error.code:"RENDER_FAILED",
    message:error instanceof Error?error.message:"Unable to paint snapshot"};
}
