import {validReference,type AttachmentReference} from "./attachment-reference.ts";
import { validInkGeometry, type InkGeometry } from "./ink.ts";
import { localToWorld, PORT_IDS, portWorld } from "./geometry.ts";
import type { Box, Point, PortId, ShapeKind } from "./geometry.ts";
import { hasIntegerGeometry, migrateObjectGeometry, restoreConnectorSpan } from "./document-grid.ts";
import {isTextWeight,isTextFamily,type TextFamily} from "./text-style.ts";
import {calendarDay,validDateRange} from "./calendar-date.ts";
import {isMindStructureOptions} from "./mind-structure.ts";
import type {MindStructureOptions} from "./mind-structure.ts";
import {isId} from "./id.ts";
import {validWebSource,type WebSource} from "./web.ts";
import {validAutomation,markAutomationChecked,type Automation} from "./automation.ts";
import {validScriptIdentities,type ScriptIdentities} from "./script-identities.ts";
import {componentName,moduleName,validScriptLibrary,type ScriptLibrary} from "./script-library.ts";
import {stabilize,validAxisKeys} from "./binding-keys.ts";
import {validWork,validInteraction} from "./interactions.ts";
import type {Work,Interaction} from "./interactions.ts";
export {isId} from "./id.ts";
import {checkLinks,validTaskMembers,type TaskMember} from "./task-links.ts";
import {validTimer,type TimerObject} from "./timer.ts";
import {validCalendar,type CalendarObject} from "./calendar.ts";
import {MAX_CARD_TEXT,MAX_TODO_TEXT,validCardStyle} from "./card.ts";
import type {CardStyle} from "./card.ts";
import {validCellStyle,validTableCells,validTableWeights} from "./table.ts";
import {validGanttRange,validGanttTasks,validGanttTitle,type GanttObject as CanvasGanttObject} from "./gantt.ts";
import type {TableObject} from "./table.ts";
import type {TextFace,TextPaint,TextWeight} from "./text-style.ts";
import {SECTION_COLORS,SECTION_DESCRIPTION_LIMIT,SECTION_MAX_SIZE,SECTION_MIN,SECTION_TITLE_LIMIT} from "./section.ts";
import type {SectionObject} from "./section.ts";
import {taskOrder,validTask,type TopicTask} from "./topic-task.ts";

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
export const isFlowLabelDirection=(value:unknown):value is FlowLabelDirection=>value==="horizontal"||value==="vertical";
type FlowLabelStyle=Readonly<{fontFamily?:TextFamily;labelFontSize?:number;labelFontWeight?:TextWeight}>;
type ElementNote=Readonly<{note?:string}>;
export const MAX_ELEMENT_NOTE=4000;
export const validElementNote=(value:unknown):value is string=>
  typeof value==="string"&&value.length<=MAX_ELEMENT_NOTE&&Boolean(value.trim())&&!value.includes("\r");
export type FlowNodeStyle=Readonly<{align?:TextObject["align"];verticalAlign?:"top"|"middle"|"bottom";textColor?:string;keepFill?:true}>;
export type NodeImageSettings=Readonly<{only?:true;size?:"small"|"medium"|"large";width?:number}>;
/** Layout can measure a topic without a board. The stored dimensions must match its asset. */
export type TopicImage=NodeImageSettings&Readonly<{assetId:Id;pixelWidth:number;pixelHeight:number}>;
export type OutlinePattern="solid"|"dashed";
export type ShapeObject = Box & FlowLabelStyle & ElementNote & Readonly<{ kind: "shape"; id: Id; shape: ShapeKind; cornerRadius: number; fill: string; stroke: string; strokeWidth?: number; linePattern?:OutlinePattern; label: string; labelDirection?:FlowLabelDirection; nodeStyle?:FlowNodeStyle; content?:CardStyle; assetId?:Id; imageSettings?:NodeImageSettings; imageFrame?:Readonly<{width:number;height:number}> }>;
export const MIN_FLOW_LABEL_SIZE=8,MAX_FLOW_LABEL_SIZE=72;
export const flowLabelDefaults={shape:{size:13,weight:700},connector:{size:10,weight:560}} as const;
export const validFlowLabelSize=(v:unknown):v is number=>typeof v==="number"&&Number.isInteger(v)&&v>=MIN_FLOW_LABEL_SIZE&&v<=MAX_FLOW_LABEL_SIZE;
export type CardObject=ShapeObject & Readonly<{content:CardStyle}>;
export function isCard(item:BoardObject|undefined):item is CardObject{return item?.kind==="shape"&&item.content!==undefined;}
// The v9/v10 chart stores its task references on its shape. Preserve that
// encoding while treating the chart as a distinct object in editing and JS.
export type GanttObject=ShapeObject&Readonly<{interaction:Interaction&{kind:"gantt"}}>;
export function isGantt(item?:BoardObject):item is GanttObject{
  return item?.kind==="shape"&&!item.content&&!item.assetId&&item.interaction?.kind==="gantt"&&!item.interaction.sourceTopic;
}
export const DEFAULT_SHAPE_STROKE = 1.3;
export const MAX_SHAPE_STROKE = 256;
export type TextObject = Box & TextFace & TextPaint & Readonly<{ kind: "text"; id: Id; text: string; fontSize: number; align: "left" | "center" | "right"; heightMode?: "fixed" }>;
export const isTextAlign=(value:unknown):value is TextObject["align"]=>inList(value,["left","center","right"]);
export type ImageObject = Box & Readonly<{ kind: "image"; id: Id; assetId: Id; lockAspect?: false; shadow?: false }>;
export const IMAGE_MIMES=["image/png","image/jpeg","image/webp","image/avif","image/gif","image/bmp","image/svg+xml"] as const;
export type ImageAsset = Readonly<{ id: Id; mime: typeof IMAGE_MIMES[number]; pixelWidth: number; pixelHeight: number }>;
export const FILE_ASSET_MIME="application/octet-stream";
export type FileAsset=Readonly<{id:Id;mime:typeof FILE_ASSET_MIME;byteLength:number}>;
export type BoardAsset=ImageAsset|FileAsset;
export const isImageAsset=(asset:BoardAsset|undefined):asset is ImageAsset=>Boolean(asset&&asset.mime!==FILE_ASSET_MIME);
export type AttachmentObject=Box&Readonly<{kind:"attachment";id:Id;name:string}&(
  {assetId:Id;web?:WebSource;reference?:never}|{reference:AttachmentReference;assetId?:never;web?:never})>;
