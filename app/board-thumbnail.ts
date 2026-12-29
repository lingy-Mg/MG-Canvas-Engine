import type {BoardDocument,Id} from "../core/document.ts";
import {MAX_PROJECT_ARCHIVE_BYTES} from "../platform/project-archive.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {buildScene,groupBounds} from "../scene/board.ts";

// Keep the ZIP entry list identical for older readers. Base64 prevents binary PNG
// data from being mistaken for an end-of-central-directory signature.
export async function attachBoardThumbnail(archive:Blob,base64:string):Promise<Blob>{
  const comment="MGCANVAS-PNG/1:"+base64;
  if(!base64||comment.length>65535||archive.size+comment.length>MAX_PROJECT_ARCHIVE_BYTES||archive.size<22)return archive;
  const end=new DataView(await archive.slice(-22).arrayBuffer());
  if(end.getUint32(0,true)!==0x06054b50||end.getUint16(20,true)!==0)return archive;
  end.setUint16(20,comment.length,true);
  const result=new Blob([archive.slice(0,-22),end,comment],{type:archive.type});
  if("historyWarning" in archive)Object.assign(result,{historyWarning:archive.historyWarning});
  return result;
}

export function renderBoardThumbnail(doc:BoardDocument,hidden:ReadonlySet<Id>,bitmap:(id:Id)=>CanvasImageSource|undefined){
  const scene=buildScene(hidden.size?{...doc,order:doc.order.filter(id=>!hidden.has(id))}:doc);
  const bounds=groupBounds(scene);
  if(!bounds)return;
  const w=Math.max(1,bounds.max.x-bounds.min.x),h=Math.max(1,bounds.max.y-bounds.min.y);
  const zoom=240/Math.max(w,h);
  const canvas=document.createElement("canvas");
  const view=new CanvasView(canvas,{background:"none"});
  view.setDrawingTheme(doc.theme);
  view.size(Math.min(256,Math.ceil(w*zoom)+16),Math.min(256,Math.ceil(h*zoom)+16),1);
  view.draw(scene,{zoom,offset:{x:8-bounds.min.x*zoom,y:8-bounds.min.y*zoom}},[],undefined,bitmap);
  for(const side of [256,160,96]){
    const scaled=document.createElement("canvas");
    scaled.width=Math.max(1,Math.round(canvas.width*side/256));
    scaled.height=Math.max(1,Math.round(canvas.height*side/256));
    scaled.getContext("2d")!.drawImage(canvas,0,0,scaled.width,scaled.height);
    const png=scaled.toDataURL("image/png").split(",")[1];
    if(png&&png.length<=65520)return png;
  }
}

// Paint synchronously from the same immutable snapshot as the worker. A renderer
// failure or a full archive must never turn a successful project save into an error.
export async function withBoardThumbnail(archive:Promise<Blob>,doc:BoardDocument,hidden:ReadonlySet<Id>,
    bitmap:(id:Id)=>CanvasImageSource|undefined){
  let png:string|undefined;
  try{png=renderBoardThumbnail(doc,hidden,bitmap);}catch{return archive;}
  const blob=await archive;
  if(!png)return blob;
  try{return await attachBoardThumbnail(blob,png);}catch{return blob;}
}
