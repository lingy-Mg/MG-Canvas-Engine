import { DEFAULT_CONNECTOR_STROKE, DEFAULT_SHAPE_STROKE, MAX_CONNECTOR_STROKE, MAX_PATH_STROKE, MAX_SHAPE_STROKE, isCard, isHexPaint, isPoint } from "../core/document.ts";
import type { BoardDocument, BoardObject, Id, OutlinePattern } from "../core/document.ts";
import {isComponentOrGantt} from "./components.ts";
import {automaticTextColor,DEFAULT_TEXT_COLOR} from "../core/text-style.ts";
import type { Point } from "../core/geometry.ts";
import { MIN_INK_WIDTH, MAX_INK_WIDTH, validInkGeometry } from "./ink.ts";
import type { EditorSession } from "../session/editor.ts";
import { moveObjects, movePatches } from "../session/transform.ts";
import {planBoardMove} from "../scene/section-move.ts";
import type { MovePlan } from "../session/transform.ts";
import {fittedCard,withCardPaper} from "./card-content.ts";
import {planTextStyle} from "./standalone.ts";
import {withPathAppearance} from "./vector-path.ts";
import {wireframeText} from "./wireframes.ts";

type PaintValue = string | number;
type StorageKey = "stroke" | "strokeWidth" | "baseWidth" | "color" | "fill" | "cornerRadius" | "fontSize";
type Member = {key:StorageKey; value:PaintValue; min?:number; max?:number};
const captions = {lineColor:"线条颜色", lineWidth:"线条粗细", fill:"填充颜色", radius:"圆角", textColor:"文字颜色",fontSize:"字号"} as const;
export type AppearanceKey = keyof typeof captions;
export type AppearanceField = Readonly<{key:AppearanceKey; label:string; numeric:boolean; value?:PaintValue; min?:number; max?:number}>;
type Edits = ReadonlyMap<AppearanceKey, PaintValue>;

export function canStyleOutline(item:BoardObject):item is Extract<BoardObject,{kind:"shape"|"path"|"connector"}>{
  return item.kind==="path"||item.kind==="connector"||item.kind==="shape"&&!isCard(item)&&!isComponentOrGantt(item)&&!item.imageSettings?.only;
}
// Styling a whole frame affects its strokes. A directly selected title is
// still ordinary text, and translations always include the entire selection.
export function appearanceTargets(doc:BoardDocument,ids:readonly Id[]){
  if(!doc.flowGroups||ids.length<2||!ids.some(id=>doc.objects[id]?.kind==="text"))return ids;
  const selected=new Set(ids);
  return ids.filter(id=>{
    const bar=wireframeText(doc,id);
    return !bar||!bar.ids.every(member=>selected.has(member));
  });
}
export function commonOutline(doc:BoardDocument,ids:readonly Id[]):OutlinePattern|undefined{
  let common:OutlinePattern|undefined;
  for(const id of appearanceTargets(doc,ids)){
    const item=doc.objects[id];
    if(!item||!canStyleOutline(item))return;
    const pattern=item.linePattern??"solid";
    if(pattern!=="solid"&&pattern!=="dashed"||common&&common!==pattern)return;
    common=pattern;
  }
  return common;
}
export function planOutline(doc:BoardDocument,ids:readonly Id[],pattern:OutlinePattern){
  if(pattern!=="solid"&&pattern!=="dashed")return;
  const changed=new Map<Id,BoardObject>();
  for(const id of appearanceTargets(doc,ids)){
    const item=doc.objects[id];
    if(!item||!canStyleOutline(item))return;
    if((item.linePattern??"solid")===pattern)continue;
    const {linePattern,...rest}=item;
    changed.set(id,pattern==="solid"?rest:{...rest,linePattern:pattern});
  }
  return changed;
}

