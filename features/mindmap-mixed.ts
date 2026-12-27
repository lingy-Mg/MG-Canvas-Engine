import type {Id,MindMap,Topic} from "../core/document.ts";
import type {Box,Point,Rect} from "../core/geometry.ts";
import {halfGridGap} from "../core/grid-metrics.ts";
import type {LocalTopic,TopicSize} from "./mindmap-layout.ts";
import {structureAxes,treeTableStep} from "./mindmap-structures.ts";

export type MeasureTopic=(topic:Topic,depth:number)=>TopicSize;
type Edge="north"|"east"|"south"|"west";
export type BranchAttachment=Readonly<{frame:Box;root:Box;entry:Edge}>;
export type MindLayoutGroup=Readonly<{view:MindMap;rows:readonly LocalTopic[];offset:Point;attachments?:ReadonlyMap<Id,BranchAttachment>}>;
type Scope={view:MindMap;topics:Record<Id,Topic>;children:Map<Id,Scope>;parent?:Scope;
  rows:readonly LocalTopic[];envelope:Rect;offset:Point;outer?:LocalTopic;attachments:Map<Id,BranchAttachment>};
const zero={x:0,y:0};
const storedGroups=new WeakMap<readonly LocalTopic[],readonly MindLayoutGroup[]>();
export const mixedLayoutGroups=(rows:readonly LocalTopic[])=>storedGroups.get(rows);

export function branchStructureView(map:MindMap,topic:Topic):MindMap{
  const structure=topic.branchStructure;
  if(!structure)return map;
  const structureOptions=structure.options,fishboneDirection=structureOptions?.fishboneDirection;
  return {...map,rootId:topic.id,layout:structure.layout,branchColors:undefined,structureOptions,fishboneDirection};
}

function openingSide(view:MindMap):Edge{
  const axes=structureAxes(view);
  if(axes==="reverse-x"||view.layout==="left"||view.layout==="fishbone"&&view.fishboneDirection!=="right")return "east";
  if(axes==="reverse-y")return "south";
  if(axes==="vertical"||view.layout==="org"||view.layout==="grid"||view.layout==="balanced")return "north";
  return "west";
}

function envelope(view:MindMap,rows:readonly LocalTopic[],margin:number):Rect{
  const root=rows[0],scale=view.scale??1;
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,depth=0;
  const include=(left:number,top:number,right:number,bottom:number)=>{
    minX=Math.min(minX,left);minY=Math.min(minY,top);maxX=Math.max(maxX,right);maxY=Math.max(maxY,bottom);
  };
  for(const {box,depth:level,gridRail} of rows){
    include(box.at.x,box.at.y,box.at.x+box.width,box.at.y+box.height);depth=Math.max(depth,level);
    if(gridRail!==undefined)minX=Math.min(minX,box.at.x+box.width/2+gridRail);
  }
  if(view.layout==="tree-table"){
    const attached=root.treeTableLayout;
    const span=treeTableStep(scale,view.spacing??17)*(depth+1)+10*scale;
    include(minX-span,attached?.top??minY-10*scale,attached?.edges.at(-1)??maxX+10*scale,maxY+10*scale);
  }
  if(root.matrixLayout){
    const {columns,rows}=root.matrixLayout;
    include(columns[0],rows[0],columns.at(-1)!,rows.at(-1)!);
  }
  if(view.layout==="timeline"){
    const edge=root.timelineAxis?Math.max(root.timelineAxis.end+42*scale,root.timelineAxis.undated?.end??0):0;
    if(structureAxes(view)==="vertical")include(minX,minY,Math.max(maxX,88*scale),Math.max(maxY+28*scale,edge));
    else include(minX,minY,Math.max(maxX+28*scale,edge),Math.max(maxY,24*scale));
  }
  return {min:{x:minX-margin,y:minY-margin},max:{x:maxX+margin,y:maxY+margin}};
}

const translated=(box:Box,offset:Point):Box=>({...box,at:{x:box.at.x+offset.x,y:box.at.y+offset.y}});

/** Each nested structure reserves space in the parent before either set of branches is painted. */
export function mixedLayout(map:MindMap,place:(view:MindMap,proxySize:(topic:Topic)=>TopicSize|undefined,outerTimeline:boolean)=>readonly LocalTopic[]){
  function make(view:MindMap,parent?:Scope):Scope{
    const topics:Record<Id,Topic>=Object.create(null);
    return {view:{...view,topics},topics,children:new Map(),parent,rows:[],envelope:{min:zero,max:zero},offset:zero,attachments:new Map()};
  }
  const root=make(map),scopes=[root],pending=[{id:map.rootId,scope:root}];
  while(pending.length){
    const {id,scope}=pending.pop()!,topic=map.topics[id];
    let owner=scope;
    const ownTable=topic.branchStructure?.layout==="tree-table"&&topic.structureData?.columns?.length;
    if(id!==map.rootId&&topic.branchStructure&&(ownTable||!topic.collapsed&&topic.childIds.length)){
      owner=make(branchStructureView(map,topic),scope);
      scope.children.set(id,owner);scopes.push(owner);
      scope.topics[id]={...topic,childIds:[]};
    }
    owner.topics[id]=topic;
    if(!topic.collapsed)for(let i=topic.childIds.length-1;i>=0;i--)pending.push({id:topic.childIds[i],scope:owner});
  }
  if(scopes.length===1)return place(map,()=>undefined,false);
  for(let i=scopes.length-1;i>=0;i--){
    const scope=scopes[i];
    scope.rows=place(scope.view,topic=>{
      const child=scope.children.get(topic.id);
      if(!child)return;
      const {min,max}=child.envelope,row=child.rows[0];
      return {width:max.x-min.x,height:max.y-min.y,lines:row.lines,fontSize:row.fontSize,branchWidth:row.box.width,
        branchCenterX:row.box.at.x+row.box.width/2-min.x,branchCenterY:row.box.at.y+row.box.height/2-min.y};
    },scope.parent?.view.layout==="timeline");
    scope.envelope=envelope(scope.view,scope.rows,halfGridGap(18*(map.scale??1)));
  }
  for(const scope of scopes)for(const row of scope.rows){
    const child=scope.children.get(row.topic.id);
    if(!child)continue;
    const offset={x:row.box.at.x-child.envelope.min.x,y:row.box.at.y-child.envelope.min.y};
    child.offset={x:scope.offset.x+offset.x,y:scope.offset.y+offset.y};
    child.outer=row;
    scope.attachments.set(row.topic.id,{frame:row.box,root:translated(child.rows[0].box,offset),entry:openingSide(child.view)});
  }
  const rows:LocalTopic[]=[],walk=[{scope:root,index:0}];
  while(walk.length){
    const cursor=walk.at(-1)!,{scope}=cursor,row=scope.rows[cursor.index++];
    if(!row){walk.pop();continue;}
    const child=scope.children.get(row.topic.id);
    if(child){walk.push({scope:child,index:0});continue;}
    const outer=row.depth===0?scope.outer:undefined;
    rows.push({...row,box:translated(row.box,scope.offset),scopeRoot:scope.view.rootId,scopeLayout:scope.view.layout,
      scopeOffset:scope.offset,...(outer?{parent:outer.parent,gridRow:outer.gridRow,outerSide:outer.side,
        outerDepth:outer.depth,outerBranch:outer.branch,outerMatrixAddress:outer.matrixAddress}:{})});
  }
  storedGroups.set(rows,scopes);
  return rows;
}
