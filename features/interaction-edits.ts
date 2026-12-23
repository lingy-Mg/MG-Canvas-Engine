import type {BoardDocument,BoardObject,Id,Topic} from "../core/document.ts";
import type {Field,Interaction,Reference,TaskRecord,Effect} from "../core/interactions.ts";
import type {Transaction} from "../core/history.ts";
import {calendarDay,offsetCalendarDate,validDateRange} from "../core/calendar-date.ts";
import {fields,validWork} from "../core/interactions.ts";
import {enabled,gateValue,commandKind,controlField,controlSource,readField,statusNames} from "./interaction-values.ts";
import type {Lookup} from "./interaction-values.ts";
import {address} from "../core/binding-keys.ts";
import type {TableCell} from "../core/table.ts";
import {withTreeCell} from "./mindmap-table-data.ts";
import {withTask} from "./topic-task.ts";
import {withTopicCompletion} from "./mindmap-completion.ts";

export type Write=Readonly<{target:Reference;field:Field;value:string}>;
import {isComponent} from "./components.ts";
import {entries,entry,ownerId,topicOf} from "./interaction-entries.ts";
import {Dependencies,referenceKey as keyOf} from "./interaction-dependencies.ts";
const fail=(message:string):never=>{throw new Error(message);};
export const lookup=(doc:BoardDocument):Lookup=>{
  const get=(id:string)=>Object.hasOwn(doc.objects,id)?doc.objects[id]:undefined;
  return doc.scriptLibrary?Object.assign(get,{library:doc.scriptLibrary}):get;
};
const integer=(value:string,min:number,max:number)=>{
  if(!/^-?\d+$/.test(value)||Number(value)<min||Number(value)>max)fail("需要 "+min+" 至 "+max+" 的整数");
  return Number(value);
};
function offset(start:string,days:number){
  return offsetCalendarDate(start,days)??fail("日期超出范围");
}
export function shiftDates(get:Lookup,target:Reference,days:number):Write[]{
  const start=readField(get,target,"date"),end=readField(get,target,"endDate");
  if(!start)throw new Error("请先设置开始日");
  return [{target,field:"date",value:offset(start,days)},...(end?[{target,field:"endDate" as const,value:offset(end,days)}]:[])];
}
type Values=Partial<Record<Field,string>>;
function updateTask(task:TaskRecord,v:Values):TaskRecord{
  const result={...task};
  let done:boolean|undefined;
  if(v.completed!==undefined){
    if(!["true","false"].includes(v.completed))fail("完成状态应为 true 或 false");
    done=v.completed==="true";
  }
  const progress=v.progress===undefined?undefined:integer(v.progress,0,100);
  const status=v.status;
  if(status!==undefined&&!Object.hasOwn(statusNames,status))fail("无效的任务状态");
  if([done,status===undefined?undefined:status==="done",progress===undefined?undefined:progress===100]
    .filter(x=>x!==undefined).some((x,_,all)=>x!==all[0])||status==="todo"&&progress)fail("完成、状态与进度冲突");
  done??=status!==undefined?status==="done":progress===undefined?undefined:progress===100;
  if(done===true)result.completed=true;
  if(done===false){
    delete result.completed;
    if(status==="todo"||status==="active"||status==="blocked")result.stage=status;
    else if(progress!==undefined&&result.stage!=="blocked")result.stage=progress?"active":"todo";
    if(status==="todo")delete result.progress;
    else if(progress!==undefined)result.progress=progress;
  }
  for(const key of ["owner","priority","tags"] as const){
    if(v[key]!==undefined){if(v[key])result[key]=v[key];else delete result[key];}
  }
  if(v.date!==undefined){
    if(v.date)result.date=v.date;
    else {delete result.date;delete result.endDate;}
  }
  if(v.endDate!==undefined){
    if(v.endDate)result.endDate=v.endDate;else delete result.endDate;
  }
  if(v.duration!==undefined){
    if(!result.date||v.endDate!==undefined)throw new Error("设置工期需要开始日，且不能同时设置结束日");
    result.endDate=offset(result.date,integer(v.duration,1,3652059)-1);
  }
  if(!validDateRange(result.date,result.endDate)||!validWork(result,true))fail("请检查日期范围和任务字段长度");
  return result;
}

