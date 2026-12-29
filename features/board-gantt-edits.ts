import type {BoardObject,MindMap,Id} from "../core/document.ts";
import type {Reference} from "../core/interactions.ts";
import {validGanttTitle,type GanttObject} from "../core/gantt.ts";
import {boxBounds} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";
import type {Patch} from "../core/history.ts";
import {validDateRange} from "../core/calendar-date.ts";
import type {EditorSession} from "../session/editor.ts";
import {boardSource,canEditChart,projectTasks} from "./board-gantt.ts";
import {newComponent} from "./components.ts";
import {setPredecessor,updateTask} from "./task-fields.ts";
import {withTopicCompletion} from "./mindmap-completion.ts";
import type {TaskInput} from "./gantt.ts";
import {taskOrder,validTask} from "../core/topic-task.ts";
import {MAX_TOPIC_LENGTH} from "./plain-text.ts";
import {boardSchedule,scheduleRows,taskKey} from "./task-view.ts";
import {dropPlan,parentIndex,planTopicAddition,planTopicDeletion,topSide,withTopicInput} from "./mindmap.ts";
import {removedTopicEndpointPatches} from "./flow-ports.ts";
import {selectionRemovalPatches} from "./flow.ts";
import {heightWithRows,type ChartAction} from "./gantt-chart.ts";
import {withTask} from "./topic-task.ts";
import {withSchedule,type TopicDates} from "./mindmap-schedule.ts";

const stale="任务已更新、锁定或不在当前编辑范围内。";
const put=(value:BoardObject):Patch=>({op:"putObject",value});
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

/** Convert a temporary chart preview into changes to the original records. */
export function boardDatePatches(e:EditorSession,chart:GanttObject,dates:ReadonlyMap<string,TopicDates>):Patch[]{
  const source=boardSource(chart)!,groups=new Map<string,Map<string,TopicDates>>();
  for(const [id,range] of dates){
    if(!canEditChart(e,chart,id))throw new Error(stale);
    const ref=source.refs.get(id)!;
    let changes=groups.get(ref.id);
    if(!changes)groups.set(ref.id,changes=new Map());
    changes.set(ref.topicId??"",range);
  }
  const patches:Patch[]=[];
  for(const [key,changes] of groups){
    const item=source.doc.objects[key];
    if(item.kind==="mindmap"){
      const next=withSchedule(item,changes);
      if(!next)throw new Error(stale);
      if(next!==item)patches.push(put(next));
    }else if(item.interaction?.task){
      const {date,endDate}=changes.get("")!,current=item.interaction.task;
      if(current.date===date&&current.endDate===endDate)continue;
      const task=updateTask(current,{date:date??"",endDate:endDate??""});
      patches.push(put({...item,interaction:{...item.interaction,task}}));
    }else throw new Error(stale);
  }
  return patches;
}

