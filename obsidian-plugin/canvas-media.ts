import {isImageAsset,type BoardObject} from "../core/document.ts";
import {MAX_TOTAL_ASSET_BYTES,type AssetPayload} from "../features/image-assets.ts";
import {bindMedia} from "../features/markdown-media.ts";
import {cardBlocks} from "../features/card-content.ts";
import {fileReference} from "./canvas-references.ts";

type CopyFile={path:string;data:ArrayBuffer};
export type CanvasBundle={json:string;media:CopyFile[]};
export type MediaPath=(id:string,name?:string)=>string;

// Images have passed the project reader's header and dimension checks.
// Never use a supplied filename, local reference or asset ID as a save path.
function extension({meta,bytes}:AssetPayload,name?:string){
  if(isImageAsset(meta)){
    if(meta.mime==="image/svg+xml")throw new Error("暂不将 SVG 写入库，请先转换为位图。");
    return meta.mime==="image/jpeg"?"jpg":meta.mime.slice(6);
  }
  const decode=(slice:Uint8Array)=>new TextDecoder().decode(slice);
  if(name&&/\.pdf$/i.test(name)&&/^%PDF-\d\.\d/.test(decode(bytes.subarray(0,8)))&&
      /%%EOF\s*$/.test(decode(bytes.subarray(-1024))))return "pdf";
  throw new Error("仅能另存内嵌位图和 PDF，请检查附件类型或内容。");
}

export function planMedia(assets:readonly AssetPayload[],prefix?:string){
  if(!prefix&&assets.length)throw new Error("含内嵌资源的画板需在插件内另存附件。");
  if(assets.length>256||assets.reduce((n,a)=>n+a.bytes.byteLength,0)>MAX_TOTAL_ASSET_BYTES)
    throw new Error("转换最多另存 256 个资源，合计不超过 48 MiB。");
  const byId=new Map(assets.map(a=>[a.meta.id,a])),files=new Map<string,CopyFile>();
  const path:MediaPath=(id,name)=>{
    const asset=byId.get(id);
    if(!asset||!prefix)throw new Error("未找到画板引用的附件。");
    const ext=extension(asset,name),existing=files.get(id);
    if(existing)return existing.path;
    const path=fileReference(prefix+(files.size+1)+"."+ext);
    // Transfer only the exact referenced bytes, never an enclosing archive.
    files.set(id,{path,data:asset.bytes.slice().buffer});
    return path;
  };
  return {path,finish(){
    if(files.size!==byId.size)throw new Error("有未关联的内嵌资源，已停止导出。");
    return [...files.values()];
  }};
}

export function documentMedia(item:Extract<BoardObject,{kind:"shape"}>,path:MediaPath){
  const {label,content}=item;
  if(!content?.media||content.kind!=="markdown")return label;
  const refs=bindMedia(label,cardBlocks(label),content.media);
  if(new Set(refs.map(r=>r.path)).size!==content.media.length)
    throw new Error("部分文档附件没有对应的 Markdown 引用，已停止导出。");
  let result="",end=0;
  for(const ref of refs){
    const target=path(ref.media.assetId,ref.media.name),original=label.slice(ref.from,ref.to);
    const size=ref.width?"|"+ref.width+(ref.height?"x"+ref.height:""):"";
    const alias=/^!?\[\[[^|\]]+\|([^\]]+)\]\]$/u.exec(original)?.[1]??
      /^!?\[([^\[\]]+)\]/u.exec(original)?.[1];
    const subpath=/^!?\[\[[^#\]|]+(#[^\]|]+)[|\]]/u.exec(original)?.[1]??"";
    result+=label.slice(end,ref.from)+(ref.embed?"!":"")+"[["+target+subpath+
      (size|| (alias?"|"+alias:""))+"]]";
    end=ref.to;
  }
  return result+label.slice(end);
}
