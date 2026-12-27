import type {Id,MindMap} from "../core/document.ts";
import type {Box,Point} from "../core/geometry.ts";
import {layoutIndex,layoutMap,topicWorldBox} from "../features/mindmap-layout.ts";
import type {TreeTableLayout} from "../features/mindmap-tree-table.ts";
import type {DrawGroup,Scene,SceneHit} from "./board.ts";
import {localPoint,topicPlacement} from "./topic-placement.ts";

export type TreeTableTarget=Readonly<{mapId:Id;rootId:Id;topicId:Id;columnId:Id;header:boolean;box:Box;fontSize:number}>;
export type TreeTableRef=Pick<TreeTableTarget,"mapId"|"rootId"|"topicId"|"columnId"|"header">;
type Scope=Readonly<{rootId:Id;layout:TreeTableLayout;offset:Point}>;
const tables=new WeakMap<DrawGroup,readonly Scope[]>();
export function registerTreeTablePicks(group:DrawGroup,scopes:readonly Scope[]){
  tables.set(group,scopes);
}

/** Row zero is the heading. Body boundaries coincide with the painted rules,
 * including the gap above a short topic in a row with multiline data. */
function target(mapId:Id,{layout,rootId,offset}:Scope,row:number,col:number,transform:(b:Box)=>Box,scale:number):TreeTableTarget{
  const {edges,rowEdges,topicIds,columnIds,top,fontSize}=layout;
  const y=row?rowEdges[row-1]:top;
  const box=transform({at:{x:offset.x+edges[col],y:offset.y+y},width:edges[col+1]-edges[col],height:rowEdges[row]-y,rotation:0});
  return {mapId,rootId,topicId:row?topicIds[row-1]:rootId,columnId:columnIds[col],header:!row,box,fontSize:fontSize*scale};
}

export function hitTreeTable(scene:Scene,world:Point,front?:SceneHit):TreeTableTarget|undefined{
  for(let i=scene.length-1;i>=0;i--){
    const group=scene[i],pose=topicPlacement(group),scopes=tables.get(pose?.local??group);
    if(scopes){
      const p=pose?localPoint(world,pose.origin):world;
      for(let j=scopes.length-1;j>=0;j--){
        const scope=scopes[j],{offset,layout:{edges,rowEdges,top}}=scope;
        const x=p.x-offset.x,y=p.y-offset.y;
        if(x<edges[0]||x>=edges.at(-1)!||y<top||y>=rowEdges.at(-1)!)continue;
        const col=edges.findIndex(edge=>x<edge)-1;
        let start=0,end=rowEdges.length-1;
        while(start<end){
          const mid=(start+end)>>>1;
          if(y<rowEdges[mid])end=mid;else start=mid+1;
        }
        const origin=pose?.origin;
        const transform=origin?.transform?.box??((box:Box)=>origin?{...box,at:{x:origin.x+box.at.x,y:origin.y+box.at.y}}:box);
        return target(group.id,scope,start,col,transform,origin?.transform?.scale??1);
      }
    }
    if(front?.group===group)return;
  }
}

/** Resolve by stable IDs after the previous edit has reflowed the table.
 * Hidden rows are absent from this scope, so Tab skips folded subtrees. */
export function treeTableTarget(map:MindMap,cell:TreeTableRef,step=0):TreeTableTarget|undefined{
  const {mapId,rootId,columnId,topicId,header}=cell;
  if(map.id!==mapId||!Number.isInteger(step))return;
  const root=layoutIndex(layoutMap(map)).get(rootId),layout=root?.treeTableLayout;
  if(!layout)return;
  const {topicIds,columnIds}=layout,col=columnIds.indexOf(columnId),row=header?0:topicIds.indexOf(topicId)+1;
  if(col<0||!header&&!row||header&&topicId!==rootId)return;
  const index=row*columnIds.length+col+step;
  if(index<0||index>=(topicIds.length+1)*columnIds.length)return;
  return target(mapId,{rootId,layout,offset:root.scopeOffset??{x:0,y:0}},
    Math.floor(index/columnIds.length),index%columnIds.length,box=>topicWorldBox(map,box),map.boardTransform?.scale??1);
}
