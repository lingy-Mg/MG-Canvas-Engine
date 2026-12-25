import {language,localized,tr} from "./i18n.ts";
import {objectEditingView} from "./object-editing-view.ts";
import type {ObjectEditingView,TableAction,TableMenuChoice} from "./object-editing-view.ts";
import type { TextObject } from "../core/document.ts";
import { boxBounds,worldToLocal,worldToScreen } from "../core/geometry.ts";
import { fitsTable } from "../core/table.ts";
import type { CellStyle, TableObject } from "../core/table.ts";
import { cellAppearance, cellRange, changeCells, copyCells, editTableAxis, firstCell, formatCells, pasteCells,
  rangeFormatting, rangeBox, unrotatedRange, rangeEdges, tableLimits, withinTable, CELL_CLIPBOARD } from "../features/table.ts";
import type { CellAddress, CellRange, TableAxis } from "../features/table.ts";
import {clearTableFormatting,fillTableRange,fitTableBands,moveTableBands,sortTableRows,tableBands} from "../features/table-arrange.ts";
import {sizeTableBands} from "../features/table-geometry.ts";
import { standaloneInk } from "../platform/theme.ts";
import type { WorkspaceTheme } from "../platform/theme.ts";
import type { EditorSession } from "../session/editor.ts";
import type { TextOverlay } from "./text-editor.ts";
import {tableTarget} from "./property-target.ts";
import { formatSeries } from "./text-format-bar.ts";
import type { FormatCapability, FormatChange, FormatGesture, FormatTarget, ScreenArea } from "./text-format-bar.ts";

const tableText=localized(()=>({
  whole:tr("整表"),
  cell:tr("单元格，第 "),
  cells:tr("单元格区域，第 "),
  column:tr(" 行第 "),
  to:tr(" 列至第 "),
  end:language()==="en"?"":" 列",
  label:tr("表格操作，"),
}));

export function tableStyleChange(change:FormatChange):CellStyle{
  const {colorMode,...patch}=change;
  return colorMode==="auto"?{...patch,color:"auto"}:patch;
}
const same=(a:CellAddress,b:CellAddress)=>a.row===b.row&&a.col===b.col;
const tableCapabilities:readonly FormatCapability[]=["ink","family","size","bold","italic","underline","strike","align"];

// The asynchronous Clipboard API acknowledges a cut. A standard HTML table also carries
// the cell styles through browsers that expose only standard formats on the next paste.
function clipboardTable(selection:ReturnType<typeof copyCells>){
  const table=document.createElement("table");
  table.dataset.mgcanvasCells=encodeURIComponent(selection.formatted);
  for(const row of selection.cells){
    const tr=table.insertRow();
    for(const cell of row)tr.insertCell().textContent=cell.text;
  }
  return {
    "text/plain":new Blob([selection.plain],{type:"text/plain"}),
    "text/html":new Blob([table.outerHTML],{type:"text/html"}),
  };
}

export class CanvasTables{
  private editor:EditorSession;
  private overlay:TextOverlay;
  private canvas:HTMLCanvasElement;
  private refresh:()=>void;
  private report:(message:string)=>void;
  private selection?:{id:string;generation:symbol;range:CellRange;axis?:TableAxis};
  private edit?:{id:string;at:CellAddress;patch:CellStyle};
  private formatSnapshot?:{cells:TableObject["cells"];style?:CellStyle;range?:CellRange;format:ReturnType<typeof rangeFormatting>};
  private view:ObjectEditingView;
  private root:HTMLElement;
  private highlight:HTMLElement;
  private menu:HTMLElement;
  private controls:Record<TableAction,HTMLButtonElement>;
  private menuAxis?:TableAxis;
  private menuTable?:TableObject;
  private area?:ScreenArea;
  private nativeWrite?:import("./native-clipboard.ts").NativeWrite;
  private desktop=false;
  setDesktop(desktop:boolean){
    this.desktop=desktop;
    const whole=this.controls.whole;
    whole.title=desktop?tr("选择整表，拖动可移动表格"):tr("选择整张表格");
    whole.setAttribute("aria-label",desktop?tr("选择整表"):tr("选择整张表格"));
  }

