import {tr} from "./i18n.ts";
import {propertyWidget} from "./property-view.ts";
import {MAX_PATH_STROKE} from "../core/document.ts";
import type {BoardDocument,VectorPath} from "../core/document.ts";
import {pathFill,withPathAppearance} from "../features/vector-path.ts";
import type {EditorSession} from "../session/editor.ts";
import {fillPresets,liveColor,liveSwatches,strokePresets} from "./property-color.ts";
import {customFields,numberPresets,propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {outlineProperties} from "./outline-properties.ts";

export function pathInspector(editor:EditorSession,item:VectorPath,whole:()=>boolean,canStyle:()=>boolean,editVertices:()=>void,desktop=false){
  const form=document.createElement("div"),style=document.createElement("form"),actions=document.createElement("div");
  form.className="path-sections";style.className="transform";actions.style.display="contents";
  const live=liveProperties(editor,style,canStyle);
  const grid=propertySection(style,desktop?tr("描边"):(item.closed?tr("闭合路径"):tr("开放路径"))+" · "+item.vertices.length+tr(" 个顶点"));
  const path=(d:BoardDocument)=>d.objects[item.id] as VectorPath;
  const paint=(d:BoardDocument,v:string)=>withPathAppearance(path(d),v,path(d).strokeWidth,path(d).fill);
  const width=(d:BoardDocument)=>path(d).strokeWidth;
  const resize=(d:BoardDocument,n:number)=>withPathAppearance(path(d),path(d).stroke,n,path(d).fill);
  if(desktop){
    liveSwatches(live,grid,"stroke",tr("描边"),strokePresets,()=>path(editor.doc).stroke,paint);
    numberPresets(grid,live,editor,tr("线宽"),[1,2,3,4,6],width,resize);
  }
  outlineProperties(grid,live,editor,[item.id]);
  const detail=desktop?customFields(grid,"stroke",tr("自定义描边")):grid;
  liveColor(live,()=>editor.doc,detail,"pathStroke",tr("描边颜色"),d=>path(d).stroke,paint);
  live.number(detail,"pathWidth",tr("描边粗细"),width,resize,.25,MAX_PATH_STROKE,false,desktop?0.25:undefined);
  if(item.closed){
    const fill=(d:BoardDocument,v?:string)=>withPathAppearance(path(d),path(d).stroke,path(d).strokeWidth,v);
    const area=desktop?propertySection(style,tr("填充")):grid;
    const check=propertyWidget(area,{kind:"switch",name:"pathFilled",caption:tr("启用填充")}).querySelector("input")!;
    let previous=item.fill??pathFill;
    check.addEventListener("change",()=>live.write(check,"修改路径填充",d=>fill(d,check.checked?previous:undefined),false));
    if(desktop)liveSwatches(live,area,"fill",tr("填充"),fillPresets,()=>path(editor.doc).fill??"transparent",
      (d,v)=>fill(d,v==="transparent"?undefined:v));
    const color=liveColor(live,()=>editor.doc,desktop?customFields(area,"fill",tr("自定义填充")):area,
      "pathFill",tr("填充颜色"),d=>path(d).fill,fill,{placeholder:tr("默认 · ")+pathFill},d=>path(d).fill??previous);
    live.watch(()=>{
      const value=path(editor.doc).fill;
      if(value)previous=value;
      check.checked=value!==undefined;color.input.disabled=color.picker.disabled=!check.checked;
    });
  }
  propertyWidget(actions,{kind:"action",label:tr("编辑顶点"),className:"button inline-action",
    run:()=>{if(live.current()){live.finish();editVertices();}}},style);
  form.append(style,actions);
  const syncMode=()=>{actions.hidden=!whole();style.hidden=!canStyle();};
  syncMode();return {form,syncMode,reset:live.reset,dispose:live.dispose};
}
