import type {BoardDocument,BoardObject} from "./document.ts";
import {objectFields,setFields} from "./automation-fields.ts";
import {automationNode,automationPatches,type AutomationNode,type AutomationPatch,type Variable} from "./automation.ts";
import type {Patch,Transaction} from "./history.ts";

type Owner=string|null;
export function bindingValue(value:unknown,prior:Variable|undefined):Variable{
  if(typeof prior==="number"){
    if(typeof value==="string"&&!value.trim())throw Error("双向绑定的数字不能为空");
    const n=Number(value);
    if(!Number.isFinite(n))throw Error("双向绑定需要有效数字");
    return n;
  }
  if(typeof prior==="boolean"){
    if(value===true||value==="true")return true;
    if(value===false||value==="false")return false;
    throw Error("双向绑定需要开关值");
  }
  if(typeof prior==="string")return String(value);
  if(typeof value==="string"||typeof value==="boolean"||typeof value==="number")return value;
  throw Error("绑定的属性值不可用");
}

function manualEdits(doc:BoardDocument,tx:Transaction,nodes:Readonly<Record<string,AutomationNode>>){
  const edits=new Map<string,BoardObject>(),removed=new Set<string>(),explicit=new Map<Owner,AutomationPatch>();
  for(const p of tx.patches){
    if(p.op==="putObject")edits.set(p.value.id,p.value);
    if(p.op==="removeObject")removed.add(p.id);
    if(p.op==="setAutomation")explicit.set(p.id,p);
  }
  const changes=new Map<Owner,Record<string,Variable>>();
  for(const [id,next] of edits){
    const prior=doc.objects[id],rules=nodes[id]?.bindings;
    if(!prior||!rules||removed.has(id)||explicit.has(id))continue;
    for(const [field,rule] of Object.entries(rules)){
      const {owner,key}=rule;
      if(!rule.twoWay||owner===""||owner&&removed.has(owner)||explicit.has(owner))continue;
      const value=objectFields(next)[field];
      if(value===undefined||value===objectFields(prior)[field])continue;
      const old=automationNode(doc,owner).data?.[key];
      const data=changes.get(owner)??Object.create(null);
      const update=bindingValue(value,old);
      if(Object.hasOwn(data,key)&&data[key]!==update)throw Error("同一次操作设置了冲突的变量值 · "+key);
      if(update!==old){data[key]=update;changes.set(owner,data);}
    }
  }
  return {changes,edits,removed,explicit};
}

/** A manual object edit participates in exactly one propagation pass. Never
 * call dispatch recursively. Explicit program writes have already propagated
 * their own variables and take precedence. Return the original fast-path
 * transaction unless a bound field actually changed. */
export function syncManualBindings(doc:BoardDocument,tx:Transaction):Transaction{
  const nodes=doc.automation?.nodes;
  if(!nodes||!tx.patches.some(p=>p.op==="putObject"&&nodes[p.value?.id]?.bindings))return tx;
  const {changes,edits,removed,explicit}=manualEdits(doc,tx,nodes);
  if(!changes.size)return tx;
  const patches:Patch[]=[...tx.patches];
  for(const [id,data] of changes)patches.push(...automationPatches(doc,id,{data}));
  for(const [id,node] of Object.entries(nodes)){
    if(!node.bindings||removed.has(id)||explicit.has(id))continue;
    const item=edits.get(id)??doc.objects[id];
    if(!item)continue;
    const fields:Record<string,unknown>=Object.create(null);
    for(const [key,b] of Object.entries(node.bindings)){
      const update=changes.get(b.owner);
      if(!update||!Object.hasOwn(update,b.key))continue;
      const value=update[b.key],old=objectFields(item)[key];
      if(String(old)!==String(value))fields[key]=value;
    }
    if(Object.keys(fields).length)patches.push({op:"putObject",value:setFields(item,fields)});
  }
  return {...tx,patches};
}
