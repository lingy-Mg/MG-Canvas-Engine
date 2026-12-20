import {isRecord} from "../core/document.ts";
import {localToWorld} from "../core/geometry.ts";
import {fitsTable,MAX_CELL_TEXT,validCellStyle,validTableWeights} from "../core/table.ts";
import type {CellStyle,TableCell,TableObject} from "../core/table.ts";
import {tablePrimitives} from "../scene/table-layout.ts";
import {CommandError} from "./command-error.ts";
import {tableGrid} from "./table-geometry.ts";

function invalid(message:string):never{throw new CommandError("INVALID",message);}
function style(value:unknown,path:string):CellStyle|undefined{
  if(value===undefined||validCellStyle(value))return value;
  invalid(path+": expected table style, e.g. {background:'#17324D',color:'#FFFFFF',fontWeight:700,align:'left'}");
}
function readCell(raw:unknown,row:number,col:number,header?:CellStyle):TableCell{
  const cell=typeof raw==="string"?{text:raw}:raw,path="cells["+row+"]["+col+"]";
  if(!isRecord(cell)||typeof cell.text!=="string"||cell.text.length>MAX_CELL_TEXT||
      Object.keys(cell).some(k=>k!=="text"&&k!=="style"))
    invalid(path+": expected a string or {text,style?}, up to "+MAX_CELL_TEXT+" characters. Put formatting inside style.");
  const appearance=style(cell.style,path+".style");
  return header?{text:cell.text,style:{...header,...appearance}}:cell as TableCell;
}

export function reportTable(id:string,op:Record<string,unknown>):TableObject{
  const {x,y,width,cells,columnWeights,rowHeights,minRowHeight=32}=op;
  if(typeof x!=="number"||typeof y!=="number"||!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||
    typeof width!=="number"||!Number.isSafeInteger(width)||width<1||
    typeof minRowHeight!=="number"||!Number.isSafeInteger(minRowHeight)||minRowHeight<1)
    invalid("Expected integer x,y, positive integer width and minRowHeight");
  if(!Array.isArray(cells)||!Array.isArray(cells[0])||!fitsTable(cells.length,cells[0].length))
    invalid("Expected a nonempty cells matrix, at most 256 per axis and 10000 cells");
  const cols=cells[0].length,body=style(op.style,"style"),header=style(op.headerStyle,"headerStyle");
  if(columnWeights!==undefined&&!validTableWeights(columnWeights,cols))
    invalid("columnWeights must have "+cols+" positive numbers, one per column");
  if(rowHeights!==undefined){
    if(op.minRowHeight!==undefined)invalid("Use either rowHeights or minRowHeight");
    if(!Array.isArray(rowHeights)||rowHeights.length!==cells.length||rowHeights.some(h=>!Number.isSafeInteger(h)||h<1))
      invalid("rowHeights must have "+cells.length+" positive integers, one minimum per row");
  }
  const rows=cells.map((row,r)=>{
    if(!Array.isArray(row)||row.length!==cols)invalid("cells["+r+"]: expected "+cols+" columns");
    return row.map((value,c)=>readCell(value,r,c,r===0?header:undefined));
  });
  const height=Array.isArray(rowHeights)?rowHeights.reduce((sum,h)=>sum+h,0):rows.length*minRowHeight;
  if(!Number.isSafeInteger(height))invalid("Total table height must be a safe integer");
  return fitTableRows({id,kind:"table",at:{x,y},width,height,rotation:0,cells:rows,
    ...(Array.isArray(rowHeights)?{rowWeights:rowHeights}:{}),
    ...(body?{style:body}:{}),...(columnWeights?{columnWeights:columnWeights as number[]}:{})});
}

/** Match the full export layout, including line breaks, per-cell fonts and vertical padding.
 * Preserve existing space, column widths, and the top-left corner even on a rotated table. */
export function fitTableRows(table:TableObject):TableObject{
  const {rowEdges}=tableGrid(table);
  const heights=table.cells.map((_,i)=>rowEdges[i+1]-rowEdges[i]);
  let grew=false;
  for(const p of tablePrimitives(table)){
    if(p.kind!=="textBlock"||!p.cell)continue;
    const row=p.cell.row,needed=Math.ceil(p.lines.length*p.fontSize*1.4+8);
    if(needed>heights[row]+1e-6){heights[row]=needed;grew=true;}
  }
  if(!grew)return table;
  const height=heights.reduce((sum,n)=>sum+n,0);
  const center=localToWorld({x:table.width/2,y:height/2},table);
  const at=table.rotation?{x:center.x-table.width/2,y:center.y-height/2}:table.at;
  return {...table,at,height,rowWeights:heights};
}
