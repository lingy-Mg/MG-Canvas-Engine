import { assertDocument, contentVersion, freezeData, objectAssetIds, organization } from "../core/document.ts";
import {pruneLinks,setMembers} from "../core/task-links.ts";
import {mapWebFiles} from "../core/web.ts";
import {remapPredecessors} from "./topic-task.ts";
import {remapMindSummaries,validSplitSummaries,type SplitSummary} from "./mindmap-summary.ts";
import {flowGroupOf,groupUnit,selectionGroupOf} from "../core/flow-groups.ts";
import {withWireframeContents} from "./wireframe-content.ts";
import {mapReferences} from "../core/interactions.ts";
import type {Reference} from "../core/interactions.ts";
import {libraryReferences,moduleLinks,resolveAppSource} from "./interaction-linker.ts";
import {portableAutomation,copyAutomation,initializeCopy} from "./automation-copy.ts";
import {scopeContents} from "./automation-scopes.ts";
import {app,appMembers,independentInteraction} from "./app-members.ts";
import {getMap,planTopicPaste,selectedTopicTrees,withoutSelectedTopics} from "./mindmap.ts";
import type {TopicRef} from "./mindmap.ts";
import {detachEndpoints,removedEndpointPatches} from "./flow-ports.ts";
import type { Anchor, BoardAsset, BoardDocument, BoardObject, Endpoint, Id, MindMap, Topic } from "../core/document.ts";
import type { Point } from "../core/geometry.ts";
import { gridPoint } from "../core/geometry.ts";
import type { Patch } from "../core/history.ts";
import { allocateId } from "../core/id.ts";
import { decodeProject, encodeProject, MAX_PROJECT_CHARS } from "../platform/project.ts";
import type { ProjectPackage } from "../platform/project.ts";
import { buildScene, groupBounds } from "../scene/board.ts";
import type { EditorSession } from "../session/editor.ts";
import {movePatches} from "../session/transform.ts";
import type {ObjectCopies} from "../session/transform.ts";
import { AssetVault, assertAsset, MAX_TOTAL_ASSET_BYTES, releaseObjectAssets,sameAssetMetadata } from "./image-assets.ts";
import type { AssetPayload } from "./image-assets.ts";

// Frozen readers recognize this prefix and can reject the v5 document explicitly.
const CLIP_HEADER="MG-CANVAS-CLIPBOARD/1";
const TOPIC_CLIP_HEADER="MG-CANVAS-CLIPBOARD/TOPIC/1";
const TOPIC_RANGE_CLIP_HEADER="MG-CANVAS-CLIPBOARD/TOPICS/1";
const TOPIC_SUMMARY_CLIP_HEADER="MG-CANVAS-CLIPBOARD/TOPICS/2";
export const isCanvasClipboardText=(text:string):boolean=>text.startsWith("MG-CANVAS-CLIPBOARD/");
const nudge={x:18,y:18};
const shift=(p:Point,d:Point):Point=>({x:p.x+d.x,y:p.y+d.y});
export type ClipboardFragment=ProjectPackage&Readonly<{topic?:true;splitSummaries?:readonly SplitSummary[]}>;
export type PastePosition=Readonly<{anchor?:Point;delta?:Point;expected?:symbol}>;

function checkedAssets(fragment:ClipboardFragment):Map<Id,AssetPayload>{
  assertDocument(fragment.document);
  const byId=new Map<Id,AssetPayload>();
  let bytes=0;
  for(const payload of fragment.assets){
    const id=payload.meta.id,expected=Object.hasOwn(fragment.document.assets,id)?fragment.document.assets[id]:undefined;
    if(byId.has(id)||!expected||!sameAssetMetadata(expected,payload.meta))throw new Error("剪贴板中的资源清单不一致。");
    if(!(payload.bytes instanceof Uint8Array))throw new Error("剪贴板图片数据无效。");
    assertAsset(payload.meta,payload.bytes);bytes+=payload.bytes.length;
    if(bytes>MAX_TOTAL_ASSET_BYTES)throw new Error("剪贴板图片总容量过大。");
    byId.set(id,payload);
  }
  if(byId.size!==Object.keys(fragment.document.assets).length)throw new Error("剪贴板图片数据缺失。");
  return byId;
}

