import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import {setFields} from "../core/automation-fields.ts";
import type {AutomationNode,Program,Variable,Variables} from "../core/automation.ts";
import type {Patch} from "../core/history.ts";
import {numberScriptObjects} from "../core/script-identities.ts";

type Index=ReadonlyMap<string,string>;
/** Build a portable subset. No global state or unrelated module source can
 * escape from the original document via a selection. */
export function portableAutomation(doc:BoardDocument,fragment:BoardDocument):BoardDocument{
  if(!doc.automation?.nodes&&!doc.scriptObjects?.names)return fragment;
  const live=new Set([...fragment.order,...Object.keys(fragment.flowGroups?.members??{})]);
  const nodes:Record<string,AutomationNode>={},modules:Record<string,string>={};
  if(doc.automation?.nodes){
    const source=doc.automation.nodes;
    // Logical owners do not occupy a canvas layer. Carry only complete owners.
    const detached=Object.entries(source).filter(([,n])=>n.members);
    let count=-1;
    while(detached.length&&count!==live.size){
      count=live.size;
      for(const [id,node] of detached)if(node.members!.every(child=>live.has(child)))live.add(id);
    }
    for(const id of live){
      const node=source[id];
      if(!node)continue;
      nodes[id]=node;
      for(const key of node.program?.moduleNames??[]){
        // A pasted program can pin its own implementation over a board module.
        if(Object.hasOwn(node.program?.modules??{},key))continue;
        const text=doc.automation.modules?.[key];
        if(typeof text==="string")modules[key]=text;
      }
    }
  }
  const origin=doc.automation?.origin??doc.id;
  const automation=Object.keys(nodes).length?{nodes,origin,...(Object.keys(modules).length?{modules}:{})}:undefined;
  const book=doc.scriptObjects?.names?numberScriptObjects(fragment,doc.scriptObjects):undefined;
  return {...fragment,...(automation?{automation}:{}),...(book?.names?{scriptObjects:book}:{})};
}

/** A library placement starts at the saved defaults. Apply them before moving
 * the objects so bound coordinates still receive the placement offset. Keep
 * fields without explicit defaults as saved. Never execute programs on insert. */
export function initializeCopy(source:BoardDocument,item:BoardObject):BoardObject{
  const nodes=source.automation?.nodes,rules=nodes?.[item.id]?.bindings;
  if(!rules)return item;
  const fields:Record<string,unknown>=Object.create(null);
  for(const [field,{owner,key}] of Object.entries(rules)){
    const values=owner?nodes[owner]?.defaults:undefined;
    if(values&&Object.hasOwn(values,key))fields[field]=values[key];
  }
  return Object.keys(fields).length?setFields(item,fields):item;
}

/** Rewrite only explicit references. Plain strings and source text (including
 * comments and string literals) never acquire identity by matching an ID. */
export function copyAutomation(before:BoardDocument,source:BoardDocument,ids:Index,
                               topics:ReadonlyMap<Id,Index>,defaults:boolean):Patch[]{
  const patches:Patch[]=[];
  for(const [old,name] of Object.entries(source.scriptObjects?.names??{})){
    const [object,topic]=old.split("/"),key=ids.get(object),branch=topic&&topics.get(object)?.get(topic);
    if(key&&(!topic||branch))patches.push({op:"setScriptName",key:branch?key+"/"+branch:key,name});
  }
  const a=source.automation;
  if(!a?.nodes)return patches;
  const same=a.origin===before.id;
  const target=(id:string):string|null=>ids.get(id)??(same&&(Object.hasOwn(before.objects,id)||
    Object.hasOwn(before.flowGroups?.members??{},id)||before.automation?.nodes?.[id]?.members)?id:null);
  function remap(program:Program):Program{
    const refs=program.refs&&Object.fromEntries(Object.entries(program.refs).map(([k,id])=>[k,id===null?null:target(id)]));
    // Installed modules with the same spelling but different implementations
    // must not silently take over a pasted program. Snapshot actual imports.
    const local={...program.modules};
    if(!same)for(const name of program.moduleNames??[]){
      const body=a!.modules?.[name];
      if(typeof body==="string"&&!Object.hasOwn(local,name))local[name]=body;
    }
    return {...program,...(refs?{refs}:{}),...(Object.keys(local).length?{modules:local}:{})};
  }
  function convert(v:Variable):Variable{
    if(v===null||typeof v!=="object")return v;
    if(Array.isArray(v))return v.map(convert);
    if("$ref" in v&&typeof v.$ref==="string"&&Object.keys(v).length===1)return {$ref:target(v.$ref)};
    return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,convert(x)]));
  }
  function remapData(values:Variables):Variables{
    return Object.fromEntries(Object.entries(values).map(([k,v])=>[k,convert(v)]));
  }
  // All data is persistent. A library placement overrides only keys with
  // explicit defaults and remaps references in both defaults and live values.
  for(const [old,node] of Object.entries(a.nodes)){
    const id=ids.get(old);
    if(!id)continue;
    const data=defaults&&node.defaults?{...node.data,...node.defaults}:node.data;
    const bindings=node.bindings&&Object.fromEntries(Object.entries(node.bindings).map(([k,b])=>
      [k,b.owner===null?b:{...b,owner:target(b.owner)??""}]));
    const scope=node.scope&&ids.get(node.scope);
    const value:AutomationNode={
      ...(node.program?{program:remap(node.program)}:{}),
      ...(node.members?{members:node.members.map(k=>ids.get(k)!)}:{}),
      ...(scope?{scope}:{}),...(bindings?{bindings}:{}),
      ...(node.defaults?{defaults:remapData(node.defaults)}:{}),...(data?{data:remapData(data)}:{})
    };
    patches.push({op:"setAutomation",id,value});
  }
  return patches;
}
