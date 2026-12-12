import {isHexPaint} from "../core/document.ts";
import type {BoardDocument,CardObject} from "../core/document.ts";
import type {TableObject} from "../core/table.ts";
import {cardInk,fittedCard} from "../features/card-content.ts";
import {formatCells,rangeEdges} from "../features/table.ts";
import type {CellRange} from "../features/table.ts";
import {standaloneInk} from "../platform/theme.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import type {EditorSession} from "../session/editor.ts";
import {styledCard} from "./card-editor.ts";
import {fontPicker} from "./font-picker.ts";
import {propertyChoice,propertySection} from "./property-choices.ts";
import {liveColor,liveSwatches} from "./property-color.ts";
import type {LiveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import {tableStyleChange} from "./table-editor.ts";
import type {CanvasTables} from "./table-editor.ts";
import type {FormatChange} from "./text-format-bar.ts";
import {paperSwatches} from "./text-placement.ts";

export function tableScope(table:TableObject,range?:CellRange){
  const {top,bottom,left,right}=rangeEdges(table,range);
  if(range&&top===bottom&&left===right)return `第 ${top+1} 行 · 第 ${left+1} 列`;
  return (range?"选区":"整表")+` · ${bottom-top+1} 行 × ${right-left+1} 列`;
}

export function tableStructure(table:TableObject,live:LiveProperties,tables:CanvasTables){
  const range=tables.range;
  const parts:HTMLElement[]=[];
  for(const axis of ["row","col"] as const){
    const index=range?.focus[axis]??0;
    const grid=propertySection(live.form,"第 "+(index+1)+(axis==="row"?" 行":" 列"));
    grid.classList.add("table-commands");
    parts.push(grid.parentElement!);
    for(const action of tables.axisCommands(table,axis)){
      const command=propertyWidget(grid,{kind:"action",label:action.label,disabled:action.disabled,
        run:()=>{if(live.current()&&tables.range===range)action.run();}});
      if(action.destructive)command.dataset.action="delete";
    }
  }
  return parts;
}

/** One form and one history gesture for both the appearance and geometry pages. */
export function contentAppearance(editor:EditorSession,item:CardObject|TableObject,live:LiveProperties,tables:CanvasTables,theme:WorkspaceTheme){
  const table=item.kind==="table",sticky=!table&&item.content.kind==="sticky",range=table?tables.range:undefined;
  const current=(d:BoardDocument)=>d.objects[item.id] as typeof item;
  function read(d:BoardDocument){
    const value=current(d);
    if(value.kind==="table"){
      const face=tables.appearance(value,range);
      return {...face,automatic:!face.colorMode,ink:standaloneInk(face,theme)};
    }
    return {...value.content,background:value.fill,automatic:!value.content.color,ink:cardInk(value,theme)};
  }
  function change(d:BoardDocument,patch:FormatChange){
    const value=current(d);
    if(value.kind==="table"){
      if(tables.range!==range||tables.table?.id!==value.id)return;
      return formatCells(value,range,tableStyleChange(patch));
    }
    return fittedCard(styledCard(value,patch));
  }
  const parts:HTMLElement[]=[];
  function section(title:string){
    const grid=propertySection(live.form,title);
    grid.classList.add("content-appearance");
    parts.push(grid.parentElement!);
    return grid;
  }
  const doc=()=>editor.doc;
  function paper(){
    const colors=section(sticky?"便签纸色":table?"单元格背景":"页面背景");
    if(sticky){
      liveSwatches(live,colors,"fill","便签纸色",paperSwatches,()=>read(doc()).background,(d,background)=>change(d,{background}));
    }
    liveColor(live,doc,colors,"contentBackground",sticky?"纸色":"底色",d=>read(d).background??"transparent",
      (d,background)=>isHexPaint(background)||background==="transparent"?change(d,{background}):undefined,{allowTransparent:true});
    if(!sticky){
      const clear=propertyWidget(colors,{kind:"action",label:"清除底色",run:()=>live.write(clear,"清除底色",d=>change(d,{background:"transparent"}),false)});
    }
  }
  if(sticky)paper();
  const grid=section(sticky?"便签文字":table?"单元格文字":"整篇文字");
  if(!sticky){
    const family=fontPicker(grid,read(doc()).fontFamily??"system",el=>live.write(el,"修改字体",d=>change(d,{fontFamily:family.value}),false));
  }
  live.number(grid,"contentSize","字号",d=>read(d).fontSize,(d,fontSize)=>change(d,{fontSize}),6,160);
  const bold=propertyWidget(grid,{kind:"switch",name:"contentBold",caption:"粗体"}).querySelector("input")!;
  bold.onchange=()=>live.write(bold,"修改字重",d=>change(d,{fontWeight:bold.checked?700:400}),false);
  live.watch(()=>{bold.checked=(read(doc()).fontWeight??400)>=600;});
  const align=propertyChoice(grid,"contentAlign","文字对齐",[["left","居左"],["center","居中"],["right","居右"]],read(doc()).align??"left",
    el=>live.write(el,"修改文字对齐",d=>change(d,{align:align.value}),false));
  live.watch(()=>{align.value=read(doc()).align??"left";});
  if(!sticky){
    const mode=propertyChoice(grid,"contentColorMode","文字颜色",[["auto","自动"],["custom","自选"]],read(doc()).automatic?"auto":"custom",
      el=>live.write(el,"修改文字颜色",d=>change(d,{colorMode:mode.value,color:read(d).ink}),false));
    live.watch(()=>{mode.value=read(doc()).automatic?"auto":"custom";});
    liveColor(live,doc,grid,"contentInk","字色",d=>read(d).ink,(d,color)=>isHexPaint(color)?change(d,{colorMode:"custom",color}):undefined);
    paper();
  }
  return {parts,syncTheme(next:WorkspaceTheme){theme=next;live.sync();}};
}
