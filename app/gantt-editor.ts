import {localToWorld,worldToScreen} from "../core/geometry.ts";
import {GANTT_TEXT_LIMIT,GANTT_TITLE_LIMIT,type GanttObject} from "../core/gantt.ts";
import {MAX_OWNER_LENGTH} from "../core/topic-task.ts";
import {commitChart,ganttPlan} from "../features/gantt.ts";
import {cellAction,localToday} from "../features/gantt-chart.ts";
import {canEditChart,chartFor,currentChart,isChart} from "../features/board-gantt.ts";
import {chartLayout,ganttColumns,ganttFrame,type ChartHit} from "../features/gantt-geometry.ts";
import {durationDays} from "../features/mindmap-schedule.ts";
import type {EditorSession} from "../session/editor.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";

type Cell=Extract<ChartHit,{kind:"cell"}>;
type Draft={item:GanttObject;hit:Cell;generation:symbol;initial:string};
const labels={title:"项目标题",add:"新增任务",text:"任务名称",owner:"负责人",progress:"进度百分比",date:"开始日期",duration:"工期天数"};

export function chartCursor(hit:ChartHit|undefined){
  if(!hit)return "move";
  if(hit.kind==="cell")return "text";
  if(hit.kind!=="bar")return "pointer";
  return hit.drag.mode==="draw"?"crosshair":hit.drag.mode==="move"?"grab":"ew-resize";
}

/** The input overlays one drawn cell. The task form is reserved for detailed edits. */
export function canvasGanttEditor(editor:EditorSession,ui:WorkspaceUI,canvas:HTMLCanvasElement,input:HTMLInputElement,
    signal:AbortSignal,expand:(item:GanttObject,resolve:boolean)=>void,notice:(message:string)=>void,save:()=>void,
    selectRow:(id:string,taskId:string)=>void){
  let draft:Draft|undefined;
  function place(){
    if(!draft)return;
    const {item,hit}=draft,{sx,sy}=chartLayout(item),z=editor.camera.zoom;
    const rect=canvas.getBoundingClientRect();
    const p=worldToScreen(localToWorld({x:hit.x*sx,y:(hit.y+hit.h/2)*sy},item),editor.camera);
    const w=Math.min(innerWidth-8,Math.max(hit.field==="date"?154:hit.field==="text"?150:76,hit.w*sx*z));
    const h=Math.max(30,hit.h*sy*z);
    Object.assign(input.style,{left:Math.max(4,Math.min(innerWidth-4-w,p.x+rect.left))+"px",
      top:Math.max(4,Math.min(innerHeight-h-4,p.y+rect.top-h/2))+"px",width:w+"px",height:h+"px",
      transform:"rotate("+item.rotation+"rad)",fontSize:Math.max(13,Math.min(60,(hit.field==="title"?18:13)*Math.min(sx,sy)*z))+"px"});
  }
  function edit(item:GanttObject,hit:Cell){
    const {field,index}=hit,t=item.tasks[index];
    const initial=field==="title"?item.title:field==="add"?"":field==="duration"?String(durationDays(t)??""):
      field==="progress"?String(t.progress??0):t[field]??"";
    draft={item,hit,generation:editor.generation,initial};
    input.type=field==="date"?"date":"text";
    if(field==="date"){input.min="0001-01-01";input.max="9999-12-31";}
    input.inputMode=field==="duration"||field==="progress"?"numeric":"text";
    input.maxLength=field==="title"?GANTT_TITLE_LIMIT:field==="owner"?MAX_OWNER_LENGTH:GANTT_TEXT_LIMIT;
    input.setAttribute("aria-label",labels[field]);
    input.setCustomValidity("");input.placeholder=labels[field];input.value=initial;
    input.hidden=false;place();input.focus({preventScroll:true});input.select();
  }
  function cancel(){
    draft=undefined;input.hidden=true;
  }
  function finish(force=false){
    if(!draft)return true;
    const {item,generation,hit:{field,index},initial}=draft;
    try{
      if(input.validity.badInput)throw new Error("请填写完整日期。");
      if(input.value!==initial)commitChart(editor,item,generation,cellAction(item,index,field,input.value));
    }catch(error){
      const message=error instanceof Error?error.message:String(error);
      if(!force){input.setCustomValidity(message);input.reportValidity();return false;}
      notice(message);
    }
    cancel();return true;
  }
  function tap(item:GanttObject,hit:ChartHit){
    if(!currentChart(editor,item)||editor.busy||editor.selection!==item.id||editor.isLocked(item.id)||editor.groupAt(item.id))return;
    const {index}=hit,task=item.tasks[index],generation=editor.generation;
    if(hit.kind==="open"){expand(item,!!hit.resolve);return;}
    if(!canEditChart(editor,item,task?.id)){notice("任务已锁定或当前只读。");return;}
    if(hit.kind==="cell"){edit(item,hit);return;}
    if(hit.kind==="complete"){
      const row=chartLayout(item).plan.rows[index];
      try{commitChart(editor,item,generation,{kind:"complete",id:task.id,complete:row.progress!==100});}
      catch(err){notice(String(err));}
      return;
    }
    if(hit.kind==="bar"&&hit.drag.mode==="draw")return;
    const close=()=>{ui.chartTask.set(undefined);canvas.focus({preventScroll:true});};
    ui.chartTask.set({plan:ganttPlan(item,localToday()),target:{id:task.id},close,
      commit:action=>{commitChart(editor,item,generation,action);close();}});
  }
  input.addEventListener("input",()=>input.setCustomValidity(""),{signal});
  input.addEventListener("blur",()=>finish(true),{signal});
  input.addEventListener("keydown",event=>{
    event.stopPropagation();
    if(!draft||event.isComposing||event.keyCode===229)return;
    const saving=(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="s";
    if(!saving&&!["Enter","Escape","Tab"].includes(event.key))return;
    event.preventDefault();
    const {item,hit}=draft;
    if(event.key==="Escape")cancel();
    else if(!finish())return;
    if(event.key==="Tab"){
      const raw=editor.doc.objects[item.id],step=event.shiftKey?-1:1;
      if(isChart(raw)&&hit.index>=0){
        const next=chartFor(editor,raw);
        let i=hit.index*ganttColumns.length+(hit.field==="add"?0:ganttColumns.findIndex(c=>c.field===hit.field));
        const rows=chartLayout(next).plan.rows;
        for(i+=step;i>=0&&i<rows.length*ganttColumns.length;i+=step){
          const index=Math.floor(i/ganttColumns.length),column=ganttColumns[i%ganttColumns.length];
          if(!canEditChart(editor,next,rows[index].topic.id)||column.field==="progress"&&rows[index].topic.childIds.length||
            rows[index].summary&&["date","duration"].includes(column.field))continue;
          selectRow(next.id,rows[index].topic.id);
          edit(next,{kind:"cell",field:column.field,index,x:column.x,y:ganttFrame.top+index*ganttFrame.row,
            w:column.right-column.x,h:ganttFrame.row});return;
        }
      }
    }
    canvas.focus({preventScroll:true});if(saving)save();
  },{signal});
  return {tap,place,finish,cancel,get active(){return !!draft;}};
}
