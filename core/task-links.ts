import type {BoardObject,Topic} from "./document.ts";
import {isId} from "./id.ts";
import {validDateRange} from "./calendar-date.ts";

/** A task has no master object. A group joins stable local keys, never titles or row numbers. */
export type TaskPoint=Readonly<{id:string;key:string}>;
export type TaskValue=Readonly<{text:string;progress:number;owner?:string;date?:string;endDate?:string}>;
export type TaskMember=Readonly<{key:string;group?:string;text?:string;progress?:number;date?:string;endDate?:string;owner?:string}>;
type Objects=Readonly<Record<string,BoardObject>>;
export const flowKey="node";
const realFlow=(o:BoardObject)=>o.kind==="shape"&&!o.content&&!o.assetId&&(!o.interaction||o.interaction.kind==="hotspot");
export const taskHost=(o:BoardObject)=>o.kind==="mindmap"||o.kind==="calendar"||o.kind==="gantt"||realFlow(o);
const indices=new WeakMap<readonly TaskMember[],Map<string,TaskMember>>();
export function memberOf(o:BoardObject,key:string){
  const links=o.taskLinks;
  if(!links||links.length<12||!Object.isFrozen(links))return links?.find(row=>row.key===key);
  let index=indices.get(links);
  if(!index)indices.set(links,index=new Map(links.map(m=>[m.key,m])));
  return index.get(key);
}
export const samePoint=(a:TaskPoint,b:TaskPoint)=>a.id===b.id&&a.key===b.key;
export const taskFields=["text","progress","date","endDate","owner"] as const;

function validLocalTask(row:TaskMember,calendar:boolean){
  if(Object.keys(row).some(k=>!["key","group","text","date","endDate","progress","owner"].includes(k))||
    !validDateRange(row.date,row.endDate)||"date" in row&&!row.date||"endDate" in row&&!row.endDate||
    "owner" in row&&(typeof row.owner!=="string"||row.owner.length>64||!row.owner.trim()||/[\n\r\t]/.test(row.owner))||
    typeof row.progress!=="number"||!Number.isInteger(row.progress)||row.progress<0||row.progress>100)return false;
  if(calendar){
    if(!row.date||typeof row.text!=="string"||!row.text.trim()||row.text.length>2000)return false;
  }else if(row.key!==flowKey||"text" in row)return false;
  return true;
}
export function validTaskMembers(o:BoardObject){
  const list=o.taskLinks;
  if(!taskHost(o)||!Array.isArray(list)||!list.length||list.length>10000)return false;
  const keys=new Set<string>(),groups=new Set<string>();
  for(const row of list){
    if(!row||typeof row!=="object"||!isId(row.key)||keys.has(row.key))return false;
    keys.add(row.key);
    if("group" in row){
      if(!isId(row.group)||groups.has(row.group))return false;
      groups.add(row.group);
    }
    if(o.kind==="mindmap"||o.kind==="gantt"){
      if(!row.group||Object.keys(row).some(k=>k!=="key"&&k!=="group"))return false;
    }else if(!validLocalTask(row,o.kind==="calendar"))return false;
  }
  return true;
}

const membership=new WeakMap<Objects,Map<string,TaskPoint[]>>();
export function taskGroups(objects:Objects){
  const cached=membership.get(objects);
  if(cached)return cached;
  const groups=new Map<string,TaskPoint[]>();
  for(const o of Object.values(objects)){
    for(const {group,key} of o.taskLinks??[]){
      if(!group)continue;
      let list=groups.get(group);
      if(!list)groups.set(group,list=[]);
      list.push({id:o.id,key});
    }
  }
  if(Object.isFrozen(objects))membership.set(objects,groups);
  return groups;
}

