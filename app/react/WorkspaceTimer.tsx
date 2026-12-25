import {useEffect,useLayoutEffect,useRef,useState} from "react";
import type {KeyboardEvent,PointerEvent} from "react";
import {tr} from "../i18n.ts";
import {synthesizeSound} from "../sound-effects.ts";
import {canAdjust,clockText,minute,reading,startRound,updateRound,type Round,type TimerAction} from "../workspace-timer.ts";
import {HeaderGlyph as Icon} from "./GlyphLibrary.tsx";

// Unlock audio on the user's gesture. The alarm uses the existing completion
// sound, independently of drawing sounds and without touching the ink player.
function useAlarm(){
  const audio=useRef<AudioContext|null>(null);
  function close(){
    const context=audio.current;
    audio.current=null;
    if(context)void context.close().catch(()=>{});
  }
  useEffect(()=>close,[]);
  function arm(){
    try{
      const context=audio.current??=new AudioContext();
      if(context.state!=="running")void context.resume().catch(()=>{});
    }catch{/* The visual reminder works without an audio device. */}
  }
  function ring(){
    const context=audio.current;
    if(context?.state!=="running"){close();return;}
    try{
      const data=synthesizeSound("chime","complete",context.sampleRate);
      const buffer=context.createBuffer(1,data.length,context.sampleRate);
      buffer.getChannelData(0).set(data);
      const source=context.createBufferSource(),gain=context.createGain();
      source.buffer=buffer;gain.gain.value=.5;
      source.connect(gain);gain.connect(context.destination);
      source.onended=()=>{if(context===audio.current)close();};
      source.start();
    }catch{close();}
  }
  return {arm,close,ring};
}

function useRound(){
  const [round,setRound]=useState<Round>();
  const [audible,setAudible]=useState(true);
  const alarm=useAlarm();
  function start(duration:number|null){
    alarm.close();
    if(audible&&duration!==null)alarm.arm();
    setRound(startRound(duration,Date.now()));
  }
  function clear(){alarm.close();setRound(undefined);}
  function toggleSound(){
    if(audible)alarm.close();
    else if(round)alarm.arm();
    setAudible(!audible);
  }
  function act(action:TimerAction){
    const now=Date.now();
    setRound(current=>current&&updateRound(current,action,now));
  }
  useEffect(()=>{
    if(round?.phase==="finished"){
      // Never replay an old alarm when resuming after sleep.
      if(audible&&Date.now()-round.deadline<1500)alarm.ring();
      else alarm.close();
      return;
    }
    if(round?.phase!=="running")return;
    const tick=()=>act("tick");
    const next=document.hidden&&round.duration!==null?round.duration:1000*(1+Math.floor(round.elapsed/1000));
    const timeout=document.hidden&&round.duration===null?undefined:
      window.setTimeout(tick,Math.max(0,round.origin+next-Date.now()));
    document.addEventListener("visibilitychange",tick);
    window.addEventListener("pageshow",tick);
    return ()=>{
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange",tick);
      window.removeEventListener("pageshow",tick);
    };
  },[round]);
  return {round,act,start,clear,audible,toggleSound};
}

type Position={x:number;y:number};
function useTimerPosition(open:boolean,collapse:()=>void){
  const area=useRef<HTMLDivElement>(null),panel=useRef<HTMLElement>(null);
  const position=useRef<Position|null>(null);
  const drag=useRef<{id:number;dx:number;dy:number}|null>(null);
  function place(){
    const bounds=area.current!,box=panel.current!;
    if(!bounds.clientWidth||!bounds.clientHeight)return;
    const style=getComputedStyle(bounds);
    const left=parseFloat(style.paddingLeft),right=parseFloat(style.paddingRight);
    const maxX=Math.max(0,bounds.clientWidth-box.offsetWidth);
    const fits=maxX>=left+right;
    const end=fits?maxX-right:maxX;
    box.style.left=Math.max(fits?left:0,Math.min(position.current?.x??end,end))+"px";
    box.style.top=Math.max(0,Math.min(position.current?.y??0,bounds.clientHeight-box.offsetHeight))+"px";
    return fits&&bounds.clientWidth-left-right>=440&&bounds.clientHeight>=box.scrollHeight;
  }
  useLayoutEffect(()=>{
    if(!open)return;
    // If a new inspector leaves no room, minimize once. An explicit reopen
    // still works in a narrow window and the panel can scroll internally.
    let fits=place();
    const observer=new ResizeObserver(()=>{
      const next=place();
      if(fits&&next===false&&panel.current?.matches('[data-phase="running"],[data-phase="paused"]'))collapse();
      fits=next;
    });
    observer.observe(area.current!);observer.observe(panel.current!);
    // Let the editor finish placing the field and its toolbar first. Moving
    // the camera to accommodate a local timer would disturb the board.
    let frame=0;
    function writing(event:FocusEvent){
      const field=event.target instanceof Element&&event.target.closest(".card-editor,[data-inline-editor]");
      if(!field)return;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const box=panel.current;
        if(!box||!field.isConnected||box.dataset.phase==="stopping")return;
        const timer=box.getBoundingClientRect();
        for(const element of [field,document.getElementById("text-format-bar")]){
          if(!element?.getClientRects().length)continue;
          const rect=element.getBoundingClientRect();
          if(timer.left<rect.right&&timer.right>rect.left&&timer.top<rect.bottom&&timer.bottom>rect.top){
            collapse();break;
          }
        }
      });
    }
    document.addEventListener("focusin",writing);
    return ()=>{
      observer.disconnect();drag.current=null;cancelAnimationFrame(frame);
      document.removeEventListener("focusin",writing);
    };
  },[open]);
  function begin(event:PointerEvent<HTMLElement>){
    if(!event.isPrimary||event.button!==0||(event.target as Element).closest("button"))return;
    event.preventDefault();
    const rect=panel.current!.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current={id:event.pointerId,dx:event.clientX-rect.left,dy:event.clientY-rect.top};
  }
  function move(event:PointerEvent<HTMLElement>){
    const grip=drag.current;
    if(!grip||grip.id!==event.pointerId)return;
    const rect=area.current!.getBoundingClientRect();
    position.current={x:event.clientX-rect.left-grip.dx,y:event.clientY-rect.top-grip.dy};
    place();
  }
  function end(event:PointerEvent<HTMLElement>){
    if(drag.current?.id===event.pointerId)drag.current=null;
  }
  return {area,panel,handle:{onPointerDown:begin,onPointerMove:move,onLostPointerCapture:end,onPointerCancel:end,onPointerUp:end}};
}

