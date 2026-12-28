import {MAX_TOPIC_STROKE,type Id,type MindMap,type StructuredMindLayout,type Topic} from "../core/document.ts";
import type {Box,Point} from "../core/geometry.ts";
import {halfGridGap} from "../core/grid-metrics.ts";
import type {MindStructureOptions} from "../core/mind-structure.ts";
import type {LocalTopic,TopicSize} from "./mindmap-layout.ts";
import {branchLane,placeTimeline} from "./mindmap-timeline.ts";
import type {TimelineAxis} from "./mindmap-timeline.ts";

export type MeasuredTopic={
  topic:Topic;size:TopicSize;depth:number;branch:number;parent?:Id;
  children:MeasuredTopic[];x:number;y:number;gridRow?:number;gridRail?:number;
  timelineRail?:number;timelineMark?:number;timelineAxis?:TimelineAxis;timelineSide?:-1|1;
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
export const gridLevelGap=(scale:number,spacing:number)=>halfGridGap((30+spacing)*scale);
export const orgLevelGap=(scale:number,spacing:number)=>halfGridGap((26+spacing)*scale);
export const fishboneRun=(rise:number)=>rise/2;
export const fishboneLane=(flow:MindStructureOptions["fishboneFlow"],branch:number): -1|1 =>
  flow==="above"?-1:flow==="below"?1:branchLane(branch);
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

function placeRows(rows:readonly MeasuredTopic[],indent:number,gap:number,scale:number){
  const root=rows[0],left=-root.size.width/2;
  let top=-root.size.height/2,previous:MeasuredTopic|undefined;
  const childGap=Math.min(gap,halfGridGap(gap*.7)),groupGap=gap+Math.min(gap,halfGridGap(gap/2));
  for(const row of rows){
    if(previous){
      // Keep a heading close to its first item. Leave a break when the outline returns to a parent level.
      const clearance=((previous.topic.appearance?.strokeWidth??0)+(row.topic.appearance?.strokeWidth??0))/2+scale;
      const step=row.depth>previous.depth?childGap:row.depth===previous.depth?gap:groupGap;
      top+=previous.size.height+Math.max(clearance,step);
    }
    row.x=left+row.depth*indent;
    row.y=top;
    previous=row;
  }
}

// An embedded structure occupies its entire frame but connects at the visible root.
function anchor({size}:MeasuredTopic,cross:"x"|"y"){
  return cross==="x"?size.branchCenterX??size.width/2:size.branchCenterY??size.height/2;
}

/** Pack siblings around the middle child (logic) or the outer two child anchors. */
function subtreeSpans(rows:readonly MeasuredTopic[],cross:"x"|"y",gap:number,median=false,minDepth=0){
  const across=cross==="x"?"width":"height";
  const spans=new Map<MeasuredTopic,{before:number;after:number}>();
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i];
    if(row.depth<minDepth)continue;
    const children=row.children,here=anchor(row,cross);
    let end=0;
    for(const child of children){
      const {before,after}=spans.get(child)!;
      child[cross]=end+before;
      end+=before+after+gap;
    }
    const span=children.length?end-gap:0;
    const inset=median?Math.floor((children.length-1)/2):0;
    const middle=children.length?(children[inset][cross]+children[children.length-1-inset][cross])/2:0;
    for(const child of children)child[cross]-=middle;
    spans.set(row,{before:Math.max(here,middle),after:Math.max(row.size[across]-here,span-middle)});
  }
  return spans;
}

// A contour runs along aligned levels, or along the actual widths of a bracket diagram.
// Store cross-axis positions as differences so moving an entire subtree costs one adjustment.
type Step={end:number;delta:number;next?:Step};
type Edge={head:Step;tail:Step;last:number};
type Profile={low:Edge;high:Edge};

function prepend(edge:Edge|undefined,end:number,value:number):Edge{
  const head={end,delta:value,next:edge?.head};
  if(!edge)return {head,tail:head,last:value};
  edge.head.delta-=value;
  edge.head=head;
  return edge;
}
function offset(edge:Edge,by:number){
  edge.head.delta+=by;
  edge.last+=by;
}
function extend(edge:Edge,rest:Step,start:number,source:Edge){
  rest.delta=start-edge.last;
  edge.tail.next=rest;
  edge.tail=source.tail;
  edge.last=source.last;
}

// Only the facing edges constrain the next sibling. Each scan discards at least one
// interior step. Reuse the exposed tail of the longer edge, keeping total work linear.
function joinProfiles(group:Profile,next:Profile,gap:number){
  let a:Step|undefined=group.high.head,b:Step|undefined=next.low.head;
  let high=a.delta,low=b.delta,move=high-low;
  while(a&&b){
    move=Math.max(move,high-low);
    const end=Math.min(a.end,b.end);
    if(a.end===end){a=a.next;high+=a?.delta??0;}
    if(b.end===end){b=b.next;low+=b?.delta??0;}
  }
  move+=gap;
  offset(next.low,move);offset(next.high,move);
  if(a)extend(next.high,a,high,group.high);
  if(b)extend(group.low,b,low+move,next.low);
  group.high=next.high;
  return move;
}