function lineWidthMember(item:BoardObject):Member|undefined{
  if(item.kind==="shape")return {key:"strokeWidth",value:item.strokeWidth??DEFAULT_SHAPE_STROKE,min:0,max:MAX_SHAPE_STROKE};
  if(item.kind==="connector")return {key:"strokeWidth",value:item.strokeWidth??DEFAULT_CONNECTOR_STROKE,min:.25,max:MAX_CONNECTOR_STROKE};
  if(item.kind==="path")return {key:"strokeWidth",value:item.strokeWidth,min:.25,max:MAX_PATH_STROKE};
  if(item.kind==="ink")return {key:"baseWidth",value:item.baseWidth,min:MIN_INK_WIDTH,max:MAX_INK_WIDTH};
}

function member(item:BoardObject, field:AppearanceKey):Member|undefined {
  if(isCard(item)&&(item.content.kind==="tier"||item.content.kind==="calculator"||item.content.kind==="todo"))return;
  switch(field){
    case "lineColor":
      if(item.kind==="shape"||item.kind==="connector"||item.kind==="path")return {key:"stroke",value:item.stroke};
      if(item.kind==="ink")return {key:"color",value:item.color};
      break;
    case "lineWidth":return lineWidthMember(item);
    case "fill": if(item.kind==="shape"||item.kind==="path"&&item.closed)return {key:"fill",value:item.fill??"transparent"}; break;
    case "radius": if(item.kind==="shape"&&item.shape==="rect")return {key:"cornerRadius",value:item.cornerRadius,min:0}; break;
    case "textColor": if(item.kind==="text")return {key:"color",value:automaticTextColor(item)?"auto":item.color}; break;
    case "fontSize":
      if(item.kind==="text"||isCard(item))return {key:"fontSize",value:item.kind==="text"?item.fontSize:item.content.fontSize,min:6,max:160};
      break;
  }
}

