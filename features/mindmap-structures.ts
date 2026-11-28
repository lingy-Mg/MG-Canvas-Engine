import type {Id,MindMap,StructuredMindLayout,Topic} from "../core/document.ts";
import type {LocalTopic,TopicSize} from "./mindmap-layout.ts";

type MeasuredTopic={
  topic:Topic;size:TopicSize;depth:number;branch:number;parent?:Id;
  children:MeasuredTopic[];x:number;y:number;
};
type Measure=(topic:Topic,depth:number)=>TopicSize;

function visibleTree(map:MindMap,measure:Measure):MeasuredTopic[]{
  const rows:MeasuredTopic[]=[];
  const stack:{id:Id;parent?:MeasuredTopic;branch:number}[]=[{id:map.rootId,branch:-1}];
  while(stack.length){
    const {id,parent,branch}=stack.pop()!,topic=map.topics[id],depth=parent?parent.depth+1:0;
    const row:MeasuredTopic={topic,size:measure(topic,depth),depth,branch,parent:parent?.topic.id,children:[],x:0,y:0};
    rows.push(row);
    parent?.children.push(row);
    if(!topic.collapsed)for(let i=topic.childIds.length-1;i>=0;i--){
      stack.push({id:topic.childIds[i],parent:row,branch:depth?branch:i});
    }
  }
  return rows;
}

export const treeIndent=(scale:number,spacing:number)=>(27+spacing/3)*scale;

function placeTree(rows:readonly MeasuredTopic[],scale:number,spacing:number){
  const root=rows[0],left=-root.size.width/2,indent=treeIndent(scale,spacing),gap=spacing*scale;
  let top=-root.size.height/2;
  for(const row of rows){
    row.x=left+row.depth*indent;
    row.y=top;
    top+=row.size.height+gap;
  }
}

/** Place aligned columns or rows while giving each subtree its own cross-axis span. */
function placeLevels(rows:readonly MeasuredTopic[],vertical:boolean,levelGap:number,gap:number){
  const along=vertical?"height":"width",across=vertical?"width":"height",cross=vertical?"x":"y";
  const bands:number[]=[];
  for(const {depth,size} of rows)bands[depth]=Math.max(bands[depth]??0,size[along]);
  const starts=[-bands[0]/2];
  for(let i=1;i<bands.length;i++)starts[i]=starts[i-1]+bands[i-1]+levelGap;
  const spans=new Map<MeasuredTopic,number>(),childSpans=new Map<MeasuredTopic,number>();
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i],children=row.children;
    const span=children.reduce((sum,child)=>sum+spans.get(child)!,0)+Math.max(0,children.length-1)*gap;
    spans.set(row,Math.max(row.size[across],span));
    childSpans.set(row,span);
  }
  for(const row of rows){
    const mid=row[cross];
    row[vertical?"y":"x"]=starts[row.depth];row[cross]=mid-row.size[across]/2;
    let start=mid-childSpans.get(row)!/2;
    for(const child of row.children){
      const span=spans.get(child)!;
      child[cross]=start+span/2;start+=span+gap;
    }
  }
}

export function structuredLayout(map:MindMap,layout:StructuredMindLayout,measure:Measure,scale:number,spacing:number):readonly LocalTopic[]{
  const rows=visibleTree(map,measure);
  switch(layout){
    case "tree":placeTree(rows,scale,spacing);break;
    case "logic":placeLevels(rows,false,(36+spacing)*scale,spacing*scale);break;
    case "org":placeLevels(rows,true,(26+spacing)*scale,spacing*scale);break;
    case "bracket":placeLevels(rows,false,(54+spacing)*scale,spacing*scale);break;
  }
  return rows.map(({topic,depth,branch,parent,x,y,size:{width,height,lines,fontSize,checkLabelWidth}})=>({
    topic,depth,branch,parent,side:"right",box:{at:{x,y},width,height,rotation:0},lines,fontSize,checkLabelWidth,
  }));
}
