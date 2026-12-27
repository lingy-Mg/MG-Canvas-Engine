import {isDirectionalMindLayout} from "../core/document.ts";
import type {Id,MindMap} from "../core/document.ts";
import type {Box,Point} from "../core/geometry.ts";
import {mapSegment} from "../core/path-geometry.ts";
import type {PathSegment} from "../core/path-geometry.ts";
import {DEFAULT_TOPIC_GAP,layoutIndex,topicCornerRadius,topicSidePort,topicUnderlined} from "../features/mindmap-layout.ts";
import type {LocalTopic} from "../features/mindmap-layout.ts";
import {matrixIndent} from "../features/mindmap-matrix.ts";
import type {MatrixLayout} from "../features/mindmap-matrix.ts";
import {fishboneRun,gridLevelGap,logicLevelGap,orgLevelGap,structureAxes,structureBox,structurePoint,treeIndent,treeTableStep} from "../features/mindmap-structures.ts";
import {TIMELINE_LANE,timelineSide} from "../features/mindmap-timeline.ts";
import type {TimelineAxis} from "../features/mindmap-timeline.ts";
import type {BranchAttachment} from "../features/mindmap-mixed.ts";

export type UnderlineJunction=Readonly<{start?:number;end:number}>;
type BranchTopic=LocalTopic&{alpha?:number;retiring?:MindMap};
type BranchLine=Readonly<{points:readonly Point[];segments?:readonly PathSegment[];curved:boolean;width:number;junction?:UnderlineJunction}>;
type PaintedBranch=BranchLine&Readonly<{map:MindMap;branch:number;alpha?:number;rule?:true;target?:Id;timelineRail?:true;timelinePoint?:Id}>;
export const mindBranchWidth=(map:MindMap)=>1.8*(map.scale??1);
const point=(x:number,y:number):Point=>({x,y});
const centerX=(b:Box)=>b.at.x+b.width/2;
const centerY=(b:Box)=>b.at.y+b.height/2;
const edgeY=(b:Box,bottom:boolean)=>b.at.y+(bottom?b.height:0);

type BranchPosition=Pick<LocalTopic,"depth"|"side"|"branch"|"timelineSide"|"parent">;
const timelineLane=(map:MindMap,node:BranchPosition)=>node.timelineSide??timelineSide(map.structureOptions?.timelineFlow,node.branch);

export function mindBranchOrigin(map:MindMap,parent:Box,node:BranchPosition):Point{
  const axes=structureAxes(map);
  if(axes==="normal")return canonicalBranchOrigin(map,parent,node);
  return structurePoint(canonicalBranchOrigin(map,structureBox(parent,axes),{...node,side:"right"}),axes);
}

function canonicalBranchOrigin(map:MindMap,parent:Box,node:BranchPosition):Point{
  if(map.layout==="tree"||map.layout==="matrix"){
    const indent=map.layout==="matrix"?matrixIndent:treeIndent;
    const inset=Math.min(parent.width/2,indent(map.scale??1,map.spacing??DEFAULT_TOPIC_GAP)/2);
    // A trunk starting near the corner of a capsule must reach its outline.
    const topic=node.parent?map.topics[node.parent]:undefined,style=topic?.appearance;
    const rounded=map.layout==="tree"&&(node.depth<=3||style?.stroke||style?.fill);
    const radius=rounded?Math.min(parent.width/2,parent.height/2,topicCornerRadius(map,{box:parent,depth:node.depth-1,topic})):0;
    const cut=inset<radius?radius-Math.sqrt(inset*(2*radius-inset)):0;
    return point(parent.at.x+inset,edgeY(parent,true)-cut);
  }
  if(map.layout==="fishbone"&&node.depth===2)return topicSidePort(parent,node.side==="right");
  if(map.layout==="timeline"&&node.depth>1){
    return point(centerX(parent),edgeY(parent,timelineLane(map,node)>0));
  }
  if(map.layout==="org"||map.layout==="grid")return point(centerX(parent),parent.at.y+parent.height);
  if(map.layout==="tree-table")return topicSidePort(parent,true);
  return topicSidePort(parent,node.side==="left",topicUnderlined(map.layout,node.depth-1,node.parent?map.topics[node.parent]:undefined));
}

function fishboneJoin(map:MindMap,root:Box,node:Box):number{
  const run=fishboneRun(Math.abs(centerY(node)-centerY(root)));
  return map.fishboneDirection==="right"?Math.max(root.at.x+root.width,node.at.x-run):
    Math.min(root.at.x,node.at.x+node.width+run);
}

