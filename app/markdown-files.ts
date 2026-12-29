import {MAX_CARD_MEDIA,MAX_CARD_TEXT} from "../core/card.ts";
import {MAX_BOARD_ASSET_BYTES} from "../features/image-assets.ts";
import {mediaResolver} from "../features/markdown-media.ts";
import {cardTargets,type Resource} from "../features/card-resources.ts";
import type {ImportedNote} from "../features/attachments.ts";
import {normalizeBreaks} from "../features/text-layout.ts";
import {decodeBase64} from "../platform/project.ts";
import {MAX_MANIFEST_BYTES} from "../platform/project-format.ts";
import type {DroppedEntry} from "./web-files.ts";
import {tr} from "./i18n.ts";

const markdownPath=(path:string)=>/\.(md|markdown)$/i.test(path);
export const markdownFile=(file:File)=>markdownPath(file.name)||file.type==="text/markdown";
export const suppliedFiles=(files:File[]):DroppedEntry[]=>files.map(file=>({
  path:file.webkitRelativePath||file.name,read:async()=>file,file
}));

export type ReadMarkdownFiles=(paths:string[])=>Promise<[string,string][]>;
const resources=(files:[string,string][])=>files.map(([path,data])=>({
  path,name:path.split("/").pop()!,bytes:decodeBase64(data,MAX_BOARD_ASSET_BYTES),
}));
type Bridge={postMessageWithAdditionalObjects?:(data:string,files:File[])=>void};
function siblings(file:File,paths:string[]):Promise<Resource[]>{
  const host=(globalThis as typeof globalThis&{chrome?:{webview?:Bridge}}).chrome?.webview;
  if(!paths.length||!host?.postMessageWithAdditionalObjects)return Promise.resolve([]);
  const key=crypto.randomUUID();
  return new Promise(resolve=>{
    const done=(items:Resource[])=>{clearTimeout(timer);window.removeEventListener("mg-markdown-files",receive);resolve(items);};
    const receive=(e:Event)=>{
      const [id,files]=(e as CustomEvent<[string,[string,string][]]>).detail;
      if(id!==key)return;
      try{done(resources(files));}
      catch{done([]);}
    };
    const timer=setTimeout(()=>done([]),15000);
    window.addEventListener("mg-markdown-files",receive);
    // Wry reads WebView2 messages as strings before our file handler runs.
    try{host.postMessageWithAdditionalObjects!(JSON.stringify({mg_markdown:key,paths}),[file]);}catch{done([]);}
  });
}
// Resolve paths relative to each note, but read shared attachments only once per drop.
export async function readMarkdownDrop(entries:readonly DroppedEntry[],current:()=>boolean,read?:ReadMarkdownFiles,external?:(file:File)=>boolean){
  const notes=entries.filter(e=>e.file?markdownFile(e.file):markdownPath(e.path));
  if(!notes.length)throw new Error(tr("请拖入或粘贴 Markdown 文档及相关附件"));
  const resolve=mediaResolver(entries),cache=new Map<DroppedEntry,Resource>();
  const documents:ImportedNote[]=[];
  let bytes=0,noteBytes=0,missing=0,linked=0;
  function reserve(size:number){
    bytes+=size;
    if(bytes>MAX_BOARD_ASSET_BYTES)throw new Error(tr("图片和附件合计超过 192 MiB，请减少文件或拆分画板。"));
  }
  for(const entry of notes){
    if(!current())return;
    const note=await entry.read();
    if(note.size>MAX_CARD_TEXT*4)throw new Error(tr("文件超过文档框可容纳的大小"));
    noteBytes+=note.size;
    if(noteBytes>MAX_MANIFEST_BYTES)throw new Error(tr("工程超出单文件容量。"));
    const markdown=normalizeBreaks((await note.text()).replace(/^\uFEFF/,""));
    if(markdown.length>MAX_CARD_TEXT)throw new Error(tr("文件超过文档框可容纳的大小"));
    const paths=cardTargets(markdown),files:Resource[]=[],unresolved:string[]=[];
    if(paths.size>MAX_CARD_MEDIA)throw new Error(tr("文档附件过多"));
    for(const path of paths){
      if(!current())return;
      const target=resolve(path,entry.path);
      if(!target||target===entry){unresolved.push(path);continue;}
      let item=cache.get(target);
      if(!item){
        const file=await target.read();
        reserve(file.size);
        item={path,name:file.name,bytes:new Uint8Array(await file.arrayBuffer())};
        cache.set(target,item);
      }
      files.push({...item,path});
    }
    if(!current())return;
    const attachments=read&&unresolved.length?resources(await read(unresolved)):await siblings(note,unresolved);
    for(const item of attachments){reserve(item.bytes.length);files.push(item);}
    documents.push({markdown,files});
    missing+=paths.size-files.length;linked+=files.length;
  }
  // Only explicitly dropped extras become standalone objects. Never import a whole resource tree.
  const loose:File[]=[];
  for(const entry of entries){
    if(!current())return;
    if(cache.has(entry)||(entry.file?markdownFile(entry.file):markdownPath(entry.path)||entry.path.includes("/")))continue;
    const file=await entry.read();
    if(!external?.(file))reserve(file.size);
    loose.push(file);
  }
  return {documents,loose,missing,linked,name:notes[0].path.split("/").pop()!};
}
export async function fileInsertion(files:File[],taken:Set<string>){
  if(files.length>MAX_CARD_MEDIA)throw new Error(tr("文档附件过多"));
  if(files.reduce((n,f)=>n+f.size,0)>MAX_BOARD_ASSET_BYTES)throw new Error(tr("图片和附件合计超过 192 MiB，请减少文件或拆分画板。"));
  const items:Resource[]=[],lines:string[]=[];
  for(const file of files){
    const name=file.name.replace(/[\x00-\x1f\\/]/g,"_")||"file",idx=name.lastIndexOf(".");
    const stem=idx>0?name.slice(0,idx):name,ext=idx>0?name.slice(idx):".bin";
    let path="media/"+stem+ext,i=1;
    while(taken.has(path))path="media/"+stem+"-"+(++i)+ext;
    taken.add(path);
    const img=file.type.startsWith("image/")||/\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(name);
    const label=name.replace(/[\[\]]/g,"_");
    const url=path.split("/").map(s=>encodeURIComponent(s).replace(/\(/g,"%28").replace(/\)/g,"%29")).join("/");
    lines.push((img?"!":"")+"["+label+"]("+url+")");
    items.push({name,path,bytes:new Uint8Array(await file.arrayBuffer())});
  }
  return {items,source:lines.join("\n")};
}
