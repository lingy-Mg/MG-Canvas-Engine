import type {BoardObject,Id} from "../core/document.ts";
import type {CellLink,Interaction,Reference} from "../core/interactions.ts";
import {mappedFields} from "../core/interactions.ts";
import {Dependencies,referenceKey} from "./interaction-dependencies.ts";
import {readField,statusNames} from "./interaction-values.ts";
import type {Lookup} from "./interaction-values.ts";
import type {Write} from "./interaction-edits.ts";
import {entry,replaceEntry} from "./interaction-entries.ts";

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
type Reader={link:CellLink;index:number};
/** Only explicit session activation constructs this index. The two phases use the
 * final task value for every mirror, including progress and ancestor rollups. */
export class TaskLinks{
  private dependencies=new Dependencies<Reader>();
  private byOwner=new Map<Id,Reader[]>();
  refresh(id:Id,config?:Interaction){
    for(const reader of this.byOwner.get(id)??[]){
      const {link}=reader;
      this.dependencies.track(reader,link.cell,"text",true);
      this.dependencies.track(reader,link.task,link.field,true);
    }
    this.byOwner.delete(id);
    if(config?.links&&!config.disabled)this.add(config);
  }
  add(config:Interaction,selected?:ReadonlySet<string>){
    const readers:Reader[]=[];
    config.links?.forEach((link,index)=>{
      if(link.cell.lost||link.task.lost||selected&&!selected.has(referenceKey(link.cell)))return;
      const reader={link,index};readers.push(reader);
      this.dependencies.track(reader,link.cell,"text");
      this.dependencies.track(reader,link.task,link.field);
    });
    if(readers.length)this.byOwner.set(readers[0].link.cell.id,readers);
  }
  get size(){return this.byOwner.size;}
  has(id:Id){return this.dependencies.has(id);}
  sync(dirty:Set<Id>,base:Lookup,get:Lookup,available:(id:string)=>boolean,apply:(writes:Write[])=>void){
    const candidates=new Set<Reader>();
    const collect=(id:Id)=>this.dependencies.changes(id,base,get,r=>candidates.add(r));
    for(const id of dirty)collect(id);
    if(!candidates.size)return;
    const current=({link,index}:Reader)=>{
      const c=entry(get(link.cell.id)?.interaction);
      const now=c?.links?.[index];
      return !c?.disabled&&!!now&&(now===link||now.field===link.field&&now.both===link.both&&
        !now.cell.lost&&!now.task.lost&&referenceKey(now.cell)===referenceKey(link.cell)&&
        referenceKey(now.task)===referenceKey(link.task)&&JSON.stringify(now.labels)===JSON.stringify(link.labels));
    };
    const incoming:Write[]=[],outgoing:Write[]=[],edited=new Set<string>();
    for(const reader of candidates){
      if(!current(reader))continue;
      const link=reader.link,{cell,task,field}=link;
      const text=readField(get,cell,"text"),before=readField(base,cell,"text");
      if(text===undefined||before===undefined||before===text)continue;
      const value=readField(get,task,field);
      if(value===undefined||display(link,value)===text)continue;
      if(!link.both)throw new Error("绑定格只读，请修改来源或解除绑定");
      const parsed=parseCell(link,text);
      if(value!==readField(base,task,field)&&parsed!==value)throw new Error("单元格和任务字段同时修改且结果冲突 · "+field);
      if(!available(task.id)||!available(cell.id))throw new Error("表格绑定目标已锁定或隐藏");
      edited.add(referenceKey(cell));
      if(value!==parsed)incoming.push({target:task,field,value:parsed});
    }
    if(incoming.length){
      apply(incoming);
      for(const id of new Set(incoming.map(w=>w.target.id)))collect(id);
    }
    for(const reader of candidates){
      if(!current(reader))continue;
      const link=reader.link,{cell,task,field}=link;
      const text=readField(get,cell,"text"),next=readField(get,task,field);
      if(text===undefined||next===undefined||text===display(link,next))continue;
      if(!available(task.id)||!available(cell.id))throw new Error("表格绑定目标已锁定或隐藏");
      if(edited.has(referenceKey(cell))&&parseCell(link,text)!==next)throw new Error("任务派生值与单元格冲突 · "+field);
      outgoing.push({target:cell,field:"text",value:display(link,next)});
    }
    if(outgoing.length)apply(outgoing);
  }
}
