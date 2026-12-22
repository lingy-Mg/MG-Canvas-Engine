import type {Id,MindMap,StructuredMindLayout,Topic} from "../core/document.ts";
import type {Box,Point} from "../core/geometry.ts";
import {halfGridGap} from "../core/grid-metrics.ts";
import type {MindStructureOptions} from "../core/mind-structure.ts";
import type {LocalTopic,TopicSize} from "./mindmap-layout.ts";
import {placeMatrix} from "./mindmap-matrix.ts";
import type {MatrixAddress,MatrixLayout} from "./mindmap-matrix.ts";
import {branchLane,placeTimeline} from "./mindmap-timeline.ts";
import type {TimelineAxis} from "./mindmap-timeline.ts";
import {measureTreeTable} from "./mindmap-tree-table.ts";

export type MeasuredTopic={
  topic:Topic;size:TopicSize;depth:number;branch:number;parent?:Id;
  children:MeasuredTopic[];x:number;y:number;gridRow?:number;gridRail?:number;matrixAddress?:MatrixAddress;
  timelineRail?:number;timelineMark?:number;timelineAxis?:TimelineAxis;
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

export const treeIndent=(scale:number,spacing:number)=>halfGridGap((27+spacing/3)*scale);
export const treeTableStep=(scale:number,spacing:number)=>(16+spacing/5)*scale;
export const gridLevelGap=(scale:number,spacing:number)=>halfGridGap((30+spacing)*scale);
export const fishboneRun=(scale:number,spacing:number)=>halfGridGap((58+spacing*.85)*scale);
export const fishboneIndent=(scale:number,spacing:number)=>halfGridGap((28+spacing/4)*scale);
export const logicLevelGap=(scale:number,spacing:number)=>halfGridGap((36+spacing)*scale);

type StructureAxes="normal"|"reverse-x"|"reverse-y"|"vertical";
export function structureAxes(map:MindMap):StructureAxes{
  const settings=map.structureOptions;
  switch(map.layout){
    case "tree":return settings?.treeDirection==="left"?"reverse-x":"normal";
    case "logic":return settings?.logicDirection==="left"?"reverse-x":"normal";
    case "bracket":return settings?.bracketDirection==="left"?"reverse-x":"normal";
    case "org":return settings?.orgDirection==="up"?"reverse-y":"normal";
    case "timeline":return settings?.timelineFlow==="vertical"?"vertical":"normal";
    default:return "normal";
  }
}
export function structurePoint({x,y}:Point,axes:StructureAxes):Point{
  if(axes==="vertical")return {x:y,y:x};
  return {x:axes==="reverse-x"?-x:x,y:axes==="reverse-y"?-y:y};
}
export function structureBox(box:Box,axes:StructureAxes):Box{
  if(axes==="normal")return box;
  const {at:{x,y},width,height}=box;
  if(axes==="vertical")return {...box,at:{x:y,y:x},width:height,height:width};
  return {...box,at:axes==="reverse-x"?{x:-x-width,y}:{x,y:-y-height}};
}

function placeRows(rows:readonly MeasuredTopic[],indent:number,gap:number){
  const root=rows[0],left=-root.size.width/2;
  let top=-root.size.height/2;
  for(const row of rows){
    row.x=left+row.depth*indent;
    row.y=top;
    top+=row.size.height+(row.children.length?halfGridGap(gap):gap);
  }
}

/** Allocate disjoint space for sibling subtrees along their shared axis. */
function placeSubtrees(rows:readonly MeasuredTopic[],cross:"x"|"y",gap:number,center:"span"|"median"|"ends"){
  const across=cross==="x"?"width":"height";
  const anchor=(row:MeasuredTopic)=>center==="ends"?(row.size.branchCenterY??row.size.height/2):row.size[across]/2;
  const spans=new Map<MeasuredTopic,{before:number;after:number}>();
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i],children=row.children,here=anchor(row);
    let end=0;
    for(const child of children){
      const {before,after}=spans.get(child)!;
      child[cross]=end+before;
      end+=before+after+gap;
    }
    const span=children.length?end-gap:0;
    let middle=span/2;
    if(center==="ends"&&children.length){
      middle=(children[0][cross]+children.at(-1)![cross])/2;
    }else if(center==="median"&&children.length){
      const index=(children.length-1)/2;
      middle=(children[Math.floor(index)][cross]+children[Math.ceil(index)][cross])/2;
    }
    for(const child of children)child[cross]-=middle;
    spans.set(row,{before:Math.max(here,middle),after:Math.max(row.size[across]-here,span-middle)});
  }
  for(const row of rows){
    const mid=row[cross];
    row[cross]=mid-anchor(row);
    for(const child of row.children)child[cross]+=mid;
  }
}

function placeLevels(rows:readonly MeasuredTopic[],vertical:boolean,levelGap:number,gap:number,centerOnChildren=false){
  const along=vertical?"height":"width",axis=vertical?"y":"x",cross=vertical?"x":"y";
  placeSubtrees(rows,cross,gap,centerOnChildren?"median":"span");
  const bands:number[]=[];
  for(const {depth,size} of rows)bands[depth]=Math.max(bands[depth]??0,size[along]);
  const starts=[-bands[0]/2];
  for(let i=1;i<bands.length;i++)starts[i]=starts[i-1]+bands[i-1]+levelGap;
  for(const row of rows)row[axis]=starts[row.depth];
}

