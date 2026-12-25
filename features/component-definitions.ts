import type {BoardDocument,BoardObject,ComponentDefinition} from "../core/document.ts";
import {isId,objectAssetIds,isRecord,contentVersion,organization} from "../core/document.ts";
import type {Patch} from "../core/history.ts";
import {componentName,moduleName} from "../core/script-library.ts";
import {app,entry,appMembers,independentInteraction} from "./app-members.ts";
import {validateApp,instantiateApp,clonePackage} from "./app-package.ts";
import {moduleLinks} from "./interaction-linker.ts";
import {selectionDocument} from "./clipboard.ts";
import {incident} from "../core/connection-index.ts";
import {groupableNodes,groupedMembers,groupUnit} from "../core/flow-groups.ts";
import {scopeContents} from "./automation-scopes.ts";
import {placeApp,fragmentPosition} from "./app-layout.ts";
import {appUpdatePatches,verifyPlacements} from "./app-compatibility.ts";

type Available=(id:string)=>boolean;
type Args=Record<string,unknown>;

function key(name:unknown){
  if(!componentName(name))throw new Error("组件名称限 1 到 48 字，首尾不要留空格");
  return name;
}
function appKey(name:unknown){
  if(!moduleName(name))throw new Error("组件名以汉字或字母开头，最多 48 字，可含数字、点、横线和下划线");
  return name;
}
function find(doc:BoardDocument,name:string):ComponentDefinition{
  key(name);
  const def=doc.componentDefinitions?.[name];
  if(!def)throw new Error("找不到自定义组件 · "+name);
  return def;
}
function linkedIds(doc:BoardDocument,name:string){
  return doc.order.filter(id=>doc.objects[id].interaction?.definition===name);
}
function validateMembers(doc:BoardDocument,members:BoardDocument){
  const scope=doc.scriptLibrary?{...members,scriptLibrary:doc.scriptLibrary}:members;
  const known=(id:string)=>Object.hasOwn(members.objects,id);
  for(const id of members.order){
    const c=members.objects[id].interaction;
    if(!app(c))continue;
    const links=moduleLinks(c!);
    if(links.instance||links.uses.length)throw new Error("请将共享逻辑放入画板代码库");
    validateApp(scope,c!,known);
  }
}

/** A fragment has an anchor for deterministic IDs, not a controller. Normal
 * grouping semantics survive, including nested groups and internal wiring.
 * Section boundaries cannot be group children, so retain their native scope. */
export function selectionDefinition(doc:BoardDocument,selection:readonly string[],available:Available,
                                    ranges?:ReadonlyMap<string,ReadonlySet<string>>):ComponentDefinition{
  if(!selection.length||!selection.every(isId))throw new Error("请选择要保存的画布元素");
  const ids=new Set<string>();
  function add(id:string){
    if(ids.has(id))return;
    if(!Object.hasOwn(doc.objects,id)||!available(id))throw new Error("组件成员不存在、被锁定或隐藏 · "+id);
    if(ids.size>=1000)throw new Error("每份组件最多 1000 个对象");
    ids.add(id);
  }
  for(const id of selection){
    if(Object.hasOwn(doc.flowGroups?.members??{},id))for(const child of groupUnit(doc,id))add(child);
    else add(id);
  }
  const lines=incident(doc);
  for(const id of ids){
    const item=doc.objects[id];
    if(item.kind==="section")for(const child of scopeContents(doc,id))add(child);
    if(app(item.interaction))for(const child of appMembers(doc,id,available))add(child);
    for(const key of lines.get(id)??[]){
      const line=doc.objects[key];
      if(line.kind==="connector"&&line.from.kind==="anchor"&&line.to.kind==="anchor"&&
         ids.has(line.from.objectId)&&ids.has(line.to.objectId))add(key);
    }
  }
  const fragment=selectionDocument(doc,[...ids],undefined,ranges);
  if(!fragment)throw new Error("没有可以保存的画布元素");
  const objects={...fragment.objects};
  for(const key of fragment.order){
    const item=objects[key];
    if(app(item.interaction))objects[key]={...item,interaction:independentInteraction(doc,key,available)};
  }
  const members={...fragment,objects};
  const roots=groupableNodes(members,members.order);
  if(roots){
    let n=1;
    while(objects["fragment"+n]||members.assets["fragment"+n]||members.flowGroups?.members["fragment"+n]||members.automation?.nodes?.["fragment"+n])n++;
    const groups=groupedMembers(members,"fragment"+n,roots);
    Object.assign(members,organization(contentVersion(Object.values(objects)),objects,groups));
  }
  const owner=Object.hasOwn(objects,selection[0])?selection[0]:fragment.order[0];
  return {kind:"fragment",owner,members};
}