export const MAX_ATTACHMENT_NAME=255;
export const validAttachmentName=(name:unknown):name is string=>typeof name==="string"&&name.length<=MAX_ATTACHMENT_NAME&&
  Boolean(name.trim())&&name!=="."&&name!==".."&&!/[\\/\u0000-\u001f\u007f]/.test(name);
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
export const MIN_TOPIC_WIDTH=52, MAX_TOPIC_WIDTH=196, MAX_TOPIC_STROKE=8;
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
export const MAX_PATH_VERTICES=4096, MAX_BOARD_PATH_VERTICES=200_000, MAX_PATH_STROKE=64;
export const MAX_BOARD_INK_SAMPLES = 200_000;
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
    if(item.interaction){
      if(item.interaction.version===2||Array.isArray(item.interaction.hotspots)&&item.interaction.hotspots.some(c=>c?.version===2)){version=10;continue;}
      version=9;
    }
    if(version===9)continue;
    if(item.kind==="table"&&item.bindingKeys||item.kind==="mindmap"&&hasWork(item.topics)){version=9;continue;}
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
type RecordValue = Record<string, unknown>;
export type ValidationIssue = Readonly<{ path: string; message: string }>;
export class DocumentValidationError extends Error {
  readonly issues: readonly ValidationIssue[];
  constructor(issues: readonly ValidationIssue[]) {
    super(issues.map(i => i.path + ": " + i.message).join("; "));
    this.name = "DocumentValidationError";
    this.issues = issues;
  }
}
export function has(obj: object, key: PropertyKey): boolean {
  return Object.hasOwn(obj, key);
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
export function isRecord(x: unknown): x is RecordValue {
  return x !== null && typeof x === "object" && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
}
export const isHexPaint=(value:unknown):value is string=>typeof value==="string"&&/^#[0-9a-f]{6}$/i.test(value);
function inRange(value:unknown,min:number,max:number):value is number{
  return typeof value==="number"&&Number.isFinite(value)&&value>=min&&value<=max;
}
function validImageOptions(value:RecordValue){
  return (!("only" in value)||value.only===true)&&(!("size" in value)||inList(value.size,["small","medium","large"]))&&
    (!("width" in value)||!("size" in value)&&inRange(value.width,1,1600));
}
export function isNodeImageSettings(value:unknown):value is NodeImageSettings{
  return isRecord(value)&&allowedKeys(value,["only","size","width"])&&validImageOptions(value);
}
export function isTopicImage(value:unknown,assets:Record<Id,unknown>):value is TopicImage{
  if(!isRecord(value)||!allowedKeys(value,["only","size","width","assetId","pixelWidth","pixelHeight"])||!validImageOptions(value)||
      !isId(value.assetId)||!has(assets,value.assetId))return false;
  const ref=assets[value.assetId];
  return isRecord(ref)&&inList(ref.mime,IMAGE_MIMES)&&isPositive(value.pixelWidth)&&isPositive(value.pixelHeight)&&
    ref.pixelWidth===value.pixelWidth&&ref.pixelHeight===value.pixelHeight;
}
export function isFlowNodeStyle(value:unknown):value is FlowNodeStyle{
  return isRecord(value)&&allowedKeys(value,["align","verticalAlign","textColor","keepFill"])&&
    (!("align" in value)||isTextAlign(value.align))&&
    (!("verticalAlign" in value)||inList(value.verticalAlign,["top","middle","bottom"]))&&
    (!("textColor" in value)||isHexPaint(value.textColor))&&(!("keepFill" in value)||value.keepFill===true);
}
export function isTopicAppearance(value:unknown):value is TopicAppearance{
  return isRecord(value)&&allowedKeys(value,["fill","textColor","align","stroke","strokeWidth","width","fontFamily"])&&
    (!("fontFamily" in value)||isTextFamily(value.fontFamily))&&
    ["fill","textColor","stroke"].every(k=>!(k in value)||isHexPaint(value[k]))&&
    (!("align" in value)||isTextAlign(value.align))&&
    (!("width" in value)||inRange(value.width,MIN_TOPIC_WIDTH,MAX_TOPIC_WIDTH))&&
    (!("strokeWidth" in value)||inRange(value.strokeWidth,0,MAX_TOPIC_STROKE));
}
function allowedKeys(x: RecordValue, keys: readonly string[]): boolean {
  return Object.keys(x).every(key => keys.includes(key));
}
export function isPoint(x: unknown): x is Point {
  return isRecord(x) && allowedKeys(x, ["x", "y"]) && Number.isFinite(x.x) && Number.isFinite(x.y);
}
function validVertices(value:unknown,closed:boolean,at:Point):value is readonly Point[]{
  if(!Array.isArray(value)||value.length<(closed?3:2)||value.length>MAX_PATH_VERTICES)return false;
  const distinct=new Set<string>();
  for(let i=0;i<value.length;i++){
    const p=value[i];
    if(!isPoint(p)||![at.x+p.x,at.y+p.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e9))return false;
    const previous=i?value[i-1]:closed?value.at(-1):undefined;
    if(previous&&p.x===previous.x&&p.y===previous.y)return false;
    if(distinct.size<3)distinct.add(p.x+","+p.y);
  }
  return distinct.size>=(closed?3:2);
}
function validCurveMap(value:unknown,vertices:readonly Point[],closed:boolean,at:Point):boolean{
  if(!isRecord(value))return false;
  const count=vertices.length-(closed?0:1),rows=Object.entries(value);
  if(!rows.length||rows.length>count)return false;
  const validHandle=(anchor:Point,delta:unknown)=>isPoint(delta)&&
    [at.x+anchor.x+delta.x,at.y+anchor.y+delta.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e9);
  return rows.every(([key,pair])=>{
    const index=Number(key);
    return Number.isInteger(index)&&index>=0&&index<count&&String(index)===key&&isRecord(pair)&&
      allowedKeys(pair,["out","in"])&&validHandle(vertices[index],pair.out)&&validHandle(vertices[(index+1)%vertices.length],pair.in);
  });
}
export function validBoardTransform(value:unknown):value is import("./similarity.ts").Similarity{
  return isRecord(value)&&allowedKeys(value,["rotation","scale"])&&Number.isFinite(value.rotation)&&inRange(value.scale,.01,100);
}
export function validPathGeometry(path:VectorPath):boolean{
  return isPoint(path.at)&&validVertices(path.vertices,path.closed,path.at)&&
    (!path.curves||validCurveMap(path.curves,path.vertices,path.closed,path.at));
}
function isPositive(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x) && x > 0;
}
function inList<const T>(x: unknown, values: readonly T[]): x is T {
  return values.some(value => value === x);
}
export function isBox(x: unknown): x is Box & RecordValue {
  return isRecord(x) && isPoint(x.at) && isPositive(x.width) && isPositive(x.height) && Number.isFinite(x.rotation);
}
export function validSectionBox(value:unknown):boolean{
  return isBox(value)&&value.rotation===0&&inRange(value.width,SECTION_MIN.width,SECTION_MAX_SIZE)&&
    inRange(value.height,SECTION_MIN.height,SECTION_MAX_SIZE);
}