/** Both in-board duplication and the portable clipboard use this selection in paint order. */
function rewire(item:BoardObject,remap:(r:Reference)=>Reference):BoardObject{
  if(item.kind==="mindmap"){
    let topics:Record<Id,Topic>|undefined;
    for(const t of Object.values(item.topics)){
      if(!t.work?.after)continue;
      const after=remap(t.work.after);
      if(after!==t.work.after)(topics??={...item.topics})[t.id]={...t,work:{...t.work,after}};
    }
    if(topics)item={...item,topics};
  }
  if(!item.interaction)return item;
  const interaction=mapReferences(item.interaction,remap);
  return interaction===item.interaction?item:{...item,interaction};
}
export function selectionDocument(doc:BoardDocument,selected:readonly Id[],hidden?:ReadonlySet<Id>,ranges?:ReadonlyMap<Id,ReadonlySet<Id>>,split?:SplitSummary[]):BoardDocument|undefined{
  selected=withWireframeContents(doc,selected,hidden);
  const ids=new Set(hidden?.size?selected.filter(id=>!hidden.has(id)):selected),members:Record<Id,readonly Id[]>=Object.create(null);
  if(doc.flowGroups){
    const rows=doc.flowGroups.members,complete=new Map<Id,boolean>();
    const include=(group:Id):boolean=>{
      if(complete.has(group))return complete.get(group)!;
      const all=rows[group].every(id=>Object.hasOwn(rows,id)?include(id):ids.has(id)&&!ranges?.has(id))&&
        (!hidden?.size||groupUnit(doc,group).every(id=>!hidden.has(id)));
      if(all){
        members[group]=rows[group];
        for(const child of groupUnit(doc,group))ids.add(child);
      }
      complete.set(group,all);return all;
    };
    for(const group of Object.keys(rows))include(group);
  }
  const order:Id[]=[];
  const objects:Record<Id,BoardObject>=Object.create(null);
  const assets:Record<Id,BoardAsset>=Object.create(null);
  const copiedTopics=new Map<Id,Map<Id,Id>>();
  for(const id of doc.order){
    if(!ids.has(id))continue;
    const item=doc.objects[id];
    const range=ranges?.get(id);
    if(item.kind==="mindmap"&&range&&range.size<Object.keys(item.topics).length){
      const owners=new Map<Id,Id>();
      copiedTopics.set(id,owners);
      for(const tree of selectedTopicTrees(item,id=>range.has(id),split)){
        order.push(tree.id);objects[tree.id]=tree;
        for(const asset of objectAssetIds(tree))assets[asset]=doc.assets[asset];
        for(const topicId of Object.keys(tree.topics))owners.set(topicId,tree.id);
      }
      continue;
    }
    order.push(id);
    objects[id]=item;
    for(const asset of objectAssetIds(item))assets[asset]=doc.assets[asset];
  }
  if(!order.length)return;
  const owner=(end:Anchor):Id|undefined=>{
    const partial=copiedTopics.get(end.objectId);
    if(partial&&end.topicId!==undefined)return partial.get(end.topicId);
    if(objects[end.objectId])return end.objectId;
  };
  const remap=(end:Endpoint):Endpoint=>{
    if(end.kind==="free")return end;
    const objectId=owner(end)!;
    return end.objectId===objectId?end:{...end,objectId};
  };
  for(const id of order){
    const item=objects[id];
    if(item.kind==="path"&&item.wireframe){
      const {wireframe,...path}=item;
      const contents=wireframe.contents.filter(key=>Object.hasOwn(objects,key));
      const group=flowGroupOf(doc,id);
      objects[id]=group&&members[group]?{...path,wireframe:{...wireframe,contents}}:path;
    }
    if(item.kind!=="connector")continue;
    const next=detachEndpoints(doc,item,end=>!owner(end)),from=remap(next.from),to=remap(next.to);
    objects[id]=from===next.from&&to===next.to?next:{...next,from,to};
  }
  if(doc.schemaVersion>=9)for(const id of order){
    const item=objects[id];
    objects[id]=rewire(item,r=>{
      if(r.lost)return r;
      const host=r.topicId&&copiedTopics.has(r.id)?copiedTopics.get(r.id)!.get(r.topicId):r.id;
      if(!host||!objects[host])return {...r,lost:true};
      return host===r.id?r:{...r,id:host};
    });
  }
  if(doc.schemaVersion>=13)pruneLinks(objects);
  const baseVersion=contentVersion(Object.values(objects));
  return portableAutomation(doc,{
    ...organization(baseVersion,objects,members),id:"clipboard-fragment",theme:doc.theme,order,objects,assets,
  });
}
/** Resolve legacy links before the fragment loses access to source buttons.
 * All local data members are present in full, so their IDs are still valid. */
