import type {BoardDocument,MindMap} from "../core/document.ts";
import {MAX_MIND_GRID_COLUMNS,STRUCTURE_CHOICES} from "../core/mind-structure.ts";
import type {MindStructureOptions} from "../core/mind-structure.ts";
import type {EditorSession} from "../session/editor.ts";
import type {LiveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

export const mindLayoutLabels={
  left:"向左",balanced:"双向",right:"向右",tree:"树形图",logic:"逻辑图",
  org:"组织结构图",bracket:"括号图","tree-table":"树型表格",grid:"网格",
  fishbone:"鱼骨图",timeline:"时间轴",matrix:"矩阵图",
} satisfies Record<MindMap["layout"],string>;

export const gridColumnChoices=[
  ["","自动"],...Array.from({length:MAX_MIND_GRID_COLUMNS},(_,i)=>[String(i+1),`${i+1} 列`] as const),
] as const;

type Key=keyof MindStructureOptions;
export function structureOptionControls(editor:EditorSession,live:LiveProperties,parent:HTMLElement,
  read:(doc:BoardDocument)=>MindMap|undefined,write:(doc:BoardDocument,key:Key,value:MindStructureOptions[Key])=>MindMap|undefined,prefix=""){
  function setting<K extends keyof typeof STRUCTURE_CHOICES>(layout:MindMap["layout"],key:K,caption:string,labels:readonly string[]){
    const values=STRUCTURE_CHOICES[key].map((value,i)=>[value,labels[i]] as const),fallback=values[0][0];
    const currentValue=(map:MindMap|undefined)=>key==="fishboneDirection"?map?.fishboneDirection:map?.structureOptions?.[key];
    const group=propertyWidget(parent,{kind:"radio",name:prefix+key,caption,values,initial:currentValue(read(editor.doc))??fallback,
      change:input=>{if(input.checked)live.write(input,"修改"+caption,d=>write(d,key,input.value===fallback?undefined:input.value as MindStructureOptions[K]),false);}});
    live.watch(()=>{
      const current=read(editor.doc);group.hidden=current?.layout!==layout;
      const value=currentValue(current)??fallback;
      for(const input of group.querySelectorAll("input"))input.checked=input.value===value;
    });
  }
  setting("fishbone","fishboneDirection","分支方向",["向左展开","向右展开"]);
  setting("tree","treeDirection","树干方向",["向右展开","向左展开"]);
  setting("logic","logicDirection","逻辑方向",["从左到右","从右到左"]);
  setting("bracket","bracketDirection","括号方向",["向右归组","向左归组"]);
  setting("org","orgDirection","层级方向",["自上而下","自下而上"]);
  setting("timeline","timelineFlow","轴向",["横向交替","横向单侧","纵向"]);
  setting("timeline","timelineScale","时间间隔",["按实际天数","日期等距"]);
  const tickField=document.createElement("div");tickField.className="transform-fields appearance-fields";parent.append(tickField);
  const ticks=propertyWidget(tickField,{kind:"select",name:prefix+"timelineTicks",caption:"日历刻度",
    values:[["auto","自动"],["day","按日"],["week","按周"],["month","按月"],["quarter","按季度"],["year","按年"]]}).querySelector("select")!;
  ticks.addEventListener("change",()=>live.write(ticks,"修改日历刻度",d=>write(d,"timelineTicks",
    ticks.value==="auto"?undefined:ticks.value as MindStructureOptions["timelineTicks"]),false));
  live.watch(()=>{
    const current=read(editor.doc);
    tickField.hidden=current?.layout!=="timeline"||current.structureOptions?.timelineScale==="equal";
    ticks.value=current?.structureOptions?.timelineTicks??"auto";
  });
  setting("grid","gridAlignment","网格对齐",["居中","左对齐","右对齐"]);
  setting("matrix","matrixBorders","矩阵边框",["全部边框","表头与外框"]);
  const gridSection=document.createElement("div");gridSection.className="transform-fields appearance-fields";parent.append(gridSection);
  const columns=propertyWidget(gridSection,{kind:"select",name:prefix+"gridColumns",caption:"网格列数",
    values:gridColumnChoices}).querySelector("select")!;
  columns.addEventListener("change",()=>live.write(columns,"修改网格列数",d=>write(d,"gridColumns",columns.value?Number(columns.value):undefined),false));
  live.watch(()=>{
    const current=read(editor.doc);gridSection.hidden=current?.layout!=="grid";
    columns.value=String(current?.structureOptions?.gridColumns??"");
  });
}
