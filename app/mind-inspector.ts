import type {Id} from "../core/document.ts";
import type {PropertyScope} from "./desktop-properties.ts";
import type {LiveProperties} from "./property-draft.ts";
import type {EditorSession} from "../session/editor.ts";
import {selectionFont} from "./font-picker.ts";

type Group="layout"|"branch"|"levels"|"spacing"|"colors"|"picture"|"appearance"|"schedule"|"actions"|"move"|"transfer"|"danger";
type GroupOptions={count?:string;fold?:string;open?:boolean};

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
        !(event.target instanceof Element)||event.target.closest("input,textarea,select,[contenteditable=true]"))return;
      event.preventDefault();event.stopPropagation();fold.open=false;
      fold.querySelector("summary")?.focus();
    });
    group.append(fold);
  }
  const host=fold??group;
  if(title){
    const heading=document.createElement(fold?"summary":"h3"),caption=document.createElement("span");
    heading.className="mi-heading";caption.className="mi-caption";caption.textContent=title;
    heading.append(caption);host.append(heading);
    if(options.count){
      const count=document.createElement("span");
      count.className="mi-subtitle";count.textContent=options.count;
      heading.append(count);
    }
  }
  body.className="mi-fields";host.append(body);parent.append(group);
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
  return {setScope(scope:PropertyScope){
    const slot=slots.find(el=>el.dataset.fontScope===scope.key);
    if(slot&&slot!==host.parentElement)slot.append(host);
    picker.setScope(scope);
  }};
}
