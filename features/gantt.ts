import {calendarDay,offsetCalendarDate,validDateRange} from "../core/calendar-date.ts";
import type {Id,MindMap,Topic} from "../core/document.ts";
import type {GanttObject} from "../core/gantt.ts";
import {chartOutline,changeChart,localToday,type ChartAction} from "./gantt-chart.ts";
import {allocateId} from "../core/id.ts";
import {taskOrder,validTask} from "../core/topic-task.ts";
import {walkTopics} from "../core/topic-tree.ts";
import type {EditorSession} from "../session/editor.ts";
import {deleteTopic,getMap,planTopicAddition,reorderTopic,setTopicCompletion,withTopicInput} from "./mindmap.ts";
import {completedTopicIds,withTopicCompletion} from "./mindmap-completion.ts";
import {durationDays,scheduleStatus,withSchedule,type TopicDates} from "./mindmap-schedule.ts";
import {MAX_TOPIC_LENGTH} from "./plain-text.ts";
import {withTask} from "./topic-task.ts";

export type GanttSource=MindMap|GanttObject;
export type ScheduleTask=Pick<Topic,"id"|"text"|"date"|"endDate"|"completed"|"childIds"|"task">;
export type GanttRow={
  topic:ScheduleTask;depth:number;parentId:Id|null;number:number;branch:number;
  start?:string;finish?:string;summary:boolean;progress:number;leaves:number;done:number;
  status:string;conflicts:Id[];waiting:Id[];
};
export type GanttPlan=ReturnType<typeof ganttPlan>;

/** A parent without its own dates shows the extent of its dated descendants.
 * Derived spans never act as explicit constraints and never enter the document. */
function scheduleSource(map:GanttSource){
  if(map.kind==="gantt")return chartOutline(map);
  const tree=[...walkTopics(map)],completed=completedTopicIds(map);
  const root=map.topics[map.rootId],includeRoot=!!(root.date||root.task||tree.some(({topic})=>topic.task?.predecessors?.includes(map.rootId)));
  return {tree,completed,rootId:map.rootId,topics:map.topics,title:root.text,includeRoot};
}

export function ganttPlan<T extends GanttSource>(map:T,today:string){
  const {tree,topics,completed,rootId,title,includeRoot}=scheduleSource(map),byId=new Map<Id,GanttRow>();
  let first="",last="",total=0,done=0,sum=0,overdue=0,conflicts=0,branch=0;
  const rows:GanttRow[]=[];
  for(const {topic,parentId,depth,position} of tree){
    if(!depth&&!includeRoot)continue;
    if(depth===1)branch=map.kind==="mindmap"?map.branchColors?.[position]??position:position;
    const {date,endDate,id}=topic,finish=endDate??date,complete=completed.has(id);
    const work=map.kind==="mindmap"?map.topics[id].work:undefined;
    const task=work?{owner:work.owner,progress:work.progress,...topic.task}:topic.task;
    const status=scheduleStatus(topic,complete,today),progress=complete?100:task?.progress??0;
    if(date&&(!first||date<first))first=date;
    if(finish&&finish>last)last=finish;
    if(status==="已逾期")overdue++;
    if(!topic.childIds.length){total++;if(complete)done++;sum+=progress;}
    const row:GanttRow={topic:work?{...topic,task}:topic,depth:includeRoot?depth:depth-1,parentId,number:rows.length+1,branch,
      start:date,finish,summary:false,progress,leaves:topic.childIds.length?0:1,done:complete?1:0,status,conflicts:[],waiting:[]};
    for(const previous of task?.predecessors??[]){
      const before=topics[previous],end=before.endDate??before.date;
      if(!end||!date)row.waiting.push(previous);
      else if(end>=date)row.conflicts.push(previous);
    }
    if(row.conflicts.length)conflicts++;
    rows.push(row);byId.set(id,row);
  }
  // Keep the unrounded leaf sums and complete subtree extents even across manually dated parents.
  const totals=new Map<Id,{sum:number;start?:string;finish?:string}>();
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i],{topic}=row;
    let {start,finish}=row,value=row.progress;
    if(topic.childIds.length){
      value=0;row.done=0;
      for(const id of topic.childIds){
        const child=byId.get(id)!,group=totals.get(id)!;
        row.leaves+=child.leaves;row.done+=child.done;value+=group.sum;
        if(group.start&&(!start||group.start<start))start=group.start;
        if(group.finish&&(!finish||finish<group.finish))finish=group.finish;
      }
      row.progress=percent(value,row.leaves);
      if(!topic.date&&start){
        row.start=start;row.finish=finish;row.summary=true;row.status="汇总";
      }
    }
    totals.set(topic.id,{sum:value,start,finish});
  }
  return {map,rootId,topics,title,rows,byId,first,last,progress:percent(sum,total),total,done,overdue,conflicts,today};
}
function percent(sum:number,count:number){
  return count===0?0:sum===count*100?100:Math.min(99,Math.round(sum/count));
}

