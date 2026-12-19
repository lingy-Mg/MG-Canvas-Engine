import type {BoardDocument,GroupMembers,Id} from "./document.ts";
import {incident} from "./connection-index.ts";
import {MAX_GROUP_DEPTH} from "./document.ts";

type Index={owners:Map<Id,Id>;roots:Map<Id,Id>;units:Map<Id,Id[]>};
const cache=new WeakMap<BoardDocument,Index>();
const ranks=new WeakMap<readonly Id[],Map<Id,number>>();
function orderedMembers(doc:BoardDocument,owners:Map<Id,Id>){
  if(owners.size*6>doc.order.length)return doc.order;
  let rank=ranks.get(doc.order);
  if(!rank){
    rank=new Map();
    for(let i=0;i<doc.order.length;i++)rank.set(doc.order[i],i);
    ranks.set(doc.order,rank);
  }
  return [...owners.keys()].filter(id=>rank.has(id)).sort((a,b)=>rank.get(a)!-rank.get(b)!);
}
/** A geometry-only revision keeps all bindings, membership and paint order. */
export function reuseGroupIndex(before:BoardDocument,after:BoardDocument){
  const prior=cache.get(before);
  if(prior&&before.flowGroups?.members===after.flowGroups?.members&&before.order===after.order)cache.set(after,prior);
}

/** A bound line belongs to the innermost group shared by both ends. Resolve
 * line-to-line dependencies without recursion, independent of paint order. */
function index(doc:BoardDocument):Index{
  let result=cache.get(doc);if(result)return result;
  const owners=new Map<Id,Id>(),units=new Map<Id,Id[]>(),roots=new Map<Id,Id>();
  for(const [id,children] of Object.entries(doc.flowGroups!.members)){
    units.set(id,[]);
    for(const child of children)owners.set(child,id);
  }
  const links=incident(doc);
  function bind(id:Id){
    const line=doc.objects[id];
    if(line.kind!=="connector"||line.from.kind!=="anchor"||line.to.kind!=="anchor")return;
    const from=owners.get(line.from.objectId),to=owners.get(line.to.objectId);
    if(!from||!to)return;
    if(from===to){owners.set(id,from);return;}
    for(let a:Id|undefined=from;a;a=owners.get(a)){
      for(let b:Id|undefined=to;b;b=owners.get(b))if(a===b){owners.set(id,a);return;}
    }
  }
  // Map iteration visits newly added lines. A dependent is considered once for
  // each resolved endpoint, even when its parents are stacked in reverse.
  for(const id of owners.keys()){
    const edges=links.get(id);
    if(edges)for(const line of edges)if(!owners.has(line))bind(line);
  }
  for(const id of orderedMembers(doc,owners)){
    let root:Id|undefined;
    for(let g=owners.get(id);g;g=owners.get(g)){units.get(g)!.push(id);root=g;}
    if(root)roots.set(id,root);
  }
  for(const unit of units.values())Object.freeze(unit);
  result={owners,roots,units};cache.set(doc,result);return result;
}
/** Immediate parent for member edits and CLI. Selection instead stops at the current scope. */
export const flowGroupOf=(doc:BoardDocument,id?:Id)=>doc.flowGroups&&id?index(doc).owners.get(id):undefined;
export const groupUnit=(doc:BoardDocument,group:Id):readonly Id[]=>doc.flowGroups?index(doc).units.get(group)??[]:[];
export function insideGroup(doc:BoardDocument,id:Id,scope:Id){
  for(let group=flowGroupOf(doc,id);group;group=flowGroupOf(doc,group))if(group===scope)return true;
  return false;
}
export function selectionGroupOf(doc:BoardDocument,id?:Id,scope?:Id):Id|undefined{
  if(!doc.flowGroups||!id)return;
  const {roots,owners}=index(doc);
  if(!scope)return roots.get(id);
  let g=owners.get(id);
  if(g===scope)return;
  while(g&&owners.has(g)&&owners.get(g)!==scope)g=owners.get(g);
  return g;
}
export function expandGroupSelection(doc:BoardDocument,ids:readonly Id[],editing?:Id):readonly Id[]{
  if(!doc.flowGroups)return ids;
  if(ids.length===1){
    const group=selectionGroupOf(doc,ids[0],editing);
    return group?groupUnit(doc,group):ids;
  }
  const seen=new Set<Id>(),out=new Set<Id>();
  for(const id of ids){
    const group=selectionGroupOf(doc,id,editing);
    if(!group)out.add(id);
    else if(!seen.has(group)){seen.add(group);for(const child of groupUnit(doc,group))out.add(child);}
  }
  return [...out];
}