function placeSubtrees(rows:readonly MeasuredTopic[],cross:"x"|"y",gap:number,median=false,bracket=false){
  const contours=new Map<MeasuredTopic,Profile>();
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i],children=row.children;
    let group:Profile|undefined;
    for(const child of children){
      const profile=contours.get(child)!;
      child[cross]=group?joinProfiles(group,profile,gap):0;
      group??=profile;
    }
    if(group){
      const inset=median?Math.floor((children.length-1)/2):0;
      const middle=(children[inset][cross]+children[children.length-1-inset][cross])/2;
      for(const child of children)child[cross]-=middle;
      offset(group.low,-middle);offset(group.high,-middle);
    }
    const end=bracket?row.x+row.size.width:row.depth,here=anchor(row,cross);
    contours.set(row,{low:prepend(group?.low,end,-here),high:prepend(group?.high,end,row.size[cross==="x"?"width":"height"]-here)});
  }
  for(const row of rows){
    const mid=row[cross];
    row[cross]=mid-anchor(row,cross);
    for(const child of row.children)child[cross]+=mid;
  }
}

function placeLevels(rows:readonly MeasuredTopic[],vertical:boolean,levelGap:number,gap:number){
  const along=vertical?"height":"width",axis=vertical?"y":"x",cross=vertical?"x":"y";
  placeSubtrees(rows,cross,gap,!vertical);
  const bands:number[]=[];
  for(const {depth,size} of rows)bands[depth]=Math.max(bands[depth]??0,size[along]);
  const starts=[-bands[0]/2];
  for(let i=1;i<bands.length;i++)starts[i]=starts[i-1]+bands[i-1]+levelGap;
  for(const row of rows)row[axis]=starts[row.depth];
}

function placeBrackets(rows:readonly MeasuredTopic[],gap:number,siblingGap:number){
  const root=rows[0];
  root.x=-root.size.width/2;
  for(const row of rows)for(const child of row.children)child.x=row.x+row.size.width+gap;
  placeSubtrees(rows,"y",siblingGap,false,true);
}

type GridCell={x:number;y:number;row:number};
type GridBlock={width:number;height:number;anchor:number;cells:GridCell[];rail?:number};
function cellStarts(sizes:readonly number[],gap:number){
  const starts=[0];
  for(const size of sizes)starts.push(starts.at(-1)!+size+gap);
  return starts;
}

