import {tr} from "../i18n.ts";
import {useLayoutEffect,useRef} from "react";
import {attachDockInteractions} from "../dock-interaction.ts";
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
export function DockRail({children}:{children:ReactNode}){
  const ui=useWorkspace(),style=useView(ui.dockStyle);
  const layout=useActiveDock(),{hidden}=layout,{labels,keys}=dockDisplay(layout,style);
  const enabled=primaryTools(layout).filter(tool=>!hidden.includes(tool.id)).length;
  const rail=useRef<HTMLDivElement>(null),hint=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>attachDockInteractions(rail.current!,hint.current!),[layout,style]);
  return <>
    <div id="main-tools" ref={rail} className="tool-strip main-tools" role="group" aria-label={tr("画布工具")}
      data-icons-only={!labels||undefined} data-no-keys={!keys||layout===liteDock||ui.android||undefined}
      data-creation-count={enabled}>
      {children}
    </div>
    <div id="dock-hint" ref={hint} role="tooltip" hidden><strong/><kbd/><small/></div>
  </>;
}