function independentApps(doc:BoardDocument,fragment:BoardDocument,available:(id:Id)=>boolean){
  let objects:Record<Id,BoardObject>|undefined;
  for(const id of fragment.order){
    const item=fragment.objects[id];
    if(!app(item.interaction))continue;
    const interaction=independentInteraction(doc,id,available);
    if(interaction!==doc.objects[id].interaction)(objects??={...fragment.objects})[id]={...item,interaction};
  }
  return objects?{...fragment,objects}:fragment;
}

/** Ctrl+C, Ctrl+D and drag-copy share one expansion rule. Explicit package
 * creation still uses selectionDocument directly and chooses its own linkage. */
function copyDocument(doc:BoardDocument,selected:readonly Id[],hidden?:ReadonlySet<Id>,ranges?:ReadonlyMap<Id,ReadonlySet<Id>>,split?:SplitSummary[]){
  const available=(id:Id)=>Object.hasOwn(doc.objects,id)&&!hidden?.has(id);
  const members=new Set<Id>();
  for(const id of selected){
    if(doc.objects[id]?.kind==="section"&&available(id)&&doc.automation?.nodes){
      const contents=scopeContents(doc,id);
      if(doc.automation.nodes[id]||contents.some(key=>doc.automation!.nodes![key]||
        doc.automation!.nodes![selectionGroupOf(doc,key)??""])){
        if(contents.some(key=>!available(key)))throw new Error("区域内有隐藏的程序成员，无法完整复制");
        for(const key of contents)members.add(key);
      }
    }
    if(members.has(id)||!available(id)||!app(doc.objects[id].interaction))continue;
    for(const key of appMembers(doc,id,available)){
      const range=ranges?.get(key),item=doc.objects[key];
      if(range&&item.kind==="mindmap"&&range.size<Object.keys(item.topics).length)
        throw new Error("应用引用了部分选中的脑图，请选中整张脑图或只复制应用");
      members.add(key);
    }
  }
  if(!members.size)return selectionDocument(doc,selected,hidden,ranges,split);
  const fragment=selectionDocument(doc,[...selected,...members],hidden,ranges,split);
  return fragment&&independentApps(doc,fragment,available);
}

/** Carry only the referenced sources. A normal paste into a different board
 * must not install code or silently pick up another module with the same name. */
