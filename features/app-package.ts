import type {BoardDocument,BoardObject} from "../core/document.ts";
import {isId,isRecord} from "../core/document.ts";
import {groupUnit,selectionGroupOf} from "../core/flow-groups.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import {mapReferences,validInteraction} from "../core/interactions.ts";
import {incident} from "../core/connection-index.ts";
import {selectionDocument,cloneFragment} from "./clipboard.ts";
import {compileComponentScript,moduleLinks,resolveAppSource} from "./interaction-modules.ts";
import {prepareTimeline,timelineScript} from "./interaction-animation.ts";
import {contextFor} from "./interaction-programs.ts";
import {lookup} from "./interaction-edits.ts";
import {completeAppParameters,parametersForDetach} from "./app-compatibility.ts";

type Available=(id:string)=>boolean;
type Args=Record<string,unknown>;
const MAX_MEMBERS=1000;
const app=(c?:Interaction)=>!!c&&timelineScript(c)&&/^(?:\s|\/\/[^\n]*\n)*(?:app|instance)\b/.test(c.script!);
function fail(message:string):never{throw new Error(message);}
function entry(doc:BoardDocument,id:unknown,available:Available){
  if(!isId(id)||!available(id))return fail("应用主按钮不存在、已隐藏或已锁定");
  const item=doc.objects[id];
  if(item?.kind!=="shape"||!item.interaction||!app(item.interaction))return fail("请选择带 app 脚本的独立主按钮");
  return {...item,interaction:item.interaction};
}
function codeSlots(c:Interaction){
  const {instance,uses}=moduleLinks(c);
  return new Set(instance?[instance]:uses);
}

/** Resolve the whole component, without executing code or touching media bytes.
 * References to module providers are code dependencies, never local data. */
export function appMembers(doc:BoardDocument,id:string,available:Available,extra:unknown=[]):string[]{
  entry(doc,id,available);
  if(!Array.isArray(extra)||extra.length>MAX_MEMBERS||!extra.every(isId)||new Set(extra).size!==extra.length)
    fail("members 需要至多 1000 个不重复的对象 ID");
  const ids=new Set<string>(),seenGroups=new Set<string>(),edges=incident(doc);
  function add(key:string){
    if(ids.has(key))return;
    if(!doc.objects[key]||!available(key))fail("组件成员失效、隐藏或被锁定 · "+key);
    if(ids.size>=MAX_MEMBERS)fail("一套组件最多包含 1000 个对象");
    ids.add(key);
  }
  add(id);
  for(const key of extra)add(key);
  for(const key of ids){
    const group=selectionGroupOf(doc,key);
    if(group&&!seenGroups.has(group)){
      seenGroups.add(group);
      for(const child of groupUnit(doc,group))add(child);
    }
    const c=doc.objects[key].interaction;
    if(c){
      const slots=app(c)?codeSlots(c):undefined;
      mapReferences(c,(ref,_field,owner,name)=>{
        if(ref.lost)fail("组件引用已失效 · "+(name??ref.id));
        if(!(owner===c&&name&&slots?.has(name)))add(ref.id);
        return ref;
      });
    }
    for(const wire of edges.get(key)??[]){
      const line=doc.objects[wire];
      if(line.kind==="connector"&&line.from.kind==="anchor"&&line.to.kind==="anchor"&&
         ids.has(line.from.objectId)&&ids.has(line.to.objectId))add(wire);
    }
  }
  return [...ids];
}

function overrides(c:Interaction,params:unknown){
  if(params===undefined)return c;
  if(!isRecord(params))return fail("parameters 需要键值对象");
  const parameters={...c.parameters};
  for(const [key,value] of Object.entries(params)){
    if(!Object.hasOwn(parameters,key)||typeof value!==typeof parameters[key])fail("参数不存在或类型不符 · "+key);
    parameters[key]=value as string|number|boolean;
  }
  if(!validInteraction({...c,parameters}))return fail("参数超出限制");
  return {...c,parameters};
}

function withoutCode(c:Interaction){
  const slots=codeSlots(c);
  return Object.fromEntries(Object.entries(c.aliases??{}).filter(([name])=>!slots.has(name)));
}

function validate(doc:BoardDocument,c:Interaction,available:Available){
  if(!validInteraction(c))fail("组件脚本或引用超出限制，请减少引用或使用独立副本");
  const get=lookup(doc),inputs=contextFor(c,get);
  const program=compileComponentScript(c,inputs,get,available);
  if(!program.app)fail("组件需要 app 脚本");
  prepareTimeline(doc,c,program,available).sample(0);
}

export function withAppParameters(doc:BoardDocument,id:string,parameters:unknown,available:Available):Interaction{
  const c=overrides(completeAppParameters(doc,entry(doc,id,available).interaction,available),parameters);
  validate(doc,c,available);
  return c;
}

/** Only a definition can change its parameter list. Copies may override values.
 * A removed field must be unused by both code and the visible caption. */
export function changeParameter(doc:BoardDocument,id:string,key:string,value:string|boolean|number|undefined,available:Available):Interaction{
  const item=entry(doc,id,available),c=item.interaction,parameters={...c.parameters};
  if(moduleLinks(c).instance)fail("请先转为独立脚本再增删参数");
  if(!isId(key)||!/^[a-zA-Z]\w{0,47}$/.test(key))fail("参数名应以英文字母开头，只含字母、数字和下划线，最多 48 个字符");
  if(value===undefined){
    if(!Object.hasOwn(parameters,key))fail("没有这个参数");
    if(item.label.includes("{param."+key+"}"))fail("请先去掉标题中的参数引用");
    delete parameters[key];
  }else{
    if(Object.hasOwn(parameters,key))fail("已存在同名参数");
    parameters[key]=value;
  }
  const next={...c,parameters};
  validate(doc,next,available);
  return next;
}

