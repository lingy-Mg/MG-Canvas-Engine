import {incident,incidentConnectorIds,reuseConnections} from "./connection-index.ts";
import {syncManualBindings} from "./automation-bindings.ts";
import {maintainAutomation,markAutomationChecked,type AutomationPatch} from "./automation.ts";
import {stabilize} from "./binding-keys.ts";
import {syncTaskLinks} from "./task-links.ts";
import {taskEdit} from "./task-edits.ts";
import {maintainScriptObjects,scriptType} from "./script-identities.ts";
export {incidentConnectorIds} from "./connection-index.ts";
import {pruneGroups,reuseGroupIndex} from "./flow-groups.ts";
import { cloneForGeometry,assertDocument, DocumentValidationError,isRecord,contentVersion, freezeData, has, isBox,isPoint,objectById,readDocument,resolveEndpoint,organization,validateOrganization,baseSchema,validBoardTransform,validPathGeometry,validSectionBox,zeroLengthConnector } from "./document.ts";
import {MAX_CONNECTOR_STROKE,MAX_PATH_STROKE,MAX_SHAPE_STROKE,excludeReferencedAssets,validFlowLabelSize} from "./document.ts";
import {validCardStyle} from "./card.ts";
import {validTimer,type TimerProgress} from "./timer.ts";
import {componentName,moduleName} from "./script-library.ts";
import {validCellStyle,validTableCells} from "./table.ts";
import type {TableObject} from "./table.ts";
import { hasIntegerGeometry } from "./document-grid.ts";
import { onGrid } from "./geometry.ts";
import { validInkGeometry } from "./ink.ts";
import type { BoardAsset,BoardDocument,BoardObject,ComponentDefinition,GroupMembers,Id,ValidatedDocument } from "./document.ts";

export type Patch =
  | AutomationPatch
  | Readonly<{ op: "putObject"; value: BoardObject; automaticDetach?: true; automaticRoute?: true }>
  | Readonly<{ op: "removeObject"; id: Id }>
  | Readonly<{ op:"setLocks"; ids:readonly Id[] }>
  | Readonly<{ op:"setScriptName"; key:string; name:string }>
  | Readonly<{ op:"setComponentDefinition"; name:string; value:ComponentDefinition|null }>
  | Readonly<{ op:"setScriptModule"; name:string; source:string|null }>
  | Readonly<{ op:"setFlowGroups"; members:GroupMembers }>
  | Readonly<{ op: "setOrder"; ids: readonly Id[] }>
  | Readonly<{ op: "putAsset"; value: BoardAsset }>
  | Readonly<{ op: "removeAsset"; id: Id }>
  | Readonly<{ op: "setTheme"; theme: string }>;
export type Transaction = Readonly<{ label: string; patches: readonly Patch[] }>;
export type ChangeSet = Readonly<{
  libraryChanged?:boolean;
  definitionsChanged?:boolean;
  automationChanged?:boolean;
  added: readonly Id[]; updated: readonly Id[]; removed: readonly Id[];
  invalidatedMaps: readonly Id[]; invalidatedConnectors: readonly Id[];
  assetsChanged: readonly Id[]; groupsChanged?:boolean; locksChanged?:boolean; scriptObjectsChanged?:boolean; orderChanged: boolean; themeChanged: boolean;
}>;
export type ReplayChange=(source:BoardDocument,before:BoardDocument,after:BoardDocument,change:ChangeSet)=>ValidatedDocument;
type Frame = Readonly<{label:string;forward:ChangeSet;assets:BoardDocument["assets"];tail?:{base:BoardDocument;replay:ReplayChange}}&(
  {kind:"snapshot";doc:BoardDocument}|
  {kind:"geometry";source:WeakRef<BoardDocument>;objects:readonly BoardObject[]}
)>;
export type History = Readonly<{ doc: BoardDocument; revision: number; past: readonly Frame[]; future: readonly Frame[] }>;
export type HistoryResult = Readonly<{ state: History; changeSet: ChangeSet; lostBindings?:readonly Id[] }>;

const HISTORY_LIMIT = 100;
const checkedDocuments=new WeakMap<BoardDocument,"decoded"|"published">();
/** Fresh JSON owned by the decoder. Derived compatibility patches and worker
 * transfers have new identities and must be validated again before editing. */
export function readHistoryInput(input:unknown):ValidatedDocument{
  const doc=readDocument(input);
  if(!checkedDocuments.has(doc))checkedDocuments.set(doc,"decoded");
  return doc;
}
/** Only snapshots already published by history may skip a second document validation. */
export function isValidatedHistoryDocument(doc:BoardDocument):doc is ValidatedDocument{
  return checkedDocuments.get(doc)==="published";
}
const unchanged = freezeData<ChangeSet>({
  added: [], updated: [], removed: [], invalidatedMaps: [], invalidatedConnectors: [],
  assetsChanged: [], orderChanged: false, themeChanged: false,
});
export function createHistory(doc: BoardDocument): History {
  // Consume a decoder snapshot once. Reopening it must invalidate object-based edit drafts.
  return historyFromSnapshot(checkedDocuments.get(doc)==="decoded"?doc:readDocument(structuredClone(doc)));
}
export function createValidatedHistory(doc:ValidatedDocument):History{
  return historyFromSnapshot(doc);
}
function historyFromSnapshot(doc:BoardDocument):History{
  checkedDocuments.set(doc,"published");
  return asState(doc,0,[],[]);
}

function asState(doc: BoardDocument, revision: number, past: Frame[], future: Frame[]): History {
  // Document snapshots share their frozen unchanged objects. Do not re-walk history.
  return Object.freeze({ doc, revision, past: Object.freeze(past), future: Object.freeze(future) });
}
function frame(label:string, doc:BoardDocument, forward:ChangeSet, geometry=false):Frame {
  const summary={label,forward,assets:doc.assets};
  if(!geometry)return Object.freeze({...summary,kind:"snapshot",doc});
  // Geometry keeps order, bindings and assets. The complete object table can be rebuilt when needed.
  const objects=Object.freeze(forward.updated.map(id=>doc.objects[id]));
  return Object.freeze({...summary,kind:"geometry",source:new WeakRef(doc),objects});
}
function frameDocument(entry:Frame):BoardDocument|undefined {
  return entry.kind==="snapshot"?entry.doc:entry.source.deref();
}
function restoreFrame(doc:BoardDocument, entry:Frame):BoardDocument {
  if(entry.kind==="snapshot")return entry.doc;
  const prior=entry.source.deref();if(prior)return prior;
  const restored=withGeometry(doc,entry.objects);
  reuseConnections(doc,restored);
  checkedDocuments.set(restored,"published");
  return restored;
}
function appendCapped(frames: readonly Frame[], entry: Frame): Frame[] {
  return [...frames.slice(-(HISTORY_LIMIT - 1)), entry];
}