export function clipboardLibrary(doc:BoardDocument,fragment:BoardDocument){
  const names=new Set<string>(),scriptLibrary:Record<string,string>={};
  for(const id of fragment.order){
    const c=fragment.objects[id].interaction;
    if(c&&app(c))for(const name of moduleLinks(c).libraries??[])names.add(name);
  }
  for(const name of names){
    const source=doc.scriptLibrary?.[name];
    if(!source)throw new Error("缺少共享代码，无法复制 · "+name);
    scriptLibrary[name]=source;
    for(const dependency of libraryReferences(source))names.add(dependency);
  }
  return Object.keys(scriptLibrary).length?{...fragment,scriptLibrary}:fragment;
}
export function localizeClipboard(doc:BoardDocument,source:BoardDocument){
  // A complete fragment from an older editor can still contain instance().
  // Never use names or objects in the destination to repair an incomplete one.
  source=clipboardLibrary(source,independentApps(source,source,id=>Object.hasOwn(source.objects,id)));
  if(!source.scriptLibrary||Object.entries(source.scriptLibrary).every(([key,text])=>doc.scriptLibrary?.[key]===text))return source;
  const objects={...source.objects};
  const get=Object.assign((id:string)=>Object.hasOwn(source.objects,id)?source.objects[id]:undefined,{library:source.scriptLibrary});
  for(const id of source.order){
    const item=source.objects[id],c=item.interaction;
    if(c?.kind!=="button")continue;
    const links=moduleLinks(c);
    if(!links.libraries?.length)continue;
    const {source:script}=resolveAppSource(c,get);
    const aliases=Object.fromEntries(Object.entries(c.aliases??{}).filter(([key])=>!links.uses.includes(key)));
    objects[id]={...item,interaction:{...c,script,aliases}};
  }
  return {...source,objects};
}
export function captureClipboard(doc:BoardDocument,selected:readonly Id[],vault:AssetVault,hidden?:ReadonlySet<Id>,ranges?:ReadonlyMap<Id,ReadonlySet<Id>>):ClipboardFragment|undefined{
  const split:SplitSummary[]=[];
  const selectedDoc=copyDocument(doc,selected,hidden,ranges,split);
  if(!selectedDoc)return;
  const source=clipboardLibrary(doc,selectedDoc);
  const payloads=Object.keys(source.assets).map(id=>{
    const payload=vault.get(id);if(!payload)throw new Error("找不到要复制的图片原始数据。");
    return payload;
  });
  const topic=ranges?.size&&selected.every(id=>hidden?.has(id)||doc.objects[id]?.kind==="mindmap"&&ranges.has(id));
  const fragment:ClipboardFragment={document:freezeData(structuredClone(source)),assets:payloads,...(topic?{topic:true}:{}),
    ...(topic&&split.length?{splitSummaries:freezeData(structuredClone(split))}:{})};
  checkedAssets(fragment);
  return fragment;
}
export function captureTopicClipboard(doc:BoardDocument,ref:TopicRef,vault:AssetVault,hidden?:ReadonlySet<Id>):ClipboardFragment|undefined{
  const map=doc.objects[ref.mapId];
  if(map?.kind!=="mindmap"||!Object.hasOwn(map.topics,ref.topicId))return;
  return captureClipboard(doc,[ref.mapId],vault,hidden,new Map([[ref.mapId,new Set([ref.topicId])]]));
}
function clipboardTopicTrees({document,assets}:ProjectPackage):MindMap[]|undefined{
  if(!document.order.length)return;
  const maps=document.order.map(id=>document.objects[id]);
  if(!maps.every((map):map is MindMap=>map?.kind==="mindmap"))return;
  const used=new Set(maps.flatMap(objectAssetIds));
  if(used.size===assets.length&&assets.every(payload=>used.has(payload.meta.id)))return maps;
}
const singleClipboardTopic=(trees:readonly MindMap[])=>trees.length===1&&!trees[0].topics[trees[0].rootId].childIds.length;

export function encodeClipboard(fragment:ClipboardFragment):string {
  checkedAssets(fragment);
  let header=CLIP_HEADER;
  if(fragment.topic){
    const trees=clipboardTopicTrees(fragment);
    if(!trees)throw new Error("剪贴板必须包含脑图节点。");
    header=singleClipboardTopic(trees)?TOPIC_CLIP_HEADER:TOPIC_RANGE_CLIP_HEADER;
    if(fragment.splitSummaries){
      if(!validSplitSummaries(fragment.splitSummaries,trees))throw new Error("剪贴板中的概要来源无效。");
      header=TOPIC_SUMMARY_CLIP_HEADER+"\n"+JSON.stringify(fragment.splitSummaries);
    }
  }
  return header+"\n"+encodeProject(fragment.document,new AssetVault(fragment.assets));
}
export function decodeClipboard(text:string):ClipboardFragment|undefined{
  if(!isCanvasClipboardText(text))return;
  const end=text.indexOf("\n"),header=end<0?"":text.slice(0,end).replace(/\r$/,"");
  if(header!==CLIP_HEADER&&header!==TOPIC_CLIP_HEADER&&header!==TOPIC_RANGE_CLIP_HEADER&&header!==TOPIC_SUMMARY_CLIP_HEADER)
    throw new Error("不支持此画布剪贴板版本。");
  if(text.length-end-1>MAX_PROJECT_CHARS)throw new Error("画布剪贴板内容过大。");
  const metaEnd=header===TOPIC_SUMMARY_CLIP_HEADER?text.indexOf("\n",end+1):end;
  const fragment=decodeProject(text.slice(metaEnd+1));
  if(header===CLIP_HEADER)return fragment;
  const trees=clipboardTopicTrees(fragment);
  if(!trees||header===TOPIC_CLIP_HEADER&&!singleClipboardTopic(trees))throw new Error("剪贴板中的脑图节点无效。");
  if(metaEnd!==end){
    const splitSummaries:unknown=JSON.parse(text.slice(end+1,metaEnd));
    if(!validSplitSummaries(splitSummaries,trees))throw new Error("剪贴板中的概要来源无效。");
    return {...fragment,topic:true,splitSummaries:freezeData(splitSummaries)};
  }
  return {...fragment,topic:true};
}

