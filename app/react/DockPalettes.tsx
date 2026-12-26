import {tr} from "../i18n.ts";
import {useLayoutEffect,useRef,useState} from "react";
import type {ReactNode} from "react";
import {inkColors} from "../ink-toolbar.ts";
import {paperControlId,paperSwatches} from "../text-placement.ts";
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
  const layout=useActiveDock(),{hidden}=layout;
  const enabled=primaryTools(layout).filter(tool=>!hidden.includes(tool.id)).length;
  const rail=useRef<HTMLDivElement>(null),hint=useRef<HTMLDivElement>(null);
  const [button,setButton]=useState<HTMLButtonElement|null>(null);
  useLayoutEffect(()=>{
    if(!button||!rail.current||!hint.current)return;
    const node=hint.current,strip=rail.current;
    function place(){
      const face=button!.getBoundingClientRect(),bar=strip.getBoundingClientRect();
      node.hidden=face.right<=bar.left||face.left>=bar.right||
        button!==document.activeElement&&!button!.matches("[data-dock-hint]:hover");
      if(node.hidden)return;
      const left=Math.max(8,Math.min(window.innerWidth-node.offsetWidth-8,face.left+(face.width-node.offsetWidth)/2));
      const secondary=strip.parentElement?.querySelector(".secondary-tools:not([hidden])")?.getBoundingClientRect();
      const top=secondary&&secondary.bottom>=bar.top-12&&left+node.offsetWidth>secondary.left&&left<secondary.right?secondary.top:bar.top;
      node.style.left=left+"px";node.style.top=Math.max(4,top-node.offsetHeight-4)+"px";
    }
    button.setAttribute("aria-describedby","dock-hint");place();
    const lifetime=new AbortController();
    strip.addEventListener("scroll",place,{signal:lifetime.signal,passive:true});
    window.addEventListener("resize",place,{signal:lifetime.signal});
    return ()=>{button.removeAttribute("aria-describedby");lifetime.abort();};
  },[button]);
  return <>
    <div id="main-tools" ref={rail} className="tool-strip main-tools" role="group" aria-label={tr("画布工具")}
      data-icons-only={hidden.includes("labels")||undefined} data-no-keys={hidden.includes("keys")||undefined}
      data-creation-count={enabled}
      onPointerOver={e=>{
        if(e.pointerType!=="mouse"||!(e.target instanceof Element))return;
        const target=e.target.closest<HTMLButtonElement>("button[data-dock-hint]");
        if(target&&!target.title)setButton(target);
      }}
      onPointerOut={e=>{
        if(button?.dataset.dockHint&&!(e.relatedTarget instanceof Node&&button.contains(e.relatedTarget)))setButton(null);
      }}
      onFocus={e=>setButton(e.target instanceof HTMLButtonElement&&e.target.matches(":focus-visible")&&!e.target.closest("[data-open]")?e.target:null)}
      onBlur={()=>setButton(null)} onPointerDown={()=>setButton(null)} onKeyDown={e=>{if(e.key==="Escape")setButton(null);}}>
      {children}
    </div>
    <div id="dock-hint" ref={hint} role="tooltip" hidden={!button}>{button?.title||button?.dataset.dockHint}</div>
  </>;
}
