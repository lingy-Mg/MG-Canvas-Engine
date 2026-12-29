import {allocateId} from "../core/id.ts";
import {mapWebFiles} from "../core/web.ts";
import {assertDocument,isId,objectAssetId,type BoardAsset,type BoardDocument,type ComponentDefinition} from "../core/document.ts";
import type {Patch} from "../core/history.ts";
import {componentName} from "../core/script-library.ts";
import {clipboardLibrary,localizeClipboard,remapTopicImages} from "./clipboard.ts";
import {assertAsset,AssetVault,type AssetPayload,MAX_TOTAL_ASSET_BYTES,sameAssetMetadata} from "./image-assets.ts";

/** No paths to other projects, no implicit dependency on an installed library.
 * Preserve program references inside the selection but never import another
 * board's global variables or run anything when opening the catalogue. */
export type PortableComponent=Readonly<{version:1;definition:ComponentDefinition;assets:readonly AssetPayload[]}>;

function validatePackage(value:PortableComponent){
  if(!value||value.version!==1||value.definition?.kind!=="fragment"||!value.definition.members||!Array.isArray(value.assets))
    throw new Error("本机组件格式不正确");
  const {members}=value.definition;
  if(Object.values(members.objects).some(o=>o.kind==="attachment"&&o.reference))throw new Error("保存为组件前请将外部引用转为附加。");
  // Validate as a definition, including nested-fragment and resource limits.
  assertDocument({id:"library",schemaVersion:1,theme:"paper",objects:{},order:[],assets:members.assets,
    componentDefinitions:{entry:value.definition}});
  let total=0;
  const keys=new Set<string>();
  for(const {meta,bytes} of value.assets){
    if(!meta||!isId(meta.id)||!Object.hasOwn(members.assets,meta.id)||keys.has(meta.id)||
       !sameAssetMetadata(members.assets[meta.id],meta)||!(bytes instanceof Uint8Array))
      throw new Error("本机组件资源不匹配");
    keys.add(meta.id);
    assertAsset(meta,bytes);
    if((total+=bytes.byteLength)>MAX_TOTAL_ASSET_BYTES)throw new Error("组件资源总量超限");
  }
  if(keys.size!==Object.keys(members.assets).length)throw new Error("本机组件资源缺失");
}

export function portableComponent(doc:BoardDocument,def:ComponentDefinition,vault:AssetVault):PortableComponent{
  const source=clipboardLibrary(doc,def.members);
  const {scriptLibrary:_,...members}=localizeClipboard({...source,scriptLibrary:undefined},source);
  // Device-wide records must remain independent even if two files happen to
  // have the same board ID. Treat all references outside the snapshot as lost.
  if(members.automation){
    const {origin,...snapshot}=members.automation;
    members.automation=snapshot;
  }
  const owner=members.objects[def.owner];
  if(def.labels&&owner.interaction){
    members.objects={...members.objects,[owner.id]:{...owner,interaction:{...owner.interaction,parameterLabels:def.labels}}};
  }
  const assets=Object.keys(members.assets).map(id=>{
    const payload=vault.get(id);
    if(!payload)throw new Error("待保存组件的原始资源不存在 · "+id);
    return payload;
  });
  const result:PortableComponent={version:1,definition:{kind:"fragment",owner:def.owner,members},assets};
  validatePackage(result);
  return result;
}

/** Stage new bytes only until the caller commits the single edit. The original
 * IDs can already be in use by unrelated attachments on the destination board.
 * Reusing identical payloads also preserves resources pinned by undo history. */
export function stageComponent(doc:BoardDocument,name:string,value:PortableComponent,vault:AssetVault,
                               commit:(definition:ComponentDefinition,resources:Patch[])=>boolean,
                               current:()=>BoardDocument){
  if(!componentName(name))throw new Error("请填写 1 到 48 字的组件名");
  validatePackage(value);
  const {members}=value.definition,existing=new Set(vault.assetIds()),assets:Record<string,BoardAsset>={};
  const mapping=new Map<string,string>(),resources:Patch[]=[];
  try{
    for(const payload of value.assets){
      let id:string;
      do{id=allocateId("asset");}
      while(vault.metadata(id)||doc.objects[id]||doc.flowGroups?.members[id]||members.objects[id]||members.flowGroups?.members[id]);
      const asset=vault.add({meta:{...payload.meta,id},bytes:payload.bytes},true);
      if(!doc.assets[asset.id]&&!assets[asset.id])resources.push({op:"putAsset",value:asset});
      assets[asset.id]=asset;
      mapping.set(payload.meta.id,asset.id);
    }
    const objects={...members.objects};
    for(const id of members.order){
      const item=objects[id],assetId=objectAssetId(item);
      if(item.kind==="mindmap")objects[id]=remapTopicImages(item,mapping);
      if(item.kind==="shape"&&item.content?.media)
        objects[id]={...item,content:{...item.content,media:item.content.media.map(m=>({...m,assetId:mapping.get(m.assetId)!}))}};
      if(assetId&&(item.kind==="shape"||item.kind==="image"||item.kind==="attachment"&&item.assetId!==undefined))
        objects[id]={...item,assetId:mapping.get(assetId)!,...(item.kind==="attachment"&&item.web?{web:mapWebFiles(item.web,mapping)}:{})};
    }
    const next={...value.definition,members:{...members,objects,assets}};
    return commit(next,resources);
  }finally{
    if(current()===doc)vault.retain(existing);
  }
}
