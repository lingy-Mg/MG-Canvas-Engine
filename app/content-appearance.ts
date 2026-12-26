import {tr} from "./i18n.ts";
import {isCard,isHexPaint} from "../core/document.ts";
import type {BoardDocument,BoardObject,CardObject} from "../core/document.ts";
import type {CellStyle,TableObject} from "../core/table.ts";
import {cardInk,fittedCard,isPlainSticky} from "../features/card-content.ts";
import {hasFont} from "../features/object-font.ts";
import {changeCells,formatCells,rangeEdges,tableLimits} from "../features/table.ts";
import {tableGrid,sizeTableBands} from "../features/table-geometry.ts";
import {tableBands} from "../features/table-arrange.ts";
import {MAX_CELL_TEXT,fitsTable} from "../core/table.ts";
import {tableTarget} from "./property-target.ts";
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
  return tableTarget(table,range).caption;
}

export function tableStructure(table:TableObject,live:LiveProperties,tables:CanvasTables){
  const range=tables.range,axis=tables.axis;
  const {rows,cols}=tableLimits(table);
  const commands:TableMenuChoice[]=axis?tables.axisCommands(table,axis).filter(item=>item.id!=="select"):
    range?[
      {id:"row",heading:tr("选择范围"),label:tr("选择所在行"),run:()=>tables.selectBands("row")},
      {id:"col",label:tr("选择所在列"),run:()=>tables.selectBands("col")},
    ]:[
      {id:"row",heading:tr("行列"),label:tr("在底部添加行"),disabled:!fitsTable(rows+1,cols),run:()=>tables.append("row")},
      {id:"col",label:tr("在右侧添加列"),disabled:!fitsTable(rows,cols+1),run:()=>tables.append("col")},
      ...(["row","col"] as const).flatMap(key=>tables.axisCommands(table,key).filter(item=>item.id==="even"||item.id==="fit")),
    ];
  if(axis)commands[0].heading=tableTarget(table,range,axis).caption;
  if(axis==="col"){
    const sort=commands.find(command=>command.id==="asc");
    if(sort)sort.heading=tableTarget(table,range,axis).caption+tr("排序 · 移动整行");
  }
  commands.push(...tables.rangeCommands(table).filter(item=>!range||item.id==="reset"||!axis&&item.id.startsWith("fill-")));
  if(range){
    const reset=commands.find(command=>command.id==="reset");
    if(reset)reset.label=tableTarget(table,range,axis).part==="cell"?tr("恢复整表格式"):tr("清除选区格式");
  }
  if(range)commands.push({id:"clear",label:tr("清空内容"),run:()=>tables.clearCells()});
  const sections:{heading:string;actions:TableMenuChoice[]}[]=[];
  for(const action of commands){
    if(action.heading)sections.push({heading:action.heading,actions:[]});
    sections.at(-1)!.actions.push({...action,
      run:()=>{if(live.current()&&tables.range===range)action.run();}});
  }
  return sections.map(({heading,actions},index)=>{
    const grid=propertySection(live.form,heading);
    grid.classList.add("table-commands");
    if(axis&&index===0){
      const {first,last}=tableBands(table,axis,range),row=axis==="row";
      const current=(doc:BoardDocument)=>doc.objects[table.id] as TableObject;
      live.number(grid,"bandSize",row?tr("行高"):tr("列宽"),doc=>{
        const layout=tableGrid(current(doc)),edges=row?layout.rowEdges:layout.columnEdges;
        const value=Math.round(edges[first+1]-edges[first]);
        for(let i=first+1;i<=last;i++)if(Math.round(edges[i+1]-edges[i])!==value)return;
        return value;
      },(doc,n)=>sizeTableBands(current(doc),axis,first,last,()=>n),row?24:32,10000,true,1).placeholder=tr("不同值");
    }
    propertyWidget(grid,{kind:"actions",actions});
    return grid.parentElement!;
  });
}

export function contentAppearance(editor:EditorSession,item:CardObject|TableObject,live:LiveProperties,tables:CanvasTables,theme:WorkspaceTheme,editing=false){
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
  // Keep local content above formatting controls.
  const parts:HTMLElement[]=[];
  const target=table?tableTarget(item,range,tables.axis):undefined;
  if(!editing&&table&&range&&target?.part==="cell"){
    const {row,col}=range.focus;
    const grid=propertySection(live.form,tr("内容"));grid.classList.add("cell-content");
    const field=propertyWidget(grid,{kind:"textarea",name:"cellText",caption:tr("表格单元格内容"),maxLength:MAX_CELL_TEXT}).querySelector("textarea")!;
    field.rows=2;
    live.input(field,tr("编辑单元格"),d=>(d.objects[item.id] as TableObject).cells[row][col].text,
      d=>tables.range===range?changeCells(d.objects[item.id] as TableObject,range,cell=>cell.text===field.value?cell:{...cell,text:field.value}):undefined);
    parts.push(grid.parentElement!);
  }
  if(hasFont(item)){
    const family=fontPicker(live.form,read(doc()).fontFamily??"system",el=>live.write(el,"修改字体",d=>change(d,{fontFamily:family.value}),false));
    live.watch(()=>family.set(mixed(doc(),"fontFamily")?undefined:read(doc()).fontFamily??"system"));
    parts.push(family.details);
  }
  function section(title:string){
    const grid=propertySection(live.form,title);
    grid.classList.add("content-appearance");
    parts.push(grid.parentElement!);
    return grid;
  }
  function paper(){
    const colors=section(sticky?tr("便签纸色"):table?(!range?tr("整表底色"):target?.part==="cell"?tr("单元格底色"):tr("选区底色")):tr("页面背景"));
    if(table&&!range){
      const hint=document.createElement("p");hint.className="property-hint";
      hint.textContent=tr("统一整表底色，覆盖各格底色，新增行列沿用。");colors.append(hint);
    }
    const readPaper=(d:BoardDocument)=>mixed(d,"background")?undefined:read(d).background??"transparent";
    liveSwatches(live,colors,"fill",sticky?tr("便签纸色"):tr("底色"),sticky?paperSwatches:fillPresets,()=>readPaper(doc()),(d,background)=>change(d,{background}));
    liveColor(live,doc,customFields(colors,"paper",sticky?tr("自定义纸色"):tr("自定义背景")),"contentBackground",sticky?tr("纸色"):tr("底色"),readPaper,
      (d,background)=>isHexPaint(background)||background==="transparent"?change(d,{background}):undefined,
      {allowTransparent:true,placeholder:tr("不同值")});
  }
  if(sticky&&!editing)paper();
  const grid=section(!table&&item.content.kind==="calculator"?tr("计算卡片算式"):sticky?tr("便签文字"):table?(!range?tr("整表文字"):target?.part==="cell"?tr("单元格文字"):tr("选区文字")):tr("整篇文字"));
  const fontSize=(d:BoardDocument)=>mixed(d,"fontSize")?undefined:read(d).fontSize;
  const resize=(d:BoardDocument,fontSize:number)=>change(d,{fontSize});
  numberPresets(grid,live,editor,tr("字号"),[12,16,20,24,32],fontSize,resize);
  if(!table&&item.content.kind==="calculator"){
    return {parts,syncDraft,syncTheme(next:WorkspaceTheme){theme=next;live.sync();}};
  }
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
  if(!sticky&&!editing)paper();
  return {parts,syncDraft,syncTheme(next:WorkspaceTheme){theme=next;live.sync();}};
}
