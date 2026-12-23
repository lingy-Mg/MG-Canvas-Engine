import type {Id,MindMap} from "../core/document.ts";
import type {TableObject} from "../core/table.ts";
import type {CellRange,TableAxis} from "../features/table.ts";
import {rangeEdges} from "../features/table.ts";
import {branchSelection} from "../features/mindmap-branches.ts";
import {language,tr} from "./i18n.ts";

/** Only an explicit object selection owns the canvas frame. A rectangle covering
 * every cell, a map root and an entire subtree are still local selections. */
export type PropertyPart="cell"|"cells"|"row"|"col"|"center"|"topic"|"branch"|"topics"|
  "date"|"event"|"task"|"waypoint"|"vertex"|"segment"|"content"|"note";
export type PropertyTarget={
  part?:PropertyPart; title:string; caption:string; icon:string; parent?:string;
};
export function columnName(index:number){
  let name="";
  for(let n=index+1;n>0;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;
  return name;
}
export function tableTarget(table:TableObject,range?:CellRange,axis?:TableAxis):PropertyTarget{
  const {top,bottom,left,right}=rangeEdges(table,range),en=language()==="en";
  const rows=bottom-top+1,cols=right-left+1,start=columnName(left),end=columnName(right);
  if(!range)return {title:tr("表格"),icon:"table",caption:rows+tr(" 行 × ")+cols+tr(" 列")};
  const parent=tr("选择整表"),cell=start+(top+1);
  if(axis==="row"&&cols===table.cells[0].length){
    const span=String(top+1)+(rows>1?"–"+(bottom+1):"");
    return {part:"row",title:tr("表格行"),icon:"table-row",parent,caption:en?"Row "+span:"第 "+span+" 行"};
  }
  if(axis==="col"&&rows===table.cells.length){
    const span=start+(cols>1?"–"+end:"");
    return {part:"col",title:tr("表格列"),icon:"table-col",parent,caption:en?"Column "+span:span+" 列"};
  }
  if(rows===1&&cols===1)return {part:"cell",title:tr("单元格"),icon:"table-cell",parent,
    caption:en?cell+" · Row "+(top+1)+", column "+(left+1):cell+" · 第 "+(top+1)+" 行第 "+(left+1)+" 列"};
  return {part:"cells",title:tr("单元格选区"),icon:"table-range",parent,
    caption:cell+":"+end+(bottom+1)+" · "+(rows*cols)+(en?" cells":" 格")};
}

export function mindTarget(map:MindMap,id?:Id,branch=false):PropertyTarget{
  const name=map.topics[id??map.rootId].text.replace(/\s+/gu," ").trim()||tr("未命名主题");
  if(!id)return {title:tr("脑图"),icon:"mind",caption:name+" · "+Object.keys(map.topics).length+tr(" 个主题")};
  const parent=tr("选择整图");
  const en=language()==="en";
  if(id===map.rootId){
    const count=map.topics[id].childIds.length;
    const label=en?count+(count===1?" main branch":" main branches"):count+" 个一级分支";
    return {part:"center",title:tr("中心主题"),icon:"topic-center",parent,caption:name+" · "+label};
  }
  const children=map.topics[id].childIds.length;
  if(branch&&children){
    const count=branchSelection(map,new Set([id]))!.all.size;
    return {part:"branch",title:tr("整个分支"),icon:"topic-branch",parent,caption:name+" · "+count+tr(" 个主题")};
  }
  const first=map.topics[map.rootId].childIds.includes(id);
  const state=children&&map.topics[id].collapsed?tr("已折叠"):first?tr("一级"):!children?tr("末级"):undefined;
  return {part:"topic",title:tr("分支主题"),icon:"topic-branch",parent,caption:state?name+" · "+state:name};
}
