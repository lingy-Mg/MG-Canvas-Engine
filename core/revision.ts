import {stabilize} from "./binding-keys.ts";
import {assertDocument,contentVersion,freezeData,isId,isRecord,baseSchema,organization} from "./document.ts";
import type {BoardAsset,BoardDocument,BoardObject,GroupMembers,Id,ValidatedDocument} from "./document.ts";
import type {ChangeSet,ReplayChange} from "./history.ts";
import {validatedGeometry,validatedOrganization,validatedTheme} from "./history.ts";

// The snapshot preceding a local append has no slot for that object.
export const replayRevision:ReplayChange=(source,before,after,change)=>{
  const revision=revisionBetween(before,after,change);
  if(!revision.order)return applyRevision(source,revision);
  const touched=new Set([...change.added,...change.updated]);
  const order=revision.order.filter(id=>source.objects[id]||touched.has(id));
  return applyRevision(source,{...revision,order});
};

/** Exact committed values, including automatic connector changes and undo. Normal
 * insertions append to the receiver's order so two independent inserts commute. */
export type Revision=Readonly<{
  put:readonly BoardObject[];remove:readonly Id[];
  assets:readonly BoardAsset[];drop:readonly Id[];
  order?:readonly Id[];groups?:GroupMembers|null;locks?:readonly Id[]|null;theme?:string;
  scriptObjects?:BoardDocument["scriptObjects"]|null;
  automation?:BoardDocument["automation"]|null;
  componentDefinitions?:BoardDocument["componentDefinitions"]|null;
  scriptLibrary?:BoardDocument["scriptLibrary"]|null;
}>;

export function revisionBetween(before:BoardDocument,after:BoardDocument,change:ChangeSet):Revision{
  const deleted=new Set(change.removed);
  const natural=change.orderChanged?[...before.order.filter(id=>!deleted.has(id)),...change.added]:before.order;
  return {
    // A script-name edit marks its owner as touched for locks and undo only.
    // Do not serialize an unchanged table just to transmit a new name.
    put:[...change.updated,...change.added].filter(id=>before.objects[id]!==after.objects[id]).map(id=>after.objects[id]),remove:change.removed,
    assets:change.assetsChanged.flatMap(id=>after.assets[id]??[]),
    drop:change.assetsChanged.filter(id=>!after.assets[id]),
    ...(natural!==after.order&&natural.some((id,i)=>id!==after.order[i])?{order:after.order}:{}),
    ...(change.groupsChanged?{groups:after.flowGroups?.members??null}:{}),
    ...(change.locksChanged?{locks:after.layerLocks?.ids??null}:{}),
    ...(change.scriptObjectsChanged?{scriptObjects:after.scriptObjects??null}:{}),
    ...(change.automationChanged?{automation:after.automation??null}:{}),
    ...(change.definitionsChanged?{componentDefinitions:after.componentDefinitions??null}:{}),
    ...(change.libraryChanged?{scriptLibrary:after.scriptLibrary??null}:{}),
    ...(change.themeChanged?{theme:after.theme}:{}),
  };
}

export function revisionKeys(revision:Revision):string[]{
  return [
    ...revision.put.map(item=>"object/"+item.id),...revision.remove.map(id=>"object/"+id),
    ...revision.assets.map(item=>"asset/"+item.id),...revision.drop.map(id=>"asset/"+id),
    ...(revision.locks!==undefined?["locks"]:[]),
    ...(revision.scriptObjects!==undefined?["scriptObjects"]:[]),
    ...(revision.automation!==undefined?["automation"]:[]),
    ...(revision.componentDefinitions!==undefined?["componentDefinitions"]:[]),
    ...(revision.scriptLibrary!==undefined?["scriptLibrary"]:[]),
    ...(revision.groups!==undefined?["groups"]:[]),...(revision.theme!==undefined?["theme"]:[]),
    ...(revision.order?["order"]:[]),
  ];
}

function invalid():never{throw new Error("画板变更无效。");}

function validateRevision(revision:Revision){
  if(!isRecord(revision))invalid();
  const {put,remove,assets,drop,theme,order,groups,locks}=revision;
  if(![put,remove,assets,drop].every(Array.isArray)||
    order!==undefined&&!Array.isArray(order)||groups!==undefined&&groups!==null&&(!isRecord(groups)||!Object.keys(groups).length)||
    locks!==undefined&&locks!==null&&(!Array.isArray(locks)||!locks.length)||
    theme!==undefined&&typeof theme!=="string")invalid();
}

