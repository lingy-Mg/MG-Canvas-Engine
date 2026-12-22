import {tr} from "../i18n.ts";
import {useLayoutEffect,useRef,useState,type PointerEvent} from "react";
import {InkAccumulator,inkRadius,type InkGeometry,MAX_INK_SAMPLES} from "../../features/ink.ts";
import {mapInkPressure,type InkPressureCurve} from "../../features/ink-pressure.ts";
import {traceInk} from "../../renderers/canvas2d/canvas.ts";

type Trial={stroke:InkGeometry;pressure:boolean};
const brush={color:"#223344",baseWidth:7};

// Only the scratch pad keeps unmapped strokes, so the same handwriting can
// be compared immediately when the user changes the response curve.
function paint(canvas:HTMLCanvasElement,curve:InkPressureCurve,trials:Trial[]){
  const ctx=canvas.getContext("2d");
  if(!ctx)return;
  const w=canvas.clientWidth,h=canvas.clientHeight,scale=window.devicePixelRatio||1;
  if(canvas.width!==Math.round(w*scale))canvas.width=Math.round(w*scale);
  if(canvas.height!==Math.round(h*scale))canvas.height=Math.round(h*scale);
  ctx.setTransform(scale,0,0,scale,0,0);
  ctx.clearRect(0,0,w,h);
  ctx.fillStyle=getComputedStyle(canvas).color;
  ctx.beginPath();
  const radius=(p:number)=>inkRadius(brush.baseWidth,mapInkPressure(curve,p));
  if(!trials.length){
    const example=Array.from({length:201},(_,i)=>{
      const t=i/200;
      return {x:18+(w-36)*t,y:h*(.5+.22*Math.sin(t*Math.PI*4)),radius:radius(t)};
    });
    traceInk(ctx,example,0,0,undefined);
  }
  for(const {stroke,pressure} of trials){
    const points=stroke.samples.map(([x,y,p])=>({x:x+stroke.at.x,y:y+stroke.at.y,radius:pressure?radius(p):brush.baseWidth/2}));
    traceInk(ctx,points,0,0,undefined);
  }
  ctx.fill();
}

export function PressurePad({curve,onReading}:{curve:InkPressureCurve;onReading:(value?:number)=>void}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const writer=useRef<{id:number;path:InkAccumulator}|null>(null);
  const [lines,setLines]=useState<Trial[]>([]),[draft,preview]=useState<Trial>();
  const redraw=useRef<()=>void>(()=>{});
  function show(path:InkAccumulator){
    preview({stroke:path.draft,pressure:path.hasReportedPressure});
    onReading(path.hasReportedPressure?path.contactPressure:undefined);
  }
  function cancel(){writer.current=null;preview(undefined);onReading(undefined);}
  useLayoutEffect(()=>{
    const el=canvas.current!;
    const observer=new ResizeObserver(()=>redraw.current());
    observer.observe(el);
    window.addEventListener("blur",cancel);
    return ()=>{observer.disconnect();window.removeEventListener("blur",cancel);};
  },[]);
  useLayoutEffect(()=>{
    const el=canvas.current!;
    redraw.current=()=>paint(el,curve,draft?[...lines,draft]:lines);
    redraw.current();
  },[curve,draft,lines]);
  const last=draft??lines.at(-1),input=last?.stroke.samples.at(-1)?.[2]??0;
  function release(e:PointerEvent<HTMLCanvasElement>){if(writer.current?.id===e.pointerId)cancel();}
  return <div className="pressure-pad">
    <div className="pressure-row">
      <strong>{tr("试写")}</strong>
      <span>{!last?tr("用笔试写 · 示例由轻到重"):last.pressure?
        tr("笔压 ")+Math.round(input*100)+"% → "+Math.round(mapInkPressure(curve,input)*100)+"%":tr("未检测到压感 · 等宽")}</span>
      <button type="button" disabled={!last} onClick={()=>{cancel();setLines([]);}}>{tr("清空")}</button>
    </div>
    <canvas ref={canvas} aria-label={tr("压感试写区")} onContextMenu={e=>e.preventDefault()}
      onPointerDown={e=>{
        if(e.button!==0||writer.current&&e.pointerType!=="pen")return;
        e.preventDefault();
        try{e.currentTarget.setPointerCapture(e.pointerId);}catch{return;}
        const device=e.pointerType==="pen"||e.pointerType==="touch"?e.pointerType:"mouse";
        const box=e.currentTarget.getBoundingClientRect();
        const path=new InkAccumulator(device,{x:e.clientX-box.left,y:e.clientY-box.top},brush,e.pressure);
        writer.current={id:e.pointerId,path};
        show(path);
      }}
      onPointerMove={e=>{
        if(writer.current?.id!==e.pointerId)return;
        const {path}=writer.current,box=e.currentTarget.getBoundingClientRect();
        const packets=e.nativeEvent.getCoalescedEvents?.();
        for(const p of packets?.length?packets:[e.nativeEvent]){
          if(path.append({x:p.clientX-box.left,y:p.clientY-box.top},p.pressure)==="overflow"){cancel();return;}
        }
        show(path);
      }}
      onPointerUp={e=>{
        if(writer.current?.id!==e.pointerId)return;
        const {path}=writer.current,box=e.currentTarget.getBoundingClientRect();
        const stroke=path.finish({x:e.clientX-box.left,y:e.clientY-box.top});
        cancel();
        if(!stroke)return;
        const next=[...lines,{stroke,pressure:path.hasReportedPressure}];
        let count=next.reduce((sum,line)=>sum+line.stroke.samples.length,0);
        while(count>MAX_INK_SAMPLES)count-=next.shift()!.stroke.samples.length;
        setLines(next);
      }}
      onLostPointerCapture={release} onPointerCancel={release}/>
  </div>;
}
