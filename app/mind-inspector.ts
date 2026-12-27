import type {Id} from "../core/document.ts";
import type {PropertyScope} from "./desktop-properties.ts";
import type {LiveProperties} from "./property-draft.ts";
import type {EditorSession} from "../session/editor.ts";
import {selectionFont} from "./font-picker.ts";
import {tr} from "./i18n.ts";

type Group="layout"|"branch"|"levels"|"spacing"|"colors"|"content"|"appearance"|"schedule"|"table"|"actions"|"move"|"transfer"|"danger";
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
  const opened=new Map(Array.from(previous.querySelectorAll<HTMLDetailsElement>("details[data-mi-fold]"),d=>[d.dataset.miFold,d.open] as const));
  for(const d of next.querySelectorAll<HTMLDetailsElement>("details[data-mi-fold]")){
    d.open=opened.get(d.dataset.miFold)??d.open;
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

export function legacyLayoutNotice(parent:HTMLElement,select?:HTMLSelectElement){
  const text=document.createElement("p");
  text.className="mi-legacy";
  text.textContent=tr("这是旧版矩阵图。切换布局后可撤销，原有行数据会保留。");
  parent.prepend(text);
  if(select){
    // Do not add a selectable matrix entry. The empty select still needs an
    // accessible, visible value on boards created with older versions.
    const badge=document.createElement("span");
    badge.className="mi-legacy-value";badge.textContent=tr("旧版矩阵图");badge.setAttribute("aria-hidden","true");
    select.parentElement!.classList.add("mi-legacy-picker");
    select.after(badge);select.setAttribute("aria-description",text.textContent);
  }
}