function fishboneBranch(map:MindMap,root:Box,parent:Box,node:LocalTopic):BranchLine{
  const right=node.side==="right",b=topicSidePort(node.box,right),width=mindBranchWidth(map),y=centerY(root);
  if(node.depth===1)return {points:[point(fishboneJoin(map,root,node.box),y),b],width:width*1.2,curved:false};
  if(node.depth===2){
    // Derive the tap from the displayed rib, including while a branch is animating.
    const tip=topicSidePort(parent,right),join=fishboneJoin(map,root,parent);
    const tap=Math.max(Math.min(y,tip.y),Math.min(Math.max(y,tip.y),b.y));
    const t=tip.y===y?0:(tap-y)/(tip.y-y);
    return {points:[point(join+t*(tip.x-join),tap),b],width,curved:false};
  }
  const a=topicSidePort(parent,!right),x=(a.x+b.x)/2;
  return {points:a.y===b.y?[a,b]:[a,point(x,a.y),point(x,b.y),b],width,curved:false};
}

function mindBranch(map:MindMap,parent:LocalTopic,node:LocalTopic,previous?:LocalTopic,entryX?:number):BranchLine{
  const a=canonicalBranchOrigin(map,parent.box,node);
  const width=mindBranchWidth(map);
  if(map.layout==="timeline"){
    const b=point(centerX(node.box),edgeY(node.box,timelineLane(map,node)<0));
    if(node.depth===1)return {points:[point(b.x,a.y),b],width,curved:false};
    const y=Math.max(Math.min(a.y,b.y),Math.min(Math.max(a.y,b.y),node.timelineRail!));
    return {points:[a,point(a.x,y),point(b.x,y),b],width,curved:false};
  }
  if(map.layout==="org"||map.layout==="grid"){
    const b=point(centerX(node.box),node.box.at.y),mid=(a.y+b.y)/2;
    const y=map.layout==="org"?Math.max(mid,b.y-orgLevelGap(map.scale??1,map.spacing??DEFAULT_TOPIC_GAP)/2):mid;
    if(node.gridRow&&parent.gridRail!==undefined){
      const half=gridLevelGap(map.scale??1,map.spacing??DEFAULT_TOPIC_GAP)/2;
      const head=Math.min(y,a.y+half),tail=Math.max(y,b.y-half),rail=a.x+parent.gridRail;
      return {points:[a,point(a.x,head),point(rail,head),point(rail,tail),point(b.x,tail),b],width,curved:false};
    }
    return {points:[a,point(a.x,y),point(b.x,y),b],width,curved:false};
  }
  const b=topicSidePort(node.box,node.side==="right",topicUnderlined(map.layout,node.depth,node.topic));
  if(map.layout==="tree"||map.layout==="matrix"){
    const from=previous?point(a.x,centerY(previous.box)):a;
    return {points:[from,point(a.x,b.y),b],width,curved:false};
  }
  const x=entryX===undefined?b.x:Math.max(Math.min(a.x,b.x),Math.min(Math.max(a.x,b.x),entryX));
  const center=(a.x+x)/2,c1=point(center,a.y),c2=point(center,b.y);
  if(Math.abs(x-b.x)>1e-6){
    const entry=point(x,b.y);
    return {points:[a,entry,b],segments:[{from:a,to:entry,controls:{c1,c2}},{from:entry,to:b}],width,curved:true};
  }
  const points=[a,c1,c2,b];
  const junction:UnderlineJunction|undefined=node.depth<3||node.topic.image?.only?undefined:{
    start:parent.depth>=3&&!parent.topic.image?.only?parent.topic.appearance?.strokeWidth??width:undefined,
    end:node.topic.appearance?.strokeWidth??width,
  };
  return {points,width:(junction?.start??width)||junction?.end||width,curved:true,junction};
}

function directionalEntries(rows:readonly BranchTopic[]){
  const entries=new Map<Id,Partial<Record<LocalTopic["side"],number>>>();
  for(const {parent,side,box,depth,retiring,alpha} of rows){
    // A new topic animates out from its parent and should never pull the other branches back to that port.
    if(!parent||depth>=3||retiring||(alpha??1)<1)continue;
    const x=topicSidePort(box,side==="right").x,sides=entries.get(parent)??{};
    const nearest=sides[side]??x;
    sides[side]=side==="right"?Math.min(nearest,x):Math.max(nearest,x);
    entries.set(parent,sides);
  }
  return entries;
}

