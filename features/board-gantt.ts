import {isGantt,type GanttObject as BoardView,type BoardDocument,type BoardObject} from "../core/document.ts";
import type {GanttObject,GanttTask} from "../core/gantt.ts";
import type {Point} from "../core/geometry.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import type {EditorSession} from "../session/editor.ts";
import {controlLabel,enabled,readField,type Lookup} from "./interaction-values.ts";
import {scheduleRows,taskKey} from "./task-view.ts";
import {initialGanttBox} from "./gantt-chart.ts";

export type ChartObject=BoardView|GanttObject;
export function isChart<T extends BoardObject>(item?:T):item is T&ChartObject{return item?.kind==="gantt"||isGantt(item);}

// Board views persist references only. The renderer and both editors consume the
// same immutable row model as a project chart, with source identities kept off disk.
type BoardSource={doc:BoardDocument;hidden:ReadonlySet<string>;view?:BoardView;control?:Interaction;point:Point;
  refs:Map<string,Reference>;branches:Set<string>;gaps:Map<string,{after:string;days:number}>};
const sources=new WeakMap<GanttObject,BoardSource>();
const snapshots=new WeakMap<BoardView,GanttObject>();
export const boardSource=(chart:GanttObject)=>sources.get(chart);
export function projectTasks(get:Lookup,order:readonly string[],hidden:ReadonlySet<string>|undefined,control?:Interaction){
  const rows=scheduleRows(get,order,control,Infinity,hidden);
  const refs=new Map(rows.map(r=>[taskKey(r.ref),r.ref])),parents:string[]=[],branches=new Set<string>();
  const gaps=new Map<string,{after:string;days:number}>();
  const tasks:GanttTask[]=rows.map(row=>{
    const {ref,name,depth,date,endDate}=row,id=taskKey(ref),parentId=parents[depth-1];
    parents[depth]=id;
    if(row.branch)branches.add(id);
    const item=get(ref.id),topic=ref.topicId&&item?.kind==="mindmap"?item.topics[ref.topicId]:undefined;
    const work=topic?.work??item?.interaction?.task;
    const deps=new Set<string>();
    for(const key of topic?.task?.predecessors??[]){
      const other=taskKey({id:ref.id,topicId:key});
      if(refs.has(other))deps.add(other);
    }
    if(work?.after&&!work.after.lost&&refs.has(taskKey(work.after))){
      const after=taskKey(work.after);deps.add(after);
      if(work.gap)gaps.set(id,{after,days:work.gap});
    }
    return {id,text:name,parentId,date,endDate,owner:readField(get,ref,"owner")||undefined,
      progress:Number(readField(get,ref,"progress")||0),predecessors:deps.size?[...deps]:undefined};
  });
  return {tasks,refs,branches,gaps};
}

export function projectBoardChart(doc:BoardDocument,hidden:ReadonlySet<string>,view?:BoardView,
    control:Interaction|undefined=view?.interaction,point:Point=view?.at??{x:0,y:0},preview?:Lookup):GanttObject{
  const cached=view&&!preview?snapshots.get(view):undefined;
  const prev=cached&&sources.get(cached);
  if(cached&&prev?.doc===doc&&prev.hidden===hidden)return cached;
  const get:Lookup=preview??(id=>doc.objects[id]);
  const {tasks,...links}=projectTasks(get,doc.order,hidden,control);
  const title=view?controlLabel(view.id,view.label,view.interaction,get)||"全板任务":"全板任务";
  const chart:GanttObject={kind:"gantt",id:view?.id??"",at:point,title,tasks,
    rotation:view?.rotation??0,width:view?.width??initialGanttBox.width,height:view?.height??initialGanttBox.height};
  sources.set(chart,{doc,hidden,view,control,point,...links});
  if(view&&!preview)snapshots.set(view,chart);
  return chart;
}

export function chartFor(e:EditorSession,item:ChartObject){
  return item.kind==="gantt"?item:projectBoardChart(e.doc,e.hiddenIds,item);
}
export function currentChart(e:EditorSession,chart:GanttObject){
  const source=boardSource(chart);
  return source?source.doc===e.doc&&source.hidden===e.hiddenIds&&(!source.view||source.view===e.doc.objects[chart.id]):
    e.doc.objects[chart.id]===chart;
}
export function canEditChart(e:EditorSession,chart:GanttObject,id?:string){
  if(!currentChart(e,chart))return false;
  const available=(key:string)=>!e.isLocked(key)&&!e.isHidden(key)&&e.isInEditingScope(key)&&!e.groupAt(key);
  if(chart.id&&!available(chart.id))return false;
  const source=boardSource(chart);
  if(!source)return true;
  const {control:c,view,refs}=source;
  if(view&&c&&(c.disabled||c.settings?.readOnly||c.settings?.feedback==="loading"||!enabled(key=>e.doc.objects[key],view.id,c)))return false;
  if(!id)return true;
  const ref=refs.get(id);
  if(!ref||!available(ref.id))return false;
  if(ref.topicId)return true;
  const task=e.doc.objects[ref.id].interaction;
  return !!task?.task&&!task.disabled&&!task.settings?.readOnly&&task.settings?.feedback!=="loading"&&
    enabled(key=>e.doc.objects[key],ref.id,task);
}
