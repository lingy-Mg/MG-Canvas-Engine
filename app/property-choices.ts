import {localized,tr} from "./i18n.ts";
import {propertyWidget} from "./property-view.ts";
import type {LiveProperties,PropertyResult} from "./property-draft.ts";
import type {BoardDocument} from "../core/document.ts";
import type {EditorSession} from "../session/editor.ts";
export const topicAlignmentChoices=localized(()=>([["left",tr("左对齐")],["center",tr("居中")],["right",tr("右对齐")]] as const));
export function customFields(parent:HTMLElement,key:string,label:string){
  const details=document.createElement("details"),summary=document.createElement("summary"),grid=document.createElement("div");
  details.dataset.custom=key;details.className="custom-properties";
  summary.textContent=label;grid.className="transform-fields";
  details.append(summary,grid);parent.append(details);return grid;
}
export function describeCustom(grid:HTMLElement,live:LiveProperties,read:()=>string){
  const value=document.createElement("span");value.className="custom-value";value.setAttribute("aria-hidden","true");
  grid.previousElementSibling!.append(value);
  live.watch(()=>{const text=read();if(value.textContent!==text)value.textContent=text;});
}
export function numberPresets(grid:HTMLElement,live:LiveProperties,editor:EditorSession,label:string,values:readonly number[],
    read:(doc:BoardDocument)=>number|undefined,change:(doc:BoardDocument,value:number)=>PropertyResult,suffix=""){
  const row=document.createElement("div");row.className="number-presets";row.setAttribute("role","group");
  row.setAttribute("aria-label",label+tr("预设"));grid.append(row);
  const caption=document.createElement("span");caption.textContent=label;row.append(caption);
  const buttons=values.map(value=>{
    const b=propertyWidget(row,{kind:"action",className:"preset-value",label:value+suffix,title:label+" "+value+suffix,
      run:()=>live.write(b,"修改"+label,d=>change(d,value),false)});
    return b;
  });
  live.watch(()=>{
    const current=read(editor.doc);
    const value=current!==undefined&&!values.includes(current)?label+" "+current+suffix:label;
    if(caption.textContent!==value)caption.textContent=value;
    buttons.forEach((b,i)=>b.setAttribute("aria-pressed",String(current===values[i])));
  });
}
export function propertySection(parent:HTMLElement,title:string){
  const section=document.createElement("section"),heading=document.createElement("h3"),grid=document.createElement("div");
  section.className="property-section";heading.textContent=title;grid.className="transform-fields";
  section.append(heading,grid);parent.append(section);return grid;
}

/** Native radios provide one Tab stop and arrow-key navigation per setting. */
export function propertyChoice<T extends string>(parent:HTMLElement,name:string,caption:string,options:readonly (readonly [T,string])[],initial:T,onChange:(input:HTMLInputElement)=>void){
  const field=propertyWidget(parent,{kind:"radio",name,caption,values:options,initial,change:onChange});
  const inputs=Array.from(field.querySelectorAll("input"));
  return {field,get value():T{return (inputs.find(i=>i.checked)?.value??initial) as T;},
    set value(value:T|undefined){
      field.toggleAttribute("data-mixed",value===undefined);
      for(const input of inputs)input.checked=input.value===value;
    }};
}
