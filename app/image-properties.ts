import {isImageAsset,type BoardDocument,type ImageObject} from "../core/document.ts";
import {planImageTransform} from "../session/image-properties.ts";
import type {ImageTransform} from "../session/image-properties.ts";
import type {EditorSession} from "../session/editor.ts";
import {liveProperties} from "./property-draft.ts";
import {customFields,numberPresets,propertySection} from "./property-choices.ts";
import {propertyWidget} from "./property-view.ts";

export function imageProperties(editor:EditorSession,item:ImageObject,enabled:()=>boolean,desktop=false){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled);
  const image=(d:BoardDocument)=>d.objects[item.id] as ImageObject;
  const change=(d:BoardDocument,v:Partial<ImageTransform>)=>planImageTransform(d,image(d),{...image(d).at,...v});
  const options={
    rotate:()=>live.write(form,"顺时针旋转图片",d=>change(d,{imageRotation:(image(d).rotation+Math.PI/2)%(2*Math.PI)}),false),
    toggleRatio:()=>live.write(form,"修改图片比例锁定",d=>change(d,{lockRatio:image(d).lockAspect===false}),false),
    restoreRatio:()=>live.write(form,"恢复图片原始比例",d=>change(d,{imageNaturalRatio:true,ratioDriver:"width"}),false),
    toggleShadow:()=>live.write(form,"设置图片阴影",d=>{
      const next={...image(d)};
      if(next.shadow===false)delete next.shadow;else next.shadow=false;
      return next;
    },false),
  };
  if(desktop){
    const grid=propertySection(form,"画布尺寸"),asset=editor.doc.assets[item.assetId];
    if(isImageAsset(asset)){
      const original=document.createElement("span");original.className="property-info";
      original.textContent=`原图 ${asset.pixelWidth} × ${asset.pixelHeight} px`;
      grid.previousElementSibling!.append(original);
      const scales=[25,50,100,200];
      numberPresets(grid,live,editor,"原图比例",scales,d=>{
        const s=image(d);
        return scales.find(n=>s.width===Math.max(1,Math.round(asset.pixelWidth*n/100))&&
          s.height===Math.max(1,Math.round(asset.pixelHeight*n/100)));
      },(d,n)=>change(d,{imageScale:n/100}),"%");
    }
    const detail=customFields(grid,"image","自定义尺寸");
    for(const side of ["width","height"] as const){
      live.number(detail,side==="width"?"imageWidth":"imageHeight",side==="width"?"宽度":"高度",d=>image(d)[side],
        (d,n)=>change(d,{[side]:n,ratioDriver:side}),1,undefined,true,1);
    }
    const ratio=propertyWidget(detail,{kind:"switch",name:"imageLock",caption:"锁定比例"}).querySelector("input")!;
    ratio.onchange=options.toggleRatio;
    propertyWidget(detail,{kind:"action",label:"恢复原始比例",glyph:"ratio",run:options.restoreRatio});
    live.number(detail,"imageRotation","旋转角度 °",d=>Number((image(d).rotation*180/Math.PI).toFixed(4)),
      (d,n)=>change(d,{imageRotation:n*Math.PI/180}),undefined,undefined,false,1);
    const style=propertySection(form,"外观");
    const shadow=propertyWidget(style,{kind:"switch",name:"imageShadow",caption:"阴影"}).querySelector("input")!;
    shadow.onchange=options.toggleShadow;
    propertyWidget(style,{kind:"action",label:"旋转 90°",glyph:"rotate",run:options.rotate});
    live.watch(()=>{
      const s=image(editor.doc);
      ratio.checked=s.lockAspect!==false;shadow.checked=s.shadow!==false;
    });
  }
  return {...live,options};
}
