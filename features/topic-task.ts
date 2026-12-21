import type {Id,Topic} from "../core/document.ts";
import type {TopicTask} from "../core/topic-task.ts";

export function withTask(topic:Topic,task:TopicTask):Topic{
  const {task:previous,...base}=topic;
  const {predecessors}=task,owner=task.owner||undefined,progress=task.progress||undefined;
  const ids=predecessors?.length?predecessors:undefined;
  if(previous?.owner===owner&&previous?.progress===progress&&previous?.predecessors?.length===ids?.length&&
    !ids?.some((id,i)=>id!==previous?.predecessors?.[i]))return topic;
  return owner||progress||ids?{...base,task:{...(owner?{owner}:{}),...(progress?{progress}:{}),...(ids?{predecessors:ids}:{})}}:base;
}

export function remapPredecessors(topic:Topic,ids:ReadonlyMap<Id,Id>):Topic{
  return topic.task?.predecessors?withTask(topic,{...topic.task,predecessors:topic.task.predecessors.map(id=>ids.get(id)!)}):topic;
}

/** Only called on newly created topic dictionaries after a selection or removal. */
export function prunePredecessors(topics:Record<Id,Topic>){
  for(const topic of Object.values(topics)){
    const ids=topic.task?.predecessors;
    if(ids)topics[topic.id]=withTask(topic,{...topic.task,predecessors:ids.filter(id=>Object.hasOwn(topics,id))});
  }
}
