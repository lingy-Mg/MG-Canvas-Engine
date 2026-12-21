import {hasFont,planSelectionFont,selectionFamily} from "../features/object-font.ts";
import type {EditorSession} from "../session/editor.ts";
import type {LiveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import {isLocalFontName,isTextFamily,type TextFamily} from "../core/text-style.ts";
import {fontChoice} from "../platform/text-metrics.ts";
import {cachedFonts,installedFamilies} from "../platform/local-fonts.ts";
import {isTauri} from "@tauri-apps/api/core";

export function fontPicker(parent:HTMLElement,initial:TextFamily,onChange:(input:HTMLElement)=>void,scope?:string){
  const details=propertyWidget(parent,{kind:"font",initial}) as HTMLDetailsElement;
  const summary=details.querySelector("summary")!,name=summary.querySelector("strong")!;
  if(scope)summary.querySelector("span")!.textContent=scope+"字体";
  const sample=details.querySelector<HTMLElement>(".font-sample")!;
  const inputs=details.querySelectorAll<HTMLInputElement>(".font-quick input");
  const list=details.querySelector("select")!,local=list.querySelector("optgroup:last-child") as HTMLOptGroupElement;
  const load=details.querySelector<HTMLButtonElement>('[name="loadFonts"]')!,status=details.querySelector<HTMLElement>('[role="status"]')!;
  const manual=details.querySelector<HTMLElement>(".font-manual")!,field=manual.querySelector("input")!;
  let selected:TextFamily|undefined=initial,loaded=false;
  function set(family?:TextFamily){
    selected=family;
    const face=family&&fontChoice(family);
    name.textContent=family==="simsun"?"宋体":face?.label??"不同字体";
    summary.setAttribute("aria-label",summary.firstElementChild!.textContent+"，"+name.textContent);
    sample.style.fontFamily=name.style.fontFamily=face?.stack??"";
    sample.textContent=face?"山高水长 Aa 123":"选择后统一字体";
    for(const input of inputs)input.checked=input.value===family;
    list.value=family??"";
    if(family?.startsWith("local:")&&!list.value){
      local.hidden=false;local.append(new Option(face!.label,family));list.value=family;
    }
  }
  function choose(el:HTMLElement,value:string){
    if(!isTextFamily(value)||selected===value)return;
    set(value);onChange(el);
  }
  for(const input of inputs)input.onchange=()=>choose(input,input.value);
  list.onchange=()=>choose(list,list.value);
  function apply(){
    const value=field.value.trim();
    if(!isLocalFontName(value)){status.textContent="请检查字体名称";return;}
    choose(field,"local:"+value);
  }
  manual.querySelector("button")!.onclick=apply;
  field.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();e.stopPropagation();apply();}};
  async function populate(cache?:readonly string[]){
    if(load.disabled)return;
    load.disabled=true;status.textContent="读取中…";
    try{
      const names=cache??await installedFamilies();
      if(!details.isConnected)return;
      local.replaceChildren(...names.map(f=>{
        const option=new Option(f,"local:"+f);option.style.fontFamily=fontChoice("local:"+f).stack;return option;
      }));
      loaded=true;local.hidden=false;manual.hidden=true;
      status.textContent=names.length+" 个本机字体";load.textContent="刷新列表";set(selected);
    }catch{
      status.textContent="未能读取，可手动输入";manual.hidden=false;
    }finally{load.disabled=false;}
  }
  load.onclick=()=>void populate();
  details.ontoggle=()=>{
    if(details.open&&!loaded&&(isTauri()||cachedFonts()))void populate(cachedFonts());
  };
  set(initial);
  return {get value(){return selected??initial;},set,reset(){set(initial);details.open=false;}};
}

export function selectionFont(editor:EditorSession,live:LiveProperties,topicId?:string,parent:HTMLElement=live.form){
  const ids=editor.selectedIds.filter(id=>hasFont(editor.doc.objects[id]));
  if(!ids.length)return false;
  const topics=topicId?new Map([[ids[0],new Set([topicId])]]):editor.selectedTopics;
  const read=()=>selectionFamily(editor.doc,ids,topics);
  const scope=ids.length===1&&editor.doc.objects[ids[0]].kind==="mindmap"?(topics.size?"主题":"整图"):"";
  const picker=fontPicker(parent,read()??"system",el=>live.write(el,"修改字体",
    doc=>planSelectionFont(doc,ids,topics,picker.value),false),scope);
  live.watch(()=>picker.set(read()));
  return true;
}
