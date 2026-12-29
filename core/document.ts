import type {AttachmentReference} from "./attachment-reference.ts";
import type {InkGeometry} from "./ink.ts";
import { localToWorld, PORT_IDS, portWorld } from "./geometry.ts";
import type { Box, Point, PortId, ShapeKind } from "./geometry.ts";
import { hasIntegerGeometry, migrateObjectGeometry, restoreConnectorSpan } from "./document-grid.ts";
import {isTextWeight,isTextFamily,type TextFamily} from "./text-style.ts";
import {calendarDay,validDateRange} from "./calendar-date.ts";
import {isMindStructureOptions} from "./mind-structure.ts";
import type {MindStructureOptions} from "./mind-structure.ts";
import {isId} from "./id.ts";
import type {WebSource} from "./web.ts";
import {validAutomation,markAutomationChecked,type Automation} from "./automation.ts";
import {validScriptIdentities,type ScriptIdentities} from "./script-identities.ts";
import {componentName,moduleName,validScriptLibrary,type ScriptLibrary} from "./script-library.ts";
import {stabilize} from "./binding-keys.ts";
import {validWork,validInteraction} from "./interactions.ts";
import type {Work,Interaction} from "./interactions.ts";
export {isId} from "./id.ts";
import {checkLinks,validTaskMembers,type TaskMember} from "./task-links.ts";
import type {TimerObject} from "./timer.ts";
import type {CalendarObject} from "./calendar.ts";
import {validCardStyle} from "./card.ts";
import type {CardStyle} from "./card.ts";
import type {GanttObject as CanvasGanttObject} from "./gantt.ts";
import type {TableObject} from "./table.ts";
import type {TextFace,TextPaint,TextWeight} from "./text-style.ts";
import type {SectionObject} from "./section.ts";
import {taskOrder,validTask,type TopicTask} from "./topic-task.ts";
import {
  allowedKeys,has,inList,inRange,isBox,isPoint,isRecord,reportUnknownFields,type AddIssue,type RecordValue,
  IMAGE_MIMES,FILE_ASSET_MIME,MAX_BOARD_INK_SAMPLES,MAX_BOARD_PATH_VERTICES,
  isTopicAppearance,isTopicImage,validAttachmentName,validBoardTransform,validElementNote,validFlowLabelSize,
  validateAssets,validateAttachment,validateCalendar,validateGantt,validateImage,validateInk,validatePath,
  validateSection,validateShape,validateTable,validateText,validateTimer,
} from "./document-fields.ts";
export {
  FILE_ASSET_MIME,IMAGE_MIMES,MAX_ATTACHMENT_NAME,MAX_BOARD_INK_SAMPLES,MAX_BOARD_PATH_VERTICES,
  MAX_ELEMENT_NOTE,MAX_FLOW_LABEL_SIZE,MAX_PATH_STROKE,MAX_PATH_VERTICES,MAX_SHAPE_STROKE,MAX_TOPIC_STROKE,
  MAX_TOPIC_WIDTH,MIN_FLOW_LABEL_SIZE,MIN_TOPIC_WIDTH,has,isBox,isFlowLabelDirection,isFlowNodeStyle,isHexPaint,
  isNodeImageSettings,isPoint,isRecord,isTextAlign,isTopicAppearance,isTopicImage,validAttachmentName,
  validBoardTransform,validElementNote,validFlowLabelSize,validPathGeometry,validSectionBox,
} from "./document-fields.ts";

export type Id = string;
export const TOPIC_PORT_IDS = ["east", "west"] as const;
export type PortAnchor = Readonly<{kind:"anchor";objectId:Id;portId:PortId;topicId?:Id;relative?:never;along?:never}>;
/** Boxes store local fractions, unframed paths and ink store offsets from their origin.
 * A point on another line uses the fraction of its routed length. */
export type ObjectAnchor = Readonly<{kind:"anchor";objectId:Id;portId?:never;topicId?:never} & (
  {relative:Point;along?:never} | {along:number;relative?:never}
)>;
export type Anchor = PortAnchor | ObjectAnchor;
export type Endpoint = Anchor | Readonly<{ kind: "free"; point: Point }>;
export type FlowLabelDirection="horizontal"|"vertical";
type FlowLabelStyle=Readonly<{fontFamily?:TextFamily;labelFontSize?:number;labelFontWeight?:TextWeight}>;
type ElementNote=Readonly<{note?:string}>;
export type FlowNodeStyle=Readonly<{align?:TextObject["align"];verticalAlign?:"top"|"middle"|"bottom";textColor?:string;keepFill?:true}>;
export type NodeImageSettings=Readonly<{only?:true;size?:"small"|"medium"|"large";width?:number}>;
/** Layout can measure a topic without a board. The stored dimensions must match its asset. */
export type TopicImage=NodeImageSettings&Readonly<{assetId:Id;pixelWidth:number;pixelHeight:number}>;
export type OutlinePattern="solid"|"dashed";
export type ShapeObject = Box & FlowLabelStyle & ElementNote & Readonly<{ kind: "shape"; id: Id; shape: ShapeKind; cornerRadius: number; fill: string; stroke: string; strokeWidth?: number; linePattern?:OutlinePattern; label: string; labelDirection?:FlowLabelDirection; nodeStyle?:FlowNodeStyle; content?:CardStyle; assetId?:Id; imageSettings?:NodeImageSettings; imageFrame?:Readonly<{width:number;height:number}> }>;
export const flowLabelDefaults={shape:{size:13,weight:700},connector:{size:10,weight:560}} as const;
export type CardObject=ShapeObject & Readonly<{content:CardStyle}>;
export function isCard(item:BoardObject|undefined):item is CardObject{return item?.kind==="shape"&&item.content!==undefined;}
// The v9/v10 chart stores its task references on its shape. Preserve that
// encoding while treating the chart as a distinct object in editing and JS.
export type GanttObject=ShapeObject&Readonly<{interaction:Interaction&{kind:"gantt"}}>;
export function isGantt(item?:BoardObject):item is GanttObject{
  return item?.kind==="shape"&&!item.content&&!item.assetId&&item.interaction?.kind==="gantt"&&!item.interaction.sourceTopic;
}
export const DEFAULT_SHAPE_STROKE = 1.3;
export type TextObject = Box & TextFace & TextPaint & Readonly<{ kind: "text"; id: Id; text: string; fontSize: number; align: "left" | "center" | "right"; heightMode?: "fixed" }>;
export type ImageObject = Box & Readonly<{ kind: "image"; id: Id; assetId: Id; lockAspect?: false; shadow?: false }>;
export type ImageAsset = Readonly<{ id: Id; mime: typeof IMAGE_MIMES[number]; pixelWidth: number; pixelHeight: number }>;
export type FileAsset=Readonly<{id:Id;mime:typeof FILE_ASSET_MIME;byteLength:number}>;
export type BoardAsset=ImageAsset|FileAsset;
export const isImageAsset=(asset:BoardAsset|undefined):asset is ImageAsset=>Boolean(asset&&asset.mime!==FILE_ASSET_MIME);
export type AttachmentObject=Box&Readonly<{kind:"attachment";id:Id;name:string}&(
  {assetId:Id;web?:WebSource;reference?:never}|{reference:AttachmentReference;assetId?:never;web?:never})>;
