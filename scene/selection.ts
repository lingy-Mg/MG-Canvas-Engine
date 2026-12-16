import type {BoardDocument,Id} from "../core/document.ts";
import {layoutMap} from "../features/mindmap-layout.ts";
import {buildScene,projectGeometry} from "./board.ts";
import type {Scene} from "./board.ts";

/** Preserve stacking, connector endpoints and label placement from the visible board.
 * Project partial topic ranges separately so omitted topics cannot move bound wires. */
export function selectionScene(doc:BoardDocument,selected:readonly Id[],hidden:ReadonlySet<Id>,
  topics:ReadonlyMap<Id,ReadonlySet<Id>>):Scene{
  const ids=new Set(selected);
  const visible=hidden.size?{...doc,order:doc.order.filter(id=>!hidden.has(id))}:doc;
  const scene=buildScene(visible,undefined,visible.order.filter(id=>ids.has(id)));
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
