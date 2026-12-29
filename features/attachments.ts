import {FILE_ASSET_MIME,MAX_ATTACHMENT_NAME,isImageAsset,validAttachmentName} from "../core/document.ts";
import type {AttachmentObject,BoardAsset,Id,ImageAsset} from "../core/document.ts";
import {gridPoint} from "../core/geometry.ts";
import type {Point} from "../core/geometry.ts";
import type {Patch} from "../core/history.ts";
import {allocateId} from "../core/id.ts";
import type {EditorSession} from "../session/editor.ts";
import type {AssetVault} from "./image-assets.ts";
import {newStandaloneImage} from "./standalone.ts";
import type {ImagePlacementSize} from "./standalone.ts";
import {fileFrame} from "./file-preview.ts";
import {newCard} from "./card-content.ts";
import {bindResources,type Resource} from "./card-resources.ts";

export type ImportedFile=Readonly<{name:string;bytes:Uint8Array;image?:Omit<ImageAsset,"id">}>;
export type ImportedReference=Readonly<{name:string;reference:import("../core/attachment-reference.ts").AttachmentReference;size:number}>;
export type ImportedNote=Readonly<{markdown:string;files:readonly Resource[]}>;

function basename(name:string):string{
  const base=(name.split(/[\\/]/).pop()??"").replace(/[\u0000-\u001f\u007f]/g,"_").trim();
  if(base.length<=MAX_ATTACHMENT_NAME)return validAttachmentName(base)?base:"附件";
  const dot=base.lastIndexOf("."),extension=dot>0&&base.length-dot<=24?base.slice(dot):"";
  return base.slice(0,MAX_ATTACHMENT_NAME-extension.length).toWellFormed()+extension;
}

export function commitCanvasFiles(editor:EditorSession,vault:AssetVault,files:readonly (ImportedFile|ImportedNote|ImportedReference)[],at:Point,expected:symbol,imageSize?:ImagePlacementSize):boolean{
  if(!files.length||editor.busy||editor.generation!==expected)return false;
  const before=editor.doc,assets=new Set(Object.keys(before.assets)),initial=new Set(vault.assetIds());
  const patches:Patch[]=[],ids:Id[]=[];
  let y=at.y;
  function include(asset:BoardAsset){
    if(!assets.has(asset.id)){assets.add(asset.id);patches.push({op:"putAsset",value:asset});}
  }
  try{
    for(const file of files){
      const position=gridPoint({x:at.x,y});
      if("markdown" in file){
        const card=newCard("markdown",position,file.markdown);
        const value=file.files.length?bindResources(card,file.files,vault):card;
        for(const media of value.content.media??[])include(vault.metadata(media.assetId)!);
        ids.push(value.id);patches.push({op:"putObject",value});
        y=value.at.y+value.height+12;
        continue;
      }
      if("reference" in file){
        const name=basename(file.name);
        const value:AttachmentObject={...fileFrame(name,file.size),kind:"attachment",id:allocateId("attachment"),at:position,name,reference:file.reference};
        ids.push(value.id);patches.push({op:"putObject",value});y+=value.height+12;
        continue;
      }
      const {name,bytes,image}=file;
      const id=allocateId("asset");
      const meta:BoardAsset=image?{...image,id}:{id,mime:FILE_ASSET_MIME,byteLength:bytes.length};
      const asset=vault.add({meta,bytes},true);
      const filename=basename(name);
      const value=isImageAsset(asset)?newStandaloneImage(asset,position,imageSize):{
        ...fileFrame(filename,bytes.length),kind:"attachment",id:allocateId("attachment"),at:position,assetId:asset.id,name:filename,
      } satisfies AttachmentObject;
      include(asset);
      ids.push(value.id);patches.push({op:"putObject",value});y+=value.height+12;
    }
    return editor.commitEdit({label:files.some(f=>"markdown" in f)?"导入 Markdown 文档":"粘贴文件",patches},expected,ids);
  }finally{if(editor.doc===before)vault.retain(initial);}
}

export function attachmentSizeLabel(bytes:number):string{
  if(bytes<1024)return bytes+" B";
  if(bytes<1024*1024)return (bytes/1024).toFixed(1)+" KiB";
  return (bytes/(1024*1024)).toFixed(1)+" MiB";
}