export const connectorPatterns=["solid","dashed","dotted","dashDot"] as const;
export const connectorHeads=["triangle","open","stealth","diamond"] as const;
export type Connector = FlowLabelStyle & ElementNote & Readonly<{
  kind: "connector"; id: Id; from: Endpoint; to: Endpoint;
  routing: "straight" | "orthogonal" | "curve";
  /** Curves authored with port tangents. Earlier curves use their original spline. */
  portCurve?: true;
  /** Ports chosen by expansion or proximity. A user can fix either end by rebinding it. */
  autoPorts?:"from"|"to"|"both";
  waypoints: readonly Point[]; label: string; arrow: "none" | "start" | "end" | "both"; stroke: string; strokeWidth?: number;
  linePattern?:typeof connectorPatterns[number]; arrowhead?:typeof connectorHeads[number];
  /** Set at creation. Absent on edited connectors and in projects with unknown edit history. */
  unedited?: true;
}>;
export const DEFAULT_CONNECTOR_STROKE=1.65;
export const MAX_CONNECTOR_STROKE=64;
export type TopicAppearance = Readonly<{fontFamily?:TextFamily;fill?:string;textColor?:string;align?:TextObject["align"];stroke?:string;strokeWidth?:number;width?:number}>;
export type Topic = ElementNote & Readonly<{ id: Id; text: string; childIds: readonly Id[]; collapsed: boolean; side?: "left" | "right"; appearance?:TopicAppearance; image?:TopicImage; completed?:boolean; date?:string; endDate?:string; work?:Work; task?:TopicTask; branchStructure?:MindBranchStructure }>;
export type MindSkin="rounded"|"square"|"capsule";
export const DIRECTIONAL_MIND_LAYOUTS=["left","right","balanced"] as const;
export const STRUCTURED_MIND_LAYOUTS=["tree","logic","org","bracket","grid","fishbone","timeline"] as const;
export const MIND_LAYOUTS=[...DIRECTIONAL_MIND_LAYOUTS,...STRUCTURED_MIND_LAYOUTS] as const;
export type DirectionalMindLayout=typeof DIRECTIONAL_MIND_LAYOUTS[number];
export type StructuredMindLayout=typeof STRUCTURED_MIND_LAYOUTS[number];
export type SelectableMindLayout=typeof MIND_LAYOUTS[number];
/** Authoring default. Keep the serialized fallback for older projects independent. */
export const DEFAULT_MIND_LAYOUT="right" as const satisfies SelectableMindLayout;
export type MindLayout=SelectableMindLayout;
export const isDirectionalMindLayout=(value:unknown):value is DirectionalMindLayout=>inList(value,DIRECTIONAL_MIND_LAYOUTS);
export const isStructuredMindLayout=(value:unknown):value is StructuredMindLayout=>inList(value,STRUCTURED_MIND_LAYOUTS);
export const isMindLayout=(value:unknown):value is SelectableMindLayout=>inList(value,MIND_LAYOUTS);
export const MIND_DENSITIES=["compact","default","loose"] as const;
export type MindDensity=typeof MIND_DENSITIES[number];
export type MindDensitySettings=Readonly<{mode?:Exclude<MindDensity,"default">;compact?:number;loose?:number}>;
export function isMindDensitySettings(value:unknown):value is MindDensitySettings{
  return isRecord(value)&&allowedKeys(value,["mode","compact","loose"])&&
    (!("mode" in value)||value.mode==="compact"||value.mode==="loose")&&
    (!("compact" in value)||inRange(value.compact,4,80))&&(!("loose" in value)||inRange(value.loose,4,80));
}
export type MindBranchStructure=Readonly<{layout:MindLayout;options?:MindStructureOptions}>;
export function isMindBranchStructure(value:unknown):value is MindBranchStructure{
  return isRecord(value)&&allowedKeys(value,["layout","options"])&&isMindLayout(value.layout)&&
    (!("options" in value)||isMindStructureOptions(value.options));
}
/** Independent annotations. topicIds never establish ownership or affect layout of the tree. */
export type MindSummary = Readonly<{id:Id;text:string;topicIds:readonly Id[];offsetY?:number;anchor?:Point}>;
export const MAX_MIND_SUMMARY_LENGTH=800;
export type MindMap = Readonly<{
  kind: "mindmap"; id: Id; origin: Point; boardTransform?:import("./similarity.ts").Similarity; rootId: Id; layout: MindLayout;
  fishboneDirection?: "left" | "right";
  structureOptions?:MindStructureOptions;
  summaries?:readonly MindSummary[];
  topics: Readonly<Record<Id, Topic>>; theme?: string; spacing?:number; density?:MindDensitySettings; scale?:number; skin?:MindSkin;branchColors?:readonly number[];
}>;
export type InkObject = InkGeometry & Readonly<{ kind:"ink"; id:Id }>;
export type CubicHandles=Readonly<{out:Point;in:Point}>;
export type WireframeContent=Readonly<{contents:readonly Id[];clip?:true}>;
export type VectorPath = Readonly<{kind:"path";id:Id;at:Point;vertices:readonly Point[];closed:boolean;stroke:string;strokeWidth:number;linePattern?:OutlinePattern;fill?:string;curves?:Readonly<Record<string,CubicHandles>>;wireframe?:WireframeContent}>;
export type BoardObject = (ShapeObject | TextObject | ImageObject | AttachmentObject | Connector | MindMap | InkObject | VectorPath | TableObject | CalendarObject | TimerObject | CanvasGanttObject | SectionObject)&Readonly<{interaction?:Interaction;taskLinks?:readonly TaskMember[]}>;
export function objectAssetId(item:BoardObject|undefined):Id|undefined{
  return item?.kind==="shape"||item?.kind==="image"||item?.kind==="attachment"?item.assetId:undefined;
}
/** Unlike objectAssetId (the object's own bitmap/file), includes document embeds. */
export function objectAssetIds(item:BoardObject|undefined):readonly Id[]{
  if(item?.kind==="attachment"&&item.web?.kind==="project"&&item.web.files.length)
    return [...new Set(item.web.files.map(f=>f.assetId))];
  if(item?.kind==="shape"&&item.content?.media)return item.content.media.map(m=>m.assetId);
  if(item?.kind==="mindmap"){
    const ids=new Set<Id>();
    for(const topic of Object.values(item.topics))if(topic.image)ids.add(topic.image.assetId);
    return [...ids];
  }
  const id=objectAssetId(item);
  return id?[id]:[];
}
/** Only unreferenced candidates can be released. Unplaced component definitions
 * own their originals just like visible objects. */
