import type {BoardDocument,ImageObject} from "../core/document.ts";
import {planImageTransform} from "../session/image-properties.ts";
import type {ImageTransform} from "../session/image-properties.ts";
import type {EditorSession} from "../session/editor.ts";
import {inspectorDegrees,liveProperties} from "./property-draft.ts";
import {propertySection} from "./property-choices.ts";

export function imageProperties(editor:EditorSession,item:ImageObject,enabled:()=>boolean){
  const form=document.createElement("form");form.className="transform";
  const grid=propertySection(form,"图片位置与尺寸"),live=liveProperties(editor,form,enabled);
  const image=(d:BoardDocument)=>d.objects[item.id] as ImageObject;
  const change=(d:BoardDocument,v:Partial<ImageTransform>)=>planImageTransform(d,image(d),{...image(d).at,...v});
  for(const [key,title] of [["x","X"],["y","Y"],["width","W 宽度"],["height","H 高度"]] as const){
    const size=key==="width"||key==="height";
    live.number(grid,key,title,d=>size?image(d)[key]:image(d).at[key],
      (d,n)=>change(d,{[key]:n,ratioDriver:size?key:undefined}),size?1:undefined,undefined,true);
  }
  live.number(grid,"rotation","旋转 °",d=>inspectorDegrees(image(d).rotation),(d,n)=>change(d,{imageRotation:n*Math.PI/180}));
  return {...live,options:{
    rotate:()=>live.write(form,"顺时针旋转图片",d=>change(d,{imageRotation:(image(d).rotation+Math.PI/2)%(2*Math.PI)}),false),
    toggleRatio:()=>live.write(form,"修改图片比例锁定",d=>change(d,{lockRatio:image(d).lockAspect===false}),false),
    restoreRatio:()=>live.write(form,"恢复图片原始比例",d=>change(d,{imageNaturalRatio:true,ratioDriver:"width"}),false),
    toggleShadow:()=>live.write(form,"设置图片阴影",d=>{
      const next={...image(d)};
      if(next.shadow===false)delete next.shadow;else next.shadow=false;
      return next;
    },false),
  }};
}
