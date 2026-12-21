import type {Interaction,Reference} from "../core/interactions.ts";
import type {BoardObject} from "../core/document.ts";
import type {Lookup} from "./interaction-values.ts";
export type TaskRow={ref:Reference;name:string;depth:number;branch:boolean;date?:string;endDate?:string;earliest?:string;latest?:string;hint?:string;hintEnd?:string};
export const taskKey=(r:Reference)=>r.id+"/"+(r.topicId??"");

/** Yield at most the requested viewport. Multiple dynamic branches may overlap each other and fixed members. */
export function taskWindow(get:Lookup,roots:Iterable<Reference>,fixed:readonly Reference[],limit:number,collapsed?:ReadonlySet<string>){
  const rows:TaskRow[]=[],visited=new Set<string>();
  function visit(r:Reference,expand:boolean){
    if(r.lost||r.columnId||r.row!==undefined||rows.length>=limit)return;
    const item=get(r.id);
    if(item?.kind==="mindmap"){
      const stack:{topicId:string;depth:number;hint?:string;hintEnd?:string}[]=[{topicId:r.topicId??item.rootId,depth:0}];
      while(stack.length&&rows.length<limit){
        const {topicId,depth,hint,hintEnd}=stack.pop()!,topic=item.topics[topicId],ref={id:r.id,topicId},key=taskKey(ref);
        if(!topic||visited.has(key))continue;
        visited.add(key);
        rows.push({ref,name:topic.text,depth,branch:!!topic.childIds.length,date:topic.date,endDate:topic.endDate,...(!topic.date&&hint?{hint,hintEnd}:{})});
        if(expand&&!collapsed?.has(key))
          for(let i=Math.min(topic.childIds.length,limit-rows.length)-1;i>=0;i--)stack.push({topicId:topic.childIds[i],depth:depth+1,hint:topic.date??hint,hintEnd:topic.date?topic.endDate:hintEnd});
      }
    }else if(item?.kind==="shape"&&item.interaction?.task&&!visited.has(taskKey(r))){
      visited.add(taskKey(r));
      rows.push({ref:r,name:item.label,depth:0,branch:false,date:item.interaction.task.date,endDate:item.interaction.task.endDate});
    }
  }
  for(const ref of roots){visit(ref,true);if(rows.length>=limit)return rows;}
  for(const ref of fixed)visit(ref,false);
  return rows;
}
export function scopeOf(control?:Interaction){
  const roots=control?.target?[control.target]:[],fixed:Reference[]=[];
  for(const [name,ref] of Object.entries(control?.aliases??{}))
    (control?.settings?.branches?.includes(name)?roots:fixed).push(ref);
  return {roots,fixed};
}

export function isTaskSource(item?:BoardObject){
  return item?.kind==="mindmap"||!!item?.interaction?.task;
}
export function boardSchedule(c:Interaction){
  return c.kind==="gantt"&&!c.target&&!Object.keys(c.aliases??{}).length;
}
/** A new window shows the same board scope as its dialog. Stop scanning as soon as the preview is full. */
export function scheduleRows(get:Lookup,order:readonly string[],control:Interaction|undefined,limit:number,hidden?:ReadonlySet<string>){
  const visible:Lookup=hidden?.size?id=>hidden.has(id)?undefined:get(id):get;
  const {roots,fixed}=scopeOf(control);
  function* boardRoots(){
    for(const id of order)if(isTaskSource(visible(id)))yield {id};
  }
  return taskWindow(visible,roots.length||fixed.length?roots:boardRoots(),fixed,limit);
}
