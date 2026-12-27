import {MAX_CARD_MEDIA} from "../core/card.ts";
import {MAX_TOTAL_ASSET_BYTES} from "../features/image-assets.ts";
import {mediaResolver} from "../features/markdown-media.ts";
import {cardTargets,type Resource} from "../features/card-resources.ts";
import {decodeBase64} from "../platform/project.ts";

type Entry={path:string;read:()=>Promise<File>};
export type Bundle={note:File;path:string;entries:Entry[]};

const supplied=(file:File):Entry=>({path:file.webkitRelativePath||file.name,read:async()=>file});
export async function droppedNote(files:File[],roots:FileSystemEntry[]):Promise<Bundle|undefined>{
  const entries:Entry[]=[],dirs=roots.filter(e=>e.isDirectory);
  const visit=async(entry:FileSystemEntry)=>{
    if(entry.name.startsWith("."))return;
    if(entries.length>=20000)throw new Error("文件夹过大，请仅拖入文档及相关资源");
    if(entry.isFile){
      entries.push({path:entry.fullPath.slice(1),read:()=>new Promise((ok,no)=>(entry as FileSystemFileEntry).file(ok,no))});
    }else{
      const reader=(entry as FileSystemDirectoryEntry).createReader();
      for(;;){
        const batch=await new Promise<FileSystemEntry[]>((ok,no)=>reader.readEntries(ok,no));
        if(!batch.length)break;
        for(const child of batch)await visit(child);
      }
    }
  };
  if(dirs.length){for(const root of roots)await visit(root);}
  else entries.push(...files.map(supplied));
  const notes=entries.filter(e=>/\.(md|markdown)$/i.test(e.path));
  if(notes.length!==1){
    if(dirs.length)throw new Error("请拖入一份 Markdown 文档与它的附件文件夹");
    return;
  }
  const note=notes[0];
  return {note:await note.read(),path:note.path,entries};
}
export type ReadMarkdownFiles=(paths:string[])=>Promise<[string,string][]>;
const resources=(files:[string,string][])=>files.map(([path,data])=>({
  path,name:path.split("/").pop()!,bytes:decodeBase64(data,MAX_TOTAL_ASSET_BYTES),
}));
type Bridge={postMessageWithAdditionalObjects?:(data:string,files:File[])=>void};
function siblings(file:File,paths:string[]):Promise<Resource[]>{
  const host=(window as Window&{chrome?:{webview?:Bridge}}).chrome?.webview;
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
export async function noteResources(text:string,note:File,bundle?:Bundle,read?:ReadMarkdownFiles){
  const paths=[...cardTargets(text)],files:Resource[]=[],missing:string[]=[];
  if(paths.length>MAX_CARD_MEDIA)throw new Error("文档附件过多");
  const resolve=bundle&&mediaResolver(bundle.entries,bundle.path);
  const cache=new Map<Entry,Uint8Array>();
  let bytes=0;
  for(const path of paths){
    const entry=resolve?.(path);
    if(!entry||entry.path===bundle?.path){missing.push(path);continue;}
    const file=await entry.read();
    if(!cache.has(entry)){
      bytes+=file.size;
      if(bytes>MAX_TOTAL_ASSET_BYTES)throw new Error("文档附件超过 48 MiB");
      cache.set(entry,new Uint8Array(await file.arrayBuffer()));
    }
    files.push({path,name:file.name,bytes:cache.get(entry)!});
  }
  if(missing.length)files.push(...(read?resources(await read(missing)):await siblings(note,missing)));
  return {files,missing:paths.length-files.length};
}
export async function fileInsertion(files:File[],taken:Set<string>){
  if(files.length>MAX_CARD_MEDIA||files.reduce((n,f)=>n+f.size,0)>MAX_TOTAL_ASSET_BYTES)throw new Error("文档附件过多或超过 48 MiB");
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
