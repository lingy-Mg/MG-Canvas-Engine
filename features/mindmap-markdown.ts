import {Lexer} from "marked";
import type {Token,Tokens} from "marked";
import type {Id,MindMap} from "../core/document.ts";
import {MindMapOutline} from "./mindmap-outline.ts";
import {normalizeBreaks} from "./text-layout.ts";

const namedEntities:Readonly<Record<string,string>>={amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:"\u00a0"};
function decodeEntities(text:string){
  return text.replace(/&(#(?:x[0-9a-f]{1,6}|\d{1,7})|[a-z]+);/gi,(entity,value:string)=>{
    if(value[0]!=="#")return Object.hasOwn(namedEntities,value)?namedEntities[value]:entity;
    const hex=value[1].toLowerCase()==="x",code=Number.parseInt(value.slice(hex?2:1),hex?16:10);
    return code===0||code>0x10ffff||(code>=0xd800&&code<=0xdfff)?"\ufffd":String.fromCodePoint(code);
  });
}

const inlineLabel=(text:string)=>decodeEntities(text.replaceAll("\\n","\n"));

function inlineText(tokens:readonly Token[]):string{
  return tokens.map(token=>{
    switch(token.type){
      case "br":return "\n";
      case "html":return /^<br\s*\/?>$/i.test(token.raw)?"\n":"";
      case "escape":case "codespan":return token.text;
      case "text":return token.tokens?inlineText(token.tokens):inlineLabel(token.text);
      case "link":case "image":case "strong":case "em":case "del":return token.tokens?inlineText(token.tokens):inlineLabel(token.text);
      default:return "";
    }
  }).join("");
}

function blockText(token:Token,includeDocumentBlocks:boolean):string{
  if(token.type==="heading"||token.type==="paragraph"||token.type==="text"){
    return (token.tokens?inlineText(token.tokens):inlineLabel(token.text)).trim();
  }
  if(includeDocumentBlocks){
    if(token.type==="code"||token.type==="html")return token.text;
    if(token.type==="blockquote")return token.raw.replace(/^ {0,3}>[ \t]?/gm,"");
    if(token.type==="table"){
      const {header,rows}=token as Tokens.Table;
      return [header,...rows].map(row=>row.map(cell=>inlineText(cell.tokens)).join(" | ")).join("\n");
    }
  }
  return "";
}

function addList(outline:MindMapOutline,list:Tokens.List,includeDocumentBlocks:boolean,parent?:number){
  for(const item of list.items){
    let text="",separator="\n";
    for(const block of item.tokens){
      if(block.type==="space"){separator=block.raw;continue;}
      const label=blockText(block,includeDocumentBlocks).trim();
      if(label)text+=(text?separator:"")+label;
      separator="\n";
    }
    const childParent=outline.add(text,parent)??parent;
    for(const block of item.tokens)if(block.type==="list")addList(outline,block as Tokens.List,includeDocumentBlocks,childParent);
  }
}

export function markdownOutline(source:string,includeDocumentBlocks=false){
  const outline=new MindMapOutline();
  for(const block of Lexer.lex(source)){
    if(block.type==="heading")outline.heading((block as Tokens.Heading).depth,blockText(block,includeDocumentBlocks));
    else if(block.type==="list")addList(outline,block as Tokens.List,includeDocumentBlocks,outline.section);
    else if(block.type==="paragraph"||includeDocumentBlocks)outline.paragraph(blockText(block,includeDocumentBlocks));
  }
  return outline.rows;
}

export function escapeMarkdownLine(text:string){
  // Keep bare URLs from absorbing the backslash escapes in their text.
  return text.replace(/[\\\x60*_~<>\[\]|@]/g,"\\$&")
    .replace(/&(?=(?:#(?:x[0-9a-f]+|\d+)|[a-z][a-z0-9]*);)/gi,"\\&")
    .replace(/\b(?:https?:|ftp:|www\.)(?=\S)/gi,prefix=>prefix.slice(0,-1)+"\\"+prefix.at(-1))
    .replace(/^[#+=-]|#+$/g,"\\$&")
    .replace(/^(\d{1,9})([.)])(?=\s|$)/,"$1\\$2");
}

/** Follow the stored tree order, including children of folded topics. */
export function* mindMapMarkdownRows(map:MindMap,rootId=map.rootId,maxDepth=Infinity,includeIds=false){
  if(!Object.hasOwn(map.topics,rootId))throw new Error("找不到要复制的脑图主题。");
  const heading=!normalizeBreaks(map.topics[rootId].text).trim().includes("\n");
  const pending:{id:Id;depth:number}[]=[{id:rootId,depth:0}];
  while(pending.length){
    const {id,depth}=pending.pop()!,topic=map.topics[id];
    const indent="  ".repeat(Math.max(0,depth-Number(heading)));
    const lines=(normalizeBreaks(topic.text).trim()||"未命名").split("\n").map(line=>line.trim());
    // ATX headings occupy one line. A multiline root can instead head its own list.
    const asHeading=heading&&depth===0;
    const prefix=asHeading?"# ":indent+"- ";
    const label=lines.map((line,i)=>{
      if(!line)return "";
      const continuation=i?indent+"  ":"";
      const hardBreak=lines[i+1]?"  ":"";
      return continuation+escapeMarkdownLine(line)+hardBreak;
    }).join("\n");
    yield prefix+label+(includeIds?" ["+id+"]":"")+(asHeading&&topic.childIds.length&&maxDepth>0?"\n\n":"\n");
    if(depth<maxDepth)for(let i=topic.childIds.length-1;i>=0;i--)pending.push({id:topic.childIds[i],depth:depth+1});
  }
}

export function mindMapMarkdown(map:MindMap,rootId=map.rootId,limit=Infinity):string{
  const parts:string[]=[];
  let length=0;
  for(const part of mindMapMarkdownRows(map,rootId)){
    length+=part.length;
    if(length>limit)throw new Error("脑图内容超过 Markdown 文档可容纳的大小。");
    parts.push(part);
  }
  return parts.join("");
}
