import type {Box} from "../core/geometry.ts";
import type {MeasuredTopic} from "./mindmap-structures.ts";
import {normalizeBreaks} from "./text-layout.ts";

export type MatrixAddress=Readonly<{column:number;row:number}>;
type MatrixLabel=Readonly<{box:Box;lines:readonly string[];fontSize:number}>;
export type MatrixLayout=Readonly<{columns:readonly number[];rows:readonly number[];labels:readonly MatrixLabel[]}>;

export const matrixIndent=(scale:number,spacing:number)=>(22+spacing/4)*scale;

function edges(start:number,sizes:readonly number[],padding:number){
  const result=[start];
  for(const size of sizes)result.push(result.at(-1)!+size+2*padding);
  return result;
}

export function placeMatrix(topics:readonly MeasuredTopic[],scale:number,spacing:number):MatrixLayout{
  const root=topics[0],pad=(10+spacing/5)*scale,gap=(5+spacing/3)*scale,indent=matrixIndent(scale,spacing);
  const seen=new Map<string,number>(),rowsByName=new Map<string,number[]>();
  const representative:MeasuredTopic[]=[],widths=[root.size.width],heights=[root.size.height];
  let cell:MatrixAddress={column:0,row:0},cellHeight=0;
  root.matrixAddress=cell;
  for(let i=1;i<topics.length;i++){
    const topic=topics[i],{branch,depth,size}=topic,column=branch+1;
    if(depth===1){
      seen.clear();
      topic.matrixAddress={column,row:0};
      widths[column]=Math.max(size.width,96*scale);
      heights[0]=Math.max(heights[0],size.height);
      continue;
    }
    if(depth===2){
      // One occurrence per column can share each row. Repeated entries remain separate topics and rows.
      const name=normalizeBreaks(topic.topic.text).trim(),occurrence=seen.get(name)??0;
      seen.set(name,occurrence+1);
      let matches=rowsByName.get(name);
      if(!matches)rowsByName.set(name,matches=[]);
      if(matches[occurrence]===undefined){
        matches.push(heights.length);
        heights.push(size.height);representative.push(topic);
        widths[0]=Math.max(widths[0],size.width);
      }
      cell={column,row:matches[occurrence]};cellHeight=0;
    }
    topic.matrixAddress=cell;
    topic.x=(depth-2)*indent;topic.y=cellHeight;
    cellHeight+=size.height+gap;
    widths[column]=Math.max(widths[column],topic.x+size.width);
    heights[cell.row]=Math.max(heights[cell.row],topic.y+size.height);
  }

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
  const labels=representative.map(({size},i)=>({
    box:{at:{x:columns[0]+pad,y:rows[i+1]+pad},width:widths[0],height:size.height,rotation:0},
    lines:size.lines,fontSize:size.fontSize,
  }));
  return {columns,rows,labels};
}