type Outline={children:Map<string,string[]>;progress:Map<string,number>;positions:Map<string,number>};
const outlines=new WeakMap<object,Outline>();
function outline(o:Extract<BoardObject,{kind:"gantt"|"mindmap"}>):Outline{
  const data=o.kind==="mindmap"?o.topics:o.tasks,cached=outlines.get(data);
  if(cached)return cached;
  const children=new Map<string,string[]>(),progress=new Map<string,number>(),positions=new Map<string,number>(),keys:string[]=[];
  if(o.kind==="mindmap"){
    const seen=new Set<string>();
    keys.push(o.rootId);
    for(let i=0;i<keys.length;i++){
      const k=keys[i],t=o.topics[k];
      if(!t||seen.has(k))throw new Error("无效的脑图层级");
      seen.add(k);children.set(k,t.childIds.slice());
      for(const id of t.childIds)keys.push(id);
      progress.set(k,t.completed?100:t.task?.progress??t.work?.progress??0);
    }
  }else{
    o.tasks.forEach((t,i)=>{
      keys.push(t.id);positions.set(t.id,i);progress.set(t.id,t.progress??0);
      children.set(t.id,[]);if(t.parentId)children.get(t.parentId)!.push(t.id);
    });
  }
  const totals=new Map<string,{sum:number;n:number}>();
  for(let i=keys.length-1;i>=0;i--){
    const key=keys[i],ids=children.get(key)!;
    if(!ids.length){totals.set(key,{sum:progress.get(key)!,n:1});continue;}
    let sum=0,n=0;
    for(const id of ids){const child=totals.get(id)!;n+=child.n;sum+=child.sum;}
    totals.set(key,{sum,n});progress.set(key,sum===n*100?100:Math.min(99,Math.round(sum/n)));
  }
  const result={children,progress,positions};
  if(Object.isFrozen(data))outlines.set(data,result);
  return result;
}
export function taskBranch(o:BoardObject,key:string){
  return (o.kind==="mindmap"||o.kind==="gantt")&&!!outline(o).children.get(key)?.length;
}
export function taskValue(o:BoardObject,key:string):TaskValue|undefined{
  const tree=o.kind==="mindmap"||o.kind==="gantt"?outline(o):undefined;
  return valueAt(o,key,tree,tree?undefined:memberOf(o,key));
}
function valueAt(o:BoardObject,key:string,tree:Outline|undefined,r:TaskMember|undefined):TaskValue|undefined{
  if(o.kind==="mindmap"){
    const t=o.topics[key];
    if(!t)return;
    return {text:t.text,date:t.date,endDate:t.endDate,owner:t.task?.owner??t.work?.owner,progress:tree!.progress.get(key)!};
  }
  if(o.kind==="gantt"){
    const index=tree!,t=o.tasks[index.positions.get(key)!];
    if(t)return {text:t.text,date:t.date,endDate:t.endDate,owner:t.owner,progress:index.progress.get(key)!};
    return;
  }
  if(o.kind==="calendar"&&r||realFlow(o)&&key===flowKey)
    return {text:o.kind==="shape"?o.label:r!.text!,progress:r?.progress??0,date:r?.date,endDate:r?.endDate,owner:r?.owner};
}
export function setMembers(o:BoardObject,links:readonly TaskMember[]):BoardObject{
  const {taskLinks,...item}=o;
  return links.length?{...item,taskLinks:links}:item;
}
export function assignGroup(o:BoardObject,key:string,group?:string){
  const list=o.taskLinks??[],member=memberOf(o,key);
  if(!member&&o.kind!=="shape"&&group===undefined)return o;
  if(!group&&(o.kind==="mindmap"||o.kind==="gantt"))return setMembers(o,list.filter(m=>m.key!==key));
  const {group:old,...base}=member??{key,...(o.kind==="shape"?{progress:0}:{})};
  const row=group?{...base,group}:base;
  return setMembers(o,member?list.map(m=>m===member?row:m):[...list,row]);
}
const dates=(v:TaskValue)=>({...v.date?{date:v.date}:{},...v.endDate?{endDate:v.endDate}:{}});
const ownerOf=(v:TaskValue)=>v.owner?{owner:v.owner}:{};
const pct=(progress:number)=>progress?{progress}:{};
function writeTopic(t:Topic,progress:number|undefined,value?:TaskValue):Topic{
  const {completed,task,work,date,endDate,...rest}=t;
  const done=progress===undefined?completed:progress===100;
  const percent=progress===undefined?task?.progress:done?undefined:progress;
  const owner=value?value.owner:task?.owner;
  const next={...(task?.predecessors?{predecessors:task.predecessors}:{}),...(owner?{owner}:{}),...pct(percent??0)};
  const {progress:old,owner:prior,...other}=work??{};
  const fields=work?{...other,...(value?ownerOf(value):prior?{owner:prior}:{}),
    ...(progress===undefined?(old!==undefined?{progress:old}:{}):!done&&progress?{progress,stage:work.stage==="blocked"?"blocked" as const:"active" as const}:{})}:undefined;
  return {...rest,text:value?.text??t.text,...dates(value??{text:t.text,date,endDate,progress:0}),
    ...(done?{completed:true}:{}),...(Object.keys(next).length?{task:next}:{}),...(fields?{work:fields}:{})};
}

/** Build one index per owner per pass, including for unfrozen imports and transaction drafts. */
function reader(o:BoardObject){
  const tree=o.kind==="mindmap"||o.kind==="gantt"?outline(o):undefined;
  const members=o.taskLinks&&!Object.isFrozen(o.taskLinks)?new Map(o.taskLinks.map(m=>[m.key,m])):undefined;
  const member=(key:string)=>members?members.get(key):memberOf(o,key);
  const value=(key:string)=>valueAt(o,key,tree,tree?undefined:member(key));
  return {tree,member,value};
}
type Reader=ReturnType<typeof reader>;

