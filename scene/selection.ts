import type {BoardDocument,Id} from "../core/document.ts";
import {layoutGroups,layoutMap} from "../features/mindmap-layout.ts";
import type {MindLayoutGroup} from "../features/mindmap-mixed.ts";
import {buildScene,projectGeometry} from "./board.ts";
import type {Scene} from "./board.ts";
import type {SceneProjection} from "./projector.ts";

/** Keep branch geometry in the axes of its original structure. Mixed layouts
 * use a proxy in the parent and a real root in the child, both with the same ID. */
function selectedGroup(scope:MindLayoutGroup,range:ReadonlySet<Id>):MindLayoutGroup[]{
  const {view}=scope,rows=scope.rows.filter(row=>range.has(row.topic.id));
  if(!rows.length)return [];
  if(rows.length===scope.rows.length)return [scope];
  const first=rows[0],table=scope.rows[0].treeTableLayout;
  if(table){
    // Cell labels share their row's top even when a cell wraps or the topic
    // has a nested structure. Don't copy text just because it lies in the crop.
    const tops=new Set(rows.map(row=>row.box.at.y));
    const labels=table.labels.filter(({header,box})=>header?!first.depth:tops.has(box.at.y));
    const top=first.depth?first.box.at.y-10*(view.scale??1):table.top;
    rows[0]={...first,treeTableLayout:{...table,labels,top,headerBottom:first.depth?top:table.headerBottom}};
  }else if(view.layout==="matrix"){
    // A partial grid has no header-to-cell branches. Preserve only the
    // internal trees below the cells and paint the selected boxes separately.
    const branches=rows.filter(row=>row.depth>=2);
    return branches.length?[{...scope,rows:branches}]:[];
  }else if(!first.depth&&(view.layout==="timeline"||view.layout==="fishbone")){
    if(!rows.some(row=>row.depth===1))rows.shift();
    else if(first.timelineAxis){
      const axis=first.timelineAxis,vertical=view.structureOptions?.timelineFlow==="vertical";
      const ranges=axis.ranges.filter(bar=>range.has(bar.topicId)),marks=new Set<number>();
      let end=axis.start;
      for(const {box,depth,timelineMark} of rows){
        if(timelineMark!==undefined){marks.add(timelineMark);end=Math.max(end,timelineMark);}
        else if(depth===1)end=Math.max(end,vertical?box.at.y+box.height/2:box.at.x+box.width/2);
      }
      for(const bar of ranges){marks.add(bar.end);end=Math.max(end,bar.end);}
      const ticks=axis.ticks.filter(tick=>marks.has(tick.x));
      const undated=axis.undated&&end>=axis.undated.start?{...axis.undated,end:end+18*(view.scale??1)}:undefined;
      rows[0]={...first,timelineAxis:{...axis,ranges,ticks,undated,end:Math.min(end,axis.end)}};
    }
  }
  return rows.length?[{...scope,rows}]:[];
}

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
    const scopes=layoutGroups(map,layout).flatMap(scope=>selectedGroup(scope,range));
    const topicLayouts=new Map([[group.id,rows]]),topicGroups=new Map([[group.id,scopes]]);
    return projectGeometry(doc,{objects:new Map(),topicLayouts,topicGroups},[group.id]);
  });
}
