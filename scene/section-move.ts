import type {BoardDocument,BoardObject,Connector,Id} from "../core/document.ts";
import {selectionGroupOf,groupUnit} from "../core/flow-groups.ts";
import {boxBounds,type Rect} from "../core/geometry.ts";
import {sectionContains} from "../features/sections.ts";
import {withWireframeContents} from "../features/wireframe-content.ts";
import {planMove,type MovePlan} from "../session/transform.ts";
import {projectGeometry,type Scene} from "./board.ts";

type MoveIndex={
  query:(area:Rect)=>Scene;
  incident:(id:Id)=>Iterable<Id>|undefined;
  display?:ReadonlyMap<Id,BoardObject>;
};

function includeWholeGroups(doc:BoardDocument,ids:Set<Id>,contained:Set<Id>){
  // A flow group straddling the border keeps its nodes together.
  const checkedGroups=new Set<Id>();
  for(const id of contained){
    const owner=selectionGroupOf(doc,id);
    if(!owner){ids.add(id);continue;}
    if(checkedGroups.has(owner))continue;
    checkedGroups.add(owner);
    const nodes=groupUnit(doc,owner).filter(key=>{
      const item=doc.objects[key];
      return item.kind!=="connector"||item.from.kind==="free"&&item.to.kind==="free";
    });
    if(nodes.every(node=>contained.has(node)||ids.has(node)))for(const node of nodes)ids.add(node);
  }
}

/** Freeze section membership and route ownership at the start of a translation. */
export function planBoardMove(doc:BoardDocument,selected:readonly Id[],hidden?:ReadonlySet<Id>,index?:MoveIndex):MovePlan{
  if(!index&&!selected.some(id=>doc.objects[id]?.kind==="section"))return planMove(doc,withWireframeContents(doc,selected,hidden),undefined,hidden);
  const ids=new Set(selected),contained=new Set<Id>(),lines=new Set<Connector>(),areas:Rect[]=[];
  let scene:Scene|undefined;
  for(const id of ids){
    const section=index?.display?.get(id)??doc.objects[id];
    if(section?.kind!=="section"||hidden?.has(id))continue;
    const area=boxBounds(section);
    areas.push(area);
    for(const group of index?.query(area)??(scene??=projectGeometry(doc))){
      const item=index?.display?.get(group.id)??doc.objects[group.id];
      if(!item||hidden?.has(item.id))continue;
      if(item.kind==="connector"){
        if(index)lines.add(item);
        if(item.from.kind==="free"&&item.to.kind==="free"&&sectionContains(area,group.bounds))contained.add(item.id);
      }
      else if(sectionContains(area,group.bounds))contained.add(item.id);
    }
  }
  includeWholeGroups(doc,ids,contained);
  if(doc.flowGroups)for(const id of withWireframeContents(doc,[...ids],hidden))ids.add(id);
  if(index)for(const id of ids){
    const item=index.display?.get(id)??doc.objects[id];
    if(item?.kind==="connector")lines.add(item);
    for(const edge of index.incident(id)??[]){
      const line=index.display?.get(edge)??doc.objects[edge];
      if(line.kind==="connector")lines.add(line);
    }
  }
  return planMove(doc,ids,index?lines:undefined,hidden,areas,index?.incident);
}
