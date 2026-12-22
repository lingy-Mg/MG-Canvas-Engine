import {tr} from "./i18n.ts";
import {worldToScreen} from "../core/geometry.ts";
import {layoutApps} from "../features/app-layout.ts";
import {movePatches} from "../session/transform.ts";
import {btn,choose,el,input,labelled,row,type Host} from "./interaction-ui.ts";

type Layout=ReturnType<typeof layoutApps>;
type Mode="row"|"column"|"grid";

/** Only outlines live in the overlay. No session preview or document edit is
 * borrowed, so a camera change can simply redraw in CSS pixels. */
export function layoutOutlines(host:Host){
  const overlay=el("div","","mc-layout-outline");
  overlay.setAttribute("aria-hidden","true");
  return (plan?:Layout)=>{
    if(!plan){overlay.remove();return;}
    const camera=host.editor.camera;
    overlay.replaceChildren(...plan.frames.map((box,i)=>{
      const p=worldToScreen(box,camera),frame=el("div");
      frame.append(el("span",String(i+1)));
      Object.assign(frame.style,{left:p.x+"px",top:p.y+"px",width:box.width*camera.zoom+"px",height:box.height*camera.zoom+"px"});
      return frame;
    }));
    if(!overlay.isConnected)host.canvas.parentElement?.append(overlay);
  };
}

export function appLayoutTools(host:Host,ids:string[],hasDraft=()=>false,preview=layoutOutlines(host)){
  const e=host.editor,generation=e.generation;
  const single=ids.length===1,body=el("div","","mc-layout-controls");
  const options=el("details","","mc-layout-options"),message=el("output"),directions=el("div","","mc-layout-modes");
  const avoid=input("","checkbox"),gap=input("24","number"),columns=input(String(Math.ceil(Math.sqrt(ids.length))),"number");
  const align=choose({start:tr("起始边"),center:tr("居中"),end:tr("末端边")});
  const left=input("","number",tr("当前位置")),top=input("","number",tr("当前位置"));
  const columnField=labelled(tr("列数"),columns);
  const settings=el("details","","mc-layout-origin");
  const apply=btn(single?tr("移动到此处"):tr("应用排列"),commit,"mc-layout-apply");
  avoid.checked=true;
  gap.min="0";gap.max="2000";columns.min="1";columns.max="100";
  message.setAttribute("role","status");
  let mode:Mode|undefined,plan:Layout|undefined,frame=0,disposed=false;
  let stop:undefined|(()=>void);
  function clear(){
    stop?.();stop=undefined;
    if(frame)cancelAnimationFrame(frame);
    frame=0;
    plan=undefined;apply.disabled=true;preview();
  }
  function compute(){
    if(e.generation!==generation||e.busy||e.preview)throw new Error(tr("请先完成当前编辑"));
    if(hasDraft())throw new Error(tr("请先保存脚本修改"));
    const number=(field:HTMLInputElement,optional=false)=>{
      if(!field.validity.valid||(!field.value&&!optional))throw new Error(tr("请填写有效的整数"));
      return field.value?field.valueAsNumber:undefined;
    };
    return layoutApps(e.doc,{ids,layout:mode??"row",columns:mode==="grid"?number(columns):undefined,
      gap:number(gap),align:align.value,avoid:avoid.checked,x:number(left,true),y:number(top,true)},
      id=>!!e.doc.objects[id]&&!e.isLocked(id)&&!e.isHidden(id)&&!host.covered(id));
  }
  function update(){
    clear();
    message.classList.remove("mc-layout-error");
    if(disposed||!body.isConnected||single&&!options.open)return;
    if(!single&&!mode){message.textContent=tr("选择排列方式后预览位置");return;}
    try{
      plan=compute();
      apply.disabled=!plan.objects.length;
      const why=plan.shifted?tr("已避开已有内容"):"";
      message.textContent=apply.disabled?tr("已在目标位置"):(plan.count>1?plan.rows+tr(" 行 × ")+plan.columns+tr(" 列"):tr("整体移动"))+
        " · "+plan.width+" × "+plan.height+(why?" · "+why:"");
      if(apply.disabled)return;
      preview(plan);
      const doc=e.doc,locks=e.lockRevision,visibility=e.visibilityRevision,selection=e.selectedIds;
      let camera=e.camera;
      stop=e.listen(()=>{
        if(e.doc!==doc||e.selectedIds!==selection||e.busy||e.lockRevision!==locks||e.visibilityRevision!==visibility){
          clear();message.textContent=tr("画板已变化，请重新预览");return;
        }
        if(camera!==e.camera){camera=e.camera;preview(plan);}
      });
    }catch(error){message.classList.add("mc-layout-error");message.textContent=(error as Error).message;}
  }
  function schedule(){
    apply.disabled=true;
    if(frame)cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{frame=0;update();});
  }
  function commit(){
    if(!plan||disposed)return;
    try{
      const result=compute();
      if(!result.objects.length){clear();message.textContent=tr("已在目标位置");return;}
      const patches=movePatches(new Map(result.objects.map(item=>[item.id,item])));
      clear();
      if(!e.commitEdit({label:tr("排列组件"),patches},generation))throw new Error(tr("组件已变化，请重新预览"));
      message.textContent=tr("已应用排列");
      host.notify(single?tr("已移动组件"):tr("已应用组件排列"),true);
    }catch(error){clear();message.classList.add("mc-layout-error");message.textContent=(error as Error).message;}
  }
  if(single){
    options.append(el("summary",tr("自动放置")),body);
    body.append(el("p",tr("按左上角坐标整体移动。主按钮会连同成员一起移动。")));
    body.append(row(labelled(tr("左边界 X"),left),labelled(tr("上边界 Y"),top)),labelled(tr("留白"),gap));
    options.onkeydown=e=>{if(e.key==="Escape"&&!e.isComposing){e.stopPropagation();options.open=false;clear();}};
    options.ontoggle=()=>{if(options.open)schedule();else clear();};
  }else{
    for(const key of ["row","column","grid"] as const){
      const button=btn(({row:tr("横排"),column:tr("竖排"),grid:tr("网格")})[key],()=>{
        mode=key;
        for(const item of directions.children)item.setAttribute("aria-pressed",String(item===button));
        columnField.hidden=key!=="grid";
        align.options[0].text=key==="row"?tr("顶部"):key==="column"?tr("左侧"):tr("左上");
        align.options[2].text=key==="row"?tr("底部"):key==="column"?tr("右侧"):tr("右下");
        update();
      });
      button.dataset.layout=key;button.setAttribute("aria-pressed","false");directions.append(button);
    }
    columnField.hidden=true;
    settings.append(el("summary",tr("指定左上角")),row(labelled(tr("左边界 X"),left),labelled(tr("上边界 Y"),top)));
    body.append(directions,row(labelled(tr("间距"),gap),columnField,labelled(tr("对齐"),align)),settings);
  }
  body.append(labelled(tr("避开已有内容"),avoid),message,apply);
  message.textContent=single?"":tr("选择排列方式后预览位置");apply.disabled=true;
  body.addEventListener("input",schedule);
  return {root:single?options:body,dispose:()=>{disposed=true;clear();}};
}