function filterTaskChanges(o:BoardObject,changes:Map<string,TaskValue>,source:Reader){
  for(const [key,value] of changes){
    const old=source.value(key),{text,progress}=value;
    if(!old)throw new Error("任务已经移除");
    if(!text.trim()||text.length>2000)throw new Error("请先填写任务名称，最多 2000 字");
    if(!Number.isInteger(progress)||progress<0||progress>100||!validDateRange(value.date,value.endDate))throw new Error("进度或日期无效");
    if(o.kind==="calendar"&&!value.date)throw new Error("已绑定日历，请保留开始日期或先解除绑定");
    if(taskFields.every(field=>old[field]===value[field]))changes.delete(key);
  }
}
/** Multiple peers may write the same host. Read one snapshot and copy its rows only once. */
function writeValues(o:BoardObject,changes:Map<string,TaskValue>,source:Reader):BoardObject{
  filterTaskChanges(o,changes,source);
  if(!changes.size)return o;
  if(o.kind==="mindmap"||o.kind==="gantt"){
    const {children,positions,progress}=source.tree!;
    const affected=new Set(changes.keys()),cascade=new Map<string,number>();
    for(const [key,value] of changes){
      if(value.progress===progress.get(key))continue;
      if(children.get(key)!.length&&value.progress!==0&&value.progress!==100)
        throw new Error("分支进度由子任务汇总，请修改子任务进度");
      cascade.set(key,value.progress);
    }
    // Descendant writes may overlap. Never resolve contradictory commands by iteration order.
    for(const [key,pct] of cascade)for(const id of children.get(key)!){
      if(cascade.has(id)&&cascade.get(id)!==pct)throw new Error("分支与子任务的完成状态冲突");
      cascade.set(id,pct);
      if(!children.get(id)!.length)affected.add(id);
    }
    const percent=(id:string)=>children.get(id)!.length?undefined:cascade.get(id);
    if(o.kind==="mindmap"){
      const topics={...o.topics};
      for(const id of affected)topics[id]=writeTopic(topics[id],percent(id),changes.get(id));
      return {...o,topics};
    }
    const tasks=o.tasks.slice();
    for(const id of affected){
      const index=positions.get(id)!,{progress:p,...base}=tasks[index],value=changes.get(id);
      const task={...base,...pct(percent(id)??p??0)};
      if(!value){tasks[index]=task;continue;}
      const {date,endDate,owner,...other}=task;
      tasks[index]={...other,text:value.text,...dates(value),...ownerOf(value)};
    }
    return {...o,tasks};
  }
  const members:readonly TaskMember[]=o.taskLinks??[{key:flowKey}];
  const links=members.map(m=>{
    const value=changes.get(m.key);
    if(!value)return m;
    return {key:m.key,...dates(value),...ownerOf(value),progress:value.progress,
      ...(o.kind==="calendar"?{text:value.text}:{}),...(m.group?{group:m.group}:{})};
  });
  return setMembers(o.kind==="shape"?{...o,label:changes.get(flowKey)!.text}:o,links);
}

export function writeTask(o:BoardObject,key:string,value:TaskValue):BoardObject{
  return writeValues(o,new Map([[key,value]]),reader(o));
}

export function checkLinks(objects:Objects){
  const seen=new Map<string,{value:TaskValue;count:number;branch:boolean}>();
  for(const o of Object.values(objects)){
    if(!o.taskLinks)continue;
    const source=reader(o);
    for(const {key,group} of o.taskLinks){
      if(!group)continue;
      const value=source.value(key);
      if(!value)throw new Error("绑定的任务已不存在");
      const branch=!!source.tree?.children.get(key)?.length,prior=seen.get(group);
      if(!prior){seen.set(group,{value,count:1,branch});continue;}
      if(prior.branch&&branch)throw new Error("同一任务只能包含一个汇总分支");
      if(taskFields.some(k=>prior.value[k]!==value[k]))throw new Error("绑定任务数据不一致");
      prior.count++;prior.branch||=branch;
    }
  }
  for(const entry of seen.values())if(entry.count<2)throw new Error("绑定目标不存在");
}

