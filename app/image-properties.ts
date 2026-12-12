import type {BoardDocument,ImageObject} from "../core/document.ts";
import {planImageTransform} from "../session/image-properties.ts";
import type {ImageTransform} from "../session/image-properties.ts";
import type {EditorSession} from "../session/editor.ts";
import {liveProperties} from "./property-draft.ts";

export function imageProperties(editor:EditorSession,item:ImageObject,enabled:()=>boolean){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled);
  const image=(d:BoardDocument)=>d.objects[item.id] as ImageObject;
  const change=(d:BoardDocument,v:Partial<ImageTransform>)=>planImageTransform(d,image(d),{...image(d).at,...v});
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
