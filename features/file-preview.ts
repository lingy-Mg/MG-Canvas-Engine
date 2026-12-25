import type {AttachmentObject} from "../core/document.ts";
import type {Box} from "../core/geometry.ts";
import {gridCeiling} from "../core/grid-metrics.ts";

// The extension selects a reader. The reader still has to validate the bytes.
const formats={
  mgcanvas:{label:"MGCanvas",color:"#c54b09",width:528,height:374},
  pdf:{label:"PDF",color:"#c5443b",width:404,height:514},
  ai:{label:"AI",color:"#aa5709",width:432,height:404},
  psd:{label:"PSD",color:"#1566ba",width:432,height:404},
  docx:{label:"DOCX",color:"#2456b3",width:404,height:514},
  xlsx:{label:"XLSX",color:"#107454",width:520,height:410},
  pptx:{label:"PPTX",color:"#b74825",width:492,height:342},
  csv:{label:"CSV",color:"#087b80",width:520,height:410},
  tsv:{label:"TSV",color:"#6552b6",width:520,height:410},
  txt:{label:"TXT",color:"#53677f",width:404,height:440},
} as const;
export function fileStyle(format:PreviewFormat){return formats[format];}
export type PreviewFormat=keyof typeof formats;
export function previewFormat(name:string):PreviewFormat|undefined{
  const ext=/\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
  if(ext&&Object.hasOwn(formats,ext))return ext as PreviewFormat;
}

export const FILE_HEADER=54;
export const PREVIEW_MIN={width:228,height:174};
export function fileFrame(name:string,bytes:number){
  const format=bytes&&previewFormat(name);
  const {width,height}=format?formats[format]:{width:272,height:FILE_HEADER};
  return {width:gridCeiling(width),height:gridCeiling(height),rotation:0} as const;
}

/** Existing compact attachments retain their original geometry until resized. */
export function filePreview(item:AttachmentObject){
  const format=previewFormat(item.name);
  if(!format||item.height<PREVIEW_MIN.height||item.width<PREVIEW_MIN.width)return;
  const box:Box={at:{x:item.at.x+6,y:item.at.y+FILE_HEADER},rotation:0,width:item.width-12,height:item.height-FILE_HEADER-6};
  const {label,color}=formats[format];
  return {box,label,color,format};
}

/** Relative to the preview area, in the header just before the download button. */
export function projectPreviewButton(box:Box){
  const width=box.width>=284?96:34;
  return {x:box.width-46-width,y:-44,width,height:34};
}

export type PageInfo=Readonly<{count:number;aspect:number}>;
export const clampScroll=(value:number)=>Math.max(0,Math.min(1,value));

/** Use a constant page pitch so even a very long PDF only needs the visible pages decoded. */
export function pageLayout(box:Box,{count,aspect}:PageInfo,position:number){
  const {width,height}=box,gap=8,track=count>1?14:0;
  const available=width-track;
  const pageHeight=count>1?Math.max(height*.55,Math.min(available/aspect,3*height)):Math.min(height,available/aspect);
  const pitch=pageHeight+gap,total=count*pitch-gap;
  const range=Math.max(0,total-height),offset=clampScroll(position)*range;
  const top=Math.max(0,(height-total)/2)-offset;
  const first=Math.floor(offset/pitch),last=Math.min(count-1,Math.floor((height+offset)/pitch));
  const thumb=Math.max(28,height*height/Math.max(total,height));
  const current=Math.max(first,Math.min(last,Math.floor((height/2-top)/pitch)));
  return {available,pageHeight,pitch,range,top,first,last,current,track,thumb,thumbY:(height-thumb)*clampScroll(position)};
}
