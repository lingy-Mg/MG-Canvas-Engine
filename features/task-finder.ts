import type {MindMap} from "../core/document.ts";
import {walkTopics} from "../core/topic-tree.ts";

type Entry={key:string;parent?:Entry;depth:number;index:number;end:number;search:string};
const cache=new WeakMap<MindMap["topics"],ReturnType<typeof build>>();

/** Keep one parent pointer per node. Do not materialize every path on a deep map. */
function build(map:MindMap){
  const rows:Entry[]=[],byKey=new Map<string,Entry>(),ancestors:Entry[]=[];
  for(const {topic:t,depth} of walkTopics(map)){
    while(ancestors.length>depth)ancestors.pop()!.end=rows.length;
    const entry={key:t.id,parent:ancestors.at(-1),depth,index:rows.length,end:0,
      search:[t.text,t.task?.owner??t.work?.owner,t.date,t.endDate].join(" ").toLowerCase()};
    byKey.set(t.id,entry);rows.push(entry);ancestors.push(entry);
  }
  for(const row of ancestors)row.end=rows.length;
  function path(key:string){
    const chain:string[]=[];
    for(let row=byKey.get(key);row;row=row.parent)chain.push(row.key);
    return chain.reverse();
  }
  function find(query:string,scope?:string){
    const base=scope?byKey.get(scope):undefined;
    const terms=query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
    if(!terms.length){
      const ids=base?map.topics[base.key].childIds:[map.rootId,...map.topics[map.rootId].childIds];
      return ids.map(key=>byKey.get(key)!);
    }
    // A match may span multiple ancestors, including those hidden by folded branches.
    const hits:Entry[]=[],last=terms.map(()=>-1);
    const first=base?.index??0,end=base?.end??rows.length;
    for(const row of rows){
      if(row.index>=end)break;
      if(row.index<first&&row.end<=first)continue;
      for(let i=0;i<terms.length;i++){
        if(last[i]<=row.index)last[i]=-1;
        if(last[i]<0&&row.search.includes(terms[i]))last[i]=row.end;
      }
      if(row.index>=first&&last.every(n=>n>row.index))hits.push(row);
    }
    return hits;
  }
  return {rows,byKey,path,find};
}

export function taskTree(map:MindMap){
  let tree=cache.get(map.topics);
  if(!tree){
    tree=build(map);
    if(Object.isFrozen(map.topics))cache.set(map.topics,tree);
  }
  return tree;
}
export function taskTrail(map:MindMap,key:string,includeSelf=false){
  const path=taskTree(map).path(key);
  if(!includeSelf)path.pop();
  return path.map(id=>map.topics[id].text||"未命名主题").join("  ›  ");
}
