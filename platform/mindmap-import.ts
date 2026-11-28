import type {TopicOutlineRow} from "../features/mindmap.ts";
import {MindMapOutline} from "../features/mindmap-outline.ts";
import {MAX_TOPIC_LENGTH} from "../features/plain-text.ts";
import {graphemePrefix} from "../features/text-layout.ts";
import {decodeOutlineText,parseOutlineXml,xmlChild,xmlChildren} from "./outline-xml.ts";

const MAX_TEXT_BYTES=4*1024*1024,MAX_WORD_BYTES=32*1024*1024;

function opmlOutline(source:string){
  const root=parseOutlineXml(source),body=xmlChild(root,"body");
  if(root.localName!=="opml"||!body)throw new Error("文件中没有有效的 OPML 大纲。");
  const outline=new MindMapOutline();
  const pending:{element:Element;parent?:number}[]=xmlChildren(body,"outline").reverse().map(element=>({element}));
  while(pending.length){
    const {element,parent}=pending.pop()!;
    const label=element.getAttribute("text")?.trim()||element.getAttribute("title")?.trim()||"";
    const index=outline.add(label,parent)??parent;
    for(const child of xmlChildren(element,"outline").reverse())pending.push({element:child,parent:index});
  }
  return {rows:outline.rows,title:xmlChild(xmlChild(root,"head"),"title")?.textContent?.trim()};
}

export async function readMindMapOutline(file:File){
  const extension=/\.(md|markdown|opml|docx)$/i.exec(file.name)?.[1].toLowerCase();
  if(!extension)throw new Error("请选择 Markdown、OPML 或 Word（.docx）文件。");
  const isWord=extension==="docx";
  if(file.size>(isWord?MAX_WORD_BYTES:MAX_TEXT_BYTES))throw new Error(`文件超过 ${isWord?32:4} MiB。`);
  let rows:readonly TopicOutlineRow[],title:string|undefined;
  if(isWord){
    const {wordOutline}=await import("./word-outline.ts");
    rows=await wordOutline(file);
  }else{
    const source=decodeOutlineText(new Uint8Array(await file.arrayBuffer()),extension==="opml");
    if(extension==="opml")({rows,title}=opmlOutline(source));
    else{
      const {markdownOutline}=await import("../features/mindmap-markdown.ts");
      rows=markdownOutline(source);
    }
  }
  if(!rows.length)throw new Error("文件中没有可导入的主题。");
  const stem=file.name.slice(0,-extension.length-1).trim();
  return {rows,rootTitle:graphemePrefix(title||stem||"中心主题",MAX_TOPIC_LENGTH)};
}