export const ganttFilters=["全部任务","未完成","已完成","进行中","已逾期","未排期","里程碑","依赖冲突","待补日期"] as const;
export type GanttFilter=typeof ganttFilters[number];

export function visibleGanttRows(plan:GanttPlan,folded:ReadonlySet<Id>,query:string,filter:GanttFilter){
  const term=query.trim().toLowerCase(),filtering=!!term||filter!=="全部任务";
  if(filtering){
    const keep=new Set<Id>();
    for(let i=plan.rows.length-1;i>=0;i--){
      const row=plan.rows[i],{topic,parentId,status}=row;
      if(!keep.has(topic.id)){
        if(term&&![topic.text,topic.task?.owner,topic.date,topic.endDate].some(text=>text?.toLowerCase().includes(term)))continue;
        if(!(filter==="全部任务"||filter==="未完成"&&row.progress<100||filter==="依赖冲突"&&row.conflicts.length||
          filter==="待补日期"&&row.waiting.length||filter==="里程碑"&&topic.date&&!topic.endDate||
          filter==="已完成"&&row.progress===100||filter===status))continue;
        keep.add(topic.id);
      }
      if(parentId)keep.add(parentId);
    }
    return plan.rows.filter(row=>keep.has(row.topic.id));
  }
  let hiddenDepth=Infinity;
  return plan.rows.filter(({depth,topic})=>{
    if(depth>hiddenDepth)return false;
    hiddenDepth=folded.has(topic.id)?depth:Infinity;
    return true;
  });
}

export type DragMode="move"|"start"|"finish";
export function dragDates({date,endDate}:TopicDates,mode:DragMode,days:number):TopicDates|undefined{
  if(!date||!Number.isInteger(days)||mode!=="move"&&!endDate)return;
  const next=mode==="finish"?date:offsetCalendarDate(date,days);
  const end=mode==="start"?endDate:endDate&&offsetCalendarDate(endDate,days);
  if(!next||endDate&&!end)return;
  if(end&&next>end)return mode==="start"?{date:end,endDate:end}:{date:next,endDate:next};
  return {date:next,endDate:end};
}

/** One forward pass. Never pull a task earlier, invent missing dates or move completed work. */
export function resolveDependencies(map:GanttSource){
  const changes=new Map<Id,TopicDates>(),{completed,topics}=scheduleSource(map);
  for(const id of taskOrder(topics)!){
    const topic=topics[id];
    if(!topic.date||completed.has(id))continue;
    let last="";
    for(const previous of topic.task?.predecessors??[]){
      const before=changes.get(previous)??topics[previous],finish=before.endDate??before.date;
      if(finish&&finish>last)last=finish;
    }
    if(last<topic.date)continue;
    const dates=dragDates(topic,"move",calendarDay(last)!+1-calendarDay(topic.date)!);
    if(!dates)throw new Error("顺延超出日期范围，未修改任务。");
    changes.set(id,dates);
  }
  return changes;
}

export type TaskInput=TopicDates&{text:string;owner:string;progress:number;predecessors:readonly Id[]};
export type GanttAction={kind:"save";id:Id;input:TaskInput;add?:boolean}|
  {kind:"dates";id:Id;dates:TopicDates}|{kind:"complete";id:Id;complete:boolean}|
  {kind:"delete";id:Id}|{kind:"reorder";id:Id;delta:1|-1}|{kind:"resolve"};