/** A freshly placed object's first edit completes the same undo step. Both revisions remain observable to persistence. */
export function completeInsertion(placed:History,edited:History,id:Id):History{
  const creation=placed.past.at(-1),edit=edited.past.at(-1);
  if(creation?.kind!=="snapshot"||!edit||frameDocument(edit)!==placed.doc||creation.forward.added.length!==1||creation.forward.added[0]!==id)return edited;
  const combined=frame(creation.label,creation.doc,diffDocuments(creation.doc,edited.doc));
  return asState(edited.doc,edited.revision,[...placed.past.slice(0,-1),combined],[]);
}

/** Each sample has a new revision for save/render. Undo returns to the start of the gesture. */
export function groupEdits(start:History,edited:History,label:string):History {
  // Repeated moves usually touch just a few rows. The previous frame already
  // covers the gesture up to the last sample, even at the history limit.
  const prior=edited.past.at(-2),last=edited.past.at(-1);
  const geometry=prior?.kind==="geometry"&&last?.kind==="geometry"&&prior.source.deref()===start.doc;
  const changes=geometry?freezeData({...unchanged,...diffObjects(start.doc,edited.doc,
    new Set([...prior.forward.updated,...last.forward.updated]))}):diffDocuments(start.doc,edited.doc);
  if(!hasChanges(changes))return asState(start.doc,edited.revision,[...start.past],[...start.future]);
  return asState(edited.doc,edited.revision,appendCapped(start.past,frame(label,start.doc,changes,geometry)),[]);
}

/** A theme token has no dependencies on object data, order or schema version. */
export function validatedTheme(doc:BoardDocument,theme:string):ValidatedDocument|undefined{
  if(!isValidatedHistoryDocument(doc)||typeof theme!=="string")return;
  if(theme===doc.theme)return doc;
  const next=Object.freeze({...doc,theme});
  checkedDocuments.set(next,"published");
  reuseGroupIndex(doc,next);reuseConnections(doc,next);
  return next as ValidatedDocument;
}

/** Local and remote metadata edits validate membership and lock IDs against the
 * same immutable object table. Neither needs a second pass over the geometry. */
export function validatedOrganization(doc:BoardDocument,patch:Extract<Patch,{op:"setFlowGroups"|"setLocks"}>):ValidatedDocument|undefined{
  if(!isValidatedHistoryDocument(doc))return;
  if(doc.automation&&patch.op==="setFlowGroups")return;
  const base=baseSchema(doc);
  if(patch.op==="setFlowGroups"?!isRecord(patch.members):!Array.isArray(patch.ids))
    throw new DocumentValidationError([{path:patch.op,message:"分组或锁定数据无效"}]);
  const members=patch.op==="setFlowGroups"?structuredClone(patch.members):doc.flowGroups?.members;
  const ids=patch.op==="setLocks"?[...patch.ids]:doc.layerLocks?.ids;
  const {flowGroups,layerLocks,...other}=doc;
  const next={...other,...organization(base,doc.objects,members,ids)};
  const issues:{path:string;message:string}[]=[];
  validateOrganization(next,base,(path,message)=>issues.push({path,message}));
  if(issues.length)throw new DocumentValidationError(issues);
  if(flowGroups?.members===members&&flowGroups)next.flowGroups=flowGroups;
  else if(next.flowGroups)freezeData(next.flowGroups);
  if(layerLocks?.ids===ids&&layerLocks)next.layerLocks=layerLocks;
  else if(next.layerLocks)freezeData(next.layerLocks);
  Object.freeze(next);checkedDocuments.set(next,"published");
  reuseGroupIndex(doc,next);reuseConnections(doc,next);
  return next as ValidatedDocument;
}

/** Only share rows owned by the last immutable snapshot. New rows, including
 * caller-frozen ones, still need a defensive copy and full document validation. */
function copyTable(previous:TableObject&BoardObject,value:TableObject&BoardObject,unchangedMeta=false):TableObject{
  const {cells,...fields}=value;
  const owned=new Set(previous.cells);
  const rows=cells===previous.cells?cells:Object.freeze(Array.from(cells,row=>
    owned.has(row)?row:freezeData(structuredClone(row))));
  if(unchangedMeta)return Object.freeze({...previous,cells:rows});
  if(value.interaction&&value.interaction===previous.interaction){
    const {interaction,...rest}=fields;
    return Object.freeze({...freezeData(structuredClone(rest)),interaction,cells:rows});
  }
  return Object.freeze({...freezeData(structuredClone(fields)),cells:rows});
}

function recordChange(state:History,label:string,next:BoardDocument,changeSet:ChangeSet,geometry=false):HistoryResult{
  const past=appendCapped(state.past,frame(label,state.doc,changeSet,geometry));
  return {state:asState(next,state.revision+1,past,[]),changeSet};
}

function orderDispatch(state:History,label:string,ids:readonly Id[]):HistoryResult|undefined{
  // A permutation cannot change object, binding or asset validity. Own the
  // array and leave malformed input to the full validator for diagnostics.
  const order=[...ids],prior=state.doc.order;
  if(order.length!==prior.length)return;
  if(order.every((id,i)=>prior[i]===id))return {state,changeSet:unchanged};
  const unique=new Set(order);
  if(unique.size!==prior.length||!prior.every(id=>unique.has(id)))return;
  const next=Object.freeze(maintainScriptObjects(state.doc,{...state.doc,order:Object.freeze(order)},new Map()));
  checkedDocuments.set(next,"published");
  const changeSet=Object.freeze({...unchanged,orderChanged:true,
    ...(next.scriptObjects!==state.doc.scriptObjects?{scriptObjectsChanged:true}:{})});
  return recordChange(state,label,next,changeSet);
}

