import {ZOOM} from "../core/geometry.ts";
import type {RescueIssue} from "../core/document-rescue.ts";
import {isMindDensitySettings,isPoint,type MindDensitySettings} from "../core/document.ts";
import {readHistoryInput} from "../core/history.ts";
import { assertDocument, connectorHeads, connectorPatterns, freezeData, isBranchColors, isCard, isFlowLabelDirection, isMindBranchStructure, isRecord, isStructuredMindLayout, isTextAlign, objectById, validElementNote, validFlowLabelSize } from "../core/document.ts";
import type { BoardDocument, BoardObject, Connector, Id, MindBranchStructure, MindMap, StructuredMindLayout, TextObject, Topic, ValidatedDocument } from "../core/document.ts";
import {validTask,type TopicTask} from "../core/topic-task.ts";
import {calendarDay,validDateRange} from "../core/calendar-date.ts";
import {isMindStructureOptions} from "../core/mind-structure.ts";
import type {MindStructureOptions} from "../core/mind-structure.ts";
import {MAX_CARD_TEXT,validCardStyle} from "../core/card.ts";
import {isFlowNodeStyle,isTopicImage,type FlowLabelDirection,type FlowNodeStyle,type ShapeObject,type TopicImage} from "../core/document.ts";
import {isTextWeight} from "../core/text-style.ts";
import type {TextWeight} from "../core/text-style.ts";
import { assertAsset, assetByteLimit, AssetVault, MAX_TOTAL_ASSET_BYTES } from "../features/image-assets.ts";
import type { AssetPayload } from "../features/image-assets.ts";
import { formatEditableBoard, packEditableBoard, readEditableBoard } from "./editable-project.ts";
import {EDITABLE_PROJECT_VERSION,MAX_PROJECT_ARCHIVE_BYTES,PROJECT_NAME} from "./project-format.ts";

export type BoardView=Readonly<{center:Readonly<{x:number;y:number}>;zoom:number}>;
export type ProjectNames=Readonly<{title?:string;fileName?:string;view?:BoardView}>;
export type ProjectEncoding="legacy"|"editable";
export type ProjectPackage=Readonly<{ document:BoardDocument; assets:readonly AssetPayload[]; encoding?:"editable";
  recoveredVersion?:number; historyWarning?:string; rescueIssues?:readonly RescueIssue[] }>&ProjectNames;
export {PROJECT_NAME};
export const MAX_PROJECT_CHARS=MAX_PROJECT_ARCHIVE_BYTES;

export function readProjectNames(source:unknown):ProjectNames {
  if(!isRecord(source))return {};
  const title=typeof source.title==="string"?source.title.trim():"";
  const fileName=typeof source.fileName==="string"?source.fileName.split(/[\\/]/).pop()?.trim():"";
  const v=source.view;
  const view=isRecord(v)&&isPoint(v.center)&&Math.abs(v.center.x)<=1e9&&Math.abs(v.center.y)<=1e9&&
    typeof v.zoom==="number"&&v.zoom>=1e-9&&v.zoom<=ZOOM.max?
    {center:{x:v.center.x,y:v.center.y},zoom:v.zoom}:undefined;
  return {...(view?{view}:{}),...(title?{title}:{}),...(fileName?{fileName}:{})};
}

// Released v1–v5 readers validate map keys and preserve arbitrary theme tokens.
// Carry the additional map style through those readers and their normal saves.
const stylePrefix="mgcanvas:mind-style/1:";
function packMapStyle(map:MindMap):MindMap{
  const {spacing,scale,skin,theme,branchColors,...base}=map;
  if(spacing===undefined&&scale===undefined&&skin===undefined&&branchColors===undefined)return map;
  return {...base,theme:stylePrefix+JSON.stringify([theme??null,spacing??null,scale??null,skin??null,...(branchColors?[branchColors]:[])])};
}
function unpackMapStyle(map:MindMap):MindMap{
  if(!map.theme?.startsWith(stylePrefix)||map.spacing!==undefined||map.scale!==undefined||map.skin!==undefined||map.branchColors!==undefined)return map;
  let token:unknown;
  try{token=JSON.parse(map.theme.slice(stylePrefix.length));}catch{return map;}
  if(!Array.isArray(token)||(token.length!==4&&token.length!==5))return map;
  const [theme,spacing,scale,skin,branchColors]=token;
  if(branchColors!==undefined&&!isBranchColors(branchColors,map.topics[map.rootId].childIds.length))return map;
  if(spacing===null&&scale===null&&skin===null&&branchColors===undefined)return map;
  if(theme!==null&&typeof theme!=="string"||spacing!==null&&!(typeof spacing==="number"&&spacing>=4&&spacing<=80)||
    scale!==null&&!(typeof scale==="number"&&scale>=.5&&scale<=2)||skin!==null&&!["rounded","square","capsule"].includes(skin))return map;
  const {theme:_packed,...base}=map;
  return {...base,...(theme===null?{}:{theme}),...(spacing===null?{}:{spacing}),...(scale===null?{}:{scale}),...(skin===null?{}:{skin}),
    ...(branchColors===undefined?{}:{branchColors})};
}

