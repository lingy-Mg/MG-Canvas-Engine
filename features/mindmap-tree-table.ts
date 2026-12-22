import type {Box} from "../core/geometry.ts";
import {gridCeiling} from "../core/grid-metrics.ts";
import type {MeasuredTopic} from "./mindmap-structures.ts";
import {estimatedTextWidth,normalizeBreaks,textRows} from "./text-layout.ts";

type TableLabel=Readonly<{box:Box;lines:readonly string[];fontSize:number;header?:true}>;
export type TreeTableLayout=Readonly<{top:number;headerBottom:number;edges:readonly number[];columnIds:readonly string[];labels:readonly TableLabel[]}>;

export function measureTreeTable(rows:readonly MeasuredTopic[],scale:number){
  const columns=rows[0].topic.structureData?.columns;
  if(!columns?.length)return;
  const fontSize=13*scale,pad=10*scale;
  const measuredWidth=(text:string)=>normalizeBreaks(text).split("\n").reduce((width,line)=>Math.max(width,estimatedTextWidth(line,fontSize)),0);
  const widths=columns.map(col=>Math.max(112*scale,measuredWidth(col.title)+2*pad));
  for(const row of rows)columns.forEach((column,i)=>{
    const value=row.topic.structureData?.cells?.[column.id];
    if(value)widths[i]=Math.max(widths[i],measuredWidth(value)+2*pad);
  });
  const bounded=widths.map(width=>Math.min(width,248*scale));
  const wrap=(value:string,index:number)=>textRows(value,bounded[index]-2*pad,fontSize,{wordWrap:true});
  const heights=(lines:readonly string[])=>lines.length*fontSize*1.35+2*pad;
  const header=columns.map((col,i)=>wrap(col.title,i));
  const headerHeight=Math.max(34*scale,...header.map(heights));
  const data=rows.map(row=>{
    const values=columns.map((col,i)=>{
      const text=row.topic.structureData?.cells?.[col.id];return text?wrap(text,i):[];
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
    return {top,headerBottom,edges,columnIds:columns.map(column=>column.id),labels};
  };
}
