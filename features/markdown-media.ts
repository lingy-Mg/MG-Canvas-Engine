import {Lexer,Tokenizer,type Token} from "marked";
import type {CardMedia} from "../core/card.ts";

export type MediaRef={from:number;to:number;path:string;embed:boolean;width?:number;height?:number};
export type BoundRef=MediaRef&{media:CardMedia;remote?:string};
type Block={start:number;end:number;kind:string};
export function localTarget(raw:string){
  let path=raw.split(/[?#]/,1)[0].trim();
  try{path=decodeURIComponent(path);}catch{return;}
  path=path.replace(/\\/g,"/").replace(/^(?:\.\/)+/,"").normalize("NFC");
  if(!path||path.length>2048||/^\/|[:\x00-\x1f]/.test(path)||!/\.[^./ ]{1,24}$/.test(path))return;
  return path;
}

// Marked handles escapes, nested parentheses, link definitions and code spans.
// Wiki embeds are an Obsidian extension inside the remaining plain text.
export function mediaRefs(text:string,blocks:readonly Block[],includeWeb=false):MediaRef[]{
  if(!text.includes("["))return [];
  const refs:MediaRef[]=[],tokenizer=new Tokenizer(),lexer=new Lexer({tokenizer,gfm:true});
  const add=(from:number,raw:string,dest:string,label:string,embed:boolean)=>{
    const path=includeWeb&&embed&&/^https?:\/\//i.test(dest)?dest:localTarget(dest);
    if(!path)return;
    const size=embed&&/(?:^|\|)(\d{1,5})(?:[xX](\d{1,5}))?$/.exec(label);
    refs.push({from,to:from+raw.length,path,embed,...(size&&Number(size[1])?{width:Number(size[1]),...(Number(size[2])?{height:Number(size[2])}:{})}:{})});
  };
  const visit=(tokens:Token[],start:number)=>{
    for(const t of tokens){
      if(t.type==="link"||t.type==="image")add(start,t.raw,t.href,t.text,t.type==="image");
      else if(t.type==="text"){
        for(const m of t.raw.matchAll(/!?\[\[([^\]\n|]+)(?:\|([^\]\n]*))?\]\]/g))
          add(start+m.index,m[0],m[1],m[2]??"",m[0][0]==="!");
      }else if(t.type==="em"||t.type==="strong"||t.type==="del")visit(t.tokens??[],start+(t.type==="em"?1:2));
      start+=t.raw.length;
    }
  };
  const lines=blocks.filter(b=>b.kind!=="code"&&b.kind!=="math"&&b.kind!=="rule").map(b=>({b,line:text.slice(b.start,b.end)})).filter(r=>r.line.includes("["));
  if(/\]\s*\[/.test(text))for(const {line} of lines){
    const def=tokenizer.def(line);
    if(def)lexer.tokens.links[def.tag]={href:def.href,title:def.title??""};
  }
  for(const {b,line} of lines)visit(lexer.inlineTokens(line),b.start);
  return refs;
}
export function bindMedia(text:string,blocks:readonly Block[],media?:readonly CardMedia[],includeWeb=false):BoundRef[]{
  if(!media?.length)return [];
  const index=new Map(media.map(m=>[m.path,m]));
  return mediaRefs(text,blocks,includeWeb).flatMap<BoundRef>(ref=>{
    if(includeWeb&&ref.path.startsWith("http")&&ref.path.includes("://"))
      return [{...ref,remote:ref.path,media:{assetId:"",name:"",path:ref.path}}];
    const m=index.get(ref.path);
    return m?[{...ref,media:m}]:[];
  });
}
export function mediaSize(ref:BoundRef,room:number){
  const {width:w=1,height:h=1}=ref.media;
  const width=Math.min(room,ref.width??w,ref.height?ref.height*w/h:Infinity);
  return {width,height:width*h/w};
}

const fold=(path:string)=>path.normalize("NFC").toLowerCase();
// Index by basename once, then prefer paths relative to the source note.
// An ambiguous wiki basename must never silently pick the wrong document.
export function mediaResolver<T extends {path:string}>(entries:readonly T[],base=""){
  const names=new Map<string,T[]>();
  for(const entry of entries){
    const name=fold(entry.path.split("/").pop()!);
    const list=names.get(name);
    if(list)list.push(entry);else names.set(name,[entry]);
  }
  return (path:string,origin=base)=>{
    const parts=origin.split("/").slice(0,-1);
    for(const part of path.split("/")){
      if(part===".."){if(!parts.length)return;parts.pop();}
      else if(part&&part!==".")parts.push(part);
    }
    const name=fold(parts.at(-1)??""),relative=fold(parts.join("/")),suffix="/"+fold(path);
    const candidates=names.get(name)??[],direct=candidates.filter(e=>fold(e.path)===relative);
    if(direct.length)return direct.length===1?direct[0]:undefined;
    const matches=candidates.filter(e=>fold(e.path).endsWith(suffix)||fold(e.path)===name);
    return matches.length===1?matches[0]:undefined;
  };
}

// The Obsidian host has no canvas layout. Use Marked to skip fenced and
// indented code before resolving links against the current vault only.
export function noteTargets(source:string){
  if(!source.includes("["))return [];
  const text=source.replace(/\r\n?/g,"\n"),blocks:Block[]=[];
  let start=0;
  for(const token of Lexer.lex(text)){
    const end=start+token.raw.length;
    if(token.type!=="code"&&token.type!=="html"&&token.raw.includes("["))blocks.push({start,end,kind:token.type});
    start=end;
  }
  return [...new Set(mediaRefs(text,blocks).map(r=>r.path).filter(path=>!(/\.md$/i.test(path))))];
}