type TopicValues<T>=Record<Id,Record<Id,T>>;
// Keep the v1 project readable by releases that validate the original topic keys.
function packTopicFields(map:MindMap,completions:TopicValues<boolean>,dates:TopicValues<string>,endDates:TopicValues<string>,tasks:TopicValues<TopicTask>,
  branches:TopicValues<MindBranchStructure>,sides:TopicValues<NonNullable<Topic["side"]>>,notes:TopicValues<string>,alignments:TopicValues<TextObject["align"]>):MindMap{
  let topics:Record<Id,Topic>|undefined;
  let primary:Set<Id>|undefined;
  for(const topic of Object.values(map.topics)){
    const {completed,date,endDate,task,branchStructure,note,...base}=topic;
    // The v1 tree has no nested structures, so only its own direct children
    // may have a side until the branch definitions have been restored.
    const nestedSide=base.side&&!(primary??=new Set(map.topics[map.rootId].childIds)).has(topic.id)?base.side:undefined;
    if(nestedSide){
      (sides[map.id]??=Object.create(null))[topic.id]=nestedSide;
      delete base.side;
    }
    if(base.appearance?.align!==undefined){
      const {align,...appearance}=base.appearance;
      (alignments[map.id]??=Object.create(null))[topic.id]=align;
      if(Object.keys(appearance).length)base.appearance=appearance;else delete base.appearance;
    }else if(!nestedSide&&completed===undefined&&date===undefined&&task===undefined&&branchStructure===undefined&&note===undefined)continue;
    if(completed!==undefined)(completions[map.id]??=Object.create(null))[topic.id]=completed;
    if(date!==undefined)(dates[map.id]??=Object.create(null))[topic.id]=date;
    if(task)(tasks[map.id]??=Object.create(null))[topic.id]=task;
    if(endDate!==undefined)(endDates[map.id]??=Object.create(null))[topic.id]=endDate;
    if(branchStructure!==undefined)(branches[map.id]??=Object.create(null))[topic.id]=branchStructure;
    if(note!==undefined)(notes[map.id]??=Object.create(null))[topic.id]=note;
    (topics??={...map.topics})[topic.id]=base;
  }
  return topics?{...map,topics}:map;
}
function unpackTopicField(doc:BoardDocument,stored:unknown,field:"completed"|"date"|"endDate"|"task"|"branchStructure"|"side"|"note"|"align"|"image",valid:(value:unknown,topic:Topic)=>boolean,error:string):BoardDocument{
  if(stored===undefined)return doc;
  if(!isRecord(stored))throw new Error(error);
  const objects={...doc.objects};
  for(const [mapId,states] of Object.entries(stored)){
    const map=objectById(doc,mapId);
    if(map?.kind!=="mindmap"||!isRecord(states))throw new Error(error);
    const topics={...map.topics};
    const primary=field==="side"?new Set([map.rootId,...map.topics[map.rootId].childIds]):undefined;
    for(const [id,value] of Object.entries(states)){
      if(primary?.has(id)||!Object.hasOwn(map.topics,id)||!valid(value,map.topics[id]))throw new Error(error);
      const topic=map.topics[id];
      const previous=field==="align"?topic.appearance?.align:topic[field];
      if(previous!==undefined&&JSON.stringify(previous)!==JSON.stringify(value))throw new Error(error);
      topics[id]=field==="align"?{...topic,appearance:{...topic.appearance,align:value as TextObject["align"]}}:{...topic,[field]:value};
    }
    objects[mapId]={...map,topics};
  }
  return freezeData({...doc,objects});
}
// Released v1 readers can open the same tree in the right-facing layout.
const legacyMindLayout="right";
function unpackMindLayouts(doc:BoardDocument,stored:unknown):BoardDocument{
  if(stored===undefined)return doc;
  const error="工程中的脑图布局记录无效。";
  if(!isRecord(stored))throw new Error(error);
  const objects={...doc.objects};
  for(const [id,layout] of Object.entries(stored)){
    const map=objectById(doc,id);
    if(map?.kind!=="mindmap"||!isStructuredMindLayout(layout)||map.layout!==legacyMindLayout&&map.layout!==layout)
      throw new Error(error);
    objects[id]={...map,layout};
  }
  return freezeData({...doc,objects});
}
function unpackFishboneDirections(doc:BoardDocument,stored:unknown):BoardDocument{
  if(stored===undefined)return doc;
  const error="工程中的鱼骨图方向无效。";
  if(!isRecord(stored))throw new Error(error);
  const objects={...doc.objects};
  for(const [id,direction] of Object.entries(stored)){
    const map=objectById(doc,id);
    if(map?.kind!=="mindmap"||direction!=="left"&&direction!=="right"||
      map.fishboneDirection!==undefined&&map.fishboneDirection!==direction)throw new Error(error);
    objects[id]={...map,fishboneDirection:direction};
  }
  return freezeData({...doc,objects});
}
function unpackMapOptions<K extends "structureOptions"|"density">(doc:BoardDocument,stored:unknown,key:K,
    valid:(value:unknown)=>value is NonNullable<MindMap[K]>):BoardDocument{
  if(stored===undefined)return doc;
  const error=key==="density"?"工程中的脑图布局密度无效。":"工程中的脑图结构设置无效。";
  if(!isRecord(stored))throw new Error(error);
  const objects={...doc.objects};
  for(const [id,options] of Object.entries(stored)){
    const map=objectById(doc,id);
    if(map?.kind!=="mindmap"||!valid(options))throw new Error(error);
    const prior=map[key];
    if(prior&&(Object.keys(prior).length!==Object.keys(options).length||Object.entries(prior).some(([k,v])=>options[k as keyof typeof options]!==v)))
      throw new Error(error);
    objects[id]={...map,[key]:options};
  }
  return freezeData({...doc,objects});
}
// Older shape readers preserve arbitrary stroke tokens and the human-readable label.
// Keep the source in the label so it also survives a round trip through those readers.
const cardPrefix="mgcanvas:card-style/1:";
function packCard(item:ShapeObject):ShapeObject{
  if(!item.content)return item;
  const {content,...base}=item;return {...base,stroke:cardPrefix+JSON.stringify([base.stroke,content])};
}
function unpackCard(item:ShapeObject):ShapeObject{
  if(item.content||item.note||item.shape!=="rect"||!item.stroke.startsWith(cardPrefix)||item.label.length>MAX_CARD_TEXT)return item;
  let value:unknown;try{value=JSON.parse(item.stroke.slice(cardPrefix.length));}catch{return item;}
  return Array.isArray(value)&&value.length===2&&typeof value[0]==="string"&&validCardStyle(value[1])?
    {...item,stroke:value[0],content:value[1]}:item;
}
function projectObjects(doc:BoardDocument,convert:(item:BoardObject)=>BoardObject):BoardDocument{
  let objects:Record<Id,BoardObject>|undefined;
  for(const id of doc.order){
    const item=doc.objects[id],next=convert(item);
    if(next===item)continue;
    objects??={...doc.objects};objects[id]=next;
  }
  return objects?{...doc,objects}:doc;
}
function withoutLegacyAttachmentFont(item:BoardObject):BoardObject{
  if(item.kind!=="attachment"||!("fontFamily" in item))return item;
  const copy={...item} as unknown as Record<string,unknown>;
  delete copy.fontFamily;
  return copy as unknown as BoardObject;
}
function objectIds(doc:BoardDocument,input:unknown,kind:"image"|"connector",error:string){
  if(!Array.isArray(input)||input.length>doc.order.length)throw new Error(error);
  const seen=new Set<Id>();
  for(const id of input){
    if(typeof id!=="string"||seen.has(id)||objectById(doc,id)?.kind!==kind)throw new Error(error);
    seen.add(id);
  }
  return seen;
}
function readProjectDocument(input:unknown,uneditedIds:unknown=[],shadowlessIds:unknown=[],portCurveIds:unknown=[],autoFromIds:unknown=[],autoToIds:unknown=[],labelSizes?:unknown):BoardDocument{
  // Some v1 writers hid card styles in the stroke token even on numbered boards.
  // Validate the tree first, then validate the original IDs against the restored card kinds.
  if(isRecord(input)&&"scriptObjects" in input&&isRecord(input.objects)&&Object.values(input.objects).some(item=>
      isRecord(item)&&item.kind==="shape"&&typeof item.stroke==="string"&&item.stroke.startsWith(cardPrefix))){
    const {scriptObjects,...base}=input;
    const restored=readProjectDocument(base,uneditedIds,shadowlessIds,portCurveIds,autoFromIds,autoToIds,labelSizes);
    const numbered={...restored,scriptObjects};
    assertDocument(numbered);
    return freezeData(numbered);
  }
  const doc=freezeData(projectObjects(readHistoryInput(input),withoutLegacyAttachmentFont));
  const unedited=objectIds(doc,uneditedIds,"connector","工程中的连线编辑记录无效。");
  const shadowless=objectIds(doc,shadowlessIds,"image","工程中的图片阴影设置无效。");
  const portCurves=objectIds(doc,portCurveIds,"connector","工程中的端口曲线记录无效。");
  const autoFrom=objectIds(doc,autoFromIds,"connector","工程中的自动起点记录无效。");
  const autoTo=objectIds(doc,autoToIds,"connector","工程中的自动终点记录无效。");
  const unpacked=projectObjects(doc,item=>{
    if(item.kind==="mindmap")return unpackMapStyle(item);
    if(item.kind==="shape")return unpackCard(item);
    if(item.kind==="connector"&&(unedited.has(item.id)||portCurves.has(item.id)||autoFrom.has(item.id)||autoTo.has(item.id))){
      const autoPorts=autoFrom.has(item.id)?(autoTo.has(item.id)?"both":"from"):autoTo.has(item.id)?"to":undefined;
      if(portCurves.has(item.id)&&item.routing!=="curve")throw new Error("端口曲线记录与连线类型不一致。");
      return {...item,...(unedited.has(item.id)?{unedited:true as const}:{}),...(portCurves.has(item.id)?{portCurve:true as const}:{}),...(autoPorts?{autoPorts}:{})};
    }
    if(item.kind==="image"&&shadowless.has(item.id))return {...item,shadow:false};
    return item;
  });
  if(labelSizes===undefined)return unpacked===doc?doc:freezeData(unpacked);
  if(!isRecord(labelSizes))throw new Error("工程中的流程标签字号表无效。");
  const objects={...unpacked.objects};
  for(const [id,size] of Object.entries(labelSizes)){
    const item=objectById(unpacked,id);
    if(!validFlowLabelSize(size)||!item||(item.kind!=="connector"&&(item.kind!=="shape"||item.content))||
      (item.labelFontSize!==undefined&&item.labelFontSize!==size))throw new Error("工程中的流程标签字号或对象引用无效。");
    objects[id]={...item,labelFontSize:size};
  }
  return freezeData({...unpacked,objects});
}

