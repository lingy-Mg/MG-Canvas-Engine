import type {BoardDocument} from "../core/document.ts";
import {libraryReferences,moduleLinks} from "./interaction-modules.ts";

/** The reverse code graph is shared by module previews and app checks. Cache
 * only immutable document identities, never visibility or validation results. */
type Index=Map<string,string[]>;
type Consumers={modules:Index;direct:Index;linked:Index};
const indexes=new WeakMap<BoardDocument,Consumers>();
function consumers(doc:BoardDocument){
  const saved=indexes.get(doc);
  if(saved)return saved;
  const modules:Index=new Map(),direct:Index=new Map(),linked:Index=new Map();
  function add(map:Index,key:string,id:string){
    const rows=map.get(key);
    if(rows)rows.push(id);else map.set(key,[id]);
  }
  for(const [name,source] of Object.entries(doc.scriptLibrary??{}))try{
    for(const key of libraryReferences(source))add(modules,key,name);
  }catch{/* Malformed code stays editable, with diagnostics from the compiler. */}
  for(const id of doc.order){
    const c=doc.objects[id]?.interaction;
    if(c?.kind!=="button"||!c.script)continue;
    try{
      const links=moduleLinks(c);
      for(const name of links.libraries??[])add(direct,name,id);
      for(const key of links.instance?[links.instance]:links.uses){
        const ref=c.aliases?.[key];
        if(ref&&!ref.lost)add(linked,ref.id,id);
      }
    }catch{/* Invalid application headers have no usable imports. */}
  }
  const result={modules,direct,linked};
  if(Object.isFrozen(doc))indexes.set(doc,result);
  return result;
}
function closure(index:Index,start:string[]){
  const result=new Set(start);
  for(const key of result)for(const id of index.get(key)??[])result.add(id);
  return [...result];
}
export function libraryDependents(doc:BoardDocument,name:string){
  return closure(consumers(doc).modules,[name]).slice(1);
}
export function libraryUsers(doc:BoardDocument,name:string){
  const {modules,direct,linked}=consumers(doc);
  return closure(linked,closure(modules,[name]).flatMap(key=>direct.get(key)??[]));
}
export function appDependents(doc:BoardDocument,id:string|readonly string[]){
  return closure(consumers(doc).linked,typeof id==="string"?[id]:[...id]);
}
