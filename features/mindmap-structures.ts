import type {Id,MindMap,StructuredMindLayout,Topic} from "../core/document.ts";
import type {LocalTopic,TopicSize} from "./mindmap-layout.ts";
import {placeMatrix} from "./mindmap-matrix.ts";
import type {MatrixAddress,MatrixLayout} from "./mindmap-matrix.ts";

export type MeasuredTopic={
  topic:Topic;size:TopicSize;depth:number;branch:number;parent?:Id;
  children:MeasuredTopic[];x:number;y:number;gridRow?:number;gridRail?:number;matrixAddress?:MatrixAddress;timelineRail?:number;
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
export const treeTableStep=(scale:number,spacing:number)=>(16+spacing/5)*scale;
export const gridLevelGap=(scale:number,spacing:number)=>(30+spacing)*scale;
export const branchLane=(branch:number)=>branch%2===0?-1:1;
export const fishboneRun=(scale:number,spacing:number)=>(58+spacing*.85)*scale;
export const fishboneIndent=(scale:number,spacing:number)=>(28+spacing/4)*scale;
export const logicLevelGap=(scale:number,spacing:number)=>(36+spacing)*scale;

function placeRows(rows:readonly MeasuredTopic[],indent:number,gap:number){
  const root=rows[0],left=-root.size.width/2;
  let top=-root.size.height/2;
  for(const row of rows){
    row.x=left+row.depth*indent;
    row.y=top;
    top+=row.size.height+gap;
  }
}

/** Place aligned columns or rows while giving each subtree its own cross-axis span. */
function placeLevels(rows:readonly MeasuredTopic[],vertical:boolean,levelGap:number,gap:number,centerOnChildren=false){
  const along=vertical?"height":"width",across=vertical?"width":"height";
  const axis=vertical?"y":"x",cross=vertical?"x":"y";
  const bands:number[]=[];
  for(const {depth,size} of rows)bands[depth]=Math.max(bands[depth]??0,size[along]);
  const starts=[-bands[0]/2];
  for(let i=1;i<bands.length;i++)starts[i]=starts[i-1]+bands[i-1]+levelGap;
  const spans=new Map<MeasuredTopic,{before:number;after:number}>();
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i],children=row.children,half=row.size[across]/2;
    let end=0;
    for(const child of children){
      const {before,after}=spans.get(child)!;
      child[cross]=end+before;
      end+=before+after+gap;
    }
    const span=children.length?end-gap:0;
    let middle=span/2;
    if(centerOnChildren&&children.length){
      const index=(children.length-1)/2;
      middle=(children[Math.floor(index)][cross]+children[Math.ceil(index)][cross])/2;
    }
    for(const child of children)child[cross]-=middle;
    spans.set(row,{before:Math.max(half,middle),after:Math.max(half,span-middle)});
  }
  for(const row of rows){
    const mid=row[cross];
    row[axis]=starts[row.depth];row[cross]=mid-row.size[across]/2;
    for(const child of row.children)child[cross]+=mid;
  }
}

type GridCell={x:number;y:number;row:number};
type GridBlock={width:number;height:number;cells:GridCell[];rail?:number};
function cellStarts(sizes:readonly number[],gap:number){
  const starts=[0];
  for(const size of sizes)starts.push(starts.at(-1)!+size+gap);
  return starts;
}

function placeGrid(rows:readonly MeasuredTopic[],scale:number,spacing:number){
  const blocks=new Map<MeasuredTopic,GridBlock>(),verticalGap=gridLevelGap(scale,spacing),horizontalGap=(14+spacing)*scale;
  for(let i=rows.length-1;i>=0;i--){
    const parent=rows[i],children=parent.children;
    if(!children.length){blocks.set(parent,{width:parent.size.width,height:parent.size.height,cells:[]});continue;}
    const columns=Math.min(4,Math.ceil(Math.sqrt(children.length)));
    const widths:number[]=[],heights:number[]=[];
    const childBlocks=children.map(child=>blocks.get(child)!);
    childBlocks.forEach((child,j)=>{
      const col=j%columns,row=Math.floor(j/columns);
      widths[col]=Math.max(widths[col]??0,child.width);
      heights[row]=Math.max(heights[row]??0,child.height);
    });
    const xs=cellStarts(widths,horizontalGap),ys=cellStarts(heights,verticalGap);
    const gridWidth=xs.at(-1)!-horizontalGap,railSize=heights.length>1?horizontalGap:0;
    const width=Math.max(parent.size.width,gridWidth+railSize),height=parent.size.height+ys.at(-1)!;
    const start=(width-gridWidth-railSize)/2+railSize;
    const rail=railSize?start-railSize/2-width/2:undefined;
    const cells=childBlocks.map((child,j)=>{
      const column=j%columns,row=Math.floor(j/columns);
      return {x:start+xs[column]+(widths[column]-child.width)/2,y:parent.size.height+verticalGap+ys[row],row};
    });
    blocks.set(parent,{width,height,cells,rail});
  }
  const root=rows[0];
  root.x=-root.size.width/2;root.y=-root.size.height/2;
  for(const parent of rows){
    const block=blocks.get(parent)!,left=parent.x+(parent.size.width-block.width)/2;
    parent.gridRail=block.rail;
    parent.children.forEach((child,i)=>{
      const cell=block.cells[i],width=blocks.get(child)!.width;
      child.x=left+cell.x+(width-child.size.width)/2;
      child.y=parent.y+cell.y;child.gridRow=cell.row;
    });
  }
}

