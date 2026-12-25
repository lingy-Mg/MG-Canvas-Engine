import {autoPopup,hidePopup,openPopover,showPopup} from "../popovers.ts";
import {useLayoutEffect,useRef} from "react";
import {chooseLanguage,language,tr} from "../i18n.ts";
import {RestoreOptions} from "./SettingsFields.tsx";
import {themes} from "../settings-catalog.ts";
import {useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {SoundSettings} from "./SoundSettings.tsx";

function RestoreRow({field,label}:{field:string;label:string}){
  const ui=useWorkspace(),value=useView(ui.control(field)).value;
  return <label>{label}<select aria-label={label} value={value} onChange={e=>ui.dispatch(field,"change",e.nativeEvent)}>
    <RestoreOptions field={field}/>
  </select><HeaderGlyph name="chevron"/></label>;
}

export function QuickSettings(){
  const ui=useWorkspace(),anchor=useView(ui.compactSettings);
  const theme=useView(ui.control("quick-theme")).value;
  const ref=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const panel=ref.current!;
    if(!anchor){hidePopup(panel);return;}
    function position(){
      const r=anchor!.getBoundingClientRect();
      panel.style.left=Math.max(6,Math.min(innerWidth-6,r.right||innerWidth-8)-panel.offsetWidth)+"px";
      panel.style.top=Math.max(6,Math.min(innerHeight-panel.offsetHeight-6,r.bottom+5))+"px";
    }
    showPopup(panel,anchor);
    position();
    panel.focus({preventScroll:true});
    const size=new ResizeObserver(position);
    size.observe(panel);
    window.addEventListener("resize",position);
    return ()=>{size.disconnect();window.removeEventListener("resize",position);};
  },[anchor]);
  function close(){
    hidePopup(ref.current);ui.compactSettings.set(undefined);
  }
  return <div ref={ref} id="quick-settings" {...autoPopup} role="group" tabIndex={-1} aria-label={tr("设置")}
    onToggleCapture={e=>{if(e.newState==="closed"&&!ref.current?.matches(openPopover))ui.compactSettings.set(undefined);}}
    onKeyDown={e=>{
      if(e.key==="Escape"&&!e.nativeEvent.isComposing){
        if(!CSS.supports("appearance","base-select")||!e.currentTarget.querySelector("select:open")){
          e.preventDefault();close();anchor?.focus({preventScroll:true});
        }
      }
      e.stopPropagation();
    }}>
    <label><HeaderGlyph name={themes.find(([value])=>value===theme)?.[2]??"display"}/>{tr("外观")}
      <select id="quick-theme" aria-label={tr("外观")} value={theme??"system"} onChange={e=>ui.dispatch("quick-theme","change",e.nativeEvent)}>
        {themes.map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select><HeaderGlyph name="chevron"/>
    </label>
    <label>
      <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18"/></svg>
      {tr("语言")}
      <select id="quick-language" aria-label={tr("语言")} value={language()} onChange={e=>chooseLanguage(e.currentTarget.value)}>
        <option value="zh-CN">简体中文</option><option value="en">English</option>
      </select><HeaderGlyph name="chevron"/>
    </label>
    {ui.windows&&<>
      <hr/>
      <RestoreRow field="boardView" label={tr("画布位置与缩放")}/>
      <RestoreRow field="windowSize" label={tr("窗口大小")}/>
      <RestoreRow field="windowPosition" label={tr("窗口位置")}/>
      <hr/>
    </>}
    <SoundSettings compact/>
    <hr/>
    <button type="button" id="switch-workspace-mode" onClick={e=>{close();ui.dispatch("switch-workspace-mode","click",e.nativeEvent);}}>
      <HeaderGlyph name="layers"/>{tr("切换到专业模式")}
      <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>
    </button>
  </div>;
}
