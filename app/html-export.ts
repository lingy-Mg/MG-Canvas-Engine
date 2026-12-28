import {resolvedFont} from "../platform/text-metrics.ts";
import type {TextFamily} from "../core/text-style.ts";
import {isImageAsset} from "../core/document.ts";
import type {Id} from "../core/document.ts";
import type {Box} from "../core/geometry.ts";
import type {AssetPayload,ImageHeader} from "../features/image-assets.ts";
import {encodeBase64} from "../platform/project.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import type {Handwriting} from "../platform/handwriting.ts";
import type {DrawGroup,Primitive,Scene} from "../scene/board.ts";

declare const __BOARD_HTML_TEMPLATE__:string;

type ViewerImage=Readonly<{id:Id;header:ImageHeader;base64:string}>;
export type ViewerBoard=Readonly<{title:string;theme:WorkspaceTheme;drawingTheme:string;scene:Scene;images:readonly ViewerImage[];writing?:Handwriting}>;

const geometry=({at:{x,y},width,height,rotation}:Box):Box=>({at:{x,y},width,height,rotation});

// The viewer starts with the built-in sans default. Keep the distinction
// between following it (eligible for theme lettering) and explicitly fixing it.
function viewerFont(family?:TextFamily){
  const fixed=resolvedFont(family);
  return fixed==="system-sans"&&(!family||family==="system")?"system":fixed;
}
function paintItem(item:Primitive):Primitive{
  // The standalone viewer has no access to the editor's local preferences.
  if(item.kind==="text"||item.kind==="textBlock"||item.kind==="nodeLabel"){
    item={...item,fontFamily:viewerFont(item.fontFamily)};
  }
  if(item.kind==="cardText"){
    const {box:{id,kind,shape,cornerRadius,stroke,content,fill,label}}=item;
    // Cards already have their laid-out runs. The painter only checks whether the label is empty.
    // Reading mode only needs the painted caption and image primitives.
    const {media:_resources,...style}=content,{media:_hits,...layout}=item.layout;
    return {...item,layout,box:{...geometry(item.box),id,kind,shape,cornerRadius,stroke,
      content:{...style,fontFamily:viewerFont(content.fontFamily)},fill,label:label?" ":""}};
  }
  return "box" in item?{...item,box:geometry(item.box)}:item;
}

function paintGroup({id,bounds,items,topicCount,section,drawing,clip}:DrawGroup):DrawGroup{
  return {id,drawing,bounds,items:items.map(paintItem),picks:[],topicCount,...(clip&&{clip:geometry(clip)}),
    ...(section?{section:{...section,fontFamily:viewerFont(section.fontFamily),frame:section.frame.map(paintItem),picks:[]}}:{})};
}

export function renderBoardHtml(scene:Scene, asset:(id:Id)=>AssetPayload|undefined, title:string,theme:WorkspaceTheme,drawingTheme="paper",writing?:Handwriting):Blob{
  const needed=new Set<Id>();
  for(const group of scene)for(const item of group.items)if(item.kind==="image")needed.add(item.assetId);
  const images=[...needed].map(id=>{
    const source=asset(id);
    if(!source||!isImageAsset(source.meta))throw new Error("缺少画板图片："+id);
    const {mime,pixelWidth:width,pixelHeight:height}=source.meta;
    return {id,header:{mime,width,height},base64:encodeBase64(source.bytes)};
  });
  const data:ViewerBoard={title,theme,drawingTheme,scene:scene.map(paintGroup),images,writing};
  // A script data block is raw HTML text, even when its contents are JSON.
  const json=JSON.stringify(data).replace(/</g,"\\u003c");
  const [before,after]=__BOARD_HTML_TEMPLATE__.split("<!-- mgcanvas-viewer-data -->");
  return new Blob([before,json,after],{type:"text/html;charset=utf-8"});
}
