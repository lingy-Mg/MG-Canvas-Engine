import {tr} from "../i18n.ts";
import {useLayoutEffect,useRef,useState} from "react";
import {attachDockInteractions} from "../dock-interaction.ts";
import {foldedDockItems} from "../dock-overflow.ts";
import type {ReactNode} from "react";
import {inkColors} from "../ink-toolbar.ts";
import {paperControlId,paperSwatches} from "../text-placement.ts";
import {dockDisplay} from "../dock-style.ts";
import {primaryTools} from "../dock-preferences.ts";
import {liteDock} from "../workspace-mode.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";

export function InkSwatches(){
  return inkColors.map(([name,hex])=><Control as="button" key={hex} id={"ink-swatch-"+hex.slice(1)} className="ink-swatch" type="button" title={name} aria-label={name}>
    <span style={{backgroundColor:hex}}/>
  </Control>);
}
export function PaperSwatches(){
  return paperSwatches.map(([name,hex])=><Control as="button" key={hex} id={paperControlId(hex)} className="sticky-swatch" role="radio" data-color={hex} type="button" title={name} aria-label={name}>
    <span style={{backgroundColor:hex}}/>{hex==="transparent"&&name}
  </Control>);
}
export function useActiveDock(){
  const ui=useWorkspace(),prefs=useView(ui.dockPreferences);
  return useView(ui.mode)==="lite"?liteDock:prefs;
}
// Measure the space left by the corner controls, independently of how many
// buttons are currently in the menu. Each compact tile has the same hit area.
function measureDock(rail:HTMLElement){
  rail.removeAttribute("data-tight");
  rail.style.width="100%";
  const style=getComputedStyle(rail);
  const width=rail.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
  const tile=parseFloat(style.getPropertyValue("--dock-tile"));
  const history=rail.querySelector<HTMLElement>(".dock-history")!;
  const showHistory=getComputedStyle(history).display!=="none";
  const commands=Array.from(rail.querySelectorAll<HTMLElement>(".tool:not(#toggle-creation,#customize-compact-dock,.phone-quick-tools *,#customize-dock)"))
    .filter(b=>
      getComputedStyle(b).display!=="none"&&(showHistory||!b.matches("#undo,#redo")));
  const items=commands.map(b=>({id:b.id,width:tile}));
  items.push({id:"customize",width:tile});
  const folded=foldedDockItems(items,width,tile);
  const tight=folded.size>0||rail.scrollWidth>rail.clientWidth;
  rail.style.removeProperty("width");
  rail.toggleAttribute("data-tight",tight);
  return folded;
}

export function DockRail({children}:{children:(folded:ReadonlySet<string>)=>ReactNode}){
  const ui=useWorkspace(),style=useView(ui.dockStyle);
  const layout=useActiveDock(),{hidden}=layout,{labels,keys}=dockDisplay(layout,style);
  const enabled=primaryTools(layout).filter(tool=>!hidden.includes(tool.id)).length;
  const rail=useRef<HTMLDivElement>(null),hint=useRef<HTMLDivElement>(null);
  const phone=useView(ui.phone);
  const [folded,setFolded]=useState(new Set<string>());
  const focus=useRef<string|undefined>(undefined);
  useLayoutEffect(()=>{
    const dock=rail.current!,workspace=dock.closest<HTMLElement>("#workspace")!;
    workspace.toggleAttribute("data-compact-tools",phone||folded.size>0);
    if(phone||layout===liteDock)dock.removeAttribute("data-tight");
    queueMicrotask(()=>dock.dispatchEvent(new Event("dock-layout-change")));
    if(focus.current){
      dock.querySelector<HTMLElement>("#"+focus.current)?.focus({preventScroll:true});
      focus.current=undefined;
    }
    function measure(){
      if(workspace.hasAttribute("data-layout-active")||!dock.getClientRects().length)return;
      const next=phone||layout===liteDock?new Set<string>():measureDock(dock);
      if(next.size===folded.size&&[...next].every(id=>folded.has(id)))return;
      const current=document.activeElement;
      if(current&&dock.contains(current)){
        const id=current.id;
        if(next.has(id)||id==="customize-dock"||id==="customize-compact-dock"||id==="toggle-creation"){
          focus.current=next.size?"toggle-creation":"customize-dock";
        }else focus.current=id;
      }
      setFolded(next);
    }
    const resize=new ResizeObserver(measure);
    resize.observe(dock.parentElement!);
    resize.observe(dock);
    const changes=new MutationObserver(measure);
    changes.observe(workspace,{attributeFilter:["data-layout-active","data-navigation-tools"]});
    const history=workspace.querySelector("#desktop-history");
    if(ui.android&&history)changes.observe(history,{attributeFilter:["hidden"]});
    for(const omitted of dock.querySelectorAll("[data-omitted]")){
      changes.observe(omitted,{attributeFilter:["aria-pressed","aria-expanded"]});
    }
    // The parent viewport restores saved desktop slots in its layout effect.
    // Let the first resize observation measure afterwards, once the owner of
    // each button is known. A queued fold would otherwise remove moved nodes.
    if(!ui.desktop)measure();
    return ()=>{resize.disconnect();changes.disconnect();};
  },[folded,layout,phone,style,ui.android,ui.desktop]);
  useLayoutEffect(()=>attachDockInteractions(rail.current!,hint.current!),[layout,style]);
  return <>
    <div id="main-tools" ref={rail} className="tool-strip main-tools" role="group" aria-label={tr("画布工具")}
      data-icons-only={!labels||undefined} data-no-keys={!keys||layout===liteDock||ui.android||undefined}
      data-creation-count={enabled}>
      {children(folded)}
    </div>
    <div id="dock-hint" ref={hint} role="tooltip" hidden><strong/><kbd/><small/></div>
  </>;
}