function placeBrackets(rows:readonly MeasuredTopic[],scale:number,spacing:number){
  placeSubtrees(rows,"y",spacing*scale,"ends");
  const root=rows[0],gap=gridLevelGap(scale,spacing);
  root.x=-root.size.width/2;
  for(const row of rows)for(const child of row.children)child.x=row.x+row.size.width+gap;
}

type GridCell={x:number;y:number;row:number};
type GridBlock={width:number;height:number;cells:GridCell[];rail?:number};
function cellStarts(sizes:readonly number[],gap:number){
  const starts=[0];
  for(const size of sizes)starts.push(starts.at(-1)!+size+gap);
  return starts;
}

function placeGrid(rows:readonly MeasuredTopic[],scale:number,spacing:number,settings:MindStructureOptions|undefined){
  const blocks=new Map<MeasuredTopic,GridBlock>(),verticalGap=gridLevelGap(scale,spacing),horizontalGap=(14+spacing)*scale;
  const align=settings?.gridAlignment==="left"?0:settings?.gridAlignment==="right"?1:.5;
  for(let i=rows.length-1;i>=0;i--){
    const parent=rows[i],children=parent.children;
    if(!children.length){blocks.set(parent,{width:parent.size.width,height:parent.size.height,cells:[]});continue;}
    const columns=Math.min(children.length,settings?.gridColumns??Math.min(4,Math.ceil(Math.sqrt(children.length))));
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
      return {x:start+xs[column]+(widths[column]-child.width)*align,y:parent.size.height+verticalGap+ys[row],row};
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
  const gap=halfGridGap((36+spacing)*scale),lift=halfGridGap((46+spacing*.75)*scale);
  root.x=-root.size.width/2;root.y=-root.size.height/2;
  let axis=root.x-gap,out=lift,branch=0,extent=0;
  for(let i=1;i<rows.length;i++){
    const row=rows[i],{width,height}=row.size,inset=(row.depth-1)*indent;
    if(row.branch!==branch){
      axis-=run+extent+gap;out=lift;branch=row.branch;extent=0;
    }
    row.x=axis-run-inset-width;
    row.y=branchLane(branch)<0?-out-height:out;
    out+=height+(row.children.length?halfGridGap(spacing*scale):spacing*scale);
    extent=Math.max(extent,inset+width);
  }
}

export function structuredLayout(map:MindMap,layout:StructuredMindLayout,measure:Measure,scale:number,spacing:number,source=map):readonly LocalTopic[]{
  const axes=structureAxes(map),vertical=axes==="vertical";
  const rows=visibleTree(map,vertical?(topic,depth)=>{
    const size=measure(topic,depth);return {...size,width:size.height,height:size.width};
  }:measure);
  let matrixLayout:MatrixLayout|undefined;
  const treeTable=layout==="tree-table"?measureTreeTable(rows,scale):undefined;
  switch(layout){
    case "tree":placeRows(rows,treeIndent(scale,spacing),spacing*scale);break;
    case "logic":placeLevels(rows,false,logicLevelGap(scale,spacing),spacing*scale,true);break;
    case "org":placeLevels(rows,true,halfGridGap((26+spacing)*scale),spacing*scale);break;
    case "bracket":placeBrackets(rows,scale,spacing);break;
    case "tree-table":placeRows(rows,0,(18+spacing/2)*scale);break;
    case "grid":placeGrid(rows,scale,spacing,map.structureOptions);break;
    case "fishbone":placeFishbone(rows,scale,spacing);break;
    case "timeline":placeTimeline(rows,scale,spacing,map.structureOptions);break;
    case "matrix":matrixLayout=placeMatrix(rows,source,scale,spacing);break;
  }
  const fishbone=layout==="fishbone",mirror=fishbone&&map.fishboneDirection==="right";
  const treeTableLayout=treeTable?.();
  return rows.map(({topic,depth,branch,parent,x,y,gridRow,gridRail,matrixAddress,timelineRail,timelineMark,timelineAxis,size:{width,height,lines,fontSize,checkLabelWidth,timelineDateHeight}})=>({
    topic,depth,branch,parent,side:depth>0&&(fishbone&&!mirror||axes==="reverse-x"||axes==="reverse-y")?"left":"right",
    box:structureBox({at:{x:mirror?-x-width:x,y},width,height,rotation:0},axes),lines,fontSize,checkLabelWidth,gridRow,gridRail,
    ...(matrixAddress?{matrixAddress}:{}),...(matrixLayout&&!depth?{matrixLayout}:{}),
    ...(treeTableLayout&&!depth?{treeTableLayout}:{}),
    ...(timelineRail===undefined?{}:{timelineRail}),
    ...(timelineMark===undefined?{}:{timelineMark}),...(timelineAxis?{timelineAxis}:{}),
    ...(timelineDateHeight===undefined?{}:{timelineDateHeight}),
  }));
}
