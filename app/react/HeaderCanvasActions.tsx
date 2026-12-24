import {tr} from "../i18n.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {SettingsPanel} from "./SettingsPanel.tsx";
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

export function HeaderCanvasActions({android}:{android:boolean}){
  const lite=useView(useWorkspace().mode)==="lite";
  return <div className="header-canvas-actions" role="group" aria-label={tr("画布")}>
    <div id="view-zoom" className="header-zoom" role="group" aria-label={tr("缩放")}>
      <Control as="button" id="zoom-out" className="workspace-command" aria-label={tr("缩小")} title={tr("缩小")} type="button"><HeaderGlyph name="minus"/></Control>
      <Control as="button" id="fit" className="workspace-command header-fit" type="button" aria-label={tr("回到内容")} aria-describedby="zoom-read" title={tr("回到内容")}>
        <HeaderGlyph name="fit"/><Control as="span" id="zoom-read">100%</Control>
      </Control>
      <Control as="button" id="zoom-in" className="workspace-command" aria-label={tr("放大")} title={tr("放大")} type="button"><HeaderGlyph name="plus"/></Control>
    </div>
    <Control as="button" id="drag-snap" className="workspace-command" type="button" aria-label={tr("拖动对齐与等距吸附")} aria-pressed="false" title={tr("移动时对齐或等距，拖边柄和角点时匹配宽高。移动时按 Shift 吸附中心线，按 Alt / Option 暂停吸附")}>
      <HeaderGlyph name="snap"/><span className="header-command-label">{tr("吸附")}</span>
    </Control>
    <Control as="button" id="toggle-layers" className="workspace-command" type="button" aria-label={tr("图层")} title={tr("图层")} aria-controls="layers-panel" aria-expanded="false">
      <HeaderGlyph name="layers"/><span className="header-command-label">{tr("图层")}</span>
    </Control>
    <Control as="button" id="compact-multi" className="workspace-command" type="button" aria-label={tr("多选")} title={tr("多选")}>
      <HeaderGlyph name="select"/>
    </Control>
    {android?<Control as="button" id="diagnostics-toggle" className="workspace-command" type="button"
      title={tr("设置")} aria-label={tr("设置")} aria-controls={lite?"quick-settings":"phone-menu"}>
      <HeaderGlyph name="settings"/><span className="header-command-label">{tr("设置")}</span>
    </Control>:<><ZenButton/><FullscreenButton/><WorkspaceViewMenu/></>}
  </div>;
}

function WorkspaceViewMenu(){
  const ui=useWorkspace(),quick=useView(ui.compactSettings),lite=useView(ui.mode)==="lite";
  return <details id="diagnostics" className="header-disclosure" name="workspace-header">
    <summary id="diagnostics-toggle" className="workspace-command" title={tr("设置")} aria-label={tr("设置")} aria-controls={lite?"quick-settings":"view-settings"}
      aria-expanded={lite?!!quick:undefined} onClick={e=>{
        if(!lite)return;
        e.preventDefault();ui.dispatch("quick-open","click",e.nativeEvent);
      }}>
      <HeaderGlyph name="settings"/><span className="header-command-label">{tr("设置")}</span>
    </summary>
    <div id="view-settings" className="header-popover header-view-settings workspace-overlay" role="group" aria-labelledby="view-settings-title">
      <SettingsPanel surface="web"/>
    </div>
  </details>;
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
