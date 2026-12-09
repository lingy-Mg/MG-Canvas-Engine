import {Control} from "./Controls.tsx";
import {HeaderGlyph,WorkspaceViewMenu} from "./HeaderCanvasActions.tsx";

export function NativeCanvasControls({floatingSettings=true}:{floatingSettings?:boolean}){
  return <div id="canvas-controls">
    <Control as="output" id="canvas-notice" role="status" hidden/>
    <div id="canvas-navigation" data-canvas-top role="group" aria-label="画布导航">
      <Control as="button" id="fit" className="workspace-command" aria-label="适配画布" aria-keyshortcuts="0" title="适配画布（0）" type="button">
        <HeaderGlyph name="fit"/>
      </Control>
      <div className="canvas-zoom" role="group" aria-label="缩放">
        <Control as="button" id="zoom-out" className="workspace-command" aria-label="缩小" title="缩小" type="button"><HeaderGlyph name="minus"/></Control>
        <Control as="button" id="zoom-reset" className="workspace-command" type="button" aria-label="缩放比例，恢复 100%" aria-describedby="zoom-read" title="恢复 100%">
          <Control as="span" id="zoom-read">100%</Control>
        </Control>
        <Control as="button" id="zoom-in" className="workspace-command" aria-label="放大" title="放大" type="button"><HeaderGlyph name="plus"/></Control>
      </div>
    </div>
    {floatingSettings&&<div id="canvas-utilities" data-canvas-top role="group" aria-label="画布设置">
      <WorkspaceViewMenu floating/>
      <Control as="button" id="desktop-settings-open" type="button" className="workspace-command" aria-label="设置" title="设置" aria-haspopup="dialog" aria-controls="desktop-settings">
        <HeaderGlyph name="settings"/>
      </Control>
    </div>}
  </div>;
}
