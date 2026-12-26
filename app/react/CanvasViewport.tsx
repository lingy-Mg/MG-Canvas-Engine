import {tr} from "../i18n.ts";
import {useLayoutEffect,useRef,useState} from "react";
import {TimerControls} from "./WorkspaceTimer.tsx";
import type {TimerState} from "../workspace-timer.ts";
import type {ReactNode} from "react";

export type CanvasViewportElements=Readonly<{
  viewport:HTMLElement;
  canvas:HTMLCanvasElement;
  feedback:HTMLCanvasElement;
  setTimerState:(state:TimerState|undefined)=>void;
}>;
export type BindCanvasViewport=(elements:CanvasViewportElements)=>()=>void;

export function CanvasViewport({bind,children}:{bind:BindCanvasViewport;children?:ReactNode}){
  const viewport=useRef<HTMLElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const feedback=useRef<HTMLCanvasElement>(null);
  const [timer,setTimerState]=useState<TimerState>();
  useLayoutEffect(()=>{
    if(viewport.current&&canvas.current&&feedback.current)
      return bind({viewport:viewport.current,canvas:canvas.current,feedback:feedback.current,setTimerState});
  },[bind]);
  return <main id="viewport" ref={viewport} aria-label={tr("无限画布工作区")}>
    <canvas id="canvas" ref={canvas} tabIndex={0} aria-label={tr("项目画布。可点选对象，拖动形状或图片的角点缩放，在对象浮栏输入精确数值。")}/>
    <canvas id="pointer-feedback" ref={feedback} aria-hidden="true"/>
    <div id="timeline-preview" hidden aria-hidden="true">
      <div className="timeline-guide"/>
      <div className="timeline-tip"><div><strong dir="auto"/><span/></div><small/></div>
    </div>
    {children}
    {timer&&<TimerControls state={timer}/>}
  </main>;
}
