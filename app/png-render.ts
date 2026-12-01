import { isId,isImageAsset,objectById } from "../core/document.ts";
import type {BoardDocument,Id} from "../core/document.ts";
import type {AssetPayload} from "../features/image-assets.ts";
import {readProjectInput} from "../platform/project-archive.ts";
import { canvasThemes } from "../platform/theme.ts";
import { buildScene, groupBounds } from "../scene/board.ts";
import type {Scene} from "../scene/board.ts";
import { CanvasView } from "../renderers/canvas2d/canvas.ts";
import { decodeBrowserImage, MAX_CACHE_PIXELS, releaseBitmap } from "./image-cache.ts";
import type { Bitmap } from "./image-cache.ts";

const padding=24;
export const BOARD_PNG_SCALES=[1,2,3,4] as const;
export type BoardPngScale=(typeof BOARD_PNG_SCALES)[number];
type PngFrame={
  width:number;height:number;scale:number;offset:{x:number;y:number};bounds:ReturnType<typeof groupBounds>;
};

export function boardPngFrame(bounds:PngFrame["bounds"],scale:BoardPngScale){
  const baseWidth=bounds?Math.max(1,Math.ceil(bounds.max.x-bounds.min.x))+2*padding:256;
  const baseHeight=bounds?Math.max(1,Math.ceil(bounds.max.y-bounds.min.y))+2*padding:192;
  const width=baseWidth*scale,height=baseHeight*scale;
  const offset=bounds?{x:(padding-bounds.min.x)*scale,y:(padding-bounds.min.y)*scale}:{x:width/2,y:height/2};
  const fits=width<=16384&&height<=16384&&width*height<=16777216;
  return {width,height,scale,offset,bounds,fits};
}

class RenderFailure extends Error {
  code:string;
  constructor(code:string,message:string){super(message);this.code=code;}
}
export async function renderPng(canvas:HTMLCanvasElement,encodedProject:string,options:unknown) {
  if(options===null||typeof options!=="object"||Array.isArray(options))throw new RenderFailure("INVALID","Expected PNG render options");
  const {id,scale:requested}=options as {id?:unknown,scale?:unknown};
  if(id!==undefined&&!isId(id))throw new RenderFailure("INVALID","Expected a valid board object ID");
  const project=await readProjectInput(encodedProject);
  if(id!==undefined&&!objectById(project.document,id))throw new RenderFailure("NOT_FOUND","Unknown object ID");
  if(requested!==undefined&&(typeof requested!=="number"||!Number.isFinite(requested)||requested<0.05||requested>8))
    throw new RenderFailure("INVALID","Scale must be between 0.05 and 8 pixels per world unit");
  const {png,metadata}=await renderBoardPng(canvas,project.document,project.assets,id===undefined?undefined:[id],requested);
  return {png,metadata:{...metadata,scope:id===undefined?{kind:"board"}:{kind:"object",id}}};
}

export async function renderBoardPng(canvas:HTMLCanvasElement,doc:BoardDocument,assets:readonly AssetPayload[],ids?:readonly Id[],requested?:number){
  await document.fonts.ready;
  const scene=buildScene(doc,undefined,ids);
  const bounds=groupBounds(scene);
  const spanX=bounds?bounds.max.x-bounds.min.x:0,spanY=bounds?bounds.max.y-bounds.min.y:0;
  const scale=requested??Math.min(1,(1600-2*padding)/Math.max(1,spanX),(1200-2*padding)/Math.max(1,spanY));
  function extent(span:number,limit:number){
    const pixels=Math.max(1,Math.ceil(span*scale))+2*padding;
    // A limiting extent can round a fraction of a pixel above its integral cap.
    return requested===undefined?Math.min(limit,pixels):pixels;
  }
  const width=bounds?extent(spanX,1600):256,height=bounds?extent(spanY,1200):192;
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width>4096||height>4096||width*height>8388608)
    throw new RenderFailure("TOO_LARGE","PNG exceeds the pixel limit. Use auto scale, a smaller scale or one object ID.");
  const offset=bounds?{x:padding-bounds.min.x*scale,y:padding-bounds.min.y*scale}:{x:width/2,y:height/2};
  const byId=new Map(assets.map(asset=>[asset.meta.id,asset]));
  return paintBoardPng(canvas,scene,id=>byId.get(id),{width,height,scale,offset,bounds});
}

export async function paintBoardPng(canvas:HTMLCanvasElement,scene:Scene,
  asset:(id:Id)=>AssetPayload|undefined,{width,height,scale,offset,bounds}:PngFrame,ratio=1){
  const view=new CanvasView(canvas);
  const needed=new Set<string>();
  for(const group of scene)for(const item of group.items)if(item.kind==="image")needed.add(item.assetId);
  const images=[...needed].map(id=>{
    const source=asset(id);
    if(!source||!isImageAsset(source.meta))throw new RenderFailure("INVALID","Missing image data for "+id);
    return {meta:source.meta,bytes:source.bytes};
  });
  const bitmaps=new Map<string,Bitmap>();
  try{
    let pixels=0;
    for(const {meta,bytes} of images){
      const decoded=await decodeBrowserImage(bytes,{mime:meta.mime,width:meta.pixelWidth,height:meta.pixelHeight},{exportRaster:true});
      bitmaps.set(meta.id,decoded.handle);
      if(decoded.width!==meta.pixelWidth||decoded.height!==meta.pixelHeight)throw new RenderFailure("INVALID","Decoded image dimensions differ for "+meta.id);
      pixels+=decoded.handle.width*decoded.handle.height;
      if(pixels>MAX_CACHE_PIXELS)throw new RenderFailure("TOO_LARGE","Image bitmap budget exceeded. Render an individual object.");
    }
    view.setTheme("light");view.size(width/ratio,height/ratio,ratio);
    view.draw(scene,{zoom:scale/ratio,offset:{x:offset.x/ratio,y:offset.y/ratio}},[],undefined,id=>bitmaps.get(id));
    const png=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
    if(!png)throw new Error("Canvas PNG encoding failed");
    return {png,metadata:{width,height,scale,offset,bounds:bounds??null,background:canvasThemes.light.bg,
      objectCount:scene.length,imageCount:bitmaps.size}};
  }finally{for(const bitmap of bitmaps.values())releaseBitmap(bitmap);}
}
export function renderPngFailure(error:unknown) {
  return {ok:false,code:error instanceof RenderFailure?error.code:"RENDER_FAILED",
    message:error instanceof Error?error.message:"Unable to paint snapshot"};
}
