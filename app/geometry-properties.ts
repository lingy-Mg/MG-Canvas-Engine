import {tr} from "./i18n.ts";
import type {BoardDocument} from "../core/document.ts";
import type {EditorSession} from "../session/editor.ts";
import {inspectorGeometry,planInspectorGeometry,stepInspectorGeometry,type GeometryAxis} from "../session/inspector-geometry.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

export type GeometryProperties=NonNullable<ReturnType<typeof geometryProperties>>;

/** The header owns the toggle, independently of the current tab. The image ratio is a
 * document preference. For other boxes it belongs only to this selection. */
export function geometryProperties(editor:EditorSession,enabled:()=>boolean,locate:()=>void,panel:"property"|"component",toggleImageRatio?:()=>void){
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
  const position=document.createElement("section"),heading=document.createElement("h3"),grid=document.createElement("div");
  position.dataset.custom="geometry";position.id=panel+"-geometry-fields";
  heading.textContent=title;grid.className="geometry-fields";
  const units=document.createElement("span");
  units.className="geometry-units";units.textContent=frame.reference??"px";heading.append(units);
  position.append(heading,grid);form.append(position);
  const trigger=document.createElement("span");
  trigger.className="geometry-trigger";
  let priorScroll=0;
  const button=propertyWidget(trigger,{kind:"action",title,glyph:"geometry",label:"",className:"workspace-command",run:()=>{
    const scroll=form.parentElement!,open=!!position.hidden;
    if(open)priorScroll=scroll.scrollTop;
    setExpanded(open);
    scroll.scrollTop=open?0:priorScroll;
  }},form);
  button.id=panel+"-geometry";
  button.setAttribute("aria-controls",position.id);
  function setExpanded(open:boolean){
    button.setAttribute("aria-expanded",String(open));
    position.hidden=!open;
    if(panel==="property")form.hidden=!open;
    if(!open)for(const group of position.querySelectorAll<HTMLDetailsElement>("details[open]"))group.open=false;
  }
  setExpanded(false);
  let linked=false;
  const field=(axis:GeometryAxis,symbol:string,caption:string)=>{
    const size=axis==="width"||axis==="height";
    const input=live.number(grid,"geometry-"+axis,caption,d=>read(d)?.[axis],
      (d,v)=>planInspectorGeometry(d,ids,axis,v,editor.hiddenIds,linked,read(d)),
      size?1:undefined,size?1_000_000:undefined,axis!=="rotation",(steps,bypass)=>{
        const value=read(editor.doc);
        if(value)return stepInspectorGeometry(value,axis,steps,bypass?undefined:editor.activeGrid);
      },symbol);
    input.parentElement!.title=caption+tr(" · 滚轮或 ↑↓ 微调，Shift 加速")+(axis==="rotation"?"":tr(" · Alt / Option 暂停吸附"));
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
  return {...live,position,trigger,setExpanded};
}
