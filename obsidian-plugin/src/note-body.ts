import {parser} from "@lezer/markdown";
import type {App,CachedMetadata,EmbedCache,TFile,resolveSubpath} from "obsidian";
import {MAX_CARD_TEXT} from "../../core/card.ts";
import {excerptByteLimit,noteTarget} from "./notes-model.ts";

export type BodyTarget={file:TFile;subpath:string};
export const bodyTargetLimit=16;
type Resolve=typeof resolveSubpath;
type Indexed={source:string;cache:CachedMetadata};
type Span={start:number;end:number};
type Slice=Span&{heading?:string;block?:string};
const bytes=new TextEncoder();
const stale=()=>new Error("原文与笔记索引不一致，请等索引更新后重试。");
const tooLarge=()=>new Error("笔记正文过长，请指定标题、块或改用摘录。");

function valid(app:App,file:TFile,subpath:string){
  return file.extension==="md"&&!file.path.includes("#")&&(!subpath||subpath.startsWith("#")&&subpath.length>1)&&
    noteTarget(file.path+subpath)===file.path+subpath&&app.vault.getFileByPath(file.path)===file;
}

function selection(cache:CachedMetadata,subpath:string,resolve:Resolve,length:number):Slice{
  if(!subpath)return {start:0,end:length};
  const range=resolve(cache,subpath);
  if(!range||range.type==="footnote")throw new Error("未找到对应的标题或块，卡片保持原样。");
  const start=range.start.offset,end=range.end?.offset??length;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>length)throw stale();
  if(range.type==="block"){
    const block=range.block.id;
    if(!block||subpath!=="#^"+block||!/^[a-z0-9-]+$/i.test(block))throw stale();
    return {start,end,block};
  }
  if(range.type!=="heading"||subpath.startsWith("#^")||!range.current.heading||!subpath.endsWith("#"+range.current.heading))throw stale();
  return {start,end,heading:range.current.heading};
}

// The metadata entry and its literal syntax must name the same destination.
// Never look for new embeds in arbitrary text pasted into a board or a note.
function destination(app:App,origin:TFile,embed:EmbedCache):BodyTarget|undefined{
  const {original,link}=embed;
  if(!original||!link||original.length>4096)return;
  const wiki=/^!\[\[([^\[\]\r\n|]+)(?:\|[^\[\]\r\n]*)?\]\]$/.exec(original);
  let target=wiki?.[1].trim();
  if(!target){
    const markdown=/^!\[[^\]\r\n]*\]\((?:<([^<>\r\n]+)>|([^\s<>]+))\)$/.exec(original);
    if(!markdown)return;
    const url=markdown[1]??markdown[2];
    try{target=decodeURIComponent(url);}catch{return;}
    if(link!==target&&link!==url)return;
  }else if(target!==link)return;
  if(noteTarget(target)!==target)return;
  const hash=target.indexOf("#");
  const path=hash<0?target:target.slice(0,hash),subpath=target.slice(path.length);
  const file=app.metadataCache.getFirstLinkpathDest(path,origin.path);
  if(file&&file!==origin&&valid(app,file,subpath))return {file,subpath};
}

function references(cache:CachedMetadata,span:Span){
  return (cache.embeds??[]).filter(({position,original})=>{
    const start=position?.start?.offset,end=position?.end?.offset;
    return original&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=span.start&&
      end<=span.end&&end-start===original.length;
  }).sort((a,b)=>a.position.start.offset-b.position.start.offset);
}

// Only metadata is consulted for the consent dialog. The resulting TFile
// instances plus their exact subpaths form this card's allowlist.
export function bodyTargets(app:App,file:TFile,subpath:string,resolve:Resolve):BodyTarget[]{
  const targets:BodyTarget[]=[];
  if(!valid(app,file,subpath)||file.stat.size>excerptByteLimit)return targets;
  const cache=app.metadataCache.getFileCache(file);
  if(!cache||cache.frontmatter?.["mgcanvas-index"]===true)return targets;
  let span:Slice;
  try{span=selection(cache,subpath,resolve,Number.MAX_SAFE_INTEGER);}catch{return targets;}
  const excluded=(cache.sections??[]).filter(s=>s.type==="yaml"||s.type==="code");
  let index=0;
  for(const embed of references(cache,span)){
    while(excluded[index]&&excluded[index].position.end.offset<=embed.position.start.offset)index++;
    if(excluded[index]?.position.start.offset<embed.position.end.offset)continue;
    const target=destination(app,file,embed);
    if(!target||targets.some(row=>row.file===target.file&&row.subpath===target.subpath))continue;
    targets.push(target);
    if(targets.length===bodyTargetLimit)break;
  }
  return targets;
}

