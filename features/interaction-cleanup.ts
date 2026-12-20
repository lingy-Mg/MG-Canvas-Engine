import type {BoardDocument,BoardObject} from "../core/document.ts";
import type {CellLink} from "../core/interactions.ts";
import type {Transaction} from "../core/history.ts";
import {incidentConnectorIds} from "../core/history.ts";
import {flowGroupOf} from "../core/flow-groups.ts";
import {referenceKey} from "./interaction-dependencies.ts";
import {readField} from "./interaction-values.ts";
import {withMappings} from "./interaction-links.ts";
import type {BoardPlanner} from "./interaction-planner.ts";

type Available=(id:string)=>boolean;
const origin=(l:CellLink)=>referenceKey(l.cell)+":"+referenceKey(l.task);
function generatedItem(doc:BoardDocument,l:CellLink){
  const {id,topicId}=l.task,item=doc.objects[id];
  if(!item||item.interaction)return;
  if(item.kind==="shape"&&!topicId)return item;
  if(item.kind!=="mindmap"||!topicId||topicId===item.rootId)return;
  const topic=item.topics[topicId];
  if(topic&&!topic.childIds.length&&!topic.work&&!topic.note&&!topic.date&&!topic.completed)return topic;
}

/** A receipt is tied to the immutable result of a locally confirmed creation.
 * Imported IDs and stale links alone never authorize deletion. */
const generated=new WeakMap<object,string>();
export function rememberGenerated(before:BoardDocument,after:BoardDocument,links:readonly CellLink[]){
  for(const l of links){
    const prior=before.objects[l.task.id],item=generatedItem(after,l);
    if(!item||prior&&(!l.task.topicId||prior.kind!=="mindmap"||prior.topics[l.task.topicId]))continue;
    generated.set(item,origin(l));
  }
}
export function staleMapping(doc:BoardDocument,l:CellLink){
  return !!(l.cell.lost||l.task.lost||!doc.objects[l.task.id]||
    readField(id=>doc.objects[id],l.cell,"text")===undefined||readField(id=>doc.objects[id],l.task,l.field)===undefined);
}
function removable(doc:BoardDocument,link:CellLink,available:Available){
  const target=link.task;
  if(!link.cell.lost||target.lost||!available(target.id)||flowGroupOf(doc,target.id))return false;
  const item=generatedItem(doc,link);
  if(!item||generated.get(item)!==origin(link))return false;
  return !incidentConnectorIds(doc,target.id).length;
}
/** Only explicitly listed broken mappings are unlinked. Removal needs a separate, reviewed choice. */
export function cleanup(doc:BoardDocument,links:readonly CellLink[],available:Available){
  if(!links.length||links.length>64)throw new Error("一次请选择 1 到 64 个失效绑定");
  const selected=new Set(links),owners=new Map<string,BoardObject>(),eligible:CellLink[]=[];
  if(selected.size!==links.length)throw new Error("清理项重复");
  for(const l of links){
    const owner=doc.objects[l.cell.id];
    if(!owner||!available(owner.id)||!staleMapping(doc,l))throw new Error("绑定已变化、被锁定或隐藏");
    owners.set(owner.id,owner);
    if(removable(doc,l,available))eligible.push(l);
  }
  let count=0;
  const patches:Transaction["patches"][number][]=[];
  for(const owner of owners.values()){
    const current=owner.interaction?.links??[],kept=current.filter(l=>!selected.has(l));
    count+=current.length-kept.length;
    patches.push({op:"putObject",value:withMappings(owner,kept)});
  }
  if(count!==links.length)throw new Error("绑定已变化，请重新预演");
  return {eligible,plan(native:BoardPlanner,remove:ReadonlySet<CellLink>){
    const ops=[];
    for(const l of remove){
      if(!eligible.includes(l)||!removable(doc,l,available))throw new Error("不能移除未核实归属的生成结果");
      const {id,topicId}=l.task;
      ops.push(topicId?{op:"deleteTopic",id,topicId}:{op:"remove",id});
    }
    return native({label:"清理失效表格绑定",patches},ops);
  }};
}
