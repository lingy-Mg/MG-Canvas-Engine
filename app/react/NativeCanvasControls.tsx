import {tr} from "../i18n.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {FullscreenButton,HeaderGlyph,ZenButton} from "./HeaderCanvasActions.tsx";
import {WorkspaceTimer} from "./WorkspaceTimer.tsx";

function CanvasPanelToggle(){
  // The outline owns this command while it covers the canvas.
  if(useView(useWorkspace().mindOutline)?.body)return null;
  return <Control as="button" id="toggle-mind-properties" type="button" className="workspace-command"
    title={tr("属性面板")} aria-label={tr("属性面板")} aria-controls="mind-quick-panel" disabled><HeaderGlyph name="properties"/></Control>;
}

export function NativeCanvasControls({floatingSettings=true,obsidian=false,phone=false}:{floatingSettings?:boolean;obsidian?:boolean;phone?:boolean}){
  const ui=useWorkspace(),lite=useView(ui.mode)==="lite";
  return <div id="canvas-controls">
    <Control as="output" id="canvas-notice" role="status" hidden/>
    {!floatingSettings&&<WorkspaceTimer/>}
    {!floatingSettings&&!phone&&<div data-canvas-top className="canvas-panel-toggle"><CanvasPanelToggle/></div>}
    {!ui.android&&<div id="canvas-navigation" data-canvas-top role="group" aria-label={tr("画布导航")}>
      <Control as="button" id="fit" className="workspace-command" aria-label={tr("适配画布")} title={tr("适配画布")} type="button">
        <HeaderGlyph name="fit"/>
      </Control>
      <div className="canvas-zoom" role="group" aria-label={tr("缩放")}>
        <Control as="button" id="zoom-out" className="workspace-command" aria-label={tr("缩小")} title={tr("缩小")} type="button"><HeaderGlyph name="minus"/></Control>
        <Control as="button" id="zoom-reset" className="workspace-command" type="button" aria-label={tr("缩放比例，恢复 100%")} aria-describedby="zoom-read" title={tr("恢复 100%")}>
          <Control as="span" id="zoom-read">100%</Control>
        </Control>
        <Control as="button" id="zoom-in" className="workspace-command" aria-label={tr("放大")} title={tr("放大")} type="button"><HeaderGlyph name="plus"/></Control>
      </div>
    </div>}
    {floatingSettings&&<div id="canvas-utilities" data-canvas-top role="group" aria-label={tr("画布设置")}>
      {obsidian?<Control as="button" id="toggle-layers" type="button" className="workspace-command" title={tr("图层")}
        aria-label={tr("图层")} aria-controls="layers-panel" aria-expanded="false"><HeaderGlyph name="layers"/></Control>:
        <><ZenButton/><FullscreenButton/></>}
      <Control as="button" id="desktop-settings-open" type="button" className="workspace-command" aria-label={tr("设置")} title={tr("设置")} aria-controls={lite?"quick-settings":"desktop-settings"} aria-haspopup={lite?undefined:"dialog"}>
        <HeaderGlyph name="settings"/>
      </Control>
    </div>}
  </div>;
}
