import {tr} from "./i18n.ts";
import {propertyWidget} from "./property-view.ts";
import {DEFAULT_CONNECTOR_STROKE,MAX_CONNECTOR_STROKE} from "../core/document.ts";
import type {BoardDocument,Connector} from "../core/document.ts";
import {routes,arrows,heads,patterns} from "./connector-options.ts";
import {connectorOrange,planConnectorStyle} from "../features/flow.ts";
import type {ConnectorStyle} from "../features/flow.ts";
import {MAX_LABEL_LENGTH} from "../features/plain-text.ts";
import type {EditorSession} from "../session/editor.ts";
import {limitTextInput} from "./text-editor.ts";
import {flowLabelProperties} from "./flow-label-properties.ts";
import {liveColor,liveSwatches,strokePresets} from "./property-color.ts";
import {customFields,numberPresets,propertyChoice,propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";

export function connectorProperties(editor:EditorSession,item:Connector,enabled:()=>boolean,desktop=false){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled),line=(d:BoardDocument)=>d.objects[item.id] as Connector;
  const update=(d:BoardDocument,patch:Partial<ConnectorStyle>)=>{
    const s=line(d);return planConnectorStyle(d,s,{arrow:s.arrow,routing:s.routing,label:s.label,...patch});
  };
  const labelFields=propertySection(form,tr("连线标签"));
  const label=propertyWidget(labelFields,{kind:"input",name:"connectorLabel",label:tr("连线标签"),
    placeholder:tr("连线标签"),className:"flat-input"}) as HTMLInputElement;
  limitTextInput(label,Math.max(item.label.length,MAX_LABEL_LENGTH));
  live.input(label,"修改连线标签",d=>line(d).label,d=>update(d,{label:label.value}));
  flowLabelProperties(labelFields,live,editor,item,desktop);
  const grid=propertySection(form,tr("连线样式"));
  const route=propertyChoice(grid,"connectorRoute",tr("走线"),routes,item.routing,
    input=>live.write(input,"修改连线走线",d=>update(d,{routing:route.value}),false));
  const pattern=propertyChoice(grid,"connectorPattern",tr("线型"),patterns,item.linePattern??"solid",
    input=>live.write(input,"修改连线线型",d=>update(d,{linePattern:pattern.value}),false));
  const arrow=propertyChoice(grid,"connectorArrow",tr("箭头"),arrows,item.arrow,
    input=>live.write(input,"修改连线箭头",d=>update(d,{arrow:arrow.value}),false));
  const width=(d:BoardDocument)=>line(d).strokeWidth??DEFAULT_CONNECTOR_STROKE;
  const resize=(d:BoardDocument,strokeWidth:number)=>update(d,{strokeWidth});
  if(desktop){
    liveSwatches(live,grid,"stroke",tr("描边"),[[tr("主题橙"),connectorOrange],...strokePresets],()=>line(editor.doc).stroke,(d,stroke)=>update(d,{stroke}));
    numberPresets(grid,live,editor,tr("线宽"),[1,1.5,2,2.5,4],width,resize);
  }
  const detail=desktop?customFields(grid,"line",tr("自定义连线")):grid;
  const head=propertyChoice(detail,"connectorHead",tr("端点样式"),heads,item.arrowhead??"triangle",
    input=>live.write(input,"修改箭头样式",d=>update(d,{arrowhead:head.value}),false));
  live.watch(()=>{
    const current=line(editor.doc);
    route.value=current.routing;arrow.value=current.arrow;
    pattern.value=current.linePattern??"solid";head.value=current.arrowhead??"triangle";
    head.field.toggleAttribute("disabled",current.arrow==="none");
  });
  liveColor(live,()=>editor.doc,detail,"connectorStroke",tr("描边颜色"),d=>line(d).stroke,(d,stroke)=>update(d,{stroke}));
  live.number(detail,"connectorWidth",tr("描边粗细"),width,resize,.25,MAX_CONNECTOR_STROKE,false,desktop?0.25:undefined);
  return live;
}
