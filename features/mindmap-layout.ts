import {MAX_TOPIC_LENGTH} from "./plain-text.ts";
import {estimatedTextWidth,graphemePrefix,normalizeBreaks,textRows} from "./text-layout.ts";
import {inkWidth,nodeFont,topicMeasureContext} from "../platform/text-metrics.ts";
import {isDirectionalMindLayout} from "../core/document.ts";
import type { DirectionalMindLayout,Id,MindMap,Topic } from "../core/document.ts";
import type { Box,Point } from "../core/geometry.ts";
import {completedTopicIds} from "./mindmap-completion.ts";
import {structuredLayout} from "./mindmap-structures.ts";
import type {MatrixAddress,MatrixLayout} from "./mindmap-matrix.ts";
import {TIMELINE_DATE_HEIGHT} from "./mindmap-timeline.ts";
import type {TimelineAxis} from "./mindmap-timeline.ts";
import type {TreeTableLayout} from "./mindmap-tree-table.ts";
import {branchStructureView,mixedLayout,mixedLayoutGroups} from "./mindmap-mixed.ts";
import type {MeasureTopic,MindLayoutGroup} from "./mindmap-mixed.ts";

export type LocalTopic=Readonly<{topic:Topic;box:Box;depth:number;branch:number;side:"left"|"right";parent?:Id;
  lines:readonly string[];fontSize:number;checkLabelWidth?:number;gridRow?:number;gridRail?:number;
  matrixAddress?:MatrixAddress;matrixLayout?:MatrixLayout;treeTableLayout?:TreeTableLayout;
  timelineRail?:number;timelineMark?:number;timelineAxis?:TimelineAxis;timelineDateHeight?:number;
  scopeRoot?:Id;scopeLayout?:MindMap["layout"];scopeOffset?:Point;
  outerSide?:"left"|"right";outerDepth?:number;outerMatrixAddress?:MatrixAddress}>;
export type TopicSize=Readonly<{width:number;height:number;lines:readonly string[];fontSize:number;checkLabelWidth?:number;
  timelineDateHeight?:number;branchCenterY?:number}>;