/** Mutation is confined to an unpublished transaction or an owned clipboard dictionary. */
export function pruneLinks(objects:Record<string,BoardObject>){
  for(const o of Object.values(objects)){
    if(!o.taskLinks)continue;
    if(!validTaskMembers(o))throw new Error("无效的任务绑定");
    if(o.kind!=="mindmap"&&o.kind!=="gantt")continue;
    const ids=o.kind==="gantt"?new Set(o.tasks.map(t=>t.id)):undefined;
    const keep=o.taskLinks.filter(m=>o.kind==="mindmap"?Object.hasOwn(o.topics,m.key):ids!.has(m.key));
    if(keep.length!==o.taskLinks.length)objects[o.id]=setMembers(o,keep);
  }
  const groups=taskGroups(objects),orphans=new Set<string>();
  for(const [group,points] of groups){
    if(points.length>1)continue;
    orphans.add(points[0].id);groups.delete(group);
  }
  for(const id of orphans){
    const o=objects[id],keep:TaskMember[]=[];
    for(const m of o.taskLinks!){
      if(!m.group||groups.has(m.group))keep.push(m);
      else if(o.kind==="calendar"||o.kind==="shape"){
        const {group,...independent}=m;
        keep.push(independent);
      }
    }
    objects[id]=setMembers(o,keep);
  }
  return groups;
}

/** A linked ancestor consumes the progress of its linked descendants. Only connect
 * the nearest such pair. Using the outline order keeps deeply nested maps linear. */
function summaryEdges(objects:Objects,read:(o:BoardObject)=>Reader){
  const edges=new Map<string,Set<string>>();
  for(const o of Object.values(objects)){
    if((o.kind!=="mindmap"&&o.kind!=="gantt")||!o.taskLinks||o.taskLinks.length<2)continue;
    const {tree,member}=read(o);
    if(!o.taskLinks.some(m=>tree!.children.get(m.key)?.length))continue;
    const nearest=new Map<string,string>();
    for(const [key,children] of tree!.children){
      const parent=nearest.get(key),own=member(key)?.group;
      if(parent&&own){
        let next=edges.get(parent);
        if(!next)edges.set(parent,next=new Set());
        next.add(own);
      }
      const group=own??parent;
      if(group)for(const id of children)nearest.set(id,group);
    }
  }
  return edges;
}

function guardSummaryCycles(objects:Objects,before:Objects,read:(o:BoardObject)=>Reader){
  const edges=summaryEdges(objects,read);
  if(!edges.size)return;
  const incoming=new Map<string,number>(),ready:string[]=[];
  for(const next of edges.values())for(const to of next)incoming.set(to,(incoming.get(to)??0)+1);
  for(const from of edges.keys())if(!incoming.has(from))ready.push(from);
  for(let i=0;i<ready.length;i++)for(const to of edges.get(ready[i])??[]){
    const count=incoming.get(to)!-1;
    if(count)incoming.set(to,count);
    else{incoming.delete(to);ready.push(to);}
  }
  if(!incoming.size)return;
  // Older projects can contain cycles. They must still open and allow detaching one end at a time.
  const previous=summaryEdges(before,read);
  for(const [from,next] of edges)if(incoming.has(from))for(const to of next){
    if(!previous.get(from)?.has(to))throw new Error("这会让分支进度循环依赖，请改选其他任务或先解除关联");
  }
}

/** Resolve changes field by field, including indirect completion of a parent.
 * Contradictory writes and non-convergent hierarchies abort the entire transaction. */
export function syncTaskLinks(objects:Record<string,BoardObject>,before:Objects){
  const groups=pruneLinks(objects),readers=new WeakMap<BoardObject,Reader>();
  function read(o:BoardObject){
    let result=readers.get(o);
    if(!result)readers.set(o,result=reader(o));
    return result;
  }
  if(groups.size>1)guardSummaryCycles(objects,before,read);
  let prior=before;
  for(let pass=0;pass<=groups.size+1;pass++){
    const writes=new Map<string,Map<string,TaskValue>>();
    for(const [group,points] of groups){
      if(!points.some(p=>objects[p.id]!==prior[p.id]))continue;
      const changed=new Map<keyof TaskValue,string|number|undefined>();
      for(const {id,key} of points){
        if(!prior[id]||prior[id]===objects[id]||read(prior[id]).member(key)?.group!==group)continue;
        const old=read(prior[id]).value(key)!,next=read(objects[id]).value(key)!;
        for(const field of taskFields)if(old[field]!==next[field]){
          if(changed.has(field)&&changed.get(field)!==next[field])throw new Error("同一任务出现冲突修改，请只修改一处");
          changed.set(field,next[field]);
        }
      }
      if(!changed.size)continue;
      const delta=Object.fromEntries(changed);
      for(const {id,key} of points){
        const current=read(objects[id]).value(key)!;
        if(!taskFields.some(k=>changed.has(k)&&changed.get(k)!==current[k]))continue;
        let updates=writes.get(id);
        if(!updates)writes.set(id,updates=new Map());
        updates.set(key,{...current,...delta});
      }
    }
    if(!writes.size)return;
    prior={...objects};
    for(const [id,updates] of writes)objects[id]=writeValues(objects[id],updates,read(objects[id]));
  }
  throw new Error("存在循环的分支绑定，请检查任务层级");
}