function metadataDispatch(state:History,label:string,only:Patch):HistoryResult|undefined{
  if(only.op==="setTheme"){
    const next=validatedTheme(state.doc,only.theme);
    if(next===state.doc)return {state,changeSet:unchanged};
    if(next){
      const changeSet=Object.freeze({...unchanged,themeChanged:true});
      return recordChange(state,label,next,changeSet);
    }
  }
  if(only.op==="setScriptName"&&isValidatedHistoryDocument(state.doc)){
    const doc=state.doc;
    if((doc.scriptObjects?.names?.[only.key]??"")===only.name)return {state,changeSet:unchanged};
    const next=Object.freeze(maintainScriptObjects(doc,doc,new Map([[only.key,only.name]])));
    checkedDocuments.set(next,"published");
    reuseConnections(doc,next);reuseGroupIndex(doc,next);
    const changeSet=freezeData({...unchanged,updated:[only.key.split("/",1)[0]],scriptObjectsChanged:true});
    return recordChange(state,label,next,changeSet);
  }
  if(only.op==="setOrder"&&isValidatedHistoryDocument(state.doc)&&Array.isArray(only.ids))return orderDispatch(state,label,only.ids);
  const organized=(only.op==="setFlowGroups"||only.op==="setLocks")&&validatedOrganization(state.doc,only);
  if(organized){
    const changeSet=diffDocuments(state.doc,organized);
    if(!hasChanges(changeSet))return {state,changeSet:unchanged};
    return recordChange(state,label,organized,changeSet);
  }
}

type PutObject=Extract<Patch,{op:"putObject"}>;
function copyObject(doc:BoardDocument,patch:PutObject,previous:BoardObject|undefined){
  const id=patch.value.id;
  if(patch.value.kind==="table"&&Array.isArray(patch.value.cells)){
    const original=objectById(doc,id);
    if(original?.kind==="table")return copyTable(original,patch.value);
  }
  let copy = structuredClone(patch.value);
  // A committed edit stays recorded even if a later edit restores all visible properties.
  // Removing an adjacent node can detach a binding without the user editing the line.
  if (copy.kind === "connector" && previous?.kind === "connector") {
    if (previous.unedited && !("unedited" in copy)) copy = { ...copy, unedited:true };
    if (copy.unedited === true && (!previous.unedited || (!patch.automaticDetach && !patch.automaticRoute && !equal(previous, copy)))) {
      const { unedited, ...edited } = copy;
      copy = edited;
    }
  }
  // Preserve immutable tree identity when only its group transform changes.
  return freezeData(copy.kind === "mindmap" && previous?.kind === "mindmap" &&
    equal(copy.topics,previous.topics) ? { ...copy, topics:previous.topics } : copy);
}

function applyPatches(doc:BoardDocument,patches:readonly Patch[]){
  let objects: Record<Id, BoardObject> | undefined;
  let assets: Record<Id, BoardAsset> | undefined;
  let order = doc.order;
  const removedFromOrder = new Set<Id>();
  const appendedToOrder = new Set<Id>();
  let theme = doc.theme;
  let definitions:Record<string,ComponentDefinition>|undefined;
  let library:Record<string,string>|undefined;
  const renames=new Map<string,string>();
  const programs:AutomationPatch[]=[];
  let members=doc.flowGroups?.members,explicitGroups=false,removed=false;
  // Null-prototype staging cannot reinterpret a malformed key as a setter.
  const objectsForWrite = (): Record<Id, BoardObject> => objects ??= Object.assign(Object.create(null), doc.objects);
  const assetsForWrite = (): Record<Id, BoardAsset> => assets ??= Object.assign(Object.create(null), doc.assets);
  for (const patch of patches) {
    switch (patch.op) {
      case "putObject": {
        const next = objectsForWrite();
        const id = patch.value.id;
        if (!has(next, id)) appendedToOrder.add(id);
        next[id]=copyObject(doc,patch,next[id]);
        break;
      }
      case "removeObject": {
        const next = objectsForWrite();
        if (!has(next, patch.id)) break;
        removed=true;
        delete next[patch.id];
        removedFromOrder.add(patch.id);
        appendedToOrder.delete(patch.id);
        break;
      }
      case "putAsset":
        assetsForWrite()[patch.value.id] = freezeData(structuredClone(patch.value));
        break;
      case "removeAsset":
        delete assetsForWrite()[patch.id];
        break;
      case "setLocks":
        throw new DocumentValidationError([{path:"layerLocks",message:"请单独提交锁定或解锁操作"}]);
      case "setAutomation":
        programs.push(patch);break;
      case "setScriptName":
        renames.set(patch.key,patch.name);break;
      case "setComponentDefinition":
        if(!componentName(patch.name))throw new DocumentValidationError([{path:"componentDefinitions",message:"组件名无效"}]);
        definitions??={...doc.componentDefinitions};
        if(patch.value===null)delete definitions[patch.name];
        else definitions[patch.name]=freezeData(structuredClone(patch.value));
        break;
      case "setScriptModule":
        if(!moduleName(patch.name))throw new DocumentValidationError([{path:"scriptLibrary",message:"代码库模块名无效"}]);
        library??={...doc.scriptLibrary};
        if(patch.source===null)delete library[patch.name];
        else library[patch.name]=patch.source;
        break;
      case "setFlowGroups":
        if(!isRecord(patch.members))throw new DocumentValidationError([{path:"flowGroups.members",message:"分组成员表无效"}]);
        members=structuredClone(patch.members);explicitGroups=true;break;
      case "setOrder":
        order = [...patch.ids];
        removedFromOrder.clear();
        appendedToOrder.clear();
        break;
      case "setTheme":
        theme = patch.theme;
        break;
      default:
        throw new Error("unsupported patch");
    }
  }
  if(removedFromOrder.size||appendedToOrder.size){
    // An explicit order is a new starting sequence. Leave duplicates for the final validator.
    const nextOrder = removedFromOrder.size ? order.filter(id => !removedFromOrder.has(id)) : [...order];
    for (const id of appendedToOrder) nextOrder.push(id);
    order = nextOrder;
  }
  return {objects,assets,theme,order,definitions,library,renames,programs,members,explicitGroups,removed};
}
type Draft=ReturnType<typeof applyPatches>;

function prepareObjects(doc:BoardDocument,objects:Record<Id,BoardObject>,removed:boolean){
  if(doc.schemaVersion>=13){
    try{syncTaskLinks(objects,doc.objects);}
    catch(error){throw new DocumentValidationError([{path:"taskLinks",message:error instanceof Error?error.message:"任务绑定无效"}]);}
    for(const obj of Object.values(objects))if(!Object.isFrozen(obj))freezeData(obj);
  }
  if(removed){
    for(const item of Object.values(objects)){
      if(item.kind!=="path"||!Array.isArray(item.wireframe?.contents))continue;
      const contents=item.wireframe.contents.filter(id=>has(objects,id));
      if(contents.length!==item.wireframe.contents.length)
        objects[item.id]=freezeData({...item,wireframe:{...item.wireframe,contents}});
    }
  }
}

