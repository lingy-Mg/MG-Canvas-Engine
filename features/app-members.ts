import type {BoardDocument} from "../core/document.ts";
import {isId} from "../core/document.ts";
import {groupUnit,selectionGroupOf} from "../core/flow-groups.ts";
import type {Interaction} from "../core/interactions.ts";
import {mapReferences,validInteraction} from "../core/interactions.ts";
import {incident} from "../core/connection-index.ts";
import {independentSource,moduleLinks} from "./interaction-linker.ts";

type Available=(id:string)=>boolean;
const MAX_MEMBERS=1000;
export const app=(c?:Interaction)=>c?.version===2&&c.kind==="button"&&c.command==="script"&&!!c.script&&
  /^(?:\s|\/\/[^\n]*\n)*(?:app|instance)(?:\s|\/\/[^\n]*\n)*\(/.test(c.script);
function fail(message:string):never{throw new Error(message);}
export function entry(doc:BoardDocument,id:unknown,available:Available){
  if(!isId(id)||!available(id))return fail("应用主按钮不存在、已隐藏或已锁定");
  const item=doc.objects[id];
  if(item?.kind!=="shape"||!item.interaction||!app(item.interaction))return fail("请选择带 app 脚本的独立主按钮");
  return {...item,interaction:item.interaction};
}
export function codeSlots(c:Interaction){
  const {instance,uses}=moduleLinks(c);
  return new Set(instance?[instance]:uses);
}

/** Freeze button dependencies without evaluating a script. Explicit imports
 * from the board's code library remain shared until a cross-board paste. */
export function independentInteraction(doc:BoardDocument,id:string,available:Available):Interaction{
  const c=entry(doc,id,available).interaction;
  const {instance,uses}=moduleLinks(c);
  if(!instance&&!uses.length&&!c.definition)return c;
  const {definition,...own}=c;
  const labels=definition&&doc.componentDefinitions?.[definition]?.labels;
  if(labels)own.parameterLabels=labels;
  if(instance||uses.length){
    const get=Object.assign((key:string)=>Object.hasOwn(doc.objects,key)?doc.objects[key]:undefined,{library:doc.scriptLibrary});
    own.script=independentSource(c,get,available);
    const master=instance?get(c.aliases![instance].id)!.interaction!:c;
    if(instance&&master.parameters)own.parameters={...master.parameters,...c.parameters};
    const code=codeSlots(c);
    own.aliases=Object.fromEntries(Object.entries(c.aliases??{}).filter(([name])=>!code.has(name)));
  }
  if(!validInteraction(own))fail("独立副本的参数或脚本超出限制，请精简后再复制");
  return own;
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
