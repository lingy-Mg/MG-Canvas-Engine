import type {BoardDocument,Id} from "../core/document.ts";
import {flowGroupOf} from "../core/flow-groups.ts";
import {boxBounds,type Rect} from "../core/geometry.ts";
import {projectGeometry} from "../scene/board.ts";
import {sectionContains} from "./sections.ts";
import {scriptObjects} from "./script-objects.ts";

type ScopeIndex={parents:Map<Id,Id>;children:Map<Id|null,Id[]>};
const cache=new WeakMap<BoardDocument,ScopeIndex>();
const size=(rect:Rect)=>(rect.max.x-rect.min.x)*(rect.max.y-rect.min.y);
function extend(a:Rect|undefined,b:Rect):Rect{
  return a?{min:{x:Math.min(a.min.x,b.min.x),y:Math.min(a.min.y,b.min.y)},
    max:{x:Math.max(a.max.x,b.max.x),y:Math.max(a.max.y,b.max.y)}}:b;
}

/** Explicit groups stay intact across section borders. Use projected bounds
 * (including mind maps and rotated objects), as the move tool does. Smallest
 * fully containing section wins, then topmost. Equal sections never own one
 * another. Logical groups retained on ungroup participate in the same tree. */
function scopes(doc:BoardDocument):ScopeIndex{
  const hit=cache.get(doc);
  if(hit)return hit;
  const parents=new Map<Id,Id>(),children=new Map<Id|null,Id[]>(),owners=doc.flowGroups?.members??{};
  const all=[...doc.order,...Object.keys(owners)];
  for(const id of all){
    const parent=flowGroupOf(doc,id);
    if(parent)parents.set(id,parent);
  }
  for(const [id,node] of Object.entries(doc.automation?.nodes??{})){
    if(!node.members)continue;
    all.push(id);
    for(const child of node.members)parents.set(child,id);
    if(node.scope&&owners[node.scope])parents.set(id,node.scope);
  }
  const sections=doc.order.flatMap(id=>{
    const obj=doc.objects[id];
    return obj.kind==="section"?[{id,rect:boxBounds(obj)}]:[];
  });
  if(sections.length){
    sections.reverse().sort((a,b)=>size(a.rect)-size(b.rect));
    const bounds=new Map<Id,Rect>();
    for(const row of projectGeometry(doc)){
      const item=doc.objects[row.id];
      if(item.kind==="connector"&&item.from.kind==="anchor"&&item.to.kind==="anchor"&&parents.has(item.id))continue;
      let key=row.id;
      for(let p=parents.get(key);p;p=parents.get(key))key=p;
      bounds.set(key,extend(bounds.get(key),row.bounds));
    }
    for(const [id,rect] of bounds){
      for(const other of sections){
        if(id===other.id||doc.objects[id]?.kind==="section"&&size(other.rect)<=size(rect))continue;
        if(sectionContains(other.rect,rect)){parents.set(id,other.id);break;}
      }
    }
  }
  for(const id of all){
    const scope=parents.get(id)??null,row=children.get(scope);
    if(row)row.push(id);else children.set(scope,[id]);
  }
  const index={parents,children};
  if(Object.isFrozen(doc))cache.set(doc,index);
  return index;
}
/** Read once when assembling a multi-object runtime context, including drafts. */
export function scopeParents(doc:BoardDocument):ReadonlyMap<Id,Id>{
  return scopes(doc).parents;
}
export function parentScope(doc:BoardDocument,id:string):string|undefined{
  return scopes(doc).parents.get(id);
}
export function scopeMembers(doc:BoardDocument,id:string|null):string[]{
  return scopes(doc).children.get(id)?.slice()??[];
}
export function scopeContents(doc:BoardDocument,id:string|null):string[]{
  const {children}=scopes(doc);
  const pending=new Set(children.get(id));
  for(const child of pending)for(const sub of children.get(child)??[])pending.add(sub);
  return doc.order.filter(id=>pending.has(id));
}

/** A missing or ambiguous local name never falls back to an unrelated scope. */
export function scopeResolve(doc:BoardDocument,id:string|null,name:string):string{
  const members=scopeMembers(doc,id),index=scriptObjects(doc),query=name.trim();
  if(!query)throw new Error("对象名称不能为空");
  if(members.includes(query))return query;
  const matches:string[]=[];
  for(const key of members){
    if(!doc.objects[key])continue;
    const candidate=index.identify({id:key});
    if(candidate?.id===query)return key;
    if(candidate?.name===query)matches.push(key);
  }
  if(matches.length>1)throw new Error("作用域内存在同名对象，请用编程编号 · "+query);
  if(!matches.length)throw new Error("在当前作用域未找到对象 · "+query);
  return matches[0];
}
