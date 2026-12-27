import {flowLabelDefaults} from "../core/document.ts";
import type {Id,ImageAsset,MindMap,NodeImageSettings,ShapeObject,TopicImage} from "../core/document.ts";
import {gridBox} from "../core/geometry.ts";
import {gridCeiling} from "../core/grid-metrics.ts";
import {estimatedTextWidth,normalizeBreaks} from "./text-layout.ts";

type Pixels=Pick<ImageAsset,"pixelWidth"|"pixelHeight">;
type Size=Readonly<{width:number;height:number}>;
type Area=Size&Readonly<{x:number;y:number}>;
export const pictureLimits={small:[96,60],medium:[160,100],large:[224,140]} as const;
export const customPictureLimit=1600;
const gap=6;

// Units are local to the node. Only a deliberate custom resize enlarges a small original.
export function pictureSize(image:Pixels,settings:NodeImageSettings={},maxWidth=Infinity,maxHeight=Infinity):Size{
  const {pixelWidth:w,pixelHeight:h}=image;
  const [width,height]=pictureLimits[settings.size??"medium"];
  const requested=settings.width===undefined?Math.min(width/w,height/h,1):
    Math.min(settings.width/w,customPictureLimit/Math.max(w,h));
  const scale=Math.max(0,Math.min(requested,maxWidth/w,maxHeight/h));
  return {width:w*scale,height:h*scale};
}
export function imageOptions(image:NodeImageSettings):NodeImageSettings{
  const {only,size,width}=image;
  return {...(only&&{only}),...(width!==undefined?{width}:size?{size}:{})};
}
export function withTopicImage(map:MindMap,id:Id,value?:TopicImage):MindMap{
  const topic=map.topics[id];
  if(!topic||value===topic.image)return map;
  const {image,...rest}=topic;
  return {...map,topics:{...map.topics,[id]:value?{...rest,image:value}:rest}};
}
function centered(shape:ShapeObject,dimensions:Size):ShapeObject{
  const box=gridBox({...shape,...dimensions});
  // Round in opposite directions when entering/leaving image-only mode. Repeated
  // toggles between even and odd widths must not walk a node across the board.
  const round=shape.imageSettings?.only&&shape.imageFrame?Math.ceil:Math.floor;
  return {...box,at:{x:shape.at.x+round((shape.width-box.width)/2),y:shape.at.y+round((shape.height-box.height)/2)}};
}
function inset(shape:ShapeObject){
  const min=Math.min(shape.width,shape.height);
  return Math.min(min*.23,Math.max(8,Math.min(shape.cornerRadius,min/2)*.30));
}
function area(shape:ShapeObject):Area{
  const {width:w,height:h}=shape;
  if(shape.shape==="diamond")return {x:w*.23,y:h*.29,width:w*.54,height:h*.42};
  if(shape.shape==="triangle")return {x:w*.23,y:h*.57,width:w*.54,height:h*.36};
  const p=inset(shape);
  return {x:p,y:p,width:w-2*p,height:h-2*p};
}
function captionSize(shape:ShapeObject){
  const font=shape.labelFontSize??flowLabelDefaults.shape.size;
  const rows=shape.shape==="diamond"?1:normalizeBreaks(shape.label).split("\n").length;
  return {width:Math.ceil(estimatedTextWidth(shape.label,font)),height:Math.ceil(font*1.5*rows),rows,font};
}
const contain=(image:Pixels,space:Area,settings?:NodeImageSettings):Area=>{
  const scale=Math.min(space.width/image.pixelWidth,space.height/image.pixelHeight);
  const {width,height}=settings?.width||settings?.size?pictureSize(image,settings,space.width,space.height):
    {width:image.pixelWidth*Math.min(1,scale),height:image.pixelHeight*Math.min(1,scale)};
  return {x:space.x+(space.width-width)/2,y:space.y+(space.height-height)/2,width,height};
};
export function flowPictureLayout(shape:ShapeObject,asset:Pixels):{image:Area;label?:Area}{
  const settings=shape.imageSettings;
  if(settings?.only){
    // A resized flow frame is authoritative. Never distort the bitmap to compensate for grid rounding.
    const k=Math.min(shape.width/asset.pixelWidth,shape.height/asset.pixelHeight);
    const width=asset.pixelWidth*k,height=asset.pixelHeight*k;
    return {image:{width,height,x:(shape.width-width)/2,y:(shape.height-height)/2}};
  }
  const space=area(shape),{x,y,width,height}=space;
  if(!shape.label.trim())return {image:contain(asset,space,settings)};
  const caption=captionSize(shape),vertical=shape.labelDirection==="vertical";
  const gutter=Math.min(gap,width*.15,height*.15);
  const bottom=Math.min(height*.5,caption.height);
  const above=contain(asset,{...space,height:height-bottom-gutter},settings);
  if(vertical||shape.shape==="rect"&&caption.rows===1&&caption.width+gutter<width){
    const right=vertical?Math.min(width*.45,Math.ceil(caption.font*1.5)):caption.width;
    const left=contain(asset,{...space,width:width-right-gutter},settings);
    if(vertical||left.width>above.width)return {image:left,label:{x:x+width-right,y,width:right,height}};
  }
  return {image:above,label:{x,y:y+height-bottom,width,height:bottom}};
}

export function withoutPictureFrame(shape:ShapeObject):ShapeObject{
  const {imageFrame,...rest}=shape;
  return imageFrame?centered(rest,imageFrame):shape;
}
/** A size preset is an explicit request to make room. Ordinary paste leaves the frame untouched. */
export function withFlowPicture(shape:ShapeObject,asset:ImageAsset,settings:NodeImageSettings):ShapeObject{
  const next={...shape,assetId:asset.id,imageSettings:settings};
  const explicit=settings.width!==undefined||!!settings.size;
  if(settings.only){
    const imageFrame=shape.imageFrame??{width:shape.width,height:shape.height};
    const ratio=Math.min(shape.width/asset.pixelWidth,shape.height/asset.pixelHeight,1);
    const size=explicit?pictureSize(asset,settings):{width:asset.pixelWidth*ratio,height:asset.pixelHeight*ratio};
    return centered({...next,imageFrame},size);
  }
  const base=withoutPictureFrame(next);
  if(!explicit)return base;
  const picture=pictureSize(asset,settings);
  const caption=captionSize(base),vertical=base.labelDirection==="vertical",text=!!base.label.trim();
  const w=picture.width+(text&&vertical?Math.ceil(caption.font*1.5)+gap:0);
  const h=picture.height+(text&&!vertical?caption.height+gap:0);
  // Insets depend on the new dimensions for round corners and polygonal nodes.
  let frame=base;
  for(let pass=0;pass<6;pass++){
    const box=area(frame);
    if(box.width>=w-.001&&box.height>=h-.001)break;
    const rect=frame.shape==="rect";
    const width=rect?w+2*inset(frame):w*frame.width/box.width;
    const height=rect?h+2*inset(frame):h*frame.height/box.height;
    frame=centered(base,{width:Math.max(frame.width,gridCeiling(width)),height:Math.max(frame.height,gridCeiling(height))});
  }
  return frame;
}
