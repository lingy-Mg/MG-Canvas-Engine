import {language,tr} from "./i18n.ts";
import {isCard,isHexPaint} from "../core/document.ts";
import type {BoardDocument,BoardObject,CardObject} from "../core/document.ts";
import type {CellStyle,TableObject} from "../core/table.ts";
import {cardInk,fittedCard,isPlainSticky} from "../features/card-content.ts";
import {formatCells,rangeEdges} from "../features/table.ts";
import type {CellRange} from "../features/table.ts";
import {standaloneInk} from "../platform/theme.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import type {EditorSession} from "../session/editor.ts";
import {styledCard} from "./card-editor.ts";
import {fontPicker} from "./font-picker.ts";
import {customFields,numberPresets,propertyChoice,propertySection} from "./property-choices.ts";
import {fillPresets,liveColor,liveSwatches,textPaintControls} from "./property-color.ts";
import type {LiveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import {tableStyleChange} from "./table-editor.ts";
import type {CanvasTables} from "./table-editor.ts";
import type {TableMenuChoice} from "./object-editing-view.ts";
import type {FormatChange} from "./text-format-bar.ts";
import {paperSwatches} from "./text-placement.ts";

export function tableScope(table:TableObject,range?:CellRange){
  const {top,bottom,left,right}=rangeEdges(table,range);
  if(range&&top===bottom&&left===right)return language()==="en"?`Row ${top+1} · Column ${left+1}`:`第 ${top+1} 行 · 第 ${left+1} 列`;
  return (range?tr("选区"):tr("整表"))+` · ${bottom-top+1}${tr(" 行 × ")}${right-left+1}${tr(" 列")}`;
}

export function tableStructure(table:TableObject,live:LiveProperties,tables:CanvasTables){
  const range=tables.range;
  const sections:{heading:string;actions:TableMenuChoice[]}[]=[];
  for(const action of [...tables.axisCommands(table,"row"),...tables.axisCommands(table,"col"),...tables.rangeCommands(table)]){
    if(action.heading)sections.push({heading:action.heading,actions:[]});
    sections.at(-1)!.actions.push({...action,
      run:()=>{if(live.current()&&tables.range===range)action.run();}});
  }
  return sections.map(({heading,actions})=>{
    const grid=propertySection(live.form,heading);
    grid.classList.add("table-commands");
    propertyWidget(grid,{kind:"actions",actions});
    return grid.parentElement!;
  });
}

export function contentAppearance(editor:EditorSession,item:CardObject|TableObject,live:LiveProperties,tables:CanvasTables,theme:WorkspaceTheme){
  const table=item.kind==="table",sticky=!table&&item.content.kind==="sticky",range=table?tables.range:undefined;
  let preview:CardObject|undefined;
  const current=(d:BoardDocument)=>preview&&d===editor.doc?preview:d.objects[item.id] as typeof item;
  function syncDraft(draft?:BoardObject){
    const next=isCard(draft)&&draft.id===item.id?draft:undefined;
    if(preview?.content===next?.content&&preview?.fill===next?.fill)return;
    preview=next;live.sync();
  }
  function mixed(d:BoardDocument,key:keyof CellStyle){
    const value=current(d);
    return value.kind==="table"&&tables.formatting(value,range).mixed.has(key);
  }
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
  const doc=()=>editor.doc;
  const family=fontPicker(live.form,read(doc()).fontFamily??"system",el=>live.write(el,"修改字体",d=>change(d,{fontFamily:family.value}),false));
  live.watch(()=>family.set(mixed(doc(),"fontFamily")?undefined:read(doc()).fontFamily??"system"));
  // Cell typography is part of Appearance, never the row/column commands.
  const parts:HTMLElement[]=[family.details];
  function section(title:string){
    const grid=propertySection(live.form,title);
    grid.classList.add("content-appearance");
    parts.push(grid.parentElement!);
    return grid;
  }
  function paper(){
    const colors=section(sticky?tr("便签纸色"):table?tr("单元格背景"):tr("页面背景"));
    const readPaper=(d:BoardDocument)=>mixed(d,"background")?undefined:read(d).background??"transparent";
    liveSwatches(live,colors,"fill",sticky?tr("便签纸色"):tr("底色"),sticky?paperSwatches:fillPresets,()=>readPaper(doc()),(d,background)=>change(d,{background}));
    liveColor(live,doc,customFields(colors,"paper",sticky?tr("自定义纸色"):tr("自定义背景")),"contentBackground",sticky?tr("纸色"):tr("底色"),readPaper,
      (d,background)=>isHexPaint(background)||background==="transparent"?change(d,{background}):undefined,
      {allowTransparent:true,placeholder:tr("不同值")});
  }
  if(sticky)paper();
  const grid=section(sticky?tr("便签文字"):table?tr("单元格文字"):tr("整篇文字"));
  const fontSize=(d:BoardDocument)=>mixed(d,"fontSize")?undefined:read(d).fontSize;
  const resize=(d:BoardDocument,fontSize:number)=>change(d,{fontSize});
  numberPresets(grid,live,editor,tr("字号"),[12,16,20,24,32],fontSize,resize);
  const faces=propertyWidget(grid,{kind:"faces"});
  for(const key of ["fontWeight","italic","underline","strike"] as const){
    const name=key==="fontWeight"?"Bold":key[0].toUpperCase()+key.slice(1);
    const input=faces.querySelector<HTMLInputElement>('[name="content'+name+'"]')!;
    input.onchange=()=>live.write(input,"修改字形",d=>change(d,{[key]:key==="fontWeight"?(input.checked?700:400):input.checked}),false);
    live.watch(()=>{
      const face=read(doc());
      input.indeterminate=mixed(doc(),key);
      input.checked=!input.indeterminate&&(key==="fontWeight"?(face.fontWeight??400)>=600:Boolean(face[key]));
    });
  }
  const align=propertyChoice(grid,"contentAlign",tr("文字对齐"),[["left",tr("居左")],["center",tr("居中")],["right",tr("居右")]],read(doc()).align??"left",
    el=>live.write(el,"修改文字对齐",d=>change(d,{align:align.value}),false));
  live.watch(()=>{align.value=mixed(doc(),"align")?undefined:read(doc()).align??"left";});
  const detail=customFields(grid,"content-type",tr("自定义文字"));
  live.number(detail,"contentSize",tr("字号"),fontSize,resize,6,160,false,1).placeholder=tr("不同值");
  const inkFields=sticky?document.createElement("div"):detail;
  if(sticky){
    inkFields.style.display="contents";detail.append(inkFields);
    live.watch(()=>{
      const value=current(doc());
      inkFields.hidden=value.kind==="table"||!isPlainSticky(value);
    });
  }
  textPaintControls(live,doc,inkFields,"contentInk",d=>mixed(d,"color")?undefined:read(d).ink,
    d=>!mixed(d,"color")&&read(d).automatic,
    (d,color)=>change(d,color?{colorMode:"custom",color}:{colorMode:"auto"}));
  if(!sticky)paper();
  return {parts,syncDraft,syncTheme(next:WorkspaceTheme){theme=next;live.sync();}};
}