export function excludeReferencedAssets(candidates:Set<Id>,objects:Iterable<BoardObject>,
  definitions:BoardDocument["componentDefinitions"],removed?:{objects?:ReadonlySet<Id>;definition?:string}){
  for(const item of objects){
    if(removed?.objects?.has(item.id))continue;
    for(const id of objectAssetIds(item))candidates.delete(id);
    if(!candidates.size)return;
  }
  for(const [name,def] of Object.entries(definitions??{})){
    if(removed?.definition===name)continue;
    for(const id of Object.keys(def.members.assets))candidates.delete(id);
    if(!candidates.size)return;
  }
}
export const DOCUMENT_SCHEMA_VERSIONS=[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16] as const;
export type ObjectVersion=Exclude<typeof DOCUMENT_SCHEMA_VERSIONS[number],5|8>;
export type GroupMembers=Readonly<Record<Id,readonly Id[]>>;
export type FlowGroups=Readonly<{baseVersion:ObjectVersion;members:GroupMembers}>;
/** A reusable, inert board fragment. Attachments are metadata only; bytes stay in the enclosing vault. */
export type ComponentDefinition=Readonly<{kind?:"fragment";owner:Id;members:BoardDocument;labels?:Readonly<Record<string,string>>}>;
export type BoardDocument = Readonly<{
  schemaVersion:ObjectVersion|5|8; flowGroups?:FlowGroups;
  scriptObjects?:ScriptIdentities;
  scriptLibrary?:ScriptLibrary;
  automation?:Automation;
  componentDefinitions?:Readonly<Record<string,ComponentDefinition>>;
  layerLocks?:Readonly<{baseVersion:ObjectVersion;ids:readonly Id[]}>; id: Id; theme: string; objects: Readonly<Record<Id, BoardObject>>;
  assets: Readonly<Record<Id, BoardAsset>>; order: readonly Id[];
}>;

const workTrees=new WeakMap<MindMap["topics"],boolean>();
function hasWork(topics:MindMap["topics"]){
  if(!topics||typeof topics!=="object")return false;
  const known=workTrees.get(topics);
  if(known!==undefined)return known;
  const present=Object.values(topics).some(t=>t?.work!==undefined);
  if(Object.isFrozen(topics))workTrees.set(topics,present);
  return present;
}
function interactionVersion(item:BoardObject){
  const control=item.interaction;
  if(control)return control.version===2||Array.isArray(control.hotspots)&&control.hotspots.some(c=>c?.version===2)?10:9;
  if(item.kind==="table"&&item.bindingKeys||item.kind==="mindmap"&&hasWork(item.topics))return 9;
  return 1;
}
/** Minimum schema for this set of objects, including isolated clipboard selections. */
export function contentVersion(objects:Iterable<BoardObject>):ObjectVersion{
  let version:ObjectVersion=1;
  for(const item of objects){
    if(item.kind==="attachment"&&item.reference)return 16;
    if(item.kind==="mindmap"&&item.summaries)version=15;
    if(version===15)continue;
    if(item.kind==="timer")version=14;
    if(version===14)continue;
    if(item.kind==="gantt"||item.taskLinks)version=13;
    if(version===13)continue;
    if(item.kind==="calendar"){
      if(item.holidays!==undefined){version=12;continue;}
      if(version<11)version=11;continue;
    }
    if(version>=10)continue;
    const required=interactionVersion(item);
    if(required>=9){version=required;continue;}
    if(version===9)continue;
    if(item.kind==="section")version=7;
    if(item.kind==="table"&&version<6)version=6;
    else if(item.kind==="path"&&version<6){if(item.curves)version=4;else if(version<3)version=3;}
    else if(item.kind==="ink"&&version===1)version=2;
  }
  return version;
}
export const schemaForContent=(base:ObjectVersion,grouped:boolean):ObjectVersion|5=>grouped&&base<6?5:base;
export const MAX_GROUP_DEPTH=32;
export const baseSchema=(doc:BoardDocument)=>doc.flowGroups?.baseVersion??doc.layerLocks?.baseVersion??doc.schemaVersion as ObjectVersion;

/** Keep shape-only projects readable by v5–v7. Organization never changes object geometry. */
export function organization(base:ObjectVersion,objects:BoardDocument["objects"],members?:GroupMembers,locks?:readonly Id[]){
  const grouped=members&&Object.keys(members).length>0;
  const extended=Boolean(locks?.length)||grouped&&Object.values(members).some(row=>
    !Array.isArray(row)||row.some(id=>!isId(id)||objects[id]?.kind!=="shape"));
  return {schemaVersion:extended&&base<9?8 as const:schemaForContent(base,Boolean(grouped)),
    ...(grouped?{flowGroups:{baseVersion:base,members}}:{}),
    ...(locks?.length?{layerLocks:{baseVersion:base,ids:locks}}:{})};
}
export type ValidationIssue = Readonly<{ path: string; message: string }>;
export class DocumentValidationError extends Error {
  readonly issues: readonly ValidationIssue[];
  constructor(issues: readonly ValidationIssue[]) {
    super(issues.map(i => i.path + ": " + i.message).join("; "));
    this.name = "DocumentValidationError";
    this.issues = issues;
  }
}
function lookup<T>(obj: Readonly<Record<Id, T>>, key: Id): T | undefined {
  return has(obj, key) ? obj[key] : undefined;
}
export function objectById(document: BoardDocument, id: Id): BoardObject | undefined { return lookup(document.objects, id); }
export function sameAnchor(a: Endpoint | undefined, b: Endpoint | undefined): boolean {
  return a?.kind === "anchor" && b?.kind === "anchor" &&
    a.objectId === b.objectId && a.topicId === b.topicId && a.portId === b.portId &&
    a.along===b.along && a.relative?.x===b.relative?.x && a.relative?.y===b.relative?.y;
}
/** Resolve stored geometry only. Topic ports and positions along a route require layout. */
export function objectAnchorPoint(item:BoardObject|undefined,end:Anchor):Point|undefined{
  if(!item||end.topicId!==undefined||item.kind==="mindmap"||item.kind==="connector")return;
  if(end.portId)return item.kind==="shape"?portWorld(item,item.imageSettings?.only?"rect":item.shape,end.portId):undefined;
  const p=end.relative;
  if(!p)return;
  if(item.kind==="path"||item.kind==="ink")return {x:item.at.x+p.x,y:item.at.y+p.y};
  return localToWorld({x:p.x*item.width,y:p.y*item.height},item);
}
export function resolveEndpoint(document: BoardDocument, endpoint: Endpoint): Point | undefined {
  if (endpoint.kind === "free") return endpoint.point;
  return objectAnchorPoint(objectById(document, endpoint.objectId),endpoint);
}

