import {useLayoutEffect,useRef} from "react";
import {chooseLanguage,language,tr} from "../i18n.ts";
import {themes} from "../settings-catalog.ts";
import {useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

export function QuickSettings(){
  const ui=useWorkspace(),anchor=useView(ui.compactSettings),mode=useView(ui.mode);
  const theme=useView(ui.control("quick-theme")).value;
  const ref=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const panel=ref.current!;
    if(!anchor){if(panel.matches(":popover-open"))panel.hidePopover();return;}
    function position(){
      const r=anchor!.getBoundingClientRect();
      panel.style.left=Math.max(6,Math.min(innerWidth-6,r.right||innerWidth-8)-panel.offsetWidth)+"px";
      panel.style.top=Math.max(6,Math.min(innerHeight-panel.offsetHeight-6,r.bottom+5))+"px";
    }
    if(!panel.matches(":popover-open"))panel.showPopover();
    position();
    panel.querySelector("select")?.focus({preventScroll:true});
    window.addEventListener("resize",position);
    return ()=>window.removeEventListener("resize",position);
  },[anchor,mode]);
  function close(){
    ref.current?.hidePopover();ui.compactSettings.set(undefined);
  }
  return <div ref={ref} id="quick-settings" popover="auto" role="group" aria-label={tr("设置")}
    onToggle={e=>{if(e.newState==="closed"&&!ref.current?.matches(":popover-open"))ui.compactSettings.set(undefined);}}
    onKeyDown={e=>{
      if(e.key==="Escape"&&!e.nativeEvent.isComposing){
        e.preventDefault();close();anchor?.focus({preventScroll:true});
      }
      e.stopPropagation();
    }}>
    <label><HeaderGlyph name="display"/>{tr("外观")}
      <select id="quick-theme" aria-label={tr("外观")} value={theme??"system"} onChange={e=>ui.dispatch("quick-theme","change",e.nativeEvent)}>
        {themes.map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <label>
      <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18"/></svg>
      {tr("语言")}
      <select id="quick-language" aria-label={tr("语言")} value={language()} onChange={e=>chooseLanguage(e.currentTarget.value)}>
        <option value="zh-CN">简体中文</option><option value="en">English</option>
      </select>
    </label>
    {mode==="pro"&&<button type="button" id="professional-settings" onClick={e=>{close();ui.dispatch("professional-settings","click",e.nativeEvent);}}>
      <HeaderGlyph name="sliders"/>{tr("专业设置")}<HeaderGlyph name="chevron"/>
    </button>}
    <hr/>
    <button type="button" id="switch-workspace-mode" onClick={e=>{close();ui.dispatch("switch-workspace-mode","click",e.nativeEvent);}}>
      <HeaderGlyph name="layers"/>{mode==="lite"?tr("切换到专业模式"):tr("切换到轻量模式")}
      <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>
    </button>
  </div>;
}
