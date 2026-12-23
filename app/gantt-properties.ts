import type {BoardDocument} from "../core/document.ts";
import type {GanttObject} from "../features/gantt.ts";
import type {EditorSession} from "../session/editor.ts";
import {tr} from "./i18n.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

export function ganttProperties(editor:EditorSession,item:GanttObject,enabled:()=>boolean,configure:()=>void){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled),read=(doc:BoardDocument)=>doc.objects[item.id] as GanttObject;
  const grid=propertySection(form,tr("甘特图"));
  grid.classList.add("appearance-fields");
  const title=propertyWidget(grid,{kind:"input",name:"gantt-title",label:tr("标题"),caption:tr("标题")},form).querySelector("input")!;
  live.input(title,tr("修改甘特图标题"),doc=>read(doc).label,doc=>({...read(doc),label:title.value}));
  const scale=propertyWidget(grid,{kind:"select",name:"gantt-scale",caption:tr("甘特刻度"),
    values:[["auto",tr("自动刻度")],["day",tr("按日")],["week",tr("按周")],["month",tr("按月")]]},form).querySelector("select")!;
  live.watch(()=>{scale.value=read(editor.doc).interaction.settings?.scale??"auto";});
  scale.addEventListener("change",()=>live.write(scale,tr("甘特刻度"),doc=>{
    const current=read(doc),{interaction}=current,{scale:_,...settings}=interaction.settings??{};
    return {...current,interaction:{...interaction,settings:scale.value==="auto"?settings:{...settings,scale:scale.value}}};
  },false));
  propertyWidget(grid,{kind:"action",label:tr("任务范围与列"),run:configure},form);
  return live;
}
