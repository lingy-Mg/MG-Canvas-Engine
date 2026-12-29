import type {Id,MindMap} from "../core/document.ts";
import type {PropertyScope} from "./desktop-properties.ts";
import {numericInput,type LiveProperties} from "./property-draft.ts";
import {tr} from "./i18n.ts";
import type {EditorSession} from "../session/editor.ts";
import {selectionFont} from "./font-picker.ts";
import {mindPalette} from "../scene/mindmap-palette.ts";
import {propertyWidget,type PropertyWidget} from "./property-view.ts";

type Group="layout"|"branch"|"levels"|"spacing"|"colors"|"picture"|"appearance"|"schedule"|"actions"|"move"|"transfer"|"danger";
type GroupOptions={count?:string;fold?:string;open?:boolean};
const groupIcons:Partial<Record<Group,string>>={
  actions:"sliders",move:"layers",transfer:"import",appearance:"drop",picture:"image",
};

// Keep typed values local until committed. Escape and invalid drafts never create history.
export function mindDraftField(live:LiveProperties,input:HTMLInputElement,apply:()=>void,restore:()=>void){
  let canceled=false;
  input.addEventListener("focus",()=>{canceled=false;input.select();});
  input.addEventListener("blur",()=>{
    if(!live.current())return;
    if(!canceled)apply();
    restore();
  });
  input.addEventListener("keydown",e=>{
    if(e.isComposing||e.keyCode===229||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==="Escape"||e.key==="Enter"){
      e.preventDefault();e.stopPropagation();
      if(e.key==="Enter"&&input.closest(".topic-measure")){
        // Retain keyboard ownership for undo and the next precise value.
        if(live.current()){apply();restore();input.select();}
        return;
      }
      canceled=e.key==="Escape";input.blur();
    }
  });
}

/** Presets and precise entry share the same commit path, including mixed selections. */
export function mindMeasure(parent:HTMLElement,live:LiveProperties,spec:Extract<PropertyWidget,{kind:"topic-measure"}>,
  read:()=>{value?:number;mixed?:boolean},write:(source:HTMLElement,value?:number)=>void){
  const row=propertyWidget(parent,spec);
  const input=row.querySelector("input")!,buttons=row.querySelectorAll<HTMLButtonElement>(".topic-presets button");
  input.title=spec.caption+" ("+spec.min+"–"+spec.max+")";
  for(const button of buttons)button.addEventListener("click",()=>write(button,Number(button.value)));
  const sync=()=>{
    const {value,mixed}=read();
    input.value=String(value??"");
    input.placeholder=mixed?tr("不同值"):spec.sample==="stroke"?tr("继承"):tr("自动");
    for(const button of buttons)button.setAttribute("aria-pressed",String(value===Number(button.value)));
  };
  live.watch(sync);
  mindDraftField(live,input,()=>{
    const value=numericInput(input);
    if(value!==undefined&&(!Number.isFinite(value)||value<spec.min||value>spec.max))return;
    if(value!==read().value)write(input,value);
  },sync);
  return row;
}

