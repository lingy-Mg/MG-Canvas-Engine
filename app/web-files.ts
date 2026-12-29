import {htmlPath,maxWebFiles,webPath} from "../core/web.ts";
import {MAX_TOTAL_ASSET_BYTES} from "../features/image-assets.ts";
import {defaultEntry,webLink,type WebDraft,type WebResource} from "../features/web-component.ts";
import {tr} from "./i18n.ts";

export type DroppedEntry={path:string;read:()=>Promise<File>;file?:File};
type Handle=FileSystemFileHandle|FileSystemDirectoryHandle;
export type WebDrop={files:File[];roots:FileSystemEntry[];link?:string;handles?:Promise<(Handle|null)[]>};
// Capture file references before the drop or paste event returns. Clipboard
// text and rich HTML are separate payloads, never implicit website sources.
export function transferredFiles(data:DataTransfer):WebDrop{
  const files=Array.from(data.files??[]),items=Array.from(data.items??[]).filter(i=>i.kind==="file");
  if(!files.length)for(const item of items){
    const file=item.getAsFile();
    if(file)files.push(file);
  }
  const roots=items.flatMap(i=>i.webkitGetAsEntry?.()??[]);
  // Capture handles in this same event. Legacy directory readers can fail on
  // file:// even when Chrome supplies a readable handle for the dropped folder.
  const handles=roots.some(r=>r.isDirectory)&&items.every(i=>"getAsFileSystemHandle" in i)?
    Promise.all(items.map(i=>(i as DataTransferItem&{getAsFileSystemHandle():Promise<Handle|null>})
      .getAsFileSystemHandle().catch(()=>null))):undefined;
  return {files,roots,handles};
}
export function droppedWebData(data:DataTransfer):WebDrop{
  const link=data.getData("text/uri-list").split(/\r?\n/).find(s=>s&&!s.startsWith("#"))||data.getData("text/plain");
  return {...transferredFiles(data),link:webLink(link)};
}
async function entries(drop:WebDrop,append:boolean){
  const entries:DroppedEntry[]=[];
  function add(path:string,read:DroppedEntry["read"]){
    if(!webPath(path)||entries.length>=maxWebFiles)throw new Error(tr("网页项目路径无效或文件超过 4096 个。"));
    entries.push({path,read});
  }
  async function visit(item:FileSystemEntry,base:string){
    const path=base+item.name;
    if(item.name.startsWith(".")||item.name==="node_modules")return;
    if(item.isFile)add(path,()=>new Promise((ok,no)=>(item as FileSystemFileEntry).file(ok,no)));
    else if(item.isDirectory){
      if(path.length>1024)throw new Error(tr("项目路径过长。"));
      const dir=(item as FileSystemDirectoryEntry).createReader();
      for(;;){
        const batch=await new Promise<FileSystemEntry[]>((ok,no)=>dir.readEntries(ok,no));
        if(!batch.length)break;
        for(const child of batch)await visit(child,path?path+"/":"");
      }
    }
  }
  async function visitHandle(item:Handle,base:string){
    if(item.name.startsWith(".")||item.name==="node_modules")return;
    const path=base+item.name;
    if(item.kind==="file")add(path,()=>item.getFile());
    else{
      if(path.length>1024)throw new Error(tr("项目路径过长。"));
      for await(const child of item.values())await visitHandle(child as Handle,path+"/");
    }
  }
  if(drop.roots.some(f=>f.isDirectory)){
    const handles=await drop.handles;
    if(handles?.length&&handles.every(h=>h!==null)){
      for(const handle of handles)await visitHandle(handle!,"");
    }else for(const item of drop.roots)await visit(item,"");
  }else for(const f of drop.files){
    const name=f.webkitRelativePath||f.name;
    if(name.split("/").some(p=>p.startsWith(".")||p==="node_modules"))continue;
    add(name,async()=>f);
  }
  // The initial folder is the site root. Additional folders keep their own name.
  if(!append&&entries.some(f=>htmlPath(f.path))){
    const root=entries[0].path.split("/")[0]+"/";
    if(entries.every(f=>f.path.startsWith(root)))for(const f of entries)f.path=f.path.slice(root.length);
  }
  return entries;
}

export async function webFiles(drop:WebDrop,append=false){
  return readWebFiles(await entries(drop,append));
}
async function readWebFiles(paths:DroppedEntry[]):Promise<WebResource[]>{
  if(!paths.length)throw new Error(tr("没有可导入的文件。"));
  const result:WebResource[]=[];
  let total=0;
  for(const item of paths){
    const file=await item.read();
    total+=file.size;
    if(total>MAX_TOTAL_ASSET_BYTES)throw new Error(tr("网页文件合计超过画板的 48 MiB 上限。"));
    result.push({path:item.path,bytes:new Uint8Array(await file.arrayBuffer())});
  }
  return result;
}

export async function webFromDrop(drop:WebDrop):Promise<WebDraft|{kind:"files";entries:DroppedEntry[]}|undefined>{
  if(!drop.files.length&&!drop.roots.length)return drop.link?{kind:"url",value:drop.link}:undefined;
  if(!drop.roots.some(e=>e.isDirectory)&&drop.files.length===1&&htmlPath(drop.files[0].name)){
    if(drop.files[0].size>MAX_TOTAL_ASSET_BYTES)throw new Error(tr("网页文件合计超过画板的 48 MiB 上限。"));
    return {kind:"html",path:drop.files[0].name,value:await drop.files[0].text()};
  }
  const paths=await entries(drop,false);
  // Keep the same directory handles and relative paths for Markdown imports.
  if(!paths.some(f=>htmlPath(f.path)))return {kind:"files",entries:paths};
  const files=await readWebFiles(paths);
  return {kind:"project",entry:defaultEntry(files),files};
}
