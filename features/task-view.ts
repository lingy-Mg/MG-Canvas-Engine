import type {Interaction,Reference} from "../core/interactions.ts";
import type {Lookup} from "./interaction-values.ts";
export type TaskRow={ref:Reference;name:string;depth:number;branch:boolean;date?:string;endDate?:string;earliest?:string;latest?:string};
export const taskKey=(r:Reference)=>r.id+"/"+(r.topicId??"");

/** Yield at most the requested viewport. A primary topic expands dynamically, named members are fixed. */
export function taskWindow(get:Lookup,roots:readonly Reference[],fixed:readonly Reference[],limit:number,collapsed?:ReadonlySet<string>){
  const rows:TaskRow[]=[],visited=new Set<string>();
  function visit(r:Reference,expand:boolean){
    if(r.lost||r.columnId||r.row!==undefined||rows.length>=limit)return;
    const item=get(r.id);
    if(item?.kind==="mindmap"){
      const stack=[{topicId:r.topicId??item.rootId,depth:0}];
      while(stack.length&&rows.length<limit){
        const {topicId,depth}=stack.pop()!,topic=item.topics[topicId],ref={id:r.id,topicId},key=taskKey(ref);
        if(!topic||visited.has(key))continue;
        visited.add(key);
        rows.push({ref,name:topic.text,depth,branch:!!topic.childIds.length,date:topic.date,endDate:topic.endDate});
        if(expand&&!collapsed?.has(key))
          for(let i=Math.min(topic.childIds.length,limit-rows.length)-1;i>=0;i--)stack.push({topicId:topic.childIds[i],depth:depth+1});
      }
    }else if(item?.kind==="shape"&&item.interaction?.task&&!visited.has(taskKey(r))){
      visited.add(taskKey(r));
      rows.push({ref:r,name:item.label,depth:0,branch:false,date:item.interaction.task.date,endDate:item.interaction.task.endDate});
    }
  }
  for(const ref of roots)visit(ref,true);
  for(const ref of fixed)visit(ref,false);
  return rows;
}
export function scopeOf(control?:Interaction){
  return {roots:control?.target?[control.target]:[],fixed:Object.values(control?.aliases??{})};
}
