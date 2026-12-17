import type {Id} from "../core/document.ts";
import type {Box,Point} from "../core/geometry.ts";
import type {MatrixCellRef,TopicRef} from "../features/mindmap.ts";
import type {MatrixLayout} from "../features/mindmap-matrix.ts";
import type {DrawGroup,Scene,SceneHit} from "./board.ts";
import {localPoint,topicPlacement} from "./topic-placement.ts";

export type MatrixTarget=({kind:"topic"}&TopicRef)|({kind:"cell"}&MatrixCellRef)|
  Readonly<{kind:"row";mapId:Id;rootId:Id;rowSlot:number;box:Box;fontSize:number;title:string}>;
type MatrixScope=Readonly<{rootId:Id;layout:MatrixLayout;offset:Point}>;
const matrices=new WeakMap<DrawGroup,readonly MatrixScope[]>();

export function registerMatrixPicks(group:DrawGroup,scopes:readonly MatrixScope[]){
  matrices.set(group,scopes);
}

function bandAt(edges:readonly number[],point:number):number|undefined{
  let start=0,end=edges.length-1;
  if(point<edges[start]||point>=edges[end])return;
  while(end-start>1){
    const middle=(start+end)>>>1;
    if(point<edges[middle])end=middle;else start=middle;
  }
  return start;
}

/** Cards retain their normal topic hit. The rest of a matrix cell can also open its editor. */
export function hitMatrix(scene:Scene,world:Point,front?:SceneHit):MatrixTarget|undefined{
  for(let i=scene.length-1;i>=0;i--){
    const group=scene[i],pose=topicPlacement(group);
    const scopes=matrices.get(pose?.local??group);
    if(group===front?.group){
      const id=front.topicId;
      if(!id||!scopes?.some(({layout})=>layout.emptyTopics.has(id)))return;
    }
    if(!scopes)continue;
    const point=pose?localPoint(world,pose.origin):world;
    for(let j=scopes.length-1;j>=0;j--){
      const {rootId,layout,offset}=scopes[j],{columns,rows,columnIds,editableColumns,rowSlots}=layout;
      const column=bandAt(columns,point.x-offset.x),row=bandAt(rows,point.y-offset.y);
      if(column===undefined||row===undefined)continue;
      const mapId=group.id,columnId=columnIds[column];
      if(row===0)return {kind:"topic",mapId,topicId:columnId};
      const rowSlot=rowSlots[row-1];
      if(column===0){
        const {title,fontSize}=layout.labels[row-1];
        const transform=pose?.origin.transform;
        const at={x:columns[0]+offset.x,y:rows[row]+offset.y};
        const local={at,width:columns[1]-columns[0],height:rows[row+1]-rows[row],rotation:0};
        const box=transform?transform.box(local):{...local,at:{x:at.x+(pose?.origin.x??0),y:at.y+(pose?.origin.y??0)}};
        return {kind:"row",mapId,rootId,rowSlot,box,fontSize:fontSize*(transform?.scale??1),title};
      }
      if(editableColumns.has(columnId))return {kind:"cell",mapId,rootId,columnId,rowSlot};
      return;
    }
  }
}
