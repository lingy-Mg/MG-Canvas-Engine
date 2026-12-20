import type {BoardObject,Id} from "../core/document.ts";
import type {CellLink,Interaction,Reference} from "../core/interactions.ts";
import {mappedFields} from "../core/interactions.ts";
import {Dependencies,referenceKey} from "./interaction-dependencies.ts";
import {readField,statusNames,cellLocation} from "./interaction-values.ts";
import type {Lookup} from "./interaction-values.ts";
import type {Write} from "./interaction-edits.ts";
import {entry,replaceEntry} from "./interaction-entries.ts";

export function describeLinks(get:Lookup,links:readonly CellLink[]){
  const tasks=new Set(links.map(l=>readField(get,l.task,"text")?.slice(0,60)||l.task.topicId||l.task.id));
  return links.map(l=>cellLocation(get,l.cell)).join("、")+" · "+[...tasks].join("、");
}
export type MappedField=CellLink["field"];
export function linkField(name:string):MappedField{
  const field=mappedFields.find(f=>f===name);
  if(!field)throw new Error("不支持绑定的字段 · "+name);
  return field;
}
export const defaultLabels=(field:string)=>field==="status"?Object.values(statusNames):field==="completed"?["未完成","已完成"]:undefined;
function values(field:MappedField){
  return field==="completed"?["false","true"]:Object.keys(statusNames);
}
export function display(link:CellLink,value:string){
  const labels=link.labels??defaultLabels(link.field);
  return labels?labels[values(link.field).indexOf(value)]??value:value;
}
export function parseCell(link:CellLink,text:string){
  const {field}=link,labels=link.labels??defaultLabels(field);
  if(labels){
    const index=labels.indexOf(text.trim()),options=values(field);
    if(index>=0)return options[index];
    if(options.includes(text.trim()))return text.trim();
    throw new Error("无效的状态，请填写 "+labels.join("、"));
  }
  if(field==="progress"||field==="duration"){
    const number=field==="progress"?text.trim().replace(/%$/,""):text.trim();
    if(!/^\d+$/.test(number))throw new Error(field==="progress"?"进度需要 0 到 100 的整数":"工期需要正整数");
    return String(Number(number));
  }
  return text;
}
export function mapping(get:Lookup,cell:Reference,task:Reference,field:MappedField,both=false,labels?:readonly string[]):CellLink{
  const original=readField(get,cell,"text");
  if(original===undefined||cell.row===undefined&&!cell.columnId)throw new Error("请选择有效单元格");
  if(task.row!==undefined||task.columnId||readField(get,task,field)===undefined)throw new Error("目标不支持该任务字段");
  if(labels&&(!labels.length||labels.length!==defaultLabels(field)?.length||new Set(labels).size!==labels.length||
    labels.some(label=>!label||label!==label.trim()||label.length>80)))throw new Error("请为每种状态提供不重复的名称");
  return {cell,task,field,original,...(both?{both:true}:{}),...(labels?{labels}:{})};
}
export function withMappings(item:BoardObject,links:readonly CellLink[]):BoardObject{
  const {links:prior,...rest}=entry(item.interaction)??{kind:"hotspot",version:2};
  if(!links.length&&!prior)return item;
  if(!links.length&&Object.keys(rest).every(k=>k==="version"||k==="kind"))return replaceEntry(item,undefined);
  return replaceEntry(item,undefined,{...rest,version:2,...(links.length?{links}:{})});
}
type Reader={link:CellLink;source:readonly CellLink[]};
const sameLink=(a:CellLink,b:CellLink)=>a===b||a.field===b.field&&a.both===b.both&&
  !a.cell.lost&&!a.task.lost&&referenceKey(a.cell)===referenceKey(b.cell)&&
  referenceKey(a.task)===referenceKey(b.task)&&JSON.stringify(a.labels)===JSON.stringify(b.labels);
export const linkIndex=(links:readonly CellLink[])=>new Map(links.map(l=>[referenceKey(l.cell),l]));
/** Only explicit session activation constructs this index. The two phases use the
 * final task value for every mirror, including progress and ancestor rollups. */