function draftDocument(doc:BoardDocument,draft:Draft){
  const {objects,assets,theme,order,definitions,library,programs,explicitGroups,removed}=draft;
  let {members}=draft;
  if(objects)prepareObjects(doc,objects,removed);
  const finalObjects=objects??doc.objects;
  if(removed&&members&&!explicitGroups)members=pruneGroups(members,finalObjects);
  const previous=baseSchema(doc);
  const required=objects?contentVersion(Object.values(finalObjects)):previous;
  const base=required===1&&previous===2?2:required;
  const {flowGroups,layerLocks,scriptObjects,scriptLibrary,componentDefinitions,...ordinary}=doc;
  const metadata=organization(base,finalObjects,members,layerLocks?.ids);
  if(metadata.flowGroups){
    if(members===flowGroups?.members&&base===previous)metadata.flowGroups=flowGroups!;
    else freezeData(metadata.flowGroups);
  }
  if(metadata.layerLocks)metadata.layerLocks=base===previous?layerLocks!:Object.freeze(metadata.layerLocks);
  let next:BoardDocument = {
    ...ordinary,...metadata,
    ...(definitions?Object.keys(definitions).length?{componentDefinitions:Object.freeze(definitions)}:{}:componentDefinitions?{componentDefinitions}:{}),
    ...(library?Object.keys(library).length?{scriptLibrary:Object.freeze(library)}:{}:scriptLibrary?{scriptLibrary}:{}),
    objects: objects ? Object.freeze(objects) : doc.objects,
    assets: assets ? Object.freeze(assets) : doc.assets,
    order: Object.freeze(order),
    theme,
  };
  if(programs.length||removed||explicitGroups)next=maintainAutomation(doc,next,programs,freezeData);
  assertDocument(next); // Preserve atomicity: publish nothing until the entire result validates.
  return next;
}

function finishDraft(doc:BoardDocument,transaction:Transaction,draft:Draft){
  const {objects,renames,programs,order}=draft;
  let next=draftDocument(doc,draft);
  let losses:Set<Id>|undefined;
  if(objects&&next.schemaVersion>=9){
    const bound=stabilize(objects,doc.objects,id=>(losses??=new Set()).add(id));
    if(bound!==objects){
      for(const [id,item] of Object.entries(bound))if(objects[id]!==item)freezeData(item);
      next={...next,objects:Object.freeze(bound)};
      assertDocument(next);
    }
  }
  if(objects)next=releaseTopicImages(doc,next,transaction.patches);
  // Only validated trees may be visited. Field and geometry edits retain the
  // existing number table, including ordinary edits to very large tables.
  if(renames.size||programs.length&&!doc.scriptObjects||!equal(order,doc.order)||transaction.patches.some(p=>{
    if(p.op!=="putObject")return false;
    const old=doc.objects[p.value.id],item=next.objects[p.value.id];
    return old&&item&&(scriptType(old)!==scriptType(item)||
      item.kind==="mindmap"&&old.kind==="mindmap"&&item.topics!==old.topics);
  }))next=maintainScriptObjects(doc,next,renames);
  else if(doc.scriptObjects)next={...next,scriptObjects:doc.scriptObjects};
  if(next.automation!==doc.automation)markAutomationChecked(next);
  checkedDocuments.set(next,"published");
  return {next,losses};
}

export function dispatch(state: History, transaction: Transaction, syncBindings=true): HistoryResult {
  if (!transaction.patches.length) return { state, changeSet: unchanged };
  if(syncBindings&&state.doc.automation?.nodes){
    try{transaction=syncManualBindings(state.doc,transaction);}
    catch(err){throw new DocumentValidationError([{path:"automation",message:err instanceof Error?err.message:"属性绑定无效"}]);}
  }
  const only=transaction.patches.length===1&&transaction.patches[0];
  if(only){
    const result=metadataDispatch(state,transaction.label,only);
    if(result)return result;
  }
  const fast=geometryDispatch(state,transaction);
  if(fast)return fast;
  const { doc } = state;
  if(doc.schemaVersion<13&&(doc.schemaVersion>=9||only&&only.op==="putObject"&&only.value?.kind==="mindmap")){
    const result=taskDispatch(state,transaction);
    if(result)return result;
  }
  const {next,losses}=finishDraft(doc,transaction,applyPatches(doc,transaction.patches));
  const changeSet = diffDocuments(doc, next);
  if (!hasChanges(changeSet)) return { state, changeSet: unchanged };
  const result=recordChange(state,transaction.label,Object.freeze(next),changeSet);
  return losses?{...result,lostBindings:[...losses]}:result;
}

/** A single map replacement can remove any number of topics. Inspect the final
 * transaction so moves between maps and shared component images stay live.
 * Undo snapshots keep the prior asset table and bytes. */
function releaseTopicImages(before:BoardDocument,next:BoardDocument,patches:readonly Patch[]):BoardDocument{
  const candidates=new Set<Id>();
  for(const patch of patches){
    if(patch.op!=="putObject"&&patch.op!=="removeObject")continue;
    const id=patch.op==="putObject"?patch.value.id:patch.id,old=before.objects[id],updated=next.objects[id];
    if(old?.kind!=="mindmap"||updated?.kind==="mindmap"&&updated.topics===old.topics)continue;
    for(const topic of Object.values(old.topics)){
      const key=topic.image?.assetId;
      if(key&&has(next.assets,key)&&(updated?.kind!=="mindmap"||updated.topics[topic.id]?.image?.assetId!==key))candidates.add(key);
    }
  }
  if(!candidates.size)return next;
  excludeReferencedAssets(candidates,Object.values(next.objects),next.componentDefinitions);
  if(!candidates.size)return next;
  const assets={...next.assets};
  for(const id of candidates)delete assets[id];
  return {...next,assets:Object.freeze(assets)};
}

type Item<K extends BoardObject["kind"]>=Extract<BoardObject,{kind:K}>;
function tableEdit(prior:Item<"table">,input:Item<"table">){
  const {cells,...meta}=input,{cells:old,...priorMeta}=prior;
  if(!Array.isArray(cells)||cells.length!==old.length||Object.keys(meta).length!==Object.keys(priorMeta).length||
    !Object.keys(meta).every(key=>has(priorMeta,key)&&Reflect.get(meta,key)===Reflect.get(priorMeta,key)))return;
  // Only immutable rows of this exact document are trusted. Axis or binding
  // changes, unlike a text edit, need the full reference stabilization pass.
  let changed=false;
  for(let i=0;i<cells.length;i++){
    const row=cells[i];
    if(row===old[i])continue;
    if(!validTableCells([row])||row.length!==old[i].length)return;
    if(!equal(row,old[i]))changed=true;
  }
  return changed?copyTable(prior,input,true):prior;
}

