import type { Box,Rect } from "../core/geometry.ts";
import type { TableObject } from "../core/table.ts";
import { cellAppearance, cellRange, defaultCellFontSize, rangeBox } from "../features/table.ts";
import {bandAt,tableGrid} from "../features/table-geometry.ts";
import {cellLineHeight,cellLines,cellPaddingX,cellPaddingY} from "../features/table-text.ts";
import type { Primitive } from "./board.ts";

export function cellTextBox(cell:Box,fontSize:number,lines:number):Box {
  const padX=cellPaddingX(cell.width),padY=cellPaddingY(cell.height);
  const top=Math.max(padY,(cell.height-lines*cellLineHeight(fontSize))/2);
  return {at:{x:cell.at.x+padX,y:cell.at.y+top},width:cell.width-2*padX,height:cell.height-top-padY,rotation:0};
}
/** The viewport is in the unrotated table's world axes. Exports omit it.
 * Always stroke the original grid, even where a cell is only partially visible. */
export function tablePrimitives(table:TableObject,view?:Rect,minFontSize=0,fills:"bands"|"cells"="bands"):Primitive[]{
  const {rowEdges,columnEdges}=tableGrid(table);
  const top=view?bandAt(rowEdges,view.min.y-table.at.y):0;
  const bottom=view?bandAt(rowEdges,view.max.y-table.at.y):rowEdges.length-2;
  const left=view?bandAt(columnEdges,view.min.x-table.at.x):0;
  const right=view?bandAt(columnEdges,view.max.x-table.at.x):columnEdges.length-2;
  const backgrounds:{box:Box;color:string}[]=[],text:Primitive[]=[];
  for(let r=top;r<=bottom;r++){
    const row=table.cells[r];
    // A continuous color band needs just one fill under the grid. An explicit
    // transparent cell breaks the band even if the whole table has a fill.
    for(let c=left;c<=right;){
      const color=row[c].style?.background??table.style?.background;
      const start=c++;
      if(!color||color==="transparent")continue;
      // Print markers belong to individual cells and must stay on the same
      // edge when a contiguous color band is clipped on adjacent sheets.
      while(fills==="bands"&&c<=right&&(row[c].style?.background??table.style?.background)===color)c++;
      const box=rangeBox(table,cellRange({row:r,col:start},{row:r,col:c-1}));
      backgrounds.push({box,color});
    }
    for(let c=left;c<=right;c++){
      const cell=row[c];
      if(!cell.text||(cell.style?.fontSize??table.style?.fontSize??defaultCellFontSize)<minFontSize)continue;
      const style=cellAppearance(table,cell),address={row:r,col:c},box=rangeBox(table,cellRange(address));
      const lines=cellLines(cell,box.width,style);
      text.push({...style,kind:"textBlock",box:cellTextBox(box,style.fontSize,lines.length),lines,textAlign:style.align,
        clip:true,cell:address});
    }
  }
  return [{kind:"tableGrid",box:table,rowEdges,columnEdges,backgrounds},...text];
}