export function renameComponent(doc:BoardDocument,name:string,newName:string,available:Available):Patch[]{
  const def=find(doc,name);
  if(name===newName)return [];
  if(def.kind!=="fragment")appKey(newName);
  if(doc.componentDefinitions?.[key(newName)])throw new Error("已有同名组件 · "+newName);
  const patches:Patch[]=[{op:"setComponentDefinition",name,value:null},{op:"setComponentDefinition",name:newName,value:def}];
  for(const id of linkedIds(doc,name)){
    const item=entry(doc,id,available);
    patches.push({op:"putObject",value:{...item,interaction:{...item.interaction,definition:newName}}});
  }
  return patches;
}

export function insertFragment(doc:BoardDocument,def:ComponentDefinition,args:Args){
  const {owner:id,members}=def,name=key(args.name),{x,y,newId}=args;
  if(def.kind!=="fragment"||args.linked!==undefined&&args.linked!==false||args.parameters!==undefined)
    throw new Error("普通组件按独立选区放置，无需关联或应用参数");
  if(!isId(newId)||doc.objects[newId]||doc.assets[newId]||doc.flowGroups?.members[newId]||members.assets[newId]||doc.automation?.nodes?.[newId])throw new Error("请为首个元素填写未占用的编号");
  if(x!==undefined||y!==undefined){
    if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y))throw new Error("请同时提供整数坐标 x、y 或一起省略");
  }
  const position=fragmentPosition(doc,members,x===undefined?undefined:{x:x as number,y:y as number});
  const {copies:copy,mapping,groups}=clonePackage(doc,members,id,newId,position.delta,true);
  return {name,id,x:position.x,y:position.y,mapping,groups,objects:[...copy.objects.values()],automationPatches:copy.automationPatches};
}

/** The library owns its own snapshot, never an ID into the live canvas.
 * Users can remove every placement. Runtime only sees concrete local scripts,
 * parameters and references, with no library lookup on the animation path. */
export function defineComponent(doc:BoardDocument,id:string,name:string,available:Available,extra:unknown=[],labels?:unknown,generic?:unknown):Patch[]{
  if(generic!==undefined&&typeof generic!=="boolean")throw new Error("generic 需要布尔值");
  if(generic||!app(doc.objects[id]?.interaction)){
    if(labels!==undefined)throw new Error("普通组件无需设置应用参数名");
    key(name);
    if(doc.componentDefinitions?.[name])throw new Error("已有同名组件 · "+name);
    if(!Array.isArray(extra))throw new Error("members 需要对象编号数组");
    return [{op:"setComponentDefinition",name,value:selectionDefinition(doc,[id,...extra],available)}];
  }
  appKey(name);
  const owner=entry(doc,id,available);
  if(doc.componentDefinitions?.[key(name)])throw new Error("已有同名组件 · "+name);
  const fragment=selectionDocument(doc,appMembers(doc,id,available,extra))!;
  const objects={...fragment.objects};
  for(const member of fragment.order){
    const item=objects[member];
    if(app(item.interaction))objects[member]={...item,interaction:independentInteraction(doc,member,available)};
  }
  // Explicit, non-scripted decoration is part of the reusable composition.
  // These stable references travel through the clipboard without using aliases.
  if(Array.isArray(extra)&&extra.length){
    const own=objects[id],c=own.interaction!,known=new Set(appMembers(doc,id,available));
    const additions=extra.filter(key=>!known.has(key)).map(id=>({id}));
    if(additions.length)objects[id]={...own,interaction:{...c,parts:[...c.parts??[],...additions]}};
  }
  const members={...fragment,objects};
  validateMembers(doc,members);
  const interaction={...objects[id].interaction!,definition:name};
  if(labels!==undefined&&(!isRecord(labels)||Object.entries(labels).some(([k,v])=>
     !Object.hasOwn(interaction.parameters??{},k)||typeof v!=="string"||!v.trim()||v.length>64)))
    throw new Error("参数显示名必须对应现有参数，长度为 1 到 64 字");
  return [{op:"setComponentDefinition",name,value:{owner:id,members,...(labels?{labels:labels as Record<string,string>}:{})}},
    ...appUpdatePatches(doc,owner.id,interaction,available).map(p=>p.value.id===id?
      {op:"putObject" as const,value:{...p.value,interaction}}:p)];
}

/** Publish only event / rendering logic. Existing instances keep their own data,
 * geometry and references. A single locked or incompatible recipient rejects
 * the whole transaction before any write. */
