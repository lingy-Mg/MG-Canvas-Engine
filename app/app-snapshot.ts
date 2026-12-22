import {tr} from "./i18n.ts";
import {prepareWriting} from "./handwriting.ts";
import {isImageAsset,type BoardDocument} from "../core/document.ts";
import {incident} from "../core/connection-index.ts";
import type {Rect} from "../core/geometry.ts";
import type {AssetPayload} from "../features/image-assets.ts";
import type {SampleOptions,SheetWorld} from "../features/interaction-snapshot.ts";
import {CommandError} from "../features/command-error.ts";
import {buildScene,groupBounds,mergeBounds,type Scene} from "../scene/board.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {canvasThemes,type WorkspaceTheme} from "../platform/theme.ts";
import {decodeBrowserImage,MAX_CACHE_PIXELS,releaseBitmap,type Bitmap} from "./image-cache.ts";

type Options=SampleOptions&{theme?:WorkspaceTheme;signal?:AbortSignal;check?:()=>void};
type Asset=(id:string)=>AssetPayload|undefined;

function limit(message:string):never{throw new CommandError("TOO_LARGE",message);}
function worldBounds(bounds?:Rect):SheetWorld{
  if(!bounds)throw new CommandError("INVALID",tr("没有可见画面，请指定 world 范围"));
  const x=Math.floor(bounds.min.x)-16,y=Math.floor(bounds.min.y)-16;
  return {x,y,width:Math.ceil(bounds.max.x)+16-x,height:Math.ceil(bounds.max.y)+16-y};
}

/** Every tile shares one camera. Maximize legibility instead of independently
 * fitting moving objects, which would disguise the amount of motion. */
export function sheetLayout(world:SheetWorld,count:number,edge:number,requested?:number){
  const gap=Math.max(3,Math.round(edge/180)),header=Math.max(20,Math.min(34,Math.round(edge/40)));
  let best:ReturnType<typeof fit>|undefined;
  function fit(columns:number){
    const rows=Math.ceil(count/columns);
    const w=Math.floor((edge-gap*(columns-1))/columns);
    const h=Math.floor((edge-gap*(rows-1))/rows)-header;
    if(w<72||h<32)return;
    const scale=Math.min(w/world.width,h/world.height);
    const tileWidth=Math.max(72,Math.min(w,Math.ceil(world.width*scale)));
    const tileHeight=Math.max(32,Math.min(h,Math.ceil(world.height*scale)));
    const width=columns*(tileWidth+gap)-gap,height=rows*(tileHeight+header+gap)-gap;
    const offset={x:(tileWidth-world.width*scale)/2-world.x*scale,y:(tileHeight-world.height*scale)/2-world.y*scale};
    return {columns,rows,scale,tileWidth,tileHeight,width,height,offset,gap,header};
  }
  for(let n=1;n<=Math.min(4,count);n++){
    if(requested!==undefined&&requested!==n)continue;
    const candidate=fit(n);
    if(candidate&&(!best||candidate.scale>best.scale))best=candidate;
  }
  if(!best||!Number.isFinite(best.scale)||best.scale<=0||!Number.isFinite(best.offset.x+best.offset.y))
    return limit(tr("无法排下所有采样，请增加 maxEdge 或减少帧数"));
  return best;
}

function label(ctx:CanvasRenderingContext2D,layout:ReturnType<typeof sheetLayout>,theme:WorkspaceTheme,
               x:number,y:number,time:number,duration:number,i:number,count:number){
  const {tileWidth:w,header:h}=layout,palette=canvasThemes[theme],size=Math.max(11,Math.min(16,Math.floor(h*.5)));
  ctx.save();
  ctx.fillStyle=palette.bg;ctx.fillRect(x,y-h,w,h);
  ctx.textBaseline="middle";ctx.textAlign="left";ctx.fillStyle=palette.ink;
  ctx.font="600 "+size+"px Consolas, monospace";
  const caption=Number(time.toFixed(4))+" s",pad=Math.floor(h*.35);
  ctx.fillText(caption,x+pad,y-h/2,w-2*pad);
  if(ctx.measureText(caption).width+80<w){
    ctx.fillStyle=palette.mutedInk;ctx.textAlign="right";ctx.font=(size-1)+"px Consolas, monospace";
    ctx.fillText((i+1)+" / "+count,x+w-pad,y-h/2);
  }
  ctx.fillStyle=palette.grid;ctx.fillRect(x,y-2,w,2);
  if(duration){ctx.fillStyle=palette.accent;ctx.fillRect(x,y-2,w*time/duration,2);}
  ctx.restore();
}

async function loadImages(scene:Scene,asset:Asset,bitmaps:Map<string,Bitmap>,signal?:AbortSignal){
  let pixels=0;
  for(const bitmap of bitmaps.values())pixels+=bitmap.width*bitmap.height;
  for(const group of scene)for(const primitive of group.items){
    if(primitive.kind!=="image"||bitmaps.has(primitive.assetId))continue;
    const id=primitive.assetId,source=asset(id);
    if(!source||!isImageAsset(source.meta))throw new CommandError("INVALID",tr("找不到图片 · ")+id);
    const {meta,bytes}=source;
    if((pixels+=meta.pixelWidth*meta.pixelHeight)>MAX_CACHE_PIXELS)limit(tr("图片过多，请缩小 world 范围"));
    const decoded=await decodeBrowserImage(bytes,{mime:meta.mime,width:meta.pixelWidth,height:meta.pixelHeight},{exportRaster:true,signal});
    bitmaps.set(id,decoded.handle);
    if(decoded.width!==meta.pixelWidth||decoded.height!==meta.pixelHeight)throw new CommandError("INVALID",tr("图片尺寸不一致 · ")+id);
  }
}

