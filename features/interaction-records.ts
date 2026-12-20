import type {BoardObject} from "../core/document.ts";
import type {CellLink,Reference} from "../core/interactions.ts";
import {allocateId} from "../core/id.ts";
import {address,bindCell} from "../core/binding-keys.ts";
import {referenceKey} from "./interaction-dependencies.ts";
import {readField,cellLocation} from "./interaction-values.ts";
import type {Lookup} from "./interaction-values.ts";
import {describeLinks,linkField,mapping,parseCell,display,withMappings} from "./interaction-links.ts";
import type {MappedField} from "./interaction-links.ts";
import {applyWrites} from "./interaction-edits.ts";
import type {Write} from "./interaction-edits.ts";
import {planTopicAddition,withTopicInput} from "./mindmap.ts";
import {shapePreset,withFlowNodeLabel} from "./flow.ts";
import {editTableAxis} from "./table.ts";

export type LinkMode="both"|"read"|"import"|"export"|"push";
export type RecordRequest={cell:Reference;task?:Reference;field:MappedField;labels?:readonly string[];
  action:"bind"|"tasks"|"records"|"nodes"|"match"|"column"|"tree"|"unlink"|"restore"|"refresh";
  mode:LinkMode;matchBy?:string;mirrors?:boolean;rows?:readonly number[];keyCol?:number;end?:number;x?:number;y?:number;template?:Reference};