export function updateComponent(doc:BoardDocument,name:string,source:string,available:Available):Patch[]{
  const definition=find(doc,name),{owner,members}=definition;
  if(definition.kind==="fragment")throw new Error("普通组件独立放置，没有要同步的主脚本");
  const original=members.objects[owner],c=original.interaction!;
  if(typeof source!=="string"||!app({...c,script:source}))throw new Error("组件需要完整的 app() 脚本");
  if(c.script===source)return [];
  const next={...members,objects:{...members.objects,[owner]:{...original,interaction:{...c,script:source}}}};
  validateMembers(doc,next);
  const patches:Patch[]=[{op:"setComponentDefinition",name,value:{...definition,members:next}}];
  const objects={...doc.objects},ids=linkedIds(doc,name);
  for(const id of ids){
    const item=entry(doc,id,available);
    const interaction={...item.interaction,script:source};
    objects[id]={...item,interaction};
    patches.push({op:"putObject",value:objects[id]});
  }
  verifyPlacements(doc,{...doc,objects},ids,available);
  return patches;
}

export function detachComponent(doc:BoardDocument,id:string,available:Available):Patch[]{
  const owner=entry(doc,id,available);
  if(!owner.interaction.definition&&!moduleLinks(owner.interaction).instance)throw new Error("该组件已经独立");
  const local=independentInteraction(doc,id,available);
  return appUpdatePatches(doc,id,local,available);
}

export function removeComponent(doc:BoardDocument,name:string):Patch[]{
  const {members}=find(doc,name);
  const links=linkedIds(doc,name);
  if(links.length)throw new Error("仍有 "+links.length+" 份关联，请先解除关联或移除对应组件");
  const patches:Patch[]=[{op:"setComponentDefinition",name,value:null}];
  const unused=new Set(Object.keys(members.assets));
  if(unused.size){
    for(const item of Object.values(doc.objects))for(const id of objectAssetIds(item))unused.delete(id);
    for(const [other,def] of Object.entries(doc.componentDefinitions!))if(other!==name)
      for(const id of Object.keys(def.members.assets))unused.delete(id);
    for(const id of unused)patches.push({op:"removeAsset",id});
  }
  return patches;
}

export function insertComponent(doc:BoardDocument,args:Args,available:Available){
  const name=key(args.name),definition=find(doc,name),{owner:id,members}=definition;
  if(definition.kind==="fragment")return insertFragment(doc,definition,args);
  if(!isId(args.newId))throw new Error("请提供新组件的编号");
  if((args.x===undefined)!==(args.y===undefined))throw new Error("需同时提供 x 和 y 或一起省略");
  const position=args.x===undefined?placeApp(doc,{id},available,members):{x:args.x,y:args.y};
  const copy=instantiateApp(doc,{...args,id,name,...position},available,members);
  return {...copy,...position,id,name};
}

export function componentPatches(doc:BoardDocument,copy:ReturnType<typeof insertComponent>):Patch[]{
  const patches:Patch[]=copy.objects.map((value:BoardObject)=>({op:"putObject",value}));
  if(Object.keys(copy.groups).length)patches.push({op:"setFlowGroups",members:{...doc.flowGroups?.members,...copy.groups}});
  patches.push(...copy.automationPatches??[]);
  return patches;
}
export function inspectComponents(doc:BoardDocument,args:Args,available:Available){
  if(args.includeSource!==undefined&&typeof args.includeSource!=="boolean"||args.includeSource&&args.name===undefined)
    throw new Error("请指定要查看脚本的自定义组件名称");
  const names=args.name===undefined?Object.keys(doc.componentDefinitions??{}):[key(args.name)];
  const placements=new Map<string,string[]>();
  for(const id of doc.order){
    const name=doc.objects[id].interaction?.definition;
    if(name&&available(id)){
      if(!placements.has(name))placements.set(name,[]);
      placements.get(name)!.push(id);
    }
  }
  const components=names.map(name=>{
    const {owner,members,labels,kind}=find(doc,name),c=members.objects[owner].interaction!,ids=placements.get(name)??[];
    if(kind==="fragment")return {name,kind,memberCount:members.order.length,linkedCount:0,
      assetCount:Object.keys(members.assets).length,...(args.name===undefined?{}:{owner,types:[...new Set(members.order.map(id=>members.objects[id].kind))]})};
    return {name,memberCount:members.order.length,linkedCount:ids.length,
      ...(args.name===undefined?{}:{ids:ids.slice(0,100),...(labels?{labels}:{}),parameters:c.parameters??{},libraries:moduleLinks(c).libraries??[]}),
      ...(args.includeSource?{source:c.script}:{})};
  });
  return {components};
}
