import type {BoardDocument,Id} from "./document.ts";

const linked=new WeakMap<BoardDocument,ReadonlyMap<Id,readonly Id[]>>();
/** A complete scene build already visits both endpoints of every connector.
 * Remember the empty case without retaining a mutable scene index. */
export function rememberEmptyConnections(doc:BoardDocument){
  if(Object.isFrozen(doc)&&!linked.has(doc))linked.set(doc,new Map());
}
export function incident(doc:BoardDocument):ReadonlyMap<Id,readonly Id[]>{
  const before=linked.get(doc);if(before)return before;
  const next=new Map<Id,Id[]>();
  collect(doc,next,0,doc.order.length);
  linked.set(doc,next);return next;
}
function collect(doc:BoardDocument,next:Map<Id,Id[]>,start:number,limit:number){
  for(let i=start;i<limit;i++){
    const id=doc.order[i];
    const object=doc.objects[id];
    if(object.kind!=="connector")continue;
    for(const end of [object.from,object.to]){
      if(end.kind!=="anchor")continue;
      let ids=next.get(end.objectId);if(!ids){ids=[];next.set(end.objectId,ids);}
      if(ids.at(-1)!==object.id)ids.push(object.id);
    }
  }
}
export function* prepareConnections(doc:BoardDocument){
  if(linked.has(doc))return;
  const next=new Map<Id,Id[]>();
  for(let i=0;i<doc.order.length;i+=1024){
    if(linked.has(doc))return;
    collect(doc,next,i,Math.min(i+1024,doc.order.length));
    if(i+1024<doc.order.length)yield;
  }
  linked.set(doc,next);
}
export function incidentConnectorIds(doc:BoardDocument,objectId:Id):readonly Id[]{return incident(doc).get(objectId)??[];}

/** Call only when object identities and connector bindings did not change. */
export function reuseConnections(before:BoardDocument,after:BoardDocument){
  const links=linked.get(before);if(links)linked.set(after,links);
}
