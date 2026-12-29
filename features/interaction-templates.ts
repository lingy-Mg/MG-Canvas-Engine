import type {Interaction,Reference} from "../core/interactions.ts";
import {mapReferences,validInteraction} from "../core/interactions.ts";
import {allocateId} from "../core/id.ts";
import {readField,controlField,commandKind} from "./interaction-values.ts";
import type {Lookup} from "./interaction-values.ts";

export type Template=Interaction&{template:NonNullable<Interaction["template"]>};
type Slots=Record<string,Reference>;
function slots(c:Interaction){
  const out:Slots=Object.create(null);
  if(c.target)out.primary=c.target;
  for(const [name,r] of Object.entries(c.aliases??{}))out["alias."+name]=r;
  c.effects?.forEach((action,i)=>out["action."+(action.slot??i)]=action.target);
  return out;
}
export function createVersion(versions:readonly Template[],source:Interaction,name:string,append=false):Template{
  const id=append&&source.template?source.template.id:allocateId("template");
  const version=versions.reduce((n,c)=>c.template.id===id?Math.max(n,c.template.version):n,0)+1;
  const template={id,version,name:name.trim()};
  if(source.links)throw new Error("表格映射请在绑定面板中管理");
  const {task,sourceTopic,disabled,hotspots,outputs,...base}=source;
  if(base.effects)base.effects=base.effects.map(a=>a.slot?a:{...a,slot:allocateId("action")});
  const values=Object.keys(slots(base));
  let i=0;
  const clean=mapReferences({...base,...(task?{task:{}}:{})},()=>({id:values[i++],lost:true}));
  const out={...clean,template};
  if(!validInteraction(out))throw new Error("模板名应为 1 至 100 个字符");
  return out;
}
export function isTemplate(value:unknown):value is Template{
  if(!validInteraction(value)||value.outputs||value.links||!value.template||value.sourceTopic||value.hotspots||value.disabled||Object.keys(value.task??{}).length)return false;
  return Object.entries(slots(value)).every(([id,r])=>r.lost&&r.id===id&&!r.topicId&&r.row===undefined);
}
export function instantiate(definition:Template,instance?:Interaction):Interaction{
  if(!isTemplate(definition))throw new Error("无效的联动模板");
  const refs=slots(instance??definition),parameters={...definition.parameters};
  for(const [key,value] of Object.entries(instance?.parameters??{}))if(typeof parameters[key]===typeof value)parameters[key]=value;
  // Old catalogs have positional slots. Only the one-to-one case is unambiguous.
  if(instance?.effects&&definition.effects){
    const from=instance.effects,to=definition.effects;
    if(from.some(a=>!a.slot)||to.some(a=>!a.slot)){
      for(const key of Object.keys(refs))if(key.startsWith("action."))delete refs[key];
      if(from.length===1&&to.length===1)refs[to[0].target.id]=from[0].target;
    }
  }
  const active=mapReferences(definition,r=>refs[r.id]??r);
  return {...active,...(instance?.disabled?{disabled:true}:{}),
    ...(instance?.sourceTopic&&definition.kind==="hotspot"?{sourceTopic:instance.sourceTopic}:{}),
    ...(definition.task&&instance?.task?{task:instance.task}:{}),
    ...(definition.parameters?{parameters}:{}),
    ...(instance&&instance.kind===definition.kind&&!instance.target&&instance.value!==undefined&&
      !["button","hotspot","display"].includes(instance.kind)?{value:instance.value}:{})};
}
export function problems(c:Interaction,get:Lookup,allowLost=false){
  const errors:string[]=[];
  const report=(ref:Reference|undefined,message:string)=>{if(!allowLost||!ref?.lost)errors.push(message);};
  checkReferences();
  checkEffects();
  if(c.links){
    let missing=0;
    for(const {cell,task} of c.links)if(cell.lost||task.lost)missing++;
    if(missing&&!allowLost)errors.push("失效表格绑定 "+missing+" 项");
  }
  for(const [name,ref] of Object.entries(c.outputs??{}))if(ref.lost||!get(ref.id))report(ref,"创建结果 "+name);
  if(c.task?.after&&readField(get,c.task.after,"completed")===undefined)report(c.task.after,"前置任务");
  if(c.options?.length&&["radio","select"].includes(c.kind)&&c.value&&!c.options.includes(c.value))errors.push("已选值");
  return errors;

  function checkReferences(){
    if(c.target&&(c.target.lost||!get(c.target.id)||commandKind(c)!=="script"&&commandKind(c)!=="locate"&&readField(get,c.target,controlField(c))===undefined))
      report(c.target,"绑定目标");
    for(const [name,r] of Object.entries(c.aliases??{})){
      const key=c.kind==="gantt"||c.command==="gantt"||c.command==="filter"?"date":r.topicId||r.row!==undefined?"text":undefined;
      if(r.lost||!get(r.id)||key&&readField(get,r,key)===undefined)report(r,name);
    }
  }

  function checkEffects(){
    for(const [i,e] of (c.effects??[]).entries()){
      if(readField(get,e.target,e.field)===undefined)report(e.target,"动作 "+(i+1));
      for(const test of e.conditions??[])for(const [alias,field] of [[test.alias,test.field],[test.other,test.otherField]] as const){
        if(!alias||!field)continue;
        const ref=alias==="target"?c.target:c.aliases?.[alias];
        if(!ref||readField(get,ref,field)===undefined)report(ref,"动作 "+(i+1)+" 条件 "+alias+"."+field);
      }
    }
  }
}
export function upgrade(definition:Template,instance:Interaction,get:Lookup){
  if(definition.template.id!==instance.template?.id||definition.kind!==instance.kind)throw new Error("不同模板或控件类型，请单独配置");
  const next=instantiate(definition,instance);
  const missing=problems(next,get);
  if(missing.length)throw new Error("请单独配置 · "+missing.join("、"));
  return next;
}
export function detach(c:Interaction){
  const {template,...plain}=c;
  return plain;
}