export class TaskLinks{
  private cells=new Dependencies<Reader>();
  private tasks=new Dependencies<Reader>();
  private byOwner=new Map<Id,Map<string,Reader>>();
  private approved=new WeakMap<readonly CellLink[],Id>();
  approve(id:Id,config?:Interaction){
    if(config?.links&&!config.disabled)this.approved.set(config.links,id);
  }
  /** Undo/redo restores immutable snapshots. Never grant new mappings during replay. */
  refresh(id:Id,config?:Interaction){
    const previous=this.byOwner.get(id);
    if(previous)for(const reader of previous.values()){
      const {link}=reader;
      this.cells.track(reader,link.cell,"text",true);
      this.tasks.track(reader,link.task,link.field,true);
    }
    this.byOwner.delete(id);
    if(!config?.links||config.disabled)return;
    if(this.approved.get(config.links)===id)this.add(config);
    else if(previous){
      const kept=new Set<string>();
      for(const link of config.links){
        const key=referenceKey(link.cell),old=previous.get(key);
        if(old&&sameLink(link,old.link))kept.add(key);
      }
      this.add(config,kept);
    }
  }
  add(config:Interaction,selected?:ReadonlySet<string>){
    const source=config.links;
    if(!source?.length)return;
    const id=source[0].cell.id,readers=new Map<string,Reader>();
    if(!selected)this.approve(id,config);
    for(const link of source){
      if(link.cell.lost||link.task.lost)continue;
      const key=referenceKey(link.cell);
      if(selected&&!selected.has(key))continue;
      const reader={link,source};readers.set(key,reader);
      this.cells.track(reader,link.cell,"text");
      this.tasks.track(reader,link.task,link.field);
    }
    if(readers.size)this.byOwner.set(id,readers);
  }
  get size(){return this.byOwner.size;}
  has(id:Id){return this.cells.has(id)||this.tasks.has(id);}
  lookup(ref:Reference,source:readonly CellLink[]){
    const reader=this.byOwner.get(ref.id)?.get(referenceKey(ref));
    return reader?.source===source?reader.link:undefined;
  }
  sync(dirty:Set<Id>,base:Lookup,get:Lookup,available:(id:string)=>boolean,apply:(writes:Write[])=>void){
    const changed=new Map<readonly CellLink[],ReturnType<typeof linkIndex>>();
    const current=({link,source}:Reader)=>{
      const c=entry(get(link.cell.id)?.interaction);
      if(!c?.links||c.disabled)return false;
      if(c.links===source)return true;
      let index=changed.get(c.links);
      if(!index)changed.set(c.links,index=linkIndex(c.links));
      const now=index.get(referenceKey(link.cell));
      return !!now&&sameLink(now,link);
    };
    // Read edited cells first. Never allocate a candidate list proportional to
    // task fan-out. A task is projected only after all cell edits have merged.
    const incoming=new Map<string,Write>(),outgoing:Write[]=[],edited=new Set<Reader>();
    const input=(reader:Reader)=>{
      if(!current(reader))return;
      const link=reader.link,{cell,task,field}=link;
      const text=readField(get,cell,"text");
      if(text===undefined||readField(base,cell,"text")===undefined)return;
      const value=readField(get,task,field);
      if(value===undefined||display(link,value)===text)return;
      if(!link.both)throw new Error("绑定格只读，请修改来源或解除绑定");
      let parsed:string;
      try{parsed=parseCell(link,text);}
      catch(error){throw new Error(cellLocation(get,cell)+" · "+(error as Error).message);}
      if(value!==readField(base,task,field)&&parsed!==value)throw new Error("单元格和任务字段同时修改且结果冲突 · "+field+" · "+describeLinks(get,[link]));
      if(!available(task.id)||!available(cell.id))throw new Error("表格绑定目标已锁定或隐藏");
      edited.add(reader);
      const key=referenceKey(task)+"/"+field,other=incoming.get(key);
      if(other&&other.value!==parsed)throw new Error("同一字段存在冲突写入 · "+field+" · "+describeLinks(get,[...edited].filter(r=>r.link.field===field&&referenceKey(r.link.task)===referenceKey(task)).slice(-8).map(r=>r.link)));
      if(value!==parsed)incoming.set(key,{target:task,field,value:parsed});
      if(incoming.size>256)throw new Error("整次联动写入超过 256 个字段上限");
    };
    for(const id of dirty)this.cells.changes(id,base,get,input);
    if(incoming.size){
      try{apply([...incoming.values()]);}
      catch(error){
        throw new Error((error as Error).message+" · "+describeLinks(get,[...edited].slice(0,8).map(r=>r.link)));
      }
      for(const w of incoming.values())dirty.add(w.target.id);
    }
    const project=(reader:Reader)=>{
      if(!current(reader))return;
      const link=reader.link,{cell,task,field}=link;
      const text=readField(get,cell,"text"),next=readField(get,task,field);
      if(text===undefined||next===undefined||text===display(link,next))return;
      if(!available(task.id)||!available(cell.id))throw new Error("表格绑定目标已锁定或隐藏");
      if(edited.has(reader)&&parseCell(link,text)!==next)throw new Error("任务派生值与单元格冲突 · "+field);
      if(outgoing.length>=256)throw new Error("整次联动写入超过 256 个字段上限");
      outgoing.push({target:cell,field:"text",value:display(link,next)});
    };
    for(const id of dirty)this.tasks.changes(id,base,get,reader=>{
      project(reader);edited.delete(reader);
    });
    for(const reader of edited)project(reader);
    if(outgoing.length)apply(outgoing);
  }
}
