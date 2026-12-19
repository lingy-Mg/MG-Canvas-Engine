import {isId} from "./id.ts";

export const STRUCTURE_CHOICES={
  treeDirection:["right","left"],
  logicDirection:["right","left"],
  bracketDirection:["right","left"],
  orgDirection:["down","up"],
  timelineFlow:["off-axis","horizontal","vertical"],
  timelineScale:["calendar","equal"],
  timelineTicks:["auto","day","week","month","quarter","year"],
  fishboneDirection:["left","right"],
  gridAlignment:["center","left","right"],
  matrixBorders:["all","headers"],
} as const;
type Choice=keyof typeof STRUCTURE_CHOICES;
export type MindStructureOptions=Readonly<Partial<{[Key in Choice]:typeof STRUCTURE_CHOICES[Key][number]}&{gridColumns:number}>>;
export const MAX_MIND_GRID_COLUMNS=12;

export function validStructureOption(key:string,value:unknown):boolean{
  if(key==="gridColumns")return typeof value==="number"&&Number.isInteger(value)&&value>=1&&value<=MAX_MIND_GRID_COLUMNS;
  return Object.hasOwn(STRUCTURE_CHOICES,key)&&(STRUCTURE_CHOICES[key as Choice] as readonly unknown[]).includes(value);
}

export function isMindStructureOptions(value:unknown):value is MindStructureOptions{
  return record(value)&&Object.entries(value).every(([key,setting])=>validStructureOption(key,setting));
}
export type MindDimension=Readonly<{id:string;title:string}>;
export type MindStructureData=Readonly<{
  columns?:readonly MindDimension[];cells?:Readonly<Record<string,string>>;
  rows?:readonly MindDimension[];rowId?:string;
}>;
export const MAX_MIND_TABLE_COLUMNS=12,MAX_MIND_DIMENSION_TITLE=80,MAX_MIND_CELL_VALUE=400;

function record(value:unknown):value is Record<string,unknown>{
  return value!==null&&typeof value==="object"&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
}
export const validDimensionTitle=(value:unknown):value is string=>typeof value==="string"&&value.trim()!==""&&value.length<=MAX_MIND_DIMENSION_TITLE&&!/[\r\n]/u.test(value);
export const validMindCellValue=(value:unknown):value is string=>typeof value==="string"&&value.length<=MAX_MIND_CELL_VALUE;

function dimensions(value:unknown,limit=Infinity):value is readonly MindDimension[]{
  if(!Array.isArray(value)||value.length>limit)return false;
  const ids=new Set<string>();
  for(const item of value){
    if(!record(item)||Object.keys(item).length!==2||!isId(item.id)||ids.has(item.id)||!validDimensionTitle(item.title))return false;
    ids.add(item.id);
  }
  return true;
}
export function isMindStructureData(value:unknown):value is MindStructureData{
  return record(value)&&Object.keys(value).every(key=>key==="columns"||key==="cells"||key==="rows"||key==="rowId")&&
    (!("columns" in value)||dimensions(value.columns,MAX_MIND_TABLE_COLUMNS))&&
    (!("rows" in value)||dimensions(value.rows))&&(!("rowId" in value)||isId(value.rowId))&&
    (!("cells" in value)||record(value.cells)&&Object.entries(value.cells).every(([id,text])=>isId(id)&&validMindCellValue(text)));
}
