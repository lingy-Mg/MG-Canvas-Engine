import type {Id} from "../core/document.ts";
import type {Box} from "../core/geometry.ts";
import {gridCeiling} from "../core/grid-metrics.ts";
import type {MeasuredTopic} from "./mindmap-structures.ts";
import {tableLabelText} from "./mindmap-table-text.ts";

type TableLabel=Readonly<{box:Box;lines:readonly string[];fontSize:number;header?:true}>;
export type TreeTableLayout=Readonly<{top:number;headerBottom:number;edges:readonly number[];columnIds:readonly Id[];labels:readonly TableLabel[];
  rowEdges:readonly number[];topicIds:readonly Id[];fontSize:number}>;

export function measureTreeTable(rows:readonly MeasuredTopic[],scale:number){
  const columns=rows[0].topic.structureData?.columns;
  if(!columns?.length)return;
  const family=rows[0].topic.appearance?.fontFamily,pad=10*scale;
  const heading=tableLabelText(family,700,scale),cell=tableLabelText(family,500,scale),fontSize=cell.fontSize;
  const widths=columns.map(col=>Math.max(112*scale,heading.width(col.title)+2*pad));
  for(const row of rows)columns.forEach((column,i)=>{
    const value=row.topic.structureData?.cells?.[column.id];
    if(value&&widths[i]<248*scale)widths[i]=Math.max(widths[i],cell.width(value)+2*pad);
  });
  const bounded=widths.map(width=>Math.min(width,248*scale));
  const heights=(lines:readonly string[])=>lines.length*fontSize*1.35+2*pad;
  const header=columns.map((col,i)=>heading.wrap(col.title,bounded[i]-2*pad));
  const headerHeight=Math.max(34*scale,...header.map(heights));
  const data=rows.map(row=>{
    const values=columns.map((col,i)=>{
      const text=row.topic.structureData?.cells?.[col.id];return text?cell.wrap(text,bounded[i]-2*pad):[];
    });
    const height=Math.max(row.size.height,gridCeiling(Math.max(...values.map(heights))/scale)*scale);
    if(height!==row.size.height)row.size={...row.size,height};
    return {row,values};
  });
  return ():TreeTableLayout=>{
    const right=rows.reduce((x,row)=>Math.max(x,row.x+row.size.width+pad),-Infinity);
    const edges=[right];for(const width of bounded)edges.push(edges.at(-1)!+width);
    const headerBottom=rows[0].y-pad,top=headerBottom-headerHeight;
    const label=(x:number,y:number,width:number,height:number,lines:readonly string[],heading=false):TableLabel=>({
      box:{at:{x,y},width,height,rotation:0},lines,fontSize,...(heading?{header:true}:{})});
    const left=rows[0].x-pad,labels:TableLabel[]=[label(left,top,right-left,headerHeight,["主题"],true)];
    header.forEach((lines,i)=>labels.push(label(edges[i],top,bounded[i],headerHeight,lines,true)));
    for(const {row,values} of data)values.forEach((lines,i)=>{
      if(lines.length)labels.push(label(edges[i],row.y,bounded[i],row.size.height,lines));
    });
    const rowEdges=[headerBottom];
    rows.forEach(({y,size},i)=>{
      const bottom=y+size.height;
      rowEdges.push(i+1<rows.length?(bottom+rows[i+1].y)/2:bottom+pad);
    });
    return {top,headerBottom,edges,columnIds:columns.map(column=>column.id),labels,rowEdges,topicIds:rows.map(row=>row.topic.id),fontSize};
  };
}