  constructor(editor:EditorSession,overlay:TextOverlay,canvas:HTMLCanvasElement,mount:HTMLElement,refresh:()=>void,report:(message:string)=>void,nativeWrite?:import("./native-clipboard.ts").NativeWrite,desktop=false){
    this.nativeWrite=nativeWrite;
    this.editor=editor;this.overlay=overlay;this.canvas=canvas;this.refresh=refresh;this.report=report;
    const view=this.view=objectEditingView(mount);
    this.root=view.layer.querySelector<HTMLElement>(".table-controls")!;
    this.highlight=this.root.querySelector<HTMLElement>(".table-selection")!;this.menu=this.root.querySelector<HTMLElement>(".table-axis-menu")!;
    this.controls=Object.fromEntries(Array.from(this.root.querySelectorAll<HTMLButtonElement>("[data-table-action]"),b=>[b.dataset.tableAction,b])) as Record<TableAction,HTMLButtonElement>;
    this.setDesktop(desktop);
    view.tableActions(action=>{
      if(action==="addRow"||action==="addCol")this.append(action==="addRow"?"row":"col");
      else if(action==="whole"){this.select();this.focusCanvas();}
      else this.toggleMenu(action);
    });
    document.addEventListener("pointerdown",e=>{if(this.menuAxis&&!this.root.contains(e.target as Node))this.closeMenu();},{capture:true,signal:view.signal});
    this.root.addEventListener("keydown",e=>{
      if(e.key==="Escape"){e.preventDefault();e.stopPropagation();this.closeMenu();this.focusCanvas();}
    },{signal:view.signal});
  }
  get table():TableObject|undefined{
    const e=this.editor,item=e.selection&&e.selectedIds.length===1?e.doc.objects[e.selection]:undefined;
    return item?.kind==="table"&&!e.isHidden(item.id)?item:undefined;
  }
  get range():CellRange|undefined{
    const s=this.selection,table=this.table;
    if(s&&table?.id===s.id&&s.generation===this.editor.generation&&withinTable(table,s.range.anchor)&&withinTable(table,s.range.focus))return s.range;
  }
  get axis(){return this.range?this.selection?.axis:undefined;}
  formatting(table:TableObject,range=this.range){
    const last=this.formatSnapshot;
    if(last&&last.cells===table.cells&&last.style===table.style&&last.range===range)return last.format;
    const format=rangeFormatting(table,range);
    this.formatSnapshot={cells:table.cells,style:table.style,range,format};
    return format;
  }
  appearance(table:TableObject,range=this.range){
    return this.edit?.id===table.id?this.textFor(table,this.edit.at,this.edit.patch):this.formatting(table,range).appearance;
  }
  get editing(){return this.edit?.at;}
  sync(){
    if(this.menuTable&&this.menuTable!==this.table)this.closeMenu();
    if(this.selection&&!this.range){this.selection=undefined;this.closeMenu();}
  }
  private focusCanvas(){this.canvas.focus({preventScroll:true});}
  private closeMenu(){
    if(this.menuAxis)this.controls[this.menuAxis].setAttribute("aria-expanded","false");
    this.menuAxis=undefined;this.menuTable=undefined;this.menu.hidden=true;
  }
  select(range?:CellRange,axis?:TableAxis){
    const table=this.table;
    this.selection=table&&range?{id:table.id,range,axis,generation:this.editor.generation}:undefined;
    this.closeMenu();this.refresh();
  }
  selectBands(axis:TableAxis){
    const table=this.table;if(!table)return;
    const {rows,cols}=tableLimits(table);
    const range=this.axis&&this.axis!==axis?cellRange(this.range!.focus):this.range??cellRange(firstCell);
    const row=axis==="row";
    this.select(cellRange({...range.focus,...(row?{col:0}:{row:0})},
      {...range.anchor,...(row?{col:cols-1}:{row:rows-1})}),axis);
    this.focusCanvas();
  }
  tap(at:CellAddress,extend:boolean,canEdit:boolean){
    const previous=this.range;
    if(!extend&&canEdit&&!this.axis&&previous&&same(previous.anchor,at)&&same(previous.focus,at)){this.startEdit(at);return;}
    this.select(cellRange(at,extend?previous?.anchor:at));
  }
  private commit(next:TableObject,label:string,gesture?:FormatGesture){
    if(this.table===next)return false;
    return this.editor.commitEdit({label,patches:[{op:"putObject",value:next}]},this.editor.generation,undefined,undefined,formatSeries(gesture,this.editor.history));
  }
  private changeAxis(axis:TableAxis,index:number,remove=false,count=1){
    const table=this.table;if(!table||this.editor.busy||this.editor.isLocked(table.id))return;
    const next=editTableAxis(table,axis,index,remove,count);if(!next)return;
    const focused=this.range,selectedAxis=this.axis;
    if(!this.commit(next,(remove?tr("删除"):tr("插入"))+tr("表格")+(axis==="row"?tr("行"):tr("列"))))return;
    if(focused){
      const last=(axis==="row"?next.cells.length:next.cells[0].length)-1;
      const shift=(p:CellAddress)=>({...p,[axis]:Math.min(last,p[axis]<index?p[axis]:
        remove?Math.max(index,p[axis]-count):p[axis]+count)});
      this.select(cellRange(shift(focused.focus),shift(focused.anchor)),selectedAxis);
    }
    this.closeMenu();this.focusCanvas();
  }
  append(axis:TableAxis){
    const t=this.table;if(t)this.changeAxis(axis,axis==="row"?t.cells.length:t.cells[0].length);
  }
  private toggleMenu(axis:TableAxis){
    const table=this.table;if(!table)return;
    if(this.menuAxis===axis){this.closeMenu();return;}
    if(this.desktop&&this.axis!==axis)this.selectBands(axis);
    this.closeMenu();this.menuAxis=axis;this.menuTable=table;this.controls[axis].setAttribute("aria-expanded","true");
    const commands=this.axisCommands(table,axis);
    this.view.tableMenu(this.desktop?commands.filter(c=>c.id!=="select"):[...commands,...this.rangeCommands(table)]);
    this.menu.scrollTop=0;
    this.menu.hidden=false;this.refresh();this.menu.querySelector("button")?.focus({preventScroll:true});
  }
  private operation(table:TableObject,label:string,plan:(current:TableObject)=>TableObject,selection?:CellRange){
    const range=this.range,generation=this.editor.generation;
    return ()=>{
      const current=this.table;
      if(!current||current.id!==table.id||this.editor.generation!==generation||this.range!==range||
        this.editor.busy||this.overlay.active||this.editor.isLocked(current.id))return;
      this.closeMenu();
      if(this.commit(plan(current),label)&&selection)this.select(selection,this.axis);
      this.focusCanvas();
    };
  }
  axisCommands(table:TableObject,axis:TableAxis):TableMenuChoice[]{
    const range=this.range,active=range??cellRange(firstCell),{rows,cols}=tableLimits(table);
    const row=axis==="row",name=row?tr("行"):tr("列"),size=row?tr("行高"):tr("列宽"),length=row?rows:cols;
    const {first,last,count}=tableBands(table,axis,active),sized=tableBands(table,axis,range);
    const en=language()==="en",unit=row?"row":"column";
    const indices=String(first+1)+(count>1?"–"+(last+1):"");
    const heading=en?name+(count>1?"s ":" ")+indices:"第 "+indices+" "+name;
    const bands=count>1?count+" "+unit+"s":unit;
    const choose=()=>{
      if(this.desktop){this.selectBands(axis);return;}
      const index=active.focus[axis];
      this.select(row?cellRange({row:index,col:cols-1},{row:index,col:0}):cellRange({row:rows-1,col:index},{row:0,col:index}));
      this.focusCanvas();
    };
    const insert=(after:boolean)=>({id:after?"after":"before",
      label:en?"Insert "+bands+(row?(after?" below":" above"):(after?" right":" left")):
        (row?(after?"在下方":"在上方"):(after?"在右侧":"在左侧"))+"插入"+(count>1?count:"")+name,
      disabled:!fitsTable(rows+(row?count:0),cols+(row?0:count)),run:()=>this.changeAxis(axis,after?last+1:first,false,count)});
    const move=(step:-1|1)=>{
      const label=row?(step<0?tr("上移一行"):tr("下移一行")):(step<0?tr("左移一列"):tr("右移一列"));
      const shift=(p:CellAddress)=>({...p,[axis]:p[axis]+step});
      return {id:step<0?"back":"forward",label,disabled:step<0?first===0:last===length-1,
        run:this.operation(table,label,t=>moveTableBands(t,axis,active,step),cellRange(shift(active.focus),shift(active.anchor)))};
    };
    const commands:TableMenuChoice[]=[
      {id:"select",heading,label:tr("选择整")+name,run:choose},
      {id:"delete",label:en?"Delete "+bands:"删除"+(count>1?"所选"+count:"此")+name,destructive:true,disabled:count>=length,
        run:()=>this.changeAxis(axis,first,true,count)},
      insert(false),insert(true),move(-1),move(1),
      {id:"fit",label:tr("适应")+size,run:this.operation(table,tr("按内容调整")+size,t=>fitTableBands(t,axis,range))},
      {id:"even",label:tr("均分")+size,disabled:sized.count<2,run:this.operation(table,tr("均分")+size,
        t=>sizeTableBands(t,axis,sized.first,sized.last))},
    ];
    if(!row&&(!this.desktop||count===1)){
      const col=active.focus.col;
      for(const keep of [true,false])for(const direction of ["asc","desc"] as const){
        const label=(direction==="asc"?tr("升序"):tr("降序"))+" · "+(keep?tr("保留首行"):tr("全部行"));
        commands.push({id:direction+(keep?"":"-all"),label,disabled:rows-Number(keep)<2,
          heading:keep&&direction==="asc"?(en?"Sort by column "+(col+1):"按第 "+(col+1)+" 列排序"):undefined,
          run:this.operation(table,label,t=>sortTableRows(t,col,direction,keep))});
      }
    }
    return commands;
  }
  rangeCommands(table:TableObject):TableMenuChoice[]{
    const range=this.range,{top,bottom,left,right}=rangeEdges(table,range);
    const commands:TableMenuChoice[]=[
      {id:"fit-both",heading:range?tr("选区 · ")+(bottom-top+1)+tr(" 行 × ")+(right-left+1)+tr(" 列"):tr("整表"),
        label:range?tr("适应选区内容"):tr("适应整表内容"),
        run:this.operation(table,tr("按内容调整表格"),t=>fitTableBands(fitTableBands(t,"col",range),"row",range))},
      {id:"reset",label:range?tr("清除格式"):tr("清除整表格式"),run:this.operation(table,tr("清除表格格式"),t=>clearTableFormatting(t,range))},
    ];
    if(range&&(top!==bottom||left!==right))commands.push(
      {id:"fill-down",label:tr("向下填充"),disabled:top===bottom,run:this.operation(table,tr("向下填充"),t=>fillTableRange(t,range,"row"))},
      {id:"fill-right",label:tr("向右填充"),disabled:left===right,run:this.operation(table,tr("向右填充"),t=>fillTableRange(t,range,"col"))});
    return commands;
  }
  private textFor(table:TableObject,at:CellAddress,patch:CellStyle={}):TextObject & CellStyle{
    const cell=table.cells[at.row][at.col],style=cellAppearance(table,{...cell,style:{...cell.style,...patch}});
    return {...rangeBox(table,cellRange(at)),...style,kind:"text",id:table.id,text:cell.text,heightMode:"fixed"};
  }
  startEdit(at=this.range?.focus??firstCell,style?:CellStyle):boolean{
    const table=this.table,e=this.editor;
    if(!table||this.overlay.active||e.busy||e.isLocked(table.id)||!withinTable(table,at))return false;
    this.select(cellRange(at));
    const generation=e.generation,source=table.cells[at.row][at.col],draft={id:table.id,at,patch:style??{}};
    this.edit=draft;
    const field=this.textFor(table,at,style);
    this.overlay.show(field,(text,_follow,outside)=>{
      this.edit=undefined;
      const current=this.table;
      if(text!==undefined&&generation===e.generation&&current?.id===table.id&&!e.isLocked(table.id)&&
        current.cells.length===table.cells.length&&current.cells[0].length===table.cells[0].length&&current.cells[at.row][at.col].text===source.text){
        const range=cellRange(at);
        let next=Object.keys(draft.patch).length?formatCells(current,range,draft.patch):current;
        if(text!==source.text)next=changeCells(next,range,cell=>({...cell,text}));
        this.commit(next,"编辑表格单元格");
      }
      this.refresh();if(!outside)this.focusCanvas();
    },{kind:"cell",next:step=>this.navigate("Tab",step<0)},false,{kind:"cell",id:table.id,...at,style});
    this.decorateField(field);this.refresh();return true;
  }
  private decorateField(style:CellStyle){
    if(this.overlay.field)this.overlay.field.style.textDecorationLine=[style.underline?"underline":"",style.strike?"line-through":""].filter(Boolean).join(" ")||"none";
  }
  navigate(key:string,shift=false,edge=false){
    const table=this.table;if(!table)return;
    const range=this.range,at=range?.focus??firstCell,{rows,cols}=tableLimits(table);
    let {row,col}=at;
    if(key==="Tab"){
      const index=Math.max(0,Math.min(rows*cols-1,row*cols+col+(shift?-1:1)));
      row=Math.floor(index/cols);col=index%cols;
    }else{
      if(key==="ArrowUp")row=edge?0:row-1;
      if(key==="ArrowDown")row=edge?rows-1:row+1;
      if(key==="ArrowLeft")col=edge?0:col-1;
      if(key==="ArrowRight")col=edge?cols-1:col+1;
      row=Math.max(0,Math.min(rows-1,row));col=Math.max(0,Math.min(cols-1,col));
    }
    const next=cellRange({row,col},shift&&key!=="Tab"?range?.anchor:undefined);
    if(this.area){
      const {min,max}=boxBounds(rangeBox(table,cellRange(next.focus))),camera=this.editor.camera;
      const a=worldToScreen(min,camera),b=worldToScreen(max,camera),area=this.area;
      const shiftIntoView=(start:number,end:number,near:number,far:number)=>
        start<near?near-start:end>far?Math.max(near-start,far-end):0;
      const x=shiftIntoView(a.x,b.x,area.left+56,area.right-24);
      const y=shiftIntoView(a.y,b.y,area.top+96,area.bottom-92);
      if(x||y)this.editor.pan({x,y});
    }
    this.select(next);
  }
  clearCells(){
    const table=this.table,range=this.range;
    if(table&&range&&!this.editor.isLocked(table.id))this.commit(changeCells(table,range,cell=>cell.text?{...cell,text:""}:cell),tr("清空单元格"));
  }
  copy(event:ClipboardEvent,cut=false):boolean{
    const table=this.table,range=this.range,data=event.clipboardData;
    if(!table||!range)return false;
    event.preventDefault();
    if(this.nativeWrite){void this.writeCells(cut);return true;}
    if(!data){this.report(tr("未获得可写的剪贴板"));return true;}
    const selection=copyCells(table,range);
    try{data.setData("text/plain",selection.plain);}catch{this.report(tr("无法复制所选单元格"));return true;}
    try{data.setData(CELL_CLIPBOARD,selection.formatted);}catch{/* Plain TSV also works in spreadsheets. */}
    if(cut&&!this.editor.isLocked(table.id))void this.writeCells(true,selection);
    return true;
  }
  async writeCells(cut:boolean,selection?:ReturnType<typeof copyCells>){
    const table=this.table,range=this.range,history=this.editor.history;
    if(!table||!range)return;
    try{
      const clipboard=window.navigator?.clipboard;
      if(!this.nativeWrite&&(!clipboard?.write||typeof ClipboardItem==="undefined")){
        this.report(selection?tr("已复制单元格，此环境无法确认剪切"):tr("请使用键盘快捷键复制单元格"));return;
      }
      const formats=clipboardTable(selection??copyCells(table,range));
      if(this.nativeWrite)await this.nativeWrite(formats);
      else await clipboard.write([new ClipboardItem(formats)]);
      if(!cut){this.report(tr("已复制单元格"));return;}
      if(this.editor.history===history&&this.table===table&&this.range===range&&!this.overlay.active&&
        !this.editor.busy&&!this.editor.isLocked(table.id)){
        this.clearCells();this.report(tr("已剪切单元格"));
      }else this.report(tr("画布状态已变化，已保留原单元格"));
    }catch{this.report(tr("剪贴板写入失败，单元格内容已保留"));}
  }
  paste(plain:string,data:DataTransfer,canvasObject:boolean):boolean{
    const table=this.table,range=this.range;if(!table||!range)return false;
    const formats=Array.from(data.types??[]);
    let formatted=formats.includes(CELL_CLIPBOARD)?data.getData(CELL_CLIPBOARD):"";
    if(!formatted&&formats.includes("text/html")){
      const match=/<table\b[^>]*?\sdata-mgcanvas-cells="([^"]+)"/i.exec(data.getData("text/html"));
      if(match)try{formatted=decodeURIComponent(match[1]);}catch{/* Use the plain cell contents. */}
    }
    if(!formatted&&(canvasObject||!plain&&!formats.includes("text/plain")))return false;
    if(this.editor.isLocked(table.id))return true;
    const {top,left}=rangeEdges(table,range);
    const next=pasteCells(table,{row:top,col:left},plain,formatted);
    if(next)this.commit(next,"粘贴表格单元格");else this.report(tr("粘贴的内容超出表格容量"));
    return true;
  }
  hide(){if(!this.root.hidden){this.root.hidden=true;this.closeMenu();this.formatSnapshot=undefined;}}
  place(table:TableObject,area:ScreenArea,theme:WorkspaceTheme){
    this.area=area;
    const camera=this.editor.camera,z=camera.zoom,at=worldToScreen(table.at,camera);
    const w=table.width*z,h=table.height*z,{rows,cols}=tableLimits(table),range=this.range;
    const focus=range?.focus??firstCell;
    const bounds=boxBounds(table),min=worldToScreen(bounds.min,camera),max=worldToScreen(bounds.max,camera);
    if(max.x<area.left||max.y<area.top||min.x>area.right||min.y>area.bottom){this.hide();return;}
    this.root.hidden=false;
    let scope=tableText.whole;
    if(range){
      const {top,bottom,left,right}=rangeEdges(table,range);
      scope=this.axis?tableTarget(table,range,this.axis).caption:top===bottom&&left===right?`${tableText.cell}${top+1}${tableText.column}${left+1}${tableText.end}`:
        `${tableText.cells}${top+1}${tableText.column}${left+1}${tableText.to}${bottom+1}${tableText.column}${right+1}${tableText.end}`;
    }
    const label=tableText.label+scope;
    if(this.root.getAttribute("aria-label")!==label){
      this.root.setAttribute("aria-label",label);
      this.controls.whole.setAttribute("aria-pressed",String(!range));
    }
    Object.assign(this.root.style,{left:at.x+"px",top:at.y+"px",width:w+"px",height:h+"px"});
    this.root.style.transform=table.rotation?"rotate("+table.rotation+"rad)":"";
    const cell=unrotatedRange(table,cellRange(focus)),point=worldToScreen(cell.at,camera);
    const colX=point.x-at.x+cell.width*z/2,rowY=point.y-at.y+cell.height*z/2;
    this.controls.col.style.left=colX+"px";this.controls.row.style.top=rowY+"px";
    // Keep the active band's handle reachable when its table edge is off screen.
    const pinRow=Boolean(range&&!table.rotation&&at.x<area.left+24);
    const pinCol=Boolean(range&&!table.rotation&&at.y<area.top+24);
    this.controls.row.toggleAttribute("data-pinned",pinRow);
    this.controls.col.toggleAttribute("data-pinned",pinCol);
    this.controls.row.style.left=pinRow?area.left+6-at.x+"px":"";
    this.controls.col.style.top=pinCol?area.top+54-at.y+"px":"";
    this.controls.addRow.hidden=this.controls.addCol.hidden=this.desktop&&!!range;
    this.controls.row.setAttribute("aria-pressed",String(this.axis==="row"));
    this.controls.col.setAttribute("aria-pressed",String(this.axis==="col"));
    this.controls.addRow.disabled=!fitsTable(rows+1,cols);this.controls.addCol.disabled=!fitsTable(rows,cols+1);
    if(this.menuAxis){
      this.menu.style.maxHeight=Math.max(80,area.bottom-area.top-12)+"px";
      this.menu.style.maxWidth=Math.max(120,area.right-area.left-12)+"px";
      const left=this.menuAxis==="row"?(pinRow?area.left+36:at.x-24):at.x+colX;
      const top=this.menuAxis==="row"?at.y+rowY:(pinCol?area.top+84:at.y);
      const x=Math.max(area.left+4,Math.min(left,area.right-this.menu.offsetWidth-4));
      const y=Math.max(area.top+4,Math.min(top,area.bottom-this.menu.offsetHeight-4));
      const offset=worldToLocal({x,y},{at,width:w,height:h,rotation:table.rotation});
      Object.assign(this.menu.style,{left:offset.x+"px",top:offset.y+"px",transformOrigin:"0 0",
        transform:table.rotation?"rotate("+(-table.rotation)+"rad)":""});
    }
    this.highlight.hidden=!range||Boolean(this.edit);
    if(range){
      const rect=unrotatedRange(table,range);
      Object.assign(this.highlight.style,{left:(rect.at.x-table.at.x)*z+"px",top:(rect.at.y-table.at.y)*z+"px",
        width:rect.width*z+"px",height:rect.height*z+"px"});
    }
    const item=this.appearance(table,range),overlay=this.overlay;
    const target:FormatTarget={layout:"table",id:[table.id,range?.anchor.row,range?.anchor.col,range?.focus.row,range?.focus.col].join("/"),
      capabilities:tableCapabilities,values:{color:standaloneInk(item,theme),autoInk:!item.colorMode,background:item.background,
        fontFamily:item.fontFamily??"system",fontSize:item.fontSize,fontWeight:item.fontWeight??400,italic:Boolean(item.italic),
        strike:Boolean(item.strike),underline:Boolean(item.underline),align:item.align},
      get composing(){return overlay.inComposition;},focus:()=>{const field=this.overlay.field??this.canvas;if(document.activeElement!==field)field.focus({preventScroll:true});},
      apply:(change,gesture)=>{
        const current=this.table;
        if(!current||current.id!==table.id||this.range!==range||this.editor.busy||this.editor.isLocked(current.id))return;
        const patch=tableStyleChange(change);
        if(this.edit){
          this.edit.patch={...this.edit.patch,...patch};
          const field=this.textFor(current,focus,this.edit.patch);this.decorateField(field);
          this.overlay.restyle(field,{kind:"cell",id:table.id,...focus,style:this.edit.patch});
        }else this.commit(formatCells(current,range,patch),"修改表格文字格式",gesture);
        this.refresh();
      },
    };
    const anchor={left:Math.max(area.left,at.x),right:Math.min(area.right,at.x+w),top:at.y-20,bottom:at.y+h+25};
    return {target,anchor};
  }
}
