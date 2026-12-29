import {useLayoutEffect,useRef} from "react";
import {DEFAULT_MIND_LAYOUT,isMindLayout} from "../../core/document.ts";
import {tr} from "../i18n.ts";
import {mindLayoutLabels} from "../mind-structure-options.ts";
import {autoPopup,hidePopup,openPopover} from "../popovers.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {MindLayoutGlyph} from "./MindLayoutPreview.tsx";

function useCreationLayout(){
  const {value}=useView(useWorkspace().control("mind-create-layout"));
  return isMindLayout(value)?value:DEFAULT_MIND_LAYOUT;
}

export function MindCreateButton(){
  const layout=useCreationLayout();
  const label=tr("新建脑图布局")+" · "+mindLayoutLabels[layout];
  return <Control as="button" id="mind-create-layout" type="button" className="mind-dock-opener"
    popoverTarget="mind-create-menu" aria-label={label} title={label} hidden>
    <MindLayoutGlyph layout={layout}/><span>{mindLayoutLabels[layout]}</span><HeaderGlyph name="chevron"/>
  </Control>;
}

/** A separate popover keeps the layout picker out of the scrolling tool strip. */
export function MindCreateMenu(){
  const ref=useRef<HTMLDivElement>(null),current=useCreationLayout();
  useLayoutEffect(()=>{
    const panel=ref.current!,trigger=document.getElementById("mind-create-layout")!,strip=trigger.closest("#mind-tools");
    function position(){
      if(!panel.matches(openPopover))return;
      const r=trigger.getBoundingClientRect(),below=innerHeight-r.bottom,above=r.top;
      const down=below>=above,room=Math.max(above,below)-16;
      panel.toggleAttribute("data-compact",room<285);
      panel.style.maxHeight=Math.max(64,room)+"px";
      panel.style.left=Math.max(8,Math.min(innerWidth-panel.offsetWidth-8,(r.left+r.right-panel.offsetWidth)/2))+"px";
      panel.style.top=(down?r.bottom+8:r.top-panel.offsetHeight-8)+"px";
      if(panel.contains(document.activeElement))document.activeElement?.scrollIntoView({block:"nearest"});
    }
    function opened(){
      position();
      if(panel.matches(openPopover))panel.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus();
    }
    panel.addEventListener("toggle",opened);
    strip?.addEventListener("scroll",position);
    window.addEventListener("resize",position);
    return ()=>{
      panel.removeEventListener("toggle",opened);
      strip?.removeEventListener("scroll",position);
      window.removeEventListener("resize",position);
    };
  },[]);
  return <div id="mind-create-menu" ref={ref} {...autoPopup} role="group" aria-label={tr("新建脑图布局")}
    onKeyDown={event=>{
      if(event.nativeEvent.isComposing||event.altKey||event.metaKey||event.ctrlKey)return;
      if(event.key==="Escape"){
        event.preventDefault();event.stopPropagation();hidePopup(event.currentTarget);
        document.getElementById("mind-create-layout")?.focus({preventScroll:true});return;
      }
      const key=event.key;
      if(!["ArrowDown","ArrowUp","ArrowLeft","ArrowRight","Home","End"].includes(key))return;
      const buttons=Array.from(event.currentTarget.querySelectorAll("button")),i=buttons.indexOf(event.target as HTMLButtonElement);
      if(i<0)return;
      event.preventDefault();event.stopPropagation();
      // The last row can be incomplete. Wrap vertically within the actual column.
      const vertical=key==="ArrowDown"||key==="ArrowUp";
      const choices=vertical?buttons.filter(button=>button.offsetLeft===buttons[i].offsetLeft):buttons;
      const step=key==="ArrowUp"||key==="ArrowLeft"?-1:1;
      const next=key==="Home"?0:key==="End"?choices.length-1:(choices.indexOf(buttons[i])+step+choices.length)%choices.length;
      choices[next].focus();
    }}>
    {Object.entries(mindLayoutLabels).map(([layout,label])=>
      <Control as="button" className="mind-choice-card" id={"mind-create-"+layout} key={layout} type="button" aria-pressed={current===layout}>
        <MindLayoutGlyph layout={layout}/><span>{label}</span>
      </Control>)}
  </div>;
}
