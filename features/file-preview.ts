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

export type PageInfo=Readonly<{count:number;aspect:number;sheets?:readonly {name:string;page:number}[]}>;
export type FileHover="preview"|"download"|"previous"|"next"|number;

/** Header space reserved before the reader knows the page count. */
export function pagerWidth(box:Box){return box.width>=300?116:0;}
export const clampScroll=(value:number)=>Math.max(0,Math.min(1,value));

/** Use a constant page pitch so even a very long PDF only needs the visible pages decoded. */
export function pageLayout(box:Box,{count,aspect,sheets}:PageInfo,position:number){
  const {width}=box,gap=8,track=count>1?14:0;
  const tabHeight=sheets&&sheets.length>1?32:0,height=box.height-tabHeight;
  const available=width-track;
  const pageHeight=count>1?Math.max(height*.55,Math.min(available/aspect,3*height)):Math.min(height,available/aspect);
  const pitch=pageHeight+gap,total=count*pitch-gap;
  const range=Math.max(0,total-height),offset=clampScroll(position)*range;
  const top=Math.max(0,(height-total)/2)-offset;
  const first=Math.floor(offset/pitch),last=Math.min(count-1,Math.floor((height+offset)/pitch));
  const thumb=Math.max(28,height*height/Math.max(total,height));
  const current=Math.max(first,Math.min(last,Math.floor((height/2-top)/pitch)));
  return {height,tabHeight,available,pageHeight,pitch,range,top,first,last,current,track,thumb,thumbY:(height-thumb)*clampScroll(position)};
}

type NavigationButton={key:"previous"|"next"|number;x:number;y:number;width:number;height:number;page:number;label?:string;active?:boolean};
export function pageControls(box:Box,source:PageInfo,layout:ReturnType<typeof pageLayout>){
  const buttons:NavigationButton[]=[],{current,tabHeight,height}=layout;
  const width=pagerWidth(box);
  if(width&&source.count>1){
    const right=box.width-46;
    buttons.push({key:"previous",x:right-width+8,y:-44,width:32,height:34,page:current-1},
      {key:"next",x:right-32,y:-44,width:32,height:34,page:current+1});
  }
  const sheets=source.sheets;
  if(tabHeight&&sheets){
    // The Office reader emits sheet starts in increasing page order.
    let low=0,high=sheets.length;
    while(low<high){
      const mid=(low+high)>>>1;
      if(sheets[mid].page<=current)low=mid+1;
      else high=mid;
    }
    const selected=low-1;
    const count=Math.min(5,Math.max(3,Math.floor(box.width/100)),sheets.length);
    const first=Math.max(0,Math.min(selected-Math.floor(count/2),sheets.length-count));
    const step=Math.min(144,(box.width-8)/count);
    for(let i=0;i<count;i++){
      const key=first+i,{name,page}=sheets[key];
      buttons.push({key,page,x:4+i*step,y:height,width:step,height:tabHeight,label:name,active:key===selected});
    }
  }
  return buttons;
}

/** Start tall pages at their top edge and center short slides in the viewport. */
export function pagePosition(layout:ReturnType<typeof pageLayout>,page:number){
  const {pitch,pageHeight,height,range}=layout;
  return range?clampScroll((page*pitch-Math.max(0,(height-pageHeight)/2))/range):0;
}