function validateGroupMembers(rows:RecordValue,objects:RecordValue,assets:RecordValue,add:AddIssue){
  let extended=false;
  const parent=new Map<Id,Id>();
  for(const [gid,members] of Object.entries(rows)){
    const field="flowGroups.members."+gid;
    if(!isId(gid)||has(objects,gid)||has(assets,gid)||!Array.isArray(members)||members.length<2){add(field,"每组至少需要两个独立成员，组 ID 不能与对象或资源重复");continue;}
    for(const id of members){
      if(!isId(id)||parent.has(id)){add(field,"分组成员必须唯一");continue;}
      const item=lookup(objects,id);
      if(!has(rows,id)&&(!isRecord(item)||item.kind==="section"||item.kind==="connector"&&
        (!isRecord(item.from)||item.from.kind!=="free"||!isRecord(item.to)||item.to.kind!=="free"))){
        add(field,"成员应为已有对象或子组，区域框和绑定线不能作为显式成员");continue;
      }
      if(!isRecord(item)||item.kind!=="shape")extended=true;
      parent.set(id,gid);
    }
  }
  // Each child has a single parent. Bound the walk even for cyclic or hostile input.
  for(const gid of Object.keys(rows)){
    let depth=1;
    for(let p=parent.get(gid);p;p=parent.get(p)){
      if(++depth>MAX_GROUP_DEPTH){add("flowGroups.members."+gid,"不能循环嵌套或超过 "+MAX_GROUP_DEPTH+" 层");break;}
    }
  }
  return extended;
}
/** Used both at file boundaries and by metadata-only history operations on validated boards. */
export function validateOrganization(input:RecordValue,base:ObjectVersion,add:AddIssue){
  const {schemaVersion,objects,assets,flowGroups:groups,layerLocks:locks}=input;
  if(!isRecord(objects)||!isRecord(assets))return;
  const validBase=(version:unknown)=>version===base||base===1&&version===2;
  let extended=false;
  if("layerLocks" in input){
    extended=true;
    if(!isRecord(locks)||!allowedKeys(locks,["baseVersion","ids"])||!validBase(locks.baseVersion)||
       !Array.isArray(locks.ids)||!locks.ids.length||isRecord(groups)&&locks.baseVersion!==groups.baseVersion)
      add("layerLocks","锁定列表或原工程版本无效");
    else{
      const seen=new Set<Id>();
      for(const id of locks.ids){
        if(!isId(id)||!has(objects,id)||seen.has(id))add("layerLocks.ids","锁定对象必须存在且不重复");
        else seen.add(id);
      }
    }
  }
  if(schemaVersion===5||"flowGroups" in input){
    if(!isRecord(groups)||!allowedKeys(groups,["baseVersion","members"])||!isRecord(groups.members)||!Object.keys(groups.members).length){
      add("flowGroups","分组工程需要有效的成员表");
    }else{
      if(!validBase(groups.baseVersion))add("flowGroups.baseVersion","原工程版本与内容不一致");
      if(validateGroupMembers(groups.members,objects,assets,add))extended=true;
    }
  }
  if(typeof schemaVersion==="number"&&schemaVersion<9&&extended!==(schemaVersion===8))add("schemaVersion","混合分组、嵌套分组和工程锁定使用版本 8");
}
// Geometry revisions retain dictionary enumeration order, which can differ
// from stacking order. Only reuse a verified match from an owned snapshot.
const geometryKeys=new WeakMap<BoardDocument["objects"],readonly Id[]>();
/** Restore the result of the decoder's enumeration check after structured
 * cloning the private worker's validated snapshot. */
export function rememberMatchingOrder(doc:ValidatedDocument){
  geometryKeys.set(doc.objects,doc.order);
}
export function objectKeys(doc:BoardDocument){
  return geometryKeys.get(doc.objects)??Object.keys(doc.objects);
}
type GeometryDraft={copy:Record<Id,BoardObject>;offset:number};
let drafts:WeakMap<BoardDocument["objects"],GeometryDraft>|undefined;
/** One consumable table per immutable source. No mutable table escapes, even
 * if a different edit publishes the draft while preparation is suspended. */