const layouts=new WeakMap<MindMap["topics"],{context?:CanvasRenderingContext2D;entries:Map<string,readonly LocalTopic[]>}>();
const MAX_LAYOUT_VARIANTS=4;
// Immutable topics survive sibling style edits. Reflow the visible tree, but measure only changed topics.
const measurements=new WeakMap<Topic,{context?:CanvasRenderingContext2D;tiers:TopicSize[]}>();
export const DEFAULT_TOPIC_GAP=17;
export const TOPIC_CHECK_SPACE=16;
const tiers=[
  {fontSize:18,weight:800,minWidth:126,minHeight:48,padX:12,padY:8,gap:1},
  {fontSize:15,weight:700,minWidth:84,minHeight:40,padX:10,padY:7,gap:1},
  {fontSize:13,weight:600,minWidth:74,minHeight:34,padX:8,padY:6,gap:.8},
  {fontSize:12,weight:500,minWidth:60,minHeight:27,padX:6,padY:5,gap:.65},
] as const;
const columnStep=[0,199,188];
export const topicTier=(depth:number)=>tiers[Math.min(depth,tiers.length-1)];
export const topicTextAlign=(topic:Topic)=>topic.appearance?.align??"center";
export function topicHorizontalPadding(width:number,depth:number,completed:boolean,scale=1):number{
  const {padX,fontSize}=topicTier(depth);
  // Keep room for a full-width character even at the minimum fixed topic width.
  return completed?Math.min(padX*scale,Math.max(0,(width-(TOPIC_CHECK_SPACE+fontSize)*scale)/2)):padX*scale;
}
const point=(x:number,y:number):Point=>({x,y});
const box=(at:Point,width:number,height:number):Box=>({at,width,height,rotation:0});
export function topicSidePort(box:Box,left:boolean,underlined=false):Point{
  return point(box.at.x+(left?0:box.width),box.at.y+box.height*(underlined?1:.5));
}
export function topicUnderlined(layout:MindMap["layout"],depth:number):boolean{
  return depth>=3&&isDirectionalMindLayout(layout);
}
export function topicCornerRadius(map:MindMap,row:LocalTopic):number{
  return map.skin==="square"?2:map.skin==="capsule"?row.box.height/2:(row.depth===0?12:8)*(map.scale??1);
}
export function topicWorldBox(map:MindMap,box:Box):Box{
  return {...box,at:point(box.at.x+map.origin.x,box.at.y+map.origin.y)};
}
function size(topic:Topic,depth:number,completed:boolean,context?:CanvasRenderingContext2D):TopicSize{
  const role=Math.min(depth,tiers.length-1),tier=tiers[role];
  let cached=measurements.get(topic);
  if(!cached||cached.context!==context){cached={context,tiers:[]};measurements.set(topic,cached);}
  const key=role*2+Number(completed),previous=cached.tiers[key];if(previous)return previous;
  const {fontSize,weight,minWidth,minHeight,padX,padY}=tier;
  const original=normalizeBreaks(topic.text||"未命名"),text=graphemePrefix(original,MAX_TOPIC_LENGTH);
  const display=text.length<original.length?text+"…":text;
  if(context)context.font=nodeFont(fontSize,weight);
  const measure=context?(s:string)=>inkWidth(context.measureText(s)):undefined;
  let width=topic.appearance?.width;
  const check=completed?TOPIC_CHECK_SPACE:0;
  const lines=width===undefined?display.split("\n"):
    textRows(display,width-2*topicHorizontalPadding(width,depth,completed)-check,fontSize,{measure});
  const longest=width===undefined||completed?Math.max(...lines.map(row=>measure?measure(row):estimatedTextWidth(row,fontSize))):0;
  width??=Math.max(minWidth,Math.ceil(longest)+2*padX+2+check);
  const height=Math.max(minHeight,Math.ceil(lines.length*fontSize*1.35)+2*padY);
  return cached.tiers[key]={width,height,lines,fontSize,...(completed?{checkLabelWidth:longest}:{})};
}
export function layoutMap(map:MindMap):readonly LocalTopic[]{
  const scale=map.scale??1,spacing=map.spacing??DEFAULT_TOPIC_GAP;
  const direction=map.layout==="fishbone"?map.fishboneDirection??"left":"";
  const key=[map.rootId,map.layout,scale,spacing,direction,JSON.stringify(map.structureOptions??{})].join("/");
  const context=topicMeasureContext();
  let cached=layouts.get(map.topics);
  if(!cached||cached.context!==context){cached={context,entries:new Map()};layouts.set(map.topics,cached);}
  const cache=cached.entries,previous=cache.get(key);
  if(previous){
    cache.delete(key);cache.set(key,previous);
    return previous;
  }
  const completed=completedTopicIds(map);
  function measure(topic:Topic,depth:number,layout:MindMap["layout"]):TopicSize{
    const base=size(topic,depth,completed.has(topic.id),context),dated=layout==="timeline"&&topic.date!==undefined;
    const display=layout==="matrix"&&depth===2&&topic.text===""?{...base,lines:[""]}:base;
    const scaled=scale===1?display:{...display,width:base.width*scale,height:base.height*scale,fontSize:base.fontSize*scale};
    return dated?{...scaled,width:Math.max(scaled.width,78*scale),height:scaled.height+TIMELINE_DATE_HEIGHT*scale,
      timelineDateHeight:TIMELINE_DATE_HEIGHT*scale}:scaled;
  }
  function place(view:MindMap,proxySize?:(topic:Topic)=>TopicSize|undefined){
    const measureTopic:MeasureTopic=(topic,depth)=>proxySize?.(topic)??measure(topic,depth,view.layout);
    return isDirectionalMindLayout(view.layout)?directionalLayout(view,view.layout,measureTopic,scale,spacing):
      structuredLayout(view,view.layout,measureTopic,scale,spacing,map);
  }
  const hasBranches=Object.values(map.topics).some(topic=>topic.id!==map.rootId&&topic.branchStructure);
  const output=hasBranches?mixedLayout(map,place):place(map);
  cache.set(key,output);
  if(cache.size>MAX_LAYOUT_VARIANTS)cache.delete(cache.keys().next().value!);
  return output;
}