/** Render from the original document and isolated frame projections, never from
 * the user's viewport, preview layer, script instance, undo history or media player. */
export async function renderAppSheet(doc:BoardDocument,asset:Asset,args:Record<string,unknown>,options:Options={}){
  const check=()=>{
    if(options.signal?.aborted)throw new CommandError("CANCELLED",tr("截图已取消"));
    options.check?.();
  };
  check();
  const {sampleAppSheet,initJSEngine}=await import("../features/interaction-snapshot.ts");
  if(typeof args.owner==="string"&&doc.automation?.nodes?.[args.owner]?.program)await initJSEngine();
  check();
  const result=(()=>{
    try{return sampleAppSheet(doc,args,options);}
    catch(error){
      // The deferred editor module owns a separate CommandError constructor.
      if(error instanceof Error&&"code" in error&&typeof error.code==="string"){
        const reported=new CommandError(error.code,error.message);
        if("path" in error&&typeof error.path==="string")reported.path=error.path;
        throw reported;
      }
      throw new CommandError("INVALID",error instanceof Error?error.message:tr("无法执行预演"));
    }
  })();
  const {owner,times,duration,playing,samples,plannedWrites}=result;
  await Promise.all([document.fonts.ready,prepareWriting(doc.theme)]);
  check();
  const links=incident(doc);
  function sceneAt(i:number){
    const shot=samples[i],hidden=new Set(options.hidden);
    for(const id of shot.hidden)hidden.add(id);
    for(const id of hidden)for(const edge of links.get(id)??[])hidden.add(edge);
    const visible=hidden.size?{...doc,order:doc.order.filter(id=>!hidden.has(id))}:doc;
    return buildScene(visible,{objects:shot.objects});
  }
  const requested=args.world as SheetWorld|undefined;
  let bounds:Rect|undefined;
  if(!requested)for(const [i] of times.entries()){
    check();
    const next=groupBounds(sceneAt(i));
    if(next)bounds=mergeBounds(bounds,next);
  }
  const world=requested??worldBounds(bounds);
  if(!Number.isSafeInteger(world.x+world.width)||!Number.isSafeInteger(world.y+world.height))
    throw new CommandError("INVALID",tr("world 超出安全坐标范围"));
  const layout=sheetLayout(world,times.length,Number(args.maxEdge??1280),args.columns as number|undefined);
  const {width,height,columns,rows,scale,tileWidth,tileHeight,header,gap,offset}=layout;
  const theme=options.theme??"light",sheet=document.createElement("canvas"),tile=document.createElement("canvas");
  sheet.width=width;sheet.height=height;
  const ctx=sheet.getContext("2d");
  if(!ctx)throw new CommandError("BUSY",tr("无法创建预演画布"));
  ctx.fillStyle=theme==="dark"?"#08090b":"#e0e2e6";ctx.fillRect(0,0,width,height);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";
  const view=new CanvasView(tile);
  view.setTheme(theme);
  view.setDrawingTheme(doc.theme);
  view.size(tileWidth,tileHeight,tileWidth*tileHeight<=1500000?2:1);
  const bitmaps=new Map<string,Bitmap>(),frames=[];
  const right=world.x+world.width,bottom=world.y+world.height;
  try{
    for(const [i,time] of times.entries()){
      check();
      const scene=sceneAt(i).filter(({bounds:b})=>b.min.x<=right&&b.max.x>=world.x&&b.min.y<=bottom&&b.max.y>=world.y);
      await loadImages(scene,asset,bitmaps,options.signal);
      check();
      view.draw(scene,{zoom:scale,offset},[],undefined,id=>bitmaps.get(id));
      const x=(i%columns)*(tileWidth+gap),y=Math.floor(i/columns)*(tileHeight+header+gap)+header;
      label(ctx,layout,theme,x,y,time,duration,i,times.length);
      const w=world.width*scale,h=world.height*scale;
      ctx.save();ctx.beginPath();ctx.rect(x+(tileWidth-w)/2,y+(tileHeight-h)/2,w,h);ctx.clip();
      ctx.drawImage(tile,x,y,tileWidth,tileHeight);
      ctx.restore();
      frames.push({time,x,y,width:tileWidth,height:tileHeight});
      if(i+1<times.length)await new Promise<void>(resolve=>setTimeout(resolve,0));
    }
    check();
    const png=await new Promise<Blob|null>(resolve=>sheet.toBlob(resolve,"image/png"));
    check();
    if(!png)throw new CommandError("BUSY",tr("未生成预演图片"));
    return {png,metadata:{mimeType:"image/png",width,height,owner,times,duration,playing,columns,rows,world,scale,plannedWrites,frames}};
  }finally{
    for(const bitmap of bitmaps.values())releaseBitmap(bitmap);
    sheet.width=tile.width=0;
  }
}

/** Encode only for MCP. Local PNG exports consume the Blob directly. */
export async function captureAppSheet(doc:BoardDocument,asset:Asset,args:Record<string,unknown>,options:Options={}){
  const {png,metadata}=await renderAppSheet(doc,asset,args,options);
  const base64=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new CommandError("BUSY",tr("无法读取预演图片")));
    reader.onload=()=>resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(png);
  });
  return {...metadata,base64};
}