type SiblingGroup={first:BranchTopic;left:number;firstCenter:number;lastCenter:number;alpha:number};
function siblingGroups(rows:readonly BranchTopic[],retiring:boolean){
  const groups=new Map<Id,SiblingGroup>();
  for(const node of rows){
    if(!node.parent||Boolean(node.retiring)!==retiring)continue;
    const {at}=node.box,group=groups.get(node.parent),alpha=node.alpha??1;
    const center=centerY(node.box);
    if(group){
      group.left=Math.min(group.left,at.x);group.alpha=Math.max(group.alpha,alpha);
      group.firstCenter=Math.min(group.firstCenter,center);group.lastCenter=Math.max(group.lastCenter,center);
    }else groups.set(node.parent,{first:node,left:at.x,firstCenter:center,lastCenter:center,alpha});
  }
  return groups;
}

function bracketBrace(map:MindMap,parent:BranchTopic,siblings:SiblingGroup):PaintedBranch|undefined{
  const right=parent.box.at.x+parent.box.width,gap=siblings.left-right,scale=map.scale??1;
  if(gap<=0)return;
  const rail=right+gap/2,halfWidth=Math.min(9*scale,gap/4),cap=rail+halfWidth,pointX=rail-halfWidth;
  const half=siblings.firstCenter===siblings.lastCenter?Math.max(14*scale,siblings.first.box.height/2-7*scale):14*scale;
  const middle=centerY(parent.box),top=Math.min(siblings.firstCenter,middle-half),bottom=Math.max(siblings.lastCenter,middle+half);
  const upper=Math.min(8*scale,(middle-top)*.45),lower=Math.min(8*scale,(bottom-middle)*.45);
  const start=point(cap,top),upperCap=point(rail,top+upper),upperBend=point(rail,middle-upper);
  const tip=point(pointX,middle),lowerBend=point(rail,middle+lower),lowerCap=point(rail,bottom-lower),end=point(cap,bottom);
  const capControl=rail+halfWidth*.32,tipControl=point(pointX+halfWidth*.55,middle);
  const segments:PathSegment[]=[
    {from:start,to:upperCap,controls:{c1:point(capControl,top),c2:point(rail,top+upper*.36)}},
    {from:upperCap,to:upperBend},
    {from:upperBend,to:tip,controls:{c1:point(rail,middle-upper*.36),c2:tipControl}},
    {from:tip,to:lowerBend,controls:{c1:tipControl,c2:point(rail,middle+lower*.36)}},
    {from:lowerBend,to:lowerCap},
    {from:lowerCap,to:end,controls:{c1:point(rail,bottom-lower*.36),c2:point(capControl,bottom)}},
  ];
  return {map,branch:parent.branch,alpha:siblings.alpha,width:mindBranchWidth(map),curved:true,
    points:[start,...segments.map(segment=>segment.to)],segments};
}

function treeTableBounds(map:MindMap,rows:readonly BranchTopic[]){
  const scale=map.scale??1,pad=10*scale,step=treeTableStep(scale,map.spacing??DEFAULT_TOPIC_GAP);
  let divider=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity,depth=0;
  for(const {box:{at,width,height},depth:level} of rows){
    divider=Math.min(divider,at.x-pad);right=Math.max(right,at.x+width+pad);
    top=Math.min(top,at.y-pad);bottom=Math.max(bottom,at.y+height+pad);
    depth=Math.max(depth,level);
  }
  const details=rows[0].treeTableLayout;
  if(details){top=details.top;right=details.edges.at(-1)!;}
  const left=divider-step*(depth+1);
  return {left,right,top,bottom,divider,rail:left+step/2,step};
}

