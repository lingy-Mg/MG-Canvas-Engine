import {tr} from "./i18n.ts";
import {DEFAULT_SHAPE_STROKE,MAX_SHAPE_STROKE} from "../core/document.ts";
import type {BoardDocument,ShapeObject} from "../core/document.ts";
import {planShapeTransform} from "../session/shape-properties.ts";
import type {ShapeTransform} from "../session/shape-properties.ts";
import type {EditorSession} from "../session/editor.ts";
import {fillPresets,liveColor,liveSwatches,strokePresets} from "./property-color.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {outlineProperties,roundEnds} from "./outline-properties.ts";

export function shapeProperties(editor:EditorSession,item:ShapeObject,enabled:()=>boolean){
  const form=document.createElement("form");form.className="transform";form.dataset.shapeProperties="true";
  const live=liveProperties(editor,form,enabled),appearance=propertySection(form,tr("节点外观"));
  const shape=(doc:BoardDocument)=>doc.objects[item.id] as ShapeObject;
  const paint=(doc:BoardDocument,style:Partial<NonNullable<ShapeTransform["shapeStyle"]>>)=>{
    const s=shape(doc);
    return planShapeTransform(doc,s,{...s.at,shapeStyle:{rotation:s.rotation,strokeWidth:s.strokeWidth??DEFAULT_SHAPE_STROKE,...style}},editor.hiddenIds);
  };
  const colorField=(key:"fill"|"stroke")=>liveColor(live,()=>editor.doc,appearance,key,key==="fill"?tr("填充"):tr("描边颜色"),
    d=>shape(d)[key],(d,value)=>paint(d,{[key]:value}),{allowTransparent:key==="fill"});
  for(const [field,colors,caption] of [["fill",fillPresets,tr("填充")],["stroke",strokePresets,tr("描边")]] as const){
    liveSwatches(live,appearance,field,caption,colors,()=>shape(editor.doc)[field],
      (d,color)=>paint(d,{[field]:color}),field==="stroke"?tr("边框"):"");
  }
  live.number(appearance,"strokeWidth",tr("描边粗细"),d=>shape(d).strokeWidth??DEFAULT_SHAPE_STROKE,(d,n)=>paint(d,{strokeWidth:n}),0,MAX_SHAPE_STROKE);
  outlineProperties(appearance,live,editor,[item.id]);
  if(item.shape==="rect"){
    live.number(appearance,"radius",tr("圆角"),d=>shape(d).cornerRadius,(d,radius)=>paint(d,{radius}),0);
    roundEnds(appearance,live,[item.id]);
  }
  colorField("fill");colorField("stroke");
  return live;
}
