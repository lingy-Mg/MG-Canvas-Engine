import type {BoardDocument,Id} from "./document.ts";

const linked=new WeakMap<BoardDocument,ReadonlyMap<Id,readonly Id[]>>();
export function incident(doc:BoardDocument):ReadonlyMap<Id,readonly Id[]>{
  const before=linked.get(doc);if(before)return before;
  const next=new Map<Id,Id[]>();
  for(const id of doc.order){
    const object=doc.objects[id];
    if(object.kind!=="connector")continue;
    for(const end of [object.from,object.to]){
      if(end.kind!=="anchor")continue;
      let ids=next.get(end.objectId);if(!ids){ids=[];next.set(end.objectId,ids);}
      if(ids.at(-1)!==object.id)ids.push(object.id);
    }
  }
  linked.set(doc,next);return next;
}
export function incidentConnectorIds(doc:BoardDocument,objectId:Id):readonly Id[]{return incident(doc).get(objectId)??[];}

/** Call only when object identities and connector bindings did not change. */
export function reuseConnections(before:BoardDocument,after:BoardDocument){
  const links=linked.get(before);if(links)linked.set(after,links);
}
