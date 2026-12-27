import {encodeClipboard,isCanvasClipboardText} from "../features/clipboard.ts";
import type {ClipboardFragment} from "../features/clipboard.ts";
import {walkTopics} from "../core/topic-tree.ts";
import type {TopicOutlineRow} from "../features/mindmap.ts";
import {MindMapOutline} from "../features/mindmap-outline.ts";
import {mindMapMarkdown,summaryMarkdownLine,summaryTopicPaths} from "../features/mindmap-markdown.ts";
import {encodeBoardMarkdown} from "./board-markdown.ts";
import {MAX_IMAGE_BYTES,inspectImage} from "../features/image-assets.ts";
import {decodeBase64,MAX_PROJECT_CHARS} from "./project.ts";

export type ClipboardContents=Readonly<{text:string;html?:string}>;
export type CanvasClipboardData=Readonly<{payload?:string;rows?:readonly TopicOutlineRow[]}>;
const nativeAttribute="data-mgcanvas-clipboard";
const xmindAttribute="xmind-vk-document-fragment-id";
const xmindMarker=new RegExp(xmindAttribute,"i");

function canvasClipboardText({document:doc,splitSummaries}:ClipboardFragment):string{
  const items=doc.order.map(id=>doc.objects[id]),single=items.length===1?items[0]:undefined;
  if(single?.kind==="text")return single.text;
  if(single?.kind==="shape"&&(single.content||single.label))return single.label;
  if(single?.kind==="mindmap"&&!single.topics[single.rootId].childIds.length&&!single.summaries&&!splitSummaries)
    return single.topics[single.rootId].text;
  const text=items.length&&items.every(item=>item.kind==="mindmap")&&items.every(map=>Array.from(walkTopics(map)).every(row=>row.depth<=24))
    ?items.map(map=>mindMapMarkdown(map)).join("\n"):encodeBoardMarkdown(doc,"所选对象");
  if(!splitSummaries)return text;
  // Cross-branch clipboard ranges become separate trees. Name only the copied paths.
  const paths=new Map(items.filter(item=>item.kind==="mindmap").map(map=>[map.id,summaryTopicPaths(map)]));
  return text+splitSummaries.map(({summary,owners},index)=>summaryMarkdownLine(summary.text,
    summary.topicIds.map((id,i)=>paths.get(owners[i])!(id)!),index===0)).join("");
}

export function canvasClipboardContents(fragment:ClipboardFragment,payload=encodeClipboard(fragment)):ClipboardContents{
  const text=canvasClipboardText(fragment);
  const preview=document.createElement("div"),pre=document.createElement("pre");
  preview.setAttribute(nativeAttribute,payload);
  pre.textContent=text;preview.append(pre);
  return {text,html:preview.outerHTML};
}

function htmlTopicText(item:Element):string{
  const parts:string[]=[];
  const stack=Array.from(item.childNodes).reverse();
  while(stack.length){
    const node=stack.pop()!;
    if(node.nodeType===Node.TEXT_NODE){parts.push(node.textContent??"");continue;}
    if(!(node instanceof Element)||node.matches("ul,ol,script,style,template"))continue;
    if(node.matches("br")||node.matches("p,div")&&parts.length)parts.push("\n");
    for(let i=node.childNodes.length-1;i>=0;i--)stack.push(node.childNodes[i]);
  }
  return parts.join("");
}

function xmindRows(root:Element):TopicOutlineRow[]{
  const outline=new MindMapOutline();
  const pending:Array<{item:Element;parent?:number}>=[];
  function addListItems(owner:Element,parent?:number){
    const items=owner.querySelectorAll(":scope > :is(ul,ol) > li");
    for(let i=items.length-1;i>=0;i--)pending.push({item:items[i],parent});
  }
  addListItems(root);
  while(pending.length){
    const {item,parent}=pending.pop()!;
    const blocks=Array.from(item.querySelectorAll(":scope > p"));
    const label=blocks.length?blocks.map(htmlTopicText).join("\n"):htmlTopicText(item).trim();
    addListItems(item,outline.add(label,parent,true));
  }
  return outline.rows;
}