function pasteDelta(fragment:ClipboardFragment,position:PastePosition):Point|undefined{
  if(position.anchor){
    const bounds=groupBounds(buildScene(fragment.document));
    if(!bounds)return;
    return gridPoint({x:position.anchor.x-(bounds.min.x+bounds.max.x)/2,y:position.anchor.y-(bounds.min.y+bounds.max.y)/2});
  }
  return position.delta?gridPoint(position.delta):nudge;
}
function remapTopicImage(topic:Topic,assets:ReadonlyMap<Id,Id>):Topic{
  if(!topic.image)return topic;
  const assetId=assets.get(topic.image.assetId);
  if(!assetId)throw new Error("找不到脑图主题图片资源。");
  return assetId===topic.image.assetId?topic:{...topic,image:{...topic.image,assetId}};
}
export function remapTopicImages(map:MindMap,assets:ReadonlyMap<Id,Id>):MindMap{
  let topics:Record<Id,Topic>|undefined;
  for(const topic of Object.values(map.topics)){
    const copy=remapTopicImage(topic,assets);
    if(copy!==topic)(topics??={...map.topics})[topic.id]=copy;
  }
  return topics?{...map,topics}:map;
}
function remapObject(item:BoardObject,id:Id,objects:ReadonlyMap<Id,Id>,assets:ReadonlyMap<Id,Id>,
  mapTopics:ReadonlyMap<Id,ReadonlyMap<Id,Id>>,delta:Point,allocate:(kind:string)=>Id):BoardObject{
  if(item.kind==="path"&&item.wireframe)return {...item,id,at:shift(item.at,delta),
    wireframe:{...item.wireframe,contents:item.wireframe.contents.map(key=>objects.get(key)!)}};
  if(item.kind==="connector"){
    const endpoint=(end:Endpoint):Endpoint=>end.kind==="free"?{kind:"free",point:shift(end.point,delta)}:
      end.topicId===undefined?{...end,objectId:objects.get(end.objectId)!}:
        {...end,objectId:objects.get(end.objectId)!,topicId:mapTopics.get(end.objectId)!.get(end.topicId)!};
    return {...item,id,from:endpoint(item.from),to:endpoint(item.to),waypoints:item.waypoints.map(point=>shift(point,delta))};
  }
  if(item.kind==="mindmap"){
    const topicIds=mapTopics.get(item.id)!;
    const topics:Record<Id,Topic>=Object.create(null);
    for(const topic of Object.values(item.topics)){
      const id=topicIds.get(topic.id)!;
      topics[id]={...remapPredecessors(remapTopicImage(topic,assets),topicIds),id,childIds:topic.childIds.map(child=>topicIds.get(child)!)};
    }
    return {...item,id,origin:shift(item.origin,delta),rootId:topicIds.get(item.rootId)!,topics,
      ...(item.summaries?{summaries:remapMindSummaries(item.summaries,topicIds,allocate)}:{})};
  }
  if(item.kind==="attachment"&&item.reference)return {...item,id,at:shift(item.at,delta)};
  if(item.kind==="image"||item.kind==="attachment")return {...item,id,assetId:assets.get(item.assetId)!,at:shift(item.at,delta),
    ...(item.kind==="attachment"&&item.web?{web:mapWebFiles(item.web,assets)}:{})};
  if(item.kind==="shape"&&item.content?.media)return {...item,id,at:shift(item.at,delta),
    content:{...item.content,media:item.content.media.map(m=>({...m,assetId:assets.get(m.assetId)!}))}};
  if(item.kind==="shape"&&item.assetId)return {...item,id,assetId:assets.get(item.assetId)!,at:shift(item.at,delta)};
  if(item.kind==="timer"){
    const {progress,...settings}=item;
    return {...settings,id,at:shift(item.at,delta)};
  }
  return {...item,id,at:shift(item.at,delta)};
}
/** Allocate identities once, in source paint order. An in-board drag can then
 * translate the same copies for every frame without staging image data. */
