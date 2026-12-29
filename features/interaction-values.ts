import type {BoardObject,Id,MindMap,Topic} from "../core/document.ts";
import type {Field,Interaction,Reference,TaskRecord} from "../core/interactions.ts";
import {address} from "../core/binding-keys.ts";
import {calendarDay} from "../core/calendar-date.ts";

export type Lookup=((id:Id)=>BoardObject|undefined)&{library?:import("../core/document.ts").BoardDocument["scriptLibrary"]};
export const statusNames={todo:"待办",active:"进行中",blocked:"阻塞",done:"已完成"};
export const controlField=(c:Interaction):Field=>c.field??(c.kind==="task"?"completed":c.target?"text":"value");
export const controlSource=(id:Id,c:Interaction):Reference=>c.target??{id};
export const commandKind=(c:Interaction)=>c.command??(["button","hotspot","task","checkbox","switch"].includes(c.kind)?"toggle":"set");

type Summary={done:number;total:number;percent:number;blocked:number};
let summaries:WeakMap<MindMap["topics"],Map<Id,Summary>>|undefined;
function leaf(t:TaskRecord):Summary{
  return {done:t.completed?1:0,total:1,percent:t.completed?100:t.progress??0,blocked:!t.completed&&t.stage==="blocked"?1:0};
}
function topicLeaf(t:Topic){
  return leaf({...t.work,completed:t.completed,progress:t.task?.progress??t.work?.progress});
}
/** Only task readers request summaries. Never traverse descendants for a leaf. */
export function taskSummary(map:MindMap,id:Id):Summary{
  const topic=map.topics[id];
  if(!topic.childIds.length)return topicLeaf(topic);
  summaries??=new WeakMap();
  let cache=summaries.get(map.topics);
  if(!cache)summaries.set(map.topics,cache=new Map());
  const known=cache.get(id);
  if(known)return known;
  // A native batch may still be a draft, before structural validation.
  const pending=[id],seen=new Set(pending);
  while(pending.length){
    const key=pending.at(-1)!;
    if(cache.has(key)){pending.pop();continue;}
    const row=map.topics[key];
    if(!row||!Array.isArray(row.childIds))throw new Error("无法汇总无效主题");
    if(!row.childIds.length){
      cache.set(key,topicLeaf(row));pending.pop();continue;
    }
    const start=pending.length;
    for(const child of row.childIds)if(!cache.has(child)){
      if(seen.has(child))throw new Error("主题结构重复或存在循环");
      seen.add(child);pending.push(child);
    }
    if(pending.length!==start)continue;
    const sum={done:0,total:0,percent:0,blocked:0};
    for(const child of row.childIds){
      const v=cache.get(child)!;
      sum.done+=v.done;sum.total+=v.total;sum.percent+=v.percent;sum.blocked+=v.blocked;
    }
    cache.set(key,sum);pending.pop();
  }
  return cache.get(id)!;
}

export function readField(get:Lookup,ref:Reference,field:Field):string|undefined{
  const item=!ref.lost&&get(ref.id);
  if(!item)return;
  if(ref.row!==undefined)return readCellField(item,ref,field);
  const topic=ref.topicId&&item.kind==="mindmap"?item.topics[ref.topicId]:undefined;
  if(ref.topicId&&!topic)return;
  switch(field){
    case "text":case "note":case "description":case "disabled":case "value":
      return readContentField(item,topic,field);
    case "strike":case "strokeWidth":case "color":case "fill":case "stroke":
      return readStyleField(item,topic,field);
    default:return readTaskField(item,topic,field);
  }
}

function readCellField(item:BoardObject,ref:Reference,field:Field):string|undefined{
  if(item.kind!=="table")return;
  const pos=address(item,ref),cell=pos&&item.cells[pos.row][pos.col];
  if(cell)return field==="text"?cell.text:field==="strike"?String(cell.style?.strike??item.style?.strike??false):
    field==="fill"?cell.style?.background??item.style?.background??"":field==="color"?cell.style?.color??item.style?.color??"":undefined;
}

function readContentField(item:BoardObject,topic:Topic|undefined,field:Field):string|undefined{
  if(field==="disabled")return !topic&&item.interaction?String(!!item.interaction.disabled):undefined;
  if(field==="description")return item.kind==="section"?item.description:undefined;
  if(field==="text")return topic?.text??(item.kind==="text"?item.text:item.kind==="section"?item.title:
    item.kind==="shape"||item.kind==="connector"?item.label:undefined);
  if(field==="note")return topic?topic.note??"":(item.kind==="shape"&&!item.content||item.kind==="connector")?item.note??"":undefined;
  if(field==="value")return item.interaction&&!topic&&!item.interaction.target?item.interaction.value??"":undefined;
}

function readStyleField(item:BoardObject,topic:Topic|undefined,field:"strike"|"strokeWidth"|"color"|"fill"|"stroke"):string|undefined{
  if(field==="strike")return item.kind==="shape"&&item.content?String(!!item.content.strike):undefined;
  if(field==="strokeWidth")return topic?String(topic.appearance?.strokeWidth??""):
    item.kind==="path"||item.kind==="shape"&&!item.content||item.kind==="connector"?String(item.strokeWidth??""):undefined;
  if(topic)return topic.appearance?.[field==="color"?"textColor":field]??"";
  if(field==="color")return item.kind==="text"?item.color:item.kind==="shape"?(item.content?item.content.color:item.nodeStyle?.textColor)??"":undefined;
  if(item.kind==="shape"&&!item.content||item.kind==="path")return item[field]??"";
  if(item.kind==="connector"&&field==="stroke")return item.stroke;
  if(item.kind==="text"&&field==="fill")return item.background??"";
}