/** Direct children for a new group. Internal wires are derived, never counted twice. */
export function groupableNodes(doc:BoardDocument,ids:readonly Id[],scope?:Id):Id[]|undefined{
  if(ids.length<2)return;
  const picked=new Set(ids),nodes=new Set<Id>();
  for(const id of picked){
    const item=doc.objects[id];if(!item||item.kind==="section")return;
    const group=selectionGroupOf(doc,id,scope);
    if(group){
      if(nodes.has(group))continue;
      if(groupUnit(doc,group).some(child=>!picked.has(child)))return;
      nodes.add(group);
    }else if(item.kind!=="connector"||item.from.kind==="free"&&item.to.kind==="free")nodes.add(id);
    else if(item.from.kind!=="anchor"||item.to.kind!=="anchor"||
      !picked.has(item.from.objectId)||!picked.has(item.to.objectId))return;
  }
  if(nodes.size<2||scope&&doc.flowGroups!.members[scope].length===nodes.size)return;
  if(doc.flowGroups){
    let depth=0;
    for(let g=scope;g;g=flowGroupOf(doc,g))depth++;
    const height=(id:Id):number=>{
      const row=Object.hasOwn(doc.flowGroups!.members,id)?doc.flowGroups!.members[id]:undefined;
      return row?1+row.reduce((max,member)=>Math.max(max,height(member)),0):0;
    };
    for(const id of nodes)if(height(id)+depth>=MAX_GROUP_DEPTH)return;
  }
  return [...nodes];
}

/** Preserve sibling order and unrelated groups when editing one level. */
export function groupedMembers(doc:BoardDocument,id:Id,nodes:readonly Id[],parent?:Id):GroupMembers{
  const members={...doc.flowGroups?.members};
  if(parent){
    const grouped=new Set(nodes),row:Id[]=[];
    let inserted=false;
    for(const child of members[parent]){
      if(!grouped.has(child))row.push(child);
      else if(!inserted){row.push(id);inserted=true;}
    }
    members[parent]=row;
  }
  members[id]=nodes;
  return members;
}
export function dissolvedMembers(doc:BoardDocument,groups:readonly Id[]):GroupMembers{
  const members={...doc.flowGroups!.members};
  const parent=flowGroupOf(doc,groups[0]),dissolved=new Set(groups);
  if(parent)members[parent]=members[parent].flatMap(id=>dissolved.has(id)?members[id]:[id]);
  for(const group of groups)delete members[group];
  return members;
}

/** Delete empty groups and promote the sole surviving child in its original slot.
 * The input is the already validated, bounded tree, never untrusted patch data. */
export function pruneGroups(rows:GroupMembers,objects:BoardDocument["objects"]):GroupMembers{
  const next:Record<Id,readonly Id[]>=Object.create(null),resolved=new Map<Id,Id|undefined>();
  function keep(id:Id):Id|undefined{
    if(!Object.hasOwn(rows,id))return Object.hasOwn(objects,id)?id:undefined;
    if(resolved.has(id))return resolved.get(id);
    const children:Id[]=[];
    for(const member of rows[id]){const child=keep(member);if(child)children.push(child);}
    if(children.length>1)next[id]=children;
    const result=children.length>1?id:children[0];
    resolved.set(id,result);return result;
  }
  for(const group of Object.keys(rows))keep(group);
  return next;
}
