import type {Rect} from "../core/geometry.ts";

export const BOARD_PNG_SCALES=[1,2,3,4,6,8] as const;
export const PNG_PADDING=24;
export const MAX_PNG_PADDING=4096;
export const MAX_PNG_EDGE=131072;
export const MAX_PNG_PIXELS=1_500_000_000;
export type PngSize={axis:"width"|"height";pixels:number};
export type PngFrame={
  width:number;height:number;scale:number;offset:{x:number;y:number};bounds:Rect|undefined;drawingTheme:string;
};

/** Round the 1× content box once. A typed dimension owns that axis even when
 * padding changes. Round the other edge outwards so it can't clip a stroke. */
export function boardPngFrame(bounds:Rect|undefined,size:number|PngSize,drawingTheme="paper",padding=PNG_PADDING):PngFrame{
  const w=bounds?Math.max(1,Math.ceil(bounds.max.x-bounds.min.x))+2*padding:256;
  const h=bounds?Math.max(1,Math.ceil(bounds.max.y-bounds.min.y))+2*padding:192;
  const scale=typeof size==="number"?size:size.pixels/(size.axis==="width"?w:h);
  const width=typeof size==="number"?Math.ceil(w*size):size.axis==="width"?size.pixels:Math.ceil(size.pixels*w/h);
  const height=typeof size==="number"?Math.ceil(h*size):size.axis==="height"?size.pixels:Math.ceil(size.pixels*h/w);
  const offset=bounds?{x:(padding-bounds.min.x)*scale,y:(padding-bounds.min.y)*scale}:{x:width/2,y:height/2};
  return {width,height,scale,offset,bounds,drawingTheme};
}

export function pngFits({width,height,scale,offset}:PngFrame){
  return Number.isSafeInteger(width)&&width>0&&width<=MAX_PNG_EDGE&&
    Number.isSafeInteger(height)&&height>0&&height<=MAX_PNG_EDGE&&width*height<=MAX_PNG_PIXELS&&
    Number.isFinite(scale)&&scale>0&&Number.isFinite(offset.x)&&Number.isFinite(offset.y);
}
export function tilePng({width,height}:PngFrame){
  return width>8192||height>8192||width*height>16_777_216;
}

/** Compare the actual rounded dimensions rather than a continuous area estimate. */
export function fitPngSize(bounds:Rect|undefined,padding:number,canTile:boolean):PngSize{
  const base=boardPngFrame(bounds,1,"paper",padding);
  const axis=base.width>=base.height?"width":"height";
  let low=1,high=MAX_PNG_EDGE;
  while(low<high){
    const pixels=Math.ceil((low+high)/2);
    const frame=boardPngFrame(bounds,{axis,pixels},"paper",padding);
    if(pngFits(frame)&&(canTile||!tilePng(frame)))low=pixels;
    else high=pixels-1;
  }
  return {axis,pixels:low};
}

/** Export resolution, preview reduction and the editor's device ratio are independent. */
export function previewPngFrame(frame:PngFrame){
  const factor=Math.min(1,1200/frame.width,900/frame.height);
  return {...frame,width:Math.max(1,Math.round(frame.width*factor)),height:Math.max(1,Math.round(frame.height*factor)),
    scale:frame.scale*factor,offset:{x:frame.offset.x*factor,y:frame.offset.y*factor}};
}