function labelEdit(doc:BoardDocument,prior:BoardObject,input:BoardObject){
  if(doc.schemaVersion<9||input.kind!=="shape"&&input.kind!=="text"||prior.kind!==input.kind||
      input.kind==="shape"&&(input.assetId||input.content?.media||prior.kind==="shape"&&(prior.assetId||prior.content?.media)))return;
  const copy=structuredClone(input);
  if(copy.interaction&&prior.interaction){
    const {task:_,value:__,...definition}=copy.interaction;
    const {task:_task,value:_value,...previous}=prior.interaction;
    if(!equal(definition,previous))return;
  }
  if(scriptType(copy)!==scriptType(prior)||!equal(copy.at,prior.at)||copy.rotation!==prior.rotation||copy.width!==prior.width||copy.height!==prior.height||
    copy.kind==="shape"&&prior.kind==="shape"&&(copy.shape!==prior.shape||copy.cornerRadius!==prior.cornerRadius)||
    Boolean(copy.interaction)!==Boolean(prior.interaction)||copy.interaction?.script!==prior.interaction?.script)return;
  const id=input.id;
  assertDocument({id:doc.id,theme:doc.theme,assets:{},objects:{[id]:copy},order:[id],schemaVersion:copy.interaction?contentVersion([copy]):1});
  return equal(copy,prior)?prior:freezeData(copy);
}

/** An isolated label or task update cannot change document membership, schema,
 * aggregate script quota, assets, ports or bounds. Validate changed labels against
 * the same document validator, without traversing unrelated trees and tables. */
function taskDispatch(state:History,transaction:Transaction):HistoryResult|undefined{
  const {doc}=state;
  if(!isValidatedHistoryDocument(doc)||transaction.patches.length>256)return;
  const edits:BoardObject[]=[],maps:Id[]=[],seen=new Set<Id>();
  for(const patch of transaction.patches){
    if(patch.op!=="putObject"||!patch.value)return;
    const input=patch.value,id=input.id,prior=objectById(doc,id);
    if(!prior||seen.has(id))return;
    seen.add(id);
    if(input.kind==="table"&&prior.kind==="table"){
      const table=tableEdit(prior,input);
      if(!table)return;
      if(table!==prior)edits.push(table);
      continue;
    }
    if(input.kind==="mindmap"&&prior.kind==="mindmap"){
      const map=taskEdit(prior,input,doc.schemaVersion>=9);
      if(!map)return;
      if(map!==prior){edits.push(map);maps.push(id);}
      continue;
    }
    const label=labelEdit(doc,prior,input);
    if(!label)return;
    if(label!==prior)edits.push(label);
  }
  if(!edits.length)return {state,changeSet:unchanged};
  const next=withGeometry(doc,edits),links=new Set<Id>();
  for(const item of edits)for(const link of incidentConnectorIds(doc,item.id))links.add(link);
  for(const link of links)for(const other of incidentConnectorIds(doc,link))links.add(other);
  reuseConnections(doc,next);checkedDocuments.set(next,"published");
  const changeSet=freezeData<ChangeSet>({...unchanged,updated:edits.map(item=>item.id),invalidatedMaps:maps,invalidatedConnectors:[...links]});
  return recordChange(state,transaction.label,next,changeSet);
}
/** Only the top undo/redo target needs to be ready. Keep the original base of
 * the remaining stack so multiple incoming changes cost one rebase per side. */
function rebaseTop(stack:readonly Frame[],before:BoardDocument,after:BoardDocument,replay:ReplayChange,
    change=diffDocuments(before,after)):Frame[]{
  const entry=stack.at(-1);
  if(!entry)return [];
  const local=entry.forward;
  const touched=new Set([...change.added,...change.updated,...change.removed]);
  const resources=new Set(change.assetsChanged);
  if(local.themeChanged&&change.themeChanged||local.groupsChanged&&change.groupsChanged||local.locksChanged&&change.locksChanged||
    local.scriptObjectsChanged&&change.scriptObjectsChanged||
    local.definitionsChanged&&change.definitionsChanged||
    local.automationChanged&&change.automationChanged||
    local.libraryChanged&&change.libraryChanged||
    local.assetsChanged.some(id=>resources.has(id))||
    [local.added,local.updated,local.removed].some(ids=>ids.some(id=>touched.has(id))))return [];
  const source=restoreFrame(before,entry);
  let target:ValidatedDocument;
  try{target=replay(source,before,after,change);}
  catch{
    // E.g. undoing an insertion would orphan another editor's connector.
    return [];
  }
  checkedDocuments.set(target,"published");
  const top=frame(entry.label,target,local,entry.kind==="geometry");
  return stack.length===1?[top]:[...stack.slice(0,-1),Object.freeze({...top,tail:entry.tail??Object.freeze({base:source,replay})})];
}
function remainingFrames(stack:readonly Frame[],target:Frame,doc:BoardDocument):Frame[]{
  const rest=stack.slice(0,-1);
  return target.tail?rebaseTop(rest,target.tail.base,doc,target.tail.replay):rest;
}

/** Remote edits never add local undo steps. */
export function integrateDocument(state:History,doc:ValidatedDocument,replay:ReplayChange):HistoryResult {
  if(doc.id!==state.doc.id)throw new Error("画板已切换。");
  const changeSet=diffDocuments(state.doc,doc);
  if(!hasChanges(changeSet))return {state,changeSet:unchanged};
  checkedDocuments.set(doc,"published");
  return {state:asState(doc,state.revision+1,rebaseTop(state.past,state.doc,doc,replay,changeSet),
    rebaseTop(state.future,state.doc,doc,replay,changeSet)),changeSet};
}

export function undo(state: History): HistoryResult {
  const target = state.past.at(-1);
  if (!target) return { state, changeSet: unchanged };
  const doc=restoreFrame(state.doc,target);
  return {
    state: asState(doc, state.revision + 1, remainingFrames(state.past,target,doc), [...state.future, frame(target.label, state.doc, target.forward,target.kind==="geometry")]),
    changeSet: Object.freeze({...target.forward,added:target.forward.removed,removed:target.forward.added}),
  };
}
export function redo(state: History): HistoryResult {
  const target = state.future.at(-1);
  if (!target) return { state, changeSet: unchanged };
  const doc=restoreFrame(state.doc,target);
  return {
    state: asState(doc, state.revision + 1, appendCapped(state.past, frame(target.label, state.doc, target.forward,target.kind==="geometry")), remainingFrames(state.future,target,doc)),
    changeSet: target.forward,
  };
}
const boxKeys=new Set(["at","width","height","rotation"]),originKeys=new Set(["origin","boardTransform"]),
  inkKeys=new Set(["at","color","baseWidth","samples"]),pathKeys=new Set(["at"]),
  routeKeys=new Set(["from","to","waypoints"]);
