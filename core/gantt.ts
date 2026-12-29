import type {Box} from "./geometry.ts";
import {isId} from "./id.ts";
import {validDateRange} from "./calendar-date.ts";
import {taskOrder,validTask,type DependencyNode} from "./topic-task.ts";

/** IDs are local to a single chart. The array follows the visible outline order. */
export type GanttTask=Readonly<{
  id:string;text:string;parentId?:string;date?:string;endDate?:string;
  owner?:string;progress?:number;predecessors?:readonly string[];
}>;
export type GanttObject=Box&Readonly<{
  kind:"gantt";id:string;title:string;tasks:readonly GanttTask[];
  /** Calendar columns retained when rescheduling a boundary task inside the grid. */
  range?:readonly [string,string];
}>;
export const GANTT_LIMIT=5000,GANTT_TITLE_LIMIT=160,GANTT_TEXT_LIMIT=2000;
const fields=new Set(["id","text","parentId","date","endDate","owner","progress","predecessors"]);
export function validGanttRange(value:unknown){
  return Array.isArray(value)&&value.length===2&&typeof value[0]==="string"&&typeof value[1]==="string"&&validDateRange(value[0],value[1]);
}
export function validGanttTitle(title:unknown):title is string{
  return typeof title==="string"&&!!title.trim()&&title.length<=GANTT_TITLE_LIMIT&&!/[\r\n\t]/u.test(title);
}
function validTaskFields(task:Record<string,unknown>,nodes:Record<string,DependencyNode>){
  const {id,text,date,endDate,progress,owner,predecessors}=task;
  if(!isId(id)||Object.hasOwn(nodes,id)||typeof text!=="string"||!text.trim()||text.length>GANTT_TEXT_LIMIT||
    !validDateRange(date,endDate)||"date" in task&&!date||"endDate" in task&&!endDate||
    "progress" in task&&(typeof progress!=="number"||!Number.isInteger(progress)||progress<0||progress>100)||
    "owner" in task&&!validTask({owner})||"predecessors" in task&&!validTask({predecessors}))return false;
  return true;
}
export function validGanttTasks(value:unknown):value is GanttObject["tasks"]{
  if(!Array.isArray(value)||value.length>GANTT_LIMIT)return false;
  const nodes:Record<string,DependencyNode>=Object.create(null),parents:string[]=[];
  for(const task of value){
    if(!task||typeof task!=="object"||Array.isArray(task)||Object.keys(task).some(key=>!fields.has(key)))return false;
    if(!validTaskFields(task,nodes))return false;
    const {id,parentId,predecessors}=task;
    if("parentId" in task){
      if(!isId(parentId))return false;
      while(parents.length&&parents.at(-1)!==parentId)parents.pop();
      if(!parents.length)return false;
    }else parents.length=0;
    parents.push(id);
    nodes[id]={id,task:{predecessors}};
  }
  return !!taskOrder(nodes);
}
