import {ShortcutEntry} from "./ShortcutSettings.tsx";
import {PressureEntry} from "./PressureSettings.tsx";
import {LatexEntry} from "./LatexSettings.tsx";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {frameRates} from "../frame-pace.ts";
import {placementLevels} from "../text-placement.ts";
import {styleKeys,styleNames} from "../../features/creation-styles.ts";

export function HeaderGlyph({name}:{name:string}){
  return <svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href={"#glyph-"+name}/></svg>;
}

export function HeaderCanvasActions(){
  return <div className="header-canvas-actions" role="group" aria-label="画布">
    <div id="view-zoom" className="header-zoom" role="group" aria-label="缩放">
      <Control as="button" id="zoom-out" className="workspace-command" aria-label="缩小" title="缩小" type="button"><HeaderGlyph name="minus"/></Control>
      <Control as="button" id="fit" className="workspace-command header-fit" type="button" aria-label="回到内容" aria-describedby="zoom-read" title="回到内容">
        <HeaderGlyph name="fit"/><Control as="span" id="zoom-read">100%</Control>
      </Control>
      <Control as="button" id="zoom-in" className="workspace-command" aria-label="放大" title="放大" type="button"><HeaderGlyph name="plus"/></Control>
    </div>
    <Control as="button" id="drag-snap" className="workspace-command" type="button" aria-label="拖动对齐与等距吸附" aria-pressed="false" title="拖动时按 Shift 吸附中心线，按 Alt / Option 暂停吸附">
      <HeaderGlyph name="snap"/><span className="header-command-label">吸附</span>
    </Control>
    <Control as="button" id="toggle-layers" className="workspace-command" type="button" aria-label="图层" title="图层" aria-controls="layers-panel" aria-expanded="false">
      <HeaderGlyph name="layers"/><span className="header-command-label">图层</span>
    </Control>
    <Control as="button" id="compact-multi" className="workspace-command" type="button" aria-label="多选" title="多选">
      <HeaderGlyph name="select"/>
    </Control>
    <WorkspaceViewMenu/>
  </div>;
}

export function WorkspaceViewMenu({floating=false}:{floating?:boolean}){
  return <details id="diagnostics" className="header-disclosure" name="workspace-header">
      <summary id="diagnostics-toggle" className="workspace-command" title="视图设置" aria-label="视图设置" aria-controls="view-settings">
        <HeaderGlyph name="sliders"/>{!floating&&<><span className="header-command-label">视图</span><HeaderGlyph name="chevron"/></>}
      </summary>
      <div id="view-settings" className="header-popover header-view-settings workspace-overlay" role="group" aria-labelledby="view-settings-title">
        <div className="overlay-heading">
          <h2 id="view-settings-title">视图设置</h2>
          <Control as="button" id="view-settings-close" className="icon-button overlay-close" type="button" aria-label="关闭视图设置"><HeaderGlyph name="close"/></Control>
        </div>
        <div className="view-appearance">
          <div id="appearance-label" className="overlay-label">外观</div>
          <Control as="div" id="workspace-theme" className="workspace-theme" role="radiogroup" aria-labelledby="appearance-label">
            <label><Control as="input" id="theme-light" type="radio" name="appearance" value="light"/><span><HeaderGlyph name="sun"/>浅色</span></label>
            <label><Control as="input" id="theme-dark" type="radio" name="appearance" value="dark" defaultChecked/><span><HeaderGlyph name="moon"/>深色</span></label>
            <label><Control as="input" id="theme-system" type="radio" name="appearance" value="system"/><span><HeaderGlyph name="display"/>跟随系统</span></label>
          </Control>
        </div>
        <CanvasPreferences snap={floating}/>
        <ShortcutEntry/>
      </div>
    </details>;
}

export function PlacementLevel({phone=false}:{phone?:boolean}){
  return <Control as="select" id={phone?"phone-placement-level":"placement-level"} defaultValue="standard" aria-label="放置预览">
    {placementLevels.map(({value,label})=><option key={value} value={value}>{label}</option>)}
  </Control>;
}

