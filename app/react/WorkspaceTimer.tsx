import {useLayoutEffect,useRef,useState} from "react";
import type {FocusEvent,KeyboardEvent} from "react";
import {tr} from "../i18n.ts";
import {clockText,countdownFields,minute,parseCountdown,reading,splitRows,stepCountdown} from "../../features/timer.ts";
import {maxTimerTitle} from "../../core/timer.ts";
import type {TimerState,TimerView} from "../workspace-timer.ts";
import {useView} from "./Controls.tsx";

function useTimerPanel(view:TimerView){
  const form=useRef<HTMLFormElement>(null);
  // Keep the editor legible even on a zoomed-out or partially visible card.
  const centerX=view.x+view.item.width*view.zoom/2,centerY=view.y+view.item.height*view.zoom/2;
  useLayoutEffect(()=>{
    const el=form.current!,viewport=el.parentElement!;
    const fit=(center:number,size:number,limit:number)=>Math.max(8,Math.min(center-size/2,limit-size-8))+"px";
    const position=()=>{
      el.style.left=fit(centerX,el.offsetWidth,viewport.clientWidth);
      el.style.top=fit(centerY,el.offsetHeight,viewport.clientHeight);
    };
    const observer=new ResizeObserver(position);
    observer.observe(viewport);observer.observe(el);position();
    return ()=>observer.disconnect();
  },[centerX,centerY]);
  useLayoutEffect(()=>{
    form.current?.querySelector<HTMLElement>("input,button")?.focus({preventScroll:true});
  },[]);
  return {ref:form,className:"timer-editor",onBlur:(event:FocusEvent<HTMLFormElement>)=>{
    if(document.hasFocus()&&!event.currentTarget.contains(event.relatedTarget))view.finish(undefined,false);
  }};
}

function TimerPanel({view}:{view:TimerView}){
  const props=useTimerPanel(view);
  if(view.editing==="details"&&view.round){
    return <form {...props} aria-label={tr("分段记录")} onSubmit={e=>{e.preventDefault();view.finish();}}>
      <div className="timer-panel-title"><strong>{tr("分段记录")}</strong><button type="submit">{tr("返回")}</button></div>
      <div className="timer-splits"><table>
        <thead><tr><th>{tr("分段")}</th><th>{tr("分段用时")}</th><th>{tr("累计用时")}</th></tr></thead>
        <tbody>{splitRows(view.round).map(({current,time,total},i)=><tr key={i}>
          <td>{current?tr("本段"):i+1}</td><td>{time}</td><td>{total}</td>
        </tr>)}</tbody>
      </table></div>
    </form>;
  }
  return <form {...props} aria-label={tr("计时器名称")} onSubmit={e=>{
    e.preventDefault();view.finish(String(new FormData(e.currentTarget).get("title")??""));
  }}>
    <strong>{tr("计时器名称")}</strong>
    <input name="title" aria-label={tr("计时器名称")} defaultValue={view.item.title} maxLength={maxTimerTitle}
      placeholder={view.item.mode==="countdown"?tr("倒计时"):tr("正计时")} onFocus={e=>e.currentTarget.select()}/>
    <div className="timer-actions"><button type="button" onClick={()=>view.finish()}>{tr("取消")}</button>
      <button type="submit">{tr("确定")}</button></div>
  </form>;
}

