import {tr} from "../i18n.ts";
import {Control} from "./Controls.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

export function MindQuickPanel({desktop=false}:{desktop?:boolean}){
  return <Control as="aside" id="mind-quick-panel" className="object-properties workspace-overlay" aria-labelledby="mind-panel-title" hidden>
    <header className="mind-panel-head">
      <span className="property-icon" aria-hidden="true">
        <svg className="ui-icon" viewBox="0 0 24 24"><Control as="use" id="property-icon" href="#glyph-mind"/></svg>
      </span>
      <div>
        <Control as="h2" id="mind-panel-title">{tr("脑图属性")}</Control>
        <Control as="p" id="mind-panel-topic"/>
      </div>
      {desktop&&<Control as="button" id="property-parent" type="button" className="property-parent" hidden/>}
      {desktop&&<span id="property-geometry-slot"/>}
      {desktop&&<Control as="button" id="property-lock" type="button" className="workspace-command" aria-label={tr("锁定选区")} hidden>
        <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><Control as="use" id="property-lock-icon" href="#glyph-unlock"/></svg>
      </Control>}
      <Control as="button" id="close-mind-properties" type="button" className="workspace-command" aria-label={desktop?tr("收起属性"):tr("收起脑图属性")} title={tr("收起属性")}>
        <HeaderGlyph name="close"/>
      </Control>
    </header>
    {desktop&&<div id="desktop-property-scopes" role="group" aria-label={tr("属性范围")}/>}
    <div id="mind-panel-fields" role="group" aria-labelledby="mind-panel-title" tabIndex={-1}/>
    {desktop&&<div id="property-day-slot"/>}
  </Control>;
}