// Reveal only the newly opened controls. Restoring a saved fold must never scroll.
function revealOnOpen(details:HTMLDetailsElement){
  details.querySelector("summary")?.addEventListener("click",()=>{
    if(details.open)return;
    requestAnimationFrame(()=>{
      const pane=details.closest<HTMLElement>("#mind-panel-fields");
      if(!pane||!details.open||pane.scrollHeight<=pane.clientHeight)return;
      const view=pane.getBoundingClientRect(),box=details.getBoundingClientRect();
      const delta=Math.min(box.top-view.top-5,box.bottom-view.bottom+6);
      if(delta>0)pane.scrollBy({top:delta,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
    });
  });
}

/** Layout changes rebuild the form. Palette, skin and direction changes update in place. */
export function mindLayoutPreview(host:HTMLElement,live:LiveProperties,read:()=>MindMap){
  const layout=read().layout;
  propertyWidget(host,{kind:"mind-glyph",layout});
  let palette:ReturnType<typeof mindPalette>|undefined,previous:MindMap|undefined;
  live.watch(()=>{
    const m=read(),options=m.structureOptions,colors=mindPalette(m.theme);
    if(previous&&colors===palette&&previous.skin===m.skin&&previous.structureOptions===options&&
      previous.fishboneDirection===m.fishboneDirection)return;
    previous=m;
    if(colors!==palette){
      palette=colors;
      host.style.setProperty("--mi-root",`light-dark(${colors.root.fill}, ${mindPalette(m.theme,"dark").root.stroke})`);
      colors.branches.forEach((b,i)=>host.style.setProperty("--mi-b"+(i+1),b.primary.fill));
    }
    host.dataset.skin=m.skin??"rounded";
    host.dataset.flow=(layout==="timeline"?options?.timelineFlow:layout==="fishbone"?options?.fishboneFlow:"")??"";
    host.toggleAttribute("data-flip-x",layout==="tree"&&options?.treeDirection==="left"||
      layout==="logic"&&options?.logicDirection==="left"||layout==="bracket"&&options?.bracketDirection==="left"||
      layout==="fishbone"&&m.fishboneDirection==="right");
    host.toggleAttribute("data-flip-y",layout==="org"&&options?.orgDirection==="up");
    if(layout==="grid"){
      const count=options?.gridColumns??3,column=Math.min(40,100/count);
      const inset=options?.gridAlignment==="left"?0.14:options?.gridAlignment==="right"?0.38:0.26;
      host.style.setProperty("--mi-column",column+"px");
      host.style.setProperty("--mi-inset",(column-4)*inset+"px");
      host.style.setProperty("--mi-grid-width",column*count+"px");
    }
  });
}

/** A group has one job. Keep field labels and native controls in the existing
 * live form so Tab, composition, draft cancellation and undo share one owner. */
export function mindGroup(parent:HTMLElement,kind:Group,title:string,options:GroupOptions={}){
  const group=document.createElement("section"),body=document.createElement("div");
  group.className="mi-group";group.dataset.mi=kind;
  if(title)group.setAttribute("aria-label",title);
  const fold=options.fold?document.createElement("details"):undefined;
  if(fold){
    fold.className="mi-fold";fold.dataset.miFold=options.fold;
    fold.open=!!options.open;
    fold.addEventListener("keydown",event=>{
      if(event.key!=="Escape"||!fold.open||event.defaultPrevented||event.isComposing||event.keyCode===229||
        !(event.target instanceof Element)||event.target.closest("input:not([type=radio]),textarea,select,[contenteditable=true]"))return;
      event.preventDefault();event.stopPropagation();fold.open=false;
      fold.querySelector("summary")?.focus();
    });
    group.append(fold);
  }
  const host=fold??group;
  if(title){
    const heading=document.createElement(fold?"summary":"h3"),caption=document.createElement("span");
    heading.className="mi-heading";caption.className="mi-caption";caption.textContent=title;
    const icon=groupIcons[kind];
    if(icon&&fold&&parent.closest("form.mind-inspector")){
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg"),use=document.createElementNS(svg.namespaceURI,"use");
      svg.setAttribute("aria-hidden","true");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("class","ui-icon");
      use.setAttribute("href","#glyph-"+icon);svg.append(use);caption.prepend(svg);
    }
    heading.append(caption);host.append(heading);
    if(options.count){
      const count=document.createElement("span");
      count.className="mi-subtitle";count.textContent=options.count;
      heading.append(count);
    }
  }
  body.className="mi-fields";host.append(body);parent.append(group);
  if(fold)revealOnOpen(fold);
  return body;
}

export function mindPair(parent:HTMLElement){
  const row=document.createElement("div");row.className="mi-pair";parent.append(row);return row;
}

export function restoreMindGroups(previous:HTMLElement,next:HTMLElement){
  // The topic and its branch each have their own list of actions.
  const key=(d:HTMLDetailsElement)=>d.closest<HTMLElement>("[data-topic-group]")?.dataset.topicGroup+":"+d.dataset.miFold;
  const opened=new Map(Array.from(previous.querySelectorAll<HTMLDetailsElement>("details[data-mi-fold]"),d=>[key(d),d.open] as const));
  for(const d of next.querySelectorAll<HTMLDetailsElement>("details[data-mi-fold]")){
    d.open=opened.get(key(d))??d.open;
  }
}

export function mindFontSlot(body:HTMLElement,scope:"appearance"|"structure"|"map"){
  const slot=document.createElement("div");
  slot.className="mi-font";slot.dataset.fontScope=scope;
  body.append(slot);
}

/** Move one picker between scopes. Never create a hidden radio group with the
 * same names or duplicate the editor's live font subscription. */
export function mindInspectorFont(editor:EditorSession,live:LiveProperties,topicId?:Id){
  const slots=Array.from(live.form.querySelectorAll<HTMLElement>("[data-font-scope]"));
  if(!slots.length)return;
  const host=document.createElement("div");
  host.className="font-properties";slots[0].append(host);
  const picker=selectionFont(editor,live,topicId,host);
  if(!picker){host.remove();return;}
  const details=host.querySelector("details")!;
  revealOnOpen(details);
  const expanded=new Set<HTMLElement>();
  return {setScope(scope:PropertyScope){
    const slot=slots.find(el=>el.dataset.fontScope===scope.key);
    if(slot&&slot!==host.parentElement){
      const old=host.parentElement!;
      if(details.open)expanded.add(old);else expanded.delete(old);
      slot.append(host);
      details.open=expanded.has(slot);
    }
    picker.setScope(scope);
  }};
}
