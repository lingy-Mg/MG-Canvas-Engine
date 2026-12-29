import {FILE_ASSET_MIME,objectAssetIds,type AttachmentObject,type BoardObject} from "../core/document.ts";
import {gridPoint,type Point} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";
import type {Patch} from "../core/history.ts";
import {htmlPath,maxWebFiles,webPath,type WebFile,type WebSource} from "../core/web.ts";
import type {EditorSession} from "../session/editor.ts";
import {MAX_TOTAL_ASSET_BYTES,releaseObjectAssets,type AssetVault} from "./image-assets.ts";

export type WebObject=Extract<AttachmentObject,{assetId:string}>&{web:WebSource};
export const isWeb=(item:BoardObject|undefined):item is WebObject=>item?.kind==="attachment"&&!!item.web;
export const webSize={width:640,height:450};
export type WebResource=WebFile|Readonly<{path:string;bytes:Uint8Array}>;
export type WebDraft={kind:"empty"}|{kind:"url";value:string}|{kind:"html";value:string;path?:string}|
  {kind:"project";entry:string;files:readonly WebResource[]};

export function webLink(value:string){
  const text=value.trim();
  if(!/^https?:\/\/[^/]/i.test(text)||text.length>8192||/[\\\u0000-\u001f]/.test(text)||!URL.canParse(text))return;
  const url=new URL(text);
  if(["tauri.localhost","ipc.localhost","mgweb.localhost"].includes(url.hostname.replace(/\.$/,"")))return;
  if(!url.username&&!url.password&&url.href.length<=8192)return url.href;
}
export function defaultEntry(files:readonly {path:string}[],keep=""){
  const pages=files.map(f=>f.path).filter(htmlPath);
  return [keep,"index.html","index.htm"].find(path=>pages.includes(path))??(pages.length===1?pages[0]:"");
}
export function mergeWebFiles(before:readonly WebResource[],incoming:readonly WebResource[]){
  const paths=new Map(before.map(f=>[f.path,f])),added=new Set<string>(),conflicts:string[]=[];
  for(const f of incoming){
    if(!webPath(f.path)||added.has(f.path))throw new Error("文件路径重复或无效，请保留文件夹结构。");
    if(paths.has(f.path))conflicts.push(f.path);
    added.add(f.path);paths.set(f.path,f);
  }
  if(paths.size>maxWebFiles)throw new Error("网页项目最多包含 4096 个文件。");
  return {files:[...paths.values()],conflicts};
}
export function readWeb(item:WebObject,vault:AssetVault):WebDraft{
  const source=item.web;
  if(source.kind==="project"||source.kind==="empty")return source as WebDraft;
  const bytes=vault.get(item.assetId)?.bytes;
  if(!bytes)throw new Error("未找到网页内容。");
  return {...source,value:new TextDecoder().decode(bytes)};
}

// An archive can reuse a single attachment at many paths. Limit expanded
// data before materializing those paths for the sandbox, including on reopen.
export function checkWebSize(files:readonly WebResource[],vault:AssetVault){
  let bytes=0;
  for(const file of files){
    const meta="assetId" in file?vault.metadata(file.assetId):undefined;
    if("bytes" in file)bytes+=file.bytes.length;
    else if(meta?.mime===FILE_ASSET_MIME)bytes+=meta.byteLength;
    else throw new Error("缺少网页资源 · "+file.path);
    if(bytes>MAX_TOTAL_ASSET_BYTES)throw new Error("网页文件合计超过画板的 48 MiB 上限。");
  }
}

function prepareWeb(draft:WebDraft,vault:AssetVault,store:(bytes:Uint8Array)=>string){
  let web:WebSource,assetId:string,name="Web 组件";
  if(draft.kind==="project"){
    checkWebSize(draft.files,vault);
    const files=mergeWebFiles([],draft.files).files.map(f=>({path:f.path,assetId:"assetId" in f?f.assetId:store(f.bytes)}));
    const entry=files.find(f=>f.path===draft.entry);
    if(draft.entry&&(!entry||!htmlPath(entry.path)))throw new Error("请选择有效的 HTML 入口页。");
    web={kind:"project",entry:draft.entry,files};
    assetId=entry?.assetId??files[0]?.assetId??store(new Uint8Array());
    name=entry?"Web · "+entry.path.split("/").pop()!.slice(0,100).toWellFormed():"Web 项目";
  }else{
    const text=draft.kind==="empty"?"":draft.kind==="url"?webLink(draft.value):draft.value;
    if(text===undefined)throw new Error("请输入完整的 HTTP 或 HTTPS 网址。");
    if(draft.kind==="html"&&!text.trim())throw new Error("请填写 HTML 代码。");
    web=draft.kind==="html"&&draft.path?{kind:"html",path:draft.path}:{kind:draft.kind};
    assetId=store(new TextEncoder().encode(text));
    if(draft.kind==="url")name="Web · "+new URL(text).hostname.slice(0,100);
    if(draft.kind==="html")name="Web · HTML";
  }
  return {web,assetId,name};
}

/** Existing files keep their asset IDs. A change of entry page only updates the object. */
export function commitWeb(editor:EditorSession,vault:AssetVault,draft:WebDraft,target:Point|WebObject,generation:symbol){
  const doc=editor.doc,prior="id" in target?target:undefined;
  if(editor.generation!==generation||editor.busy||prior&&(doc.objects[prior.id]!==prior||editor.isLocked(prior.id)||editor.isHidden(prior.id)))
    throw new Error("画板或组件已变化，请重新选择。");
  const initial=new Set(vault.assetIds()),patches:Patch[]=[],added=new Set<string>();
  function store(bytes:Uint8Array){
    const meta=vault.add({meta:{id:allocateId("asset"),mime:FILE_ASSET_MIME,byteLength:bytes.length},bytes},true);
    if(!doc.assets[meta.id]&&!added.has(meta.id)){
      patches.push({op:"putAsset",value:meta});added.add(meta.id);
    }
    return meta.id;
  }
  try{
    const {web,assetId,name}=prepareWeb(draft,vault,store);
    const next:WebObject={...(prior??{kind:"attachment",at:gridPoint(target as Point),id:allocateId("web"),rotation:0,...webSize}),web,assetId,name};
    if(prior&&prior.assetId===assetId&&JSON.stringify(prior.web)===JSON.stringify(web))return prior;
    patches.push({op:"putObject",value:next});
    if(prior){
      const kept=new Set(objectAssetIds(next));
      for(const p of releaseObjectAssets(doc,new Set([prior.id])))if(p.op==="removeAsset"&&!kept.has(p.id))patches.push(p);
    }
    if(!editor.commitEdit({label:prior?"更新 Web 组件":"添加 Web 组件",patches},generation,[next.id]))
      throw new Error("无法更新 Web 组件。");
    return editor.doc.objects[next.id] as WebObject;
  }finally{
    if(editor.doc===doc)vault.retain(initial);
  }
}
