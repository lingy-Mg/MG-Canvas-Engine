import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import type {Field,Interaction,Reference} from "../core/interactions.ts";
import type {Transaction} from "../core/history.ts";
import {enabled,controlField,controlSource,readField,type Lookup} from "./interaction-values.ts";
import {applyWrites,effectWrite,initialWrites,lookup,writeKey,type Write} from "./interaction-edits.ts";
import {isComponent} from "./components.ts";
import {entries,entry,ownerId,topicOf} from "./interaction-entries.ts";
import {Dependencies,referenceKey as keyOf} from "./interaction-dependencies.ts";
import {TaskLinks} from "./interaction-links.ts";
import {contextFor,scalar,type Activation} from "./interaction-programs.ts";
import {planCommands} from "./interaction-planner.ts";

const fail=(message:string):never=>{throw new Error(message);};
export type Activity={id:Id;field:Field;count:number;elapsed:number};
type Rule={trusted?:Set<string>;program?:Activation;id:Id;key:string;ref:Reference;field:Field;config:Interaction;signature:string;effects:NonNullable<Interaction["effects"]>};
export function signature(c:Interaction){
  return JSON.stringify([c.version,c.retain,c.disabled,c.kind,c.field,c.target,c.effects,c.script,c.aliases,c.trigger,c.parameters,c.template,c.settings,c.command]);
}
function dependencyKey(ref:Reference,field:Field){
  const group=["completed","count","progress","status"].includes(field)?"completed":
    ["date","endDate","duration"].includes(field)?"date":field;
  return keyOf(ref)+"/"+group;
}
/** Only active automatic actions form edges. Bidirectional controls are one shared field. */
function checkRuleGraph(index:Map<Id,Rule[]>){
  const edges=new Map<string,Set<string>>(),incoming=new Map<string,number>();
  for(const rules of index.values())for(const rule of rules){
    const from=dependencyKey(rule.ref,rule.field);
    if(!incoming.has(from))incoming.set(from,0);
    let children=edges.get(from);
    if(!children)edges.set(from,children=new Set());
    for(const effect of [...rule.effects,...rule.program?.outputs??[]]){
      const to=dependencyKey(effect.target,effect.field);
      if(children.has(to))continue;
      children.add(to);incoming.set(to,(incoming.get(to)??0)+1);
    }
  }
  const ready:string[]=[];
  for(const [key,count] of incoming)if(!count)ready.push(key);
  for(let i=0;i<ready.length;i++)for(const child of edges.get(ready[i])??[]){
    const count=incoming.get(child)!-1;
    incoming.set(child,count);if(!count)ready.push(child);
  }
  if(ready.length===incoming.size)return;
  // Every remaining vertex has a remaining predecessor. Following these
  // backwards finds a real cycle even when the first vertex is downstream.
  const parent=new Map<string,string>();
  for(const [from,children] of edges)if(incoming.get(from))for(const to of children)parent.set(to,from);
  const path:string[]=[],at=new Map<string,number>();
  let key=parent.keys().next().value!;
  while(!at.has(key)){at.set(key,path.length);path.push(key);key=parent.get(key)!;}
  const cycle=path.slice(at.get(key)).concat(key).reverse().map(k=>{
    const [id,topic,row,col]=JSON.parse(k.slice(0,k.lastIndexOf("/")));
    return [id,topic,row,col,k.split("/").at(-1)].filter(x=>x!=null).join(".");
  });
  fail("自动联动存在回路 · "+cycle.join(" → "));
}
/** The snapshot includes only definitions that the user actually enabled. Changes require reactivation. */
export function watchRules(doc:BoardDocument,programs?:ReadonlyMap<Id,Activation>,active?:TaskLinks){
  const index=new Map<Id,Rule[]>(),dependencies=new Dependencies<Rule>();
  let links:TaskLinks|undefined=active;
  for(const [key,c] of entries(doc)){
    const id=ownerId(key),program=programs?.get(key);
    if(!c||c.disabled||c.settings?.feedback==="loading")continue;
    if(c.links)(links??=new TaskLinks()).add(c);
    if(key!==id||!isComponent(doc.objects[id]))continue;
    const effects=c.effects?.filter(a=>!a.click);
    if(!effects?.length&&!program)continue;
    if(program&&(program.config!==c||c.trigger!=="change"))fail("脚本配置已更新，请重新启用");
    const ref=controlSource(id,c),field=controlField(c);
    if(readField(lookup(doc),ref,field)===undefined)fail("规则来源失效 · "+id);
    let rows=index.get(ref.id);
    if(!rows)index.set(ref.id,rows=[]);
    const rule:Rule={id,key,ref,field,config:c,signature:signature(c),effects:effects??[],program};
    if(program?.extended)rule.trusted=new Set([JSON.stringify(c.outputs??{})]);
    rows.push(rule);dependencies.track(rule,ref,field);
  }
  if(!index.size&&!links?.size)return;
  checkRuleGraph(index);
  return (before:BoardDocument,transaction:Transaction,available:(id:Id)=>boolean=()=>true,trace?:(info:Activity,writes:readonly Write[])=>void):Transaction=>{
    if(!transaction.patches.some(p=>p.op==="putObject"&&(index.has(p.value.id)||links?.has(p.value.id))))return transaction;
    const draft=new Map<Id,BoardObject>(),removed=new Set<Id>(),base=lookup(before);
    for(const patch of transaction.patches){
      if(patch.op==="putObject")draft.set(patch.value.id,patch.value);
      if(patch.op==="removeObject")removed.add(patch.id);
    }
    const get:Lookup=id=>removed.has(id)?undefined:draft.get(id)??base(id);
    let dirty=new Set(draft.keys());
    const executed=new Set<Id>(),affected=new Set<Id>(),seen=new Map<string,string>();
    const initial=initialWrites(transaction);
    const budget=new Set(initial?.writes.map(writeKey));
    let work=0,cost=0,structures=0,scanned=0,extra=initial?.extra??0;
    for(let depth=0;dirty.size;depth++){
      if(depth>16)fail("联动层数超过 16");
      const writes:Write[]=[];
      links?.sync(dirty,base,get,available,batch=>{
        for(const w of batch){
          const key=writeKey(w);
          if(seen.has(key)&&seen.get(key)!==w.value)fail("表格联动回路或冲突");
          budget.add(key);seen.set(key,w.value);
        }
        if(budget.size+extra>256)fail("整次联动写入超过 256 个字段上限");
        for(const [id,value] of applyWrites(get,batch)){draft.set(id,value);affected.add(id);dirty.add(id);}
        trace?.({id:batch[0].target.id,field:batch[0].field,count:batch.length,elapsed:0},batch);
      });
      const candidates:Rule[]=[],pending=new Map<string,string>();
      for(const id of dirty)dependencies.changes(id,base,get,rule=>{
        if(!executed.has(rule.key))candidates.push(rule);
      });
      for(const rule of candidates){
        const trigger=matchRule(rule);
        if(!trigger)continue;
        const {id,c,field,old,next}=trigger;
        if(++work>2048)fail("本次实际命中规则超过上限");
        executed.add(rule.key);
        if(!available(rule.id)||!available(id))fail("规则来源已锁定或隐藏 · "+rule.id+" → "+id);
        const start=trace?performance.now():0;
        if(rule.program&&(cost+=rule.program.cost)>8192)fail("单次自动脚本执行预算不足");
        const actions=ruleActions(rule,c,old,next);
        const count=queueWrites(rule,actions,pending,writes);
        trace?.({id:rule.key,field,count,elapsed:performance.now()-start},writes);
      }
      if(!writes.length)break;
      for(const w of writes)seen.set(writeKey(w),w.value);
      const updates=applyWrites(get,writes);
      for(const key of executed){
        const id=ownerId(key),c=entry(get(id)?.interaction,topicOf(key));
        if(!c)continue;
        const ref=controlSource(id,c),field=controlField(c);
        if(updates.has(ref.id)&&readField(get,ref,field)!==readField(key=>updates.get(key)??get(key),ref,field))
          fail("联动回路或上下级任务冲突 · "+id);
      }
      dirty=new Set(updates.keys());
      for(const [id,value] of updates){draft.set(id,value);affected.add(id);}
    }
    if(!affected.size)return transaction;
    const patches=transaction.patches.filter(p=>p.op!=="putObject"||!affected.has(p.value.id));
    for(const id of affected)patches.push({op:"putObject",value:draft.get(id)!});
    return {...transaction,patches};

    function matchRule(rule:Rule){
      const id=rule.ref.id;
      if(executed.has(rule.key))return;
      const prior=base(id),after=get(id),topic=rule.ref.topicId;
      if(!after||!prior||prior===after)return;
      if(topic&&prior.kind==="mindmap"&&after.kind==="mindmap"&&
        (prior.topics===after.topics||prior.topics[topic]===after.topics[topic]&&!prior.topics[topic]?.childIds.length))return;
      const c=entry(get(rule.id)?.interaction,topicOf(rule.key));
      if(!c||c!==rule.config&&signature(c)!==rule.signature)return;
      const {ref,field}=rule,old=readField(base,ref,field),next=readField(get,ref,field);
      if(old===undefined||next===undefined||old===next)return;
      if(c.settings?.guardAuto&&(c.settings.readOnly||!enabled(get,rule.id,c)))return;
      return {id,c,field,old,next};
    }

    function ruleActions(rule:Rule,c:Interaction,old:string,next:string){
      const {field}=rule;
      let actions:Write[];
      if(rule.program?.extended){
        if(!rule.trusted?.has(JSON.stringify(c.outputs??{})))fail("自动脚本的输出范围已变化，请重新授权");
        const inputs=contextFor(c,get);
        inputs.event={field,old:scalar(field,old),value:scalar(field,next)};
        const planned=planCommands(before,rule.key,c,rule.program.extended,available,(tx,ops)=>{
          if(ops.length)throw new Error("该结构修改需要手动确认");
          return tx;
        },{inputs,automatic:true,base:get,deferWrites:true,linkReader:links});
        structures+=planned.units;scanned+=planned.reads;extra+=planned.fields-planned.writes.length;
        if(structures>8||scanned>10000||budget.size+extra>256)fail("自动结构操作超过本次预算");
        for(const p of planned.tx.patches){
          if(p.op!=="putObject")throw new Error("只能自动创建或写入");
          const item=p.value;
          if(item.id===rule.id&&rule.trusted){
            const outputs=entry(item.interaction,topicOf(rule.key))?.outputs;
            if(outputs){
              if(rule.trusted.size>=32&&!rule.trusted.has(JSON.stringify(outputs)))fail("请重新审核自动创建结果");
              rule.trusted.add(JSON.stringify(outputs));
            }
          }
          if(removed.has(item.id))fail("不能恢复已删除的元素");
          draft.set(item.id,item);affected.add(item.id);
        }
        actions=planned.writes;
      }else actions=rule.program?.evaluate(get,available,field,old,next)??[];
      for(const effect of rule.effects){
        const w=effectWrite(effect,old,next,get,c,available);
        if(w)actions.push(w);
      }
      return actions;
    }

    function queueWrites(rule:Rule,actions:Write[],pending:Map<string,string>,writes:Write[]){
      let count=0;
      for(const action of actions){
        const {target,field,value}=action;
        if(!available(target.id)&&!(affected.has(target.id)&&!base(target.id)))fail("联动目标已锁定或隐藏 · "+rule.id+" → "+target.id+"."+field);
        const key=writeKey(action);
        const current=readField(get,target,field);
        const obj=get(target.id);
        const reopen=field==="completed"&&value==="false"&&target.topicId&&obj?.kind==="mindmap"&&
          obj.topics[target.topicId]?.childIds.length;
        if(pending.has(key)){
          if(pending.get(key)!==value)fail("同一字段存在冲突写入 · "+field);
          continue;
        }
        if(current===value&&!reopen)continue;
        if(seen.has(key)||current!==readField(base,target,field)&&!(rule.program?.extended&&readField(base,target,field)===undefined))fail("联动回路或冲突 · "+target.id+" · "+field);
        budget.add(key);
        if(budget.size+extra>256)fail("整次联动写入超过 256 个字段上限");
        pending.set(key,value);
        count++;writes.push({target,field,value});
      }
      return count;
    }
  };
}
