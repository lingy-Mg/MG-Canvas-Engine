import {useLayoutEffect,useRef,useSyncExternalStore} from "react";
import {softwareUpdates} from "../desktop-software-update.ts";
import {tr} from "../i18n.ts";
import {autoPopup,hidePopup,openPopover,showPopup} from "../popovers.ts";
import {quickSettingsFor} from "../settings-catalog.ts";
import {BrandMark} from "./BrandMark.tsx";
import {useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {ModeSwitch,SettingsSection} from "./SettingsSection.tsx";

export function QuickSettings(){
  const ui=useWorkspace(),anchor=useView(ui.compactSettings);
  const updates=useSyncExternalStore(softwareUpdates.subscribe,softwareUpdates.supported);
  const surface=ui.mac?"mac":ui.windows?"windows":ui.android?"android":ui.offline?"offline":"web";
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
    hidePopup(ref.current);
    ui.compactSettings.set(undefined);
    anchor?.focus({preventScroll:true});
  }
  return <div ref={ref} id="quick-settings" {...autoPopup} role="group" tabIndex={-1} aria-label={tr("设置")}
    onToggleCapture={e=>{if(e.newState==="closed"&&!ref.current?.matches(openPopover))ui.compactSettings.set(undefined);}}
    onKeyDown={e=>{
      if(e.key==="Escape"&&!e.nativeEvent.isComposing&&e.keyCode!==229){
        e.preventDefault();close();
      }
      e.stopPropagation();
    }}>
    {anchor&&<>
      <header>
        <h2 className="settings-title"><BrandMark/>{tr("设置")}</h2>
        <ModeSwitch lite close={close}/>
        <button type="button" className="icon-button" aria-label={tr("关闭设置")} onClick={close}><HeaderGlyph name="close"/></button>
      </header>
      <div className="quick-content">
        {quickSettingsFor(surface,updates).map(group=><SettingsSection key={group.items[0].id} group={group} compact surface={surface}/>)}
      </div>
    </>}
  </div>;
}
