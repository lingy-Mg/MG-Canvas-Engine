import {Control} from "./Controls.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

export function MindQuickPanel(){
  return <Control as="aside" id="mind-quick-panel" className="object-properties workspace-overlay" aria-labelledby="mind-panel-title" hidden>
    <header className="mind-panel-head">
      <div>
        <h2 id="mind-panel-title">脑图属性</h2>
        <Control as="p" id="mind-panel-topic"/>
      </div>
      <Control as="button" id="close-mind-properties" type="button" className="workspace-command" aria-label="收起脑图属性" title="收起脑图属性">
        <HeaderGlyph name="close"/>
      </Control>
    </header>
    <div id="mind-panel-fields"/>
  </Control>;
}
