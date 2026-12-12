import {DEFAULT_SHAPE_STROKE,MAX_SHAPE_STROKE} from "../core/document.ts";
import type {BoardDocument,ShapeObject} from "../core/document.ts";
import {planShapeTransform} from "../session/shape-properties.ts";
import type {ShapeTransform} from "../session/shape-properties.ts";
import type {EditorSession} from "../session/editor.ts";
import {liveColor,liveSwatches,strokePresets} from "./property-color.ts";
import {propertySection} from "./property-choices.ts";
import {inspectorDegrees,liveProperties} from "./property-draft.ts";

const fillPresets=[["无填充","transparent"],["白色","#ffffff"],["浅蓝","#dbeafe"],["薄荷绿","#cceee1"],["浅黄","#ffedb8"],["淡紫","#e6dcff"],["浅红","#ffd8d8"]] as const;

export function shapeProperties(editor:EditorSession,item:ShapeObject,enabled:()=>boolean,desktop=false){
  const form=document.createElement("form");form.className="transform";form.dataset.shapeProperties="true";
  const live=liveProperties(editor,form,enabled),geometry=propertySection(form,"位置与尺寸"),appearance=propertySection(form,"节点外观");
  const shape=(doc:BoardDocument)=>doc.objects[item.id] as ShapeObject;
  const transform=(doc:BoardDocument,values:Partial<ShapeTransform>,style:Partial<NonNullable<ShapeTransform["shapeStyle"]>>={})=>{
    const s=shape(doc);
    return planShapeTransform(doc,s,{...s.at,...values,shapeStyle:{rotation:s.rotation,strokeWidth:s.strokeWidth??DEFAULT_SHAPE_STROKE,...style}},editor.hiddenIds);
  };
  for(const [key,title] of [["x","X"],["y","Y"],["width","W 宽度"],["height","H 高度"]] as const){
    const pos=key==="x"||key==="y";
    live.number(geometry,key,title,d=>pos?shape(d).at[key]:shape(d)[key],(d,n)=>transform(d,{[key]:n}),pos?undefined:1,undefined,true);
  }
  live.number(geometry,"rotation","旋转 °",d=>inspectorDegrees(shape(d).rotation),(d,n)=>transform(d,{},{rotation:n*Math.PI/180}));
  if(item.shape==="rect")live.number(geometry,"radius","圆角",d=>shape(d).cornerRadius,(d,n)=>transform(d,{},{radius:n}),0);
  const colorField=(key:"fill"|"stroke")=>liveColor(live,()=>editor.doc,appearance,key,key==="fill"?"填充":"描边颜色",
    d=>shape(d)[key],(d,value)=>transform(d,{},{[key]:value}),{allowTransparent:key==="fill"});
  for(const [paint,colors,caption] of [["fill",fillPresets,"填充"],["stroke",strokePresets,"描边"]] as const){
    if(desktop)colorField(paint);
    liveSwatches(live,appearance,paint,caption,colors,()=>shape(editor.doc)[paint],(d,color)=>transform(d,{},{[paint]:color}));
  }
  live.number(appearance,"strokeWidth","描边粗细",d=>shape(d).strokeWidth??DEFAULT_SHAPE_STROKE,(d,n)=>transform(d,{},{strokeWidth:n}),0,MAX_SHAPE_STROKE);
  if(!desktop){colorField("fill");colorField("stroke");}
  return live;
}
