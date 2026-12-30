import type {MindMap,Topic} from "../core/document.ts";
import type {Box} from "../core/geometry.ts";
import {center} from "../core/similarity.ts";
import {walkTopics} from "../core/topic-tree.ts";
import {layoutMap,topicWorldBox} from "../features/mindmap-layout.ts";
import {layoutMindSummaries} from "../scene/mindmap-summary.ts";
import {annotated} from "./canvas-markdown.ts";
import type {MediaPath} from "./canvas-media.ts";

function topicText(topic:Topic,path:MediaPath){
  const {work,task,date,endDate,completed}=topic,progress=task?.progress??work?.progress;
  const details=[date,endDate,task?.owner??work?.owner,completed?"已完成":progress!==undefined?progress+"%":undefined,
    work?.stage,work?.priority,work?.tags].filter(Boolean);
  const image=topic.image?"![["+path(topic.image.assetId)+"]]\n\n":"";
  return annotated(image+topic.text+(details.length?"\n\n"+details.join(" · "):""),topic.note);
}

// Expand a temporary copy. In particular, preserve connectors pointing to
// folded descendants and scope local IDs to their owning map.
export function canvasTopics(map:MindMap,nextId:()=>string,path:MediaPath){
  const topics=Object.fromEntries(Object.values(map.topics).map(t=>[t.id,t.collapsed?{...t,collapsed:false}:t]));
  const expanded={...map,topics},rows=layoutMap(expanded);
  const boxes=new Map(rows.map(row=>[row.topic.id,topicWorldBox(expanded,row.box)]));
  const ids=new Map<string,string>(),nodes:{id:string;box:Box;text:string;color?:string}[]=[];
  const edges:{id:string;fromNode:string;toNode:string;fromSide:string;toSide:string;toEnd:string;label?:string}[]=[];
  function connect(from:string,to:string,label?:string){
    const a=center(boxes.get(from)!),b=center(boxes.get(to)!);
    const horizontal=Math.abs(b.x-a.x)>=Math.abs(b.y-a.y);
    const [fromSide,toSide]=horizontal?(b.x>=a.x?["right","left"]:["left","right"]):
      (b.y>=a.y?["bottom","top"]:["top","bottom"]);
    edges.push({id:nextId(),fromNode:ids.get(from)!,toNode:ids.get(to)!,fromSide,toSide,toEnd:label?"arrow":"none",label});
  }
  for(const {topic} of walkTopics(expanded)){
    const id=topic.id===map.rootId?map.id:nextId(),box=boxes.get(topic.id);
    if(!box)throw new Error("未能定位脑图主题 "+topic.id+"，已停止导出。");
    ids.set(topic.id,id);
    nodes.push({id,box,text:topicText(topic,path),color:topic.appearance?.stroke??topic.appearance?.fill});
  }
  for(const {topic,parentId} of walkTopics(expanded)){
    if(parentId)connect(parentId,topic.id);
    for(const from of topic.task?.predecessors??[])connect(from,topic.id,"前置任务");
  }
  if(map.summaries?.length){
    const layouts=new Map(layoutMindSummaries(expanded,rows).map(row=>[row.summary.id,topicWorldBox(map,row.box)]));
    let bottom=Math.max(...nodes.map(({box})=>box.at.y+box.height));
    for(const summary of map.summaries){
      // Some layouts have no summary rail. Keep the text and source edges.
      const id=nextId(),box=layouts.get(summary.id)??{at:{x:map.origin.x,y:bottom+40},width:220,height:72,rotation:0};
      bottom=Math.max(bottom,box.at.y+box.height);
      ids.set(summary.id,id);
      boxes.set(summary.id,box);
      nodes.push({id,box,text:summary.text});
      for(const source of summary.topicIds)connect(source,summary.id,"概要");
    }
  }
  return {nodes,edges,ids};
}