type AddIssue=(path:string,message:string)=>void;
function reportUnknownFields(row:RecordValue,keys:readonly string[],path:string,add:AddIssue){
  for(const key of Object.keys(row))if(!keys.includes(key))add(path+"."+key,"unsupported field");
}

function validateShape(row:RecordValue,path:string,add:AddIssue,imageRef:(id:unknown)=>boolean){
  reportUnknownFields(row,["id","kind","at","width","height","rotation","shape","cornerRadius","fill","stroke","strokeWidth","linePattern","label",
    "fontFamily","labelFontSize","labelFontWeight","labelDirection","nodeStyle","content","assetId","imageSettings","imageFrame","note"],path,add);
  const field=(key:string,valid:boolean,message:string)=>{if(!valid)add(path+"."+key,message);};
  const card="content" in row;
  field("at",isPoint(row.at),"expected a finite point");
  field("width",isPositive(row.width),"expected a positive finite width");
  field("height",isPositive(row.height),"expected a positive finite height");
  field("rotation",Number.isFinite(row.rotation),"expected a finite angle");
  field("shape",inList(row.shape,["rect","triangle","diamond"]),"unsupported shape");
  field("cornerRadius",typeof row.cornerRadius==="number"&&Number.isFinite(row.cornerRadius)&&row.cornerRadius>=0,"expected a non-negative finite radius");
  for(const key of ["fill","stroke","label"])field(key,typeof row[key]==="string","expected a string");
  if("strokeWidth" in row)field("strokeWidth",inRange(row.strokeWidth,0,MAX_SHAPE_STROKE),"invalid shape stroke width");
  if("linePattern" in row)field("linePattern",!card&&inList(row.linePattern,["solid","dashed"]),"invalid shape line pattern");
  if("assetId" in row)field("assetId",!card&&imageRef(row.assetId),"expected an image asset on a non-card shape");
  if("imageSettings" in row)field("imageSettings",!card&&imageRef(row.assetId)&&isNodeImageSettings(row.imageSettings),"invalid node image settings or missing image");
  if("imageFrame" in row)field("imageFrame",isNodeImageSettings(row.imageSettings)&&row.imageSettings.only===true&&
    isRecord(row.imageFrame)&&allowedKeys(row.imageFrame,["width","height"])&&isPositive(row.imageFrame.width)&&isPositive(row.imageFrame.height),
    "invalid saved frame for an image-only node");
  if("note" in row)field("note",!card&&validElementNote(row.note),"expected a non-empty element note of at most 4000 characters on a non-card shape");
  if("fontFamily" in row)field("fontFamily",!card&&isTextFamily(row.fontFamily),"invalid label font");
  if("labelFontSize" in row)field("labelFontSize",!card&&validFlowLabelSize(row.labelFontSize),"invalid flow label size");
  if("labelFontWeight" in row)field("labelFontWeight",!card&&isTextWeight(row.labelFontWeight),"invalid flow label weight");
  if("labelDirection" in row)field("labelDirection",!card&&isFlowLabelDirection(row.labelDirection),"invalid flow label direction");
  if("nodeStyle" in row)field("nodeStyle",!card&&isFlowNodeStyle(row.nodeStyle),"invalid flow node style");
  if(card){
    const content=row.content,valid=validCardStyle(content);
    field("content",row.shape==="rect"&&valid,"invalid rectangular card style");
    const limit=valid&&content.kind==="todo"?MAX_TODO_TEXT:MAX_CARD_TEXT;
    if(typeof row.label==="string")field("label",row.label.length<=limit,"card text is too long");
  }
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
      const parent=new Map<Id,Id>(),rows=groups.members;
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
function validateComponents(value:unknown,assets:Record<string,unknown>,add:(path:string,message:string)=>void){
  const path="componentDefinitions";
  if(!isRecord(value)||!Object.keys(value).length||Object.keys(value).length>64)return add(path,"每板可存 1 到 64 个自定义组件");
  let count=0;
  for(const [name,def] of Object.entries(value)){
    if(!isRecord(def)||!(def.kind==="fragment"?componentName(name)&&allowedKeys(def,["kind","owner","members"]):
        moduleName(name)&&allowedKeys(def,["owner","members","labels"]))||!isId(def.owner)||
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
function validateStructure(input: unknown,owned=false): readonly ValidationIssue[] {
  const errors: ValidationIssue[] = [];
  const add = (path: string, message: string) => { errors.push({ path, message }); };
  if (!isRecord(input)) return [{ path: "$", message: "expected document object" }];
  if (!inList(input.schemaVersion,DOCUMENT_SCHEMA_VERSIONS)) return [{ path: "schemaVersion", message: "unsupported format version" }];
  if (!isId(input.id)) add("id", "invalid id");
  if (!allowedKeys(input, ["schemaVersion", "id", "theme", "objects", "assets", "order","scriptObjects","scriptLibrary","automation","componentDefinitions",...(input.schemaVersion>=5?["flowGroups"]:[]),...(input.schemaVersion>=8?["layerLocks"]:[])])) add("$", "unexpected document fields");
  if("scriptLibrary" in input&&!validScriptLibrary(input.scriptLibrary))add("scriptLibrary","代码库名称或源码无效，最多 64 个模块，每个最多 16 KiB");
  if (typeof input.theme !== "string") add("theme", "expected theme token");
  if (!isRecord(input.objects) || !isRecord(input.assets) || !Array.isArray(input.order)) {
    add("$", "expected objects, assets and order collections");
    return errors;
  }
  const { objects, assets, order } = input;
  if("componentDefinitions" in input)validateComponents(input.componentDefinitions,assets,add);
  const ordered = new Set<Id>();
  const followed = new Set<Id>();
  for (const id of order) {
    if (!isId(id) || !has(objects, id)) { add("order", "unknown object id"); continue; }
    if (ordered.has(id)) add("order", "duplicate object " + id);
    ordered.add(id);
  }
  const validShapes = new Map<Id, ShapeObject>();
  const connectors: Array<readonly [Id, RecordValue]> = [];
  const imageRef=(id:unknown)=>isId(id)&&has(assets,id)&&isRecord(assets[id])&&inList(assets[id].mime,IMAGE_MIMES);
  for (const [key, asset] of Object.entries(assets)) {
    if (!isId(key) || !isRecord(asset) || asset.id !== key) {add("assets."+key,"invalid asset metadata");continue;}
    if(asset.mime===FILE_ASSET_MIME){
      if(!allowedKeys(asset,["id","mime","byteLength"])||typeof asset.byteLength!=="number"||
        !Number.isSafeInteger(asset.byteLength)||asset.byteLength<0)add("assets."+key,"invalid file asset metadata");
    }else if (!allowedKeys(asset,["id","mime","pixelWidth","pixelHeight"])||!inList(asset.mime,IMAGE_MIMES)||
        !isPositive(asset.pixelWidth)||!Number.isSafeInteger(asset.pixelWidth)||!isPositive(asset.pixelHeight)||!Number.isSafeInteger(asset.pixelHeight)) {
      add("assets." + key, "invalid asset metadata");
    }
  }
  let inkSamples=0,pathVertices=0,hasCurves=false,hasTable=false,hasSection=false;
  const linked=input.schemaVersion>=9;
  let extendedScripts=false,hasCalendar=false,hasHolidayNames=false,hasPlan=false,hasTimer=false,hasSummaries=false,hasReferences=false;
  let interactions=0,scriptBytes=0,work=false;
  const keys=Object.keys(objects);
  for (const id of keys) {
    const raw=objects[id];
    const path = "objects." + id;
    if (!ordered.has(id)) add(path, "object absent from order");
    if (!isId(id) || !isRecord(raw) || raw.id !== id) { add(path, "invalid or mismatched object id"); continue; }
    let obj=raw;
    if(linked&&"interaction" in raw){
      const {interaction,...base}=raw;obj=base;
      if(!validInteraction(interaction)||interaction.kind!=="hotspot"&&(raw.kind!=="shape"||"content" in raw))
        add(path+".interaction","控件或联动配置无效");
      else{
        if(interaction.version===2)extendedScripts=true;
        if(interaction.links&&interaction.links.some(({cell})=>cell.id!==id||raw.kind!=="table"))
          add(path,"绑定单元格应属于当前表格");
        if(interaction.script)scriptBytes+=new TextEncoder().encode(interaction.script).length;
        if(interaction.hotspots){
          if(raw.kind!=="mindmap")add(path+".interaction","多个主题动作只能用于脑图");
          for(const c of interaction.hotspots){
            if(c.version===2)extendedScripts=true;
            interactions++;
            if(c.script)scriptBytes+=new TextEncoder().encode(c.script).length;
          }
        }
      }
      interactions++;
    }
    // Attachments from older projects may still carry a font override. Readers
    // discard it, while validation keeps accepting those files for compatibility.
    if((obj.kind==="calendar"||obj.kind==="section"||obj.kind==="attachment")&&
        "fontFamily" in obj&&!isTextFamily(obj.fontFamily))add(path+".fontFamily","invalid font");
    if("taskLinks" in obj){
      hasPlan=true;
      if(!validTaskMembers(obj as unknown as BoardObject))add(path+".taskLinks","任务绑定无效");
      const {taskLinks,...base}=obj;obj=base;
    }
    if (obj.kind === "shape") {
      const count=errors.length;
      validateShape(obj,path,add,imageRef);
      if(errors.length===count&&validCardStyle(obj.content))for(const m of obj.content.media??[]){
        const asset=has(assets,m.assetId)?assets[m.assetId]:undefined;
        if(!validAttachmentName(m.name)||!isRecord(asset)||(asset.mime===FILE_ASSET_MIME?
          m.width!==undefined:asset.pixelWidth!==m.width||asset.pixelHeight!==m.height))
          add(path+".content.media",obj.content.kind==="tier"?"missing or inconsistent tier image":"missing or inconsistent Markdown resource");
      }
      if(errors.length===count)validShapes.set(id,obj as unknown as ShapeObject);
    } else if (obj.kind === "text") {
      reportUnknownFields(obj,["id","kind","at","width","height","rotation","text","fontSize","color","align","heightMode","background","colorMode","fontFamily","fontWeight","italic"],path,add);
      if (!isBox(obj) || typeof obj.text!=="string" || !isPositive(obj.fontSize) || typeof obj.color!=="string" || !isTextAlign(obj.align) ||
          ("heightMode" in obj && obj.heightMode!=="fixed") || ("background" in obj && !isHexPaint(obj.background)) ||
          ("colorMode" in obj && !inList(obj.colorMode,["auto","custom"])) || ("fontFamily" in obj && !isTextFamily(obj.fontFamily)) ||
          ("fontWeight" in obj && !isTextWeight(obj.fontWeight)) || ("italic" in obj && typeof obj.italic!=="boolean")) add(path,"invalid text object");
    } else if (obj.kind === "timer") {
      hasTimer=true;
      reportUnknownFields(obj,["kind","id","at","width","height","rotation","mode","seconds","audible","title","progress"],path,add);
      if(!isBox(obj)||!validTimer(obj)||"interaction" in raw||"taskLinks" in raw)add(path,"计时器设置无效");
    } else if (obj.kind === "calendar") {
      hasCalendar=true;
      if("holidays" in obj)hasHolidayNames=true;
      reportUnknownFields(obj,["kind","id","at","width","height","rotation","month","weekStart","weekends","lines","accent","background","color","entries","holidays","fontFamily"],path,add);
      if(!isBox(obj)||!validCalendar(obj))add(path,"日历尺寸、月份、日程、日期标注或外观无效");
    } else if (obj.kind === "gantt") {
      reportUnknownFields(obj,["kind","id","at","width","height","rotation","title","tasks","range"],path,add);
      hasPlan=true;
      if(input.schemaVersion<13||!isBox(obj)||!validGanttTitle(obj.title)||!validGanttTasks(obj.tasks)||
        "range" in obj&&!validGanttRange(obj.range))
        add(path,"甘特图标题、日期、任务层级、依赖或文档版本无效");
    } else if (obj.kind === "table") {
      reportUnknownFields(obj,["kind","id","at","width","height","rotation","cells","style","rowWeights","columnWeights","bindingKeys"],path,add);
      if("bindingKeys" in obj)work=true;
      hasTable=true;
      if(input.schemaVersion<6||!isBox(obj)||
        !validTableCells(obj.cells)||"bindingKeys" in obj&&!validAxisKeys(obj.bindingKeys,obj.cells.length,obj.cells[0].length)||
        ("rowWeights" in obj&&!validTableWeights(obj.rowWeights,obj.cells.length))||
        ("columnWeights" in obj&&!validTableWeights(obj.columnWeights,obj.cells[0].length))||
        ("style" in obj&&!validCellStyle(obj.style)))add(path,"表格尺寸、单元格、样式或工程版本无效");
    } else if (obj.kind === "section") {
      reportUnknownFields(obj,["kind","id","at","width","height","rotation","title","description","color","fontFamily","transparent"],path,add);
      hasSection=true;
      if(input.schemaVersion<7||!validSectionBox(obj)||"transparent" in obj&&typeof obj.transparent!=="boolean"||
        typeof obj.title!=="string"||obj.title.length>SECTION_TITLE_LIMIT||/[\r\n]/.test(obj.title)||
        typeof obj.description!=="string"||obj.description.length>SECTION_DESCRIPTION_LIMIT||!inList(obj.color,SECTION_COLORS))
        add(path,"区域框尺寸、标题、说明、颜色或工程版本无效");
    } else if (obj.kind === "image") {
      reportUnknownFields(obj,["id", "kind", "at", "width", "height", "rotation", "assetId", "lockAspect", "shadow"],path,add);
      if (!isBox(obj) || ("lockAspect" in obj && obj.lockAspect!==false) || ("shadow" in obj && obj.shadow!==false) || !imageRef(obj.assetId)) add(path, "invalid image geometry or missing asset");
    } else if(obj.kind==="attachment"){
      reportUnknownFields(obj,["id","kind","at","width","height","rotation","assetId","name","fontFamily","web","reference"],path,add);
      if("reference" in obj){
        hasReferences=true;
        if("web" in obj||"assetId" in obj||!isBox(obj)||!validAttachmentName(obj.name)||!validReference(obj.reference))
          add(path,"invalid external attachment");
        continue;
      }
      if("web" in obj&&!validWebSource(obj.web,obj.assetId,id=>has(assets,id)&&isRecord(assets[id])&&assets[id].mime===FILE_ASSET_MIME))
        add(path+".web","invalid web source or missing project resource");
      const file=isId(obj.assetId)&&has(assets,obj.assetId)&&assets[obj.assetId];
      if(!isBox(obj)||!validAttachmentName(obj.name)||!isRecord(file)||file.mime!==FILE_ASSET_MIME)add(path,"invalid attachment or missing file asset");
    } else if(obj.kind==="path"){
      reportUnknownFields(obj,["id","kind","at","vertices","closed","stroke","strokeWidth","linePattern","fill","curves","wireframe"],path,add);
      if("wireframe" in obj){
        const frame=obj.wireframe;
        if(!obj.closed||!isRecord(frame)||!allowedKeys(frame,["contents","clip"])||"clip" in frame&&frame.clip!==true||
          !Array.isArray(frame.contents)||!frame.contents.every(id=>{
            if(!isId(id)||id===obj.id||!ordered.has(id)||followed.has(id))return false;
            followed.add(id);return true;
          }))add(path+".wireframe","invalid wireframe contents");
      }
      if("linePattern" in obj&&!inList(obj.linePattern,["solid","dashed"]))add(path+".linePattern","invalid path line pattern");
      if(input.schemaVersion<3||!isPoint(obj.at)||typeof obj.closed!=="boolean"||!isHexPaint(obj.stroke)||!inRange(obj.strokeWidth,.25,MAX_PATH_STROKE)||
        ("fill" in obj&&(!obj.closed||!isHexPaint(obj.fill)))||!validVertices(obj.vertices,obj.closed,obj.at)||
        ("curves" in obj&&(input.schemaVersion<4||!validCurveMap(obj.curves,obj.vertices,obj.closed,obj.at))))add(path,"路径顶点、曲线控制柄或文档版本无效");
      else {pathVertices+=obj.vertices.length;if("curves" in obj)hasCurves=true;}
    } else if(obj.kind === "ink") {
      reportUnknownFields(obj,["id","kind","at","color","baseWidth","brushVersion","samples","subpixel"],path,add);
      if(input.schemaVersion===1||!isPoint(obj.at)||!validInkGeometry(obj))add(path,"invalid ink stroke or unsupported document version");
      else inkSamples+=obj.samples.length;
    } else if (obj.kind === "connector") {
      connectors.push([id, obj]);
    } else if (obj.kind === "mindmap") {
      reportUnknownFields(obj,["id", "kind", "origin", "boardTransform", "rootId", "layout", "topics", "theme","spacing","density","scale","skin","branchColors","fishboneDirection","structureOptions","summaries"],path,add);
      if("summaries" in obj)hasSummaries=true;
      if("boardTransform" in obj&&!validBoardTransform(obj.boardTransform))add(path+".boardTransform","脑图画布变换无效");
      if(!isMindLayout(obj.layout))add(path+".layout","不支持此脑图布局");
      if (!isPoint(obj.origin) || (obj.theme !== undefined && typeof obj.theme !== "string") ||
        obj.fishboneDirection!==undefined&&!inList(obj.fishboneDirection,["left","right"])||
        obj.structureOptions!==undefined&&!isMindStructureOptions(obj.structureOptions)||
        obj.density!==undefined&&!isMindDensitySettings(obj.density)||
        obj.spacing!==undefined&&!inRange(obj.spacing,4,80)||obj.scale!==undefined&&!inRange(obj.scale,.5,2)||
        obj.skin!==undefined&&!inList(obj.skin,["rounded","square","capsule"])) add(path, "invalid mind map origin or style");
      if(validateTree(obj, path, add,assets))work=true;
    } else {
      add(path, "unknown object kind");
    }
  }
  if(input.schemaVersion===6&&!hasTable)add("schemaVersion","版本 6 需要包含表格");
  if(input.schemaVersion===7&&!hasSection)add("schemaVersion","版本 7 需要包含区域框");
  if(hasPlan&&!errors.length){
    try{checkLinks(objects as Record<string,BoardObject>);}
    catch(error){add("taskLinks",error instanceof Error?error.message:"任务绑定无效");}
  }
  if(hasReferences!==(input.schemaVersion===16))add("schemaVersion","附件引用使用版本 16");
  if(!hasReferences&&hasSummaries!==(input.schemaVersion===15))add("schemaVersion","脑图概要使用版本 15");
  if(!hasReferences&&!hasSummaries&&hasTimer!==(input.schemaVersion===14))add("schemaVersion","计时器使用版本 14");
  if(!hasReferences&&!hasSummaries&&!hasTimer&&hasPlan!==(input.schemaVersion===13))add("schemaVersion","任务绑定和画布甘特图使用版本 13");
  if(!hasReferences&&!hasSummaries&&!hasTimer&&!hasPlan&&(hasCalendar!==(input.schemaVersion>=11)||hasHolidayNames!==(input.schemaVersion===12)))
    add("schemaVersion","日历使用版本 11，日期标注使用版本 12");
  if((!hasReferences&&!hasSummaries&&!hasTimer&&!hasPlan&&!hasCalendar&&((work||Boolean(interactions))!==linked||extendedScripts!==(input.schemaVersion===10)))||interactions>10000||scriptBytes>2*1024*1024)
    add("schemaVersion","联动使用版本 9，扩展脚本与表格映射使用版本 10，每板最多一万个控件和 2 MiB 脚本");
  if(input.schemaVersion>=5)validateOrganization(input,hasReferences?16:hasSummaries?15:hasTimer?14:hasPlan?13:hasHolidayNames?12:hasCalendar?11:extendedScripts?10:work||interactions?9:hasSection?7:hasTable?6:hasCurves?4:pathVertices?3:inkSamples?2:1,add);
  if(input.schemaVersion===4&&!hasCurves)add("schemaVersion","版本 4 必须含有三次贝塞尔段");
  if(input.schemaVersion===3&&pathVertices===0)add("schemaVersion","version 3 requires a vector path");
  if(pathVertices>MAX_BOARD_PATH_VERTICES)add("objects","path vertex budget exceeded");
  if(inkSamples>MAX_BOARD_INK_SAMPLES)add("objects","ink sample budget exceeded");
  const lineParents=new Map<Id,Id[]>();
  for (const [id, link] of connectors) {
    const path = "objects." + id;
    const endpoint = (value: unknown, field: string): Endpoint | undefined => {
      if (isRecord(value)) {
        if (value.kind === "free" && allowedKeys(value, ["kind", "point"]) && isPoint(value.point)) return {kind:"free",point:value.point};
        if(value.kind==="anchor"&&isId(value.objectId)){
          const {objectId,relative,along}=value,item=lookup(objects,objectId);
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
        if (value.kind === "anchor" && allowedKeys(value, ["kind", "objectId", "portId", "topicId"]) && isId(value.objectId)) {
          const {objectId,portId,topicId} = value;
          if (!has(value,"topicId") && validShapes.has(objectId) && inList(portId,PORT_IDS)) return {kind:"anchor",objectId,portId};
          if (isId(topicId) && inList(portId,TOPIC_PORT_IDS)) {
            const map = lookup(objects,objectId);
            if (isRecord(map) && map.kind === "mindmap" && isRecord(map.topics) && has(map.topics,topicId))
              return {kind:"anchor",objectId,topicId,portId};
          }
        }
      }
      add(path + "." + field, "endpoint must be finite or bound to a valid port or object position");
      return undefined;
    };
    const from = endpoint(link.from, "from");
    const to = endpoint(link.to, "to");
    reportUnknownFields(link,["id", "kind", "from", "to", "routing", "waypoints", "label","fontFamily","labelFontSize","labelFontWeight", "arrow", "stroke", "strokeWidth", "linePattern", "arrowhead", "unedited","portCurve","autoPorts","note"],path,add);
    if("note" in link&&!validElementNote(link.note))add(path+".note","invalid element note");
    if (("fontFamily" in link&&!isTextFamily(link.fontFamily)) ||
        ("labelFontSize" in link&&!validFlowLabelSize(link.labelFontSize)) ||
        ("labelFontWeight" in link&&!isTextWeight(link.labelFontWeight)) ||
        ("linePattern" in link&&!inList(link.linePattern,connectorPatterns)) ||
        ("arrowhead" in link&&!inList(link.arrowhead,connectorHeads)) ||
        ("autoPorts" in link&&!inList(link.autoPorts,["from","to","both"])) ||
        ("portCurve" in link && (link.portCurve !== true || link.routing !== "curve")) ||
        ("unedited" in link && link.unedited !== true) || !inList(link.routing, ["straight", "orthogonal", "curve"]) || !inList(link.arrow, ["none", "start", "end", "both"]) || typeof link.label !== "string" || typeof link.stroke !== "string" || ("strokeWidth" in link && !inRange(link.strokeWidth,.25,MAX_CONNECTOR_STROKE)) || !Array.isArray(link.waypoints) || !Array.from(link.waypoints).every(isPoint)) {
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
  if(!errors.length&&"automation" in input&&!validAutomation(input as BoardDocument))
    add("automation","变量、程序或作用域成员无效");
  if(!errors.length&&"scriptObjects" in input&&!validScriptIdentities(input as BoardDocument))
    add("scriptObjects","编程对象编号或名称无效");
  if(owned&&!errors.length&&keys.length>=1024&&keys.length===order.length&&keys.every((k,i)=>k===order[i]))
    geometryKeys.set(objects as BoardDocument["objects"],order);
  return errors;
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
function validateTree(map: RecordValue, path: string, add: AddIssue,assets:Record<Id,unknown>) {
  let work=false;
  const { topics, rootId } = map;
  if (!isRecord(topics) || !isId(rootId) || !has(topics, rootId)) {
    add(path, "missing tree root");
    return;
  }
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
  let checkTasks=false,validTopics=true;
  const children = new Map<Id, readonly Id[]>();
  const parent = new Map<Id, Id>();
  for (const [id, info] of Object.entries(topics)) {
    const topicPath = path + ".topics." + id;
    if (!isId(id) || !isRecord(info) || info.id !== id || typeof info.text !== "string" || !Array.isArray(info.childIds) || typeof info.collapsed !== "boolean") {
      add(topicPath, "invalid topic");validTopics=false;
      continue;
    }
    reportUnknownFields(info,["id","text","childIds","collapsed","side","appearance","image","completed","date","endDate","work","task","branchStructure","note"],topicPath,add);
    if("image" in info&&!isTopicImage(info.image,assets))add(topicPath+".image","invalid topic image or inconsistent image asset");
    if("work" in info){work=true;if(!validWork(info.work))add(topicPath+".work","任务阶段或进度无效");}
    if ("appearance" in info && !isTopicAppearance(info.appearance)) add(topicPath+".appearance", "invalid topic appearance");
    if ("completed" in info && typeof info.completed !== "boolean") add(topicPath+".completed", "invalid topic completion");
    if ("task" in info) {
      if(!validTask(info.task)||info.task.progress!==undefined&&info.completed===true){
        add(topicPath+".task","invalid task data");validTopics=false;
      }else if(info.task.predecessors)checkTasks=true;
    }
    if ("date" in info && calendarDay(info.date)===undefined) add(topicPath+".date", "invalid topic date");
    if ("endDate" in info && (info.endDate===undefined||!validDateRange(info.date,info.endDate))) add(topicPath+".endDate", "invalid topic end date");
    if ("branchStructure" in info && !isMindBranchStructure(info.branchStructure)) add(topicPath+".branchStructure", "invalid branch structure");
    if ("note" in info && !validElementNote(info.note)) add(topicPath+".note", "invalid element note");
    if (info.side !== undefined && !inList(info.side, ["left", "right"])) add(topicPath, "invalid branch side");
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
  if(checkTasks&&validTopics&&!taskOrder(topics as Record<Id,Topic>))add(path+".topics","missing or cyclic task predecessor");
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
