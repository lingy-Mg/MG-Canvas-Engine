import {tr} from "./i18n.ts";
import {DEFAULT_SHAPE_STROKE,flowLabelDefaults,MAX_FLOW_LABEL_SIZE,MAX_SHAPE_STROKE,MIN_FLOW_LABEL_SIZE} from "../core/document.ts";
import type {BoardDocument,Id,ShapeObject} from "../core/document.ts";
import {isTextWeight} from "../core/text-style.ts";
import {planNodeChange,type NodeChange} from "../features/flow-node-style.ts";
import {canArrange,arrangeSelection} from "../features/arrange.ts";
import {diagramInk,type WorkspaceTheme} from "../platform/theme.ts";
import {darkFlowPaint} from "../scene/flow-palette.ts";
import type {EditorSession} from "../session/editor.ts";
import {resizable} from "../session/resize.ts";
import {geometryArrangeGroups} from "./desktop-menus.ts";
import {nodePresets} from "./node-presets.ts";
import {outlineProperties,roundEnds} from "./outline-properties.ts";
import {customFields,describeCustom,numberPresets,propertyChoice,propertySection} from "./property-choices.ts";
import {fillPresets,liveColor,liveSwatches,strokePresets,textPaintControls} from "./property-color.ts";
import {liveProperties,type LiveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

function arrangementHint(i:number,label:string,command:string,disabled:boolean,dimensions:string){
  return i<2?label:disabled?tr("请选可调整尺寸的独立对象，检查旋转、最小尺寸和图片比例锁定"):
    (command==="stack-y"?tr("统一宽高、左对齐、垂直等距"):command==="stack-x"?tr("统一宽高、顶对齐、水平等距"):label)+tr(" · 以先选对象为准 ")+dimensions;
}

export function objectAlignment(parent:HTMLElement,editor:EditorSession,enabled:()=>boolean,shortcutLabel:(id:string)=>string|undefined,compact=false){
  const grid=compact?customFields(parent,"spacing",tr("间距与对齐")):propertySection(parent,tr("对齐与分布")),hint=document.createElement("span");
  hint.className=compact?"custom-value":"property-info";grid.previousElementSibling!.append(hint);
  const align=canArrange(editor,"left"),distribute=canArrange(editor,"distribute-x");
  const reference=align&&editor.selectedIds.map(id=>editor.doc.objects[id]).find(resizable);
  const dimensions=reference?reference.width+" × "+reference.height:"";
  hint.textContent=!align?tr("Shift 多选后对齐"):dimensions?tr("基准 ")+dimensions:!distribute?tr("3 个起可等距"):"";
  if(compact){
    grid.className="component-spacing";
    if(!align){
      hint.textContent=editor.selectedIds.length>1?tr("同一组"):tr("多选后可调");
      const info=document.createElement("p");
      info.textContent=editor.selectedIds.length>1?tr("请选择两个独立对象，组内对象会一起移动。"):tr("按住 Shift 选择两个或更多对象，可设置水平或垂直间距。");
      grid.append(info);return grid.parentElement!;
    }
    hint.textContent=dimensions?tr("基准 ")+dimensions:tr("多选");
  }
  for(const [i,commands] of geometryArrangeGroups.entries()){
    if(i>=2&&!reference)continue;
    const row=document.createElement("div");row.className=i?"node-distribution":"node-alignment";grid.append(row);
    for(const [command,label] of commands){
      const disabled=i===0?!align:i===1?!distribute:!canArrange(editor,command);
      const detail=arrangementHint(i,label,command,disabled,dimensions);
      const b=propertyWidget(row,{kind:"action",label:i?label.replace(tr("分布"),""):"",glyph:command,
        title:label,disabled,className:"arrange-object",
        run:()=>{if(enabled()&&canArrange(editor,command))arrangeSelection(editor,command);}},parent);
      const key=shortcutLabel(command);b.dataset.arrange=command;b.title=key?detail+" · "+key:detail;
    }
  }
  if(align){
    const spacing=compact?document.createElement("div"):customFields(grid,"spacing",tr("自定义间距"));
    if(compact){spacing.className="component-gap";grid.prepend(spacing);}
    const field=propertyWidget(spacing,{kind:"number",name:"arrangeGap",caption:tr("间距"),value:24,min:0},parent).querySelector("input")!;
    field.required=true;field.step="1";field.inputMode="numeric";
    for(const [command,axis] of [["distribute-x",tr("水平")],["distribute-y",tr("垂直")]] as const){
      propertyWidget(spacing,{kind:"action",label:axis+tr("应用"),glyph:command,run:()=>{
        if(enabled()&&field.reportValidity())arrangeSelection(editor,command,field.valueAsNumber);
      }},parent);
    }
  }
  return grid.parentElement!;
}

function common<T>(doc:BoardDocument,ids:readonly Id[],read:(s:ShapeObject)=>T){
  const value=read(doc.objects[ids[0]] as ShapeObject);
  for(let i=1;i<ids.length;i++)if(value!==read(doc.objects[ids[i]] as ShapeObject))return;
  return value;
}

export function nodeAppearance(editor:EditorSession,ids:readonly Id[],enabled:()=>boolean){
  const form=document.createElement("form");form.className="transform";form.dataset.shapeProperties="true";
  const live=liveProperties(editor,form,enabled),doc=()=>editor.doc;
  const header=propertySection(form,tr("样式预设"));
  nodePresets(header,live,editor,ids);
  outlineProperties(header,live,editor,ids);
  const grid=customFields(header,"node-paint",tr("自定义样式"));
  describeCustom(grid,live,()=>common(doc(),ids,s=>{
    const thickness=s.strokeWidth??DEFAULT_SHAPE_STROKE;
    return s.shape==="rect"?tr("线宽 ")+thickness+tr(" · 圆角 ")+s.cornerRadius:tr("线宽 ")+thickness;
  })??tr("不同值"));
  const change=(d:BoardDocument,patch:NodeChange)=>planNodeChange(d,ids,patch);
  for(const [field,colors,caption] of [["fill",fillPresets,tr("填充")],["stroke",strokePresets,tr("描边")]] as const){
    const read=(d:BoardDocument)=>common(d,ids,s=>s[field]);
    const update=(d:BoardDocument,color:string)=>change(d,field==="fill"?{fill:color,keepFill:color!=="transparent"}:{stroke:color});
    liveColor(live,doc,grid,field,caption,read,update,{allowTransparent:field==="fill",placeholder:tr("不同值")});
    liveSwatches(live,grid,field,caption,colors,()=>read(doc()),update);
  }
  const width=live.number(grid,"strokeWidth",tr("描边粗细"),d=>common(d,ids,s=>s.strokeWidth??DEFAULT_SHAPE_STROKE),
    (d,strokeWidth)=>change(d,{strokeWidth}),0,MAX_SHAPE_STROKE,false,.25);
  width.placeholder=tr("不同值");
  if(ids.every(id=>(doc().objects[id] as ShapeObject).shape==="rect")){
    const radius=live.number(grid,"radius",tr("圆角"),d=>common(d,ids,s=>s.cornerRadius),(d,cornerRadius)=>change(d,{cornerRadius}),0,undefined,false,1);
    radius.placeholder=tr("不同值");
    roundEnds(grid,live,ids);
  }
  const toggle=propertyWidget(grid,{kind:"switch",name:"keepNodeFill",caption:tr("深色画布保留填充")}).querySelector("input")!;
  toggle.onchange=()=>live.write(toggle,"修改深色画布填充",d=>change(d,{keepFill:toggle.checked}),false);
  live.watch(()=>{
    const value=common(doc(),ids,s=>!!s.nodeStyle?.keepFill);
    toggle.indeterminate=value===undefined;toggle.checked=!!value;
  });
  return live;
}

export function nodeTypography(form:HTMLElement,live:LiveProperties,editor:EditorSession,ids:readonly Id[],theme:()=>WorkspaceTheme){
  const grid=propertySection(form,tr("文字对齐"));
  const doc=()=>editor.doc,change=(d:BoardDocument,patch:NodeChange)=>planNodeChange(d,ids,patch);
  const horizontal=propertyChoice(grid,"nodeAlign",tr("水平"),[["left",tr("居左")],["center",tr("居中")],["right",tr("居右")]],"center",
    el=>live.write(el,"修改节点文字水平对齐",d=>change(d,{align:horizontal.value}),false));
  const vertical=propertyChoice(grid,"nodeVerticalAlign",tr("垂直"),[["top",tr("顶部")],["middle",tr("居中")],["bottom",tr("底部")]],"middle",
    el=>live.write(el,"修改节点文字垂直对齐",d=>change(d,{verticalAlign:vertical.value}),false));
  const body=propertySection(form,tr("文字样式"));
  const fontSize=(d:BoardDocument)=>common(d,ids,s=>s.labelFontSize??flowLabelDefaults.shape.size);
  const resize=(d:BoardDocument,labelFontSize:number)=>change(d,{labelFontSize});
  numberPresets(body,live,editor,tr("字号"),[12,13,16,20,24],fontSize,resize);
  const detail=customFields(body,"node-type",tr("自定义文字"));
  live.number(detail,"flow-label-size",tr("字号"),fontSize,resize,MIN_FLOW_LABEL_SIZE,MAX_FLOW_LABEL_SIZE,true,1).placeholder=tr("不同值");
  const weight=propertyWidget(detail,{kind:"select",name:"flow-label-weight",caption:tr("字重"),
    values:[["mixed",tr("不同值")],["",tr("默认")],["400",tr("常规")],["500",tr("中等")],["600",tr("半粗")],["700",tr("粗体")]]}).querySelector("select")!;
  weight.options[0].disabled=true;weight.options[0].hidden=true;
  weight.onchange=()=>live.write(weight,"修改节点字重",d=>{
    const v=Number(weight.value);
    if(!weight.value)return change(d,{labelFontWeight:null});
    if(isTextWeight(v))return change(d,{labelFontWeight:v});
  },false);
  const direction=propertyChoice(detail,"flow-label-direction",tr("文字方向"),[["horizontal",tr("横排")],["vertical",tr("竖排")]],"horizontal",
    el=>live.write(el,"修改节点文字方向",d=>change(d,{labelDirection:direction.value}),false));
  textPaintControls(live,doc,detail,"nodeTextColor",d=>common(d,ids,s=>
    s.nodeStyle?.textColor??diagramInk(theme()==="dark"?darkFlowPaint(s).fill:s.fill,theme())),
    d=>common(d,ids,s=>!s.nodeStyle?.textColor)===true,(d,color)=>change(d,{textColor:color??null}));
  live.watch(()=>{
    horizontal.value=common(doc(),ids,s=>s.nodeStyle?.align??"center");
    vertical.value=common(doc(),ids,s=>s.nodeStyle?.verticalAlign??"middle");
    direction.value=common(doc(),ids,s=>s.labelDirection??"horizontal");
    weight.value=common(doc(),ids,s=>String(s.labelFontWeight??""))??"mixed";
  });
}