const bad=(message:string):never=>{throw new Error(message);};
export function planRecords(base:Lookup,available:(id:string)=>boolean,request:RecordRequest){
  const {cell,action,mode,labels,field}=request;
  const staged=new Map<string,BoardObject>(),writes:Write[]=[],changes:CellLink[]=[],created:string[]=[];
  const get:Lookup=id=>staged.get(id)??base(id);
  const owner=base(cell.id)??bad("表格已移除");
  const table=owner.kind==="table"?owner:undefined,pos=table&&address(table,cell);
  const previous=owner.interaction?.links??[],links=new Map(previous.map(l=>[referenceKey(l.cell),l]));
  const both=mode==="both"||mode==="push",temporary=mode==="import"||mode==="export";
  let units=0,reads=0,reused=0,empty=0,changed=0;
  const generated:CellLink[]=[];
  const budget=(n=1)=>{if((units+=n)>64)bad("单次最多生成 64 条记录，请缩小范围");};
  function bind(ref:Reference,target:Reference,f:MappedField){
    if(changes.length>=256)bad("单次最多绑定 256 格，请缩小范围");
    if(!available(target.id)&&!staged.has(target.id))bad("目标已锁定或隐藏");
    const link=mapping(get,ref,target,f,both,f===field?labels:undefined);
    const key=referenceKey(ref),prior=links.get(key);
    if(!temporary)links.set(key,prior?{...link,original:prior.original??link.original}:link);
    changes.push(link);
    if(mode==="push"||mode==="import"){
      const value=parseCell(link,link.original!);
      if(value!==readField(get,target,f))writes.push({target,field:f,value});
    }else{
      const value=display(link,readField(get,target,f)!);
      if(value!==link.original)writes.push({target:ref,field:"text",value});
    }
  }
  if(!available(cell.id))bad("表格已锁定或隐藏");
  const target=request.task;
  if(action==="unlink"||action==="restore"||action==="refresh"){
    const key=referenceKey(cell),link=links.get(key)??bad("绑定已移除");
    if(action==="refresh"){
      const value=readField(get,link.task,link.field);
      if(value===undefined||!available(link.task.id))throw new Error("请重新绑定有效目标");
      writes.push({target:cell,field:"text",value:display(link,value)});
    }else{
      links.delete(key);
      if(action==="restore")writes.push({target:cell,field:"text",value:link.original??""});
    }
    changes.push(link);
  }else if(action==="tree"){
    if(owner.kind!=="mindmap"||!cell.treeRoot||!cell.columnId)throw new Error("请选择树型表格列");
    const root=owner.topics[cell.treeRoot],pending=[...root.childIds];
    for(let i=0;i<pending.length;i++){
      if(pending.length>256)bad("子树超过 256 个主题");
      const topicId=pending[i],topic=owner.topics[topicId];
      pending.push(...topic.childIds);
      if(!topic.childIds.length)bind({...cell,topicId},{id:owner.id,topicId},field);
    }
    reads=pending.length;
  }else if(action==="bind"){
    bind(cell,target??bad("请选择绑定目标"),field);
  }else{
    if(!table||!pos)throw new Error("请指定普通表格的起始格");
    const end=request.end??table.cells.length-1;
    const map=target?.topicId?base(target.id):undefined;
    if(target&&!available(target.id))bad("目标已锁定或隐藏");
    if(action==="records"){
      if(!target?.topicId||map?.kind!=="mindmap")throw new Error("请选择父主题");
      const existing=new Set(previous.filter(l=>l.cell.col===cell.col&&!l.task.lost&&!l.cell.lost).map(l=>referenceKey(l.task)));
      const children=map.topics[target.topicId].childIds;
      if(children.length>10000)bad("检查任务超过 10000 项");
      const missing=children.map(topicId=>({id:map.id,topicId})).filter(r=>!existing.has(referenceKey(r)));
      reads=children.length;reused=children.length-missing.length;
      if(missing.length){
        budget(missing.length);
        const t=editTableAxis(table,"row",table.cells.length,false,missing.length)??bad("追加后超出表格上限");
        staged.set(t.id,t);
        missing.forEach((r,i)=>bind(bindCell(t,table.cells.length+i,pos.col),r,"text"));
      }
    }else{
      if(!Number.isInteger(end)||end<pos.row||end>=table.cells.length)bad("最后一行超出范围");
      const matches=new Map<string,Reference|null>();
      const matchBy=request.matchBy??"text",matched=new Map<string,number>();
      if(action==="match"){
        if(!["id","note","tags","text"].includes(matchBy))throw new Error("匹配字段应为 id、note、tags 或 text");
        if(!target?.topicId||map?.kind!=="mindmap")throw new Error("请选择父主题");
        for(const topicId of map.topics[target.topicId].childIds){
          if(++reads>10000)bad("任务数量超过限制");
          const t=map.topics[topicId];
          const key=(matchBy==="id"?topicId:matchBy==="note"?t.note:matchBy==="tags"?t.work?.tags:t.text)?.trim();
          if(!key)continue;
          matches.set(key,matches.has(key)?null:{id:map.id,topicId});
        }
      }
      const rows=request.rows??Array.from({length:end-pos.row+1},(_,i)=>pos.row+i);
      if(!rows.length||rows.length>table.cells.length||new Set(rows).size!==rows.length||rows.some(r=>!Number.isInteger(r)||!table.cells[r]))
        bad("无效的表格记录范围");
      const children=action==="tasks"&&map?.kind==="mindmap"&&target?.topicId?map.topics[target.topicId]?.childIds:undefined;
      let childSet:Set<string>|undefined;
      for(const [offset,i] of rows.entries()){
        const ref=bindCell(table,i,pos.col),text=table.cells[i][pos.col].text,prior=links.get(referenceKey(ref));
        reads++;
        if(action==="column"||action==="match"){
          const col=request.keyCol??0,key=bindCell(table,i,col);
          if(key.lost)bad("标题列无效");
          const label=table.cells[i][col].text.trim();
          if(action==="match"){
            if(!label&&request.matchBy)bad("第 "+(i+1)+" 行缺少匹配键");
            if(label&&!request.mirrors&&matched.has(label))bad("第 "+(i+1)+" 行与第 "+matched.get(label)+" 行匹配键重复");
            matched.set(label,i+1);
          }
          if(!label)continue;
          const source=action==="column"?links.get(referenceKey(key))?.task:matches.get(label);
          if(!source||source.lost)throw new Error("第 "+(i+1)+" 行的任务未绑定、缺失或重名");
          bind(ref,source,field);continue;
        }
        if(prior){
          const value=readField(get,prior.task,"text");
          if(prior.task.lost||prior.cell.lost||value===undefined)throw new Error("请先修复第 "+(i+1)+" 行的绑定");
          if(children&&!childSet){
            if((reads+=children.length)>10000)bad("检查任务超过 10000 项");
            childSet=new Set(children);
          }
          if(prior.field!=="text"||(action==="nodes"?get(prior.task.id)?.kind!=="shape":
            prior.task.id!==target?.id||!prior.task.topicId||!childSet?.has(prior.task.topicId)))
            bad("第 "+(i+1)+" 行已有其他用途的绑定，请先核对或改绑");
          reused++;
          if(text!==value)changed++;
          continue;
        }
        if(!text.trim()){empty++;continue;}
        budget();
        if(action==="nodes"){
          const sample=request.template,origin=sample&&get(sample.id);
          if(sample&&(sample.lost||!available(sample.id)||origin?.kind!=="shape"))throw new Error("样板图形不可用");
          const x=request.x??table.at.x+table.width+80;
          const {interaction,...plain}=origin?.kind==="shape"?origin:{...shapePreset("process",{x,y:0}),interaction:undefined};
          const at={x,y:(request.y??table.at.y)+offset*(plain.height+36)};
          const node={...withFlowNodeLabel(plain,text),id:allocateId("node"),at};
          staged.set(node.id,node);created.push(node.id);
          bind(ref,{id:node.id},"text");
        }else{
          const current=target&&get(target.id);
          if(!target?.topicId||current?.kind!=="mindmap")throw new Error("请选择父主题");
          const topicId=allocateId("topic");
          const plan=planTopicAddition(current,target.topicId,"child",topicId)??bad("无法增加主题");
          staged.set(current.id,withTopicInput(plan.map,topicId,text,true));created.push(topicId);
          bind(ref,{id:current.id,topicId},"text");
        }
        if(!temporary)generated.push(changes.at(-1)!);
      }
    }
  }
  if(reads>10000)bad("检查记录超过 10000 项");
  for(const [id,item] of applyWrites(get,writes))staged.set(id,item);
  if(!temporary&&changes.length&&action!=="refresh")staged.set(cell.id,withMappings(get(cell.id)!,[...links.values()]));
  return {staged,writes,changes,units,reads,created,reused,empty,changed,generated};
}