function* treeTableRules(map:MindMap,rows:readonly BranchTopic[],table:ReturnType<typeof treeTableBounds>):Iterable<PaintedBranch>{
  const {left,right,top,bottom,divider,rail,step}=table,scale=map.scale??1;
  const rule={map,branch:-1,rule:true as const,width:scale,curved:false};
  yield {...rule,points:[point(left,top),point(right,top),point(right,bottom),point(left,bottom),point(left,top)]};
  yield {...rule,points:[point(divider,top),point(divider,bottom)]};
  const details=rows[0].treeTableLayout;
  if(details){
    if(details.headerBottom>top)yield {...rule,width:1.5*scale,points:[point(left,details.headerBottom),point(right,details.headerBottom)]};
    for(const x of details.edges.slice(0,-1))yield {...rule,points:[point(x,top),point(x,bottom)]};
  }
  let previous=rows[0].box;
  for(const row of rows.slice(1)){
    if(row.retiring)continue;
    const edge=previous.at.y+previous.height,y=(edge+row.box.at.y)/2;
    if(row.box.at.y>edge)yield {...rule,points:[point(left,y),point(right,y)]};
    previous=row.box;
  }
  if(!rows[0].depth){
    const rootY=centerY(rows[0].box);
    yield {map,branch:-1,width:mindBranchWidth(map),curved:false,points:[point(rail-step/5,rootY),point(rail,rootY)]};
  }
}

function layoutAxis(map:MindMap,rows:readonly BranchTopic[]):PaintedBranch|undefined{
  const fishbone=map.layout==="fishbone";
  if(rows[0]?.depth||(fishbone?rows.length<=1:map.layout!=="timeline"||!rows.length))return;
  const root=rows[0].box,scale=map.scale??1;
  const left=fishbone&&map.fishboneDirection!=="right",start=topicSidePort(root,left);
  let end=rows.length===1?start.x+84*scale:start.x,alpha=rows.length===1?1:0;
  for(const row of rows){
    if(!row.depth)continue;
    alpha=Math.max(alpha,row.alpha??1);
    if(fishbone){
      if(row.depth===1)end=(left?Math.min:Math.max)(end,fishboneJoin(map,root,row.box));
    }else end=Math.max(end,centerX(row.box));
  }
  const tail=point(end+(fishbone?(left?-34:34):28)*scale,start.y);
  return {map,branch:-1,width:2.4*scale,curved:false,alpha,points:fishbone?[tail,start]:[start,tail],
    ...(fishbone?{}:{timelineRail:true})};
}

function* calendarLines(map:MindMap,root:BranchTopic,axis:TimelineAxis):Iterable<PaintedBranch>{
  const scale=map.scale??1,y=centerY(root.box);
  const line={map,branch:-1,width:2.4*scale,curved:false};
  yield {...line,timelineRail:true,points:[topicSidePort(root.box,false),point(axis.end+18*scale,y)]};
  if(axis.undated)yield {...line,timelineRail:true,rule:true,points:[point(axis.undated.start,y),point(axis.undated.end,y)]};
  for(const {x} of axis.ticks)yield {...line,width:scale,points:[point(x,y),point(x,y+5*scale)]};
  for(const {start,lane} of axis.ranges){
    yield {...line,width:scale,points:[point(start,y),point(start,y-(axis.markerHeight??0)-(18+lane*TIMELINE_LANE)*scale)]};
  }
}

function crossesDateLabel(axis:TimelineAxis,x:number,vertical:boolean,scale:number){
  const radius=(vertical?10:41)*scale;
  if(axis.undated&&Math.abs(axis.undated.start+(vertical?14:36)*scale-x)<radius)return true;
  let lo=0,hi=axis.ticks.length;
  while(lo<hi){
    const i=(lo+hi)>>1;
    if(axis.ticks[i].x<x-radius)lo=i+1;else hi=i;
  }
  return lo<axis.ticks.length&&axis.ticks[lo].x<=x+radius;
}

function* calendarMilestone(map:MindMap,node:BranchTopic,y:number,axis:TimelineAxis):Iterable<PaintedBranch>{
  const scale=map.scale??1,flow=map.structureOptions?.timelineFlow,side=timelineLane(map,node),b=point(centerX(node.box),edgeY(node.box,side<0));
  const x=node.timelineMark??b.x,dated=node.timelineMark!==undefined;
  const line={map,branch:node.branch,width:mindBranchWidth(map),curved:false};
  const vertical=flow==="vertical",labelBand=vertical?95:31;
  // A deeper card already has a tree connector. A second stem would cut across its ancestors.
  if(node.depth===1){
    const start=side>0&&crossesDateLabel(axis,x,vertical,scale)?labelBand*scale:0;
    const elbow=side>0?labelBand*scale:-axis.rangeHeight-(axis.markerHeight??0)-10*scale;
    const turn=elbow+side*(side>0&&vertical?14:24)*scale;
    const points=[point(x,y+start)];
    if(x!==b.x){
      if(start!==elbow)points.push(point(x,y+elbow));
      points.push(point(b.x,y+turn));
    }
    yield {...line,target:node.topic.id,points:[...points,b]};
  }
  if(dated||node.depth===1){
    const lift=axis.markerOffsets?.get(x);
    yield {...line,width:lift?scale:4*scale,timelinePoint:node.topic.id,
      points:[point(x,y-(lift||2*scale)),point(x,y+2*scale)]};
  }
}

