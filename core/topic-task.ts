import type {Id} from "./document.ts";
import {isId} from "./id.ts";

/** 0% is implicit and 100% uses the existing completion flag. */
export type TopicTask=Readonly<{owner?:string;progress?:number;predecessors?:readonly Id[]}>;
export const MAX_OWNER_LENGTH=64;
export const MAX_PREDECESSORS=100;

export function validTask(value:unknown):value is TopicTask{
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  const keys=Object.keys(value);
  if(!keys.length||keys.some(key=>!["owner","progress","predecessors"].includes(key)))return false;
  const {owner,progress,predecessors:ids}=value as TopicTask;
  return (!("owner" in value)||typeof owner==="string"&&!!owner.trim()&&owner.length<=MAX_OWNER_LENGTH&&!/[\r\n\t]/u.test(owner))&&
    (!("progress" in value)||typeof progress==="number"&&Number.isInteger(progress)&&progress>0&&progress<100)&&
    (!("predecessors" in value)||Array.isArray(ids)&&ids.length>0&&ids.length<=MAX_PREDECESSORS&&ids.every(isId)&&new Set(ids).size===ids.length);
}

/** In dependency order, independent of outline order. Missing edges and cycles fail closed. */
export type DependencyNode=Readonly<{id:Id;task?:Pick<TopicTask,"predecessors">}>;
export function taskOrder(topics:Readonly<Record<Id,DependencyNode>>):Id[]|undefined{
  const followers=new Map<Id,Id[]>(),pending=new Map<Id,number>(),order:Id[]=[];
  for(const topic of Object.values(topics)){
    const ids=topic.task?.predecessors;
    if(!ids){order.push(topic.id);continue;}
    pending.set(topic.id,ids.length);
    for(const id of ids){
      if(!Object.hasOwn(topics,id))return;
      let list=followers.get(id);
      if(!list)followers.set(id,list=[]);
      list.push(topic.id);
    }
  }
  for(let i=0;i<order.length;i++)for(const id of followers.get(order[i])??[]){
    const left=pending.get(id)!-1;
    if(left)pending.set(id,left);
    else{pending.delete(id);order.push(id);}
  }
  if(!pending.size)return order;
}
