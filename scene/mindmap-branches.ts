import type {MindMap} from "../core/document.ts";
import type {Box,Point} from "../core/geometry.ts";
import {DEFAULT_TOPIC_GAP,topicSidePort,topicUnderlined} from "../features/mindmap-layout.ts";
import type {LocalTopic} from "../features/mindmap-layout.ts";
import {treeIndent} from "../features/mindmap-structures.ts";

export type UnderlineJunction=Readonly<{start?:number;end:number}>;
export const mindBranchWidth=(map:MindMap)=>1.8*(map.scale??1);
const point=(x:number,y:number):Point=>({x,y});

export function mindBranchOrigin(map:MindMap,parent:Box,depth:number,side:LocalTopic["side"]):Point{
  if(map.layout==="tree"){
    const inset=treeIndent(map.scale??1,map.spacing??DEFAULT_TOPIC_GAP)/2;
    return point(parent.at.x+Math.min(parent.width/2,inset),parent.at.y+parent.height);
  }
  return topicSidePort(parent,side==="left",topicUnderlined(map.layout,depth));
}

export function mindBranch(map:MindMap,parent:LocalTopic,node:LocalTopic,previous?:LocalTopic){
  const a=mindBranchOrigin(map,parent.box,parent.depth,node.side);
  const b=topicSidePort(node.box,node.side==="right",topicUnderlined(map.layout,node.depth));
  const width=mindBranchWidth(map);
  if(map.layout==="tree"){
    const from=previous?point(a.x,previous.box.at.y+previous.box.height/2):a;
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