function* matrixRules(map:MindMap,{columns,rows}:MatrixLayout):Iterable<PaintedBranch>{
  const left=columns[0],right=columns.at(-1)!,top=rows[0],bottom=rows.at(-1)!,scale=map.scale??1;
  const rule={map,branch:-1,rule:true as const,width:scale,curved:false};
  yield {...rule,points:[point(left,top),point(right,top),point(right,bottom),point(left,bottom),point(left,top)]};
  const all=map.structureOptions?.matrixBorders!=="headers";
  for(let i=1;i<columns.length-1;i++){
    const x=columns[i];
    if(all||i===1)yield {...rule,width:i===1?1.5*scale:scale,points:[point(x,top),point(x,bottom)]};
  }
  for(let i=1;i<rows.length-1;i++){
    const y=rows[i];
    if(all||i===1)yield {...rule,width:i===1?1.5*scale:scale,points:[point(left,y),point(right,y)]};
  }
}

function attachedRoute(from:Point,{frame,root,entry}:BranchAttachment):Point[]{
  const {at:{x:left,y:top},width,height}=frame,right=left+width,bottom=top+height;
  const edges=["north","east","south","west"],target=edges.indexOf(entry);
  const corners=[point(left,top),point(right,top),point(right,bottom),point(left,bottom)];
  const distances=[Math.abs(from.y-top),Math.abs(from.x-right),Math.abs(from.y-bottom),Math.abs(from.x-left)];
  let side=distances.indexOf(Math.min(...distances));
  const project=(p:Point,side:number)=>[point(p.x,top),point(right,p.y),point(p.x,bottom),point(left,p.y)][side];
  const port=[point(centerX(root),root.at.y),point(root.at.x+root.width,centerY(root)),
    point(centerX(root),root.at.y+root.height),point(root.at.x,centerY(root))][target];
  const path=[from,project(from,side)],turns=(target-side+4)%4;
  // Opposite entries can go either way. Avoid circling a tall or wide subtree
  // via its far side when the two ports are close to the same pair of corners.
  const distance=(p:Point,corner:number)=>Math.abs(p.x-corners[corner%4].x)+Math.abs(p.y-corners[corner%4].y);
  const clockwise=turns===1||turns===2&&distance(from,side+1)+distance(port,target)<=distance(from,side)+distance(port,target+1);
  while(side!==target){
    path.push(corners[(side+(clockwise?1:0))%4]);
    side=(side+(clockwise?1:3))%4;
  }
  path.push(project(port,target),port);
  return path.filter((p,i)=>!i||p.x!==path[i-1].x||p.y!==path[i-1].y);
}

export function* mindBranches(map:MindMap,rows:readonly BranchTopic[],attachments?:ReadonlyMap<Id,BranchAttachment>):Iterable<PaintedBranch>{
  const axes=structureAxes(map);
  const vertical=map.layout==="org"||map.layout==="grid";
  const align=attachments?.size&&(vertical||map.layout==="tree"||map.layout==="bracket"||map.layout==="logic"||map.layout==="fishbone");
  const canonical:readonly BranchTopic[]=axes==="normal"&&!align?rows:rows.map(row=>{
    const child=align?attachments?.get(row.topic.id)?.root:undefined;
    const box=row.box;
    // Meet the reserved frame level with the real root. The continuation then
    // enters directly, or follows the perimeter if the nested map faces away.
    const entry=!child?box:vertical?{...box,at:{...box.at,x:child.at.x},width:child.width}:
      {...box,at:{...box.at,y:child.at.y},height:child.height};
    return {...row,side:axes==="normal"?row.side:"right",box:structureBox(entry,axes)};
  });
  const pose=(point:Point)=>structurePoint(point,axes);
  for(const item of canonicalBranches(map,canonical)){
    const points=axes==="normal"?item.points:item.points.map(pose);
    yield axes==="normal"?item:{...item,points,...(item.segments?{segments:item.segments.map(segment=>mapSegment(segment,pose))}:{})};
    const attachment=item.target&&attachments?.get(item.target);
    if(attachment)yield {...item,curved:false,junction:undefined,segments:undefined,points:attachedRoute(points.at(-1)!,attachment)};
  }
}