function fastRevision(doc:BoardDocument,revision:Revision){
  const {put,remove,assets,drop,theme,order,groups,locks,scriptObjects}=revision;
  if(remove.length||assets.length||drop.length||order!==undefined||scriptObjects!==undefined||
    revision.automation!==undefined||revision.componentDefinitions!==undefined||revision.scriptLibrary!==undefined)return;
  if(!put.length){
    if(theme!==undefined){
      if(groups===undefined&&locks===undefined)return validatedTheme(doc,theme);
      return;
    }
    if(groups!==undefined&&locks===undefined)return validatedOrganization(doc,{op:"setFlowGroups",members:groups??{}});
    if(locks!==undefined&&groups===undefined)return validatedOrganization(doc,{op:"setLocks",ids:locks??[]});
    return;
  }
  if((put.length<=128||doc.flowGroups)&&groups===undefined&&locks===undefined&&theme===undefined&&
      put.every(item=>isRecord(item)&&isId(item.id)))return validatedGeometry(doc,put.map(value=>({op:"putObject",value})))?.doc;
}

function revisedObjects(doc:BoardDocument,{remove,put}:Revision){
  const objects:Record<string,BoardObject>=Object.assign(Object.create(null),doc.objects);
  const added:Id[]=[],changed=new Set<Id>();
  for(const id of remove){
    if(!isId(id)||!objects[id])invalid();
    delete objects[id];changed.add(id);
  }
  for(const item of put){
    if(!isRecord(item)||!isId(item.id)||changed.has(item.id))invalid();
    if(!objects[item.id])added.push(item.id);
    changed.add(item.id);objects[item.id]=item;
  }
  return {objects,added};
}

function revisedAssets(doc:BoardDocument,{assets,drop}:Revision){
  if(!assets.length&&!drop.length)return doc.assets;
  const resources:Record<string,BoardAsset>=Object.assign(Object.create(null),doc.assets);
  for(const id of drop){
    if(!isId(id)||!resources[id])invalid();
    delete resources[id];
  }
  for(const meta of assets){
    if(!isRecord(meta)||!isId(meta.id)||doc.assets[meta.id]||resources[meta.id])invalid();
    resources[meta.id]=meta;
  }
  return resources;
}

function revisionCandidate(doc:BoardDocument,revision:Revision){
  const {remove,theme,order,groups,locks,scriptObjects}=revision;
  const {objects,added}=revisedObjects(doc,revision);
  const assets=revisedAssets(doc,revision);
  const members=groups===undefined?doc.flowGroups?.members:groups;
  const needed=contentVersion(Object.values(objects));
  const base=needed===1&&baseSchema(doc)===2?2:needed;
  const book=scriptObjects===undefined?doc.scriptObjects:scriptObjects;
  const automation=revision.automation===undefined?doc.automation:revision.automation;
  const definitions=revision.componentDefinitions===undefined?doc.componentDefinitions:revision.componentDefinitions;
  const library=revision.scriptLibrary===undefined?doc.scriptLibrary:revision.scriptLibrary;
  const next:BoardDocument={
    id:doc.id,theme:theme??doc.theme,objects,assets,
    ...(book!=null?{scriptObjects:book}:{}),
    ...(automation!=null?{automation}:{}),
    ...(definitions!=null?{componentDefinitions:definitions}:{}),
    ...(library!=null?{scriptLibrary:library}:{}),
    ...organization(base,objects,members??undefined,locks===undefined?doc.layerLocks?.ids:locks??undefined),
    order:order??(remove.length||added.length?[...doc.order.filter(id=>objects[id]),...added]:doc.order),
  };
  return next;
}

/** Consume an owned, decoded revision. Validate the whole candidate before publishing it. */
export function applyRevision(doc:BoardDocument,revision:Revision):ValidatedDocument{
  validateRevision(revision);
  const fast=fastRevision(doc,revision);
  if(fast)return fast;
  const next=revisionCandidate(doc,revision);
  const {put,assets,scriptObjects}=revision;
  const {objects,automation,scriptLibrary:library,componentDefinitions:definitions}=next;
  assertDocument(next);
  if(next.schemaVersion>=9&&stabilize(objects,doc.objects)!==objects)invalid();
  for(const item of put)freezeData(item);
  for(const asset of assets)freezeData(asset);
  if(next.flowGroups)freezeData(next.flowGroups);
  if(next.layerLocks)freezeData(next.layerLocks);
  if(scriptObjects)freezeData(scriptObjects);
  if(library)freezeData(library);
  if(definitions)freezeData(definitions);
  if(automation&&automation!==doc.automation)freezeData(automation);
  Object.freeze(next.objects);Object.freeze(next.order);Object.freeze(next.assets);
  return Object.freeze(next) as ValidatedDocument;
}
