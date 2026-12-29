import {FILE_ASSET_MIME,MAX_ATTACHMENT_NAME,readDocument,contentVersion,organization,validAttachmentName,type AttachmentObject,type BoardDocument,type BoardObject} from "../core/document.ts";
import {absoluteSource,referenceTo,type AttachmentReference} from "../core/attachment-reference.ts";
import {allocateId} from "../core/id.ts";
import {AssetCapacityError,AssetVault,releaseObjectAssets} from "./image-assets.ts";

export function attachments(doc:BoardDocument){
  return Object.values(doc.objects).filter((o):o is AttachmentObject=>o.kind==="attachment"&&!o.web);
}
export const hasReferences=(doc:BoardDocument)=>doc.schemaVersion===16;
export function linkedFile(item:AttachmentObject,reference:AttachmentReference,name=item.name):AttachmentObject{
  const {assetId,web,...rest}=item;
  return {...rest,name,reference};
}
export function embeddedFile(item:AttachmentObject,assetId:string):AttachmentObject{
  const {reference,...rest}=item;
  return {...rest,assetId};
}
export function includeFile(vault:AssetVault,bytes:Uint8Array){
  return vault.add({meta:{id:allocateId("asset"),mime:FILE_ASSET_MIME,byteLength:bytes.length},bytes},true);
}

/** Rebase a serialization snapshot only. Undo frames continue to use the original session base. */
export function rebaseReferences(doc:BoardDocument,base?:string,target?:string|null){
  if(target===undefined||!hasReferences(doc))return doc;
  let objects:Record<string,BoardObject>|undefined;
  for(const item of attachments(doc)){
    if(!item.reference)continue;
    const path=absoluteSource(item.reference,base);
    if(!path)continue;
    const next=referenceTo(path,target??undefined);
    if(next.path!==item.reference.path)(objects??={...doc.objects})[item.id]=linkedFile(item,next);
  }
  return objects?readDocument({...doc,objects}):doc;
}

export function safeFilename(name:string){
  const clean=name.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,"_").trim().replace(/[. ]+$/g,"");
  return /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(clean)?"_"+clean:clean||"附件";
}
export function uniqueFilename(input:string,used:Set<string>){
  const name=safeFilename(input),dot=name.lastIndexOf("."),ext=dot>0&&name.length-dot<=32?name.slice(dot):"";
  const stem=name.slice(0,name.length-ext.length);
  for(let n=1;;n++){
    const suffix=(n===1?"":" ("+n+")")+ext;
    let part=stem.slice(0,MAX_ATTACHMENT_NAME-suffix.length).toWellFormed();
    while(new TextEncoder().encode(part+suffix).length>255)part=part.slice(0,-1).toWellFormed();
    const candidate=part+suffix,key=candidate.normalize("NFC").toLowerCase();
    if(!used.has(key)&&validAttachmentName(candidate)){used.add(key);return candidate;}
  }
}

export type AttachmentOutput={mode:"embed"}|{mode:"link";pack:boolean};
export type Companion={name:string;item:AttachmentObject};
export function sourceKey(item:AttachmentObject,base?:string){
  return item.reference?"ref:"+(absoluteSource(item.reference,base)??item.reference.path):"asset:"+item.assetId+":"+item.name;
}
/** Detached snapshot. Companion bytes stay on disk until the host stages them. */
export async function planAttachments(doc:BoardDocument,vault:AssetVault,option:AttachmentOutput,
  read:(file:AttachmentObject)=>Promise<Uint8Array>,boardName:string,base?:string,target?:string){
  const items=attachments(doc),objects={...doc.objects},assets={...doc.assets};
  const used=new Set([boardName.normalize("NFC").toLowerCase()]);
  const files=new Map<string,Companion>(),embedded=new Map<string,string>();
  const output=vault.forkForPlan();
  output.retain(new Set(Object.keys(assets)));
  if(option.mode==="link"){
    // Reserve even missing links. An extracted file must not silently become
    // the source of an unrelated frame with the same name.
    if(!option.pack)for(const item of items){
      if(!item.reference)continue;
      const path=absoluteSource(item.reference,base);
      const next=path?referenceTo(path,target):item.reference;
      if(next.kind==="relative")used.add(next.path.slice(2).split("/")[0].normalize("NFC").toLowerCase());
      if(path)objects[item.id]=linkedFile(item,next);
    }
    for(const patch of releaseObjectAssets(doc,new Set(items.map(f=>f.id))))
      if(patch.op==="removeAsset")delete assets[patch.id];
    for(const item of items){
      if(item.reference&&!option.pack)continue;
      const key=sourceKey(item,base);
      if(!files.has(key))files.set(key,{item,name:uniqueFilename(item.name,used)});
      const name=files.get(key)!.name;
      objects[item.id]=linkedFile(item,{kind:"relative",path:"./"+name});
    }
    output.retain(new Set(Object.keys(assets)));
  }else{
    for(const item of items){
      if(!item.reference)continue;
      const key=sourceKey(item,base);
      if(!embedded.has(key)){
        try{
          const meta=includeFile(output,await read(item));
          assets[meta.id]=meta;
          embedded.set(key,meta.id);
        }catch(error){
          if(error instanceof AssetCapacityError)throw error;
          throw new Error(item.name+" · "+(error instanceof Error?error.message:String(error)));
        }
      }
      objects[item.id]=embeddedFile(item,embedded.get(key)!);
    }
  }
  const {flowGroups,layerLocks,...rest}=doc;
  const layout=organization(contentVersion(Object.values(objects)),objects,flowGroups?.members,layerLocks?.ids);
  return {doc:readDocument({...rest,...layout,objects,assets}),vault:output,files:[...files.values()]};
}
