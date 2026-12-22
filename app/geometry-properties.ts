import {tr} from "./i18n.ts";
import type {BoardDocument} from "../core/document.ts";
import type {EditorSession} from "../session/editor.ts";
import {inspectorGeometry,planInspectorGeometry,type GeometryAxis} from "../session/inspector-geometry.ts";
import {customFields,describeCustom} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

/** One disclosure above the scope-specific controls. The image ratio is a
 * document preference. For other boxes it belongs only to this selection. */
export function geometryProperties(editor:EditorSession,enabled:()=>boolean,locate:()=>void,toggleImageRatio?:()=>void){
  const ids=editor.selectedIds;
  let documentAtRead=editor.doc,frame=inspectorGeometry(documentAtRead,ids);
  if(!frame)return;
  const read=(doc:BoardDocument)=>{
    if(documentAtRead!==doc){
      documentAtRead=doc;
      frame=inspectorGeometry(doc,ids);
    }
    return frame;
  };
  const form=document.createElement("form");
  form.className="geometry-properties";
  const live=liveProperties(editor,form,enabled);
  const multi=ids.length>1,dimensions=frame.width!==undefined,uniform=frame.uniform;
  const title=dimensions?(multi?tr("选区位置与尺寸"):tr("位置与尺寸")):tr("位置");
  const grid=customFields(form,"geometry",title);
  grid.className="geometry-fields";
  const summary=grid.previousElementSibling!;
  const units=document.createElement("span");
  units.className="geometry-units";units.textContent=frame.reference??"px";summary.append(units);
  describeCustom(grid,live,()=>{
    const from=read(editor.doc);
    return from?"X "+from.x+"　Y "+from.y:"";
  });
  let linked=false;
  const field=(axis:GeometryAxis,symbol:string,caption:string)=>{
    const size=axis==="width"||axis==="height";
    const input=live.number(grid,"geometry-"+axis,caption,d=>read(d)?.[axis],
      (d,v)=>planInspectorGeometry(d,ids,axis,v,editor.hiddenIds,linked,read(d)),
      size?1:undefined,size?1_000_000:undefined,axis!=="rotation",1,symbol);
    if(frame?.bound||size&&frame?.[axis]===0)input.disabled=true;
  };
  function action(parent:HTMLElement,glyph:string,title:string,label:string,run:()=>void){
    return propertyWidget(parent,{kind:"action",title,glyph,label,className:"geometry-action",run},form);
  }
  field("x","X",tr("位置 X"));field("y","Y",tr("位置 Y"));
  action(grid,"locate",tr("定位选区"),"",locate);
  if(frame.bound){
    const hint=document.createElement("span");
    hint.className="property-info";hint.textContent=tr("两端已绑定。可在「端点与拐点」重绑或解绑。");
    grid.append(hint);
  }
  if(dimensions){
    field("width",tr("宽"),tr("宽度"));field("height",tr("高"),tr("高度"));
    const ratio=action(grid,"proportion",uniform?tr("仅支持等比缩放"):tr("锁定比例"),"",()=>{
      if(toggleImageRatio)toggleImageRatio();
      else {linked=!linked;ratio.setAttribute("aria-pressed",String(linked));}
    });
    if(uniform)ratio.setAttribute("disabled","");
    live.watch(()=>{
      const item=editor.doc.objects[ids[0]];
      const on=uniform||(toggleImageRatio&&item.kind==="image"?item.lockAspect!==false:linked);
      ratio.setAttribute("aria-pressed",String(on));
    });
  }
  if(frame.rotation!==undefined){
    field("rotation","∠",tr("旋转角度 °"));
    const turns=document.createElement("div");turns.className="geometry-turns";grid.append(turns);
    for(const sign of [-1,1]){
      const name=(sign<0?tr("逆"):tr("顺"))+tr("时针旋转 90°");
      const button=action(turns,"rotate",name,"90°",()=>live.write(button,name,d=>{
        const f=read(d);
        if(f?.rotation!==undefined)return planInspectorGeometry(d,ids,"rotation",(f.rotation+90*sign)%360,editor.hiddenIds,false,f);
      },false));
    }
  }
  return live;
}
