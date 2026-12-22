import type {BoardDocument,BoardObject} from "../core/document.ts";
import {isId,isRecord} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import {validInteraction} from "../core/interactions.ts";
import {app,entry,codeSlots,appMembers,independentInteraction} from "./app-members.ts";
export {appMembers} from "./app-members.ts";
import {selectionDocument,cloneFragment} from "./clipboard.ts";
import {compileComponentScript,moduleLinks,resolveAppSource} from "./interaction-modules.ts";
import {prepareTimeline} from "./interaction-animation.ts";
import {contextFor} from "./interaction-programs.ts";
import {lookup} from "./interaction-edits.ts";
import {completeAppParameters,parametersForDetach} from "./app-compatibility.ts";

type Available=(id:string)=>boolean;
type Args=Record<string,unknown>;
function fail(message:string):never{throw new Error(message);}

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

export function validateApp(doc:BoardDocument,c:Interaction,available:Available){
  if(!validInteraction(c))fail("组件脚本或引用超出限制，请减少引用或使用独立副本");
  const get=lookup(doc),inputs=contextFor(c,get);
  const program=compileComponentScript(c,inputs,get,available);
  if(!program.app)fail("组件需要 app 脚本");
  prepareTimeline(doc,c,program,available).sample(0);
}

export function withAppParameters(doc:BoardDocument,id:string,parameters:unknown,available:Available):Interaction{
  const c=overrides(completeAppParameters(doc,entry(doc,id,available).interaction,available),parameters);
  validateApp(doc,c,available);
  return c;
}

/** Only a definition can change its parameter list. Copies may override values.
 * A removed field must be unused by both code and the visible caption. */
export function changeParameter(doc:BoardDocument,id:string,key:string,value:string|boolean|number|undefined,available:Available):Interaction{
  const item=entry(doc,id,available),c=item.interaction,parameters={...c.parameters};
  if(c.definition)fail("请先解除关联，再增删本组件参数");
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
  if(value===undefined&&c.parameterLabels){
    const {[key]:_,...rest}=c.parameterLabels;
    next.parameterLabels=rest;
  }
  validateApp(doc,next,available);
  return next;
}

/** Bake the validated code into the local component. All object bindings stay local. */
export function detachApp(doc:BoardDocument,id:string,available:Available):Interaction{
  const {interaction:c,incompatible}=parametersForDetach(doc,entry(doc,id,available).interaction,available);
  const {source}=resolveAppSource(c,lookup(doc),available);
  const {definition:_,...rest}=c;
  const labels=c.definition&&doc.componentDefinitions?.[c.definition]?.labels;
  const local={...rest,script:source,aliases:withoutCode(c),...(labels?{parameterLabels:labels}:{})};
  try{validateApp(doc,local,available);}
  catch(error){
    if(!incompatible.length)throw error;
    throw new Error((error as Error).message+"。无法直接转为独立脚本，本地值未更改。请在「检查参数与关联脚本」中按原件修复 "+
      incompatible.join("、")+" 的类型，旧值会保留在副本中。");
  }
  return local;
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

/** Shared identity allocation for ordinary material and older scripted apps.
 * All object, connector, DOM control and data references use one remapping. */
export function clonePackage(doc:BoardDocument,fragment:BoardDocument,anchor:string,newId:string,
                             delta:{x:number;y:number},defaults:boolean){
  const mapping:Record<string,string>={},groups:Record<string,string[]>={};
  const taken=new Set([newId,...doc.order,...Object.keys(doc.flowGroups?.members??{}),...Object.keys(doc.assets),...Object.keys(fragment.assets),...Object.keys(doc.automation?.nodes??{})]);
  let n=0;
  function allocate(kind:string,old?:string){
    if(old===anchor)return mapping[old]=newId;
    let key:string;
    do{key=newId.slice(0,100)+"."+kind+"."+(++n);}while(taken.has(key));
    taken.add(key);
    if(old)mapping[old]=key;
    return key;
  }
  const media=new Map(Object.keys(fragment.assets).map(id=>[id,id] as const));
  const copies=cloneFragment(doc,fragment,media,delta,allocate,{defaults});
  if(!copies)fail("无法分配副本编号");
  if(copies.groupPatch)for(const [id,members] of Object.entries(copies.groupPatch.members))
    if(!Object.hasOwn(doc.flowGroups?.members??{},id))groups[id]=[...members];
  return {copies,mapping,groups};
}

/** Build an atomic, replayable insertion. Deterministic IDs let later ops in a
 * retained MCP plan refer to its children. Only the editor commits the result. */
export function instantiateApp(doc:BoardDocument,op:Args,available:Available,template?:BoardDocument){
  const source=template??doc,visible=template?(id:string)=>Object.hasOwn(source.objects,id):available;
  const owner=entry(source,op.id,visible);
  const {x,y,newId,linked=false}=op;
  const definition=template?op.name:owner.interaction.definition;
  if(linked&&(typeof definition!=="string"||!Object.hasOwn(doc.componentDefinitions??{},definition)))
    return fail("请先用 defineComponent 命名保存整套组件，再创建关联副本");
  if(!isId(newId)||Object.hasOwn(doc.objects,newId)||Object.hasOwn(doc.assets,newId)||Object.hasOwn(doc.flowGroups?.members??{},newId))
    return fail("newId 必须是未使用的有效对象 ID");
  if(typeof x!=="number"||typeof y!=="number"||!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||typeof linked!=="boolean")
    return fail("x 和 y 需要整数坐标，linked 需要布尔值");
  const ids=template?.order??appMembers(doc,owner.id,available,op.members);
  const fragment=template??selectionDocument(doc,ids)!;
  const {copies,mapping,groups}=clonePackage(doc,fragment,owner.id,newId,{x:x-owner.at.x,y:y-owner.at.y},!!template);
  const objects:BoardObject[]=fragment.order.map(key=>{
    const next=copies.objects.get(mapping[key])!,c=source.objects[key].interaction;
    if(!c||!app(c))return next;
    // Keep the concrete program on every owner. Only the binding IDs are
    // rewritten. Board-local functions remain shared explicitly by name.
    const local=independentInteraction(source,key,visible);
    const aliases={...next.interaction!.aliases};
    for(const slot of codeSlots(c))delete aliases[slot];
    let interaction:Interaction={...local,...(next.interaction?.parts?{parts:next.interaction.parts}:{}),...(c.aliases?{aliases}:{})};
    if(key===owner.id){
      interaction=overrides(interaction,op.parameters);
      const labels=typeof definition==="string"&&doc.componentDefinitions?.[definition]?.labels;
      if(linked)interaction={...interaction,definition:definition as string};
      else if(labels)interaction={...interaction,parameterLabels:labels};
    }
    return {...next,interaction};
  });
  const after={...doc,objects:{...doc.objects,...Object.fromEntries(objects.map(item=>[item.id,item]))},
    order:[...doc.order,...copies.ids],...(copies.groupPatch?{flowGroups:{baseVersion:doc.flowGroups?.baseVersion??fragment.flowGroups!.baseVersion,members:copies.groupPatch.members}}:{})};
  const allowed=(id:string)=>copies.objects.has(id)||available(id);
  for(const item of objects)if(item.interaction&&app(item.interaction))validateApp(after,item.interaction,allowed);
  return {objects,groups,mapping,automationPatches:copies.automationPatches};
}
