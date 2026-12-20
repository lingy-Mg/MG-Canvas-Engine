import type {Id,MindMap,Topic} from "../core/document.ts";
import {withTask} from "./topic-task.ts";

const completedByTopics=new WeakMap<MindMap["topics"],ReadonlySet<Id>>();

/** Branches derive their state from the full tree, including folded descendants. */
export function completedTopicIds(map:MindMap):ReadonlySet<Id>{
  const cached=completedByTopics.get(map.topics);
  if(cached)return cached;
  const order=[map.rootId],completed=new Set<Id>();
  for(let i=0;i<order.length;i++)for(const child of map.topics[order[i]].childIds)order.push(child);
  for(let i=order.length-1;i>=0;i--){
    const topic=map.topics[order[i]];
    if(topic.childIds.length?topic.childIds.every(id=>completed.has(id)):topic.completed===true)completed.add(topic.id);
  }
  completedByTopics.set(map.topics,completed);
  return completed;
}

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
  const pending=[topic.id];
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