function comparable(value:PaintValue):PaintValue{
  if(typeof value!=="string")return value;
  if(/^#[0-9a-f]{3}$/i.test(value))return "#"+Array.from(value.slice(1),digit=>digit.toLowerCase().repeat(2)).join("");
  return isHexPaint(value)?value.toLowerCase():value;
}

function validTranslation(item:BoardObject):boolean{
  if(item.kind==="connector")return (item.from.kind==="anchor"||isPoint(item.from.point))&&
    (item.to.kind==="anchor"||isPoint(item.to.point))&&item.waypoints.every(isPoint);
  if(item.kind==="ink")return validInkGeometry(item);
  return isPoint(item.kind==="mindmap"?item.origin:item.at);
}

function applyAppearance(original:BoardObject,updated:BoardObject,edits:Edits):BoardObject|undefined{
  for(const [key,value] of edits){
    const spec=member(original,key)!;
    if(key==="fontSize"&&typeof value==="number"){
      if(value===spec.value)continue;
      if(isCard(updated))updated=fittedCard({...updated,content:{...updated.content,fontSize:value}});
      else if(updated.kind==="text"){
        const next=planTextStyle(updated,{fontSize:value,color:updated.color,width:updated.width,align:updated.align});
        if(!next)return;
        updated=next;
      }else return;
    }else if(key==="fill"&&isCard(updated)&&typeof value==="string"){
      updated=withCardPaper(updated,value);
    }else if(key==="fill"&&updated.kind==="path"&&typeof value==="string"){
      const next=withPathAppearance(updated,updated.stroke,updated.strokeWidth,value==="transparent"?undefined:value);
      if(!next)return;
      updated=next;
    }else if(key==="textColor"&&updated.kind==="text"&&typeof value==="string"){
      updated=withTextColor(updated,value);
    }else if(comparable(spec.value)!==comparable(value))updated={...updated,[spec.key]:value};
  }
  return updated;
}

function withTextColor(updated:Extract<BoardObject,{kind:"text"}>,value:string):BoardObject{
  if(value==="auto"){
    if(!automaticTextColor(updated))updated={...updated,color:DEFAULT_TEXT_COLOR,colorMode:"auto"};
  }else if(comparable(updated.color)!==comparable(value)||automaticTextColor(updated)){
    const next={...updated,color:value};
    if(automaticTextColor({id:next.id,color:value}))next.colorMode="custom";else delete next.colorMode;
    updated=next;
  }
  return updated;
}

export class SelectionProperties {
  readonly fields:AppearanceField[]=[];
  private readonly movePlan?:MovePlan;
  private readonly editor:EditorSession;
  private readonly history:EditorSession["history"];
  private readonly generation:symbol;
  private readonly locks:number;
  private readonly visibility:number;
  private readonly ids:readonly Id[];
  readonly appearanceIds:readonly Id[];

  private readonly doc:BoardDocument;
  constructor(editor:EditorSession,doc=editor.doc){
    this.doc=doc;
    this.editor=editor;this.locks=editor.lockRevision;this.visibility=editor.visibilityRevision;this.history=editor.history;this.generation=editor.generation;this.ids=editor.selectedIds;
    this.appearanceIds=appearanceTargets(doc,this.ids);
    if(this.ids.length<2)return;
    this.movePlan=planBoardMove(doc,this.ids,editor.hiddenIds);
    for(const key of Object.keys(captions) as AppearanceKey[]){
      const first=member(doc.objects[this.appearanceIds[0]],key);
      if(!first)continue;
      let common=true,mixed=false,min=first.min,max=first.max;
      for(const id of this.appearanceIds.slice(1)){
        const next=member(doc.objects[id],key);
        if(!next){common=false;break;}
        if(comparable(first.value)!==comparable(next.value))mixed=true;
        if(next.min!==undefined)min=Math.max(min??-Infinity,next.min);
        if(next.max!==undefined)max=Math.min(max??Infinity,next.max);
      }
      if(common)this.fields.push({key,label:captions[key],numeric:typeof first.value==="number",value:mixed?undefined:first.value,min,max});
    }
  }
  get current():boolean{
    return this.visibility===this.editor.visibilityRevision&&this.locks===this.editor.lockRevision&&!this.editor.selectionLocked&&this.history===this.editor.history&&this.generation===this.editor.generation&&this.ids===this.editor.selectedIds;
  }
  get canTranslate():boolean{
    return Boolean(this.movePlan&&(this.movePlan.movers.length||this.movePlan.connectors.length));
  }
  preview(edits:Edits,offset:Partial<Point>={}):ReadonlyMap<Id,BoardObject>|undefined{
    if(!this.current||this.editor.busy)return;
    return this.plan(edits,offset);
  }
  plan(edits:Edits,offset:Partial<Point>={}):ReadonlyMap<Id,BoardObject>|undefined{
    const delta={x:offset.x??0,y:offset.y??0};
    if(!Number.isFinite(delta.x)||!Number.isFinite(delta.y))return;
    if(!this.validEdits(edits))return;
    const changed=new Map<Id,BoardObject>();
    if(delta.x||delta.y){
      if(!this.canTranslate||!this.movePlan)return;
      for(const [id,item] of moveObjects(this.movePlan,delta)){
        if(!validTranslation(item))return;
        changed.set(id,item);
      }
    }
    if(edits.size)for(const id of this.appearanceIds){
      const original=this.doc.objects[id];
      const updated=applyAppearance(original,changed.get(id)??original,edits);
      if(!updated)return;
      if(updated!==original)changed.set(id,updated);
    }
    return this.editor.anyLocked(changed.keys())?undefined:changed;
  }

  private validEdits(edits:Edits){
    for(const [key,value] of edits){
      const field=this.fields.find(field=>field.key===key);
      if(!field)return false;
      if(field.numeric){
        if(typeof value!=="number"||!Number.isFinite(value)||value<(field.min??-Infinity)||value>(field.max??Infinity))return false;
      }else if(typeof value!=="string"||value!==field.value&&!(key==="fill"&&value==="transparent")&&
        !(key==="textColor"&&value==="auto")&&!isHexPaint(value))return false;
    }
    return true;
  }
  apply(edits:Edits,offset:Partial<Point>={}):boolean{
    const updated=this.preview(edits,offset);
    const label=offset.x||offset.y?(edits.size?"移动并修改多选对象":"整体位移"):"修改共同外观";
    return Boolean(updated?.size&&this.editor.commitEdit({label,patches:movePatches(updated)},this.generation));
  }
}

// Preserve the M5O appearance-only entry point for existing callers.
export { SelectionProperties as SelectionAppearance };
