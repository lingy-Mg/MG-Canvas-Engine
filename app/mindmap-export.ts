import {tr} from "./i18n.ts";
import type {BoardDocument,Id} from "../core/document.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {prepareWriting} from "./handwriting.ts";
import {selectionSvg} from "./selection-image.ts";
import {pngImages} from "./png-render.ts";
import {MAX_CACHE_PIXELS} from "./image-cache.ts";
import type {AssetPayload} from "../features/image-assets.ts";
import {buildScene} from "../scene/board.ts";
import {topicPlacement} from "../scene/topic-placement.ts";

export type MindMapExportFormat="pdf"|"svg"|"pptx";
const PADDING=24;

export function mindMapExportId(doc:BoardDocument,selected:readonly Id[],hidden:ReadonlySet<Id>):Id{
  const isMindMap=(id:Id)=>doc.objects[id]?.kind==="mindmap"&&!hidden.has(id);
  const picked=selected.filter(isMindMap);
  if(picked.length===1)return picked[0];
  const visible=doc.order.filter(isMindMap);
  if(visible.length===1)return visible[0];
  throw new Error(visible.length?tr("请选中一张要导出的脑图。"):tr("当前画板没有可导出的脑图。"));
}

async function pdfMindMap(canvas:HTMLCanvasElement,title:string,width:number,height:number){
  const {PDFDocument}=await import("pdf-lib"),pdf=await PDFDocument.create();
  pdf.setTitle(title);pdf.setCreator("图个明白 · Map It Out");
  const png=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
  if(!png)throw new Error(tr("无法生成脑图图像。"));
  const image=await pdf.embedPng(await png.arrayBuffer());
  const scale=Math.min(.75,1440/Math.max(width,height)),w=width*scale,h=height*scale;
  const page=pdf.addPage([w,h]);
  page.drawImage(image,{x:0,y:0,width:w,height:h});
  return pdf.save();
}

async function powerPointMindMap(canvas:HTMLCanvasElement,title:string,background:string){
  const {default:PptxGenJS}=await import("pptxgenjs"),pptx=new PptxGenJS();
  const width=40/3,height=7.5,margin=.2;
  pptx.layout="LAYOUT_WIDE";pptx.title=title;pptx.author="图个明白 · Map It Out";
  const slide=pptx.addSlide();slide.background={color:background.slice(1)};
  const scale=Math.min((width-2*margin)/canvas.width,(height-2*margin)/canvas.height);
  const w=canvas.width*scale,h=canvas.height*scale;
  slide.addImage({data:canvas.toDataURL("image/png"),x:(width-w)/2,y:(height-h)/2,w,h,altText:title});
  const binary=await pptx.write({outputType:"arraybuffer"});
  if(!(binary instanceof ArrayBuffer))throw new Error(tr("无法生成 PowerPoint 文件。"));
  return new Uint8Array(binary);
}

export async function renderMindMapExport(doc:BoardDocument,id:Id,format:MindMapExportFormat,asset:(id:Id)=>AssetPayload|undefined){
  const map=doc.objects[id];
  if(map?.kind!=="mindmap")throw new Error(tr("找不到要导出的脑图。"));
  await Promise.all([document.fonts.ready,prepareWriting(doc.theme)]);
  const [worldGroup]=buildScene(doc,undefined,[id]);
  const group=topicPlacement(worldGroup)?.local??worldGroup;
  const title=map.topics[map.rootId].text.toWellFormed().replace(/[\u0000-\u001f\ufffe\uffff]/g," ").trim()||tr("脑图");
  const {min,max}=group.bounds,x=Math.floor(min.x)-PADDING,y=Math.floor(min.y)-PADDING;
  const width=Math.ceil(max.x)+PADDING-x,height=Math.ceil(max.y)+PADDING-y;
  if(format==="svg"){
    const svg=selectionSvg([group],title,{width,height,bounds:group.bounds,scale:1,offset:{x:-x,y:-y},drawingTheme:doc.theme},asset);
    return {title,bytes:new TextEncoder().encode(svg)};
  }

  const scale=Math.min(3,4096/Math.max(width,height),Math.sqrt(8_000_000/(width*height)));
  const canvas=document.createElement("canvas");
  try{
    const view=new CanvasView(canvas,{background:"none"});
    view.setDrawingTheme(doc.theme);
    view.size(Math.ceil(width*scale),Math.ceil(height*scale),1);
    const images=await pngImages([group],asset,undefined,MAX_CACHE_PIXELS);
    try{view.draw([group],{zoom:scale,offset:{x:-x*scale,y:-y*scale}},[],undefined,images.get);}
    finally{images.release();}
    const bytes=format==="pdf"?await pdfMindMap(canvas,title,width,height):await powerPointMindMap(canvas,title,view.backgroundColor);
    return {title,bytes};
  }finally{canvas.width=canvas.height=1;}
}
