import type {Id} from "../core/document.ts";
import type {AssetPayload} from "../features/image-assets.ts";
import {pngFits,previewPngFrame,tilePng,type PngFrame} from "../features/png-layout.ts";
import {encodePngStrips} from "../platform/png-stream.ts";
import {contrastInk,type CanvasBackground,type WorkspaceTheme} from "../platform/theme.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import type {Scene} from "../scene/board.ts";
import {tr} from "./i18n.ts";
import {MAX_CACHE_PIXELS} from "./image-cache.ts";
import {pngImages} from "./png-render.ts";

export type PngBackground=
  |{kind:"current";theme:WorkspaceTheme;pattern:CanvasBackground}
  |{kind:"solid";color:string}
  |{kind:"transparent";theme:WorkspaceTheme};
export type PngOptions={frame:PngFrame;background:PngBackground};
export type PngSource={
  scene:Scene;asset:(id:Id)=>AssetPayload|undefined;selection:boolean;
  drawingTheme:string;theme:WorkspaceTheme;pattern:CanvasBackground;
  current:()=>boolean;finish:()=>void;
  save:(options:PngOptions,signal:AbortSignal,progress:(fraction:number)=>void,saving:()=>void)=>Promise<void>;
};
type Images=Awaited<ReturnType<typeof pngImages>>;

function pngView(canvas:HTMLCanvasElement,{background,frame}:PngOptions){
  const view=new CanvasView(canvas,{
    background:background.kind==="current"?background.pattern:"none",
    solidBackground:background.kind==="solid"?background.color:undefined,
    transparentBackground:background.kind==="transparent",
  });
  view.setDrawingTheme(frame.drawingTheme);
  view.setTheme(background.kind==="solid"?(contrastInk(background.color)==="#fff"?"dark":"light"):background.theme);
  return view;
}

function paint(view:CanvasView,scene:Scene,images:Images,{width,height,scale,offset}:PngFrame,ratio:number){
  view.sizePixels(width,height,ratio);
  view.draw(scene,{zoom:scale/ratio,offset:{x:offset.x/ratio,y:offset.y/ratio}},[],undefined,images.get);
}
// Keep effects at a bounded radius even when enlarging a tiny selection.
const pixelRatio=(scale:number)=>Math.min(16,Math.max(1,scale));
export function paintPngPreview(canvas:HTMLCanvasElement,scene:Scene,images:Images,options:PngOptions){
  canvas.getContext("2d",{willReadFrequently:true});
  const frame=previewPngFrame(options.frame);
  const reduction=frame.scale/options.frame.scale;
  paint(pngView(canvas,options),scene,images,frame,Math.max(.25,pixelRatio(options.frame.scale)*reduction));
}

export function pngLimitMessage(){
  return tr("单边最多 131072 像素，总计最多 15 亿像素。请减小尺寸或导出选区。");
}
export function pngAvailability(frame:PngFrame){
  if(!pngFits(frame))return pngLimitMessage();
  if(tilePng(frame)&&typeof CompressionStream==="undefined")
    return tr("当前环境不支持分块导出，请减小尺寸或更新浏览器。");
  return "";
}

export async function exportPng(source:PngSource,options:PngOptions,signal:AbortSignal,
    progress:(fraction:number)=>void,android:boolean){
  const {frame}=options,{width,height,scale,offset}=frame;
  const issue=pngAvailability(frame);
  if(issue)throw new Error(issue);
  const check=()=>{
    signal.throwIfAborted();
    if(!source.current())throw new Error(tr("画板内容已更新，请关闭窗口后重新导出。"));
  };
  check();
  const canvas=document.createElement("canvas");
  const images=await pngImages(source.scene,source.asset,signal,MAX_CACHE_PIXELS);
  try{
    check();
    const tiled=tilePng(frame),ratio=pixelRatio(scale);
    // Use the same raster path for small files and read-back tiles, including
    // the antialiasing of translucent strokes and image shadows.
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    if(!ctx)throw new Error(tr("无法创建图片预览。"));
    const view=pngView(canvas,options);
    if(!tiled){
      paint(view,source.scene,images,frame,ratio);
      const png=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
      check();
      if(!png)throw new Error(tr("无法生成图片，请减小尺寸后重试。"));
      return png;
    }
    // The same world transform and integer pixel origin are used across all
    // tiles. Paint beyond each cut for shadows, grid marks and antialiasing.
    const bleed=Math.ceil(16*ratio);
    let lastYield=performance.now();
    return await encodePngStrips(width,height,async({y,rows,bytes,stride})=>{
      const top=y-bleed,bottom=y+rows+bleed;
      const band=source.scene.filter(({bounds})=>bounds.max.y*scale+offset.y>=top&&bounds.min.y*scale+offset.y<=bottom);
      for(let x=0;x<width;x+=4096){
        if(performance.now()-lastYield>32){
          await new Promise<void>(resolve=>setTimeout(resolve,0));
          lastYield=performance.now();
        }
        check();
        const cols=Math.min(4096,width-x),left=x-bleed,right=x+cols+bleed;
        const groups=band.filter(({bounds})=>bounds.max.x*scale+offset.x>=left&&bounds.min.x*scale+offset.x<=right);
        paint(view,groups,images,{...frame,width:right-left,height:bottom-top,offset:{x:offset.x-left,y:offset.y-top}},ratio);
        const {data}=ctx.getImageData(bleed,bleed,cols,rows);
        for(let j=0;j<rows;j++)bytes.set(data.subarray(j*cols*4,(j+1)*cols*4),j*stride+1+x*4);
      }
    },signal,progress,(android?128:512)*1024*1024);
  }catch(error){
    if(error instanceof RangeError&&error.message==="PNG_SIZE")
      throw new Error(tr("PNG 文件过大，请减小尺寸或导出选区。"));
    throw error;
  }finally{
    images.release();canvas.width=canvas.height=1;
  }
}