export function encodeBase64(bytes:Uint8Array):string {
  const toBase64=(bytes as Uint8Array & {toBase64?:()=>string}).toBase64;
  if(typeof toBase64==="function")return toBase64.call(bytes);
  const chunks:string[]=[];
  for(let i=0;i<bytes.length;i+=24000)chunks.push(String.fromCharCode(...bytes.subarray(i,i+24000)));
  return btoa(chunks.join(""));
}
export function decodeBase64(src:unknown,limit:number):Uint8Array<ArrayBuffer> {
  const invalid=()=>new Error("资源编码不完整。");
  if(typeof src!=="string"||src.length>Math.ceil(limit/3)*4||src.length%4!==0)throw invalid();
  if(typeof Uint8Array.fromBase64==="function"){
    const padding=src.endsWith("==")?2:src.endsWith("=")?1:0;
    let bytes:Uint8Array<ArrayBuffer>;
    try{bytes=Uint8Array.fromBase64(src);}catch{throw invalid();}
    // The native decoder accepts whitespace. Enforce the project's compact wire length.
    if(bytes.length!==src.length/4*3-padding)throw invalid();
    return bytes;
  }
  if(!/^[A-Za-z0-9+/]*={0,2}$/.test(src))throw invalid();
  const binary=atob(src),result=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)result[i]=binary.charCodeAt(i);
  return result;
}
function fitsProjectBytes(text:string):boolean{
  return text.length<=MAX_PROJECT_CHARS/3||text.length<=MAX_PROJECT_CHARS&&new TextEncoder().encode(text).length<=MAX_PROJECT_CHARS;
}
export function encodeProject(doc:BoardDocument,vault:AssetVault,names?:ProjectNames&{encoding?:ProjectEncoding},
    encoding:ProjectEncoding=names?.encoding??"legacy"):string {
  assertDocument(doc);
  return encodeSnapshot(doc,vault.capture(doc),names,encoding);
}