function Digits({text}:{text:string}){
  return <div className="timer-digits" role="timer" data-long={text.length>5||undefined}>
    {text.split(":").map((part,index)=><span key={index}>{index>0&&<i>:</i>}{part}</span>)}
  </div>;
}

function durationLabel(ms:number){
  return ms%minute?clockText(ms/1000):ms/minute+tr(" 分钟");
}

export function WorkspaceTimer(){
  const {round,act,start,clear,audible,toggleSound}=useRound();
  const [open,setOpen]=useState(false),[countdown,setCountdown]=useState(true);
  const [minutes,setMinutes]=useState("10"),[seconds,setSeconds]=useState("00");
  const entry=useRef<HTMLButtonElement>(null);
  const {area,panel,handle}=useTimerPosition(open,()=>setOpen(false));
  const duration=Number(minutes)*minute+Number(seconds)*1000;
  const invalid=Number(seconds)>59?tr("秒数应在 0 到 59 之间"):duration===0?tr("请输入 1 秒到 99 分 59 秒的时长"):"";
  const paused=round?.phase==="paused",finished=round?.phase==="finished";
  const mini=round&&!open;
  const title=round?(countdown?tr("倒计时"):tr("正计时")):tr("计时");
  const pauseLabel=paused?tr("继续"):tr("暂停");
  const bell=audible?"bell":"bell-muted";
  const soundLabel=audible?tr("关闭提醒音"):tr("开启提醒音");
  const collapseLabel=round?tr("收起为迷你计时"):tr("关闭");
  const activeLabel=mini?tr("展开计时")+" · "+(finished?tr("时间到"):title+" "+reading(round)):tr("计时");
  function collapse(){
    if(round?.phase==="stopping")act("cancel");
    setOpen(false);
    if(panel.current?.contains(document.activeElement))entry.current?.focus({preventScroll:true});
  }
  function dismiss(){clear();collapse();}
  function escape(event:KeyboardEvent){
    if(!open||event.key!=="Escape"||event.nativeEvent.isComposing||event.keyCode===229)return;
    event.preventDefault();event.stopPropagation();
    if(round?.phase==="stopping")act("cancel");
    else collapse();
  }
  function field(value:string,set:(text:string)=>void,label:string,unit:string){
    return <label><input aria-label={label} inputMode="numeric" maxLength={2} value={value}
      onFocus={e=>e.currentTarget.select()} onChange={e=>{
        const text=e.currentTarget.value.normalize("NFKC");
        if(/^\d{0,2}$/.test(text))set(text);
      }} onBlur={()=>set(value.padStart(2,"0"))}/>{unit}</label>;
  }
  function pause(){act(paused?"resume":"pause");}
  return <>
    <div id="timer-control" data-canvas-top data-timer-ui data-mini={mini||undefined}
      data-paused={paused||undefined} data-finished={finished||undefined} onKeyDown={escape}>
      <button type="button" ref={entry} id="timer-toggle" aria-label={activeLabel} title={activeLabel}
        aria-expanded={open} aria-controls="timer-panel" onClick={()=>open?collapse():setOpen(true)}>
        {!mini?<><Icon name="timer"/><span>{tr("计时")}</span></>:
          finished?<><Icon name={bell}/><strong role="status">{tr("时间到")}</strong></>:
          <>{round.duration===null?<Icon name="timer"/>:
            <svg viewBox="0 0 20 20" className="timer-ring" aria-hidden="true">
              <circle cx="10" cy="10" r="8"/>
              <circle cx="10" cy="10" r="8" pathLength="100" strokeDasharray={100*(1-round.elapsed/round.duration)+" 100"}/>
            </svg>}<b>{reading(round)}</b></>}
      </button>
      {mini&&<button type="button" aria-label={finished?tr("完成"):pauseLabel} title={finished?tr("完成"):pauseLabel}
        onClick={finished?dismiss:pause}><Icon name={finished?"check":paused?"play":"pause"}/></button>}
    </div>
    {open&&<div className="timer-area" data-timer-ui ref={area} onKeyDown={escape}>
      <section id="timer-panel" ref={panel} data-phase={round?.phase??"setup"} aria-label={title}>
        {!finished&&round?.phase!=="stopping"&&<header {...handle}>
          <span className="timer-grip" aria-hidden="true"/>
          <span className="timer-heading"><strong>{title}</strong>{paused&&<small>{tr("已暂停")}</small>}</span>
          {paused&&<button type="button" className="timer-reset" title={tr("重置")} aria-label={tr("重置")} onClick={clear}>
            <Icon name="reset"/><span>{tr("重置")}</span>
          </button>}
          {round&&countdown&&<button type="button" title={soundLabel} aria-label={soundLabel} onClick={toggleSound}><Icon name={bell}/></button>}
          <button type="button" title={collapseLabel} aria-label={collapseLabel} onClick={collapse}><Icon name={round?"minus":"close"}/></button>
        </header>}
        {!round?<form onSubmit={event=>{event.preventDefault();if(!countdown||!invalid)start(countdown?duration:null);}}>
          <div className="timer-mode">
            <button type="button" aria-pressed={countdown} onClick={()=>setCountdown(true)}>{tr("倒计时")}</button>
            <button type="button" aria-pressed={!countdown} onClick={()=>setCountdown(false)}>{tr("正计时")}</button>
          </div>
          {countdown?<><div className="timer-fields">{field(minutes,setMinutes,tr("分钟"),tr("分"))}{field(seconds,setSeconds,tr("秒钟"),tr("秒"))}</div>
            {invalid&&<div className="timer-error" role="status">{invalid}</div>}
            <div className="timer-presets">{[3,5,10,15].map(value=>
              <button type="button" key={value} aria-pressed={duration===value*minute&&!invalid}
                onClick={()=>{setMinutes(String(value).padStart(2,"0"));setSeconds("00");}}>{durationLabel(value*minute)}</button>)}
            </div>
            <button type="button" className="timer-audio" role="switch" aria-checked={audible} onClick={toggleSound}>
              <Icon name={bell}/>{tr("到时提醒音")}<span/>
            </button>
          </>:<Digits text="00:00"/>}
          <button type="submit" className="timer-primary" disabled={countdown&&!!invalid}>
            <Icon name="play"/>{countdown?tr("开始倒计时"):tr("开始正计时")}
          </button>
        </form>:round.phase==="stopping"?<>
          <strong>{countdown?tr("停止倒计时？"):tr("停止正计时？")}</strong>
          <p>{countdown?tr("还剩 "):tr("已用时 ")}{reading(round)}{tr("。停止后返回计时设置。")}</p>
          <div className="timer-actions">
            <button type="button" onClick={()=>act("cancel")}>{tr("取消")}</button>
            <button type="button" className="timer-danger" onClick={clear}><Icon name="stop"/>{tr("确认停止")}</button>
          </div>
        </>:round.phase==="finished"?<>
          <div className="timer-result" role="status">
            <span><Icon name={audible?"bell-ring":"bell-muted"}/></span>
            <strong>{tr("时间到")}</strong><p>{durationLabel(round.duration)}{tr(" 倒计时已结束")}</p>
          </div>
          <div className="timer-actions">
            <button type="button" onClick={()=>start(minute)}><Icon name="plus"/>{tr("再加 1 分钟")}</button>
            <button type="button" className="timer-primary" onClick={dismiss}>{tr("完成")}</button>
          </div>
        </>:<>
          <Digits text={reading(round)}/>
          {round.duration!==null&&<>
            <div className="timer-progress"><div style={{width:100*(1-round.elapsed/round.duration)+"%"}}/></div>
            <div className="timer-adjust">
              <button type="button" disabled={!canAdjust(round,"less")} onClick={()=>act("less")}>− {durationLabel(minute)}</button>
              <span>{tr("共 ")}{durationLabel(round.duration)}</span>
              <button type="button" disabled={!canAdjust(round,"more")} onClick={()=>act("more")}>+ {durationLabel(minute)}</button>
            </div>
          </>}
          <div className="timer-actions">
            <button type="button" className="timer-primary" onClick={pause}><Icon name={paused?"play":"pause"}/>{pauseLabel}</button>
            <button type="button" onClick={()=>act("stop")}><Icon name="stop"/>{tr("停止")}</button>
          </div>
        </>}
      </section>
    </div>}
  </>;
}
