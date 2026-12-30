import {tr} from "./i18n.ts";
import type {Component} from "../features/components.ts";
import {checkProgram} from "../features/interaction-ai.ts";
import {lookup} from "../features/interaction-edits.ts";
import {btn,choose,dialog,el,input,labelled,row,type Host} from "./interaction-ui.ts";

export function parseTimes(value:string,duration:number){
  const values=value.trim().split(/[\s,，、;；]+/);
  if(!value.trim()||values.length>12)throw new Error(tr("请输入 1 至 12 个时间点，用逗号或空格分开"));
  return values.map((text,index)=>{
    if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)||Number(text)>duration)
      throw new Error(tr("第 {n} 个时间点应在 0 至 {max} 秒之间").replace("{n}",String(index+1)).replace("{max}",String(duration)));
    return Number(text);
  });
}

function visibleWorld(host:Host){
  const {zoom,offset}=host.editor.camera;
  const x=Math.floor(-offset.x/zoom),y=Math.floor(-offset.y/zoom);
  return {x,y,width:Math.ceil((host.canvas.clientWidth-offset.x)/zoom)-x,height:Math.ceil((host.canvas.clientHeight-offset.y)/zoom)-y};
}

/** Never ask the live player to seek. One dialog owns one isolated render and
 * one object URL at a time, including when changing options or pressing Esc. */
export function openSheet(host:Host,item:Component){
  const sample=host.sampleFrames;
  if(!sample)return;
  const {program}=checkProgram(item.interaction,lookup(host.editor.doc));
  const duration=program.timeline?.duration??0,canPress=!!program.app?.handlers.has("press");
  const d=dialog(host,tr("画面预览"),"mc-sheet");
  const defaults=duration?[0,+((duration/3).toFixed(3)),+((duration*2/3).toFixed(3)),duration]:[0];
  const seconds=input(defaults.join("，")),scope=choose({board:tr("整个画板"),view:tr("当前视口")});
  const press=input("","checkbox");
  const times=labelled(tr("时间点（秒）"),seconds),trigger=labelled(tr("先按一次主按钮"),press);
  times.className="mc-sheet-times";trigger.className="mc-sheet-press";
  trigger.hidden=!canPress;times.hidden=!duration;
  seconds.maxLength=200;
  const submit=btn(tr("生成预览"),()=>void generate(),"primary"),settings=row(times,labelled(tr("范围"),scope),trigger,submit);
  settings.classList.add("mc-sheet-controls");
  const info=el("p",duration?tr("0 至 ")+duration+tr(" 秒，最多 12 帧，用逗号或空格分开。"):tr("这个应用没有时间轴，只预览一帧。"));
  info.append(tr("从初始状态计算，不改变播放进度，也不写入画板。"));
  const stage=el("div","","mc-sheet-stage"),image=el("img"),status=el("span","","mi-side");
  image.alt=tr("画板预览");image.hidden=true;image.draggable=false;
  status.setAttribute("role","status");
  const zoom=btn(tr("查看原图"),()=>scale()),save=btn(tr("保存 PNG"),()=>void download(),"primary");
  const cancel=btn(tr("取消生成"),()=>abort());
  stage.append(image);
  d.body.append(settings,info,stage);
  d.foot.append(status,cancel,zoom);
  if(!host.webGuest)d.foot.append(save);
  let active:AbortController|undefined,file:Awaited<ReturnType<typeof sample>>|undefined,url:string|undefined;
  let saving=false;
  function scale(ev?:MouseEvent){
    const bounds=image.getBoundingClientRect();
    const atX=ev?(ev.clientX-bounds.left)/bounds.width:.5,atY=ev?(ev.clientY-bounds.top)/bounds.height:.5;
    const large=stage.classList.toggle("mc-sheet-large");
    zoom.textContent=large?tr("适应窗口"):tr("查看原图");
    stage.scrollLeft=large?image.offsetWidth*atX-stage.clientWidth/2:0;
    stage.scrollTop=large?image.offsetHeight*atY-stage.clientHeight/2:0;
  }
  function release(){
    if(url)URL.revokeObjectURL(url);
    url=undefined;file=undefined;image.hidden=true;image.removeAttribute("src");
    stage.classList.remove("mc-sheet-large");zoom.textContent=tr("查看原图");
    save.disabled=zoom.disabled=true;
  }
  function abort(){
    active?.abort();active=undefined;
    submit.disabled=false;cancel.hidden=true;
    status.textContent=tr("已取消生成");
  }
  function edit(){
    abort();release();d.message.textContent="";
    status.textContent=tr("点击「生成预览」或按回车");
  }
  function buttons(){
    save.disabled=!file||saving;
    submit.disabled=saving||!!active;
    zoom.disabled=!file;cancel.hidden=!active;
    scope.disabled=seconds.disabled=press.disabled=saving;
  }
  async function generate(){
    if(active||saving)return;
    release();
    d.message.textContent="";
    const work=active=new AbortController();
    status.textContent=tr("正在生成画面…");
    buttons();
    try{
      const times=duration?parseTimes(seconds.value,duration):[0];
      const result=await sample!({owner:item.id,times,maxEdge:2048,
        ...(press.checked&&canPress?{events:[{event:"press"}]}:{}),
        ...(scope.value==="view"?{world:visibleWorld(host)}:{})},work.signal);
      if(active!==work||!d.panel.open)return;
      url=URL.createObjectURL(result.png);
      image.src=url;
      await image.decode();
      if(active!==work||!d.panel.open)return;
      file=result;image.hidden=false;
      const {width,height,plannedWrites}=result.metadata;
      status.textContent=times.length+tr(" 帧 · ")+width+" × "+height+" px"+(plannedWrites?tr(" · 已跳过 ")+plannedWrites+tr(" 次写入"):"");
    }catch(error){
      if(active===work){
        release();status.textContent=tr("生成失败");
        d.error(error);
      }
    }finally{
      if(active===work){active=undefined;buttons();}
    }
  }
  async function download(){
    if(host.webGuest||!file||saving)return;
    d.message.textContent="";saving=true;buttons();
    try{
      const name=await file.save();
      status.textContent=name?tr("已保存 PNG"):tr("已取消保存");
    }catch(error){d.error(error);}
    finally{saving=false;buttons();}
  }
  image.onclick=scale;
  seconds.oninput=edit;
  seconds.onkeydown=ev=>{
    if(ev.key==="Enter"&&!ev.isComposing){ev.preventDefault();void generate();}
  };
  scope.onchange=press.onchange=()=>{edit();void generate();};
  d.signal.addEventListener("abort",()=>{abort();release();},{once:true});
  void generate();
}
