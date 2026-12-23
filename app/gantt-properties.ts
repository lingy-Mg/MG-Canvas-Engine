import type {BoardDocument} from "../core/document.ts";
import {GANTT_TITLE_LIMIT,validGanttTitle} from "../core/gantt.ts";
import {localToWorld} from "../core/geometry.ts";
import {boardSource,canEditChart,chartFor,isChart,type ChartObject} from "../features/board-gantt.ts";
import {chartLayout,ganttFrame} from "../features/gantt-geometry.ts";
import type {EditorSession} from "../session/editor.ts";
import {tr} from "./i18n.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

function ganttTask(editor:EditorSession,item:ChartObject,id:string){
  const chart=chartFor(editor,item),{plan,sy}=chartLayout(chart),row=plan.byId.get(id);
  if(!row)return;
  const {top,row:step}=ganttFrame,height=step*sy;
  const center=localToWorld({x:chart.width/2,y:(top+(row.number-.5)*step)*sy},chart);
  const box={at:{x:center.x-chart.width/2,y:center.y-height/2},width:chart.width,height,rotation:chart.rotation};
  return {id,task:{name:row.topic.text,date:row.start,endDate:row.summary?row.finish:row.topic.endDate},box,
    editable:canEditChart(editor,chart,id),ref:boardSource(chart)?.refs.get(id),owner:row.topic.task?.owner,progress:row.progress};
}

export class GanttSelection{
  private focus?:{id:string;taskId:string;generation:symbol;selection:readonly string[]};
  private row?:ReturnType<typeof ganttTask>;
  private editor:EditorSession;
  constructor(editor:EditorSession){this.editor=editor;}
  pick(id:string,taskId:string){
    this.focus={id,taskId,generation:this.editor.generation,selection:this.editor.selectedIds};this.sync();
  }
  clear(){this.focus=undefined;this.row=undefined;}
  sync(){
    const e=this.editor,s=this.focus;
    if(!s)return;
    const item=e.doc.objects[s.id];
    if(e.generation!==s.generation||e.selectedIds!==s.selection||e.selection!==s.id||e.selectedIds.length!==1||
        !isChart(item)||e.selectionLocked||e.isHidden(item.id))return this.clear();
    this.row=ganttTask(e,item,s.taskId);
    if(!this.row)this.clear();
  }
  get current(){return this.row;}
}

function hint(text:string){
  const el=document.createElement("p");
  el.className="property-hint";el.textContent=text;return el;
}
export function taskProperties(form:HTMLElement,selection:GanttSelection,edit:()=>void,locate?:()=>void){
  const row=selection.current!,{task,ref}=row;
  const block=document.createElement("div");block.className="gantt-task-properties";
  const fields=document.createElement("dl");
  for(const [title,value] of [[tr("开始日"),task.date],[tr("结束日"),task.endDate],[tr("负责人"),row.owner],
    [tr("进度"),row.progress+"%"]]){
    const dt=document.createElement("dt"),dd=document.createElement("dd");
    dt.textContent=title??"";dd.textContent=value||"—";fields.append(dt,dd);
  }
  block.append(fields,hint(ref?.topicId?tr("关联脑图主题，编辑排期会同步更新原主题。"):ref?tr("修改将同步到画布上的独立任务。"):tr("项目任务")));
  propertyWidget(block,{kind:"action",label:tr("编辑排期"),disabled:!row.editable,run:()=>{if(selection.current?.id===row.id)edit();}},form);
  if(locate)propertyWidget(block,{kind:"action",label:tr("定位来源"),run:()=>{if(selection.current?.id===row.id)locate();}},form);
  return block;
}

export function ganttProperties(editor:EditorSession,item:ChartObject,enabled:()=>boolean,configure:()=>void,expand:()=>void){
  const form=document.createElement("form");form.className="transform gantt-properties";
  const live=liveProperties(editor,form,enabled),read=(doc:BoardDocument)=>doc.objects[item.id] as ChartObject;
  const grid=propertySection(form,tr("任务来源"));grid.classList.add("appearance-fields");
  const source=document.createElement("div");source.className="gantt-source";
  const name=document.createElement("span");name.textContent=item.kind==="gantt"?tr("项目任务"):tr("全板任务");
  source.append(name);grid.append(source);
  if(item.kind!=="gantt")propertyWidget(source,{kind:"action",label:tr("任务范围"),run:configure},form);
  const title=propertyWidget(grid,{kind:"input",name:"gantt-title",label:tr("项目标题"),caption:tr("项目标题")},form).querySelector("input")!;
  title.maxLength=GANTT_TITLE_LIMIT;
  live.input(title,tr("修改甘特图标题"),doc=>{
    const current=read(doc);return current.kind==="gantt"?current.title:current.label;
  },doc=>{
    const current=read(doc),value=title.value;
    if(!validGanttTitle(value))return;
    return current.kind==="gantt"?{...current,title:value}:{...current,label:value};
  });
  const summary=propertySection(form,tr("进度"));summary.classList.add("gantt-progress-summary");
  const count=document.createElement("span"),pct=document.createElement("strong"),line=document.createElement("progress");
  const period=hint("");line.max=100;line.setAttribute("aria-label",tr("进度"));
  summary.append(count,pct,line,period);
  live.watch(()=>{
    const current=read(editor.doc);
    if(!isChart(current))return;
    const chart=chartFor(editor,current),{plan}=chartLayout(chart);
    title.disabled=!canEditChart(editor,chart);
    count.textContent=tr("已完成")+" "+plan.done+" / "+plan.total;
    pct.textContent=plan.progress+"%";line.value=plan.progress;
    period.textContent=plan.first?plan.first+" — "+plan.last:tr("未排期");
  });
  propertyWidget(form,{kind:"action",label:tr("展开甘特图"),run:expand},form);
  form.append(hint(tr("点单元格编辑，点任务条查看详情。拖动标题栏移动甘特图。")));
  return live;
}
