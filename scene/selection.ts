import type {BoardDocument,Id} from "../core/document.ts";
import {layoutMap} from "../features/mindmap-layout.ts";
import {buildScene,projectGeometry} from "./board.ts";
import type {Scene} from "./board.ts";
import type {SceneProjection} from "./projector.ts";

/** Preserve stacking, connector endpoints and label placement from the visible board.
 * Project partial topic ranges separately so omitted topics cannot move bound wires. */
export function selectionScene(doc:BoardDocument,selected:readonly Id[],hidden:ReadonlySet<Id>,
  topics:ReadonlyMap<Id,ReadonlySet<Id>>,projection?:SceneProjection):Scene{
  const ids=new Set(selected);
  function groups(){
    if(projection)return [...ids].flatMap(id=>hidden.has(id)?[]:projection.group(id)??[])
      .sort((a,b)=>projection.paintOrder(a.id)-projection.paintOrder(b.id));
    const visible=hidden.size?{...doc,order:doc.order.filter(id=>!hidden.has(id))}:doc;
    return buildScene(visible,undefined,visible.order.filter(id=>ids.has(id)));
  }
  const scene=groups();
  return scene.flatMap(group=>{
    const map=doc.objects[group.id],range=topics.get(group.id);
    if(map.kind!=="mindmap"||!range)return group.items.length?[group]:[];
    const layout=layoutMap(map),rows=layout.filter(row=>range.has(row.topic.id));
    if(!rows.length)return [];
    if(rows.length===layout.length)return [group];
    // Keep each box at its original position. Full-map axes and column headings
    // would otherwise extend a small selection to the bounds of the entire map.
    const partial=rows.map(({matrixLayout,treeTableLayout,timelineAxis,...row})=>row);
    const topicLayouts=new Map([[group.id,partial]]);
    return projectGeometry(doc,{objects:new Map(),topicLayouts},[group.id]);
  });
}
