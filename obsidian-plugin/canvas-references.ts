import type {Box} from "../core/geometry.ts";
import {stickyLinkHref} from "../features/card-content.ts";
import {SECTION_DESCRIPTION_LIMIT,SECTION_MIN,SECTION_TITLE_LIMIT,type SectionObject} from "../core/section.ts";
import {noteTarget} from "./src/notes-model.ts";

// Sections have a fixed palette and no background image field. Keep the
// additional Canvas properties in the editable description, never in a
// sidecar, hidden object or arbitrary extension to the document format.
const groupColors={slate:undefined,teal:"4",blue:"5",amber:"2",violet:"6"};
function sectionColor(color?:string):SectionObject["color"]{
  switch(color){
    case "4":return "teal";
    case "5":return "blue";
    case "6":return "violet";
    case "1":case "2":case "3":return "amber";
    default:return "slate";
  }
}

export function fileReference(file:unknown,subpath?:unknown){
  if(typeof file!=="string"||file.includes("#")||noteTarget(file)!==file)
    throw new Error("文件或分组背景需要库内路径，无法转换该引用。");
  if(subpath===undefined)return file;
  if(typeof subpath!=="string"||!subpath.startsWith("#")||noteTarget(file+subpath)!==file+subpath)
    throw new Error("文件的标题或块引用无效，需要以 # 开头。");
  return file+subpath;
}

export function webReference(url:unknown){
  if(typeof url!=="string"||!/^https?:\/\//i.test(url)||!stickyLinkHref(url))
    throw new Error("网页节点需要不含登录信息的 HTTP 或 HTTPS 网址。");
  return url;
}

// Only a whole sticky note is a reference. A Markdown document containing
// the very same characters must still round-trip as a text node.
export function exportReference(label:string){
  if(/^https?:\/\//i.test(label)&&stickyLinkHref(label))return {type:"link",url:label};
  const match=/^\[\[([^\[\]|#\r\n]+)(#[^\[\]|\r\n]*)?\]\]$/u.exec(label);
  if(!match||noteTarget(match[1])!==match[1]||noteTarget(match[1]+(match[2]??""))!==label.slice(2,-2))return;
  return {type:"file",file:match[1],subpath:match[2]};
}

export function importGroup(node:Record<string,unknown>,id:string,box:Box,label:string):SectionObject{
  const [title,...lines]=label.split(/\r\n?|\n/);
  const {background,backgroundStyle}=node,source=node.color as string|undefined,color=sectionColor(source);
  if(backgroundStyle!==undefined&&backgroundStyle!=="cover"&&backgroundStyle!=="repeat"&&backgroundStyle!=="ratio")
    throw new Error("分组背景样式必须是 cover、ratio 或 repeat。");
  if(background!==undefined)lines.push("Canvas 背景 [["+fileReference(background)+"]]");
  if(backgroundStyle!==undefined)lines.push("Canvas 背景样式 "+backgroundStyle);
  if(source!==groupColors[color])lines.push("Canvas 颜色 "+source);
  const {width,height}=box;
  if(width<SECTION_MIN.width||height<SECTION_MIN.height)lines.push("Canvas 尺寸 "+width+"×"+height);
  const description=lines.join("\n");
  if(title.length>SECTION_TITLE_LIMIT||description.length>SECTION_DESCRIPTION_LIMIT)
    throw new Error("区域标题最多 "+SECTION_TITLE_LIMIT+" 字，说明与分组背景信息合计最多 "+SECTION_DESCRIPTION_LIMIT+" 字。");
  return {...box,id,kind:"section",rotation:0,title,description,color,
    width:Math.max(SECTION_MIN.width,width),height:Math.max(SECTION_MIN.height,height)};
}

export function exportGroup(item:SectionObject){
  const label=[item.title];
  let {width,height}=item,color=groupColors[item.color],background:string|undefined,backgroundStyle:string|undefined;
  for(const line of item.description?item.description.split(/\r\n?|\n/):[]){
    const image=/^Canvas 背景 \[\[(.+)\]\]$/u.exec(line);
    const style=/^Canvas 背景样式 (cover|ratio|repeat)$/u.exec(line);
    const paint=/^Canvas 颜色 (#[0-9a-fA-F]{6}|[1-6])$/u.exec(line);
    const size=/^Canvas 尺寸 ([1-9]\d{0,6})×([1-9]\d{0,6})$/u.exec(line);
    if(image)background=fileReference(image[1]);
    else if(style)backgroundStyle=style[1];
    else if(paint){
      // Recoloring or resizing in the editor wins over the imported hint.
      if(sectionColor(paint[1])===item.color)color=paint[1];
    }else if(size){
      if(item.width===SECTION_MIN.width)width=Math.min(item.width,Number(size[1]));
      if(item.height===SECTION_MIN.height)height=Math.min(item.height,Number(size[2]));
    }else label.push(line);
  }
  return {type:"group",label:label.join("\n"),color,width,height,background,backgroundStyle};
}