function placeGrid(rows:readonly MeasuredTopic[],scale:number,spacing:number,gap:number,settings:MindStructureOptions|undefined){
  const blocks=new Map<MeasuredTopic,GridBlock>(),verticalGap=gridLevelGap(scale,spacing),horizontalGap=Math.max((14+spacing)*scale,gap+6*scale);
  const align=settings?.gridAlignment==="left"?0:settings?.gridAlignment==="right"?1:.5;
  for(let i=rows.length-1;i>=0;i--){
    const parent=rows[i],children=parent.children;
    const edge=anchor(parent,"x")+(parent.size.branchWidth??parent.size.width)*(align-.5);
    if(!children.length){blocks.set(parent,{width:parent.size.width,height:parent.size.height,anchor:edge,cells:[]});continue;}
    // Use the measured subtree footprint, including asymmetrical card alignment. On automatic
    // grids prefer a compact landscape frame. An explicit number of columns always wins.
    const childBlocks=children.map(child=>blocks.get(child)!);
    function measureGrid(columns:number){
      const leading:number[]=[],trailing:number[]=[],heights:number[]=[];
      childBlocks.forEach((child,j)=>{
        const col=j%columns,row=Math.floor(j/columns);
        leading[col]=Math.max(leading[col]??0,child.anchor);
        trailing[col]=Math.max(trailing[col]??0,child.width-child.anchor);
        heights[row]=Math.max(heights[row]??0,child.height);
      });
      const widths=leading.map((left,i)=>left+trailing[i]);
      const xs=cellStarts(widths,horizontalGap),ys=cellStarts(heights,verticalGap);
      const gridWidth=xs.at(-1)!-horizontalGap,railSize=heights.length>1?horizontalGap:0;
      const width=Math.max(parent.size.width,gridWidth+railSize),height=parent.size.height+ys.at(-1)!;
      return {columns,leading,xs,ys,gridWidth,railSize,width,height,span:Math.max(width,height*1.5)};
    }
    let best=measureGrid(Math.min(children.length,settings?.gridColumns??Math.min(4,Math.ceil(Math.sqrt(children.length)))));
    if(settings?.gridColumns===undefined&&children.length>=4){
      for(let count=2;count<=4;count++){
        if(count===best.columns)continue;
        const option=measureGrid(count);
        if(option.span<best.span)best=option;
      }
    }
    const {columns,leading,xs,ys,gridWidth,railSize,width,height}=best;
    const start=(width-gridWidth-railSize)/2+railSize;
    const rail=railSize?start-railSize/2-width/2:undefined;
    const cells=childBlocks.map((child,j)=>{
      const column=j%columns,row=Math.floor(j/columns);
      return {x:start+xs[column]+leading[column]-child.anchor,y:parent.size.height+verticalGap+ys[row],row};
    });
    blocks.set(parent,{width,height,anchor:(width-parent.size.width)/2+edge,cells,rail});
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

/** A category caps each diagonal. Its causes tap the rib, with their own subtrees growing towards the tail. */
function placeFishbone(rows:readonly MeasuredTopic[],scale:number,spacing:number,gap:number,flow:MindStructureOptions["fishboneFlow"]){
  const root=rows[0],pairGap=logicLevelGap(scale,spacing),step=gridLevelGap(scale,spacing);
  const clearance=halfGridGap((20+spacing/2)*scale),lift=halfGridGap((70+spacing)*scale);
  const spans=subtreeSpans(rows,"y",gap,false,2);
  root.x=-root.size.width/2;root.y=-root.size.height/2;
  let left=root.x,limit=root.x,join=left;
  for(let i=1;i<rows.length;i++){
    const row=rows[i],{width,height}=row.size,here=anchor(row,"y");
    if(row.depth===1){
      const lane=fishboneLane(flow,row.branch),paired=!flow||flow==="paired";
      if(!paired||lane<0){
        // A tall cap protrudes past its diagonal on the side facing the head.
        // Either its projection or the previous pair's left edge is enough.
        const below=paired?root.children[row.branch+1]:undefined;
        const overhang=lane>0?height-here:Math.max(here,below?below.size.height-anchor(below,"y"):0);
        join=Math.max(left,limit-fishboneRun(overhang))-pairGap;
      }
      let out=clearance;
      // The first cause is nearest its category. Reserve room for all descendants
      // before setting the angle and the height of the category label.
      for(let j=row.children.length-1;j>=0;j--){
        const child=row.children[j],{before,after}=spans.get(child)!;
        child.y=lane<0?-out-after:out+before;
        out+=before+after;
        child.x=join-fishboneRun(out)-clearance-child.size.width;
        out+=gap;
      }
      const rise=Math.max(lift,out+(lane<0?height-here:here));
      row.x=join-fishboneRun(rise)-width;
      row.y=lane*rise-here;
    }else{
      for(const child of row.children){
        child.x=row.x-step-child.size.width;
        child.y+=row.y;
      }
      row.y-=here;
    }
    // Project the nearest corner back onto the shaft. The next pair clears both
    // sides without paying for the full horizontal run of a long diagonal.
    left=Math.min(left,row.x);
    limit=Math.min(limit,row.x+fishboneRun(Math.min(Math.abs(row.y),Math.abs(row.y+height))));
  }
}

export function structuredLayout(map:MindMap,layout:StructuredMindLayout,measure:Measure,scale:number,spacing:number):readonly LocalTopic[]{
  const axes=structureAxes(map),vertical=axes==="vertical";
  const rows=visibleTree(map,vertical?(topic,depth)=>{
    const size=measure(topic,depth);return {...size,width:size.height,height:size.width};
  }:measure);
  // Custom stroke widths are in canvas units, including on a half-size map.
  const gap=spacing*scale>=MAX_TOPIC_STROKE+scale?spacing*scale:
    rows.reduce((n,row)=>Math.max(n,(row.topic.appearance?.strokeWidth??0)+scale),spacing*scale);
  switch(layout){
    case "tree":placeRows(rows,treeIndent(scale,spacing),gap,scale);break;
    case "logic":placeLevels(rows,false,logicLevelGap(scale,spacing),gap);break;
    case "org":placeLevels(rows,true,orgLevelGap(scale,spacing),gap);break;
    case "bracket":placeBrackets(rows,gridLevelGap(scale,spacing),gap);break;
    case "grid":placeGrid(rows,scale,spacing,gap,map.structureOptions);break;
    case "fishbone":placeFishbone(rows,scale,spacing,gap,map.structureOptions?.fishboneFlow);break;
    case "timeline":placeTimeline(rows,scale,spacing,map.structureOptions);break;
  }
  const fishbone=layout==="fishbone",mirror=fishbone&&map.fishboneDirection==="right";
  return rows.map(({topic,depth,branch,parent,x,y,gridRow,gridRail,timelineRail,timelineMark,timelineAxis,timelineSide,size:{width,height,lines,fontSize,checkLabelWidth,fold,timelineDateHeight}})=>({
    topic,depth,branch,parent,side:depth>0&&(fishbone&&!mirror||axes==="reverse-x"||axes==="reverse-y")?"left":"right",
    box:structureBox({at:{x:mirror?-x-width:x,y},width,height,rotation:0},axes),lines,fontSize,checkLabelWidth,fold,gridRow,gridRail,
    ...(timelineRail===undefined?{}:{timelineRail}),
    ...(timelineSide===undefined?{}:{timelineSide}),
    ...(timelineMark===undefined?{}:{timelineMark}),...(timelineAxis?{timelineAxis}:{}),
    ...(timelineDateHeight===undefined?{}:{timelineDateHeight}),
  }));
}
