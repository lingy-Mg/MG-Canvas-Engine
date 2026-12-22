import {resolvedFont} from "../platform/text-metrics.ts";
import {isImageAsset} from "../core/document.ts";
import type {Id} from "../core/document.ts";
import type {Box} from "../core/geometry.ts";
import type {AssetPayload,ImageHeader} from "../features/image-assets.ts";
import {encodeBase64} from "../platform/project.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import type {DrawGroup,Primitive,Scene} from "../scene/board.ts";

declare const __BOARD_HTML_TEMPLATE__:string;

type ViewerImage=Readonly<{id:Id;header:ImageHeader;base64:string}>;
export type ViewerBoard=Readonly<{title:string;theme:WorkspaceTheme;scene:Scene;images:readonly ViewerImage[]}>;

const geometry=({at:{x,y},width,height,rotation}:Box):Box=>({at:{x,y},width,height,rotation});

function paintItem(item:Primitive):Primitive{
  // The standalone viewer has no access to the editor's local preferences.
  if(item.kind==="text"||item.kind==="textBlock"||item.kind==="nodeLabel"){
    item={...item,fontFamily:resolvedFont(item.fontFamily)};
  }
  if(item.kind==="cardText"){
    const {box:{id,kind,shape,cornerRadius,stroke,content,fill,label}}=item;
    // Cards already have their laid-out runs. The painter only checks whether the label is empty.
    return {...item,box:{...geometry(item.box),id,kind,shape,cornerRadius,stroke,content,fill,label:label?" ":""}};
  }
  return "box" in item?{...item,box:geometry(item.box)}:item;
}

function paintGroup({id,bounds,items,topicCount,section}:DrawGroup):DrawGroup{
  return {id,bounds,items:items.map(paintItem),picks:[],topicCount,
    ...(section?{section:{...section,fontFamily:resolvedFont(section.fontFamily),frame:section.frame.map(paintItem),picks:[]}}:{})};
}

export function renderBoardHtml(scene:Scene, asset:(id:Id)=>AssetPayload|undefined, title:string,theme:WorkspaceTheme):Blob{
  const needed=new Set<Id>();
  for(const group of scene)for(const item of group.items)if(item.kind==="image")needed.add(item.assetId);
  const images=[...needed].map(id=>{
    const source=asset(id);
    if(!source||!isImageAsset(source.meta))throw new Error("缺少画板图片："+id);
    const {mime,pixelWidth:width,pixelHeight:height}=source.meta;
    return {id,header:{mime,width,height},base64:encodeBase64(source.bytes)};
  });
  const data:ViewerBoard={title,theme,scene:scene.map(paintGroup),images};
  // A script data block is raw HTML text, even when its contents are JSON.
  const json=JSON.stringify(data).replace(/</g,"\\u003c");
  const [before,after]=__BOARD_HTML_TEMPLATE__.split("<!-- mgcanvas-viewer-data -->");
  return new Blob([before,json,after],{type:"text/html;charset=utf-8"});
}