export function editTask(map:MindMap,id:Id,input:TaskInput){
  const {text,owner,progress,predecessors,date,endDate}=input;
  if(!text.trim()||text.length>MAX_TOPIC_LENGTH)throw new Error("请填写任务名称，并检查长度。");
  if(!validDateRange(date,endDate))throw new Error("请检查开始和结束日期。");
  const leaf=!map.topics[id].childIds.length;
  if(!Number.isInteger(progress)||progress<0||progress>100)throw new Error("进度应为 0 到 100 的整数。");
  let next=withTopicInput(withSchedule(map,new Map([[id,{date,endDate}]]))!,id,text,false);
  if(leaf&&!!next.topics[id].completed!==(progress===100))next=withTopicCompletion(next,next.topics[id],progress===100);
  const before=next.topics[id];
  let topic=withTask(before,{owner:owner.trim(),predecessors,progress:leaf?progress===100?undefined:progress:before.task?.progress});
  if(before.work){
    const {owner:oldOwner,progress:oldProgress,...work}=before.work;
    const pct=leaf?progress:oldProgress;
    topic={...topic,work:{...work,...(owner.trim()?{owner:owner.trim()}:{}),
      ...(pct&&pct<100?{progress:pct,stage:work.stage==="blocked"?"blocked" as const:"active" as const}:{})}};
  }
  if(topic===before)return next;
  if(topic.task&&!validTask(topic.task))throw new Error("请检查负责人和前置任务。");
  const topics={...next.topics,[id]:topic};
  if(!taskOrder(topics))throw new Error("前置任务不存在或形成循环依赖，请重新选择。");
  return {...next,topics};
}

export function commitChart(editor:EditorSession,chart:GanttObject,generation:symbol,action:ChartAction){
  if(editor.busy||editor.generation!==generation||editor.doc.objects[chart.id]!==chart||editor.isLocked(chart.id)||
    editor.isHidden(chart.id)||editor.groupAt(chart.id))throw new Error("甘特图已更改或当前不可编辑。");
  const plan=ganttPlan(chart,localToday());
  const next=changeChart(chart,action,plan,action.kind==="resolve"?resolveDependencies(chart):undefined);
  const label=action.kind==="resolve"?"按依赖顺延":action.kind==="delete"?"删除甘特图任务":
    action.kind==="save"&&action.add?"新增甘特图任务":"编辑甘特图";
  if(next!==chart&&!editor.commitEdit({label,patches:[{op:"putObject",value:next}]},generation,[chart.id]))
    throw new Error("当前无法编辑甘特图。");
  if(action.kind==="save"&&action.add)return next.tasks.find(t=>!plan.byId.has(t.id))!.id;
  return action.kind==="title"||action.kind==="resolve"?"":action.kind==="delete"?plan.byId.get(action.id)?.parentId??"":action.id;
}

/** All commands use the map snapshot that the user saw, including after pointer capture. */
export function commitGantt(editor:EditorSession,map:MindMap,generation:symbol,action:GanttAction):Id{
  const stale="画板已更新或当前不可编辑，请重新打开甘特图。";
  if(editor.busy||editor.generation!==generation||getMap(editor,map.id)!==map||editor.isLocked(map.id)||
    editor.isHidden(map.id)||editor.groupAt(map.id))throw new Error(stale);
  let id=action.kind==="resolve"?map.rootId:action.id;
  if(!Object.hasOwn(map.topics,id))throw new Error(stale);
  const ref={mapId:map.id,topicId:id};
  let next:MindMap|undefined,label:string;
  switch(action.kind){
    case "complete":
      if(!setTopicCompletion(editor,ref,action.complete))throw new Error(stale);
      return id;
    case "delete":{
      const parent=deleteTopic(editor,ref);
      if(!parent)throw new Error("无法删除此任务，请检查关联对象是否锁定。");
      return parent;
    }
    case "reorder":
      if(!reorderTopic(editor,ref,action.delta))throw new Error("无法继续移动此任务。");
      return id;
    case "dates":
      next=withSchedule(map,new Map([[id,action.dates]]));label="调整甘特图日期";break;
    case "resolve":
      next=withSchedule(map,resolveDependencies(map));label="按前置任务顺延";break;
    case "save":{
      let base=map;
      if(action.add){
        const parent=id;
        do{id=allocateId("topic");}while(Object.hasOwn(map.topics,id));
        base=planTopicAddition(map,parent,"child",id)!.map;
      }
      next=editTask(base,id,action.input);
      label=action.add?"新增甘特图任务":"修改甘特图任务";break;
    }
  }
  if(!next||next!==map&&!editor.commitEdit({label,patches:[{op:"putObject",value:next}]},generation,[map.id]))throw new Error(stale);
  return id;
}

export function taskDuration(row:GanttRow){
  return row.summary?durationDays({date:row.start,endDate:row.finish}):durationDays(row.topic);
}