function DurationEditor({view}:{view:TimerView}){
  const [fields,setFields]=useState(()=>countdownFields(view.item.seconds*1000));
  const [pasteError,setPasteError]=useState(false);
  const {minutes,seconds}=fields;
  const duration=Number(minutes)*minute+Number(seconds)*1000;
  const invalid=pasteError?tr("请粘贴数字或分秒，例如 03:30"):Number(seconds)>59?tr("秒数应在 0 到 59 之间"):
    duration===0?tr("请输入 1 秒到 99 分 59 秒的时长"):"";
  const props=useTimerPanel(view);
  function edit(values:typeof fields){
    setPasteError(false);setFields(values);
  }
  function field(key:"minutes"|"seconds",label:string,unit:string){
    const value=fields[key];
    return <label><input aria-label={label} inputMode="numeric" maxLength={2} value={value}
      title={invalid||tr("上下方向键调节，也可粘贴分秒，如 03:30")}
      aria-invalid={!!invalid} aria-describedby={invalid?"timer-error":undefined}
      onFocus={e=>e.currentTarget.select()} onKeyDown={e=>{
        if(e.nativeEvent.isComposing||e.keyCode===229||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey)return;
        if(e.key!=="ArrowUp"&&e.key!=="ArrowDown")return;
        e.preventDefault();e.stopPropagation();
        edit(stepCountdown(minutes,seconds,key,e.key==="ArrowUp"?1:-1));
      }} onPaste={e=>{
        e.preventDefault();e.stopPropagation();
        const text=e.clipboardData.getData("text/plain").normalize("NFKC").trim();
        const time=parseCountdown(text);
        if(time)edit(time);
        else if(/^\d{1,2}$/.test(text))edit({...fields,[key]:text});
        else setPasteError(true);
      }} onChange={e=>{
        const text=e.currentTarget.value.normalize("NFKC");
        if(/^\d{0,2}$/.test(text))edit({...fields,[key]:text});
      }} onBlur={()=>{if(value.length<2)setFields(current=>({...current,[key]:current[key].padStart(2,"0")}));}}/>{unit}</label>;
  }
  return <form {...props} aria-label={tr("设置时长")}
    style={{width:Math.max(278,Math.min(380,view.item.width*view.zoom)),
      minHeight:"min(calc(100% - 16px), "+Math.min(280,view.item.height*view.zoom)+"px)"}}
    onSubmit={event=>{event.preventDefault();if(!invalid)view.finish(duration/1000);}}>
    <strong>{tr("设置时长")}</strong>
    <div className="timer-fields">{field("minutes",tr("分钟"),tr("分"))}{field("seconds",tr("秒钟"),tr("秒"))}</div>
    {invalid&&<div role="status" id="timer-error">{invalid}</div>}
    <div className="timer-actions">
      <button type="button" onClick={()=>view.finish()}>{tr("取消")}</button>
      <button type="submit" disabled={!!invalid}>{tr("确定")}</button>
    </div>
  </form>;
}

function TimerSelection({view}:{view:TimerView}){
  const {item,round,x,y,zoom,editing}=view;
  const root=useRef<HTMLDivElement>(null);
  const focus=useRef("");
  useLayoutEffect(()=>{
    if(focus.current){
      root.current?.querySelector<HTMLElement>('[data-timer-action="'+focus.current+'"]')?.focus({preventScroll:true});
      focus.current="";
    }
  },[round?.phase]);
  function escape(event:KeyboardEvent){
    if(event.key!=="Escape"||event.nativeEvent.isComposing||event.keyCode===229)return;
    event.preventDefault();event.stopPropagation();
    if(editing)view.finish();
    else if(round?.phase==="stopping"){focus.current="stop";view.activate("cancel");}
    else document.getElementById("canvas")?.focus({preventScroll:true});
  }
  // Pointer input always passes through to the canvas so z-order, modifiers,
  // hand-tool drags, touch gestures and selection handles keep their meaning.
  return <div ref={root} className="timer-selection" onKeyDown={escape}>
    {editing==="edit"?<DurationEditor view={view}/>:editing?<TimerPanel view={view}/>:<div className="timer-controls" role="group" aria-label={item.title??tr("计时器")}
      style={{left:x,top:y,width:item.width*zoom,height:item.height*zoom,transform:"rotate("+item.rotation+"rad)"}}>
      {round?.phase==="finished"&&<span role="status">{tr("时间到")}</span>}
      <span role="timer">{round?reading(round):clockText(item.mode==="countdown"?item.seconds:0)}</span>
      {view.controls.map(control=><button key={control.command} data-timer-action={control.command}
        type="button" aria-label={control.label} style={{left:control.x*zoom,top:control.y*zoom,width:control.width*zoom,height:control.height*zoom}}
        onClick={()=>{
          const command=control.command;
          focus.current=command==="stop"?item.mode==="stopwatch"?"note":"cancel":command==="cancel"?"stop":command==="clear"?"start":
            command==="pause"?"resume":command==="resume"||command==="start"||command==="extra"?"pause":"";
          view.activate(command);
        }}/>)}
    </div>}
  </div>;
}

export function TimerControls({state}:{state:TimerState}){
  const view=useView(state),alert=useView(state.reminder);
  return <>
    {view&&<TimerSelection key={view.item.id} view={view}/>}
    {alert&&<div className="timer-reminder" role="status">
      <button type="button" onClick={alert.locate}><span>{alert.item.title??tr("倒计时")} · {tr("时间到")}</span>
        <strong>{tr("定位")}</strong></button>
      <button type="button" aria-label={tr("关闭")} onClick={alert.dismiss}>×</button>
    </div>}
  </>;
}
