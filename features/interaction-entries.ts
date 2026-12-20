import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";

/** Composite keys are local to the workbench. A slash is not a valid ID character. */
export const ownerId=(key:string)=>key.split("/")[0];
export const entryKey=(id:Id,topic?:Id)=>topic?id+"/"+topic:id;
export const topicOf=(key:string):Id|undefined=>key.split("/")[1];
export function entry(c?:Interaction,topic?:Id){
  return c?.sourceTopic===topic?c:c?.hotspots?.find(x=>x.sourceTopic===topic);
}
export function getEntry(doc:BoardDocument,key:string){
  return entry(doc.objects[ownerId(key)]?.interaction,topicOf(key));
}
export function* entries(doc:BoardDocument){
  for(const id of doc.order){
    const c=doc.objects[id].interaction;
    if(!c)continue;
    yield [entryKey(id,c.sourceTopic),c] as const;
    if(c.hotspots)for(const extra of c.hotspots)yield [entryKey(id,extra.sourceTopic),extra] as const;
  }
}
export function single(c:Interaction){
  if(!c.hotspots)return c;
  const {hotspots,...first}=c;
  return first;
}
export function replaceEntry(item:BoardObject,topic:Id|undefined,value?:Interaction):BoardObject{
  const {interaction:c,...rest}=item;
  const all=c?[single(c),...c.hotspots??[]]:[];
  const index=all.findIndex(x=>x.sourceTopic===topic);
  if(value){
    if(topic!==value.sourceTopic)throw new Error("点击入口与所属主题不一致");
    if(index>=0)all[index]=single(value);
    else if(topic)all.push(single(value));
    else all.unshift(single(value));
  }else if(index>=0)all.splice(index,1);
  if(!all.length)return rest;
  return {...rest,interaction:all.length===1?all[0]:{...all[0],hotspots:all.slice(1)}};
}
export function patchesFor(doc:BoardDocument,updates:Map<string,Interaction|undefined>){
  const items=new Map<Id,BoardObject>();
  for(const [key,c] of updates){
    const id=ownerId(key);
    items.set(id,replaceEntry(items.get(id)??doc.objects[id],topicOf(key),c));
  }
  return Array.from(items.values(),value=>({op:"putObject" as const,value}));
}
