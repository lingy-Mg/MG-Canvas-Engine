import type {BoardDocument,Id} from "../core/document.ts";
import {SelectionProperties} from "../features/selection-appearance.ts";
import type {EditorSession} from "../session/editor.ts";
import {liveColor} from "./property-color.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {topicAppearanceControls} from "./topic-properties.ts";

export function selectionProperties(editor:EditorSession,enabled:()=>boolean,topics?:ReadonlyMap<Id,readonly Id[]>){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled);
  const models=new WeakMap<BoardDocument,SelectionProperties>();
  function model(d:BoardDocument){
    let value=models.get(d);
    if(!value){value=new SelectionProperties(editor,d);models.set(d,value);}
    return value;
  }
  if(topics){
    form.classList.add("mind-style");
    const section=propertySection(form,"节点外观");section.className="topic-section-body";
    topicAppearanceControls(editor,topics,live,section);
    return live;
  }
  const original=model(editor.doc);
  if(!original.fields.length)return live;
  const grid=propertySection(form,"共同外观");
  for(const field of original.fields){
    const read=(d:BoardDocument)=>model(d).fields.find(f=>f.key===field.key)?.value;
    const change=(d:BoardDocument,value:string|number)=>model(d).plan(new Map([[field.key,value]]));
    if(field.numeric){
      const input=live.number(grid,field.key,field.label,d=>read(d) as number|undefined,change,field.min,field.max);
      live.watch(()=>{input.placeholder=read(editor.doc)===undefined?"不同值":"";});
    }else liveColor(live,()=>editor.doc,grid,field.key,field.label,d=>read(d) as string|undefined,change,{placeholder:"不同值"});
  }
  return live;
}
