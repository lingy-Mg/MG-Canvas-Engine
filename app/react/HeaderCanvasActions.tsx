import {tr} from "../i18n.ts";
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
  if(!view)return null;
  return <div id="frame-meter" role="group" aria-label={tr("画布性能，最近六秒。限帧时虚线表示估算的正常慢帧间隔。")}>
    <div className="frame-meter-heading"><span>{tr("近 6 秒最低帧率")}</span><span id="frame-meter-state">{view.state}</span></div>
    <div className="frame-meter-reading">
      <strong id="frame-meter-min">{view.minimum}</strong>
      <svg viewBox="0 0 148 24" preserveAspectRatio="none" aria-hidden="true">
        <path className="frame-meter-grid" d="M0 8H148M0 16H148"/>
        <path id="frame-meter-budget" visibility={view.budget?"visible":"hidden"} d={view.budget}/>
        <path id="frame-meter-line" d={view.line}/>
        <circle id="frame-meter-low" r="1.8" cx={view.marker?.x} cy={view.marker?.y} data-late={view.marker&&String(view.marker.late)} visibility={view.marker?"visible":"hidden"}/>
      </svg>
    </div>
  </div>;
}
