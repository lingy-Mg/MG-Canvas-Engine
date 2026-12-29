import type {BoardObject} from "./document.ts";
import type {TableObject,TableCell} from "./table.ts";
import {isGantt,isRecord} from "./document.ts";
type Values=Record<string,unknown>;
export function objectFields(o:BoardObject){
  const row:Values={kind:o.kind};
  if(o.kind==="attachment"&&o.web){
    const source=o.web;
    Object.assign(row,{kind:"web",control:"web",source:source.kind,
      entry:source.kind==="project"?source.entry:source.kind==="html"?source.path??"index.html":""});
  }
  if("at" in o)Object.assign(row,{x:o.at.x,y:o.at.y});
  for(const key of ["width","height","rotation","fill","stroke","strokeWidth","color","fontSize","transparent"] as const)
    if(key in o)row[key]=o[key as keyof BoardObject];
  if(o.kind==="shape"||o.kind==="connector")row.text=o.label;
  if(o.kind==="text")row.text=o.text;
  if(o.kind==="mindmap")row.text=o.topics[o.rootId].text;
  if(o.kind==="section"||o.kind==="gantt")row.text=o.title;
  if(isGantt(o))row.kind="gantt";
  else if(o.interaction)Object.assign(row,{control:o.interaction.kind,value:o.interaction.value??"",disabled:!!o.interaction.disabled});
  return row;
}

function textFields(o:BoardObject,text:string){
  if(o.kind==="shape"||o.kind==="connector")return {label:text};
  if(o.kind==="text")return {text};
  if(o.kind==="section"||o.kind==="gantt")return {title:text};
  if(o.kind==="mindmap")return {topics:{...o.topics,[o.rootId]:{...o.topics[o.rootId],text}}};
  throw Error("此对象没有文本属性");
}

function updatedCells(o:TableObject,updates:Values){
  const cells=o.cells.slice(),copied=new Map<number,TableCell[]>();
  for(const [address,value] of Object.entries(updates)){
    const [r,c]=address.split(",").map(Number);
    if(!Number.isSafeInteger(r)||!Number.isSafeInteger(c)||!cells[r]?.[c])throw Error("单元格超出表格");
    let row=copied.get(r);
    if(!row){row=cells[r].slice();cells[r]=row;copied.set(r,row);}
    row[c]={...row[c],text:String(value)};
  }
  return cells;
}

function writableStyle(o:BoardObject,k:string,v:unknown){
  if(["width","height","rotation","strokeWidth","fontSize"].includes(k))
    return Number.isFinite(v)&&(k in o||k==="strokeWidth"&&o.kind==="shape");
  return ["fill","stroke","color"].includes(k)&&k in o&&typeof v==="string";
}

/** Apply only fields understood by the recipient. Object IDs and executable
 * configuration cannot be supplied by the VM via a property write. */
export function setFields(base:BoardObject,fields:Values):BoardObject{
  const o={...base};
  for(const [k,v] of Object.entries(fields)){
    if(k==="x"||k==="y"){
      if(!("at" in o)||!o.at||!Number.isFinite(v))throw Error("无效坐标 · "+k);
      o.at={...o.at,[k]:v};
    }else if(k==="value"&&o.interaction&&!o.interaction.target){
      o.interaction={...o.interaction,value:String(v??"")};
    }else if(k==="disabled"&&o.interaction&&typeof v==="boolean"){
      const {disabled:_,...rest}=o.interaction;
      o.interaction=v?{...rest,disabled:true}:rest;
    }else if(k==="text"){
      Object.assign(o,textFields(o,String(v??"")));
    }else if(k==="cells"&&o.kind==="table"&&isRecord(v)){
      o.cells=updatedCells(o,v);
    }else if(writableStyle(o,k,v))Object.assign(o,{[k]:v});
    else if(k==="transparent"&&o.kind==="section"&&typeof v==="boolean")o.transparent=v;
    else throw Error("属性不可写 · "+k+" · "+base.id);
  }
  return o;
}
