import type {Id,TextObject,VectorPath,FlowLabelDirection,FlowNodeStyle,NodeImageSettings,TopicImage,TopicAppearance} from "./document.ts";
import {validReference} from "./attachment-reference.ts";
import { validInkGeometry } from "./ink.ts";
import type { Box, Point } from "./geometry.ts";
import {isTextWeight,isTextFamily} from "./text-style.ts";
import {isId} from "./id.ts";
import {validWebSource} from "./web.ts";
import {validAxisKeys} from "./binding-keys.ts";
import {validTimer} from "./timer.ts";
import {validCalendar} from "./calendar.ts";
import {MAX_CARD_TEXT,MAX_TODO_TEXT,validCardStyle} from "./card.ts";
import {validCellStyle,validTableCells,validTableWeights} from "./table.ts";
import {validGanttRange,validGanttTasks,validGanttTitle} from "./gantt.ts";
import {SECTION_COLORS,SECTION_DESCRIPTION_LIMIT,SECTION_MAX_SIZE,SECTION_MIN,SECTION_TITLE_LIMIT} from "./section.ts";

export type RecordValue = Record<string, unknown>;
export type AddIssue=(path:string,message:string)=>void;
export function has(obj: object, key: PropertyKey): boolean {
  return Object.hasOwn(obj, key);
}
export const isFlowLabelDirection=(value:unknown):value is FlowLabelDirection=>value==="horizontal"||value==="vertical";
export const MAX_ELEMENT_NOTE=4000;
export const validElementNote=(value:unknown):value is string=>
  typeof value==="string"&&value.length<=MAX_ELEMENT_NOTE&&Boolean(value.trim())&&!value.includes("\r");
export const MIN_FLOW_LABEL_SIZE=8,MAX_FLOW_LABEL_SIZE=72;
export const validFlowLabelSize=(v:unknown):v is number=>typeof v==="number"&&Number.isInteger(v)&&v>=MIN_FLOW_LABEL_SIZE&&v<=MAX_FLOW_LABEL_SIZE;
export const MAX_SHAPE_STROKE = 256;
export const isTextAlign=(value:unknown):value is TextObject["align"]=>inList(value,["left","center","right"]);
export const IMAGE_MIMES=["image/png","image/jpeg","image/webp","image/avif","image/gif","image/bmp","image/svg+xml"] as const;
export const FILE_ASSET_MIME="application/octet-stream";
export const MAX_ATTACHMENT_NAME=255;
export const validAttachmentName=(name:unknown):name is string=>typeof name==="string"&&name.length<=MAX_ATTACHMENT_NAME&&
  Boolean(name.trim())&&name!=="."&&name!==".."&&!/[\\/\u0000-\u001f\u007f]/.test(name);
export const MIN_TOPIC_WIDTH=52, MAX_TOPIC_WIDTH=196, MAX_TOPIC_STROKE=8;
export const MAX_PATH_VERTICES=4096, MAX_BOARD_PATH_VERTICES=200_000, MAX_PATH_STROKE=64;
export const MAX_BOARD_INK_SAMPLES = 200_000;