export function cloneFragment(before:BoardDocument,source:BoardDocument,assetIds:ReadonlyMap<Id,Id>,delta:Point,
                              allocate:(kind:string,oldId?:Id)=>Id=allocateId,options:{defaults?:boolean}={}):ObjectCopies|undefined{
  const ids=new Map<Id,Id>(),objects=new Map<Id,BoardObject>(),mapTopics=new Map<Id,ReadonlyMap<Id,Id>>();
  const occupied=new Set([...before.order,...Object.keys(before.flowGroups?.members??{}),...Object.keys(before.assets),...assetIds.values()]);
  for(const id of Object.keys(before.automation?.nodes??{}))occupied.add(id);
  for(const old of source.order){
    const id=allocate(source.objects[old].kind,old);if(occupied.has(id))return;
    occupied.add(id);ids.set(old,id);
  }
  for(const old of ids.keys()){
    const item=source.objects[old];
    if(item.kind==="mindmap")mapTopics.set(old,new Map(Object.keys(item.topics).map(topicId=>[topicId,allocate("topic")])));
  }
  const linkIds=new Map<string,string>();
  for(const [old,id] of ids){
    const original=source.objects[old];
    let copy=remapObject(options.defaults?initializeCopy(source,original):original,id,ids,assetIds,mapTopics,delta,allocate);
    if(copy.taskLinks)copy=setMembers(copy,copy.taskLinks.map(m=>{
      const key=mapTopics.get(old)?.get(m.key)??m.key;
      if(!m.group)return {...m,key};
      if(!linkIds.has(m.group))linkIds.set(m.group,allocateId("link"));
      return {...m,key,group:linkIds.get(m.group)!};
    }));
    if(source.schemaVersion<9){objects.set(id,copy);continue;}
    const next=rewire(copy,r=>{
      const host=ids.get(r.id),topicId=r.topicId&&mapTopics.get(r.id)?.get(r.topicId);
      // A dangling row is still owned by the copied table. Preserve the lost
      // marker and remap its owner even when the old row or topic is gone.
      if(!host||r.topicId&&!topicId)return {...r,id:host??r.id,lost:true};
      return {...r,id:host,...(topicId?{topicId}:{})};
    });
    const interaction=next.interaction;
    const topics=mapTopics.get(old);
    if(!topics||!interaction){objects.set(id,next);continue;}
    const remapSource=(c:NonNullable<typeof interaction>)=>{
      if(!c.sourceTopic)return c;
      const sourceTopic=topics.get(c.sourceTopic);
      return sourceTopic?{...c,sourceTopic}:{...c,disabled:true as const};
    };
    objects.set(id,{...next,interaction:{...remapSource(interaction),...(interaction.hotspots?{hotspots:interaction.hotspots.map(remapSource)}:{})}});
  }
  const copies={objects,ids:[...ids.values()]};
  const members={...before.flowGroups?.members};
  const groupIds=new Map<Id,Id>();
  for(const old of Object.keys(source.flowGroups?.members??{})){
    const group=allocate("group");if(occupied.has(group))return;
    occupied.add(group);groupIds.set(old,group);
  }
  for(const [old,group] of groupIds){
    members[group]=source.flowGroups!.members[old].map(id=>groupIds.get(id)??ids.get(id)!);
    ids.set(old,group);
  }
  for(const [old,node] of Object.entries(source.automation?.nodes??{})){
    if(!node.members)continue;
    const id=allocate("scope");if(occupied.has(id))return;
    occupied.add(id);ids.set(old,id);
  }
  const automationPatches=copyAutomation(before,source,ids,mapTopics,!!options.defaults);
  return {...copies,...(automationPatches.length?{automationPatches}:{}),
    ...(source.flowGroups?{groupPatch:{op:"setFlowGroups" as const,members}}:{})};
}