// Scaling a group also scales paint and type. Only these fields may differ
// in addition to geometry. Structural edits still go through the full draft.
const shapeSizes=new Set(["cornerRadius","strokeWidth","labelFontSize","content"]),
  lineSizes=new Set(["strokeWidth","labelFontSize"]),textSizes=new Set(["fontSize"]),
  pathSizes=new Set(["vertices","curves","strokeWidth"]),tableSizes=new Set(["style","cells"]);
const strokeInRange=(value:number|undefined,min:number,max:number)=>typeof value==="number"&&value>=min&&value<=max;
function shapeScale(before:Item<"shape">,next:Item<"shape">){
  if(!Number.isFinite(next.cornerRadius)||next.cornerRadius<0||
    ("strokeWidth" in next&&!strokeInRange(next.strokeWidth,0,MAX_SHAPE_STROKE))||
    ("labelFontSize" in next&&(before.content||!validFlowLabelSize(next.labelFontSize))))return;
  if(before.content?!validCardStyle(next.content)||before.content.kind!==next.content.kind:"content" in next)return;
  return shapeSizes;
}
function scaledFields(before:BoardObject,next:BoardObject){
  if(next.kind==="shape"&&before.kind==="shape")return shapeScale(before,next);
  if(next.kind==="connector"&&(!("labelFontSize" in next)||validFlowLabelSize(next.labelFontSize))&&
    (!("strokeWidth" in next)||strokeInRange(next.strokeWidth,.25,MAX_CONNECTOR_STROKE)))return lineSizes;
  if(next.kind==="text"&&Number.isFinite(next.fontSize)&&next.fontSize>0)return textSizes;
  if(next.kind==="path"&&before.kind==="path"&&Array.isArray(next.vertices)&&next.vertices.length===before.vertices.length&&
    ("curves" in next)===("curves" in before)&&(!("curves" in next)||!!next.curves)&&
    strokeInRange(next.strokeWidth,.25,MAX_PATH_STROKE))return pathSizes;
  if(next.kind==="table"&&before.kind==="table"&&(!("style" in next)||validCellStyle(next.style))&&
    (before.cells===next.cells||validTableCells(next.cells)&&next.cells.length===before.cells.length&&
      next.cells[0].length===before.cells[0].length))return tableSizes;
}
function sameExceptGeometry(before:BoardObject,next:BoardObject,extra?:ReadonlySet<string>):boolean{
  if(next.kind!==before.kind)return false;
  const proto=Object.getPrototypeOf(next);
  if(proto!==Object.prototype&&proto!==null)return false;
  const a=before as unknown as Record<string,unknown>,b=next as unknown as Record<string,unknown>;
  const keys=Reflect.ownKeys(b), allowed=next.kind==="mindmap"?originKeys:next.kind==="ink"?inkKeys:
    next.kind==="path"?pathKeys:next.kind==="connector"?routeKeys:boxKeys;
  if(extra){
    return keys.every(key=>typeof key==="string"&&(extra.has(key)||has(a,key)&&(allowed.has(key)||a[key]===b[key])))&&
      Object.keys(a).every(key=>extra.has(key)||has(b,key));
  }
  if(next.kind==="mindmap"){
    return keys.every(key=>typeof key==="string"&&(key==="boardTransform"||has(a,key)&&(allowed.has(key)||a[key]===b[key])))&&
      Object.keys(a).every(key=>key==="boardTransform"||has(b,key));
  }
  return keys.length===Reflect.ownKeys(a).length&&keys.every(key=>
    typeof key==="string"&&has(a,key)&&(allowed.has(key)||a[key]===b[key]));
}
function withGeometry(doc:BoardDocument,updates:Iterable<BoardObject>):BoardDocument{
  const next=Object.freeze({...doc,objects:cloneForGeometry(doc,updates)});
  reuseGroupIndex(doc,next);
  return next;
}
/** A save-only snapshot. Validate just the new relative times so large, already
 * checked boards can still use the worker encoder without an extra history step. */
export function withTimerProgress(doc:BoardDocument,changes:ReadonlyMap<Id,TimerProgress|undefined>):BoardDocument{
  if(!changes.size)return doc;
  const updates:BoardObject[]=[];
  for(const [id,progress] of changes){
    const item=objectById(doc,id);
    if(item?.kind!=="timer")throw new Error("计时器不存在");
    const {progress:previous,...settings}=item;
    const next=progress===undefined?settings:{...settings,progress:freezeData(structuredClone(progress))};
    if(!validTimer(next))throw new Error("计时进度无效");
    updates.push(Object.freeze(next));
  }
  const snapshot=Object.freeze({...doc,objects:cloneForGeometry(doc,updates)});
  if(isValidatedHistoryDocument(doc))checkedDocuments.set(snapshot,"published");
  return snapshot;
}
function geometryDispatch(state:History,transaction:Transaction):HistoryResult|undefined{
  const result=validatedGeometry(state.doc,transaction.patches);
  if(!result)return;
  const {doc,changeSet}=result;
  if(doc===state.doc)return {state,changeSet};
  return recordChange(state,transaction.label,doc,changeSet,true);
}

/** Only an origin can change in this batch. Read every other property from
 * the validated source, and leave bound or structural edits to dispatch. */
export function* prepareShapeMoves(state:History,label:string,
  moves:Iterable<readonly [Id,number,number]>):Generator<void,HistoryResult|undefined>{
  const {doc}=state;
  if(!isValidatedHistoryDocument(doc)||doc.flowGroups)return;
  const links=incident(doc),updates=new Map<Id,BoardObject>();
  for(const [id,x,y] of moves){
    const old=objectById(doc,id);
    if(old?.kind!=="shape"||old.content||old.interaction||links.has(id)||updates.has(id))return;
    const at=Object.freeze({x,y});
    if(!isPoint(at)||!onGrid(at))return;
    if(x===old.at.x&&y===old.at.y)continue;
    const next={...old,at};
    if(!isBox(next)||!hasIntegerGeometry(next))return;
    updates.set(id,Object.freeze(next));
    if(updates.size%128===0)yield;
  }
  if(!updates.size)return;
  const next=withGeometry(doc,updates.values());
  reuseConnections(doc,next);
  checkedDocuments.set(next,"published");
  yield;
  const changeSet=freezeData<ChangeSet>({...unchanged,updated:[...updates.keys()]});
  return recordChange(state,label,next,changeSet,true);
}