export function recordRequest(name:import("./interaction-catalog.ts").Operation,a:import("./interaction-table.ts").ScriptArgs):RecordRequest|undefined{
  const cell=a.handle(0).ref;
  const mode=(i:number):LinkMode=>{
    if(a.size<=i||a.value(i)===true)return "both";
    if(a.value(i)===false)return "read";
    return bad("请用布尔值指定是否双向");
  };
  const end=(i:number)=>a.size>i?a.num(i)-1:undefined;
  const initial={cell,field:"text" as const,mode:"both" as const};
  switch(name){
    case "table.bind":return {...initial,action:"bind",task:a.handle(1).ref,field:linkField(a.str(2)),mode:mode(3)};
    case "table.unbind":return {...initial,action:a.size>1&&mode(1)==="both"?"restore":"unlink"};
    case "tree.bind":return {...initial,action:"tree",field:linkField(a.str(1)),mode:mode(2)};
    case "table.generate":return {...initial,action:"nodes",template:a.handle(1).ref,x:a.coord(2),y:a.coord(3),end:end(4)};
    case "table.nodes":return {...initial,action:"nodes",x:a.coord(1),y:a.coord(2),end:end(3)};
    case "table.map":return {...initial,action:"column",keyCol:a.num(1)-1,field:linkField(a.str(2)),mode:mode(3),end:end(4)};
    case "table.matchBy":return {...initial,action:"match",task:a.handle(1).ref,keyCol:a.num(2)-1,matchBy:a.str(3),field:linkField(a.str(4)),mode:mode(5),end:end(6)};
    case "table.match":return {...initial,action:"match",task:a.handle(1).ref,keyCol:a.num(2)-1,field:linkField(a.str(3)),mode:mode(4),end:end(5)};
    case "table.tasks":return {...initial,action:"tasks",task:a.handle(1).ref,end:end(2)};
    case "table.records":return {...initial,action:"records",task:a.handle(1).ref};
  }
}

export type Choice="task"|"cell"|"skip";
export function differences(get:Lookup,links:readonly CellLink[]){
  return links.filter(link=>{
    if(link.cell.lost||link.task.lost)return false;
    const value=readField(get,link.task,link.field),text=readField(get,link.cell,"text");
    return text!==undefined&&value!==undefined&&text!==display(link,value);
  });
}

/** Order-independent reconciliation. Only explicitly chosen cells participate. */
export function reconcile(get:Lookup,available:(id:string)=>boolean,choices:ReadonlyMap<CellLink,Choice>){
  const selected=[...choices].filter(([,choice])=>choice!=="skip");
  if(selected.length>256)bad("一次最多核对 256 个差异，请缩小范围");
  const changes:CellLink[]=[],inputs:Write[]=[],outputs:Write[]=[];
  const owners=new Map<string,Set<CellLink>>();
  for(const [l,choice] of selected){
    const {task,cell,field}=l;
    let owned=owners.get(cell.id);
    if(!owned)owners.set(cell.id,owned=new Set(get(cell.id)?.interaction?.links));
    if(!owned.has(l)||cell.lost||task.lost||!available(cell.id)||!available(task.id))bad("目标失效、锁定或隐藏");
    if(readField(get,task,field)===undefined)bad("请先修复失效的映射");
    if(choice==="cell"){
      if(!l.both)bad("只读格不能回写任务");
      const text=readField(get,cell,"text")??bad("单元格失效");
      try{inputs.push({target:task,field,value:parseCell(l,text)});}
      catch(error){throw new Error(cellLocation(get,cell)+" · "+(error as Error).message);}
    }
    changes.push(l);
  }
  let staged:Map<string,BoardObject>;
  try{staged=applyWrites(get,inputs);}
  catch(error){throw new Error((error as Error).message+" · "+describeLinks(get,selected.filter(([,c])=>c==="cell").slice(0,10).map(([l])=>l)));}
  const after:Lookup=id=>staged.get(id)??get(id);
  for(const [l,choice] of selected){
    const value=readField(after,l.task,l.field)??bad("目标字段失效");
    const text=readField(after,l.cell,"text")??bad("单元格失效");
    if(choice==="cell"&&parseCell(l,text)!==value)bad(cellLocation(get,l.cell)+" 与任务派生值冲突");
    const shown=display(l,value);
    if(text!==shown)outputs.push({target:l.cell,field:"text",value:shown});
  }
  if(inputs.length+outputs.length>256)bad("核对结果超过 256 个字段，请缩小范围");
  for(const [id,item] of applyWrites(after,outputs))staged.set(id,item);
  return {staged,changes,units:0,fields:inputs.length+outputs.length,inputs};
}
