import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {SettingsPanel} from "./SettingsPanel.tsx";
export {HeaderGlyph} from "./GlyphLibrary.tsx";

export function ZenButton(){
  return <Control as="button" id="zen-mode" className="workspace-command desktop-icon" type="button"
    aria-label="进入禅模式" title="进入禅模式"><HeaderGlyph name="zen"/></Control>;
}

export function FullscreenButton(){
  const active=useView(useWorkspace().control("fullscreen"))["aria-pressed"]===true;
  const label=active?"退出全屏":"进入全屏";
  return <Control as="button" id="fullscreen" className="workspace-command desktop-icon" type="button"
    aria-label={label} title={label} aria-pressed={active}>
    <HeaderGlyph name={active?"exit-fullscreen":"fullscreen"}/>
  </Control>;
}

export function HeaderCanvasActions({android}:{android:boolean}){
  return <div className="header-canvas-actions" role="group" aria-label="画布">
    <div id="view-zoom" className="header-zoom" role="group" aria-label="缩放">
      <Control as="button" id="zoom-out" className="workspace-command" aria-label="缩小" title="缩小" type="button"><HeaderGlyph name="minus"/></Control>
      <Control as="button" id="fit" className="workspace-command header-fit" type="button" aria-label="回到内容" aria-describedby="zoom-read" title="回到内容">
        <HeaderGlyph name="fit"/><Control as="span" id="zoom-read">100%</Control>
      </Control>
      <Control as="button" id="zoom-in" className="workspace-command" aria-label="放大" title="放大" type="button"><HeaderGlyph name="plus"/></Control>
    </div>
    <Control as="button" id="drag-snap" className="workspace-command" type="button" aria-label="拖动对齐与等距吸附" aria-pressed="false" title="移动时对齐或等距，拖边柄和角点时匹配宽高。移动时按 Shift 吸附中心线，按 Alt / Option 暂停吸附">
      <HeaderGlyph name="snap"/><span className="header-command-label">吸附</span>
    </Control>
    <Control as="button" id="toggle-layers" className="workspace-command" type="button" aria-label="图层" title="图层" aria-controls="layers-panel" aria-expanded="false">
      <HeaderGlyph name="layers"/><span className="header-command-label">图层</span>
    </Control>
    <Control as="button" id="compact-multi" className="workspace-command" type="button" aria-label="多选" title="多选">
      <HeaderGlyph name="select"/>
    </Control>
    {android?<Control as="button" id="diagnostics-toggle" className="workspace-command" type="button"
      title="设置" aria-label="设置" aria-haspopup="dialog" aria-controls="phone-menu">
      <HeaderGlyph name="settings"/><span className="header-command-label">设置</span>
    </Control>:<><ZenButton/><FullscreenButton/><WorkspaceViewMenu/></>}
  </div>;
}

function WorkspaceViewMenu(){
  return <details id="diagnostics" className="header-disclosure" name="workspace-header">
    <summary id="diagnostics-toggle" className="workspace-command" title="视图设置" aria-label="视图设置" aria-controls="view-settings">
      <HeaderGlyph name="sliders"/><span className="header-command-label">视图</span><HeaderGlyph name="chevron"/>
    </summary>
    <div id="view-settings" className="header-popover header-view-settings workspace-overlay" role="group" aria-labelledby="view-settings-title">
      <SettingsPanel surface="web"/>
    </div>
  </details>;
}

export function FrameMeterDisplay(){
  const view=useView(useWorkspace().frameMeter);
  if(!view)return null;
  return <div id="frame-meter" role="group" aria-label="画布性能，最近六秒。限帧时虚线表示估算的正常慢帧间隔。">
    <div className="frame-meter-heading"><span>近 6 秒最低帧率</span><span id="frame-meter-state">{view.state}</span></div>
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
