import type {BoardDocument} from "../core/document.ts";
import {isGantt,type GanttObject} from "../features/gantt-overview.ts";
import type {Reference} from "../core/interactions.ts";
import {enabled as controlEnabled,readField} from "../features/interaction-values.ts";
import {ganttRows} from "../scene/gantt-overview.ts";
import type {EditorSession} from "../session/editor.ts";
import {tr} from "./i18n.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

/** A preview row refers to a real task, never to a mutable row number. */
export function ganttTask(editor:EditorSession,item:GanttObject,pick:number|Reference){
  const {doc,hiddenIds}=editor,get=(id:string)=>doc.objects[id];
  const {head,step,rows}=ganttRows(item.height,item.interaction,get,doc.order,hiddenIds);
  const index=typeof pick==="number"?Math.floor((pick-head)/step):
    rows.findIndex(({ref})=>ref.id===pick.id&&ref.topicId===pick.topicId);
  const task=rows[index];
  if(!task)return;
  const {ref}=task,control=item.interaction;
  const box={at:{x:item.at.x,y:item.at.y+head+index*step},width:item.width,height:step,rotation:0};
  const editable=!editor.isLocked(ref.id)&&!editor.isLocked(item.id)&&!control.disabled&&!control.settings?.readOnly&&
    control.settings?.feedback!=="loading"&&controlEnabled(get,item.id,control);
  return {task,box,editable,ref,owner:readField(get,ref,"owner"),progress:readField(get,ref,"progress")};
}

export class GanttSelection{
  private focus?:{id:string;ref:Reference;generation:symbol;selection:readonly string[]};
  private row?:ReturnType<typeof ganttTask>;
  private editor:EditorSession;
  constructor(editor:EditorSession){this.editor=editor;}
  pick(id:string,ref:Reference){
    this.focus={id,ref,generation:this.editor.generation,selection:this.editor.selectedIds};this.sync();
  }
  clear(){this.focus=undefined;this.row=undefined;}
  sync(){
    const e=this.editor,s=this.focus;
    if(!s)return;
    const item=e.doc.objects[s.id];
    if(e.generation!==s.generation||e.selectedIds!==s.selection||e.selection!==s.id||e.selectedIds.length!==1||
        !isGantt(item)||e.selectionLocked||e.isHidden(item.id))return this.clear();
    this.row=ganttTask(e,item,s.ref);
    if(!this.row)this.clear();
  }
  get current(){return this.row;}
}

export function taskProperties(form:HTMLElement,selection:GanttSelection,edit:()=>void,locate:()=>void){
  const row=selection.current!,{task,ref}=row;
  const block=document.createElement("div");block.className="gantt-task-properties";
  const fields=document.createElement("dl");
  for(const [title,value] of [[tr("开始日"),task.date],[tr("结束日"),task.endDate],[tr("负责人"),row.owner],
    [tr("进度"),(row.progress||"0")+"%"]]){
    const dt=document.createElement("dt"),dd=document.createElement("dd");
    dt.textContent=title??"";dd.textContent=value||"—";fields.append(dt,dd);
  }
  const hint=document.createElement("p");hint.className="property-hint";
  hint.textContent=ref.topicId?tr("关联脑图主题，编辑排期会同步更新原主题。"):tr("独立任务");
  block.append(fields,hint);
  propertyWidget(block,{kind:"action",label:tr("编辑排期"),disabled:!row.editable,run:()=>{if(selection.current===row)edit();}},form);
  propertyWidget(block,{kind:"action",label:tr("定位来源"),run:()=>{if(selection.current===row)locate();}},form);
  return block;
}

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