// Undefined requests full validation. Returning the prior immutable object
// signals a validated edit with no change.
function mapGeometry(old:Item<"mindmap">,candidate:Item<"mindmap">){
  if(!isPoint(candidate.origin)||!onGrid(candidate.origin))return;
  const origin={x:candidate.origin.x,y:candidate.origin.y};
  if("boardTransform" in candidate&&!validBoardTransform(candidate.boardTransform))return;
  if(equal(origin,old.origin)&&equal(candidate.boardTransform,old.boardTransform))return old;
  const {boardTransform,...rest}=old;
  return Object.freeze({...rest,origin:Object.freeze(origin),
    ...(candidate.boardTransform?{boardTransform:Object.freeze({...candidate.boardTransform})}:{})});
}

function pathGeometry(old:Item<"path">,candidate:Item<"path">,scaled:boolean){
  if(!validPathGeometry(candidate)||!hasIntegerGeometry(candidate))return;
  if(scaled)return equal(candidate,old)?old:freezeData(structuredClone(candidate));
  return equal(candidate.at,old.at)?old:Object.freeze({...old,at:Object.freeze({...candidate.at})});
}

function connectorGeometry(doc:BoardDocument,old:Item<"connector">,candidate:Item<"connector">,patch:PutObject){
  // Keep topology and targets identical. Ink and path anchors carry a
  // local offset that turns with the stroke even on a crossing connector.
  if(!Array.isArray(candidate.waypoints)||candidate.waypoints.length!==old.waypoints.length)return;
  for(const side of ["from","to"] as const){
    const prior=old[side],end=candidate[side];
    if(end===prior)continue;
    if(!isRecord(end))return;
    if(prior.kind==="anchor"&&prior.relative&&doc.flowGroups){
      const target=doc.objects[prior.objectId];
      if(end.kind!=="anchor"||end.objectId!==prior.objectId||Object.keys(end).length!==3||!isPoint(end.relative)||
        target.kind!=="ink"&&target.kind!=="path")return;
    }else if(prior.kind!=="free"||end.kind!=="free"||Object.keys(end).length!==2||
       !isPoint(end.point)||!onGrid(end.point))return;
  }
  for(const point of candidate.waypoints)if(!isPoint(point)||!onGrid(point))return;
  if(equal(old,candidate))return old;
  const {unedited,...edited}=candidate;
  const value=unedited&&!patch.automaticDetach&&!patch.automaticRoute?edited:candidate;
  return freezeData(structuredClone(value));
}

function inkGeometry(old:Item<"ink">,candidate:Item<"ink">){
  // A completed stroke keeps its sample count, so board-wide resource totals stay valid.
  // Structural edits fall back to the document validator.
  if(!isPoint(candidate.at)||!validInkGeometry(candidate)||!hasIntegerGeometry(candidate)||candidate.samples.length!==old.samples.length)return;
  const at=equal(candidate.at,old.at)?old.at:Object.freeze({x:candidate.at.x,y:candidate.at.y});
  const samples=equal(candidate.samples,old.samples)?old.samples:freezeData(structuredClone(candidate.samples));
  if(at===old.at&&samples===old.samples&&candidate.color===old.color&&candidate.baseWidth===old.baseWidth)return old;
  return Object.freeze({...old,at,samples,color:candidate.color,baseWidth:candidate.baseWidth});
}

function geometryEdit(doc:BoardDocument,old:BoardObject,candidate:BoardObject,scaled:boolean,patch:PutObject):BoardObject|undefined{
  if(old.kind==="mindmap"&&candidate.kind==="mindmap")return mapGeometry(old,candidate);
  if(old.kind==="path"&&candidate.kind==="path")return pathGeometry(old,candidate,scaled);
  if(old.kind==="connector"&&candidate.kind==="connector")return connectorGeometry(doc,old,candidate,patch);
  if(old.kind==="ink"&&candidate.kind==="ink")return inkGeometry(old,candidate);
  if(old.kind==="connector"||old.kind==="mindmap"||old.kind==="ink"||old.kind==="path"||!isBox(candidate)||!hasIntegerGeometry(candidate))return;
  if(old.kind==="section"&&!validSectionBox(candidate))return;
  const at={x:candidate.at.x,y:candidate.at.y},width=candidate.width,height=candidate.height,rotation=candidate.rotation;
  if(scaled){
    if(equal(old,candidate))return old;
    return old.kind==="table"&&candidate.kind==="table"?copyTable(old,candidate):freezeData(structuredClone(candidate));
  }
  if(width===old.width&&height===old.height&&rotation===old.rotation&&equal(at,old.at))return old;
  return Object.freeze(old.kind==="section"?{...old,at:Object.freeze(at),width,height}:
    {...old,at:Object.freeze(at),width,height,rotation});
}

function affectedConnectors(doc:BoardDocument,next:BoardDocument,updates:Map<Id,BoardObject>){
  const lookup=incident(doc);
  const connectors=new Set<Id>();
  for(const [id,item] of updates){
    if(item.kind==="connector")connectors.add(id);
    for(const other of lookup.get(id)??[])connectors.add(other);
  }
  for(const id of connectors){
    for(const other of lookup.get(id)??[])connectors.add(other);
    const item=next.objects[id];
    if(item?.kind!=="connector")return;
    const from=resolveEndpoint(next,item.from),to=resolveEndpoint(next,item.to);
    if(from&&!isPoint(from)||to&&!isPoint(to))return;
    if(from&&to&&zeroLengthConnector(from,to,item.routing,item.waypoints))return; // authoritative full diagnostics
  }
  return connectors;
}

/** Narrow transformation of already-validated rows. Geometry fields are revalidated,
 * and all affected bound connectors are checked against the final draft. Identity,
 * assets, ordering, bindings, tree internals and structural edits use the full validator. */
