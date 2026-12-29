import {localDay as localToday} from "./calendar.ts";
import {allocateId} from "../core/id.ts";
import type {GanttObject as BoardView} from "../core/document.ts";
import {calendarDay,offsetCalendarDate,validDateRange} from "../core/calendar-date.ts";
import {validGanttTasks,validGanttTitle,GANTT_LIMIT,GANTT_TEXT_LIMIT,type GanttObject,type GanttTask} from "../core/gantt.ts";
import type {GanttAction,GanttPlan,TaskInput} from "./gantt.ts";
import type {TopicDates} from "./mindmap-schedule.ts";
import type {Point} from "../core/geometry.ts";

export const initialGanttBox={width:1040,height:304};
export const ganttMinimum={width:460,height:108};
export const ganttFrame={top:108,row:38,footer:44,left:464,pad:16};
export const chartHeight=(rows:number)=>ganttFrame.top+rows*ganttFrame.row+ganttFrame.footer;
export function heightWithRows(chart:GanttObject,count:number){
  const height=Math.round(chart.height*chartHeight(count)/chartHeight(chart.tasks.length));
  if(height>1_000_000)throw new Error("请先缩小甘特图。");
  return Math.max(1,height);
}
export {localToday};

/** Board bindings keep the existing file format and reference their original tasks. */
export function createBoardGantt(at:Point,id=allocateId("gantt")):BoardView{
  return {kind:"shape",shape:"rect",id,at,...initialGanttBox,label:"全板任务",rotation:0,cornerRadius:10,
    fill:"#FFFFFF",stroke:"#ABA9A5",interaction:{kind:"gantt",version:1}};
}

export function createGantt(at:Point,today=localToday()):GanttObject{
  const day=(delta:number)=>offsetCalendarDate(today,delta)??today;
  return {kind:"gantt",id:allocateId("gantt"),at,...initialGanttBox,rotation:0,title:"项目计划",tasks:[
    {id:"plan",text:"方案设计",date:today,endDate:day(2)},
    {id:"work",text:"制作与实施",date:day(3),endDate:day(7),predecessors:["plan"]},
    {id:"review",text:"测试与验收",date:day(8),endDate:day(10),predecessors:["work"]},
    {id:"launch",text:"正式交付",date:day(11),predecessors:["review"]},
  ]};
}

/** The chart owns its rows. Build only the index needed by the shared schedule and export views. */
export function chartOutline(chart:GanttObject){
  const topics=Object.fromEntries(chart.tasks.map(({id,text,owner,progress,predecessors,date,endDate})=>[id,{
    id,text,date,endDate,completed:progress===100,childIds:[] as string[],
    task:{owner,progress,predecessors}
  }]));
  const depths=new Map<string,number>(),completed=new Set<string>();
  let branch=-1;
  const tree=chart.tasks.map(({id,parentId})=>{
    const topic=topics[id],depth=parentId?depths.get(parentId)!+1:1;
    depths.set(id,depth);
    if(parentId)topics[parentId].childIds.push(id);
    else branch++;
    return {topic,parentId:parentId??null,depth,position:branch};
  });
  for(let i=tree.length-1;i>=0;i--){
    const {topic}=tree[i];
    if(topic.childIds.length?topic.childIds.every(id=>completed.has(id)):topic.completed)completed.add(topic.id);
  }
  return {tree,topics,completed,rootId:"",title:chart.title,includeRoot:false};
}

export function datedTask(task:GanttTask,{date,endDate}:TopicDates):GanttTask{
  if(!validDateRange(date,endDate))throw new Error("日期无效，请检查起止时间。");
  if(task.date===date&&task.endDate===endDate)return task;
  const {date:_start,endDate:_end,...rest}=task;
  return {...rest,...(date?{date}:{}),...(endDate?{endDate}:{})};
}

export function replaceTask(chart:GanttObject,index:number,task:GanttTask):GanttObject{
  const current=chart.tasks[index];
  if(current===task)return chart;
  const tasks=chart.tasks.slice();
  tasks[index]=task;
  return {...chart,tasks};
}

function taskFromInput(id:string,parentId:string|undefined,input:TaskInput):GanttTask{
  const {text,owner,progress,date,endDate,predecessors}=input;
  if(!text.trim()||text.length>GANTT_TEXT_LIMIT)throw new Error("请填写任务名称，并检查长度。");
  if(!Number.isInteger(progress)||progress<0||progress>100)throw new Error("进度应为 0 到 100 的整数。");
  return datedTask({id,text,...(parentId?{parentId}:{}),...(owner.trim()?{owner:owner.trim()}:{}),
    ...(progress?{progress}:{}),...(predecessors.length?{predecessors}: {})},{date,endDate});
}

/** Keep row height stable on insertion/deletion, including after a chart has been resized. */
function withRows(chart:GanttObject,tasks:readonly GanttTask[]):GanttObject{
  if(tasks.length>GANTT_LIMIT)throw new Error("每张甘特图最多 "+GANTT_LIMIT+" 项任务。");
  if(!validGanttTasks(tasks))throw new Error("请检查任务内容、层级和前置关系，不能循环依赖。");
  return {...chart,tasks,height:heightWithRows(chart,tasks.length)};
}

