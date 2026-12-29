import {isId} from "./id.ts";
import type {BoardDocument,GroupMembers} from "./document.ts";
import type {Patch} from "./history.ts";

/** Persisted configuration only. No execution contexts, caches or runtime handles. */
export type Variable = null|boolean|string|number|readonly Variable[]|{readonly [key:string]:Variable};
export type Variables = Readonly<Record<string,Variable>>;
export type Modules = Readonly<Record<string,string>>;
export type Program = Readonly<{
  language:"js"|"ts";source:string;event?:string;refs?:Readonly<Record<string,string|null>>;
  modules?:Modules;moduleNames?:readonly string[];
}>;
export type DataBinding = Readonly<{owner:string|null;key:string;twoWay?:boolean}>;
export type Bindings = Readonly<Record<string,DataBinding>>;
export type AutomationNode = Readonly<{
  data?:Variables;defaults?:Variables;program?:Program;bindings?:Bindings;
  // A former group retains just its logical membership, never visual geometry.
  members?:readonly string[];scope?:string;modules?:Modules;
}>;
export type Automation = Readonly<{
  nodes?:Readonly<Record<string,AutomationNode>>;
  globals?:Variables;program?:Program;modules?:Modules;
  // Portable selections use origin to distinguish cross-document references.
  origin?:string;
}>;
export type AutomationChange = Readonly<{
  data?:Variables|null;defaults?:Variables|null;program?:Program|null;bindings?:Bindings|null;
  modules?:Modules|null;reset?:boolean;
}>;
export type AutomationPatch = Readonly<{op:"setAutomation";id:string|null;value:AutomationNode|null}>;

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v)&&
  (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const key=(s:string)=>s.length>0&&s.length<=160&&!/[\0-\x1f\x7f]/.test(s)&&
  s!=="__proto__"&&s!=="prototype"&&s!=="constructor";
const only=(r:Record<string,unknown>,fields:readonly string[])=>Object.keys(r).every(k=>fields.includes(k));
function validValues(values:unknown){
  let count=0;
  function valid(v:unknown,d:number):boolean{
    if(d>24||++count>65536)return false;
    if(Array.isArray(v))return v.length<=65536&&v.every(i=>valid(i,d+1));
    if(record(v))return Object.entries(v).every(([k,i])=>key(k)&&valid(i,d+1));
    return v===null||typeof v==="boolean"||typeof v==="string"&&v.length<=262144||Number.isFinite(v);
  }
  return record(values)&&valid(values,0);
}
function modules(m:unknown){
  return record(m)&&Object.keys(m).length<=128&&Object.entries(m).every(([name,text])=>
    key(name)&&typeof text==="string"&&text.length<=262144);
}
function validProgram(p:unknown){
  return record(p)&&only(p,["language","source","event","refs","modules","moduleNames"])&&
    (p.language==="js"||p.language==="ts")&&typeof p.source==="string"&&!!p.source.trim()&&p.source.length<=262144&&
    (!("event" in p)||typeof p.event==="string"&&key(p.event))&&(!("modules" in p)||modules(p.modules))&&
    (!("moduleNames" in p)||Array.isArray(p.moduleNames)&&p.moduleNames.length<=128&&p.moduleNames.every(k=>typeof k==="string"&&key(k)))&&
    (!("refs" in p)||record(p.refs)&&Object.keys(p.refs).length<=10000&&Object.entries(p.refs).every(([alias,id])=>key(alias)&&(id===null||isId(id))));
}
function validBindings(b:unknown){
  return record(b)&&Object.keys(b).length<=128&&Object.entries(b).every(([field,r])=>key(field)&&record(r)&&
    only(r,["owner","key","twoWay"])&&(r.owner===null||r.owner===""||isId(r.owner))&&
    typeof r.key==="string"&&key(r.key)&&(!("twoWay" in r)||typeof r.twoWay==="boolean"));
}
const checked=new WeakSet<AutomationNode>();
function validNode(node:unknown,global=false):node is AutomationNode{
  if(!record(node))return false;
  if(!global&&checked.has(node as AutomationNode))return true;
  return only(node,global?["data","program","modules"]:["data","defaults","program","bindings","members","scope"])&&
    (!("data" in node)||validValues(node.data))&&(!("defaults" in node)||validValues(node.defaults))&&
    (!("bindings" in node)||validBindings(node.bindings))&&(!("program" in node)||validProgram(node.program))&&
    (!("modules" in node)||modules(node.modules))&&(!("scope" in node)||isId(node.scope))&&
    (!("members" in node)||Array.isArray(node.members)&&node.members.length>0&&node.members.every(isId));
}
export function markAutomationChecked(doc:BoardDocument){
  for(const n of Object.values(doc.automation?.nodes??{}))checked.add(n);
}
function targetExists(doc:BoardDocument,id:string){
  return Object.hasOwn(doc.objects,id)||Object.hasOwn(doc.flowGroups?.members??{},id)||!!doc.automation?.nodes?.[id]?.members;
}
export function validAutomation(doc:BoardDocument){
  const a=doc.automation;
  if(!record(a)||!only(a,["nodes","globals","program","modules","origin"])||
    "origin" in a&&!isId(a.origin)||"nodes" in a&&!record(a.nodes)||"globals" in a&&!validValues(a.globals)||
    "program" in a&&!validProgram(a.program)||"modules" in a&&!modules(a.modules))return false;
  return validScopes(doc,a);
}

function validScopes(doc:BoardDocument,a:Automation){
  const parents=new Map<string,string>();
  for(const [id,node] of Object.entries(a.nodes??{})){
    if(!isId(id)||!validNode(node))return false;
    if(node.members){
      if(Object.hasOwn(doc.objects,id)||Object.hasOwn(doc.flowGroups?.members??{},id))return false;
      for(const child of node.members){
        if(!targetExists(doc,child)||parents.has(child)||doc.objects[child]?.kind==="section")return false;
        parents.set(child,id);
      }
    }else if(!targetExists(doc,id))return false;
  }
  if(parents.size){
    for(const [group,children] of Object.entries(doc.flowGroups?.members??{})){
      for(const child of children)if(!parents.has(child))parents.set(child,group);
    }
    for(const [id,node] of Object.entries(a.nodes??{})){
      if(node.members&&node.scope&&Object.hasOwn(doc.flowGroups?.members??{},node.scope))parents.set(id,node.scope);
    }
  }
  // Retained scopes form a forest, including after nested ungroup and deletion.
  for(const id of parents.keys()){
    let depth=0;
    for(let parent=parents.get(id);parent;parent=parents.get(parent))if(++depth>128)return false;
  }
  return true;
}
export function automationNode(doc:BoardDocument,id:string|null):AutomationNode{
  const a=doc.automation;
  if(id!==null)return a?.nodes?.[id]??{};
  return {...(a?.globals?{data:a.globals}:{}),...(a?.program?{program:a.program}:{}),...(a?.modules?{modules:a.modules}:{})};
}

function checkChange(doc:BoardDocument,id:string|null,changes:AutomationChange){
  if(id!==null&&(!isId(id)||!targetExists(doc,id)))throw new Error("找不到变量所属的对象或分组");
  if(!record(changes)||!only(changes,["data","defaults","program","bindings","modules","reset"])||
    changes.reset!==undefined&&typeof changes.reset!=="boolean")throw new Error("变量更新参数无效");
  if(id===null&&("defaults" in changes||"bindings" in changes)||id!==null&&"modules" in changes)
    throw new Error("共享模块属于画板，默认值与属性绑定属于对象或分组");
}
/** data and defaults merge by key. Supplying null explicitly clears a field.
 * A reset starts from the owner's defaults, replacing them if provided. Empty program/binding values are
 * removed rather than persisted as null. */
export function automationPatches(doc:BoardDocument,id:string|null,changes:AutomationChange):Patch[]{
  checkChange(doc,id,changes);
  const prior=automationNode(doc,id),next={...prior};
  if(changes.defaults!==undefined){
    if(changes.defaults===null)delete next.defaults;
    else{
      if(!validValues(changes.defaults))throw new Error("默认值需要可持久化的键值对象");
      next.defaults={...(!changes.reset?prior.defaults:{}),...changes.defaults};
    }
  }
  if(changes.reset||changes.data!==undefined||changes.defaults!==undefined){
    if(changes.data!==undefined&&changes.data!==null&&!validValues(changes.data))throw new Error("变量需要可持久化的键值对象");
    const data={...next.defaults,...(!changes.reset&&changes.data!==null?prior.data:{}),...changes.data};
    if(Object.keys(data).length)next.data=data;
    else delete next.data;
  }
  if(changes.program===null)delete next.program;else if(changes.program!==undefined)next.program=changes.program;
  if(changes.bindings===null)delete next.bindings;else if(changes.bindings!==undefined)next.bindings=changes.bindings;
  if(changes.modules===null)delete next.modules;else if(changes.modules!==undefined)next.modules=changes.modules;
  if(!validNode(next,id===null))throw new Error("程序、变量、模块或绑定无效");
  return [{op:"setAutomation",id,value:Object.keys(next).length?next:null}];
}

type Nodes=Record<string,AutomationNode>;
type BoardProgram={program?:Program};

function retainGroups(oldGroups:GroupMembers,nodes:Nodes,top:BoardProgram,removed:Set<string>,real:(id:string)=>boolean){
  const parents=new Map<string,string>(),needed=new Set<string>();
  for(const [id,row] of Object.entries(oldGroups))for(const child of row)parents.set(child,id);
  const note=(id:string|null)=>{
    for(let key=id;key&&!needed.has(key);key=parents.get(key)??null)needed.add(key);
  };
  for(const [id,node] of Object.entries(nodes)){
    note(id);
    for(const ref of Object.values(node.program?.refs??{}))note(ref);
    for(const binding of Object.values(node.bindings??{}))note(binding.owner);
  }
  for(const ref of Object.values(top.program?.refs??{}))note(ref);
  const retained=new Map<string,string>();
  for(const [owner,node] of Object.entries(nodes))for(const child of node.members??[])retained.set(child,owner);
  for(const [id,children] of Object.entries(oldGroups)){
    if(real(id))continue;
    if(!needed.has(id)){removed.add(id);continue;}
    const scope=parents.get(id),members=new Set<string>();
    for(const child of children){
      const logical=retained.get(child);
      if(!logical)members.add(child);
      else if(nodes[logical]?.scope===id)members.add(logical);
    }
    if(!members.size){removed.add(id);continue;}
    nodes[id]=Object.freeze({...nodes[id],members:Object.freeze([...members]),...(scope?{scope}:{})});
  }
}

function removeScopes(nodes:Nodes,top:BoardProgram,removed:Set<string>){
  for(const id of removed)delete nodes[id];
  let pruned=true;
  while(pruned){
    pruned=false;
    for(const [id,node] of Object.entries(nodes)){
      if(!node.members)continue;
      const members=node.members.filter(key=>!removed.has(key));
      if(!members.length){
        delete nodes[id];removed.add(id);pruned=true;
      }else if(members.length!==node.members.length)nodes[id]=Object.freeze({...node,members:Object.freeze(members)});
    }
  }
  const unlink=(p:Program):Program=>{
    const old=p.refs;
    if(!old||!Object.values(old).some(id=>id&&removed.has(id)))return p;
    const refs=Object.fromEntries(Object.entries(old).map(([k,v])=>[k,v&&removed.has(v)?null:v]));
    return Object.freeze({...p,refs:Object.freeze(refs)});
  };
  if(top.program)top.program=unlink(top.program);
  for(const [id,node] of Object.entries(nodes)){
    const p=node.program&&unlink(node.program);
    const next={...node};
    if(p)next.program=p;
    if(node.scope&&removed.has(node.scope))delete next.scope;
    if(node.bindings&&Object.values(node.bindings).some(b=>b.owner&&removed.has(b.owner))){
      next.bindings=Object.freeze(Object.fromEntries(Object.entries(node.bindings).map(([k,b])=>
        [k,b.owner&&removed.has(b.owner)?Object.freeze({...b,owner:""}):b])));
    }
    if(next.scope!==node.scope||next.bindings!==node.bindings||p!==node.program)nodes[id]=Object.freeze(next);
  }
}

/** Apply all program edits against the final set of objects/groups. An ungroup
 * loses only its visual outline. Keep a logical owner where programs use it.
 * Removing the last participant releases the detached owner. */
export function maintainAutomation(before:BoardDocument,after:BoardDocument,changes:readonly AutomationPatch[],
                                   freeze:<T>(value:T)=>T):BoardDocument{
  if(!changes.length&&!before.automation)return after;
  const {nodes:old,...top}=before.automation??{};
  const nodes:Record<string,AutomationNode>={...old};
  for(const {id,value} of changes){
    if(id!==null&&!isId(id)||value!==null&&!validNode(value,id===null))throw new Error("变量或程序无效");
    const node=value&&freeze(structuredClone(value));
    if(id===null){
      if(node?.data)top.globals=node.data;else delete top.globals;
      if(node?.program)top.program=node.program;else delete top.program;
      if(node?.modules)top.modules=node.modules;else delete top.modules;
    }else if(node)nodes[id]=node;
    else delete nodes[id];
  }
  const removed=new Set<string>();
  const real=(id:string)=>Object.hasOwn(after.objects,id)||Object.hasOwn(after.flowGroups?.members??{},id);
  if(before.order!==after.order)for(const id of before.order)if(!real(id))removed.add(id);
  if(before.flowGroups?.members!==after.flowGroups?.members&&before.flowGroups){
    retainGroups(before.flowGroups.members,nodes,top,removed,real);
  }
  if(removed.size)removeScopes(nodes,top,removed);
  const a={...top,...(Object.keys(nodes).length?{nodes:Object.freeze(nodes)}:{})};
  if(!Object.keys(a).length){const {automation,...rest}=after;return rest;}
  return {...after,automation:Object.freeze(a)};
}