type GridDraft={cells:(readonly TableCell[])[];rows:Map<number,TableCell[]>};
function applyValues(item:BoardObject,r:Reference,v:Values,topics?:Record<Id,Topic>,grids?:Map<Id,GridDraft>):BoardObject{
  const {text,note,fill,stroke,color,value,description,disabled,strike,strokeWidth,...task}=v;
  if([disabled,strike].some(x=>x!==undefined&&x!=="true"&&x!=="false"))fail("布尔值应为 true 或 false");
  if(strokeWidth!==undefined&&(!strokeWidth.trim()||!Number.isFinite(Number(strokeWidth))||Number(strokeWidth)<0))fail("请填写有效线宽");
  const width=strokeWidth===undefined?{}:{strokeWidth:Number(strokeWidth)};
  const struck=strike===undefined?{}:{strike:strike==="true"};
  for(const paint of [fill,stroke,color])if(paint!==undefined&&!/^#[a-fA-F0-9]{6}$/.test(paint))fail("请用 #RRGGBB 颜色");
  if(r.row!==undefined&&item.kind==="table"){
    const pos=address(item,r)??fail("单元格已删除");
    let draft=grids!.get(item.id);
    if(!draft)grids!.set(item.id,draft={cells:item.cells.slice(),rows:new Map()});
    const {cells,rows}=draft;
    let row=rows.get(pos.row);
    if(!row)rows.set(pos.row,row=cells[pos.row].slice());
    const cell=row[pos.col];
    row[pos.col]={...cell,...(text!==undefined?{text}:{}),...(color||fill||strike!==undefined?{style:{...cell.style,...struck,...(color&&{color}),...(fill&&{background:fill})}}:{})};
    cells[pos.row]=row;
    return cells===item.cells?item:{...item,cells};
  }
  if(r.topicId&&item.kind==="mindmap"){
    const topic=item.topics[r.topicId];
    if(r.columnId&&text!==undefined){
      const table=topics??{...item.topics};
      table[r.topicId]=withTreeCell(topic,r.columnId,text);
      return {...item,topics:table};
    }
    if(topic.childIds.length&&(v.progress!==undefined||v.status!==undefined))fail("分支进度与状态由末级任务汇总，请使用完成或重开");
    const current={...topic.work,...(topic.completed?{completed:true}:{}),...(topic.date?{date:topic.date}:{}),...(topic.endDate?{endDate:topic.endDate}:{})};
    const {completed,date,endDate,...work}=updateTask(current,task);
    const next=topic.childIds.length&&v.completed!==undefined?withTopicCompletion(item,topic,!!completed):item;
    if(Object.keys(v).length===1&&v.completed!==undefined&&topic.childIds.length)return next;
    const row={...next.topics[topic.id]};
    if(!topic.childIds.length){
      if(completed)row.completed=true;else delete row.completed;
    }
    if(date)row.date=date;else delete row.date;
    if(endDate)row.endDate=endDate;else delete row.endDate;
    if(Object.keys(work).length)row.work=work;else delete row.work;
    if(text!==undefined)row.text=text;
    if(note!==undefined){if(note)row.note=note;else delete row.note;}
    if(color||stroke||fill||strokeWidth!==undefined)row.appearance={...topic.appearance,...width,...(color&&{textColor:color}),...(stroke&&{stroke}),...(fill&&{fill})};
    const table=next===item&&topics?topics:{...next.topics};
    // Existing controls and native views share the same topic fields, even with no rule configured.
    table[topic.id]=row.task?withTask(row,{...row.task,owner:v.owner===undefined?row.task.owner:work.owner,
      progress:completed||v.status==="todo"?undefined:v.progress===undefined?row.task.progress:work.progress}):row;
    return {...next,topics:table};
  }
  if(disabled!==undefined&&item.interaction){
    const {disabled:_,...config}=item.interaction;
    item={...item,interaction:disabled==="true"?{...config,disabled:true}:config};
  }
  if(value!==undefined&&item.interaction)item={...item,interaction:{...item.interaction,value}};
  if(Object.keys(task).length&&item.interaction?.task)item={...item,interaction:{...item.interaction,task:updateTask(item.interaction.task,task)}};
  if(item.kind==="shape"||item.kind==="connector"){
    const out={...item,...width};
    if(text!==undefined)out.label=text;
    if(note!==undefined){if(note)out.note=note;else delete out.note;}
    if(stroke)out.stroke=stroke;
    if(out.kind==="shape"){
      if(fill)out.fill=fill;
      if(out.content)out.content={...out.content,...struck,...(color?{color}:{})};
      else if(color)out.nodeStyle={...out.nodeStyle,textColor:color};
    }
    return out;
  }
  if(item.kind==="text")return {...item,...(text!==undefined?{text}:{}),...(color&&{color,colorMode:"custom"}),...(fill&&{background:fill})};
  if(item.kind==="section")return {...item,description:description??item.description,title:text??item.title};
  if(item.kind==="path")return {...item,...width,...(fill&&{fill}),...(stroke&&{stroke})};
  return item;
}

/** Collect intent first. A group sees one snapshot and produces at most one put per object. */
export function applyWrites(get:Lookup,writes:readonly Write[]):Map<Id,BoardObject>{
  if(writes.length>256)fail("一次操作最多写入 256 项");
  const entries=new Map<string,{r:Reference;v:Values}>();
  for(const {target:r,field,value} of writes){
    if(!fields.includes(field)||field==="count"||typeof value!=="string"||value.length>12000)fail("字段只读或内容过长");
    const before=readField(get,r,field);
    if(before===undefined)fail("目标已失效或不支持字段 "+r.id+" · "+field);
    const key=keyOf(r);
    let entry=entries.get(key);
    if(!entry)entries.set(key,entry={r,v:{}});
    if(entry.v[field]!==undefined&&entry.v[field]!==value)fail("同一字段存在冲突写入 · "+field);
    entry.v[field]=value;
  }
  const updated=new Map<Id,BoardObject>(),owned=new Map<Id,Record<Id,Topic>>();
  let grids:Map<Id,GridDraft>|undefined;
  const touched=new Map<Id,Set<Id>>();
  for(const {r,v} of entries.values()){
    const item=get(r.id)!;
    if(item.kind!=="mindmap"||!r.topicId||v.completed===undefined&&v.progress===undefined&&v.status===undefined)continue;
    let seen=touched.get(r.id);
    if(!seen)touched.set(r.id,seen=new Set());
    const pending=[r.topicId];
    while(pending.length){
      const row=item.topics[pending.pop()!];
      if(seen.has(row.id))fail("同次操作包含重叠的分支和子任务");
      seen.add(row.id);
      for(const child of row.childIds)pending.push(child);
    }
  }
  for(const {r,v} of entries.values()){
    if(Object.entries(v).every(([k,value])=>readField(get,r,k as Field)===value)){
      // Explicitly reopening a partially completed branch must also clear completed leaves.
      const original=get(r.id)!;
      if(v.completed!=="false"||original.kind!=="mindmap"||!r.topicId||!original.topics[r.topicId].childIds.length)continue;
    }
    const item=updated.get(r.id)??get(r.id)!;
    if(item.kind==="mindmap"&&!owned.has(item.id))owned.set(item.id,{...item.topics});
    if(item.kind==="table")grids??=new Map();
    const result=applyValues(item,r,v,owned.get(r.id),grids);
    if(result===item)continue;
    if(result.kind==="mindmap")owned.set(item.id,result.topics as Record<Id,Topic>);
    updated.set(r.id,result);
  }
  // Commands and scripts may bypass the input widget. Validate against all final
  // values, including a controlling selection changed in the same operation.
  const final:Lookup=id=>updated.get(id)??get(id);
  for(const {r,v} of entries.values())if(v.value!==undefined){
    const control=final(r.id)?.interaction;
    if(control)validateValue(control,v.value,choices(final,control));
  }
  return updated;
}
const initiatingWrites=new WeakMap<Transaction,{writes:readonly Write[];extra:number}>();
export function countWrites(tx:Transaction,writes:readonly Write[],extra=0){
  initiatingWrites.set(tx,{writes,extra});
}
const writeKey=(w:Write)=>keyOf(w.target)+"/"+w.field;
export function transactionFor(get:Lookup,writes:readonly Write[],label="控件联动"):Transaction{
  const tx={label,patches:Array.from(applyWrites(get,writes).values(),value=>({op:"putObject" as const,value}))};
  countWrites(tx,writes);
  return tx;
}

function compare(op:Effect["op"],next:string,test:string,old?:string){
  const numeric=!!test.trim()&&!!next.trim()&&Number.isFinite(Number(test))&&Number.isFinite(Number(next));
  const a=numeric?Number(next):next,b=numeric?Number(test):test;
  switch(op){
      case "empty":return !next;
      case "ne":return next!==test;
      case "contains":return next.includes(test);
      case "gt":return a>b;
      case "lt":return a<b;
      case "ge":return a>=b;
      case "le":return a<=b;
      case "entered":return old!==test&&next===test;
      case "left":return old===test&&next!==test;
      default:return next===test;
  }
}
export function effectWrite(effect:Effect,old:string,next:string,get?:Lookup,c?:Interaction,available?:(id:string)=>boolean):Write|undefined{
  const match=effect.equals===undefined&&(!effect.op||effect.op==="eq")||compare(effect.op,next,effect.equals??"",old);
  function read(alias:string,f:Field){
    const ref=alias==="target"?c?.target:c?.aliases?.[alias];
    const result=get&&ref&&(!available||available(ref.id))?readField(get,ref,f):undefined;
    if(result===undefined)throw new Error("条件引用不可用 · "+alias+"."+f);
    return result;
  }
  const tests=effect.conditions?.map(t=>compare(t.op,read(t.alias,t.field),t.other?read(t.other,t.otherField!):t.equals??""));
  const passed=match&&(!tests||(effect.any?tests.some(Boolean):tests.every(Boolean)));
  const value=passed?effect.from==="next"?next:effect.from==="old"?old:effect.value:effect.otherwise;
  if(value!==undefined)return {target:effect.target,field:effect.field,value};
}
/** Resolve a saved column only when opening, cycling or validating a choice. */
export function columnOptions(get:Lookup,ref:Reference,multi=false):string[]{
  const table=get(ref.id);
  if(table?.kind!=="table"||ref.lost)throw new Error("选项来源表格已失效，请重新绑定");
  const pos=address(table,ref);
  if(!pos)throw new Error("选项起点已失效，请重新绑定");
  const values=new Set<string>();
  for(let i=pos.row;i<table.cells.length;i++){
    const text=table.cells[i][pos.col].text.trim();
    if(!text)continue;
    if(text.length>160||multi&&text.includes("、"))throw new Error("第 "+(i+1)+" 行选项过长或含多选分隔符");
    values.add(text);
  }
  if(!values.size)throw new Error("选项来源列为空");
  return [...values];
}
export function choices(get:Lookup,c:Interaction,gate?:string){
  if(c.version===2&&c.aliases?.optionsFrom&&["select","radio","multi"].includes(c.kind))
    return columnOptions(get,c.aliases.optionsFrom,c.kind==="multi");
  const ref=c.aliases?.gate;
  const active=gate??(ref&&gateValue(get,ref));
  return (c.options??[]).filter((_,i)=>!c.settings?.match?.[i]||c.settings.match[i]===active);
}
export function controlWrites(get:Lookup,id:Id,input?:string,end?:string,gate?:string,c=get(id)?.interaction):Write[]{
  if(!c||c.disabled||c.settings?.readOnly||c.settings?.feedback==="loading"||(gate!==undefined&&c.settings?.when?gate!==c.settings.when:!enabled(get,id,c)))throw new Error("控件未启用或只读");
  const writes=c.kind==="form"?[]:primaryWrites(get,id,input,end,gate,c);
  if(c.effects?.some(a=>a.click)){
    const old=c.kind==="form"?"false":readField(get,controlSource(id,c),controlField(c))??"";
    const value=c.kind==="form"?"true":writes[0]?.value??old;
    for(const a of c.effects)if(a.click){
      const w=effectWrite(a,old,value,get,c);
      if(w)writes.push(w);
    }
  }
  return writes;
}
function primaryWrites(get:Lookup,id:Id,input?:string,end?:string,gate?:string,c=get(id)?.interaction):Write[]{
  if(!c||c.kind==="display"||c.kind==="progress")throw new Error("控件未启用或只读");
  const target=controlSource(id,c),command=commandKind(c);
  if(command==="script")throw new Error("请在脚本工作线程中预演");
  if(command==="complete"||command==="reopen")return [{target,field:"completed",value:String(command==="complete")}];
  const field=controlField(c),before=readField(get,target,field);
  if(before===undefined)throw new Error("找不到目标字段");
  let value=input??c.value??"";
  if(c.kind==="dates"){
    if(!validDateRange(value||undefined,end||undefined)||!value&&c.settings?.required)fail("请选择有效的起止日");
    if(!c.target)return [{target,field:"value",value:end?value+"/"+end:value}];
    return [{target,field:"date",value},{target,field:"endDate",value:end??""}];
  }
  switch(command){
    case "replace":{
      if(!c.settings?.replace)fail("请先设置待替换文字");
      const find=c.settings!.replace!;
      if(value.length>find.length&&before.length+(before.split(find).length-1)*(value.length-find.length)>12000)fail("替换后文字过长");
      value=before.replaceAll(find,()=>value);break;
    }
    case "milestone":return [{target,field:"endDate",value:""}];
    case "cycle":{
      const control=get(target.id)?.interaction,options=control&&choices(get,control);
      if(!options?.length)throw new Error("目标没有可切换选项");
      value=options[(options.indexOf(before)+1)%options.length];break;
    }
    case "reset":value=get(target.id)?.interaction?.settings?.defaultValue??"";break;
    case "toggle":{
      if(input!==undefined&&["checkbox","switch"].includes(c.kind)){
        if(!["false","true"].includes(input))fail("需要有效的勾选状态");
        value=input;
      }else value=String(before!=="true");
      break;
    }
    case "append":value=before+value;break;
    case "add":{
      if(!value.trim()||!Number.isFinite(Number(before)+Number(value)))fail("请填写有效数值");
      value=String(Number(before)+Number(value));break;
    }
    case "shift":return shiftDates(get,target,integer(value,-3652059,3652059));
    case "clear":value="";break;
  }
  validateValue(c,value,choices(get,c,gate),input!==undefined);
  return [{target,field,value}];
}

// Match canvas inputs and form/MCP submissions. These strings are data, never executable content.
function validateTextInput(variant:string|undefined,value:string,limit?:number){
  const time=/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?$/;
  switch(variant){
    case "email":
      if(!/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*$/.test(value)||
        value.split("@")[1].split(".").some(s=>s.length>63||s.startsWith("-")||s.endsWith("-")))fail("请填写有效的邮箱地址");
      break;
    case "url":if(!URL.canParse(value))fail("请填写完整网址");break;
    case "color":if(!/^#[0-9a-fA-F]{6}$/.test(value))fail("请填写 #RRGGBB 颜色");break;
    case "otp":{
      const n=limit&&limit>=4&&limit<=8?limit:6;
      if(value.length!==n||!/^[0-9]+$/.test(value))fail("请填写 "+n+" 位数字");
      break;
    }
    case "month":if(calendarDay(value+"-01")===undefined)fail("请填写有效的月份");break;
    case "week":{
      const year=value.slice(0,4),week=Number(value.slice(6));
      const first=calendarDay(year+"-01-01");
      if(!/^\d{4}-W\d{2}$/.test(value)||first===undefined||week<1||week>53)fail("请填写有效的周");
      if(week===53){
        const weekday=new Date(year+"-01-01T00:00:00Z").getUTCDay();
        if(weekday!==4&&(weekday!==3||calendarDay(year+"-02-29")===undefined))fail("该年没有第 53 周");
      }
      break;
    }
    case "time":if(!time.test(value))fail("请填写有效的时间");break;
    case "datetime":
      if(value[10]!=="T"||calendarDay(value.slice(0,10))===undefined||!time.test(value.slice(11)))fail("请填写有效的日期和时间");
      break;
  }
}

export function validateValue(c:Interaction,value:string,list:readonly string[],formInput=false){
  const check=["checkbox","switch"].includes(c.kind);
  if(c.settings?.required&&(!value.trim()||formInput&&check&&value!=="true"))fail("请填写必填项");
  if(check&&!["true","false"].includes(value))fail("需要有效的勾选状态");
  if(c.settings?.limit&&Array.from(value).length>c.settings.limit)fail("超过最大字数 "+c.settings.limit);
  if(c.kind==="text"&&value)validateTextInput(c.settings?.variant,value,c.settings?.limit);
  if(c.kind==="date"&&value&&calendarDay(value)===undefined)fail("请填写有效日期");
  if(c.kind==="range"||c.kind==="number"&&value!==""){
    const n=Number(value);
    if(!value.trim()||!Number.isFinite(n)||n<(c.min??-Infinity)||n>(c.max??Infinity)||
      c.step&&Math.abs((n-(c.min??0))/c.step-Math.round((n-(c.min??0))/c.step))>1e-7)fail("数值超出范围或步长不匹配");
  }
  if(["select","radio","multi"].includes(c.kind)&&value){
    const values=c.kind==="multi"?value.split("、"):[value];
    if(values.some(v=>!list.includes(v))||new Set(values).size!==values.length)fail("不在选项中，请重新选择或清空");
  }
}

import {TaskLinks} from "./interaction-links.ts";
import {contextFor,scalar} from "./interaction-programs.ts";
import {planCommands} from "./interaction-planner.ts";
import type {Activation} from "./interaction-programs.ts";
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
    const initial=initiatingWrites.get(transaction);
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
        const id=rule.ref.id;
        if(executed.has(rule.key))continue;
        const prior=base(id),after=get(id),topic=rule.ref.topicId;
        if(!after||!prior||prior===after)continue;
        if(topic&&prior.kind==="mindmap"&&after.kind==="mindmap"&&
          (prior.topics===after.topics||prior.topics[topic]===after.topics[topic]&&!prior.topics[topic]?.childIds.length))continue;
        const c=entry(get(rule.id)?.interaction,topicOf(rule.key));
        if(!c||c!==rule.config&&signature(c)!==rule.signature)continue;
        const {ref,field}=rule,old=readField(base,ref,field),next=readField(get,ref,field);
        if(old===undefined||next===undefined||old===next)continue;
        if(c.settings?.guardAuto&&(c.settings.readOnly||!enabled(get,rule.id,c)))continue;
        if(++work>2048)fail("本次实际命中规则超过上限");
        executed.add(rule.key);
        if(!available(rule.id)||!available(id))fail("规则来源已锁定或隐藏 · "+rule.id+" → "+id);
        const start=trace?performance.now():0;
        if(rule.program&&(cost+=rule.program.cost)>8192)fail("单次自动脚本执行预算不足");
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
        let count=0;
        for(const {target,field,value} of actions){
          if(!available(target.id)&&!(affected.has(target.id)&&!base(target.id)))fail("联动目标已锁定或隐藏 · "+rule.id+" → "+target.id+"."+field);
          const key=keyOf(target)+"/"+field;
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
        trace?.({id:rule.key,field,count,elapsed:performance.now()-start},writes);
      }
      if(!writes.length)break;
      for(const w of writes)seen.set(keyOf(w.target)+"/"+w.field,w.value);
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
  };
}

/** Read only the actual final values. No extra traversal on ordinary commits. */
export function impacts(get:Lookup,tx:Transaction,writes:readonly Write[]){
  const updated=new Map<Id,BoardObject>(),seen=new Set<string>();
  for(const patch of tx.patches)if(patch.op==="putObject")updated.set(patch.value.id,patch.value);
  const after:Lookup=id=>updated.get(id)??get(id);
  return writes.flatMap(w=>{
    const {target:r,field}=w,key=writeKey(w);
    if(seen.has(key))return [];
    seen.add(key);
    let from=readField(get,r,field),to=readField(after,r,field),leaves=0;
    const map=get(r.id);
    if(field==="completed"&&r.topicId&&map?.kind==="mindmap"&&map.topics[r.topicId]?.childIds.length){
      from=readField(get,r,"count");to=readField(after,r,"count");
      leaves=Math.abs(parseInt(to!)-parseInt(from!));
    }
    if(from===to||from===undefined||to===undefined)return [];
    return [{target:r,field,from,to,leaves}];
  });
}