export function commitBoardChart(e:EditorSession,chart:GanttObject,generation:symbol,action:ChartAction,
    shifts?:ReadonlyMap<string,TopicDates>){
  const source=boardSource(chart)!,{view,refs,point,doc}=source;
  const id="id" in action?action.id:"",ref=refs.get(id);
  if(e.busy||e.generation!==generation||!canEditChart(e,chart,id))throw new Error(stale);
  const commit=(patches:Patch[],label:string,result=id)=>{
    if(view&&(action.kind==="delete"||action.kind==="save"&&action.add)){
      let count=chart.tasks.length+1;
      if(action.kind==="delete"){
        const removing=new Set([id]);
        for(const row of chart.tasks)if(row.parentId&&removing.has(row.parentId))removing.add(row.id);
        count=chart.tasks.length-removing.size;
      }
      const height=heightWithRows(chart,count);
      const index=patches.findIndex(p=>p.op==="putObject"&&p.value.id===view.id),edited=patches[index];
      if(edited?.op==="putObject"&&edited.value.kind==="shape")patches[index]=put({...edited.value,height});
      else patches.push(put({...view,height}));
    }
    if(patches.length&&!e.commitEdit({label,patches},generation,view?[view.id]:undefined))throw new Error(stale);
    return result;
  };
  if(action.kind==="title"){
    const label=action.text.trim();
    if(!view||!validGanttTitle(label))throw new Error("请填写项目标题。");
    return commit(view.label===label?[]:[put({...view,label})],"修改甘特图标题");
  }
  if(action.kind==="resolve"||action.kind==="dates")
    return commit(boardDatePatches(e,chart,action.kind==="resolve"?shifts!:new Map([[id,action.dates]])),
      action.kind==="resolve"?"按依赖顺延":"调整甘特图排期");
  const get=(key:string)=>doc.objects[key],item=ref&&get(ref.id);
  if(action.kind==="complete")return setCompletion(action.complete);
  if(action.kind==="delete"||action.kind==="reorder")return changeStructure(action);

  const {input,add}=action;
  if(!input.text.trim()||!validDateRange(input.date,input.endDate))throw new Error("请检查任务名称与起止日期。");
  const changes=new Map<string,BoardObject>();
  const read=(key:string)=>changes.get(key)??get(key);
  const target=add?addTask():ref;
  if(!target)throw new Error(stale);
  const previous=add?undefined:chart.tasks.find(row=>row.id===id);
  updateDetails(target);
  if((previous?.predecessors??[]).join(" ")!==input.predecessors.join(" "))changeDependencies(target);
  return commit(Array.from(changes.values(),put),add?"新增甘特图任务":"编辑甘特图任务",taskKey(target));

  function setCompletion(complete:boolean){
    if(!ref||!item)throw new Error(stale);
    if(item.kind==="mindmap"&&ref.topicId){
      const next=withTopicCompletion(item,item.topics[ref.topicId],complete);
      return commit(item===next?[]:[put(next)],"更新任务完成状态");
    }
    if(!item.interaction?.task)throw new Error(stale);
    const task=updateTask(item.interaction.task,{completed:String(complete)});
    return commit([put({...item,interaction:{...item.interaction,task}})],"更新任务完成状态");
  }

  function updateDetails(target:Reference){
    const object=read(target.id);
    if(object.kind==="mindmap"&&target.topicId){
      const current=object.topics[target.topicId];
      const next=editTask(object,target.topicId,{...input,predecessors:current.task?.predecessors??[]});
      if(next!==object)changes.set(object.id,next);
    }else if(object.kind==="shape"&&object.interaction?.task){
      const task=updateTask(object.interaction.task,{date:input.date??"",endDate:input.endDate??"",owner:input.owner.trim(),
        ...(input.progress!==previous?.progress?{progress:String(input.progress)}:{})});
      if(object.label!==input.text||JSON.stringify(task)!==JSON.stringify(object.interaction.task))
        changes.set(object.id,{...object,label:input.text,interaction:{...object.interaction,task}});
    }else throw new Error(stale);
  }

  function changeStructure(action:Extract<ChartAction,{kind:"delete"|"reorder"}>){
    if(!item||!ref)throw new Error(stale);
    if(item.kind==="mindmap"&&ref.topicId){
      const key=ref.topicId;
      if(action.kind==="delete"){
        const next=planTopicDeletion(item,key);
        if(!next)throw new Error("不能在甘特图中删除中心主题。");
        return commit([put(next.map),...removedTopicEndpointPatches(doc,next.map,e.deleteConnectedLines)],"删除脑图分支",taskKey({id:ref.id,topicId:next.parentId}));
      }
      const parent=item.topics[parentIndex(item).get(key)??""];
      const target=parent?.childIds[parent.childIds.indexOf(key)+action.delta];
      const next=target&&dropPlan(item,key,{target,place:action.delta<0?"before":"after",side:topSide(item,key)});
      if(!next)throw new Error("无法继续移动此任务。");
      return commit([put(next)],"调整子任务顺序");
    }
    if(action.kind==="reorder")throw new Error("全板顶层任务按画板顺序排列。");
    if(item.kind!=="shape"||!item.interaction?.task)throw new Error(stale);
    return commit(selectionRemovalPatches(doc,[item.id],e.deleteConnectedLines),"删除独立任务","");
  }

  function addTask():Reference{
    let target:Reference;
    if(id){
      if(item?.kind!=="mindmap"||!ref?.topicId)throw new Error("请选择一个脑图主题作为父任务。");
      const topicId=allocateId("topic"),next=planTopicAddition(item,ref.topicId,"child",topicId);
      if(!next)throw new Error("无法在这里添加子任务。");
      target={id:item.id,topicId};changes.set(item.id,next.map);
    }else{
      const base=newComponent("task",allocateId("task"),point),bounds=view&&boxBounds(view);
      const at={x:Math.round(bounds?bounds.max.x+16:point.x-base.width/2),y:Math.round(bounds?.min.y??point.y-base.height/2)};
      const occupied=new Set(doc.order.flatMap(key=>{
        const other=get(key);
        return other?.kind==="shape"&&other.interaction?.task&&other.at.x===at.x?[other.at.y]:[];
      }));
      while(occupied.has(at.y))at.y+=base.height+10;
      target={id:base.id};changes.set(base.id,{...base,at,interaction:{...base.interaction,task:{}}});
    }
    // A pinned topic can exclude descendants. Include just the new task in
    // that case, leaving all other scope choices untouched.
    if(view&&!boardSchedule(view.interaction)){
      const c=view.interaction,key=taskKey(target);
      const included=id&&scheduleRows(read,doc.order,c,Infinity,source.hidden).some(row=>taskKey(row.ref)===key);
      if(!included){
        const aliases={...c.aliases};
        if(Object.keys(aliases).length>=32)throw new Error("任务范围已满，请先调整任务范围。");
        let n=1;while(aliases["task"+n])n++;
        aliases["task"+n]=target;
        changes.set(view.id,{...view,interaction:{...c,aliases}});
      }
    }
    return target;
  }

  // Local topic dependencies allow multiple predecessors. Board records can
  // additionally refer to one task on another object, including a saved gap.
  function changeDependencies(target:Reference){
    const record=read(target.id)!;
    const node=record.kind==="mindmap"&&target.topicId?record.topics[target.topicId]:undefined;
    const work=node?.work??record.interaction?.task;
    const local=(node?.task?.predecessors??[]).filter(key=>!refs.has(taskKey({id:target.id,topicId:key})));
    let after=work?.after&&!refs.has(taskKey(work.after))?work.after:undefined;
    for(const key of input.predecessors){
      const dep=refs.get(key);
      if(!dep||key===taskKey(target))throw new Error("请检查前置任务。");
      if(node&&dep.id===target.id&&dep.topicId&&key!==(work?.after&&taskKey(work.after)))local.push(dep.topicId);
      else if(after)throw new Error("跨对象前置任务最多一项。");
      else after=dep;
    }
    if(record.kind==="mindmap"&&node){
      changes.set(record.id,{...record,topics:{...record.topics,[node.id]:withTask(node,{...node.task,predecessors:local})}});
    }
    if(after!==work?.after)changes.set(target.id,setPredecessor(read,target,after,
      after&&work?.after&&taskKey(after)===taskKey(work.after)?work.gap:0));
    const {tasks}=projectTasks(read,add&&!target.topicId?[...doc.order,target.id]:doc.order,undefined);
    const graph=Object.fromEntries(tasks.map(t=>[t.id,{id:t.id,task:{predecessors:t.predecessors}}]));
    if(!taskOrder(graph))throw new Error("前置任务形成循环。");
  }
}
