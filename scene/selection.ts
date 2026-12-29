import type {BoardDocument,Id} from "../core/document.ts";
import {layoutGroups,layoutMap,type LocalTopic} from "../features/mindmap-layout.ts";
import type {BranchDrag,BranchSource} from "../features/mindmap-input.ts";
import {similarity} from "../core/similarity.ts";
import {placeTopics} from "./topic-placement.ts";
import {withWireframeContents} from "../features/wireframe-content.ts";
import type {MindLayoutGroup} from "../features/mindmap-mixed.ts";
import {buildScene,projectGeometry,projectMindMap} from "./board.ts";
import type {DrawGroup,Scene} from "./board.ts";
import type {SceneProjection} from "./projector.ts";

/** Keep branch geometry in the axes of its original structure. Mixed layouts
 * use a proxy in the parent and a real root in the child, both with the same ID. */
function selectedGroup(scope:MindLayoutGroup,range:ReadonlySet<Id>):MindLayoutGroup[]{
  const {view}=scope,rows=scope.rows.filter(row=>range.has(row.topic.id));
  if(!rows.length)return [];
  if(rows.length===scope.rows.length)return [scope];
  const first=rows[0];
  if(!first.depth&&(view.layout==="timeline"||view.layout==="fishbone")){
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

// Build both layers once per gesture. Neither replaces the scene used for hit tests or exports.
const dragLayers=new WeakMap<BranchSource,{base?:DrawGroup;branch?:DrawGroup}>();
export function branchDragLayers({source,offset}:BranchDrag){
  const {map,rows,ids}=source;
  let layers=dragLayers.get(source);
  if(!layers){
    const scopes=layoutGroups(map,rows);
    const dim=(row:LocalTopic)=>ids.has(row.topic.id)?{...row,alpha:.24}:row;
    const muted=rows.map(dim);
    const base=projectMindMap(map,muted,scopes.map(scope=>({...scope,rows:scope.rows===rows?muted:scope.rows.map(dim)})));
    const local={...map,origin:{x:0,y:0},boardTransform:undefined,summaries:undefined};
    const branch=projectMindMap(local,rows.filter(row=>ids.has(row.topic.id)),scopes.flatMap(scope=>selectedGroup(scope,ids)));
    dragLayers.set(source,layers={base,branch});
  }
  const pose=map.boardTransform??{rotation:0,scale:1};
  const origin=similarity(map.origin,pose.rotation,pose.scale).point(offset);
  return {base:layers.base,branch:layers.branch&&placeTopics(layers.branch,origin,pose)};
}

/** Preserve stacking, connector endpoints and label placement from the visible board.
 * Project partial topic ranges separately so omitted topics cannot move bound wires. */
export function selectionScene(doc:BoardDocument,selected:readonly Id[],hidden:ReadonlySet<Id>,
  topics:ReadonlyMap<Id,ReadonlySet<Id>>,projection?:SceneProjection):Scene{
  const ids=new Set(withWireframeContents(doc,selected,hidden));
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
