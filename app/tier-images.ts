import {allocateId} from "../core/id.ts";
import {MAX_TIER_ITEMS} from "../core/tier-list.ts";
import {MAX_IMAGE_BYTES,MAX_TOTAL_ASSET_BYTES} from "../features/image-assets.ts";
import type {ClipboardFragment} from "../features/clipboard.ts";
import type {Resource} from "../features/card-resources.ts";
import {tr} from "./i18n.ts";

export type TierImage=File|Uint8Array;
export function tierImageIssue(files:readonly TierImage[],existing:number){
  if(files.length+existing>MAX_TIER_ITEMS)return tr("每张榜单最多添加 256 个项目");
  let total=0;
  for(const file of files){
    const size=file instanceof Uint8Array?file.byteLength:file.size;
    if(size>MAX_IMAGE_BYTES)return tr("图片过大：单张最多 8 MiB。");
    total+=size;
  }
  if(total>MAX_TOTAL_ASSET_BYTES)return tr("图片总大小不能超过 48 MiB");
}

export async function readTierImages(files:readonly TierImage[]):Promise<Resource[]>{
  return Promise.all(files.map(async file=>({
    path:allocateId("entry"),name:file instanceof Uint8Array?"image":file.name,
    bytes:file instanceof Uint8Array?file:new Uint8Array(await file.arrayBuffer()),
  })));
}

// Prefer original bytes when copying canvas pictures. Mixed selections still paste as board objects.
export function copiedTierImages(fragment:ClipboardFragment){
  const {document,assets}=fragment;
  if(fragment.topic||document.flowGroups)return;
  const originals=new Map(assets.map(asset=>[asset.meta.id,asset.bytes]));
  const images:Uint8Array[]=[];
  for(const id of document.order){
    const item=document.objects[id];
    if(item.kind!=="image")return;
    const bytes=originals.get(item.assetId);
    if(!bytes)return;
    images.push(bytes);
  }
  return images;
}