export function prepareDragCopies(editor:EditorSession,ids:readonly Id[],vault:AssetVault):ObjectCopies|undefined{
  const source=copyDocument(editor.doc,ids,editor.hiddenIds,editor.selectedTopics);
  if(!source)return;
  const assets=new Map<Id,Id>();
  for(const id of Object.keys(source.assets)){
    if(!vault.metadata(id))throw new Error("找不到要复制的图片原始数据。");
    assets.set(id,id);
  }
  const copies=cloneFragment(editor.doc,source,assets,{x:0,y:0});
  if(!copies||!source.flowGroups)return copies;
  // Preview IDs do not exist in the live document yet. Keep the same visual
  // units as the fragment, including automatically included connectors.
  const outlineGroups=new Map<Id,Id>();
  source.order.forEach((id,i)=>{
    const owner=selectionGroupOf(source,id);
    if(owner)outlineGroups.set(copies.ids[i],owner);
  });
  return {...copies,outlineGroups};
}

function withClipboardAssets<T>(editor:EditorSession,vault:AssetVault,payloads:ReadonlyMap<Id,AssetPayload>,
    commit:(assetIds:ReadonlyMap<Id,Id>,patches:Patch[])=>T):T{
  const before=editor.doc;
  const assetIds=new Map<Id,Id>(),patches:Patch[]=[],assetPatches=new Set<Id>();
  const beforeAssets=payloads.size?new Set(vault.assetIds()):undefined;
  let staged=false;
  try{
    for(const [id,payload] of payloads){
      const candidate={...payload.meta,id:allocateId("asset")};
      const asset=vault.add({meta:candidate,bytes:payload.bytes},true);
      if(asset.id===candidate.id)staged=true;
      assetIds.set(id,asset.id);
      if(!Object.hasOwn(before.assets,asset.id)&&!assetPatches.has(asset.id)){
        assetPatches.add(asset.id);patches.push({op:"putAsset",value:asset});
      }
    }
    return commit(assetIds,patches);
  }finally{
    // If the edit never committed, roll back only the assets we staged.
    // A listener that throws *after* commit must not roll back live bytes.
    if(staged&&beforeAssets&&editor.doc===before)vault.retain(beforeAssets);
  }
}

function paste(editor:EditorSession,vault:AssetVault,fragment:ClipboardFragment,position:PastePosition,label:string):boolean{
  const expected=position.expected??editor.generation;
  if(editor.busy||editor.generation!==expected||!fragment.document.order.length)return false;
  const payloads=checkedAssets(fragment),delta=pasteDelta(fragment,position);
  if(!delta||!Number.isFinite(delta.x)||!Number.isFinite(delta.y))return false;
  const before=editor.doc;
  return withClipboardAssets(editor,vault,payloads,(assetIds,patches)=>{
    const copies=cloneFragment(before,localizeClipboard(before,fragment.document),assetIds,delta);
    if(!copies)return false;
    for(const patch of movePatches(copies.objects))patches.push(patch);
    if(copies.groupPatch)patches.push(copies.groupPatch);
    if(copies.automationPatches)patches.push(...copies.automationPatches);
    return editor.commitEdit({label,patches},expected,copies.ids);
  });
}

export function pasteClipboard(editor:EditorSession,vault:AssetVault,fragment:ClipboardFragment,position:PastePosition={}):boolean{
  return paste(editor,vault,fragment,position,"粘贴所选对象");
}
export function pasteTopicClipboard(editor:EditorSession,fragment:ClipboardFragment,target:TopicRef,vault?:AssetVault):TopicRef|undefined{
  if(!fragment.topic||editor.busy||editor.isLocked(target.mapId)||editor.isHidden(target.mapId))return;
  const map=getMap(editor,target.mapId),trees=clipboardTopicTrees(fragment);
  if(!map||!trees)return;
  const commit=(sources:MindMap[],patches:Patch[])=>{
    const plan=planTopicPaste(map,target.topicId,sources,fragment.splitSummaries);
    if(!plan)return;
    patches.push({op:"putObject",value:plan.map});
    if(editor.commitEdit({label:"粘贴脑图子节点",patches},editor.generation,[map.id]))return {mapId:map.id,topicId:plan.topicId};
  };
  if(!fragment.assets.length)return commit(trees,[]);
  if(vault)return withClipboardAssets(editor,vault,checkedAssets(fragment),(ids,patches)=>
    commit(trees.map(tree=>remapTopicImages(tree,ids)),patches));
}
export function duplicateClipboardSelection(editor:EditorSession,vault:AssetVault):boolean {
  const fragment=captureClipboard(editor.doc,editor.selectedIds,vault,editor.hiddenIds,editor.selectedTopics);
  return Boolean(fragment&&paste(editor,vault,fragment,{},"复制所选对象"));
}

