import {useState} from "react";
import {tr} from "../i18n.ts";
import {chartHeight,chartWidth,type FrameMeterView} from "../frame-meter.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
export {HeaderGlyph} from "./GlyphLibrary.tsx";

export function ZenButton(){
  return <Control as="button" id="zen-mode" className="workspace-command desktop-icon" type="button"
    aria-label={tr("进入禅模式")} title={tr("进入禅模式")}><HeaderGlyph name="zen"/></Control>;
}

export function FullscreenButton(){
  const active=useView(useWorkspace().control("fullscreen"))["aria-pressed"]===true;
  const label=active?tr("退出全屏"):tr("进入全屏");
  return <Control as="button" id="fullscreen" className="workspace-command desktop-icon" type="button"
    aria-label={label} title={label} aria-pressed={active}>
    <HeaderGlyph name={active?"exit-fullscreen":"fullscreen"}/>
  </Control>;
}

export function FrameMeterDisplay(){
  const view=useView(useWorkspace().frameMeter);
  return view?<FramePanel view={view}/>:null;
}

function FramePanel({view}:{view:FrameMeterView}){
  const [expanded,setExpanded]=useState(true);
  const toggle=expanded?tr("收起帧率详情"):tr("展开帧率详情");
  const {stats}=view,detail=stats?.slowest;
  const phase=detail?.phase==="pan"?tr("平移"):detail?.phase==="zoom"?tr("缩放"):
    detail?.phase==="drag"?tr("拖动"):detail?.phase==="settle"?tr("精绘"):tr("重绘");
  return <div id="frame-meter" role="group" aria-label={tr("画布性能，最近六秒。限帧时虚线表示估算的正常慢帧间隔。")}>
    <div className="frame-meter-heading">
      <span>{tr("近 6 秒最低帧率")}</span><span id="frame-meter-state">{view.state}</span>
      <button type="button" aria-label={toggle} title={toggle} aria-controls="frame-meter-details" aria-expanded={expanded}
        onClick={()=>setExpanded(value=>!value)}><HeaderGlyph name="chevron"/></button>
    </div>
    <strong id="frame-meter-min">{view.minimum}</strong>
    <div id="frame-meter-details" hidden={!expanded}>
      <div className="frame-meter-plot">
        <div aria-hidden="true"><span>{stats?.peak??60}</span><span>0</span></div>
        <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} preserveAspectRatio="none" aria-hidden="true">
          <path className="frame-meter-grid" d={`M0 4H${chartWidth}M0 ${chartHeight/2}H${chartWidth}M0 ${chartHeight-4}H${chartWidth}`}/>
          <path id="frame-meter-budget" visibility={view.budget?"visible":"hidden"} d={view.budget}/>
          <path id="frame-meter-line" d={view.line}/>
          <circle id="frame-meter-low" r="3.5" cx={view.marker?.x} cy={view.marker?.y} data-late={view.marker&&String(view.marker.late)} visibility={view.marker?"visible":"hidden"}/>
        </svg>
        {!stats&&<span>{tr("拖动画布或缩放以查看帧率")}</span>}
      </div>
      <dl>
        <div><dt>{tr("近半秒 FPS")}</dt><dd>{stats?.recent??"—"}</dd></div>
        <div><dt>{tr("平均 FPS")}</dt><dd>{stats?.average??"—"}</dd></div>
        <div><dt>{tr("≥50 ms 帧数")}</dt><dd>{stats?stats.long+" / "+stats.count:"—"}</dd></div>
        <div><dt>{tr("最慢帧操作")}</dt><dd>{detail?phase+" "+Math.round(detail.zoom*100)+"%":"—"}</dd></div>
        <div><dt>{tr("等待时间")}</dt><dd>{detail?detail.queuedMs.toFixed(1)+" ms":"—"}</dd></div>
        <div><dt>{tr("处理耗时")}</dt><dd>{detail?detail.workMs.toFixed(1)+" ms":"—"}</dd></div>
      </dl>
    </div>
  </div>;
}
