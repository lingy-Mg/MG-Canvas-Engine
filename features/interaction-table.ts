import type {BoardObject} from "../core/document.ts";
import {calendarDay} from "../core/calendar-date.ts";
import {sizeTableBands} from "./table-geometry.ts";
import {address,bindCell} from "../core/binding-keys.ts";
import {fitsTable,validCellStyle} from "../core/table.ts";
import type {TableObject,TableCell} from "../core/table.ts";
import type {Reference} from "../core/interactions.ts";
import type {Operation} from "./interaction-catalog.ts";
import type {Scalar} from "./interaction-script.ts";
import {cellRange,changeCells,createTable,editTableAxis,formatCells,rangeEdges} from "./table.ts";
import {fitTableBands,moveTableBands,sortTableRows} from "./table-arrange.ts";

export type Handle={ref:Reference;axis?:"row"|"col";end?:Reference;group?:string;members?:{rows:number[];cols:number[]}};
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
  if(h.members){
    const {rows,cols}=positions(t,h.members);
    return cellRange({row:Math.min(...rows),col:Math.min(...cols)},{row:Math.max(...rows),col:Math.max(...cols)});
  }
  const last={row:t.cells.length-1,col:t.cells[0].length-1},start={row:0,col:0};
  if(ref.row===undefined)return cellRange(start,last);
  // One axis survives deletion of any member of the other axis.
  const p=address(t,axis==="row"?{...ref,col:t.bindingKeys?.cols[0]??0}:
    axis==="col"?{...ref,row:t.bindingKeys?.rows[0]??0}:ref);
  if(!p)throw new Error("行列已删除");
  if(axis==="row")return cellRange({row:p.row,col:0},{row:p.row,col:last.col});
  if(axis==="col")return cellRange({row:0,col:p.col},{row:last.row,col:p.col});
  const q=end?address(t,end):p;
  if(!q)throw new Error("选区终点已失效");
  return cellRange(p,q);
}
function positions(t:TableObject,m:NonNullable<Handle["members"]>){
  const rows=m.rows.map(r=>t.bindingKeys?.rows.indexOf(r)??r),cols=m.cols.map(c=>t.bindingKeys?.cols.indexOf(c)??c);
  if(rows.includes(-1)||cols.includes(-1))throw new Error("固定范围的成员已删除");
  return {rows,cols};
}
const sequence=(a:number,b:number)=>Array.from({length:b-a+1},(_,i)=>i+a);
export function members(t:TableObject,h:Handle){
  if(h.members)return positions(t,h.members);
  const {top,bottom,left,right}=rangeEdges(t,bounds(t,h));
  return {rows:sequence(top,bottom),cols:sequence(left,right)};
}
export function recordRows(t:TableObject,h:Handle,end?:number){
  if(h.axis==="row"||h.group||h.ref.row===undefined)throw new Error("请选择起始格或单列范围");
  const {rows,cols}=members(t,h);
  if(cols.length!==1)throw new Error("批量记录只接受单列范围");
  if(h.members||h.end||h.axis){
    if(end!==undefined)throw new Error("已指定范围，请勿再填写末行");
    return {rows,col:cols[0]};
  }
  const last=end??t.cells.length-1;
  if(last<rows[0]||last>=t.cells.length)throw new Error("最后一行超出范围");
  return {rows:sequence(rows[0],last),col:cols[0]};
}
type GridContext={record?:(ref:Reference)=>void;details:string[];get:(id:string)=>BoardObject|undefined;put:(value:BoardObject)=>void;touch:(reads:number,writes?:number)=>void};
export function gridCommand(name:Operation,t:TableObject&BoardObject,a:ScriptArgs,ctx:GridContext):Handle|Scalar|undefined{
  const here=a.handle(0),range=bounds(t,here),{top,left}=rangeEdges(t,range);
  const scope=members(t,here),count=scope.rows.length*scope.cols.length,rows=t.cells.length,cols=t.cells[0].length;
  function modify(change:(cell:TableCell)=>TableCell){
    if(!here.members)return changeCells(t,range,change);
    const rows=new Set(scope.rows),cols=new Set(scope.cols);
    return changeCells(t,range,(cell,r,c)=>rows.has(r)&&cols.has(c)?change(cell):cell);
  }
  const same=(h:Handle)=>bounds(t,h).anchor;
  function at(row:number,col:number,axis?:Handle["axis"],grid=t):Handle{
    const ref=bindCell(grid,row,col);
    if(ref.lost)throw new Error("单元格超出表格范围");
    return {ref,axis};
  }
  function save(next:TableObject|undefined){
    if(!next)throw new Error("超出表格边界或不能删除最后一行或列");
    if(ctx.record&&next!==t&&name.startsWith("range.")&&name!=="range.copy"){
      for(const r of scope.rows)for(const c of scope.cols)
        if(t.cells[r][c].text!==next.cells[r][c].text)ctx.record(bindCell(t,r,c));
    }
    ctx.put(next);
  }
  switch(name){
    case "table.cell":return at(a.num(1)-1,a.num(2)-1);
    case "table.column":return at(0,a.num(1)-1,"col");
    case "table.row":return at(a.num(1)-1,0,"row");
    case "row.cell":return at(top,same(a.handle(1)).col);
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
    case "style.reset":ctx.touch(0,count);save(modify(c=>c.style?{text:c.text}:c));return;
    default:return name.startsWith("range.")?rangeCommand():bandCommand();
  }

  function bandCommand():Handle|undefined {
    switch(name){
      case "row.fit":case "column.fit":case "row.even":case "column.even":case "row.height":case "column.width":
        return resizeBands();
      case "row.duplicate":case "column.duplicate":return duplicateBand();
      case "table.append":case "table.insert":case "column.insert":case "column.append":return insertBand();
      case "row.remove":case "column.remove":return removeBand();
      case "row.move":case "column.move":return moveBand();
      default:throw new Error("不支持的表格命令 "+name);
    }
  }

  function resizeBands():undefined {
    const row=name.startsWith("row."),axis=row?"row":"col",bands=row?scope.rows:scope.cols;
    const first=Math.min(...bands),last=Math.max(...bands);
    if(last-first+1!==bands.length)throw new Error("调整尺寸需要连续行列");
    ctx.touch(name.endsWith(".fit")?bands.length*(row?cols:rows):0,bands.length);
    if(name.endsWith(".fit"))save(fitTableBands(t,axis,range));
    else{
      const size=a.size>1?a.num(1):undefined;
      if(size!==undefined&&(size<1||size>10000))throw new Error("行高或列宽应在 1 至 10000 之间");
      save(sizeTableBands(t,axis,first,last,size===undefined?undefined:()=>size));
    }
    return;
  }

  function duplicateBand(){
    const row=name==="row.duplicate",index=(row?top:left)+1;
    const grid=editTableAxis(numbered(t),row?"row":"col",index);
    if(!grid)throw new Error("复制后超出表格范围");
    ctx.touch(row?cols:rows,row?cols:rows);
    const next=changeCells(grid,row?cellRange({row:index,col:0},{row:index,col:cols-1}):
      cellRange({row:0,col:index},{row:rows-1,col:index}),(_,r,c)=>t.cells[row?top:r][row?c:left]);
    save(next);return at(row?index:0,row?0:index,row?"row":"col",next);
  }

  function insertBand(){
    const axis=name.startsWith("column")?"col":"row",index=name.endsWith("append")?(axis==="row"?rows:cols):a.num(1)-1;
    const next=editTableAxis(numbered(t),axis,index);
    if(!next)throw new Error("无法插入，检查表格限额及位置");
    ctx.touch(0,axis==="row"?cols:rows);
    save(next);return at(axis==="row"?index:0,axis==="col"?index:0,axis,next);
  }

  function removeBand():undefined {
    const row=name==="row.remove";ctx.touch(0,row?cols:rows);
    const index=row?top:left;
    const losses=t.interaction?.links?.filter(l=>!l.cell.lost&&address(t,l.cell)?.[row?"row":"col"]===index).length??0;
    ctx.details.push(t.id+" · 删除第 "+(index+1)+(row?" 行":" 列")+" · "+(row?cols:rows)+" 格 · "+losses+" 个绑定将失效，保留关联任务");
    save(editTableAxis(numbered(t),row?"row":"col",index,true));return;
  }

  function moveBand():undefined {
    const offset=a.num(1),row=name==="row.move",dest=(row?top:left)+offset;
    if(!Number.isSafeInteger(offset)||dest<0||dest>=(row?rows:cols))throw new Error("移动超出表格边界");
    ctx.touch((row?cols:rows)*(1+Math.abs(offset)));
    save(moveTableBands(numbered(t),row?"row":"col",cellRange({row:top,col:left}),offset));return;
  }

  function rangeCommand():Handle|Scalar|undefined {
    switch(name){
      case "range.between":{
        const end=a.handle(1);same(end);
        if(here.ref.row===undefined||end.ref.row===undefined)throw new Error("请选择两个单元格");
        return {ref:here.ref,end:end.ref};
      }
      case "range.pick":return pickMembers();
      case "range.fixed":case "range.filter":return fixedMembers();
      case "range.check":return validateCells();
      case "range.down":case "range.right":return extendValues();
      case "range.copy":return copyRange();
      case "range.fill":case "range.clear":{
        const text=name==="range.fill"?String(a.value(1)??""):"";
        ctx.touch(0,count);
        save(modify(c=>c.text===text?c:{...c,text}));return;
      }
      case "range.format":{
        const prop=a.str(1),style={[prop==="fill"?"background":prop]:a.value(2)};
        if(!validCellStyle(style))throw new Error("无效的表格格式 · "+prop);
        ctx.touch(0,count);save(here.members?modify(c=>({...c,style:{...c.style,...style}})):formatCells(t,range,style));return;
      }
      case "range.min":case "range.max":case "range.sum":case "range.count":case "range.unique":return aggregate();
      default:throw new Error("不支持的表格命令 "+name);
    }
  }

  function pickMembers(){
    const refs=Array.from({length:a.size},(_,i)=>a.handle(i).ref);
    if(refs.some(r=>r.id!==t.id||r.col!==here.ref.col||!address(t,r)))throw new Error("固定成员应是本表同一列的有效格");
    const keys=refs.map(r=>r.row!);
    if(new Set(keys).size!==keys.length)throw new Error("固定成员重复");
    return {ref:here.ref,members:{rows:keys,cols:[here.ref.col!]}};
  }

  function fixedMembers(){
    let rows=scope.rows;
    if(name==="range.filter"){
      const col=same(a.handle(1)).col,text=String(a.value(2)??"");
      ctx.touch(rows.length);
      rows=rows.filter(r=>t.cells[r][col].text===text);
      if(!rows.length)throw new Error("没有符合条件的行");
    }
    const keys=t.bindingKeys;
    return {ref:bindCell(t,rows[0],scope.cols[0]),members:{rows:rows.map(i=>keys?.rows[i]??i),cols:scope.cols.map(i=>keys?.cols[i]??i)}};
  }

  function validateCells():undefined {
    const check=a.str(1),allowed=new Set(a.size>2?a.str(2).split("|"):[]);
    if(check==="enum"&&!allowed.size)throw new Error("请提供以 | 分隔的选项");
    const seen=new Map<string,string>();
    ctx.touch(count);
    for(const r of scope.rows)for(const c of scope.cols){
      const v=t.cells[r][c].text.trim(),pos="第 "+(r+1)+" 行第 "+(c+1)+" 列";
      if(check==="unique"&&seen.has(v))throw new Error(pos+" 与 "+seen.get(v)+" 键重复");
      if(check==="unique")seen.set(v,pos);
      const valid=check==="required"||check==="unique"?!!v:
        check==="integer"?/^-?\d+$/.test(v):
        check==="number"?/^-?\d+(?:\.\d+)?$/.test(v)&&Number.isFinite(Number(v)):
        check==="progress"?/^\d{1,3}%?$/.test(v)&&parseInt(v,10)<=100:
        check==="date"?calendarDay(v)!==undefined:
        check==="boolean"?["true","false","未完成","已完成"].includes(v):
        check==="status"?["待办","进行中","阻塞","已完成","todo","active","blocked","done"].includes(v):
        check==="enum"?allowed.has(v):undefined;
      if(valid===undefined)throw new Error("不支持的校验类型 · "+check);
      if(!valid)throw new Error(pos+" 未通过校验 · "+check);
    }
    return;
  }

  function extendValues():undefined {
    const down=name==="range.down";
    ctx.touch(count,count-(down?scope.cols.length:scope.rows.length));
    const affectedRows=new Set(scope.rows),affectedCols=new Set(scope.cols);
    save(changeCells(t,range,(cell,r,c)=>{
      if(!affectedRows.has(r)||!affectedCols.has(c))return cell;
      const text=t.cells[down?scope.rows[0]:r][down?c:scope.cols[0]].text;
      return cell.text===text?cell:{...cell,text};
    }));return;
  }

  function copyRange():undefined {
    const dest=a.handle(1),grid=ctx.get(dest.ref.id);
    if(!grid||grid.kind!=="table"||dest.ref.row===undefined)throw new Error("请选择粘贴起点");
    const {row,col}=bounds(grid,dest).anchor;
    const end={row:row+scope.rows.length-1,col:col+scope.cols.length-1};
    if(end.row>=grid.cells.length||end.col>=grid.cells[0].length)throw new Error("复制超出表格范围");
    ctx.touch(count,count);
    save(changeCells(grid,cellRange({row,col},end),(cell,r,c)=>{
      const source=t.cells[scope.rows[r-row]][scope.cols[c-col]];
      if(ctx.record&&cell.text!==source.text)ctx.record(bindCell(grid,r,c));
      return source;
    }));return;
  }

  function aggregate(){
    ctx.touch(count);
    const values:string[]=[],nums:number[]=[];
    let matches=0,total=0;
    for(const r of scope.rows)for(const c of scope.cols){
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
}