export function validatedGeometry(doc:BoardDocument,patches:readonly Patch[]):{doc:ValidatedDocument;changeSet:ChangeSet}|undefined{
  if(!isValidatedHistoryDocument(doc))return;
  const seen=new Set<Id>(), updates=new Map<Id,BoardObject>();
  for(const patch of patches){
    if(patch.op!=="putObject"||!patch.value||typeof patch.value!=="object")return;
    const candidate=patch.value,id=candidate.id,old=objectById(doc,id);
    if(!old||seen.has(id))return;
    const scaled=!sameExceptGeometry(old,candidate);
    if(scaled){
      const fields=doc.flowGroups&&scaledFields(old,candidate);
      if(!fields||!sameExceptGeometry(old,candidate,fields))return;
    }
    seen.add(id);
    const value=geometryEdit(doc,old,candidate,scaled,patch);
    if(!value)return;
    if(value!==old)updates.set(id,value);
  }
  if(!updates.size)return {doc,changeSet:unchanged};
  const next=withGeometry(doc,updates.values());
  const connectors=affectedConnectors(doc,next,updates);
  if(!connectors)return;
  reuseConnections(doc,next);
  checkedDocuments.set(next,"published");
  const changeSet=freezeData<ChangeSet>({...unchanged,updated:[...updates.keys()],invalidatedConnectors:[...connectors]});
  return {doc:next as ValidatedDocument,changeSet};
}
function hasChanges(change: ChangeSet): boolean {
  return Boolean(change.added.length || change.updated.length || change.removed.length || change.assetsChanged.length || change.orderChanged || change.themeChanged || change.groupsChanged || change.locksChanged || change.scriptObjectsChanged || change.libraryChanged || change.definitionsChanged || change.automationChanged);
}
/** JSON values only. Key order is not semantic, child-array order is semantic. */
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => has(right, key) && equal(left[key], right[key]));
}
function dimsChanged(before: BoardObject | undefined, after: BoardObject | undefined): boolean {
  if(!before||!after||before.kind!==after.kind)return true;
  if(!("at" in before)||!("at" in after))return false;
  if(!equal(before.at,after.at))return true;
  if(before.kind==="text"&&after.kind==="text"&&(before.heightMode!=="fixed"||after.heightMode!=="fixed"))return true;
  if(!("width" in before)||!("width" in after))return false;
  return before.width!==after.width||before.height!==after.height||before.rotation!==after.rotation||
    before.kind==="shape"&&after.kind==="shape"&&(before.shape!==after.shape||before.imageSettings?.only!==after.imageSettings?.only);
}
function layoutChanged(old:BoardObject|undefined,next:BoardObject|undefined){
  return old?.kind !== "mindmap" || next?.kind !== "mindmap" || old.layout !== next.layout ||
    old.rootId !== next.rootId || old.theme !== next.theme || old.scale!==next.scale || old.spacing!==next.spacing ||
    !equal(old.density,next.density) || old.skin!==next.skin || !equal(old.branchColors,next.branchColors) || !equal(old.topics, next.topics);
}

function collectMetadataEdits(before:BoardDocument,after:BoardDocument,updated:Id[]){
  if(before.automation?.nodes!==after.automation?.nodes){
    const a=before.automation?.nodes,b=after.automation?.nodes,touched=new Set(updated);
    for(const id of [...Object.keys(a??{}),...Object.keys(b??{})]){
      if(!touched.has(id)&&before.objects[id]&&after.objects[id]&&!equal(a?.[id],b?.[id])){
        updated.push(id);touched.add(id);
      }
    }
  }
  const names=after.scriptObjects?.names,oldNames=before.scriptObjects?.names;
  if(names!==oldNames){
    const touched=new Set(updated);
    for(const key of [...Object.keys(names??{}),...Object.keys(oldNames??{})]){
      const owner=key.split("/",1)[0];
      if(names?.[key]!==oldNames?.[key]&&before.objects[owner]&&after.objects[owner]&&!touched.has(owner)){
        updated.push(owner);touched.add(owner);
      }
    }
  }
}

function diffObjects(before:BoardDocument,after:BoardDocument,candidates?:Iterable<Id>){
  const added: Id[] = [];
  const updated: Id[] = [];
  const removed: Id[] = [];
  const invalidatedMaps = new Set<Id>();
  const invalidatedConnectors = new Set<Id>();
  const movedAnchors = new Set<Id>();
  const allIds = candidates??(before.objects===after.objects?[]:before.order===after.order?before.order:new Set([...before.order, ...after.order]));
  for (const id of allIds) {
    const old = objectById(before, id);
    const next = objectById(after, id);
    if (equal(old, next)) continue;
    if (old && next) updated.push(id);
    else if (old) removed.push(id);
    else added.push(id);
    if (dimsChanged(old, next)) movedAnchors.add(id);
    if (old?.kind === "connector" || next?.kind === "connector") invalidatedConnectors.add(id);
    if (old?.kind === "mindmap" || next?.kind === "mindmap") {
      if(layoutChanged(old,next))invalidatedMaps.add(id);
      if(invalidatedMaps.has(id)||old?.kind==="mindmap"&&next?.kind==="mindmap"&&(!equal(old.origin,next.origin)||!equal(old.boardTransform,next.boardTransform)))movedAnchors.add(id);
    }
  }
  collectMetadataEdits(before,after,updated);
  if (movedAnchors.size||invalidatedConnectors.size) {
    for (const doc of [before, after]) {
      for(const id of movedAnchors)for(const line of incidentConnectorIds(doc,id))invalidatedConnectors.add(line);
      for(const id of invalidatedConnectors)for(const line of incidentConnectorIds(doc,id))invalidatedConnectors.add(line);
    }
  }
  return {added,updated,removed,invalidatedMaps:[...invalidatedMaps],invalidatedConnectors:[...invalidatedConnectors]};
}

/** Authoritative general diff for structural and non-geometry commands. */
export function diffDocuments(before: BoardDocument, after: BoardDocument): ChangeSet {
  const objects=diffObjects(before,after);
  const assetsChanged = before.assets===after.assets?[]:[...new Set([...Object.keys(before.assets), ...Object.keys(after.assets)])].filter(id =>
    !equal(has(before.assets, id) ? before.assets[id] : undefined, has(after.assets, id) ? after.assets[id] : undefined));
  return freezeData({
    ...objects,
    ...(!equal(before.flowGroups?.members,after.flowGroups?.members)?{groupsChanged:true}:{}),
    ...(!equal(before.layerLocks?.ids,after.layerLocks?.ids)?{locksChanged:true}:{}),
    ...(!equal(before.scriptObjects,after.scriptObjects)?{scriptObjectsChanged:true}:{}),
    ...(!equal(before.automation,after.automation)?{automationChanged:true}:{}),
    ...(!equal(before.componentDefinitions,after.componentDefinitions)?{definitionsChanged:true}:{}),
    ...(!equal(before.scriptLibrary,after.scriptLibrary)?{libraryChanged:true}:{}),
    assetsChanged, orderChanged: !equal(before.order, after.order), themeChanged: before.theme !== after.theme,
  });
}
