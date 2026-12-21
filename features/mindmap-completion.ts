import type {Id,MindMap,Topic} from "../core/document.ts";
import {withTask} from "./topic-task.ts";

export type TopicProgress=Readonly<{done:number;total:number}>;
const completedByTopics=new WeakMap<MindMap["topics"],{completed:ReadonlySet<Id>;progress:ReadonlyMap<Id,TopicProgress>}>();

/** Branches derive their state from the full tree, including folded descendants. */
function completion(map:MindMap){
  const cached=completedByTopics.get(map.topics);
  if(cached)return cached;
  const order=[map.rootId],completed=new Set<Id>(),progress=new Map<Id,TopicProgress>();
  for(let i=0;i<order.length;i++)for(const child of map.topics[order[i]].childIds)order.push(child);
  for(let i=order.length-1;i>=0;i--){
    const topic=map.topics[order[i]];
    let total=0,done=0;
    for(const child of topic.childIds){
      const count=progress.get(child);
      total+=count?.total??1;
      done+=count?.done??(completed.has(child)?1:0);
    }
    if(total)progress.set(topic.id,{done,total});
    if(total?done===total:topic.completed===true)completed.add(topic.id);
  }
  const result={completed,progress};
  completedByTopics.set(map.topics,result);
  return result;
}
export const completedTopicIds=(map:MindMap):ReadonlySet<Id>=>completion(map).completed;
/** Leaves are already represented by completedTopicIds. Only branches need counts. */
export const topicProgress=(map:MindMap):ReadonlyMap<Id,TopicProgress>=>completion(map).progress;

export function topicCompletionLabel(map:MindMap,topic:Topic,complete:boolean):string{
  if(topic.id===map.rootId)return complete?"完成整张脑图":"重开整张脑图";
  if(topic.childIds.length)return complete?"完成整个分支":"重开整个分支";
  return complete?"标记完成":"取消完成";
}

export function topicCompletionAction(map:MindMap,topic:Topic){
  const complete=!completedTopicIds(map).has(topic.id);
  return {complete,label:topicCompletionLabel(map,topic,complete)};
}

/** Completing changes leaves only. Reopening also clears marks on former leaves. */
export function withTopicCompletion(map:MindMap,topic:Topic,complete:boolean):MindMap{
  return withBranchesCompleted(map,[topic.id],complete);
}
export function withBranchesCompleted(map:MindMap,roots:readonly Id[],complete:boolean):MindMap{
  const pending=[...roots];
  if(roots.some(id=>!Object.hasOwn(map.topics,id)))return map;
  let topics:Record<Id,Topic>|undefined;
  while(pending.length){
    const current=map.topics[pending.pop()!];
    for(const child of current.childIds)pending.push(child);
    if(complete?current.childIds.length>0||current.completed===true:current.completed===undefined&&!current.task?.progress)continue;
    topics??={...map.topics};
    const cleared=current.task?.progress?withTask(current,{...current.task,progress:undefined}):current;
    if(complete)topics[current.id]={...cleared,completed:true};
    else{
      const {completed:_completed,...reopened}=cleared;
      topics[current.id]=reopened;
    }
  }
  return topics?{...map,topics}:map;
}
