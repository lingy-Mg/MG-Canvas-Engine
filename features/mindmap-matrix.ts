import type {Id,MindMap} from "../core/document.ts";
import type {Box} from "../core/geometry.ts";
import {gridCeiling,halfGridGap} from "../core/grid-metrics.ts";
import type {MeasuredTopic} from "./mindmap-structures.ts";
import {estimatedTextWidth,textRows} from "./text-layout.ts";
import {matrixBands} from "./mindmap-table-data.ts";

export type MatrixAddress=Readonly<{column:number;row:number}>;
type MatrixLabel=Readonly<{box:Box;title:string;lines:readonly string[];fontSize:number}>;
export type MatrixLayout=Readonly<{columns:readonly number[];rows:readonly number[];labels:readonly MatrixLabel[];
  columnIds:readonly Id[];editableColumns:ReadonlySet<Id>;emptyTopics:ReadonlySet<Id>;rowSlots:readonly number[]}>;

export const matrixIndent=(scale:number,spacing:number)=>halfGridGap((22+spacing/4)*scale);

function edges(start:number,sizes:readonly number[],padding:number){
  const result=[start];
  for(const size of sizes)result.push(result.at(-1)!+size+2*padding);
  return result;
}

export function placeMatrix(topics:readonly MeasuredTopic[],source:MindMap,scale:number,spacing:number):MatrixLayout{
  const root=topics[0],pad=halfGridGap((10+spacing/5)*scale),gap=halfGridGap((5+spacing/3)*scale),indent=matrixIndent(scale,spacing);
  const {bands,byTopic}=matrixBands(source,root.topic.id);
  const headers=topics.filter(row=>row.depth===1).map(row=>row.topic),columnIds=[root.topic.id,...headers.map(topic=>topic.id)];
  const editableColumns=new Set(headers.filter(topic=>!topic.branchStructure).map(topic=>topic.id));
  const cells=topics.filter(row=>row.depth===2),visible=new Set(cells.map(row=>byTopic.get(row.topic.id)!));
  const emptyTopics=new Set(cells.filter(row=>!row.topic.text).map(row=>row.topic.id));
  const rowSlots=bands.flatMap(({id},index)=>!root.topic.collapsed&&(id!==undefined||visible.has(index))?[index]:[]);
  if(!rowSlots.length&&editableColumns.size&&bands.length)rowSlots.push(0);
  const positions=new Map(rowSlots.map((slot,index)=>[slot,index+1]));
  const fontSize=13*scale,labels=rowSlots.map(slot=>{
    const {title}=bands[slot];
    const width=Math.min(240*scale,Math.max(70*scale,estimatedTextWidth(title,fontSize)+18*scale));
    const lines=textRows(title,width-10*scale,fontSize,{wordWrap:true});
    return {width,lines,title,height:Math.max(34*scale,lines.length*fontSize*1.35+12*scale)};
  });
  const widths=[labels.reduce((width,label)=>Math.max(width,label.width),root.size.width)],heights=[root.size.height,...labels.map(label=>label.height)];
  let cell:MatrixAddress={column:0,row:0},cellHeight=0;
  root.matrixAddress=cell;
  for(let i=1;i<topics.length;i++){
    const topic=topics[i],{branch,depth,size}=topic,column=branch+1;
    if(depth===1){
      topic.matrixAddress={column,row:0};
      widths[column]=Math.max(size.width,96*scale);
      heights[0]=Math.max(heights[0],size.height);
      continue;
    }
    if(depth===2){cell={column,row:positions.get(byTopic.get(topic.topic.id)!)!};cellHeight=0;}
    topic.matrixAddress=cell;
    topic.x=(depth-2)*indent;topic.y=cellHeight;
    cellHeight+=size.height+gap;
    widths[column]=Math.max(widths[column],topic.x+size.width);
    heights[cell.row]=Math.max(heights[cell.row],topic.y+size.height);
  }

  // Centering a header in a whole-cell column can only add a half-cell offset.
  for(let i=0;i<widths.length;i++)widths[i]=gridCeiling(widths[i]/scale)*scale;
  for(let i=0;i<heights.length;i++)heights[i]=gridCeiling(heights[i]/scale)*scale;
  const columns=edges(-root.size.width/2-pad,widths,pad),rows=edges(-heights[0]/2-pad,heights,pad);
  for(const topic of topics){
    const {column,row}=topic.matrixAddress!,{size}=topic;
    if(row===0){
      topic.x=columns[column]+pad+(column?(widths[column]-size.width)/2:0);
      topic.y=-size.height/2;
    }else{
      topic.x+=columns[column]+pad;
      topic.y+=rows[row]+pad;
    }
  }
  return {columns,rows,columnIds,editableColumns,emptyTopics,rowSlots,labels:labels.map(({title,lines},i)=>({
    box:{at:{x:columns[0]+pad,y:rows[i+1]+pad},width:widths[0],height:heights[i+1],rotation:0},title,lines,fontSize,
  }))};
}
