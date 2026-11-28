import type {Id,MindMap} from "../core/document.ts";
import type {Box,Point} from "../core/geometry.ts";
import {DEFAULT_TOPIC_GAP,layoutIndex,topicSidePort,topicUnderlined} from "../features/mindmap-layout.ts";
import type {LocalTopic} from "../features/mindmap-layout.ts";
import {treeIndent} from "../features/mindmap-structures.ts";

export type UnderlineJunction=Readonly<{start?:number;end:number}>;
type BranchTopic=LocalTopic&{alpha?:number;retiring?:MindMap};
type BranchLine=Readonly<{points:readonly Point[];curved:boolean;width:number;junction?:UnderlineJunction}>;
type PaintedBranch=BranchLine&Readonly<{map:MindMap;branch:number;alpha?:number}>;
export const mindBranchWidth=(map:MindMap)=>1.8*(map.scale??1);
const point=(x:number,y:number):Point=>({x,y});
const centerX=(b:Box)=>b.at.x+b.width/2;
const centerY=(b:Box)=>b.at.y+b.height/2;

export function mindBranchOrigin(map:MindMap,parent:Box,depth:number,side:LocalTopic["side"]):Point{
  if(map.layout==="tree"){
    const inset=treeIndent(map.scale??1,map.spacing??DEFAULT_TOPIC_GAP)/2;
    return point(parent.at.x+Math.min(parent.width/2,inset),parent.at.y+parent.height);
  }
  if(map.layout==="org")return point(centerX(parent),parent.at.y+parent.height);
  return topicSidePort(parent,side==="left",topicUnderlined(map.layout,depth));
}

function mindBranch(map:MindMap,parent:LocalTopic,node:LocalTopic,previous?:LocalTopic):BranchLine{
  const a=mindBranchOrigin(map,parent.box,parent.depth,node.side);
  const width=mindBranchWidth(map);
  if(map.layout==="org"){
    const b=point(centerX(node.box),node.box.at.y),y=(a.y+b.y)/2;
    return {points:[a,point(a.x,y),point(b.x,y),b],width,curved:false};
  }
  const b=topicSidePort(node.box,node.side==="right",topicUnderlined(map.layout,node.depth));
  if(map.layout==="tree"){
    const from=previous?point(a.x,centerY(previous.box)):a;
    return {points:[from,point(a.x,b.y),b],width,curved:false};
  }
  const center=(a.x+b.x)/2,points=[a,point(center,a.y),point(center,b.y),b];
  if(map.layout==="logic")return {points,width,curved:false};
  const junction:UnderlineJunction|undefined=node.depth<3?undefined:{
    start:parent.depth>=3?parent.topic.appearance?.strokeWidth??width:undefined,
    end:node.topic.appearance?.strokeWidth??width,
  };
  return {points,width:(junction?.start??width)||junction?.end||width,curved:true,junction};
}

type BracketGroup={first:BranchTopic;left:number;top:number;bottom:number;alpha:number};
function bracketGroups(rows:readonly BranchTopic[],retiring:boolean){
  const groups=new Map<Id,BracketGroup>();
  for(const node of rows){
    if(!node.parent||Boolean(node.retiring)!==retiring)continue;
    const {at,height}=node.box,group=groups.get(node.parent),alpha=node.alpha??1;
    if(group){
      group.left=Math.min(group.left,at.x);group.top=Math.min(group.top,at.y);
      group.bottom=Math.max(group.bottom,at.y+height);group.alpha=Math.max(group.alpha,alpha);
    }else groups.set(node.parent,{first:node,left:at.x,top:at.y,bottom:at.y+height,alpha});
  }
  return groups;
}

export function* mindBranches(map:MindMap,rows:readonly BranchTopic[]):Iterable<PaintedBranch>{
  const index=layoutIndex(rows),treeTails=new Map<Id,LocalTopic>();
  const activeBrackets=map.layout==="bracket"?bracketGroups(rows,false):undefined;
  const retiringBrackets=activeBrackets&&bracketGroups(rows,true);
  for(const node of rows){
    const parent=node.parent?index.get(node.parent):undefined;
    if(!parent)continue;
    const style=node.retiring??map,parentId=parent.topic.id;
    const bracket=(node.retiring?retiringBrackets:activeBrackets)?.get(parentId);
    if(bracket){
      const a=mindBranchOrigin(style,parent.box,parent.depth,node.side),width=mindBranchWidth(style),scale=style.scale??1;
      const x=(a.x+bracket.left)/2,cap=Math.max(0,Math.min(12*scale,(bracket.left-a.x)/3));
      const top=Math.min(bracket.top,a.y)-4*scale,bottom=Math.max(bracket.bottom,a.y)+4*scale;
      if(bracket.first===node){
        const line={map:style,branch:parent.branch,alpha:bracket.alpha,width,curved:false};
        yield {...line,points:[a,point(x,a.y)]};
        yield {...line,points:[point(x+cap,top),point(x,top),point(x,bottom),point(x+cap,bottom)]};
      }
      const b=topicSidePort(node.box,true);
      yield {map:style,branch:node.branch,alpha:node.alpha,width,curved:false,points:[point(x,b.y),b]};
    }else{
      const previous=node.retiring?undefined:treeTails.get(parentId);
      yield {map:style,branch:node.branch,alpha:node.alpha,...mindBranch(style,parent,node,previous)};
      if(style.layout==="tree"&&!node.retiring)treeTails.set(parentId,node);
    }
  }
}
