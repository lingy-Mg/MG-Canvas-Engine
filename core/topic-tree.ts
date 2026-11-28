import type {Id,MindMap} from "./document.ts";

/** Visit topics in outline order, including descendants of collapsed topics. */
export function* walkTopics(map:MindMap){
  const stack:{id:Id;parentId:Id|null;depth:number;position:number}[]=[{id:map.rootId,parentId:null,depth:0,position:0}];
  while(stack.length){
    const {id,parentId,depth,position}=stack.pop()!,topic=map.topics[id];
    yield {topic,parentId,depth,position};
    for(let i=topic.childIds.length-1;i>=0;i--)stack.push({id:topic.childIds[i],parentId:id,depth:depth+1,position:i});
  }
}