function placeFishbone(rows:readonly MeasuredTopic[],scale:number,spacing:number){
  const root=rows[0],run=fishboneRun(scale,spacing),indent=fishboneIndent(scale,spacing);
  const gap=(36+spacing)*scale,lift=(46+spacing*.75)*scale;
  root.x=-root.size.width/2;root.y=-root.size.height/2;
  let axis=root.x-gap,out=lift,branch=0,extent=0;
  for(let i=1;i<rows.length;i++){
    const row=rows[i],{width,height}=row.size,inset=(row.depth-1)*indent;
    if(row.branch!==branch){
      axis-=run+extent+gap;out=lift;branch=row.branch;extent=0;
    }
    row.x=axis-run-inset-width;
    row.y=branchLane(branch)<0?-out-height:out;
    out+=height+spacing*scale;
    extent=Math.max(extent,inset+width);
  }
}

function placeTimeline(rows:readonly MeasuredTopic[],scale:number,spacing:number){
  const root=rows[0],heights:number[]=[],gap=(14+spacing)*scale;
  for(const {depth,size} of rows)heights[depth]=Math.max(heights[depth]??0,size.height);
  const offsets=[0,(36+spacing)*scale+(heights[1]??0)/2];
  for(let i=2;i<heights.length;i++)offsets[i]=offsets[i-1]+(heights[i-1]+heights[i])/2+gap;
  let left=-root.size.width/2;
  for(const row of rows){
    const side=branchLane(row.branch),depth=row.depth;
    row.x=left;row.y=side*offsets[depth]-row.size.height/2;
    if(depth>1)row.timelineRail=side*(offsets[depth-1]+heights[depth-1]/2+gap/2);
    left+=row.size.width+(24+spacing)*scale;
  }
}

export function structuredLayout(map:MindMap,layout:StructuredMindLayout,measure:Measure,scale:number,spacing:number):readonly LocalTopic[]{
  const rows=visibleTree(map,measure);
  let matrixLayout:MatrixLayout|undefined;
  switch(layout){
    case "tree":placeRows(rows,treeIndent(scale,spacing),spacing*scale);break;
    case "logic":placeLevels(rows,false,logicLevelGap(scale,spacing),spacing*scale,true);break;
    case "org":placeLevels(rows,true,(26+spacing)*scale,spacing*scale);break;
    case "bracket":placeLevels(rows,false,(54+spacing)*scale,spacing*scale);break;
    case "tree-table":placeRows(rows,0,(18+spacing/2)*scale);break;
    case "grid":placeGrid(rows,scale,spacing);break;
    case "fishbone":placeFishbone(rows,scale,spacing);break;
    case "timeline":placeTimeline(rows,scale,spacing);break;
    case "matrix":matrixLayout=placeMatrix(rows,scale,spacing);break;
  }
  const fishbone=layout==="fishbone",mirror=fishbone&&map.fishboneDirection==="right";
  return rows.map(({topic,depth,branch,parent,x,y,gridRow,gridRail,matrixAddress,timelineRail,size:{width,height,lines,fontSize,checkLabelWidth}})=>({
    topic,depth,branch,parent,side:fishbone&&!mirror&&depth>0?"left":"right",
    box:{at:{x:mirror?-x-width:x,y},width,height,rotation:0},lines,fontSize,checkLabelWidth,gridRow,gridRail,
    ...(matrixAddress?{matrixAddress}:{}),...(matrixLayout&&!depth?{matrixLayout}:{}),
    ...(timelineRail===undefined?{}:{timelineRail}),
  }));
}
