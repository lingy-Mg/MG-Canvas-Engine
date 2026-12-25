import {useEffect,useLayoutEffect,useRef,useState} from "react";
import type {KeyboardEvent,PointerEvent} from "react";
import {tr} from "../i18n.ts";
import {synthesizeSound} from "../sound-effects.ts";
import {
  canAdjust,clockText,countdownFields,minute,parseCountdown,reading,startRound,stepCountdown,updateRound,
  type Round,type TimerAction
} from "../workspace-timer.ts";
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
  function act(action:TimerAction,now=Date.now()){
    setRound(current=>current&&updateRound(current,action,now));
  }
  const running=round?.phase==="running"?round:undefined;
  const origin=running?.origin,duration=running?.duration??null;
  useEffect(()=>{
    if(origin===undefined)return;
    // Keep one pair of listeners for the run. In the background only the
    // countdown deadline needs a wake-up, with no per-second rendering.
    const deadline=duration===null?Infinity:origin+duration;
    let timeout:number|undefined;
    const schedule=(now:number)=>{
      const next=document.hidden?deadline:Math.min(deadline,now+1000-(now-origin)%1000);
      if(Number.isFinite(next))timeout=window.setTimeout(tick,Math.max(0,next-now));
    };
    function tick(){
      clearTimeout(timeout);
      const now=Date.now();
      act("tick",now);
      if(now<deadline)schedule(now);
    }
    schedule(Date.now());
    document.addEventListener("visibilitychange",tick);
    window.addEventListener("pageshow",tick);
    return ()=>{
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange",tick);
      window.removeEventListener("pageshow",tick);
    };
  },[origin,duration]);
  useEffect(()=>{
    if(round?.phase!=="finished")return;
    // Never replay an old alarm when resuming after sleep.
    if(audible&&Date.now()-round.deadline<1500)alarm.ring();
    else alarm.close();
  },[round?.phase]);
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
  const [fields,setFields]=useState(()=>countdownFields(10*minute));
  const [pasteError,setPasteError]=useState(false);
  const entry=useRef<HTMLButtonElement>(null);
  const {area,panel,handle}=useTimerPosition(open,()=>setOpen(false));
  const {minutes,seconds}=fields;
  const duration=Number(minutes)*minute+Number(seconds)*1000;
  const invalid=pasteError?tr("请粘贴数字或分秒，例如 03:30"):Number(seconds)>59?tr("秒数应在 0 到 59 之间"):
    duration===0?tr("请输入 1 秒到 99 分 59 秒的时长"):"";
  const paused=round?.phase==="paused",finished=round?.phase==="finished";
  const mini=round&&!open;
  const title=round?(countdown?tr("倒计时"):tr("正计时")):tr("计时");
  const pauseLabel=paused?tr("继续"):tr("暂停");
  const bell=audible?"bell":"bell-muted";
  const soundLabel=audible?tr("关闭提醒音"):tr("开启提醒音");
  const collapseLabel=round?tr("收起为迷你计时"):tr("关闭");
  const activeLabel=mini?tr("展开计时")+" · "+(finished?tr("时间到"):title+" "+reading(round)+(paused?" · "+tr("已暂停"):"")):tr("计时");
  // Transfer focus only if the timer already owns it. A pointer action while
  // typing on the canvas must leave the caret and the IME alone.
  const nextFocus=useRef("");
  function focusAfterChange(selector:string){
    if(panel.current?.contains(document.activeElement))nextFocus.current=selector;
  }
  useLayoutEffect(()=>{
    const selector=nextFocus.current;
    nextFocus.current="";
    if(!selector||!open)return;
    const active=document.activeElement;
    if(active===document.body||active===entry.current||panel.current?.contains(active))
      panel.current?.querySelector<HTMLElement>(selector)?.focus({preventScroll:true});
  },[open,round?.phase]);
  function begin(duration:number|null){
    focusAfterChange(".timer-primary");
    start(duration);
  }
  function reset(){
    focusAfterChange("button[type=submit]");
    clear();
  }
  function cancelStop(){
    focusAfterChange(".timer-actions button:last-child");
    act("cancel");
  }
  function collapse(){
    if(round?.phase==="stopping")act("cancel");
    setOpen(false);
    if(panel.current?.contains(document.activeElement))entry.current?.focus({preventScroll:true});
  }
  function dismiss(){clear();collapse();}
  function escape(event:KeyboardEvent){
    if(!open||event.key!=="Escape"||event.nativeEvent.isComposing||event.keyCode===229)return;
    event.preventDefault();event.stopPropagation();
    if(round?.phase==="stopping")cancelStop();
    else collapse();
  }
  function edit(values:typeof fields){
    setPasteError(false);
    setFields(values);
  }
  function field(key:keyof typeof fields,label:string,unit:string){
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
  function pause(){act(paused?"resume":"pause");}
  return <>
    <div id="timer-control" data-canvas-top data-timer-ui data-mini={mini||undefined}
      data-paused={paused||undefined} data-finished={finished||undefined} onKeyDown={escape}>
      <button type="button" ref={entry} id="timer-toggle" aria-label={activeLabel} title={activeLabel}
        aria-expanded={open} aria-controls="timer-panel" onClick={event=>{
          if(open){collapse();return;}
          if(event.detail===0)nextFocus.current=!round&&countdown?"input":".timer-primary";
          setOpen(true);
        }}>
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
          {paused&&<button type="button" className="timer-reset" title={tr("重置")} aria-label={tr("重置")} onClick={reset}>
            <Icon name="reset"/><span>{tr("重置")}</span>
          </button>}
          {round&&countdown&&<button type="button" title={soundLabel} aria-label={soundLabel} onClick={toggleSound}><Icon name={bell}/></button>}
          <button type="button" title={collapseLabel} aria-label={collapseLabel} onClick={collapse}><Icon name={round?"minus":"close"}/></button>
        </header>}
        {!round?<form onSubmit={event=>{
          event.preventDefault();
          if(countdown&&invalid)return;
          if(countdown)setFields(countdownFields(duration));
          begin(countdown?duration:null);
        }}>
          <div className="timer-mode">
            <button type="button" aria-pressed={countdown} onClick={()=>setCountdown(true)}>{tr("倒计时")}</button>
            <button type="button" aria-pressed={!countdown} onClick={()=>setCountdown(false)}>{tr("正计时")}</button>
          </div>
          {countdown?<><div className="timer-fields">{field("minutes",tr("分钟"),tr("分"))}{field("seconds",tr("秒钟"),tr("秒"))}</div>
            {invalid&&<div className="timer-error" id="timer-error" role="status">{invalid}</div>}
            <div className="timer-presets">{[3,5,10,15].map(value=>
              <button type="button" key={value} aria-pressed={duration===value*minute&&!invalid}
                onClick={()=>edit(countdownFields(value*minute))}>{durationLabel(value*minute)}</button>)}
            </div>
            <button type="button" className="timer-audio" role="switch" aria-checked={audible} aria-label={tr("到时提醒音")} title={soundLabel} onClick={toggleSound}>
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
            <button type="button" onClick={cancelStop}>{tr("取消")}</button>
            <button type="button" className="timer-danger" onClick={reset}><Icon name="stop"/>{tr("确认停止")}</button>
          </div>
        </>:round.phase==="finished"?<>
          <div className="timer-result">
            <span><Icon name={audible?"bell-ring":"bell-muted"}/></span>
            <div role="status"><strong>{tr("时间到")}</strong><p>{durationLabel(round.duration)}{tr(" 倒计时已结束")}</p></div>
            <button type="button" title={tr("再来一轮")+" · "+durationLabel(duration)} onClick={()=>begin(duration)}>
              <Icon name="reset"/>{tr("再来一轮")}
            </button>
          </div>
          <div className="timer-actions">
            <button type="button" onClick={()=>begin(minute)}><Icon name="plus"/>{tr("再加 1 分钟")}</button>
            <button type="button" className="timer-primary" onClick={dismiss}>{tr("完成")}</button>
          </div>
        </>:<>
          <Digits text={reading(round)}/>
          {round.duration!==null&&<>
            <div className="timer-progress"><div style={{width:100*(1-round.elapsed/round.duration)+"%"}}/></div>
            <div className="timer-adjust">
              <button type="button" aria-label={"− "+durationLabel(minute)} title={"− "+durationLabel(minute)}
                disabled={!canAdjust(round,"less")} onClick={()=>act("less")}>
                − 1<span>{tr(" 分钟")}</span>
              </button>
              <span>{tr("共 ")}{durationLabel(round.duration)}</span>
              <button type="button" aria-label={"+ "+durationLabel(minute)} title={"+ "+durationLabel(minute)}
                disabled={!canAdjust(round,"more")} onClick={()=>act("more")}>
                + 1<span>{tr(" 分钟")}</span>
              </button>
            </div>
          </>}
          <div className="timer-actions">
            <button type="button" className="timer-primary" onClick={pause}><Icon name={paused?"play":"pause"}/>{pauseLabel}</button>
            <button type="button" onClick={()=>{focusAfterChange(".timer-actions button:first-child");act("stop");}}>
              <Icon name="stop"/>{tr("停止")}
            </button>
          </div>
        </>}
      </section>
    </div>}
  </>;
}
