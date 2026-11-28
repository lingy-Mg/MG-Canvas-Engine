import {Lexer} from "marked";
import type {Token,Tokens} from "marked";
import {MindMapOutline} from "./mindmap-outline.ts";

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
      case "link":case "image":case "strong":case "em":case "del":return inlineText(token.tokens);
      default:return "";
    }
  }).join("");
}

function blockText(token:Token):string{
  if(token.type==="heading"||token.type==="paragraph"||token.type==="text"){
    return (token.tokens?inlineText(token.tokens):inlineLabel(token.text)).trim();
  }
  return "";
}

function addList(outline:MindMapOutline,list:Tokens.List,parent?:number){
  for(const item of list.items){
    const text=item.tokens.map(blockText).filter(Boolean).join("\n");
    const childParent=outline.add(text,parent)??parent;
    for(const block of item.tokens)if(block.type==="list")addList(outline,block as Tokens.List,childParent);
  }
}

export function markdownOutline(source:string){
  const outline=new MindMapOutline();
  for(const block of Lexer.lex(source)){
    if(block.type==="heading")outline.heading((block as Tokens.Heading).depth,blockText(block));
    else if(block.type==="list")addList(outline,block as Tokens.List,outline.section);
    else if(block.type==="paragraph")outline.paragraph(blockText(block));
  }
  return outline.rows;
}
