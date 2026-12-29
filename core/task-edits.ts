import {calendarDay,validDateRange} from "./calendar-date.ts";
import {has,isRecord} from "./document.ts";
import {validWork} from "./interactions.ts";
import type {MindMap,Topic} from "./document.ts";

type Topics=MindMap["topics"];
const predecessor=new WeakMap<Topics,WeakRef<Topics>>();
/** A proven non-structural change. Never retain the prior tree beyond history. */
export const previousTaskTopics=(topics:Topics)=>predecessor.get(topics)?.deref();

const mutable=new Set(["completed","date","endDate","work"]);
function sameExcept(a:Record<string,unknown>,b:Record<string,unknown>,allow:(key:string)=>boolean){
  return Object.keys(a).every(key=>allow(key)||has(b,key)&&a[key]===b[key])&&
    Object.keys(b).every(key=>allow(key)||has(a,key));
}

function validTopicEdit(old:Topic,next:Topic,extended:boolean){
  if(!isRecord(next)||!sameExcept(old,next,k=>mutable.has(k)))return false;
  const {completed,date,endDate,work}=next;
  if(old.work!==work&&(!extended||!validWork(work))||has(next,"work")&&work===undefined)return false;
  if(completed===true&&old.task?.progress!==undefined)return false;
  if(has(next,"completed")&&typeof completed!=="boolean"||has(next,"date")&&calendarDay(date)===undefined||
     has(next,"endDate")&&(endDate===undefined||!validDateRange(date,endDate)))return false;
  return true;
}

/** Reconstruct from owned immutable data, copying only validated scalar changes.
 * Unknown fields, membership changes and edits to tree structure use full validation. */
export function taskEdit(before:MindMap,input:MindMap,extended=false):MindMap|undefined{
  const rows=input.topics;
  if(rows===before.topics||!isRecord(rows)||!sameExcept(before,input,k=>k==="topics"))return;
  const ids=Object.keys(rows);
  if(ids.length!==Object.keys(before.topics).length)return;
  let result:Record<string,Topic>|undefined;
  for(const id of ids){
    const old=before.topics[id],next=rows[id];
    if(!has(before.topics,id))return;
    if(old===next)continue;
    if(!validTopicEdit(old,next,extended))return;
    const {completed,date,endDate,work}=next;
    if(old.completed===completed&&old.date===date&&old.endDate===endDate&&old.work===work)continue;
    const {completed:_done,date:_start,endDate:_end,...base}=old;
    (result??={...before.topics})[id]=Object.freeze({...base,...(completed===undefined?{}:{completed}),
      ...(work?{work:old.work===work?work:Object.freeze({...work,...(work.after?{after:Object.freeze({...work.after})}:{})})}:{}),
      ...(date===undefined?{}:{date}),...(endDate===undefined?{}:{endDate})});
  }
  if(!result)return before;
  predecessor.set(result,new WeakRef(before.topics));
  return Object.freeze({...before,topics:Object.freeze(result)});
}