export function* prepareGeometryCopy(doc:ValidatedDocument){
  const source=doc.objects;
  if(drafts?.has(source)||!geometryKeys.has(source)&&!Object.isFrozen(source))return;
  const keys=objectKeys(doc);
  geometryKeys.set(source,keys);
  const draft:GeometryDraft={copy:Object.create(null),offset:0};
  (drafts??=new WeakMap()).set(source,draft);
  while(draft.offset<keys.length&&drafts.get(source)===draft){
    const end=Math.min(draft.offset+512,keys.length);
    while(draft.offset<end){
      const id=keys[draft.offset++];
      draft.copy[id]=source[id];
    }
    yield;
  }
}
export function discardGeometryCopy(doc:BoardDocument){drafts?.delete(doc.objects);}
export function cloneForGeometry(doc:BoardDocument,updates:Iterable<BoardObject>){
  const source=doc.objects,keys=objectKeys(doc);
  const draft=drafts?.get(source);
  if(draft)drafts!.delete(source);
  const copy:Record<Id,BoardObject>=draft?.copy??Object.create(null);
  for(let i=draft?.offset??0;i<keys.length;i++){const key=keys[i];copy[key]=source[key];}
  for(const item of updates){
    if(!Object.hasOwn(copy,item.id))throw new Error("Geometry cannot insert objects");
    copy[item.id]=item;
  }
  if(!geometryKeys.has(source)&&Object.isFrozen(source))geometryKeys.set(source,keys);
  geometryKeys.set(copy,keys);
  return Object.freeze(copy);
}
// Only cache definitions after they have crossed the deep-freeze boundary.
// The outer asset table must be checked even when the template itself is cached.
const knownDefinitions=new WeakSet<ComponentDefinition>();
function componentNameMatches(name:string,def:RecordValue){
  return def.kind==="fragment"?componentName(name)&&allowedKeys(def,["kind","owner","members"]):
    moduleName(name)&&allowedKeys(def,["owner","members","labels"]);
}
function validateComponents(value:unknown,assets:Record<string,unknown>,add:AddIssue){
  const path="componentDefinitions";
  if(!isRecord(value)||!Object.keys(value).length||Object.keys(value).length>64)return add(path,"每板可存 1 到 64 个自定义组件");
  let count=0;
  for(const [name,def] of Object.entries(value)){
    if(!isRecord(def)||!componentNameMatches(name,def)||!isId(def.owner)||
       !isRecord(def.members)||"componentDefinitions" in def.members||"scriptLibrary" in def.members||
       !Array.isArray(def.members.order)||def.members.order.length>1000||(count+=def.members.order.length)>10000)
      return add(path,"自定义组件名称或成员无效，单套最多 1000 个对象，全板定义最多 10000 个对象");
    const d=def as ComponentDefinition;
    if(!knownDefinitions.has(d)){
      if(validateDocument(d.members).length||d.members.schemaVersion===16||!Object.hasOwn(d.members.objects,d.owner)||
          d.members.order.some(id=>d.members.objects[id].interaction?.definition))
        return add(path+"."+name,"组件定义需要完整的成员和有效的对象引用");
      if(d.kind!=="fragment"){
        const c=d.members.objects[d.owner].interaction;
        if(c?.kind!=="button"||!c.script)return add(path+"."+name,"应用组件需要独立主按钮");
        if(!/^(?:\s|\/\/[^\n]*\n)*app(?:\s|\/\/[^\n]*\n)*\(/.test(c.script!))return add(path+"."+name,"组件需要独立应用脚本");
        if("labels" in def&&(!isRecord(def.labels)||Object.entries(def.labels).some(([k,v])=>
            !Object.hasOwn(c.parameters??{},k)||typeof v!=="string"||!v.trim()||v.length>64)))
          return add(path+"."+name,"参数显示名需要对应现有参数，最多 64 字");
      }
    }
    for(const [id,meta] of Object.entries(d.members.assets)){
      if(!Object.hasOwn(assets,id)||JSON.stringify(meta)!==JSON.stringify(assets[id]))return add(path+"."+name,"组件资源不可用");
    }
  }
}

// Presence controls version diagnostics even for malformed objects. Geometry
// budgets, on the other hand, only count successfully decoded samples.
function documentUsage(){
  return {
    inkSamples:0,pathVertices:0,hasCurves:false,hasTable:false,hasSection:false,
    extendedScripts:false,hasCalendar:false,hasHolidayNames:false,hasPlan:false,
    hasTimer:false,hasSummaries:false,hasReferences:false,interactions:0,scriptBytes:0,work:false,
  };
}
type Usage=ReturnType<typeof documentUsage>;

function validateObjectBindings(raw:RecordValue,id:Id,path:string,linked:boolean,usage:Usage,add:AddIssue){
  let obj=raw;
  if(linked&&"interaction" in raw){
    const {interaction,...base}=raw;obj=base;
    if(!validInteraction(interaction)||interaction.kind!=="hotspot"&&(raw.kind!=="shape"||"content" in raw))
      add(path+".interaction","控件或联动配置无效");
    else{
      if(interaction.version===2)usage.extendedScripts=true;
      if(interaction.links&&interaction.links.some(({cell})=>cell.id!==id||raw.kind!=="table"))
        add(path,"绑定单元格应属于当前表格");
      if(interaction.script)usage.scriptBytes+=new TextEncoder().encode(interaction.script).length;
      if(interaction.hotspots){
        if(raw.kind!=="mindmap")add(path+".interaction","多个主题动作只能用于脑图");
        for(const c of interaction.hotspots){
          if(c.version===2)usage.extendedScripts=true;
          usage.interactions++;
          if(c.script)usage.scriptBytes+=new TextEncoder().encode(c.script).length;
        }
      }
    }
    usage.interactions++;
  }
  // Attachments from older projects may still carry a font override. Readers
  // discard it, while validation keeps accepting those files for compatibility.
  if((obj.kind==="calendar"||obj.kind==="section"||obj.kind==="attachment")&&
      "fontFamily" in obj&&!isTextFamily(obj.fontFamily))add(path+".fontFamily","invalid font");
  if("taskLinks" in obj){
    usage.hasPlan=true;
    if(!validTaskMembers(obj as unknown as BoardObject))add(path+".taskLinks","任务绑定无效");
    const {taskLinks,...base}=obj;obj=base;
  }
  return obj;
}

function validateMindMap(obj:RecordValue,path:string,assets:RecordValue,add:AddIssue){
  reportUnknownFields(obj,["id", "kind", "origin", "boardTransform", "rootId", "layout", "topics", "theme","spacing","density","scale","skin","branchColors","fishboneDirection","structureOptions","summaries"],path,add);
  if("boardTransform" in obj&&!validBoardTransform(obj.boardTransform))add(path+".boardTransform","脑图画布变换无效");
  if(!isMindLayout(obj.layout))add(path+".layout","不支持此脑图布局");
  if (!isPoint(obj.origin) || (obj.theme !== undefined && typeof obj.theme !== "string") ||
    obj.fishboneDirection!==undefined&&!inList(obj.fishboneDirection,["left","right"])||
    obj.structureOptions!==undefined&&!isMindStructureOptions(obj.structureOptions)||
    obj.density!==undefined&&!isMindDensitySettings(obj.density)||
    obj.spacing!==undefined&&!inRange(obj.spacing,4,80)||obj.scale!==undefined&&!inRange(obj.scale,.5,2)||
    obj.skin!==undefined&&!inList(obj.skin,["rounded","square","capsule"])) add(path, "invalid mind map origin or style");
  return validateTree(obj,path,add,assets);
}

function validateCardMedia(obj:RecordValue,path:string,assets:RecordValue,add:AddIssue){
  if(validCardStyle(obj.content))for(const m of obj.content.media??[]){
    const asset=has(assets,m.assetId)?assets[m.assetId]:undefined;
    if(!validAttachmentName(m.name)||!isRecord(asset)||(asset.mime===FILE_ASSET_MIME?
      m.width!==undefined:asset.pixelWidth!==m.width||asset.pixelHeight!==m.height))
      add(path+".content.media",obj.content.kind==="tier"?"missing or inconsistent tier image":"missing or inconsistent Markdown resource");
  }
}

function validateObjects(objects:RecordValue,keys:Id[],assets:RecordValue,ordered:Set<Id>,version:number,errors:ValidationIssue[],add:AddIssue){
  const usage=documentUsage(),validShapes=new Set<Id>(),followed=new Set<Id>();
  const connectors: Array<readonly [Id, RecordValue]> = [];
  const imageRef=(id:unknown)=>isId(id)&&has(assets,id)&&isRecord(assets[id])&&inList(assets[id].mime,IMAGE_MIMES);
  for (const id of keys) {
    const raw=objects[id];
    const path = "objects." + id;
    if (!ordered.has(id)) add(path, "object absent from order");
    if (!isId(id) || !isRecord(raw) || raw.id !== id) { add(path, "invalid or mismatched object id"); continue; }
    const obj=validateObjectBindings(raw,id,path,version>=9,usage,add);
    switch(obj.kind){
      case "shape":{
        const count=errors.length;
        validateShape(obj,path,add,imageRef);
        if(errors.length===count)validateCardMedia(obj,path,assets,add);
        if(errors.length===count)validShapes.add(id);
        break;
      }
      case "text":validateText(obj,path,add);break;
      case "timer":
        usage.hasTimer=true;
        validateTimer(obj,path,add,raw);
        break;
      case "calendar":
        usage.hasCalendar=true;
        if("holidays" in obj)usage.hasHolidayNames=true;
        validateCalendar(obj,path,add);
        break;
      case "gantt":
        usage.hasPlan=true;
        validateGantt(obj,path,add,version);
        break;
      case "table":
        usage.hasTable=true;
        if("bindingKeys" in obj)usage.work=true;
        validateTable(obj,path,add,version);
        break;
      case "section":
        usage.hasSection=true;
        validateSection(obj,path,add,version);
        break;
      case "image":validateImage(obj,path,add,imageRef);break;
      case "attachment":
        if("reference" in obj)usage.hasReferences=true;
        validateAttachment(obj,path,add,assets);
        break;
      case "path":{
        const vertices=validatePath(obj,path,add,version,ordered,followed);
        usage.pathVertices+=vertices;
        if(vertices&&"curves" in obj)usage.hasCurves=true;
        break;
      }
      case "ink":usage.inkSamples+=validateInk(obj,path,add,version);break;
      case "connector":connectors.push([id,obj]);break;
      case "mindmap":
        if("summaries" in obj)usage.hasSummaries=true;
        if(validateMindMap(obj,path,assets,add))usage.work=true;
        break;
      default:add(path,"unknown object kind");
    }
  }
  return {usage,validShapes,connectors};
}

function requiredVersion(usage:Usage):ObjectVersion{
  if(usage.hasReferences)return 16;
  if(usage.hasSummaries)return 15;
  if(usage.hasTimer)return 14;
  if(usage.hasPlan)return 13;
  if(usage.hasHolidayNames)return 12;
  if(usage.hasCalendar)return 11;
  if(usage.extendedScripts)return 10;
  if(usage.work||usage.interactions)return 9;
  if(usage.hasSection)return 7;
  if(usage.hasTable)return 6;
  if(usage.hasCurves)return 4;
  if(usage.pathVertices)return 3;
  return usage.inkSamples?2:1;
}

function validateVersion(input:RecordValue,version:number,usage:Usage,add:AddIssue){
  const base=requiredVersion(usage);
  // A higher feature supersedes lower version requirements. Still report
  // a declared version that lacks its feature before the lower mismatch.
  for(const [level,message] of [
    [16,"附件引用使用版本 16"],
    [15,"脑图概要使用版本 15"],
    [14,"计时器使用版本 14"],
    [13,"任务绑定和画布甘特图使用版本 13"],
  ] as const){
    if(base<=level&&(base===level)!==(version===level))add("schemaVersion",message);
  }
  if(base<=12&&(usage.hasCalendar!==(version>=11)||usage.hasHolidayNames!==(version===12)))
    add("schemaVersion","日历使用版本 11，日期标注使用版本 12");
  if(base<11&&((base>=9)!==(version>=9)||usage.extendedScripts!==(version===10))||usage.interactions>10000||usage.scriptBytes>2*1024*1024)
    add("schemaVersion","联动使用版本 9，扩展脚本与表格映射使用版本 10，每板最多一万个控件和 2 MiB 脚本");
  if(version>=5)validateOrganization(input,base,add);
  if(version===4&&!usage.hasCurves)add("schemaVersion","版本 4 必须含有三次贝塞尔段");
  if(version===3&&usage.pathVertices===0)add("schemaVersion","version 3 requires a vector path");
  if(usage.pathVertices>MAX_BOARD_PATH_VERTICES)add("objects","path vertex budget exceeded");
  if(usage.inkSamples>MAX_BOARD_INK_SAMPLES)add("objects","ink sample budget exceeded");
}

function validateOrder(order:unknown[],objects:RecordValue,add:AddIssue){
  const ordered = new Set<Id>();
  for (const id of order) {
    if (!isId(id) || !has(objects, id)) { add("order", "unknown object id"); continue; }
    if (ordered.has(id)) add("order", "duplicate object " + id);
    ordered.add(id);
  }
  return ordered;
}

function validateDocumentFields(input:RecordValue,version:number,add:AddIssue){
  if (!isId(input.id)) add("id", "invalid id");
  if (!allowedKeys(input, ["schemaVersion", "id", "theme", "objects", "assets", "order","scriptObjects","scriptLibrary","automation","componentDefinitions",...(version>=5?["flowGroups"]:[]),...(version>=8?["layerLocks"]:[])])) add("$", "unexpected document fields");
  if("scriptLibrary" in input&&!validScriptLibrary(input.scriptLibrary))add("scriptLibrary","代码库名称或源码无效，最多 64 个模块，每个最多 16 KiB");
  if (typeof input.theme !== "string") add("theme", "expected theme token");
}

function validateStructure(input: unknown,owned=false): readonly ValidationIssue[] {
  const errors: ValidationIssue[] = [];
  const add = (path: string, message: string) => { errors.push({ path, message }); };
  if (!isRecord(input)) return [{ path: "$", message: "expected document object" }];
  if (!inList(input.schemaVersion,DOCUMENT_SCHEMA_VERSIONS)) return [{ path: "schemaVersion", message: "unsupported format version" }];
  validateDocumentFields(input,input.schemaVersion,add);
  if (!isRecord(input.objects) || !isRecord(input.assets) || !Array.isArray(input.order)) {
    add("$", "expected objects, assets and order collections");
    return errors;
  }
  const { objects, assets, order } = input;
  if("componentDefinitions" in input)validateComponents(input.componentDefinitions,assets,add);
  const ordered=validateOrder(order,objects,add);
  validateAssets(assets,add);
  const keys=Object.keys(objects);
  const {usage,validShapes,connectors}=validateObjects(objects,keys,assets,ordered,input.schemaVersion,errors,add);
  if(input.schemaVersion===6&&!usage.hasTable)add("schemaVersion","版本 6 需要包含表格");
  if(input.schemaVersion===7&&!usage.hasSection)add("schemaVersion","版本 7 需要包含区域框");
  if(usage.hasPlan&&!errors.length){
    try{checkLinks(objects as Record<string,BoardObject>);}
    catch(error){add("taskLinks",error instanceof Error?error.message:"任务绑定无效");}
  }
  validateVersion(input,input.schemaVersion,usage,add);
  validateConnectors(connectors,objects,validShapes,add);
  if(!errors.length&&"automation" in input&&!validAutomation(input as BoardDocument))
    add("automation","变量、程序或作用域成员无效");
  if(!errors.length&&"scriptObjects" in input&&!validScriptIdentities(input as BoardDocument))
    add("scriptObjects","编程对象编号或名称无效");
  if(owned&&!errors.length&&keys.length>=1024&&keys.length===order.length&&keys.every((k,i)=>k===order[i]))
    geometryKeys.set(objects as BoardDocument["objects"],order);
  return errors;
}

function anchorPosition(value:RecordValue,objectId:Id,item:unknown,id:Id,lineParents:Map<Id,Id[]>):ObjectAnchor|undefined{
  const {relative,along}=value;
  if(isRecord(item)&&item.kind==="connector"&&allowedKeys(value,["kind","objectId","along"])&&inRange(along,0,1)){
    const parents=lineParents.get(id)??[];
    if(!parents.includes(objectId))parents.push(objectId);
    lineParents.set(id,parents);
    return {kind:"anchor",objectId,along};
  }
  if(isRecord(item)&&allowedKeys(value,["kind","objectId","relative"])&&isPoint(relative)){
    const unframed=item.kind==="path"||item.kind==="ink";
    if(unframed?isPoint(item.at):isBox(item)&&inRange(relative.x,0,1)&&inRange(relative.y,0,1)){
      const end={kind:"anchor",objectId,relative} as const;
      if(isPoint(objectAnchorPoint(item as unknown as BoardObject,end)))return end;
    }
  }
}

function endpoint(value:unknown,id:Id,objects:RecordValue,validShapes:Set<Id>,lineParents:Map<Id,Id[]>):Endpoint|undefined{
  if(!isRecord(value))return;
  if (value.kind === "free" && allowedKeys(value, ["kind", "point"]) && isPoint(value.point)) return {kind:"free",point:value.point};
  if(value.kind!=="anchor"||!isId(value.objectId))return;
  const {objectId,portId,topicId}=value;
  const map=lookup(objects,objectId);
  const position=anchorPosition(value,objectId,map,id,lineParents);
  if(position)return position;
  if(!allowedKeys(value,["kind","objectId","portId","topicId"]))return;
  if (!has(value,"topicId") && validShapes.has(objectId) && inList(portId,PORT_IDS)) return {kind:"anchor",objectId,portId};
  if (isId(topicId) && inList(portId,TOPIC_PORT_IDS)) {
    if (isRecord(map) && map.kind === "mindmap" && isRecord(map.topics) && has(map.topics,topicId))
      return {kind:"anchor",objectId,topicId,portId};
  }
}

function validateConnectors(connectors:readonly (readonly [Id,RecordValue])[],objects:RecordValue,validShapes:Set<Id>,add:AddIssue){
  const lineParents=new Map<Id,Id[]>();
  for (const [id, link] of connectors) {
    const path = "objects." + id;
    const from=endpoint(link.from,id,objects,validShapes,lineParents);
    const to=endpoint(link.to,id,objects,validShapes,lineParents);
    if(!from)add(path+".from","endpoint must be finite or bound to a valid port or object position");
    if(!to)add(path+".to","endpoint must be finite or bound to a valid port or object position");
    reportUnknownFields(link,["id", "kind", "from", "to", "routing", "waypoints", "label","fontFamily","labelFontSize","labelFontWeight", "arrow", "stroke", "strokeWidth", "linePattern", "arrowhead", "unedited","portCurve","autoPorts","note"],path,add);
    if("note" in link&&!validElementNote(link.note))add(path+".note","invalid element note");
    if(!validConnectorStyle(link)){
      add(path, "invalid connector route or style");
    } else if (from && to) {
      const point = (end:Endpoint) => {
        if(end.kind==="free")return end.point;
        return objectAnchorPoint(objects[end.objectId] as BoardObject,end);
      };
      const a=point(from),b=point(to);
      if(a&&b?zeroLengthConnector(a,b,link.routing,link.waypoints):
        sameAnchor(from,to)&&(link.routing==="straight"||!link.waypoints.length))add(path,"zero-length connector");
    }
  }
  validateLineParents(lineParents,add);
}

function validConnectorStyle(link:RecordValue):link is RecordValue & Pick<Connector,"routing"|"waypoints">{
  return !(("fontFamily" in link&&!isTextFamily(link.fontFamily)) ||
      ("labelFontSize" in link&&!validFlowLabelSize(link.labelFontSize)) ||
      ("labelFontWeight" in link&&!isTextWeight(link.labelFontWeight)) ||
      ("linePattern" in link&&!inList(link.linePattern,connectorPatterns)) ||
      ("arrowhead" in link&&!inList(link.arrowhead,connectorHeads)) ||
      ("autoPorts" in link&&!inList(link.autoPorts,["from","to","both"])) ||
      ("portCurve" in link && (link.portCurve !== true || link.routing !== "curve")) ||
      ("unedited" in link && link.unedited !== true) ||
      !inList(link.routing, ["straight", "orthogonal", "curve"]) ||
      !inList(link.arrow, ["none", "start", "end", "both"]) ||
      typeof link.label !== "string" || typeof link.stroke !== "string" || ("strokeWidth" in link && !inRange(link.strokeWidth,.25,MAX_CONNECTOR_STROKE)) ||
      !Array.isArray(link.waypoints) || !Array.from(link.waypoints).every(isPoint));
}

function validateLineParents(lineParents:Map<Id,Id[]>,add:AddIssue){
  // Topological removal keeps even very long chains safe to validate.
  if(lineParents.size){
    const dependents=new Map<Id,Id[]>(),ready:Id[]=[];
    for(const [id,parents] of lineParents){
      for(const parent of parents)if(lineParents.has(parent)){
        const children=dependents.get(parent)??[];
        children.push(id);dependents.set(parent,children);
      }
      if(!parents.some(parent=>lineParents.has(parent)))ready.push(id);
    }
    for(const id of ready){
      lineParents.delete(id);
      for(const child of dependents.get(id)??[]){
        const parents=lineParents.get(child);
        if(parents&&!parents.some(parent=>lineParents.has(parent)))ready.push(child);
      }
    }
    if(lineParents.size)add("objects."+lineParents.keys().next().value,"cyclic connector binding");
  }
}


export function zeroLengthConnector(from:Point,to:Point,route:Connector["routing"],waypoints:readonly Point[]):boolean{
  return from.x===to.x&&from.y===to.y&&(route==="straight"||waypoints.every(p=>p.x===from.x&&p.y===from.y));
}

export function isBranchColors(value:unknown,count:number):value is readonly number[]{
  return Array.isArray(value)&&value.length===count&&value.every(n=>Number.isSafeInteger(n)&&n>=0)&&new Set(value).size===count;
}
export function isMindSummary(value:unknown,topics:object,rootId:Id):value is MindSummary{
  if(!isRecord(value)||!allowedKeys(value,["id","text","topicIds","offsetY","anchor"])||
    !isId(value.id)||has(topics,value.id)||typeof value.text!=="string"||value.text.length>MAX_MIND_SUMMARY_LENGTH||!value.text.trim()||
    "offsetY" in value&&!inRange(value.offsetY,-1e9,1e9)||!Array.isArray(value.topicIds))return false;
  const ids=new Set<Id>();
  for(const id of value.topicIds){
    if(!isId(id)||id===rootId||!has(topics,id)||ids.has(id))return false;
    ids.add(id);
  }
  // A title survives deletion of its last source. Only then does it need a fallback position.
  if(ids.size)return !("anchor" in value);
  return isPoint(value.anchor)&&Math.abs(value.anchor.x)<=1e9&&Math.abs(value.anchor.y)<=1e9;
}

type TopicChecks={work:boolean;checkTasks:boolean;validTopics:boolean};
function validateTopic(info:RecordValue,topicPath:string,add:AddIssue,assets:RecordValue,checks:TopicChecks){
  reportUnknownFields(info,["id","text","childIds","collapsed","side","appearance","image","completed","date","endDate","work","task","branchStructure","note"],topicPath,add);
  if("image" in info&&!isTopicImage(info.image,assets))add(topicPath+".image","invalid topic image or inconsistent image asset");
  if("work" in info){checks.work=true;if(!validWork(info.work))add(topicPath+".work","任务阶段或进度无效");}
  if ("appearance" in info && !isTopicAppearance(info.appearance)) add(topicPath+".appearance", "invalid topic appearance");
  if ("completed" in info && typeof info.completed !== "boolean") add(topicPath+".completed", "invalid topic completion");
  if ("task" in info) {
    if(!validTask(info.task)||info.task.progress!==undefined&&info.completed===true){
      add(topicPath+".task","invalid task data");checks.validTopics=false;
    }else if(info.task.predecessors)checks.checkTasks=true;
  }
  if ("date" in info && calendarDay(info.date)===undefined) add(topicPath+".date", "invalid topic date");
  if ("endDate" in info && (info.endDate===undefined||!validDateRange(info.date,info.endDate))) add(topicPath+".endDate", "invalid topic end date");
  if ("branchStructure" in info && !isMindBranchStructure(info.branchStructure)) add(topicPath+".branchStructure", "invalid branch structure");
  if ("note" in info && !validElementNote(info.note)) add(topicPath+".note", "invalid element note");
  if (info.side !== undefined && !inList(info.side, ["left", "right"])) add(topicPath, "invalid branch side");
}

function validateBranches(topics:RecordValue,rootId:Id,children:Map<Id,readonly Id[]>,parent:Map<Id,Id>,path:string,add:AddIssue){
  // Iterative DFS detects cycles even in malformed disconnected components.
  const visited = new Set<Id>();
  const active = new Set<Id>();
  const reachable = new Set<Id>();
  for (const start of [rootId, ...children.keys()]) {
    if (visited.has(start)) continue;
    const stack: Array<{ id: Id; exit: boolean }> = [{ id: start, exit: false }];
    while (stack.length > 0) {
      const item = stack.pop();
      if (!item) break;
      const { id, exit } = item;
      if (exit) { active.delete(id); visited.add(id); continue; }
      if (active.has(id)) { add(path + ".topics." + id, "tree cycle"); continue; }
      if (visited.has(id)) continue;
      if (start === rootId) reachable.add(id);
      active.add(id);
      stack.push({ id, exit: true });
      for (const child of children.get(id) ?? []) stack.push({ id: child, exit: false });
    }
  }
  for (const [id, info] of Object.entries(topics)) {
    if (!reachable.has(id)) add(path + ".topics." + id, "topic unreachable from root");
    // An independent sublayout owns its own set of primary branches. Keep
    // their preferences when the user temporarily chooses another layout.
    if (isRecord(info) && info.side !== undefined && parent.get(id) !== rootId) {
      const owner=topics[parent.get(id)??""];
      if (!isRecord(owner)||!isMindBranchStructure(owner.branchStructure)) add(path + ".topics." + id, "side applies only to first-level branches");
    }
  }
}

function validateTreeAppearance(map:RecordValue,topics:RecordValue,rootId:Id,path:string,add:AddIssue){
  const root=topics[rootId];
  if("summaries" in map){
    const used=new Set<Id>();
    if(!Array.isArray(map.summaries)||!map.summaries.length)add(path+".summaries","脑图概要列表无效");
    else for(const [index,summary] of map.summaries.entries()){
      if(!isMindSummary(summary,topics,rootId)||used.has(summary.id))
        add(path+".summaries."+index,"脑图概要的标识、来源、文字或位置无效");
      else used.add(summary.id);
    }
  }
  if(map.branchColors!==undefined&&(!isRecord(root)||!Array.isArray(root.childIds)||!isBranchColors(map.branchColors,root.childIds.length)))
    add(path+".branchColors","invalid branch palette assignments");
}

function validateTree(map: RecordValue, path: string, add: AddIssue,assets:Record<Id,unknown>) {
  const { topics, rootId } = map;
  if (!isRecord(topics) || !isId(rootId) || !has(topics, rootId)) {
    add(path, "missing tree root");
    return;
  }
  validateTreeAppearance(map,topics,rootId,path,add);
  const checks:TopicChecks={work:false,validTopics:true,checkTasks:false};
  const children = new Map<Id, readonly Id[]>();
  const parent = new Map<Id, Id>();
  for (const [id, info] of Object.entries(topics)) {
    const topicPath = path + ".topics." + id;
    if (!isId(id) || !isRecord(info) || info.id !== id || typeof info.text !== "string" || !Array.isArray(info.childIds) || typeof info.collapsed !== "boolean") {
      add(topicPath, "invalid topic");checks.validTopics=false;
      continue;
    }
    validateTopic(info,topicPath,add,assets,checks);
    const validKids: Id[] = [];
    for (const child of info.childIds) {
      if (!isId(child) || !has(topics, child)) { add(topicPath, "unknown child id"); continue; }
      if (child === rootId) add(topicPath, "root cannot have a parent");
      if (parent.has(child)) add(topicPath, "child appears more than once: " + child);
      parent.set(child, id);
      validKids.push(child);
    }
    children.set(id, validKids);
  }
  const {work,checkTasks,validTopics}=checks;
  if(checkTasks&&validTopics&&!taskOrder(topics as Record<Id,Topic>))add(path+".topics","missing or cyclic task predecessor");
  validateBranches(topics,rootId,children,parent,path,add);
  if(Object.isFrozen(topics))workTrees.set(topics as MindMap["topics"],work);
  return work;
}

export function validateDocument(input: unknown): readonly ValidationIssue[] {
  const issues = validateStructure(input);
  if (issues.length) return issues;
  const doc = input as BoardDocument;
  const errors: ValidationIssue[] = [];
  for (const id of doc.order) {
    const item=doc.objects[id];
    if (!hasIntegerGeometry(item)) errors.push({ path: "objects." + item.id, message: "坐标和宽高必须为整数" });
  }
  return errors;
}
declare const validatedDocument:unique symbol;
/** Owned, deeply frozen data after final structural and reference checks. */
export type ValidatedDocument=BoardDocument & {readonly [validatedDocument]:true};
export function assertDocument(input: unknown): asserts input is BoardDocument {
  const errors = validateDocument(input);
  if (errors.length) throw new DocumentValidationError(errors);
}
/** Load an owned snapshot (freshly parsed or cloned). Validate old data before converting it. */
export function readDocument(input: unknown): ValidatedDocument {
  const doc=decodeDocument(input,true);
  freezeData(doc);markAutomationChecked(doc);
  for(const def of Object.values(doc.componentDefinitions??{}))knownDefinitions.add(def);
  return doc as ValidatedDocument;
}

/** For transient checks of freshly parsed data only. Runs the complete
 * reader, including migrations, without publishing a trusted snapshot. */
export function readTransientDocument(input:unknown):BoardDocument{
  return decodeDocument(input,false);
}

function decodeDocument(input:unknown,publish:boolean):BoardDocument{
  // Earlier standalone Gantt previews used v9, since assigned to interactive controls.
  if(isRecord(input)&&input.schemaVersion===9&&isRecord(input.objects)&&Object.values(input.objects).some(o=>isRecord(o)&&o.kind==="gantt")){
    const upgraded:Record<string,unknown>={...input,schemaVersion:13};
    for(const key of ["flowGroups","layerLocks"])if(isRecord(input[key]))upgraded[key]={...input[key],baseVersion:13};
    input=upgraded;
  }
  const errors = validateStructure(input,publish);
  if (errors.length) throw new DocumentValidationError(errors);
  const doc = input as BoardDocument;
  let objects: Record<Id, BoardObject> | undefined;
  for (const id of doc.order) {
    const item=doc.objects[id];
    if (hasIntegerGeometry(item)) continue;
    objects ??= { ...doc.objects };
    objects[item.id] = migrateObjectGeometry(item);
  }
  if(doc.schemaVersion>=9){
    const linked=stabilize(objects??doc.objects);
    if(linked!==doc.objects)objects=linked;
  }
  if (!objects)return doc;
  const next = { ...doc, objects };
  for (const id of doc.order) {
    const item=objects[id];
    if (item.kind !== "connector") continue;
    const from = resolveEndpoint(next, item.from), to = resolveEndpoint(next, item.to);
    if (from && to && zeroLengthConnector(from, to, item.routing, item.waypoints)) {
      const old = doc.objects[item.id] as Connector;
      objects[item.id] = restoreConnectorSpan(item, from, resolveEndpoint(doc, old.from)!, resolveEndpoint(doc, old.to)!);
    }
  }
  assertDocument(next);
  return next;
}
export function parseDocument(json: string): BoardDocument {
  return readDocument(JSON.parse(json));
}
/** For this JSON-only document schema; snapshots can be safely shared by readers. */
export function freezeData<T>(value: T): T {
  const seen = new WeakSet<object>();
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const obj = pending.pop();
    if (typeof obj !== "object" || obj === null || seen.has(obj)) continue;
    seen.add(obj);
    for (const entry of Object.values(obj)) pending.push(entry);
    Object.freeze(obj);
  }
  return value;
}
