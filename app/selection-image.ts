import {tr} from "./i18n.ts";
import {isImageAsset} from "../core/document.ts";
import type {Id} from "../core/document.ts";
import type {AssetPayload} from "../features/image-assets.ts";
import {encodeBase64} from "../platform/project.ts";
import {renderSceneSvg} from "../renderers/mindmap-svg.ts";
import type {Scene} from "../scene/board.ts";
import {boardPngFrame,paintBoardPng} from "./png-render.ts";

type AssetReader=(id:Id)=>AssetPayload|undefined;
type Frame=ReturnType<typeof boardPngFrame>;
// Keep the default clipboard bitmap below 16 MiB of raw RGBA. SVG and file
// exports retain their original geometry, even for very sparse selections.
export function clipboardPngFrame(frame:Frame){
  const {width,height,offset}=frame;
  const scale=Math.min(1,4096/Math.max(width,height),Math.sqrt(4194304/(width*height)));
  if(scale===1)return frame;
  return {...frame,width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale)),
    scale,offset:{x:offset.x*scale,y:offset.y*scale}};
}
export function selectionSvg(scene:Scene,title:string,{width,height,offset,drawingTheme}:Frame,asset:AssetReader){
  return renderSceneSvg(scene,title,-offset.x,-offset.y,width,height,id=>{
    const source=asset(id);
    if(!source||!isImageAsset(source.meta))throw new Error(tr("找不到所选图片的原始数据。"));
    return `data:${source.meta.mime};base64,${encodeBase64(source.bytes)}`;
  },drawingTheme);
}

export async function scenePng(scene:Scene,frame:Frame,asset:AssetReader,backgroundGrid:boolean,signal?:AbortSignal){
  const output=document.createElement("canvas");
  try{
    const {png}=await paintBoardPng(output,scene,asset,frame,Math.max(1,frame.scale),backgroundGrid,signal);
    return png;
  }finally{output.width=output.height=1;}
}

export async function copySelectionImage(format:"png"|"svg",render:()=>Promise<Blob>,
  writeText:(source:string)=>void|Promise<void>,native?:import("./native-clipboard.ts").NativeWrite){
  if(native){
    const blob=await render();
    await native(format==="png"?{"image/png":blob}:{"image/svg+xml":blob,"text/plain":blob});
    return tr("已将选区复制为 ")+format.toUpperCase();
  }
  const clipboard=navigator.clipboard;
  const writable=typeof clipboard?.write==="function"&&typeof ClipboardItem==="function";
  if(format==="png"){
    if(!writable)throw new Error(tr("当前环境无法复制 PNG，请用「复制与导出 → 导出为 PNG」保存图片。"));
    // Start the write in the click handler, before fonts and image decoding complete.
    await clipboard.write([new ClipboardItem({"image/png":render()})]);
    return tr("已将选区复制为 PNG");
  }
  const svg=render();
  if(writable&&ClipboardItem.supports?.("image/svg+xml")){
    const text=svg.then(blob=>new Blob([blob],{type:"text/plain"}));
    await clipboard.write([new ClipboardItem({"image/svg+xml":svg,"text/plain":text})]);
    return tr("已将选区复制为 SVG");
  }
  await writeText(await (await svg).text());
  return tr("已复制选区的 SVG 源码");
}
