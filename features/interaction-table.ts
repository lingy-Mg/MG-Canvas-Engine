import type {BoardObject} from "../core/document.ts";
import {address,bindCell} from "../core/binding-keys.ts";
import {fitsTable,validCellStyle} from "../core/table.ts";
import type {TableObject} from "../core/table.ts";
import type {Reference} from "../core/interactions.ts";
import type {Operation} from "./interaction-catalog.ts";
import type {Scalar} from "./interaction-script.ts";
import {cellRange,changeCells,createTable,editTableAxis,formatCells,rangeEdges} from "./table.ts";
import {clearTableFormatting,fitTableBands,moveTableBands,sortTableRows} from "./table-arrange.ts";

export type Handle={ref:Reference;axis?:"row"|"col";end?:Reference;group?:string};
export type ScriptArgs={
  handle:(i:number)=>Handle;num:(i:number)=>number;coord:(i:number)=>number;str:(i:number)=>string;
  value:(i:number)=>Scalar;size:number;
};
export function blankTable(rows:number,cols:number,x:number,y:number){
  if(!fitsTable(rows,cols))throw new Error("表格行列应为 1–256，最多一万格");
  return {...createTable({x,y}),width:Math.max(144,cols*110),height:Math.max(48,rows*40),
    cells:Array.from({length:rows},()=>Array.from({length:cols},()=>({text:""})))};
}
function numbered(t:TableObject){
  if(t.bindingKeys)return t;
  const rows=t.cells.map((_,i)=>i),cols=t.cells[0].map((_,i)=>i);
  return {...t,bindingKeys:{rows,cols,next:Math.max(rows.length,cols.length)}};
}
export function bounds(t:TableObject,h:Handle){
  const {ref,axis,end}=h;
  if(ref.id!==t.id||ref.lost||ref.topicId)throw new Error("请指定同一张表");
  const last={row:t.cells.length-1,col:t.cells[0].length-1},start={row:0,col:0};
  if(ref.row===undefined)return cellRange(start,last);
  const p=address(t,ref);
  if(!p)throw new Error("行列已删除");
  if(axis==="row")return cellRange({row:p.row,col:0},{row:p.row,col:last.col});
  if(axis==="col")return cellRange({row:0,col:p.col},{row:last.row,col:p.col});
  const q=end?address(t,end):p;
  if(!q)throw new Error("选区终点已失效");
  return cellRange(p,q);
}
type GridContext={put:(value:BoardObject)=>void;touch:(reads:number,writes?:number)=>void};
export function gridCommand(name:Operation,t:TableObject,a:ScriptArgs,ctx:GridContext):Handle|Scalar|undefined{
  const here=a.handle(0),range=bounds(t,here),{top,left,right,bottom}=rangeEdges(t,range);
  const count=(right-left+1)*(bottom-top+1),rows=t.cells.length,cols=t.cells[0].length;
  const same=(h:Handle)=>bounds(t,h).anchor;
  function at(row:number,col:number,axis?:Handle["axis"],grid=t):Handle{
    const ref=bindCell(grid,row,col);
    if(ref.lost)throw new Error("单元格超出表格范围");
    return {ref,axis};
  }
  function save(next:TableObject|undefined){
    if(!next)throw new Error("超出表格边界或不能删除最后一行或列");
    ctx.put(next);
  }
  switch(name){
    case "table.cell":return at(a.num(1)-1,a.num(2)-1);
    case "table.column":return at(0,a.num(1)-1,"col");
    case "table.row":return at(a.num(1)-1,0,"row");
    case "row.cell":return at(top,same(a.handle(1)).col);
    case "range.between":{
      const end=a.handle(1);same(end);
      if(here.ref.row===undefined||end.ref.row===undefined)throw new Error("请选择两个单元格");
      return {ref:here.ref,end:end.ref};
    }
    case "table.append":case "table.insert":case "column.insert":case "column.append":{
      const axis=name.startsWith("column")?"col":"row",index=name.endsWith("append")?(axis==="row"?rows:cols):a.num(1)-1;
      const next=editTableAxis(numbered(t),axis,index);
      if(!next)throw new Error("无法插入，检查表格限额及位置");
      ctx.touch(0,axis==="row"?cols:rows);
      save(next);return at(axis==="row"?index:0,axis==="col"?index:0,axis,next);
    }
    case "row.remove":case "column.remove":{
      const row=name==="row.remove";ctx.touch(0,row?cols:rows);
      save(editTableAxis(numbered(t),row?"row":"col",row?top:left,true));return;
    }
    case "row.move":case "column.move":{
      const offset=a.num(1),row=name==="row.move",dest=(row?top:left)+offset;
      if(!Number.isSafeInteger(offset)||dest<0||dest>=(row?rows:cols))throw new Error("移动超出表格边界");
      ctx.touch((row?cols:rows)*(1+Math.abs(offset)));
      save(moveTableBands(numbered(t),row?"row":"col",cellRange({row:top,col:left}),offset));return;
    }
    case "table.sort":{
      const direction=a.str(1);
      if(direction!=="asc"&&direction!=="desc"||a.size===3&&typeof a.value(2)!=="boolean")throw new Error("排序方向为 asc 或 desc，保留表头用布尔值");
      ctx.touch(rows*cols);save(sortTableRows(numbered(t),left,direction,a.size===3?a.value(2)===true:true));return;
    }
    case "table.fit":ctx.touch(rows*cols);save(fitTableBands(fitTableBands(t,"col"),"row"));return;
    case "table.find":{
      const text=a.str(1);ctx.touch(rows);
      const matches=t.cells.flatMap((row,i)=>row[left].text===text?[i]:[]);
      if(matches.length!==1)throw new Error(matches.length?"查找结果不唯一":"找不到匹配行");
      return at(matches[0],left,"row");
    }
    case "range.copy":{
      const {row,col}=same(a.handle(1));
      if(row+bottom-top>=rows||col+right-left>=cols)throw new Error("复制超出表格范围");
      ctx.touch(count,count);
      save(changeCells(t,cellRange({row,col},{row:row+bottom-top,col:col+right-left}),(_,r,c)=>t.cells[top+r-row][left+c-col]));return;
    }
    case "range.fill":case "range.clear":{
      const text=name==="range.fill"?String(a.value(1)??""):"";
      ctx.touch(0,count);
      save(changeCells(t,range,c=>c.text===text?c:{...c,text}));return;
    }
    case "range.format":{
      const prop=a.str(1),style={[prop==="fill"?"background":prop]:a.value(2)};
      if(!validCellStyle(style))throw new Error("无效的表格格式 · "+prop);
      ctx.touch(0,count);save(formatCells(t,range,style));return;
    }
    case "style.reset":ctx.touch(0,count);save(clearTableFormatting(t,range));return;
    case "range.min":case "range.max":case "range.sum":case "range.count":case "range.unique":{
      ctx.touch(count);
      const values:string[]=[],nums:number[]=[];
      let matches=0,total=0;
      for(let r=top;r<=bottom;r++)for(let c=left;c<=right;c++){
        const v=t.cells[r][c].text;
        if(name==="range.count"){if(a.size===2?v===String(a.value(1)):v!=="")matches++;continue;}
        if(!v.trim())continue;
        if(name==="range.unique"){
          if((total+=v.length)>128000)throw new Error("去重输入过长");
          values.push(v);continue;
        }
        if(!/^-?\d+(?:\.\d+)?$/.test(v.trim())||!Number.isFinite(Number(v)))throw new Error("第 "+(r+1)+" 行第 "+(c+1)+" 列不是数字");
        nums.push(Number(v));
      }
      if(name==="range.count")return matches;
      if(name==="range.unique"){
        const sep=a.size===2?a.str(1):"、",items=new Set(values);
        if((items.size-1)*sep.length>12000)throw new Error("去重输出过长");
        return [...items].join(sep);
      }
      return name==="range.sum"?nums.reduce((x,y)=>x+y,0):!nums.length?null:name==="range.min"?Math.min(...nums):Math.max(...nums);
    }
    default:throw new Error("不支持的表格命令 "+name);
  }
}