/** Serialize a validated history snapshot and its captured original image bytes. */
export function encodeValidatedProject(doc:ValidatedDocument,captured:ReadonlyMap<Id,Uint8Array>,
    names:ProjectNames,encoding:ProjectEncoding):string{
  assertDocument(doc);
  return encodeSnapshot(doc,captured,names,encoding);
}

function encodeSnapshot(source:BoardDocument,captured:ReadonlyMap<Id,Uint8Array>,names:ProjectNames|undefined,
    encoding:ProjectEncoding):string{
  // A published history marker is not a guarantee that the wire representation
  // will reopen. Check the actual compatibility fields and captured originals too.
  const encoded=serializeSnapshot(source,captured,names,encoding);
  const reopened=decodeProject(encoded);
  if(reopened.encoding!=="editable")assertDocument(reopened.document);
  return encoded;
}

function serializeSnapshot(source:BoardDocument,captured:ReadonlyMap<Id,Uint8Array>,names:ProjectNames|undefined,
    encoding:ProjectEncoding):string{
  const doc=projectObjects(source,withoutLegacyAttachmentFont);
  const assets=Object.create(null) as Record<Id,string>;
  for(const [id,bytes] of captured)assets[id]=encodeBase64(bytes);
  if(encoding==="editable"){
    const data={format:PROJECT_NAME,version:EDITABLE_PROJECT_VERSION,...readProjectNames(names),...packEditableBoard(doc,assets)};
    const formatted=formatEditableBoard(data);
    if(fitsProjectBytes(formatted))return formatted;
    const compact=JSON.stringify(data);
    if(fitsProjectBytes(compact))return compact;
    throw new Error("项目过大。");
  }
  // Legacy readers validate object keys, and ignore optional package metadata.
  const uneditedConnectors:Id[]=[],shadowlessImages:Id[]=[],portCurves:Id[]=[],autoFrom:Id[]=[],autoTo:Id[]=[];
  const flowLabelSizes:Record<Id,number>=Object.create(null);
  const flowLabelWeights:Record<Id,TextWeight>=Object.create(null);
  const flowLabelDirections:Record<Id,FlowLabelDirection>=Object.create(null);
  const flowNodeStyles:Record<Id,FlowNodeStyle>=Object.create(null);
  const flowImages:Record<Id,Pick<ShapeObject,"imageSettings"|"imageFrame">>=Object.create(null);
  const topicImages:TopicValues<TopicImage>=Object.create(null);
  const topicCompletions:TopicValues<boolean>=Object.create(null);
  const topicTasks:TopicValues<TopicTask>=Object.create(null);
  const topicDates:TopicValues<string>=Object.create(null);
  const topicEndDates:TopicValues<string>=Object.create(null);
  const topicBranchStructures:TopicValues<MindBranchStructure>=Object.create(null);
  const topicBranchSides:TopicValues<NonNullable<Topic["side"]>>=Object.create(null);
  const topicNotes:TopicValues<string>=Object.create(null);
  const topicAlignments:TopicValues<TextObject["align"]>=Object.create(null);
  const flowNotes:Record<Id,string>=Object.create(null);
  const connectorStyles:Record<Id,Pick<Connector,"linePattern"|"arrowhead">>=Object.create(null);
  const outlinePatterns:Record<Id,NonNullable<ShapeObject["linePattern"]>>=Object.create(null);
  const wireframes:Record<Id,import("../core/document.ts").WireframeContent>=Object.create(null);
  const mindLayouts:Record<Id,StructuredMindLayout>=Object.create(null);
  const fishboneDirections:Record<Id,NonNullable<MindMap["fishboneDirection"]>>=Object.create(null);
  const mindStructureOptions:Record<Id,MindStructureOptions>=Object.create(null);
  const mindDensities:Record<Id,MindDensitySettings>=Object.create(null);
  // v9 requires a v9 reader. Keep columns with their topics so references resolve
  // before the compatibility fields of older projects are unpacked.
  const document=projectObjects(doc,object=>{
    let item=object;
    // Older readers reject unknown object fields even in v9+ documents.
    if(item.kind==="path"&&item.wireframe){
      const {wireframe,...base}=item;
      wireframes[item.id]=wireframe;item=base;
    }
    if((item.kind==="shape"||item.kind==="path")&&item.linePattern){
      const {linePattern,...base}=item;
      outlinePatterns[item.id]=linePattern;item=base;
    }
    if(item.kind==="shape"&&item.imageSettings){
      const {imageSettings,imageFrame,...base}=item;
      flowImages[item.id]={imageSettings,imageFrame};item=base;
    }
    if(item.kind==="mindmap"){
      let topics:Record<Id,Topic>|undefined;
      for(const topic of Object.values(item.topics)){
        if(!topic.image)continue;
        const {image,...base}=topic;
        (topicImages[item.id]??=Object.create(null))[topic.id]=image;
        (topics??={...item.topics})[topic.id]=base;
      }
      if(topics)item={...item,topics};
    }
    if(item.kind==="mindmap"&&item.density!==undefined){
      const {density,...base}=item;
      mindDensities[item.id]=density;item=base;
    }
    if(doc.schemaVersion>=9)return item;
    if((item.kind==="shape"||item.kind==="connector")&&item.labelFontSize!==undefined){
      const {labelFontSize,...rest}=item;flowLabelSizes[item.id]=labelFontSize;item=rest;
    }
    if((item.kind==="shape"||item.kind==="connector")&&item.labelFontWeight!==undefined){
      const {labelFontWeight,...rest}=item;flowLabelWeights[item.id]=labelFontWeight;item=rest;
    }
    if((item.kind==="shape"||item.kind==="connector")&&item.note!==undefined){
      const {note,...rest}=item;flowNotes[item.id]=note;item=rest;
    }
    if(item.kind==="mindmap"){
      if(item.structureOptions!==undefined){
        const {structureOptions,...base}=item;
        mindStructureOptions[item.id]=structureOptions;item=base;
      }
      if(item.fishboneDirection!==undefined){
        const {fishboneDirection,...base}=item;
        fishboneDirections[item.id]=fishboneDirection;item=base;
      }
      if(isStructuredMindLayout(item.layout)){
        mindLayouts[item.id]=item.layout;
        item={...item,layout:legacyMindLayout};
      }
      return packTopicFields(packMapStyle(item),topicCompletions,topicDates,topicEndDates,topicTasks,topicBranchStructures,topicBranchSides,topicNotes,topicAlignments);
    }
    if(item.kind==="shape"){
      if(item.nodeStyle!==undefined){
        const {nodeStyle,...base}=item;
        flowNodeStyles[item.id]=nodeStyle;item=base;
      }
      if(item.labelDirection!==undefined){
        const {labelDirection,...stored}=item;
        flowLabelDirections[item.id]=labelDirection;
        return stored;
      }
      return doc.scriptObjects?item:packCard(item);
    }
    if(item.kind==="connector"&&(item.linePattern||item.arrowhead)){
      const {linePattern,arrowhead,...rest}=item;
      connectorStyles[item.id]={linePattern,arrowhead};item=rest;
    }
    if(item.kind==="connector"&&(item.unedited||item.portCurve||item.autoPorts)){
      if(item.autoPorts==="from"||item.autoPorts==="both")autoFrom.push(item.id);
      if(item.autoPorts==="to"||item.autoPorts==="both")autoTo.push(item.id);
      if(item.unedited)uneditedConnectors.push(item.id);
      if(item.portCurve)portCurves.push(item.id);
      const {unedited,portCurve,autoPorts,...stored}=item;return stored;
    }
    if(item.kind==="image"&&item.shadow===false){
      shadowlessImages.push(item.id);const {shadow,...stored}=item;return stored;
    }
    return item;
  });
  const result=JSON.stringify({format:PROJECT_NAME,version:1,document,assets,...readProjectNames(names),...(Object.keys(flowLabelSizes).length?{flowLabelSizes}:{}),
    ...(Object.keys(connectorStyles).length?{connectorStyles}:{}),
    ...(Object.keys(outlinePatterns).length?{outlinePatterns}:{}),
    ...(Object.keys(wireframes).length?{wireframes}:{}),
    ...(Object.keys(flowLabelWeights).length?{flowLabelWeights}:{}),
    ...(Object.keys(flowLabelDirections).length?{flowLabelDirections}:{}),
    ...(Object.keys(flowNodeStyles).length?{flowNodeStyles}:{}),
    ...(Object.keys(flowImages).length?{flowImages}:{}),
    ...(Object.keys(topicImages).length?{topicImages}:{}),
    ...(Object.keys(topicCompletions).length?{topicCompletions}:{}),...(Object.keys(mindLayouts).length?{mindLayouts}:{}),
    ...(Object.keys(topicDates).length?{topicDates}:{}),
    ...(Object.keys(topicTasks).length?{topicTasks}:{}),
    ...(Object.keys(topicEndDates).length?{topicEndDates}:{}),
    ...(Object.keys(topicBranchStructures).length?{topicBranchStructures}:{}),
    ...(Object.keys(topicBranchSides).length?{topicBranchSides}:{}),
    ...(Object.keys(topicAlignments).length?{topicAlignments}:{}),
    ...(Object.keys(topicNotes).length?{topicNotes}:{}),...(Object.keys(flowNotes).length?{flowNotes}:{}),
    ...(Object.keys(fishboneDirections).length?{fishboneDirections}:{}),
    ...(Object.keys(mindStructureOptions).length?{mindStructureOptions}:{}),
    ...(Object.keys(mindDensities).length?{mindDensities}:{}),
    ...(uneditedConnectors.length?{uneditedConnectors}:{}),...(shadowlessImages.length?{shadowlessImages}:{}),...(portCurves.length?{portCurves}:{}),
    ...(autoFrom.length?{autoFrom}:{}),...(autoTo.length?{autoTo}:{})});
  if(!fitsProjectBytes(result))throw new Error("项目过大。");
  return result;
}
export function decodeProject(json:string):ProjectPackage {
  if(json.length>MAX_PROJECT_CHARS)throw new Error("项目过大。");
  const data=JSON.parse(json) as unknown;
  if(isRecord(data)&&data.format===PROJECT_NAME&&data.version===EDITABLE_PROJECT_VERSION){
    const {document,payload}=readEditableBoard(data);
    return {document,assets:readAssets(document,payload),...readProjectNames(data),encoding:"editable"};
  }
  if(data&&typeof data==="object"&&"schemaVersion" in data){
    // M1/M2A demo snapshots had no image data. Do not accept broken external references.
    const doc=readProjectDocument(data);
    if(Object.keys(doc.assets).length)throw new Error("旧格式没有可恢复的图片数据。");
    return {document:doc,assets:[]};
  }
  if(!data||typeof data!=="object"||!("format" in data)||data.format!==PROJECT_NAME||
      !("version" in data)||data.version!==1||!("document" in data)||!("assets" in data)||
      !data.assets||typeof data.assets!=="object"||Array.isArray(data.assets))throw new Error("不支持此项目格式。");
  const doc=readLegacyDocument(data);
  return {document:doc,assets:readAssets(doc,data.assets as Record<Id,unknown>),...readProjectNames(data)};
}