/** Preflight the entire deletion, including surviving lines, before offering data to a clipboard writer. */
export function prepareClipboardCut(editor:EditorSession,vault:AssetVault,focusedTopic?:()=>TopicRef|undefined){
  if(editor.busy||!editor.selectedIds.length||editor.selectionLocked)return;
  const before=editor.doc,generation=editor.generation,history=editor.history,locks=editor.lockRevision,visibility=editor.visibilityRevision;
  const ranges=editor.selectedTopics,cutRanges=new Map(ranges);
  const focused=focusedTopic?.();
  if(focused){
    const map=getMap(editor,focused.mapId);
    if(!map||editor.selectedIds.length!==1||editor.selection!==map.id||focused.topicId===map.rootId)return;
    cutRanges.set(map.id,new Set([focused.topicId]));
  }
  for(const [id,topics] of ranges){
    const map=before.objects[id];
    if(map.kind==="mindmap"&&topics.has(map.rootId)&&topics.size<Object.keys(map.topics).length){
      const removable=new Set(topics);removable.delete(map.rootId);cutRanges.set(id,removable);
    }
  }
  const selected=[...editor.selectedIds],fragment=focused?captureTopicClipboard(before,focused,vault,editor.hiddenIds):
    captureClipboard(before,selected,vault,editor.hiddenIds,cutRanges);
  if(!fragment)return;
  const removed=new Set<Id>(),maps=new Map<Id,MindMap>(),patches:Patch[]=[];
  // A cut carries the same self-contained data as a copy, but never deletes
  // additional objects that were included only to satisfy an app reference.
  const originals=selectionDocument(before,selected,editor.hiddenIds,cutRanges);
  if(!originals)return;
  for(const id of originals.order){
    const item=before.objects[id];
    if(!item)continue;
    const range=cutRanges.get(id);
    if(range&&item.kind==="mindmap"){
      const rest=withoutSelectedTopics(item,range);
      if(rest){
        if(rest!==item){patches.push({op:"putObject",value:rest});maps.set(id,rest);}
        continue;
      }
    }
    removed.add(id);patches.push({op:"removeObject",id});
  }
  // Unselected connectors are not in the clipboard. Leave them on the board.
  patches.push(...removedEndpointPatches(before,removed,false,maps));
  patches.push(...releaseObjectAssets(before,removed));
  const transaction={label:focused?"剪切脑图节点":"剪切所选对象",patches};
  if(!editor.permitsEdit(transaction))return;
  return {fragment,payload:encodeClipboard(fragment),remove(){
    const current=focusedTopic?.();
    if(current?.mapId!==focused?.mapId||current?.topicId!==focused?.topicId)return false;
    if(editor.history!==history||editor.selectedTopics!==ranges||editor.lockRevision!==locks||editor.visibilityRevision!==visibility||selected.length!==editor.selectedIds.length||
      selected.some((id,i)=>id!==editor.selectedIds[i]))return false;
    return editor.commitEdit(transaction,generation,focused?[focused.mapId]:[]);
  }};
}
/** Delete only after an acknowledged write and a matching workspace snapshot. */
export async function cutClipboardSelection(editor:EditorSession,vault:AssetVault,write:(payload:string)=>Promise<void>,canCommit:()=>boolean=()=>true):Promise<boolean>{
  const cut=prepareClipboardCut(editor,vault);if(!cut)return false;
  await write(cut.payload);return canCommit()&&cut.remove();
}