/** Bake the validated code into the local component. All object bindings stay local. */
export function detachApp(doc:BoardDocument,id:string,available:Available):Interaction{
  const {interaction:c,incompatible}=parametersForDetach(doc,entry(doc,id,available).interaction,available);
  const {source}=resolveAppSource(c,lookup(doc),available);
  const local={...c,script:source,aliases:withoutCode(c)};
  try{validate(doc,local,available);}
  catch(error){
    if(!incompatible.length)throw error;
    throw new Error((error as Error).message+"。无法直接转为独立脚本，本地值未更改。请在「检查参数与关联脚本」中按原件修复 "+
      incompatible.join("、")+" 的类型，旧值会保留在副本中。");
  }
  return local;
}

function linkedCopy(id:string,c:Interaction,copy:Interaction){
  const {instance}=moduleLinks(c);
  const aliases:Record<string,Reference>=withoutCode(copy);
  let key="appSource",i=1;
  while(Object.hasOwn(aliases,key))key="appSource"+ ++i;
  aliases[key]=instance?c.aliases![instance]:{id};
  return {...copy,aliases,script:"instance("+key+")"};
}

/** A package leaving this document has no way to consult its original owner. */
export function portableApp(doc:BoardDocument,id:string,available:Available):BoardDocument{
  const fragment=selectionDocument(doc,appMembers(doc,id,available))!;
  const objects={...fragment.objects};
  for(const key of fragment.order){
    const item=objects[key];
    if(app(item.interaction))objects[key]={...item,interaction:detachApp(doc,key,available)};
  }
  return {...fragment,objects};
}

/** Build an atomic, replayable insertion. Deterministic IDs let later ops in a
 * retained MCP plan refer to its children. Only the editor commits the result. */
export function instantiateApp(doc:BoardDocument,op:Args,available:Available){
  const owner=entry(doc,op.id,available);
  const {x,y,newId,linked=true}=op;
  if(!isId(newId)||Object.hasOwn(doc.objects,newId)||Object.hasOwn(doc.assets,newId)||Object.hasOwn(doc.flowGroups?.members??{},newId))
    return fail("newId 必须是未使用的有效对象 ID");
  if(typeof x!=="number"||typeof y!=="number"||!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||typeof linked!=="boolean")
    return fail("x 和 y 需要整数坐标，linked 需要布尔值");
  const ids=appMembers(doc,owner.id,available,op.members);
  const fragment=selectionDocument(doc,ids)!;
  const mapping:Record<string,string>={},groups:Record<string,string[]>={};
  const taken=new Set([newId,...doc.order,...Object.keys(doc.flowGroups?.members??{}),...Object.keys(doc.assets)]);
  let n=0;
  function allocate(kind:string,old?:string){
    if(old===owner.id)return mapping[old]=newId;
    let key:string;
    do{key=newId.slice(0,100)+"."+kind+"."+(++n);}while(taken.has(key));
    taken.add(key);
    if(old)mapping[old]=key;
    return key;
  }
  const media=new Map(Object.keys(fragment.assets).map(id=>[id,id] as const));
  const copies=cloneFragment(doc,fragment,media,{x:x-owner.at.x,y:y-owner.at.y},allocate);
  if(!copies)fail("无法分配副本编号");
  if(copies.groupPatch)for(const [id,members] of Object.entries(copies.groupPatch.members))
    if(!Object.hasOwn(doc.flowGroups?.members??{},id))groups[id]=[...members];
  const objects:BoardObject[]=fragment.order.map(key=>{
    const next=copies.objects.get(mapping[key])!,c=doc.objects[key].interaction;
    if(!c||!app(c))return next;
    const hydrated=linked?completeAppParameters(doc,c,available):parametersForDetach(doc,c,available).interaction;
    const current=hydrated===c?next.interaction!:{...next.interaction!,parameters:hydrated.parameters};
    let interaction:Interaction;
    if(linked&&key===owner.id){
      interaction=linkedCopy(key,c,current);
    }else if(!linked){
      interaction={...current,script:resolveAppSource(c,lookup(doc),available).source,aliases:withoutCode(current)};
    }else{
      const aliases={...current.aliases};
      for(const name of codeSlots(c)){
        const ref=c.aliases![name];
        if(!mapping[ref.id])aliases[name]=ref;
      }
      interaction={...current,aliases};
    }
    if(key===owner.id)interaction=overrides(interaction,op.parameters);
    return {...next,interaction};
  });
  const after={...doc,objects:{...doc.objects,...Object.fromEntries(objects.map(item=>[item.id,item]))},
    order:[...doc.order,...copies.ids],...(copies.groupPatch?{flowGroups:{baseVersion:doc.flowGroups!.baseVersion,members:copies.groupPatch.members}}:{})};
  const allowed=(id:string)=>copies.objects.has(id)||available(id);
  for(const item of objects)if(item.interaction&&app(item.interaction))validate(after,item.interaction,allowed);
  return {objects,groups,mapping};
}
