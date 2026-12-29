import {isImageAsset,type AttachmentObject,type Id} from "../core/document.ts";
import {previewFormat} from "../features/file-preview.ts";
import {AssetVault,MAX_TOTAL_ASSET_BYTES} from "../features/image-assets.ts";
import {previewScale,type PreviewSource} from "../platform/preview-source.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import type {FileFrame} from "../renderers/canvas2d/file-frame.ts";
import {buildScene,groupBounds} from "../scene/board.ts";
import {tr} from "./i18n.ts";
import {prepareWriting} from "./handwriting.ts";
import {decodeBrowserImage,MAX_CACHE_PIXELS,releaseBitmap,type Bitmap} from "./image-cache.ts";
import {readProjectForOpen} from "./project-transfer.ts";

// Only the codec and static scene projection are shared with opening a project.
// Never install these documents, register their controls or run their programs.
export async function readPreviewBoard(bytes:Uint8Array,signal:AbortSignal){
  const {document,assets}=await readProjectForOpen(bytes,signal);
  signal.throwIfAborted();
  const writing=prepareWriting(document.theme);
  if(writing){await writing;signal.throwIfAborted();}
  const vault=AssetVault.takeProjectAssets(assets),scene=buildScene(document);
  const children=new Map<Id,Extract<AttachmentObject,{assetId:Id}>>();
  for(const id of document.order){
    const item=document.objects[id];
    if(item.kind==="attachment"&&!item.reference&&previewFormat(item.name)==="mgcanvas")children.set(id,item);
  }
  return {document,vault,scene,bounds:groupBounds(scene),children};
}
export type PreviewBoard=Awaited<ReturnType<typeof readPreviewBoard>>;

function extent({bounds}:PreviewBoard){
  const w=bounds?Math.max(1,bounds.max.x-bounds.min.x):480;
  const h=bounds?Math.max(1,bounds.max.y-bounds.min.y):300;
  return {w,h,aspect:Math.max(.5,Math.min(2.5,w/h))};
}

// One budget for the whole thumbnail tree, including repeated references to
// the same file. Opening a child explicitly starts a fresh view at that level.
type Budget={boards:number;bytes:number;pixels:number};
async function paint(board:PreviewBoard,width:number,signal:AbortSignal,budget:Budget):Promise<HTMLCanvasElement>{
  const {scene,vault,bounds,children}=board;
  const {w,h,aspect}=extent(board),scale=previewScale(aspect,1,width);
  const pw=Math.round(scale*aspect),ph=Math.round(scale),zoom=.93*Math.min(pw/w,ph/h);
  const offset={x:pw/2-((bounds?.min.x??0)+w/2)*zoom,y:ph/2-((bounds?.min.y??0)+h/2)*zoom};
  const frames=new Map<Id,FileFrame>(),images=new Map<Id,Bitmap>();
  const pages=new Map<Id,HTMLCanvasElement>();
  try{
    for(const {id,filePreview:box,items} of scene){
      signal.throwIfAborted();
      for(const item of items){
        if(item.kind!=="image"||images.has(item.assetId)||budget.pixels<=0)continue;
        const meta=vault.metadata(item.assetId);
        if(!isImageAsset(meta))continue;
        const payload=vault.get(item.assetId)!;
        try{
          const {handle}=await decodeBrowserImage(payload.bytes,{mime:meta.mime,width:meta.pixelWidth,height:meta.pixelHeight},{signal});
          images.set(item.assetId,handle);budget.pixels-=handle.width*handle.height;
        }catch{signal.throwIfAborted();}
      }
      const child=children.get(id);
      if(!box||!child||box.width*zoom<64||box.height*zoom<36)continue;
      try{
        let page=pages.get(child.assetId);
        if(!page){
          const meta=vault.metadata(child.assetId);
          if(!meta||isImageAsset(meta)||budget.boards<=0||meta.byteLength>budget.bytes)continue;
          budget.boards--;budget.bytes-=meta.byteLength;
          const next=await readPreviewBoard(vault.get(child.assetId)!.bytes,signal);
          page=await paint(next,Math.min(1024,Math.ceil(box.width*zoom)),signal,budget);
          pages.set(child.assetId,page);
        }
        frames.set(id,{format:"mgcanvas",source:{count:1,aspect:page.width/page.height},position:0,pages:new Map([[0,page]])});
      }catch{
        signal.throwIfAborted();
        frames.set(id,{position:0,pages:new Map(),error:tr("无法预览此画板")});
      }
    }
    signal.throwIfAborted();
    const canvas=document.createElement("canvas");
    const view=new CanvasView(canvas,{background:"none",transparentBackground:true,fileFrame:id=>frames.get(id)});
    view.setDrawingTheme(board.document.theme);
    view.size(pw,ph,1);
    view.draw(scene,{zoom,offset},[],undefined,id=>images.get(id));
    if(!bounds){
      const context=canvas.getContext("2d")!;
      context.fillStyle="#52677f";context.font="16px sans-serif";context.textAlign="center";
      context.fillText(tr("画板为空"),pw/2,ph/2);
    }
    return canvas;
  }finally{
    for(const image of images.values())releaseBitmap(image);
    for(const page of pages.values())releaseBitmap(page);
  }
}

export async function openProjectPreview(vault:AssetVault,id:Id,signal:AbortSignal,external?:Uint8Array):Promise<PreviewSource>{
  const read=()=>{
    signal.throwIfAborted();
    return readPreviewBoard(external??vault.get(id)!.bytes,signal);
  };
  let first:PreviewBoard|undefined=await read();
  return {count:1,aspect:extent(first).aspect,async render(_,width){
    // Retain only the raster while idle. A later resolution upgrade can re-read the original.
    const board=first??await read();
    first=undefined;
    return paint(board,width,signal,{boards:8,bytes:MAX_TOTAL_ASSET_BYTES,pixels:MAX_CACHE_PIXELS});
  }};
}