export function layoutGroups(map:MindMap,rows:readonly LocalTopic[]):readonly MindLayoutGroup[]{
  return mixedLayoutGroups(rows)??[{view:map,rows,offset:{x:0,y:0}}];
}

function directionalLayout(map:MindMap,layout:DirectionalMindLayout,measure:(topic:Topic,depth:number)=>TopicSize,scale:number,spacing:number){
  const levelGap=(depth:number)=>spacing*scale*topicTier(depth).gap;
  const root=map.topics[map.rootId], dimensions=new Map<Id,TopicSize>(), height=new Map<Id,number>();
  const hasSubtree=(id:Id)=>{
    const topic=map.topics[id];
    // A nested layout arrives as a single measured box with a branch center.
    return !topic.collapsed&&(topic.childIds.length>0||dimensions.get(id)!.branchCenterY!==undefined);
  };
  const stackGap=(above:Id,below:Id,depth:number)=>levelGap(depth)*(hasSubtree(above)&&hasSubtree(below)?2:.55);
  function stackHeight(ids:readonly Id[],depth:number){
    let span=0;
    for(let i=0;i<ids.length;i++){
      if(i>0)span+=stackGap(ids[i-1],ids[i],depth);
      span+=height.get(ids[i])!;
    }
    return span;
  }
  type Side="left"|"right";
  const widths:Record<Side,number[]>={left:[],right:[]};
  const pending:Array<[Topic,number,Side,boolean]>=[[root,0,"right",false]];
  while(pending.length){
    const [topic,depth,side,exit]=pending.pop()!,kids=topic.collapsed?[]:topic.childIds;
    if(!exit){
      const d=measure(topic,depth);
      dimensions.set(topic.id,d);
      if(depth<columnStep.length)widths[side][depth]=Math.max(widths[side][depth]??0,d.width);
      if(!depth)widths.left[0]=d.width;
      pending.push([topic,depth,side,true]);
      kids.forEach((id,i)=>{
        const child=map.topics[id];
        const childSide=depth?side:layout==="balanced"?(child.side??(i%2?"left":"right")):layout;
        pending.push([child,depth+1,childSide,false]);
      });
    }else if(depth){
      height.set(topic.id,Math.max(stackHeight(kids,depth+1),dimensions.get(topic.id)!.height));
    }
  }
  const rootSize=dimensions.get(root.id)!;
  const output:LocalTopic[]=[{topic:root,box:box(point(-rootSize.width/2,-rootSize.height/2),rootSize.width,rootSize.height),
    depth:0,branch:-1,side:"right",lines:rootSize.lines,fontSize:rootSize.fontSize,checkLabelWidth:rootSize.checkLabelWidth}];
  if(!root.collapsed){
    const columns:Record<Side,number[]>={left:[0],right:[0]};
    for(const side of ["left","right"] as const)for(let depth=1;depth<widths[side].length;depth++){
      const clearance=(widths[side][depth-1]+widths[side][depth])/2+32*scale;
      columns[side][depth]=columns[side][depth-1]+Math.max(columnStep[depth]*scale,clearance)+levelGap(depth);
    }
    const sides:{left:Id[];right:Id[]}={left:[],right:[]};
    const branchIndex=new Map<Id,number>();
    root.childIds.forEach((id,i)=>{
      branchIndex.set(id,i);
      const side=layout==="balanced"?(map.topics[id].side??(i%2?"left":"right")):layout;sides[side].push(id);
    });
    const rows:Array<{id:Id;depth:number;branch:number;y:number;side:"left"|"right";parent:Id;parentEdge:number}>=[];
    const enqueue=(ids:readonly Id[],depth:number,mid:number,side:"left"|"right",parent:Id,parentEdge:number,branch?:number)=>{
      let top=mid-stackHeight(ids,depth)/2;
      for(let i=0;i<ids.length;i++){
        const id=ids[i],h=height.get(id)!;
        if(i>0)top+=stackGap(ids[i-1],id,depth);
        rows.push({id,depth,branch:branch??branchIndex.get(id)!,y:top+h/2,side,parent,parentEdge});
        top+=h;
      }
    };
    enqueue(sides.left,1,0,"left",root.id,-rootSize.width/2);enqueue(sides.right,1,0,"right",root.id,rootSize.width/2);
    for(let i=0;i<rows.length;i++){
      const r=rows[i],topic=map.topics[r.id],d=dimensions.get(r.id)!;
      const sign=r.side==="left"?-1:1;
      // Underlined descendants share an inward edge relative to their own parent, even when labels have different widths.
      const x=r.depth<columnStep.length?sign*columns[r.side][r.depth]:r.parentEdge+sign*(30*scale+levelGap(r.depth)+d.width/2);
      output.push({topic,box:box(point(x-d.width/2,r.y-d.height/2),d.width,d.height),depth:r.depth,branch:r.branch,side:r.side,parent:r.parent,
        lines:d.lines,fontSize:d.fontSize,checkLabelWidth:d.checkLabelWidth});
      if(!topic.collapsed)enqueue(topic.childIds,r.depth+1,r.y,r.side,topic.id,x+sign*d.width/2,r.branch);
    }
  }
  return output;
}
export function topicBoxes(map:MindMap):readonly (LocalTopic&{box:Box})[]{
  return layoutMap(map).map(t=>({...t,box:topicWorldBox(map,t.box)}));
}
const parentsByTopics=new WeakMap<MindMap["topics"],ReadonlyMap<Id,Id>>();
export function parentIndex(map:MindMap):ReadonlyMap<Id,Id>{
  const cached=parentsByTopics.get(map.topics);if(cached)return cached;
  const result=new Map<Id,Id>();
  for(const topic of Object.values(map.topics))for(const id of topic.childIds)result.set(id,topic.id);
  parentsByTopics.set(map.topics,result);return result;
}
export function inheritTopicParents(before:MindMap["topics"],next:MindMap["topics"]):void{
  const parents=parentsByTopics.get(before);
  if(parents)parentsByTopics.set(next,parents);
}
export function topicStructureView(map:MindMap,id:Id):MindMap{
  const parents=parentIndex(map);
  for(let topic=map.topics[id];topic&&topic.id!==map.rootId;topic=map.topics[parents.get(topic.id)??""]){
    if(topic.branchStructure)return branchStructureView(map,topic);
  }
  return map;
}
const topicIndexes=new WeakMap<readonly LocalTopic[],ReadonlyMap<Id,LocalTopic>>();
export function layoutIndex(rows:readonly LocalTopic[]):ReadonlyMap<Id,LocalTopic>{
  let index=topicIndexes.get(rows);
  if(!index){index=new Map(rows.map(row=>[row.topic.id,row]));topicIndexes.set(rows,index);}
  return index;
}
export function topicBox(map:MindMap,id:Id,rows=layoutMap(map)):LocalTopic|undefined{
  const row=layoutIndex(rows).get(id);
  if(row)return {...row,box:topicWorldBox(map,row.box)};
}
export function topicTableSource(rows:readonly LocalTopic[],row:LocalTopic):LocalTopic|undefined{
  const root=row.scopeRoot?layoutIndex(rows).get(row.scopeRoot):rows[0];
  if(root?.treeTableLayout)return root;
}
export function topicAt(map:MindMap,point:Point,margin=0,locals=layoutMap(map)):{topicId:Id;box:Box;columnId?:Id}|undefined{
  const x=point.x-map.origin.x,y=point.y-map.origin.y;
  for(let i=locals.length-1;i>=0;i--){
    const row=locals[i],{topic,box}=row;
    if(y>=box.at.y-margin&&y<=box.at.y+box.height+margin){
      if(x>=box.at.x-margin&&x<=box.at.x+box.width+margin)return {topicId:topic.id,box:topicWorldBox(map,box)};
      const root=topicTableSource(locals,row),table=root?.treeTableLayout,localX=x-(root?.scopeOffset?.x??0);
      const column=table?.columnIds.find((_,i)=>localX>=table.edges[i]&&localX<table.edges[i+1]);
      if(column)return {topicId:topic.id,box:topicWorldBox(map,box),columnId:column};
    }
  }
}
