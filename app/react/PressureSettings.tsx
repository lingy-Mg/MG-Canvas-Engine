import {language,localized,tr} from "../i18n.ts";
import {useLayoutEffect,useMemo,useRef,useState,type PointerEvent} from "react";
import {mapInkPressure,movePressurePoint,type InkPressureCurve} from "../../features/ink-pressure.ts";
import {selectedCurve,savePressureSettings,type PressureMode,type PressureSettings} from "../ink-pressure.ts";
import {useView,useWorkspace} from "./Controls.tsx";
import {PressurePad} from "./PressurePad.tsx";

const modes:Record<PressureMode,[string,string]>=localized(()=>({
  linear:[tr("默认"),tr("保留设备笔压，各笔型分别控制粗细或深浅。")],
  soft:[tr("轻压"),tr("轻轻用力就能写出较粗的线条。")],
  firm:[tr("重压"),tr("轻写时保持细线，用力时才明显变粗。")],
  contrast:[tr("S 形"),tr("放大中段变化，让轻笔和重笔的对比更明显。")],
  fixed:[language()==="en"?"Fixed width":"等宽",tr("固定笔压，保留笔尖形状和收锋。")],
  custom:[tr("自定义"),tr("切换预设后，仍可回到这条自定义曲线。")],
}));
const percent=(value:number)=>Math.round(value*100)+"%";

export function PressureEntry(){
  const ui=useWorkspace(),settings=useView(ui.inkPressure);
  return <button type="button" className="pressure-entry" aria-haspopup="dialog" aria-label={tr("手写压感曲线")}
    onClick={e=>{
      const menu=e.currentTarget.closest<HTMLDetailsElement>("#diagnostics");
      if(menu){menu.open=false;menu.querySelector("summary")?.focus({preventScroll:true});}
      ui.pressureDialog.set(true);
    }}>
    <svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-ink-pen"/></svg>{tr("手写压感曲线")}<span>{modes[settings.mode][0]}</span>
  </button>;
}

export function PressureDialog(){
  return useView(useWorkspace().pressureDialog)?<PressureEditor/>:null;
}

