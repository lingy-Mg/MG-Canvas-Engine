import type {TableObject} from "../core/table.ts";
import {normalizeBreaks} from "./text-layout.ts";
import {plainTextWidth} from "./plain-text.ts";
import {cellAppearance,changeCells,rangeEdges,tableLimits,withinTable} from "./table.ts";
import type {CellRange,TableAxis} from "./table.ts";
import {sizeTableBands,tableGrid} from "./table-geometry.ts";
import {cellLineHeight,cellLines,cellPaddingX,cellPaddingY} from "./table-text.ts";

export function tableBands(table:TableObject,axis:TableAxis,range?:CellRange){
  const {top,bottom,left,right}=rangeEdges(table,range);
  const first=axis==="row"?top:left,last=axis==="row"?bottom:right;
  return {first,last,count:last-first+1};
}

/** Report generation only expands rows, while an explicit fit can also reclaim space. */
export function fitRowHeights(table:TableObject,first:number,last:number,mode:"grow"|"fit"):TableObject{
  const {columnEdges,rowEdges}=tableGrid(table);
  return sizeTableBands(table,"row",first,last,r=>{
    let height=mode==="grow"?rowEdges[r+1]-rowEdges[r]:32;
    for(const [c,cell] of table.cells[r].entries()){
      if(!cell.text)continue;
      const style=cellAppearance(table,cell);
      const count=cellLines(cell,columnEdges[c+1]-columnEdges[c],style).length;
      const textHeight=count*cellLineHeight(style.fontSize);
      height=Math.max(height,Math.ceil(textHeight+2*cellPaddingY()));
    }
    return height;
  });
}

/** Size whole rows or columns, even when the selection covers only part of each. */
export function fitTableBands(table:TableObject,axis:TableAxis,range?:CellRange):TableObject{
  const {first,last}=tableBands(table,axis,range);
  if(axis==="row")return fitRowHeights(table,first,last,"fit");
  return sizeTableBands(table,axis,first,last,c=>{
    // Keep a long paragraph from turning into a column several screens wide.
    let width=48;
    for(const row of table.cells){
      const cell=row[c];
      if(!cell.text)continue;
      const style=cellAppearance(table,cell);
      for(const line of normalizeBreaks(cell.text).split("\n")){
        width=Math.max(width,Math.ceil(plainTextWidth(line,style.fontSize,style)+2*cellPaddingX()));
        if(width>=640)return 640;
      }
    }
    return width;
  });
}

function reorder(table:TableObject,axis:TableAxis,order:number[]):TableObject{
  if(order.every((value,i)=>value===i))return table;
  if(table.bindingKeys){
    const key=axis==="row"?"rows":"cols",values=table.bindingKeys[key];
    table={...table,bindingKeys:{...table.bindingKeys,[key]:order.map(i=>values[i])}};
  }
  const permute=<T>(values:readonly T[])=>order.map(i=>values[i]);
  if(axis==="row")return {...table,cells:permute(table.cells),
    ...(table.rowWeights?{rowWeights:permute(table.rowWeights)}:{})};
  return {...table,cells:table.cells.map(row=>permute(row)),
    ...(table.columnWeights?{columnWeights:permute(table.columnWeights)}:{})};
}

export function moveTableBands(table:TableObject,axis:TableAxis,range:CellRange,step:number):TableObject{
  if(!Number.isSafeInteger(step)||!withinTable(table,range.anchor)||!withinTable(table,range.focus))return table;
  const {first,last,count}=tableBands(table,axis,range),{rows,cols}=tableLimits(table);
  const length=axis==="row"?rows:cols;
  if(first+step<0||last+step>=length)return table;
  const order=Array.from({length},(_,i)=>i);
  const moving=order.splice(first,count);
  order.splice(first+step,0,...moving);
  return reorder(table,axis,order);
}

const collator=new Intl.Collator("zh-CN",{numeric:true,sensitivity:"base"});
const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
/** Always move entire records. Blanks stay at the end in both directions.
 * Equal sort keys keep their original order, including numerically equal strings. */
export function sortTableRows(table:TableObject,col:number,direction:"asc"|"desc",keepHeader:boolean):TableObject{
  if(!withinTable(table,{row:0,col}))return table;
  const offset=Number(keepHeader),sign=direction==="asc"?1:-1;
  const keys=table.cells.slice(offset).map((row,i)=>{
    const text=row[col].text.trim(),number=decimal.test(text)?Number(text):NaN;
    return {index:i+offset,text,number,numeric:Number.isFinite(number)};
  });
  keys.sort((a,b)=>{
    if(!a.text||!b.text)return Number(!a.text)-Number(!b.text);
    if(a.numeric!==b.numeric)return a.numeric?-sign:sign;
    return sign*(a.numeric?a.number-b.number:collator.compare(a.text,b.text));
  });
  const order=keys.map(k=>k.index);
  if(keepHeader)order.unshift(0);
  return reorder(table,"row",order);
}

/** Copy the top row or left column as values, retaining destination formatting. */
export function fillTableRange(table:TableObject,range:CellRange,axis:TableAxis):TableObject{
  const {top,left}=rangeEdges(table,range);
  return changeCells(table,range,(cell,r,c)=>{
    const {text}=axis==="row"?table.cells[top][c]:table.cells[r][left];
    return text===cell.text?cell:{...cell,text};
  });
}

export function clearTableFormatting(table:TableObject,range?:CellRange):TableObject{
  const next=changeCells(table,range,cell=>cell.style?{text:cell.text}:cell);
  if(range||!next.style)return next;
  const {style,...plain}=next;
  return plain;
}