export function WheelBehavior({phone=false}:{phone?:boolean}){
  return <Control as="select" id={phone?"phone-wheel-mode":"wheel-mode"} defaultValue="pan" aria-label="滚动行为">
    <option value="pan">平移画布</option><option value="zoom">缩放画布</option>
  </Control>;
}

export function CanvasPreferences({snap,desktop=false}:{snap:boolean;desktop?:boolean}){
  return <>
        {desktop&&<Control as="button" id="theme-follow-system" className="view-snap" type="button" role="switch" aria-checked="false">
          <HeaderGlyph name="display"/><span>外观跟随系统</span><span className="view-switch" aria-hidden="true"/>
        </Control>}
        <div className="view-performance">
          <Control as="button" id="frame-debug" className="view-snap" type="button" role="switch" aria-checked={false}>
            <HeaderGlyph name="display"/><span>帧率调试</span><span className="view-switch" aria-hidden="true"/>
          </Control>
          <Control as="label" id="frame-rate-setting" className="frame-rate" hidden><span className="overlay-label">最大帧率</span>
            <span className="frame-rate-control">
              <Control as="select" id="frame-rate" defaultValue="unlimited">
                {frameRates.map(rate=><option key={rate} value={rate}>{rate==="unlimited"?"无限制":rate+" FPS"}</option>)}
              </Control>
              <HeaderGlyph name="chevron"/>
            </span>
          </Control>
        </div>
        <div className="view-interaction">
          <label className="frame-rate" title="触摸板双指滚动和鼠标滚轮。捏合或按 Ctrl / ⌘ 滚动始终缩放">
            <span className="overlay-label">滚动行为</span>
            <span className="frame-rate-control"><WheelBehavior/><HeaderGlyph name="chevron"/></span>
          </label>
          {snap&&<Control as="button" id="drag-snap" className="view-snap" type="button" role="switch" aria-checked="false" title="拖动时按 Shift 吸附中心线，按 Alt / Option 暂停吸附">
            <HeaderGlyph name="snap"/><span>拖动吸附</span><span className="view-switch" aria-hidden="true"/>
          </Control>}
          <label className="frame-rate" title="选择工具后，预览随鼠标移动的落点与大小">
            <span className="overlay-label">放置预览</span>
            <span className="frame-rate-control"><PlacementLevel/><HeaderGlyph name="chevron"/></span>
          </label>
          <CreationSettings/>
          <PressureEntry/>
          <LatexEntry/>
        </div>
  </>;
}

export function CreationSettings({phone=false}:{phone?:boolean}){
  const prefix=phone?"phone-":"";
  const choice=<Control as="select" id={prefix+"canvas-double-click"} defaultValue="text">
    <option value="text">创建文本</option><option value="sticky">创建便签</option>
  </Control>;
  return <>
    <label className={phone?"phone-preference phone-frame-rate":"frame-rate"} title="在选择模式下双击空白处，创建后直接输入">
      {phone&&<HeaderGlyph name="select"/>}<span className={phone?undefined:"overlay-label"}>双击画布空白处</span>
      {phone?choice:<span className="frame-rate-control">{choice}<HeaderGlyph name="chevron"/></span>}
    </label>
    <Control as="button" id={prefix+"keep-empty-text"} className={phone?"phone-preference":"view-snap"} type="button"
      role="switch" aria-checked={false} title="新建文字或便签后，未输入就退出时保留空框">
      {phone&&<HeaderGlyph name="rect"/>}<span>保留空白文本框</span><span className={phone?"phone-switch":"view-switch"} aria-hidden="true"/>
    </Control>
    <details className="creation-styles">
      <summary>全局默认样式</summary>
      <div className="settings-description">选中一个元素保存样式。所有画板中新建的同类元素都会沿用，已有元素保持原样。</div>
      <Control as="button" id={prefix+"save-creation-style"} type="button" className="button" disabled>使用所选元素的样式</Control>
      {styleKeys.map(key=><Control as="button" key={key} id={prefix+"reset-style-"+key} type="button" className="view-snap"
        aria-label={"恢复"+styleNames[key]+"的内置样式"} hidden>
        <span>{styleNames[key]}</span><span>恢复内置样式</span>
      </Control>)}
    </details>
    <Control id={prefix+"creation-status"} className="settings-description" role="status" hidden/>
  </>;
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
