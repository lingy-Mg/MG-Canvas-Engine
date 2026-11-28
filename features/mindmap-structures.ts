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

function placeLogic(rows:readonly MeasuredTopic[],scale:number,spacing:number){
  const root=rows[0],widths:number[]=[],gap=spacing*scale;
  for(const {depth,size} of rows)widths[depth]=Math.max(widths[depth]??0,size.width);
  const left=[-root.size.width/2];
  for(let i=1;i<widths.length;i++)left[i]=left[i-1]+widths[i-1]+(36+spacing)*scale;
  const spans=new Map<MeasuredTopic,number>(),childHeights=new Map<MeasuredTopic,number>();
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i],children=row.children;
    const height=children.reduce((sum,child)=>sum+spans.get(child)!,0)+Math.max(0,children.length-1)*gap;
    spans.set(row,Math.max(row.size.height,height));
    childHeights.set(row,height);
  }
  for(const row of rows){
    const mid=row.y;
    row.x=left[row.depth];row.y=mid-row.size.height/2;
    let top=mid-childHeights.get(row)!/2;
    for(const child of row.children){
      const height=spans.get(child)!;
      child.y=top+height/2;top+=height+gap;
    }
  }
}

export function structuredLayout(map:MindMap,layout:StructuredMindLayout,measure:Measure,scale:number,spacing:number):readonly LocalTopic[]{
  const rows=visibleTree(map,measure);
  if(layout==="tree")placeTree(rows,scale,spacing);
  else placeLogic(rows,scale,spacing);
  return rows.map(({topic,depth,branch,parent,x,y,size:{width,height,lines,fontSize,checkLabelWidth}})=>({
    topic,depth,branch,parent,side:"right",box:{at:{x,y},width,height,rotation:0},lines,fontSize,checkLabelWidth,
  }));
}
