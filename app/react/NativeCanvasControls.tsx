import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph,WorkspaceViewMenu} from "./HeaderCanvasActions.tsx";

export function NativeCanvasControls({floatingSettings=true}:{floatingSettings?:boolean}){
  const fullscreen=useView(useWorkspace().control("fullscreen")).selected;
  return <>
    {floatingSettings&&<div id="canvas-utilities" data-canvas-top role="group" aria-label="画布设置">
      <WorkspaceViewMenu floating/>
      <Control as="button" id="desktop-settings-open" type="button" className="workspace-command" aria-label="设置" title="设置" aria-haspopup="dialog" aria-controls="desktop-settings">
        <HeaderGlyph name="settings"/>
      </Control>
    </div>}
    <div id="canvas-navigation" data-canvas-bottom role="group" aria-label="画布导航">
      <div className="canvas-navigation-unit" role="group" aria-label="缩放">
        <Control as="button" id="zoom-out" className="workspace-command" aria-label="缩小" title="缩小" type="button"><HeaderGlyph name="minus"/></Control>
        <Control as="button" id="zoom-in" className="workspace-command" aria-label="放大" title="放大" type="button"><HeaderGlyph name="plus"/></Control>
      </div>
      <Control as="button" id="zoom-reset" className="workspace-command canvas-navigation-unit" type="button" aria-label="缩放比例，恢复 100%" title="恢复 100%">
        <Control as="span" id="zoom-read">100%</Control>
      </Control>
      <Control as="button" id="fit" className="workspace-command canvas-navigation-unit" aria-label="适配画布" aria-keyshortcuts="0" title="适配画布（0）" type="button">
        <HeaderGlyph name="fit"/>
      </Control>
      <Control as="button" id="fullscreen" className="workspace-command canvas-navigation-unit" aria-label="进入全屏" title="进入全屏" type="button">
        <HeaderGlyph name={fullscreen?"exit-fullscreen":"fullscreen"}/>
      </Control>
    </div>
    <Control as="output" id="canvas-notice" role="status" hidden/>
  </>;
}
