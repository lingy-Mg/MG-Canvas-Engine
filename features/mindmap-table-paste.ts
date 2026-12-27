import type {Id,MindMap,Topic} from "../core/document.ts";
import {DEFAULT_MIND_LAYOUT} from "../core/document.ts";
import {allocateId} from "../core/id.ts";
import {parentIndex,topicStructureView} from "./mindmap-layout.ts";

/** A cell or column copied without its matrix owner is an ordinary tree.
 * Never bind an orphaned local row key to a different table on paste. */
export function projectLegacyFragment(source:MindMap,tree:MindMap):MindMap{
  const root=tree.topics[tree.rootId];
  if(!root.branchStructure&&(tree.layout==="matrix"||topicStructureView(source,root.id).layout==="matrix")){
    const {structureOptions:_options,fishboneDirection:_direction,...base}=tree;
    tree={...base,layout:DEFAULT_MIND_LAYOUT};
  }
  let topics:Record<Id,Topic>|undefined;
  for(const topic of Object.values(tree.topics)){
    if(!topic.structureData?.rowId)continue;
    const parents=parentIndex(source),column=parents.get(topic.id),owner=column&&parents.get(column);
    if(owner&&tree.topics[owner]&&column&&tree.topics[column])continue;
    const {structureData,...rest}=topic,{rowId:_row,...data}=structureData;
    (topics??={...tree.topics})[topic.id]=Object.keys(data).length?{...rest,structureData:data}:rest;
  }
  return topics?{...tree,topics}:tree;
}

/** A copied row may become a standalone map. Carry the actual owner's
 * column keys, titles and order, even when it is inside another layout.
 * Do not attach inherited columns to the source or to deletion projections. */
export function projectTreeTableRows(source:MindMap,tree:MindMap):MindMap{
  const root=tree.topics[tree.rootId];
  if(root.id===source.rootId||root.branchStructure||root.structureData?.columns?.length)return tree;
  const scope=topicStructureView(source,root.id),columns=scope.topics[scope.rootId].structureData?.columns;
  if(scope.layout!=="tree-table"||!columns?.length)return tree;
  const {structureOptions:_options,fishboneDirection:_direction,...base}=tree;
  return {...base,layout:"tree-table",...(scope.structureOptions?{structureOptions:scope.structureOptions}:{}),
    topics:{...tree.topics,[root.id]:{...root,structureData:{...root.structureData,columns}}}};
}

/** Only unwrap inherited headings when the destination is the source
 * table and still owns all the keys. A whole table or a foreign schema
 * stays a separate, editable table when pasted into a branch. */
function returningRow(tree:MindMap,map:MindMap,parentId:Id,local:boolean){
  const root=tree.topics[tree.rootId],columns=root.structureData?.columns;
  if(root.branchStructure||!columns?.length)return false;
  const target=topicStructureView(map,parentId);
  if(target.layout!=="tree-table"||target.rootId===root.id)return false;
  if(map.topics[root.id]){
    if(topicStructureView(map,root.id).rootId!==target.rootId)return false;
  }else if(!local)return false;
  const keys=new Set(target.topics[target.rootId].structureData?.columns?.map(col=>col.id));
  return columns.every(column=>keys.has(column.id));
}

/** Pasting a whole table as a topic turns the map layout into a branch override. */
export function pastedTableTree(tree:MindMap,map:MindMap,parentId:Id,local=tree.id===map.id):MindMap{
  const root=tree.topics[tree.rootId],{layout,structureOptions}=tree;
  const ownsTable=layout==="matrix"||layout==="tree-table"&&root.structureData?.columns;
  let topics:Record<Id,Topic>|undefined;
  if(ownsTable&&!root.branchStructure){
    if(returningRow(tree,map,parentId,local)){
      const {structureData,...row}=root,{columns:_columns,...data}=structureData!;
      topics={...tree.topics,[root.id]:Object.keys(data).length?{...row,structureData:data}:row};
    }else{
      const branchStructure={layout,...(structureOptions?{options:structureOptions}:{})};
      topics={...tree.topics,[root.id]:{...root,branchStructure}};
    }
  }
  // Column keys are local to the owning tree table. A nested copy of the
  // table needs distinct keys so its root can also store outer cell values.
  // A standalone row pasted into its own table must keep its original keys.
  const source=Object.values(topics??tree.topics);
  if(source.some(topic=>topic.structureData?.columns?.length)){
    const parents=parentIndex(map),outer=new Set<Id>();
    for(let id:Id|undefined=parentId;id;id=parents.get(id)){
      for(const column of map.topics[id].structureData?.columns??[])outer.add(column.id);
    }
    const conflicted=new Set<Id>(),used=new Set(outer);
    for(const {structureData} of source){
      for(const {id} of structureData?.columns??[]){
        if(outer.has(id))conflicted.add(id);
        used.add(id);
      }
      for(const key of Object.keys(structureData?.cells??{}))used.add(key);
    }
    if(conflicted.size){
      topics??={...tree.topics};
      const pending=[{id:root.id,keys:new Map<Id,Id>()}];
      while(pending.length){
        const entry=pending.pop()!,topic=topics[entry.id],data=topic.structureData;
        let keys=entry.keys;
        if(data?.columns?.some(col=>conflicted.has(col.id))){
          keys=new Map(keys);
          const columns=data.columns.map(col=>{
            if(!conflicted.has(col.id))return col;
            let id=allocateId("column");while(used.has(id))id=allocateId("column");
            used.add(id);keys.set(col.id,id);
            return {...col,id};
          });
          topics[topic.id]={...topic,structureData:{...data,columns}};
        }
        if(data?.cells&&Object.keys(data.cells).some(key=>keys.has(key))){
          const row=topics[topic.id],cells=Object.fromEntries(Object.entries(data.cells).map(([key,value])=>[keys.get(key)??key,value]));
          topics[topic.id]={...row,structureData:{...row.structureData,cells}};
        }
        for(const child of topic.childIds)pending.push({id:child,keys});
      }
    }
  }
  return topics?{...tree,topics}:tree;
}
