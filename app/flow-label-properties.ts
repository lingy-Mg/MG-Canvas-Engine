import {localized,tr} from "./i18n.ts";
import {flowLabelDefaults,MAX_FLOW_LABEL_SIZE,MIN_FLOW_LABEL_SIZE} from "../core/document.ts";
import type {BoardDocument,Connector,ShapeObject} from "../core/document.ts";
import {isTextWeight} from "../core/text-style.ts";
import type {EditorSession} from "../session/editor.ts";
import type {LiveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

const weights=localized(()=>([["",tr("默认")],["400",tr("常规")],["500",tr("中等")],["600",tr("半粗")],["700",tr("粗体")]] as const));

export function flowLabelProperties(grid:HTMLElement,live:LiveProperties,editor:EditorSession,item:ShapeObject|Connector,desktop=false){
  const current=(doc:BoardDocument)=>doc.objects[item.id] as ShapeObject|Connector;
  const defaultSize=flowLabelDefaults[item.kind].size;
  live.number(grid,"flow-label-size",tr("字号"),d=>current(d).labelFontSize??defaultSize,(d,labelFontSize)=>{
    const source=current(d);
    return labelFontSize===(source.labelFontSize??defaultSize)?source:{...source,labelFontSize};
  },MIN_FLOW_LABEL_SIZE,MAX_FLOW_LABEL_SIZE,true,desktop?1:undefined);
  const weight=propertyWidget(grid,{kind:"select",name:"flow-label-weight",caption:tr("字重"),values:weights}).querySelector("select")!;
  live.watch(()=>{weight.value=String(current(editor.doc).labelFontWeight??"");});
  weight.addEventListener("change",()=>live.write(weight,"修改字重",d=>{
    const source=current(d);
    if(!weight.value){
      const {labelFontWeight,...rest}=source;
      return labelFontWeight===undefined?source:rest;
    }
    const labelFontWeight=Number(weight.value);
    if(isTextWeight(labelFontWeight))return labelFontWeight===source.labelFontWeight?source:{...source,labelFontWeight};
  },false));
}