export function readCanvasClipboard({text,html}:ClipboardContents):CanvasClipboardData{
  const legacy=isCanvasClipboardText(text)?text:undefined;
  if(!html||!html.includes(nativeAttribute)&&!xmindMarker.test(html))return {payload:legacy};
  if(html.length>6*MAX_PROJECT_CHARS)throw new Error("剪贴板内容过大。");
  // Clipboard markup stays in a detached, inert template. Only data and text leave it.
  const template=document.createElement("template");template.innerHTML=html;
  const payload=template.content.querySelector(`[${nativeAttribute}]`)?.getAttribute(nativeAttribute);
  if(payload!=null){
    if(!isCanvasClipboardText(payload))throw new Error("画布剪贴板数据无效。");
    return {payload};
  }
  if(legacy)return {payload:legacy};
  const xmind=template.content.querySelector(`[${xmindAttribute}]`),rows=xmind?xmindRows(xmind):undefined;
  return rows?.length?{rows}:{};
}

export function setClipboardContents(data:DataTransfer,{text,html}:ClipboardContents){
  data.setData("text/plain",text);
  if(html!==undefined)data.setData("text/html",html);
}

export async function readClipboardContents(clipboard:Clipboard):Promise<ClipboardContents>{
  if(typeof clipboard.read!=="function")return {text:await clipboard.readText()};
  for(const item of await clipboard.read()){
    const read=(format:string)=>item.types.includes(format)?item.getType(format).then(blob=>blob.text()):undefined;
    const [text,html]=await Promise.all([read("text/plain"),read("text/html")]);
    if(text!==undefined||html!==undefined)return {text:text??"",html};
  }
  return {text:""};
}

// Some apps supply a flattened PNG next to the original embedded image. Never fetch a clipboard URL.
export function clipboardAnimation(html:string|undefined):File|undefined{
  if(!html||html.length>2*MAX_IMAGE_BYTES||!/data:image\/(gif|webp|avif);base64,/i.test(html))return;
  const template=document.createElement("template");template.innerHTML=html;
  const images=template.content.querySelectorAll("img");
  if(images.length!==1||template.content.textContent?.trim())return;
  const source=images[0].getAttribute("src")??"";
  const prefix=/^data:image\/(gif|webp|avif);base64,/i.exec(source);
  if(!prefix)return;
  try{
    const bytes=decodeBase64(source.slice(prefix[0].length).replace(/\s/g,""),MAX_IMAGE_BYTES);
    const header=inspectImage(bytes);
    if(header.animated)return new File([bytes],"image."+header.mime.slice(6),{type:header.mime});
  }catch{/* Keep the normal clipboard fallback when the inline preview is invalid. */}
}

/** A menu click has no ClipboardEvent. Feed the same formats to canvas and cell paste. */
export async function readClipboardTransfer(clipboard:Clipboard):Promise<DataTransfer>{
  const data=new DataTransfer();
  if(typeof clipboard.read!=="function"){
    data.setData("text/plain",await clipboard.readText());return data;
  }
  for(const item of await clipboard.read()){
    for(const type of ["text/plain","text/html","text/markdown"]){
      if(item.types.includes(type))data.setData(type,await (await item.getType(type)).text());
    }
    // A native selection already contains its assets. Avoid decoding its PNG preview on paste.
    if(data.getData("text/html").includes(nativeAttribute+'="MG-CANVAS-CLIPBOARD/'))return data;
    for(const type of ["image/gif","image/webp","image/avif","web image/gif","web image/webp","web image/avif","image/png"]){
      if(!item.types.includes(type))continue;
      const mime=type.replace(/^web /,"");
      const blob=await item.getType(type);
      data.items.add(new File([blob],"image."+mime.slice(6),{type:mime}));
      break;
    }
    if(data.types.length)break;
  }
  return data;
}

export function writeClipboardContents(clipboard:Clipboard,{text,html}:ClipboardContents){
  return clipboard.write([new ClipboardItem({
    "text/plain":new Blob([text],{type:"text/plain"}),
    ...(html===undefined?{}:{"text/html":new Blob([html],{type:"text/html"})}),
  })]);
}
