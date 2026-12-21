import type {BoardDocument,BoardObject,ComponentDefinition} from "../core/document.ts";
import {isId,objectAssetId,isRecord} from "../core/document.ts";
import type {Patch} from "../core/history.ts";
import {moduleName} from "../core/script-library.ts";
import {app,entry,appMembers,independentInteraction} from "./app-members.ts";
import {validateApp,instantiateApp} from "./app-package.ts";
import {moduleLinks} from "./interaction-linker.ts";
import {selectionDocument} from "./clipboard.ts";
import {placeApp} from "./app-layout.ts";
import {appUpdatePatches,verifyPlacements} from "./app-compatibility.ts";

type Available=(id:string)=>boolean;
type Args=Record<string,unknown>;

function key(name:unknown){
  if(!moduleName(name))throw new Error("组件名以汉字或字母开头，最多 48 字，可含数字、点、横线和下划线");
  return name;
}
function find(doc:BoardDocument,name:string):ComponentDefinition{
  const def=doc.componentDefinitions?.[key(name)];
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

/** The library owns its own snapshot, never an ID into the live canvas.
 * Users can remove every placement. Runtime only sees concrete local scripts,
 * parameters and references, with no library lookup on the animation path. */
export function defineComponent(doc:BoardDocument,id:string,name:string,available:Available,extra:unknown=[],labels?:unknown):Patch[]{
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
    for(const item of Object.values(doc.objects))unused.delete(objectAssetId(item)??"");
    for(const [other,def] of Object.entries(doc.componentDefinitions!))if(other!==name)
      for(const id of Object.keys(def.members.assets))unused.delete(id);
    for(const id of unused)patches.push({op:"removeAsset",id});
  }
  return patches;
}

export function insertComponent(doc:BoardDocument,args:Args,available:Available){
  const name=key(args.name),{owner:id,members}=find(doc,name);
  if(!isId(args.newId))throw new Error("请提供新组件的编号");
  if((args.x===undefined)!==(args.y===undefined))throw new Error("需同时提供 x 和 y 或一起省略");
  const position=args.x===undefined?placeApp(doc,{id},available,members):{x:args.x,y:args.y};
  const copy=instantiateApp(doc,{...args,id,name,...position},available,members);
  return {...copy,...position,id,name};
}

export function componentPatches(doc:BoardDocument,copy:ReturnType<typeof insertComponent>):Patch[]{
  const patches:Patch[]=copy.objects.map((value:BoardObject)=>({op:"putObject",value}));
  if(Object.keys(copy.groups).length)patches.push({op:"setFlowGroups",members:{...doc.flowGroups?.members,...copy.groups}});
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
    const {owner,members,labels}=find(doc,name),c=members.objects[owner].interaction!,ids=placements.get(name)??[];
    return {name,memberCount:members.order.length,linkedCount:ids.length,
      ...(args.name===undefined?{}:{ids:ids.slice(0,100),...(labels?{labels}:{}),parameters:c.parameters??{},libraries:moduleLinks(c).libraries??[]}),
      ...(args.includeSource?{source:c.script}:{})};
  });
  return {components};
}
