import {DEFAULT_SHAPE_STROKE,MAX_SHAPE_STROKE} from "../core/document.ts";
import type {BoardDocument,ShapeObject} from "../core/document.ts";
import {planShapeTransform} from "../session/shape-properties.ts";
import type {ShapeTransform} from "../session/shape-properties.ts";
import type {EditorSession} from "../session/editor.ts";
import {fillPresets,liveColor,liveSwatches,strokePresets} from "./property-color.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

export function shapeProperties(editor:EditorSession,item:ShapeObject,enabled:()=>boolean,desktop=false){
  const form=document.createElement("form");form.className="transform";form.dataset.shapeProperties="true";
  const live=liveProperties(editor,form,enabled),appearance=propertySection(form,"节点外观");
  const shape=(doc:BoardDocument)=>doc.objects[item.id] as ShapeObject;
  const paint=(doc:BoardDocument,style:Partial<NonNullable<ShapeTransform["shapeStyle"]>>)=>{
    const s=shape(doc);
    return planShapeTransform(doc,s,{...s.at,shapeStyle:{rotation:s.rotation,strokeWidth:s.strokeWidth??DEFAULT_SHAPE_STROKE,...style}},editor.hiddenIds);
  };
  const colorField=(key:"fill"|"stroke")=>liveColor(live,()=>editor.doc,appearance,key,key==="fill"?"填充":"描边颜色",
    d=>shape(d)[key],(d,value)=>paint(d,{[key]:value}),{allowTransparent:key==="fill"});
  for(const [field,colors,caption] of [["fill",fillPresets,"填充"],["stroke",strokePresets,"描边"]] as const){
    if(desktop)colorField(field);
    liveSwatches(live,appearance,field,caption,colors,()=>shape(editor.doc)[field],(d,color)=>paint(d,{[field]:color}));
  }
  live.number(appearance,"strokeWidth","描边粗细",d=>shape(d).strokeWidth??DEFAULT_SHAPE_STROKE,(d,n)=>paint(d,{strokeWidth:n}),0,MAX_SHAPE_STROKE,false,desktop?0.25:undefined);
  if(item.shape==="rect")live.number(appearance,"radius","圆角",d=>shape(d).cornerRadius,(d,radius)=>paint(d,{radius}),0,undefined,false,desktop?1:undefined);
  if(!desktop){colorField("fill");colorField("stroke");}
  else{
    const hint=propertyWidget(appearance,{kind:"shape-preview",shape:item.shape});
    const preview=hint.querySelector<SVGElement>("rect,path")!;
    live.watch(()=>{
      const s=shape(editor.doc);
      preview.style.fill=s.fill;preview.style.stroke=s.stroke;
      preview.style.strokeWidth=String(Math.min(4,s.strokeWidth??DEFAULT_SHAPE_STROKE));
      if(s.shape==="rect")preview.setAttribute("rx",String(Math.min(9,s.cornerRadius*18/s.height)));
    });
  }
  return live;
}
