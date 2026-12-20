import type {BoardObject,Id,Topic} from "./document.ts";
import type {Reference,Field,Interaction} from "./interactions.ts";
import {mapReferences} from "./interactions.ts";
import type {TableObject} from "./table.ts";

export type AxisKeys=Readonly<{rows:readonly number[];cols:readonly number[];next:number}>;
const sequence=(n:number)=>Array.from({length:n},(_,i)=>i);
export function validAxisKeys(keys:unknown,rows:number,cols:number):keys is AxisKeys{
  if(!keys||typeof keys!=="object"||Object.keys(keys).some(k=>!["rows","cols","next"].includes(k)))return false;
  const x=keys as AxisKeys;
  return Number.isSafeInteger(x.next)&&[x.rows,x.cols].every((a,i)=>Array.isArray(a)&&a.length===(i?cols:rows)&&
    new Set(a).size===a.length&&a.every(n=>Number.isSafeInteger(n)&&n>=0&&n<x.next));
}
export function editKeys(table:TableObject,axis:"row"|"col",index:number,remove:number,add:number){
  const keys=table.bindingKeys;
  if(!keys)return {};
  const name=axis==="row"?"rows":"cols",values=keys[name].slice();
  values.splice(index,remove,...sequence(add).map(i=>keys.next+i));
  return {bindingKeys:{...keys,[name]:values,next:keys.next+add}};
}
export function address(table:TableObject,ref:Reference){
  const keys=table.bindingKeys;
  const row=keys?keys.rows.indexOf(ref.row!):ref.row!,col=keys?keys.cols.indexOf(ref.col!):ref.col!;
  if(!ref.lost&&table.cells[row]?.[col])return {row,col};
}
export function bindCell(table:TableObject,row:number,col:number):Reference{
  if(!table.cells[row]?.[col])return {id:table.id,row,col,lost:true};
  return {id:table.id,row:table.bindingKeys?.rows[row]??row,col:table.bindingKeys?.cols[col]??col};
}
type Objects=Readonly<Record<Id,BoardObject>>;
/** Run on a validated v9 import or on a structural transaction, never on a frame. */
export function stabilize(objects:Objects,before?:Objects,onLost?:(owner:Id)=>void):Objects{
  let draft:Record<Id,BoardObject>|undefined;
  // Keep the decoded object dictionary stable across the first normalization and later saves.
  const put=(item:BoardObject)=>{
    draft??=Object.getPrototypeOf(objects)===null?Object.assign(Object.create(null),objects):{...objects};
    draft![item.id]=item;
  };
  let parents:Map<Id,Map<Id,Id>>|undefined;
  function taskField(key:string){
    return ["date","endDate","duration","completed","count","status","progress","owner","priority","tags"].includes(key);
  }
  // A target also supplies format expressions and comparisons. Keep plain
  // shape reads, but never reconnect a task reader to a later, unrelated task.
  function needsTask(field?:Field,owner?:Interaction,name?:string){
    if(field&&taskField(field))return true;
    if(!owner||!name)return !field; // Unnamed topic predecessors always need a task.
    if(name==="gate"||owner.script||owner.command==="gantt"||owner.command==="filter"||owner.kind==="gantt")return true;
    let known=!!field;
    for(const [,alias,key] of owner.settings?.format?.matchAll(/\{(\w+)\.(\w+)\}/g)??[])if(alias===name){
      if(taskField(key))return true;
      known=true;
    }
    for(const effect of owner.effects??[])for(const test of effect.conditions??[]){
      if(test.alias===name&&taskField(test.field)||test.other===name&&test.otherField&&taskField(test.otherField))return true;
      if(test.alias===name||test.other===name)known=true;
    }
    return !known;
  }
  function remap(r:Reference,field?:Field,owner?:Interaction,name?:string):Reference{
    if(r.lost)return r;
    const item=(draft??objects)[r.id],old=before?.[r.id];
    if(!item||old&&item.kind!==old.kind||r.topicId&&(item.kind!=="mindmap"||!item.topics[r.topicId]))return {...r,lost:true};
    if(old?.interaction?.task&&!item.interaction?.task&&needsTask(field,owner,name))return {...r,lost:true};
    if(r.treeRoot&&item.kind==="mindmap"){
      if(!item.topics[r.treeRoot]?.structureData?.columns?.some(col=>col.id===r.columnId))return {...r,lost:true};
      if(r.treeRoot!==item.rootId){
        let index=parents?.get(item.id);
        if(!index){
          index=new Map();
          for(const row of Object.values(item.topics))for(const id of row.childIds)index.set(id,row.id);
          (parents??=new Map()).set(item.id,index);
        }
        let cursor=r.topicId,remaining=index.size;
        while(cursor&&cursor!==r.treeRoot&&remaining-- > 0)cursor=index.get(cursor);
        if(cursor!==r.treeRoot)return {...r,lost:true};
      }
    }
    if(r.row!==undefined){
      if(item.kind!=="table"||!address(item,r))return {...r,lost:true};
      if(!item.bindingKeys){
        if(old?.kind==="table"&&old.bindingKeys)return {...r,lost:true};
        const rows=sequence(item.cells.length),cols=sequence(item.cells[0].length);
        put({...item,bindingKeys:{rows,cols,next:Math.max(rows.length,cols.length)}});
      }
    }
    return r;
  }
  for(const id of Object.keys(objects)){
    const item=(draft??objects)[id];
    if(item.interaction){
      let interaction=mapReferences(item.interaction,remap);
      if(interaction.sourceTopic&&item.kind==="mindmap"&&!item.topics[interaction.sourceTopic]&&!interaction.disabled)
        interaction={...interaction,disabled:true};
      if(item.kind==="mindmap"&&interaction.hotspots?.some(c=>!c.disabled&&!item.topics[c.sourceTopic!]))
        interaction={...interaction,hotspots:interaction.hotspots.map(c=>item.topics[c.sourceTopic!]?c:{...c,disabled:true})};
      if(interaction!==item.interaction){
        if(before?.[id]?.interaction)onLost?.(id);
        put({...((draft??objects)[id]),interaction});
      }
    }
    if(item.kind==="mindmap"){
      let topics:Record<Id,Topic>|undefined;
      for(const topic of Object.values(item.topics)){
        if(!topic.work?.after)continue;
        const after=remap(topic.work.after);
        if(after!==topic.work.after){
          if(before?.[id])onLost?.(id);
          (topics??={...item.topics})[topic.id]={...topic,work:{...topic.work,after}};
        }
      }
      if(topics)put({...item,...((draft??objects)[id].interaction?{interaction:(draft??objects)[id].interaction}:{}),topics});
    }
  }
  return draft??objects;
}
