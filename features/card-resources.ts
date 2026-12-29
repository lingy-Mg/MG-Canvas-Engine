import {allocateId} from "../core/id.ts";
import {MAX_CARD_MEDIA,type CardMedia} from "../core/card.ts";
import {FILE_ASSET_MIME,isImageAsset,validAttachmentName,type CardObject,type BoardAsset} from "../core/document.ts";
import type {Patch} from "../core/history.ts";
import type {EditorSession} from "../session/editor.ts";
import {cardBlocks,fittedCard} from "./card-content.ts";
import {tierImages,type TierCard} from "./tier-list.ts";
import {mediaRefs} from "./markdown-media.ts";
import {AssetCapacityError,releaseObjectAssets,type AssetVault} from "./image-assets.ts";

export type Resource={path:string;name:string;bytes:Uint8Array};
export function cardTargets(text:string){
  if(!text.includes("["))return new Set<string>();
  return new Set(mediaRefs(text,cardBlocks(text)).map(r=>r.path));
}
export function bindResources(card:CardObject,files:readonly Resource[],vault:AssetVault){
  const media=[...card.content.media??[]];
  const needed=cardTargets(card.label);
  for(const {path,name,bytes} of files){
    if(!needed.has(path)||media.some(m=>m.path===path))continue;
    if(media.length>=MAX_CARD_MEDIA)throw new Error("文档附件过多");
    const id=allocateId("asset");
    let meta:BoardAsset={id,mime:FILE_ASSET_MIME,byteLength:bytes.length};
    if(/\.(png|jpe?g|svg|bmp|gif|webp|avifs?)$/i.test(name)){
      try{
        const h=vault.inspectImage(bytes);
        meta={id,mime:h.mime,pixelWidth:h.width,pixelHeight:h.height};
      }catch(error){
        if(error instanceof AssetCapacityError)throw error;
        // Unsupported images remain downloadable originals.
      }
    }
    const asset=vault.add({meta,bytes},true);
    media.push({path,name,assetId:asset.id,...(isImageAsset(asset)?{width:asset.pixelWidth,height:asset.pixelHeight}:{})});
  }
  return media.length?fittedCard({...card,content:{...card.content,media}}):card;
}
export function cardPatches(editor:EditorSession,card:CardObject,vault:AssetVault){
  const patches:Patch[]=[];
  const before=editor.doc.objects[card.id];
  if(!card.content.media&&!(before?.kind==="shape"&&before.content?.media))return [{op:"putObject",value:card}] as Patch[];
  const needed=card.content.ranking?tierImages(card.content.ranking):cardTargets(card.label),used=new Set<string>(),media:CardMedia[]=[];
  for(const m of card.content.media??[]){
    if(!needed.has(m.path))continue;
    if(!used.has(m.assetId)&&!Object.hasOwn(editor.doc.assets,m.assetId)){
      const value=vault.metadata(m.assetId);
      if(!value)throw new Error("缺少文档资源");
      patches.push({op:"putAsset",value});
    }
    used.add(m.assetId);media.push(m);
  }
  const content={...card.content};
  if(media.length)content.media=media;else delete content.media;
  patches.push({op:"putObject",value:{...card,content}});
  for(const p of releaseObjectAssets(editor.doc,new Set([card.id])))if(p.op==="removeAsset"&&!used.has(p.id))patches.push(p);
  return patches;
}
export function commitResources(editor:EditorSession,vault:AssetVault,card:CardObject,files:readonly Resource[],generation:symbol){
  if(editor.busy||editor.generation!==generation)return false;
  const before=editor.doc,initial=new Set(vault.assetIds());
  try{
    const next=files.length?bindResources(card,files,vault):card;
    return editor.commitEdit({label:before.objects[next.id]?"插入文档附件":"导入 Markdown 文档",
      patches:cardPatches(editor,next,vault)},generation,[next.id]);
  }finally{if(before===editor.doc)vault.retain(initial);}
}

export function commitTierList(editor:EditorSession,vault:AssetVault,original:TierCard,card:TierCard,files:readonly Resource[],label:string){
  const before=editor.doc;
  if(editor.busy||editor.readOnly||before.objects[card.id]!==original||editor.isLocked(card.id)||
    editor.isHidden(card.id)||!editor.isInEditingScope(card.id)||editor.groupAt(card.id))return false;
  const initial=files.length?new Set(vault.assetIds()):undefined;
  try{
    const media=[...card.content.media??[]];
    for(const {path,name,bytes} of files){
      const {width,height,mime}=vault.inspectImage(bytes);
      const meta={id:allocateId("asset"),mime,pixelWidth:width,pixelHeight:height};
      const asset=vault.add({meta,bytes},true);
      media.push({path,assetId:asset.id,name:validAttachmentName(name)?name:"image",width,height});
    }
    const next=files.length?{...card,content:{...card.content,media}}:card;
    return editor.commitEdit({label,patches:cardPatches(editor,next,vault)},editor.generation,[card.id]);
  }finally{if(initial&&before===editor.doc)vault.retain(initial);}
}