export type ChartAction=GanttAction|{kind:"title";text:string};
export function changeChart(chart:GanttObject,action:ChartAction,plan:GanttPlan,shifts?:ReadonlyMap<string,TopicDates>){
  if(plan.map!==chart)throw new Error("甘特图已更新，请重新选择。");
  if(action.kind==="title"){
    const title=action.text.trim();
    if(!validGanttTitle(title))throw new Error("请填写项目标题。");
    return title===chart.title?chart:{...chart,title};
  }
  const {tasks}=chart;
  if(action.kind==="resolve"){
    if(!shifts?.size)return chart;
    return {...chart,tasks:tasks.map(task=>shifts.has(task.id)?datedTask(task,shifts.get(task.id)!):task)};
  }
  const {id}=action,index=tasks.findIndex(t=>t.id===id),current=tasks[index];
  if(!current&&!(action.kind==="save"&&action.add&&!id))throw new Error("任务已移除。");
  const depth=plan.rows[index]?.depth??-1;
  const after=(i:number)=>{
    while(++i<tasks.length&&plan.rows[i].depth>depth){}
    return i;
  };
  switch(action.kind){
    case "dates":return replaceTask(chart,index,datedTask(current,action.dates));
    case "complete":{
      const end=after(index);
      let changed=false;
      const next=tasks.map((task,i)=>{
        if(i<index||i>=end||action.complete&&plan.rows[i].topic.childIds.length||
          (task.progress??0)===(action.complete?100:0))return task;
        changed=true;
        const {progress,...rest}=task;
        return action.complete?{...rest,progress:100}:rest;
      });
      return changed?{...chart,tasks:next}:chart;
    }
    case "delete":{
      const end=after(index),gone=new Set(tasks.slice(index,end).map(t=>t.id));
      const next=tasks.filter(t=>!gone.has(t.id)).map(t=>{
        const {predecessors,...rest}=t;
        if(!predecessors?.some(key=>gone.has(key)))return t;
        const keep=predecessors.filter(key=>!gone.has(key));
        return keep.length?{...rest,predecessors:keep}:rest;
      });
      return withRows(chart,next);
    }
    case "reorder":return reorder(action.delta);
    case "save":return save(action);
  }

  function reorder(delta:1|-1){
    const end=after(index);
    let neighbor=delta===1?end:index-1;
    while(neighbor>=0&&plan.rows[neighbor]?.depth>depth)neighbor--;
    if(!tasks[neighbor]||tasks[neighbor].parentId!==current.parentId)throw new Error("无法继续移动此任务。");
    const next=tasks.slice(),block=next.splice(index,end-index);
    next.splice(delta===1?after(neighbor)-block.length:neighbor,0,...block);
    return {...chart,tasks:next};
  }

  function save(action:Extract<ChartAction,{kind:"save"}>){
    if(action.add){
      const next=tasks.slice();
      let key=allocateId("task");
      while(plan.byId.has(key))key=allocateId("task");
      next.splice(id?after(index):next.length,0,taskFromInput(key,id,action.input));
      return withRows(chart,next);
    }
    const input=plan.rows[index].topic.childIds.length?{...action.input,progress:current.progress??0}:action.input;
    const task=taskFromInput(id,current.parentId,input);
    if(task.text===current.text&&task.owner===current.owner&&(task.progress??0)===(current.progress??0)&&
      task.date===current.date&&task.endDate===current.endDate&&task.predecessors?.join(" ")===current.predecessors?.join(" "))return chart;
    return withRows(chart,replaceTask(chart,index,task).tasks);
  }
}

export type CellField="title"|"text"|"owner"|"date"|"duration"|"progress"|"add";
export function cellAction(chart:GanttObject,index:number,field:CellField,value:string,today=localToday()):ChartAction{
  if(field==="title")return {kind:"title",text:value};
  if(field==="add")return {kind:"save",id:"",add:true,input:{text:value.trim(),owner:"",progress:0,predecessors:[]}};
  const task=chart.tasks[index],{id,date,endDate,text,owner="",progress=0,predecessors=[]}=task;
  const input:TaskInput={text,owner,progress,predecessors,date,endDate};
  if(field==="date"){
    if(!value)return {kind:"dates",id,dates:{}};
    const duration=date&&endDate?calendarDay(endDate)!-calendarDay(date)!:0;
    const finish=offsetCalendarDate(value,duration);
    if(!finish)throw new Error("请填写有效的开始日期。");
    return {kind:"dates",id,dates:{date:value,endDate:date&&!endDate?undefined:finish}};
  }
  if(field==="duration"){
    const start=date??today,days=Number(value),finish=offsetCalendarDate(start,days-1);
    if(!finish||days<1)throw new Error("工期应为正整数天。");
    return {kind:"dates",id,dates:{date:start,endDate:finish}};
  }
  if(field==="progress"&&!value.trim())throw new Error("请填写任务进度。");
  return {kind:"save",id,input:{...input,[field]:field==="progress"?Number(value):value.trim()}};
}