type Drag={id:number;startY:number;height:number;curve:InkPressureCurve;index:number};
function PressureEditor(){
  const ui=useWorkspace(),settings=useView(ui.inkPressure);
  const dialog=useRef<HTMLDialogElement>(null),drag=useRef<Drag|null>(null);
  const [preview,show]=useState<InkPressureCurve>(),[active,highlight]=useState(2),[saved,setSaved]=useState(true);
  const [reading,setReading]=useState<number>();
  const curve=preview??selectedCurve(settings),mode=preview?"custom":settings.mode;
  function cancelDrag(){drag.current=null;show(undefined);}
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    window.addEventListener("blur",cancelDrag);
    return ()=>{window.removeEventListener("blur",cancelDrag);el.close();};
  },[]);
  function apply(next:PressureSettings){
    cancelDrag();
    ui.inkPressure.set(next);
    setSaved(savePressureSettings(next));
  }
  function adjust(event:PointerEvent<HTMLButtonElement>,finish:boolean){
    const start=drag.current;
    if(!start||event.pointerId!==start.id)return;
    const {curve,index,startY,height}=start;
    const custom=movePressurePoint(curve,index,curve[index]+(startY-event.clientY)/height);
    if(custom[index]===curve[index]){
      show(undefined);
      if(finish)cancelDrag();
    }else if(finish)apply({mode:"custom",custom});
    else show(custom);
  }
  function release(event:PointerEvent<HTMLButtonElement>){
    if(event.pointerId===drag.current?.id)cancelDrag();
  }
  const points=useMemo(()=>Array.from({length:101},(_,x)=>x+","+(100-100*mapInkPressure(curve,x/100))).join(" "),[curve]);
  const input=reading??active/4,output=mapInkPressure(curve,input);
  return <dialog id="pressure-settings" ref={dialog} className="workspace-dialog workspace-overlay"
    aria-labelledby="pressure-title" onClose={()=>ui.pressureDialog.set(false)}
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{if(drag.current){e.preventDefault();cancelDrag();}}}>
    <div className="overlay-heading">
      <h2 id="pressure-title">{tr("手写压感曲线")}</h2>
      <button type="button" className="icon-button overlay-close" aria-label={tr("关闭压感设置")} onClick={()=>dialog.current?.close()}>
        <svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-close"/></svg>
      </button>
    </div>
    <div className="pressure-modes" role="group" aria-label={tr("压感曲线")}>
      {(Object.keys(modes) as PressureMode[]).map(key=><button key={key} type="button"
        aria-pressed={mode===key} onClick={()=>apply({...settings,mode:key})}>{modes[key][0]}</button>)}
    </div>
    <p className="pressure-description">{modes[mode][1]}</p>
    <div className="pressure-chart">
      <div className="pressure-row">
        <strong>{tr("输入 ")}{percent(input)}{tr(" → 输出 ")}{percent(output)}</strong>
        <span>{tr("上下拖动圆点自定义")}</span>
      </div>
      <div className="pressure-plot" role="group" aria-label={tr("横轴为设备笔压，纵轴为输出笔压")}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0H100V100H0Z M0 25H100 M0 50H100 M0 75H100 M25 0V100 M50 0V100 M75 0V100"/>
          <path d="M0 100L100 0" strokeDasharray="4 5"/>
          <polyline points={points}/>
        </svg>
        {[0,50,100].map(y=><span className="pressure-y" aria-hidden="true" key={y} style={{bottom:y+"%"}}>{y}%</span>)}
        {curve.map((_,i)=><span className="pressure-x" aria-hidden="true" key={i} style={{left:i*25+"%"}}>{i*25}%</span>)}
        {curve.map((p,i)=><button type="button" role="slider" aria-orientation="vertical" aria-label={tr("输入 ")+i*25+tr("% 时的输出笔压")}
          aria-valuenow={Math.round(p*100)} aria-valuetext={percent(p)} key={i} data-active={reading===undefined&&active===i}
          style={{left:i*25+"%",bottom:p*100+"%"}} onFocus={()=>highlight(i)}
          onPointerEnter={()=>{if(!drag.current)highlight(i);}}
          onPointerDown={e=>{
            if(e.button!==0||drag.current)return;
            try{e.currentTarget.setPointerCapture(e.pointerId);}catch{return;}
            e.currentTarget.focus({preventScroll:true});
            drag.current={id:e.pointerId,startY:e.clientY,height:e.currentTarget.parentElement!.clientHeight,curve,index:i};
          }}
          onPointerMove={e=>adjust(e,false)} onPointerUp={e=>adjust(e,true)}
          onLostPointerCapture={release} onPointerCancel={release}
          onKeyDown={e=>{
            const step=e.shiftKey ? .1 : .01;
            const keys:Record<string,number>={ArrowUp:p+step,ArrowRight:p+step,ArrowDown:p-step,ArrowLeft:p-step,
              PageUp:p+.1,PageDown:p-.1,Home:0,End:1};
            if(!Object.hasOwn(keys,e.key)||drag.current)return;
            e.preventDefault();
            apply({mode:"custom",custom:movePressurePoint(curve,i,keys[e.key])});
          }}/>)}
        {reading!==undefined&&<span className="pressure-live" aria-hidden="true" style={{left:100*input+"%",bottom:100*output+"%"}}/>}
      </div>
    </div>
    <PressurePad curve={curve} onReading={setReading}/>
    <div className="pressure-row pressure-footer">
      <span role="status">{saved?tr("自动保存到本机，只影响新笔迹。"):tr("无法保存到本机，本次设置仅在当前窗口有效。")}</span>
      <button type="button" className="button" disabled={mode==="linear"} onClick={()=>apply({...settings,mode:"linear"})}>{tr("恢复默认")}</button>
    </div>
  </dialog>;
}