function* canonicalBranches(map:MindMap,rows:readonly BranchTopic[]):Iterable<PaintedBranch>{
  const index=layoutIndex(rows),treeTails=new Map<Id,LocalTopic>();
  // Siblings curve through the same horizontal interval, then continue straight to their own ports.
  const entries=isDirectionalMindLayout(map.layout)?directionalEntries(rows):undefined;
  const bracket=map.layout==="bracket";
  const activeGroups=bracket||map.layout==="logic"?siblingGroups(rows,false):undefined;
  const retiringGroups=activeGroups&&siblingGroups(rows,true);
  const table=map.layout==="tree-table"?treeTableBounds(map,rows):undefined;
  if(table)yield* treeTableRules(map,rows,table);
  const matrix=rows[0]?.matrixLayout;
  if(matrix)yield* matrixRules(map,matrix);
  const root=rows[0],calendar=root?.timelineAxis;
  if(calendar){
    yield* calendarLines(map,root,calendar);
    if(root.timelineMark!==undefined)yield* calendarMilestone(map,root,centerY(root.box),calendar);
  }else{
    const axis=layoutAxis(map,rows);
    if(axis)yield axis;
  }
  for(const node of rows){
    if(matrix&&node.depth<3)continue;
    const parent=node.parent?index.get(node.parent):undefined;
    if(!parent)continue;
    const style=node.retiring??map,parentId=parent.topic.id;
    const siblings=(node.retiring?retiringGroups:activeGroups)?.get(parentId);
    const previous=node.retiring?undefined:treeTails.get(parentId);
    if(siblings&&bracket){
      if(siblings.first===node&&(!node.retiring||!activeGroups?.has(parentId))){
        const brace=bracketBrace(style,parent,siblings);
        if(brace)yield brace;
      }
    }else if(siblings){
      const a=canonicalBranchOrigin(style,parent.box,node),width=mindBranchWidth(style),scale=style.scale??1;
      const x=Math.min(siblings.left,Math.max(a.x,siblings.left-logicLevelGap(scale,style.spacing??DEFAULT_TOPIC_GAP)/2));
      if(siblings.first===node){
        const line={map:style,branch:parent.branch,alpha:siblings.alpha,width,curved:false};
        yield {...line,points:[a,point(x,a.y)]};
        const first=Math.min(siblings.firstCenter,a.y),last=Math.max(siblings.lastCenter,a.y);
        if(first!==last)yield {...line,points:[point(x,first),point(x,last)]};
      }
      const b=topicSidePort(node.box,true);
      yield {map:style,branch:node.branch,alpha:node.alpha,width,curved:false,target:node.topic.id,points:[point(x,b.y),b]};
    }else if(style.layout==="fishbone"){
      // A cropped branch still joins the original shaft at local y = 0.
      const head=root.depth?{at:point(0,0),width:0,height:0,rotation:0}:root.box;
      yield {map:style,branch:node.branch,alpha:node.alpha,target:node.topic.id,...fishboneBranch(style,head,parent.box,node)};
    }else if(table){
      const x=table.rail+parent.depth*table.step,y=centerY(node.box),fromY=centerY((previous??parent).box);
      yield {map:style,branch:node.branch,alpha:node.alpha,width:mindBranchWidth(style),curved:false,
        points:[point(x,fromY),point(x,y),point(x+table.step,y)]};
    }else if(calendar){
      if(node.depth>1)yield {map:style,branch:node.branch,target:node.topic.id,...mindBranch(style,parent,node,previous)};
      if(node.depth===1||node.timelineMark!==undefined)yield* calendarMilestone(style,node,centerY(root.box),calendar);
    }else{
      const entryX=node.depth<3&&!node.retiring?entries?.get(parentId)?.[node.side]:undefined;
      yield {map:style,branch:node.branch,alpha:node.alpha,target:node.topic.id,...mindBranch(style,parent,node,previous,entryX)};
      if(style.layout==="timeline"&&node.depth===1){
        const x=centerX(node.box),y=centerY(parent.box),scale=style.scale??1;
        yield {map:style,branch:node.branch,alpha:node.alpha,width:4*scale,curved:false,timelinePoint:node.retiring?undefined:node.topic.id,
          points:[point(x,y-2*scale),point(x,y+2*scale)]};
      }
    }
    if((style.layout==="tree"||table||matrix)&&!node.retiring)treeTails.set(parentId,node);
  }
}