// Also used after isolating damaged v1 records. Keep the exact same legacy
// field ordering and reference checks in both readers.
export function readLegacyDocument(data:Record<string,unknown>):BoardDocument {
  const unpacked=readProjectDocument(data.document,"uneditedConnectors" in data?data.uneditedConnectors:undefined,
    "shadowlessImages" in data?data.shadowlessImages:undefined,"portCurves" in data?data.portCurves:undefined,
    "autoFrom" in data?data.autoFrom:undefined,"autoTo" in data?data.autoTo:undefined,"flowLabelSizes" in data?data.flowLabelSizes:undefined);
  const weighted=unpackFlowLabelWeights(unpacked,"flowLabelWeights" in data?data.flowLabelWeights:undefined);
  const directed=unpackFlowLabelDirections(weighted,"flowLabelDirections" in data?data.flowLabelDirections:undefined);
  const nodes=unpackFlowNodeStyles(directed,"flowNodeStyles" in data?data.flowNodeStyles:undefined);
  const layouts=unpackMindLayouts(nodes,"mindLayouts" in data?data.mindLayouts:undefined);
  const fishbone=unpackFishboneDirections(layouts,"fishboneDirections" in data?data.fishboneDirections:undefined);
  const structures=unpackMapOptions(fishbone,"mindStructureOptions" in data?data.mindStructureOptions:undefined,"structureOptions",isMindStructureOptions);
  const styles=unpackMapOptions(structures,"mindDensities" in data?data.mindDensities:undefined,"density",isMindDensitySettings);
  const completed=unpackTopicField(styles,"topicCompletions" in data?data.topicCompletions:undefined,"completed",(value,topic)=>typeof value==="boolean"&&(!value||!topic.task?.progress),"工程中的脑图完成记录无效。");
  const dated=unpackTopicField(completed,"topicDates" in data?data.topicDates:undefined,"date",value=>calendarDay(value)!==undefined,"工程中的脑图日期无效。");
  const ranged=unpackTopicField(dated,"topicEndDates" in data?data.topicEndDates:undefined,"endDate",(value,topic)=>validDateRange(topic.date,value),"工程中的脑图结束日期无效。");
  const tasks=unpackTopicField(ranged,"topicTasks" in data?data.topicTasks:undefined,"task",validTask,"工程中的甘特图任务无效。");
  if("topicTasks" in data)assertDocument(tasks);
  if("topicStructureData" in data)throw new Error("不支持此工程中的脑图表格数据。");
  const branches=unpackTopicField(tasks,"topicBranchStructures" in data?data.topicBranchStructures:undefined,"branchStructure",isMindBranchStructure,"工程中的子分支结构无效。");
  const sided=unpackTopicField(branches,"topicBranchSides" in data?data.topicBranchSides:undefined,"side",value=>value==="left"||value==="right","工程中的子分支方向无效。");
  if("topicBranchSides" in data)assertDocument(sided);
  const noted=unpackTopicField(sided,"topicNotes" in data?data.topicNotes:undefined,"note",validElementNote,"工程中的主题备注无效。");
  const aligned=unpackTopicField(noted,"topicAlignments" in data?data.topicAlignments:undefined,"align",isTextAlign,"工程中的主题文字对齐无效。");
  const pictured=unpackTopicField(aligned,"topicImages" in data?data.topicImages:undefined,"image",value=>isTopicImage(value,aligned.assets),"工程中的脑图图片或资源引用无效。");
  const shapes=unpackFlowImages(pictured,"flowImages" in data?data.flowImages:undefined);
  const outlines=unpackOutlinePatterns(shapes,"outlinePatterns" in data?data.outlinePatterns:undefined);
  const frames=unpackWireframes(outlines,"wireframes" in data?data.wireframes:undefined);
  const lines=unpackConnectorStyles(frames,"connectorStyles" in data?data.connectorStyles:undefined);
  const doc=unpackFlowNotes(lines,"flowNotes" in data?data.flowNotes:undefined);
  return doc;
}
function unpackFlowImages(doc:BoardDocument,stored:unknown):BoardDocument{
  if(stored===undefined)return doc;
  const error="工程中的流程节点图片设置或对象引用无效。";
  if(!isRecord(stored))throw new Error(error);
  const objects={...doc.objects};
  for(const [id,settings] of Object.entries(stored)){
    const item=objectById(doc,id);
    if(item?.kind!=="shape"||item.imageSettings||!isRecord(settings)||!("imageSettings" in settings)||
      Object.keys(settings).some(key=>key!=="imageSettings"&&key!=="imageFrame"))throw new Error(error);
    objects[id]={...item,...settings};
  }
  const next={...doc,objects};
  assertDocument(next);
  return freezeData(next);
}
function unpackWireframes(doc:BoardDocument,stored:unknown):BoardDocument{
  if(stored===undefined)return doc;
  const error="工程中的原型外框或内容引用无效。";
  if(!isRecord(stored))throw new Error(error);
  const objects:Record<Id,unknown>={...doc.objects};
  for(const [id,wireframe] of Object.entries(stored)){
    const item=objectById(doc,id);
    if(item?.kind!=="path"||item.wireframe)throw new Error(error);
    objects[id]={...item,wireframe};
  }
  const next={...doc,objects};
  assertDocument(next);
  return freezeData(next);
}
function unpackOutlinePatterns(doc:BoardDocument,patterns:unknown):BoardDocument{
  if(patterns===undefined)return doc;
  if(!isRecord(patterns))throw new Error("工程中的轮廓线型无效。");
  const objects={...doc.objects};
  for(const [id,linePattern] of Object.entries(patterns)){
    const item=objectById(doc,id);
    if(!item||item.kind!=="shape"&&item.kind!=="path"||isCard(item)||linePattern!=="solid"&&linePattern!=="dashed"||
        item.linePattern&&item.linePattern!==linePattern)throw new Error("工程中的轮廓线型或对象引用无效。");
    objects[id]={...item,linePattern};
  }
  return freezeData({...doc,objects});
}
function unpackConnectorStyles(doc:BoardDocument,styles:unknown):BoardDocument{
  if(styles===undefined)return doc;
  const error="工程中的连线样式或对象引用无效。";
  if(!isRecord(styles))throw new Error(error);
  const objects={...doc.objects};
  for(const [id,style] of Object.entries(styles)){
    const item=objectById(doc,id);
    if(item?.kind!=="connector"||!isRecord(style)||Object.keys(style).some(key=>key!=="linePattern"&&key!=="arrowhead"))throw new Error(error);
    const {linePattern,arrowhead}=style;
    if(linePattern!==undefined&&(!connectorPatterns.some(p=>p===linePattern)||item.linePattern&&item.linePattern!==linePattern)||
       arrowhead!==undefined&&(!connectorHeads.some(h=>h===arrowhead)||item.arrowhead&&item.arrowhead!==arrowhead))throw new Error(error);
    objects[id]={...item,...style};
  }
  return freezeData({...doc,objects});
}
function unpackFlowNotes(doc:BoardDocument,notes:unknown):BoardDocument{
  if(notes===undefined)return doc;
  const error="工程中的流程备注或对象引用无效。";
  if(!isRecord(notes))throw new Error(error);
  const objects={...doc.objects};
  for(const [id,note] of Object.entries(notes)){
    const item=objectById(doc,id);
    if(!validElementNote(note)||(item?.kind!=="connector"&&(item?.kind!=="shape"||isCard(item)))||
      (item.note!==undefined&&item.note!==note))throw new Error(error);
    objects[id]={...item,note};
  }
  return freezeData({...doc,objects});
}
function unpackFlowLabelWeights(doc:BoardDocument,weights:unknown):BoardDocument{
  if(weights===undefined)return doc;
  if(!isRecord(weights))throw new Error("工程中的流程标签字重表无效。");
  const objects={...doc.objects};
  for(const [id,labelFontWeight] of Object.entries(weights)){
    const item=objectById(doc,id);
    if(!isTextWeight(labelFontWeight)||!item||(item.kind!=="connector"&&(item.kind!=="shape"||item.content))||
      (item.labelFontWeight!==undefined&&item.labelFontWeight!==labelFontWeight))throw new Error("工程中的流程标签字重或对象引用无效。");
    objects[id]={...item,labelFontWeight};
  }
  return freezeData({...doc,objects});
}
function unpackFlowLabelDirections(doc:BoardDocument,directions:unknown):BoardDocument{
  if(directions===undefined)return doc;
  if(!isRecord(directions))throw new Error("工程中的流程标签方向表无效。");
  const objects={...doc.objects};
  for(const [id,direction] of Object.entries(directions)){
    const item=objectById(doc,id);
    if(!isFlowLabelDirection(direction)||item?.kind!=="shape"||item.content||
      (item.labelDirection!==undefined&&item.labelDirection!==direction))throw new Error("工程中的流程标签方向或对象引用无效。");
    objects[id]={...item,labelDirection:direction};
  }
  return freezeData({...doc,objects});
}
function unpackFlowNodeStyles(doc:BoardDocument,styles:unknown):BoardDocument{
  if(styles===undefined)return doc;
  if(!isRecord(styles))throw new Error("工程中的流程节点样式表无效。");
  const objects={...doc.objects};
  for(const [id,style] of Object.entries(styles)){
    const item=objectById(doc,id);
    if(!isFlowNodeStyle(style)||item?.kind!=="shape"||item.content||item.nodeStyle!==undefined)
      throw new Error("工程中的流程节点样式或对象引用无效。");
    objects[id]={...item,nodeStyle:style};
  }
  return freezeData({...doc,objects});
}
function readAssets(doc:BoardDocument,payload:Record<Id,unknown>):AssetPayload[]{
  const keys=Object.keys(payload);
  if(keys.length!==Object.keys(doc.assets).length)throw new Error("项目图片清单不一致。");
  let total=0;
  const assets:AssetPayload[]=[];
  for(const id of keys){
    if(!Object.hasOwn(doc.assets,id))throw new Error("项目包含未知图片数据。");
    const meta=doc.assets[id],bytes=decodeBase64(payload[id],Math.min(assetByteLimit(meta),MAX_TOTAL_ASSET_BYTES-total));
    total+=bytes.length;
    if(total>MAX_TOTAL_ASSET_BYTES)throw new Error("项目图片总容量超过 48 MiB。");
    assertAsset(meta,bytes);
    assets.push({ meta,bytes });
  }
  return assets;
}