// Keep offsets in the original string (including BOM, CRLF and surrogate
// pairs). Code remains verbatim. Both kinds of comments are omitted.
const code=1,omit=2;
function inspect(source:string,cache:CachedMetadata){
  const marks=new Uint8Array(source.length);
  let body=source.startsWith("\uFEFF")?1:0;
  if(/^---[ \t]*\r?\n/.test(source.slice(body))){
    const close=/^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/gm;
    close.lastIndex=source.indexOf("\n")+1;
    if(!close.exec(source))throw stale();
    body=close.lastIndex;
  }
  if(cache.frontmatter?.["mgcanvas-index"]===true||/^mgcanvas-index:[ \t]*true\b/m.test(source.slice(0,body).replace(/^\uFEFF/,"")))
    throw new Error("画板索引笔记不能写回卡片。");
  marks.fill(omit,0,body);
  const headings:{at:number;level:number;title:string}[]=[];
  const blocks=new Map<number,number>(),images=new Map<number,number>();
  parser.parse(source.slice(body)).iterate({enter(node){
    const start=body+node.from,end=body+node.to;
    if(node.name==="Image")images.set(start,end);
    if(node.node.parent?.name==="Document"||node.name==="ListItem")blocks.set(start,end);
    if(["InlineCode","FencedCode","CodeBlock"].includes(node.name)){
      marks.fill(code,start,end);
      return false;
    }
    const heading=/^(ATX|Setext)Heading([1-6])$/.exec(node.name);
    if(heading&&node.node.parent?.name==="Document"){
      const text=source.slice(start,end).trim();
      const title=heading[1]==="ATX"?text.replace(/^#+\s+/,"").replace(/\s+#+$/,""):text.slice(0,text.lastIndexOf("\n"));
      headings.push({at:start,level:Number(heading[2]),title:title.trim()});
    }
  }});
  for(let i=body;i<source.length;i++){
    if(marks[i])continue;
    if(source[i]==="\\"){i++;continue;}
    const closer=source.startsWith("%%",i)?"%%":source.startsWith("<!--",i)?"-->":"";
    if(!closer)continue;
    const at=source.indexOf(closer,i+(closer==="%%"?2:4));
    const end=at<0?source.length:at+closer.length;
    marks.fill(omit,i,end);
    i=end-1;
  }
  return {marks,headings,blocks,images};
}

// Recheck the boundaries independently of the index. A saved edit can leave
// a new sibling heading or paragraph inside an old, still in-bounds range.
function checkedSpan(note:Note,subpath:string,resolve:Resolve){
  const {cache,source,marks,headings,blocks}=note;
  const span=selection(cache,subpath,resolve,source.length);
  const {start,end,heading,block}=span;
  if(subpath&&marks[start])throw stale();
  if(heading){
    const current=headings.find(h=>h.at===start);
    if(!current||current.title!==heading)throw stale();
    if(subpath!=="#"+heading){
      const ancestors:typeof headings=[];
      for(const h of headings){
        if(h.at>start)break;
        if(marks[h.at])continue;
        while(ancestors.length&&ancestors.at(-1)!.level>=h.level)ancestors.pop();
        ancestors.push(h);
      }
      if(!ancestors.some((_,i)=>ancestors.slice(i).map(h=>"#"+h.title).join("")===subpath))throw stale();
    }
    const next=headings.find(h=>h.at>start&&h.level<=current.level&&!marks[h.at]);
    const boundary=next?.at??source.length;
    if(end>boundary||source.slice(end,boundary).trim())throw stale();
  }
  if(block){
    const nodeEnd=blocks.get(start);
    if(nodeEnd===undefined)throw stale();
    const marker="^"+block;
    let stop=end;
    if(!source.slice(start,end).trimEnd().endsWith(marker)){
      const extra=/^\s*\^[a-z0-9-]+(?=\s|$)/i.exec(source.slice(end));
      if(!extra||extra[0].trim()!==marker)throw stale();
      stop+=extra[0].length;
    }
    const at=start+source.slice(start,stop).trimEnd().length-marker.length;
    if(at<=start||marks[at]||!/[ \t\n\r]/.test(source[at-1])||!/^[ \t]*(?:\r?\n|$)/.test(source.slice(at+marker.length))||
       source.slice(nodeEnd,at).trim()||source.slice(stop,nodeEnd).trim())throw stale();
    span.end=at;
  }
  return span;
}

type Note=Indexed&ReturnType<typeof inspect>&{current:()=>boolean};
async function load(app:App,file:TFile):Promise<Note>{
  const {path,stat:{size,mtime}}=file;
  if(!valid(app,file,"")||size>excerptByteLimit)throw new Error("原文超过 512 KiB、路径不可用或文件已更换。");
  const source=await app.vault.cachedRead(file);
  const cache=app.metadataCache.getFileCache(file);
  const current=()=>file.path===path&&valid(app,file,"")&&file.stat.size===size&&file.stat.mtime===mtime&&
    app.metadataCache.getFileCache(file)===cache;
  if(!cache||!current())throw stale();
  if(source.includes("\0")||source.length>excerptByteLimit||bytes.encode(source).byteLength>excerptByteLimit)throw tooLarge();
  return {source,cache,current,...inspect(source,cache)};
}

// A source update may refresh many cards synchronously. Share only that
// turn's read and parse, never a grant, projected body or previous revision.
const pending=new WeakMap<TFile,Promise<Note>>();
function read(app:App,file:TFile){
  let job=pending.get(file);
  if(!job){
    job=load(app,file);
    pending.set(file,job);
    queueMicrotask(()=>pending.delete(file));
  }
  return job;
}

function text(note:Note,start:number,end:number){
  let out="",from=start;
  for(let i=start;i<end;i++)if(note.marks[i]===omit){
    out+=note.source.slice(from,i);
    while(i+1<end&&note.marks[i+1]===omit)i++;
    from=i+1;
  }
  return out+note.source.slice(from,end);
}

function finish(value:string){
  const body=value.replace(/\r\n?/g,"\n").replace(/^(?:[ \t]*\n)+/,"").trimEnd();
  if(!body.trim())throw new Error("原文没有可用的正文。");
  if(body.length>MAX_CARD_TEXT||bytes.encode(body).byteLength>excerptByteLimit)throw tooLarge();
  return body;
}

export async function readNoteBody(app:App,file:TFile,subpath:string,allowed:readonly BodyTarget[],
    resolve:Resolve,indexed?:Indexed):Promise<string>{
  if(!valid(app,file,subpath)||allowed.length>bodyTargetLimit)throw new Error("请重新确认笔记和允许展开的引用。");
  const grants=allowed.map(({file,subpath})=>({file,subpath}));
  const note=await read(app,file);
  if(indexed&&(note.source!==indexed.source||note.cache!==indexed.cache))throw stale();
  const span=checkedSpan(note,subpath,resolve);
  const children=new Map<TFile,Note>(),quotes=new Map<BodyTarget,string>();
  let from=span.start,body="";
  for(const embed of references(note.cache,span)){
    const start=embed.position.start.offset,end=embed.position.end.offset;
    if(start<from||note.marks[start]||note.images.get(start)!==end||note.source.slice(start,end)!==embed.original)continue;
    const target=destination(app,file,embed);
    const grant=target&&grants.find(row=>row.file===target.file&&row.subpath===target.subpath);
    if(!grant)continue;
    let quote=quotes.get(grant);
    if(!quote){
      if(!note.current())throw stale();
      const child=children.get(grant.file)??await read(app,grant.file);
      children.set(grant.file,child);
      const range=checkedSpan(child,grant.subpath,resolve);
      // Never visit the child's embeds, even when another direct reference
      // has a grant for one of them.
      quote=finish(text(child,range.start,range.end)).replace(/^/gm,"> ");
      quotes.set(grant,quote);
    }
    body+=text(note,from,start)+quote;
    if(body.length>MAX_CARD_TEXT)throw tooLarge();
    from=end;
  }
  if(!note.current()||Array.from(children.values()).some(child=>!child.current()))throw stale();
  return finish(body+text(note,from,span.end));
}