export function isRecord(x: unknown): x is RecordValue {
  return x !== null && typeof x === "object" && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
}
export const isHexPaint=(value:unknown):value is string=>typeof value==="string"&&/^#[0-9a-f]{6}$/i.test(value);
export function inRange(value:unknown,min:number,max:number):value is number{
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
export function allowedKeys(x: RecordValue, keys: readonly string[]): boolean {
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
export function inList<const T>(x: unknown, values: readonly T[]): x is T {
  return values.some(value => value === x);
}
export function isBox(x: unknown): x is Box & RecordValue {
  return isRecord(x) && isPoint(x.at) && isPositive(x.width) && isPositive(x.height) && Number.isFinite(x.rotation);
}
export function validSectionBox(value:unknown):boolean{
  return isBox(value)&&value.rotation===0&&inRange(value.width,SECTION_MIN.width,SECTION_MAX_SIZE)&&
    inRange(value.height,SECTION_MIN.height,SECTION_MAX_SIZE);
}

export function reportUnknownFields(row:RecordValue,keys:readonly string[],path:string,add:AddIssue){
  for(const key of Object.keys(row))if(!keys.includes(key))add(path+"."+key,"unsupported field");
}

export function validateAssets(assets:RecordValue,add:AddIssue){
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
}

function validImageFrame(row:RecordValue){
  return isNodeImageSettings(row.imageSettings)&&row.imageSettings.only===true&&
    isRecord(row.imageFrame)&&allowedKeys(row.imageFrame,["width","height"])&&isPositive(row.imageFrame.width)&&isPositive(row.imageFrame.height);
}

export function validateShape(row:RecordValue,path:string,add:AddIssue,imageRef:(id:unknown)=>boolean){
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
  if("imageFrame" in row)field("imageFrame",validImageFrame(row),"invalid saved frame for an image-only node");
  if("note" in row)field("note",!card&&validElementNote(row.note),"expected a non-empty element note of at most 4000 characters on a non-card shape");
  if("fontFamily" in row)field("fontFamily",!card&&isTextFamily(row.fontFamily),"invalid label font");
  if("labelFontSize" in row)field("labelFontSize",!card&&validFlowLabelSize(row.labelFontSize),"invalid flow label size");
  if("labelFontWeight" in row)field("labelFontWeight",!card&&isTextWeight(row.labelFontWeight),"invalid flow label weight");
  if("labelDirection" in row)field("labelDirection",!card&&isFlowLabelDirection(row.labelDirection),"invalid flow label direction");
  if("nodeStyle" in row)field("nodeStyle",!card&&isFlowNodeStyle(row.nodeStyle),"invalid flow node style");
  if(card)validateShapeCard(row,field);
}

function validateShapeCard(row:RecordValue,field:(key:string,valid:boolean,message:string)=>void){
  const content=row.content,valid=validCardStyle(content);
  field("content",row.shape==="rect"&&valid,"invalid rectangular card style");
  const limit=valid&&content.kind==="todo"?MAX_TODO_TEXT:MAX_CARD_TEXT;
  if(typeof row.label==="string")field("label",row.label.length<=limit,"card text is too long");
}

export function validateText(obj:RecordValue,path:string,add:AddIssue){
  reportUnknownFields(obj,["id","kind","at","width","height","rotation","text","fontSize","color","align","heightMode","background","colorMode","fontFamily","fontWeight","italic"],path,add);
  if (!isBox(obj) || typeof obj.text!=="string" || !isPositive(obj.fontSize) || typeof obj.color!=="string" || !isTextAlign(obj.align) ||
      ("heightMode" in obj && obj.heightMode!=="fixed") || ("background" in obj && !isHexPaint(obj.background)) ||
      ("colorMode" in obj && !inList(obj.colorMode,["auto","custom"])) || ("fontFamily" in obj && !isTextFamily(obj.fontFamily)) ||
      ("fontWeight" in obj && !isTextWeight(obj.fontWeight)) || ("italic" in obj && typeof obj.italic!=="boolean")) add(path,"invalid text object");
}

export function validateTimer(obj:RecordValue,path:string,add:AddIssue,raw:RecordValue){
  reportUnknownFields(obj,["kind","id","at","width","height","rotation","mode","seconds","audible","title","progress"],path,add);
  if(!isBox(obj)||!validTimer(obj)||"interaction" in raw||"taskLinks" in raw)add(path,"计时器设置无效");
}

export function validateCalendar(obj:RecordValue,path:string,add:AddIssue){
  reportUnknownFields(obj,["kind","id","at","width","height","rotation","month","weekStart","weekends","lines","accent","background","color","entries","holidays","fontFamily"],path,add);
  if(!isBox(obj)||!validCalendar(obj))add(path,"日历尺寸、月份、日程、日期标注或外观无效");
}

export function validateGantt(obj:RecordValue,path:string,add:AddIssue,version:number){
  reportUnknownFields(obj,["kind","id","at","width","height","rotation","title","tasks","range"],path,add);
  if(version<13||!isBox(obj)||!validGanttTitle(obj.title)||!validGanttTasks(obj.tasks)||
    "range" in obj&&!validGanttRange(obj.range))
    add(path,"甘特图标题、日期、任务层级、依赖或文档版本无效");
}

export function validateTable(obj:RecordValue,path:string,add:AddIssue,version:number){
  reportUnknownFields(obj,["kind","id","at","width","height","rotation","cells","style","rowWeights","columnWeights","bindingKeys"],path,add);
  if(version<6||!isBox(obj)||
    !validTableCells(obj.cells)||"bindingKeys" in obj&&!validAxisKeys(obj.bindingKeys,obj.cells.length,obj.cells[0].length)||
    ("rowWeights" in obj&&!validTableWeights(obj.rowWeights,obj.cells.length))||
    ("columnWeights" in obj&&!validTableWeights(obj.columnWeights,obj.cells[0].length))||
    ("style" in obj&&!validCellStyle(obj.style)))add(path,"表格尺寸、单元格、样式或工程版本无效");
}

export function validateSection(obj:RecordValue,path:string,add:AddIssue,version:number){
  reportUnknownFields(obj,["kind","id","at","width","height","rotation","title","description","color","fontFamily","transparent"],path,add);
  if(version<7||!validSectionBox(obj)||"transparent" in obj&&typeof obj.transparent!=="boolean"||
    typeof obj.title!=="string"||obj.title.length>SECTION_TITLE_LIMIT||/[\r\n]/.test(obj.title)||
    typeof obj.description!=="string"||obj.description.length>SECTION_DESCRIPTION_LIMIT||!inList(obj.color,SECTION_COLORS))
    add(path,"区域框尺寸、标题、说明、颜色或工程版本无效");
}

export function validateImage(obj:RecordValue,path:string,add:AddIssue,imageRef:(id:unknown)=>boolean){
  reportUnknownFields(obj,["id", "kind", "at", "width", "height", "rotation", "assetId", "lockAspect", "shadow"],path,add);
  if (!isBox(obj) || ("lockAspect" in obj && obj.lockAspect!==false) || ("shadow" in obj && obj.shadow!==false) || !imageRef(obj.assetId)) add(path, "invalid image geometry or missing asset");
}

export function validateAttachment(obj:RecordValue,path:string,add:AddIssue,assets:RecordValue){
  reportUnknownFields(obj,["id","kind","at","width","height","rotation","assetId","name","fontFamily","web","reference"],path,add);
  if("reference" in obj){
    if("web" in obj||"assetId" in obj||!isBox(obj)||!validAttachmentName(obj.name)||!validReference(obj.reference))
      add(path,"invalid external attachment");
    return;
  }
  if("web" in obj&&!validWebSource(obj.web,obj.assetId,id=>has(assets,id)&&isRecord(assets[id])&&assets[id].mime===FILE_ASSET_MIME))
    add(path+".web","invalid web source or missing project resource");
  const file=isId(obj.assetId)&&has(assets,obj.assetId)&&assets[obj.assetId];
  if(!isBox(obj)||!validAttachmentName(obj.name)||!isRecord(file)||file.mime!==FILE_ASSET_MIME)add(path,"invalid attachment or missing file asset");
}

export function validateInk(obj:RecordValue,path:string,add:AddIssue,version:number){
  reportUnknownFields(obj,["id","kind","at","color","baseWidth","brushVersion","samples","subpixel"],path,add);
  if(version===1||!isPoint(obj.at)||!validInkGeometry(obj))add(path,"invalid ink stroke or unsupported document version");
  else return obj.samples.length;
  return 0;
}

function validateWireframe(obj:RecordValue,path:string,add:AddIssue,ordered:Set<Id>,followed:Set<Id>){
  const frame=obj.wireframe;
  if(!obj.closed||!isRecord(frame)||!allowedKeys(frame,["contents","clip"])||"clip" in frame&&frame.clip!==true||
    !Array.isArray(frame.contents)||!frame.contents.every(id=>{
      if(!isId(id)||id===obj.id||!ordered.has(id)||followed.has(id))return false;
      followed.add(id);return true;
    }))add(path+".wireframe","invalid wireframe contents");
}

export function validatePath(obj:RecordValue,path:string,add:AddIssue,version:number,ordered:Set<Id>,followed:Set<Id>){
  reportUnknownFields(obj,["id","kind","at","vertices","closed","stroke","strokeWidth","linePattern","fill","curves","wireframe"],path,add);
  if("wireframe" in obj)validateWireframe(obj,path,add,ordered,followed);
  if("linePattern" in obj&&!inList(obj.linePattern,["solid","dashed"]))add(path+".linePattern","invalid path line pattern");
  if(version<3||!isPoint(obj.at)||typeof obj.closed!=="boolean"||!isHexPaint(obj.stroke)||!inRange(obj.strokeWidth,.25,MAX_PATH_STROKE)||
    ("fill" in obj&&(!obj.closed||!isHexPaint(obj.fill)))||!validVertices(obj.vertices,obj.closed,obj.at)||
    ("curves" in obj&&(version<4||!validCurveMap(obj.curves,obj.vertices,obj.closed,obj.at))))add(path,"路径顶点、曲线控制柄或文档版本无效");
  else return obj.vertices.length;
  return 0;
}