function readTaskField(item:BoardObject,topic:Topic|undefined,field:Field):string|undefined{
  const task=topic??item.interaction?.task;
  if(!task)return;
  const work=topic?topic.work:item.interaction?.task;
  if(field==="date"||field==="endDate")return task[field]??"";
  if(field==="duration")return task.date&&task.endDate?String(calendarDay(task.endDate)!-calendarDay(task.date)!+1):"";
  if(field==="owner"&&topic?.task?.owner)return topic.task.owner;
  if(field==="owner"||field==="priority"||field==="tags")return work?.[field]??"";
  const sum=topic&&item.kind==="mindmap"?taskSummary(item,topic.id):leaf(task);
  const done=sum.done===sum.total;
  if(field==="completed")return String(done);
  if(field==="progress")return String(done?100:Math.min(99,Math.floor(sum.percent/sum.total)));
  if(field==="count")return sum.done+"/"+sum.total;
  if(field==="status")return done?"done":sum.blocked?"blocked":topic?.childIds.length?(sum.percent?"active":"todo"):work?.stage??(sum.percent?"active":"todo");
}

/** Keep the stored caption editable. Substitute only typed local parameters,
 * without evaluating expressions or reading another component. */
export function parameterLabel(label:string,c?:Interaction):string{
  const params=c?.parameters;
  if(!params||c.version!==2||c.kind!=="button"||!label.includes("{param."))return label;
  let remaining=512;
  return label.replace(/\{param\.([a-zA-Z]\w{0,47})\}/g,(match,key)=>{
    if(!Object.hasOwn(params,key))return match;
    const value=String(params[key]).slice(0,remaining);
    remaining-=value.length;
    return value;
  });
}
export function controlLabel(id:Id,label:string,c:Interaction,get:Lookup){
  if(c.kind==="hotspot")return label;
  const ref=controlSource(id,c),field=controlField(c);
  const value=readField(get,ref,field);
  const prefix=c.disabled?"⏸ ":c.target&&(value===undefined||c.target.lost)?"⚠ ":"";
  if(c.kind==="button"||c.kind==="form"||c.kind==="gantt")return prefix+parameterLabel(label,c);
  if(c.kind==="dates"&&!c.target)return prefix+label+" "+(value?.replace("/"," — ")||"请选择");
  if(c.kind==="dates")return prefix+label+" "+(value||"未排期")+(value?" — "+(readField(get,ref,"endDate")||"里程碑"):"");
  if(c.kind==="display"&&c.settings?.format){
    let budget=2048;
    return prefix+c.settings.format.replace(/\{(\w+)\.(\w+)\}/g,(_,key,f)=>{
      if(budget<=0)return "";
      const r=key==="target"?ref:c.aliases?.[key];
      const raw=r&&readField(get,r,f as Field);
      const shown=(raw===undefined?"⚠":f==="status"?statusNames[raw as keyof typeof statusNames]:raw).slice(0,budget);
      budget-=shown.length;return shown;
    });
  }
  if(value===undefined)return prefix+(label||"目标已失效");
  return prefix+valueLabel(label,c,get,ref,field,value);
}

function valueLabel(label:string,c:Interaction,get:Lookup,ref:Reference,field:Field,value:string){
  if(c.kind==="checkbox"||c.kind==="switch"||c.kind==="task"){
    const count=field==="completed"&&value!=="true"&&readField(get,ref,"count");
    return (value==="true"?"☑ ":(c.kind==="checkbox"&&!c.target&&value==="mixed"||count&&!count.startsWith("0/"))?"◩ ":"☐ ")+label;
  }
  const shown=c.settings?.labels&&c.options?value.split("、").map(v=>c.settings!.labels![c.options!.indexOf(v)]||v).join("、"):undefined;
  const visible=shown??(field==="status"?statusNames[value as keyof typeof statusNames]:
    field==="progress"?value+"%":field==="completed"?value==="true"?"已完成":"未完成":value);
  return (label?label+"  ":"")+(visible||"—")+(c.settings?.unit??"")+(["select","radio","multi"].includes(c.kind)?" ▾":"");
}

/** A standalone task also has a shape. Its status takes precedence over
 * the optional local value that ordinary input widgets expose. */
export function gateValue(get:Lookup,ref:Reference){
  return readField(get,ref,"status")??readField(get,ref,"value")??readField(get,ref,"text");
}
export function enabled(get:Lookup,id:Id,c:Interaction){
  const when=c.settings?.when;
  if(!when)return true;
  const gate=c.aliases?.gate;
  return (gate?gateValue(get,gate):
    readField(get,controlSource(id,c),controlField(c)))===when;
}

export function cellLocation(get:Lookup,ref:Reference){
  if(ref.row===undefined)return;
  const table=get(ref.id),pos=table?.kind==="table"&&address(table,ref);
  if(!pos)return ref.id+" · 已失效";
  let column="";
  for(let n=pos.col+1;n;n=Math.floor((n-1)/26))column=String.fromCharCode(65+(n-1)%26)+column;
  return ref.id+" · "+column+(pos.row+1);
}
