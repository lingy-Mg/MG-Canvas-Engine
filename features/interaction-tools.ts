import {allocateId} from "../core/id.ts";
import type {BoardObject,Connector,MindMap} from "../core/document.ts";
import {interactionKinds,fields,validInteraction} from "../core/interactions.ts";
import type {Field,Interaction,Reference} from "../core/interactions.ts";
import {bindCell} from "../core/binding-keys.ts";
import {shapePreset,withFlowNodeLabel} from "./flow.ts";
import {createBoardGantt} from "./gantt-chart.ts";
import {members} from "./interaction-table.ts";
import type {Handle,ScriptArgs} from "./interaction-table.ts";
import {readField} from "./interaction-values.ts";
import type {Lookup} from "./interaction-values.ts";
import {scheduleRows,reschedule} from "./mindmap-schedule.ts";
import {previewDependencies} from "./task-dependencies.ts";
import {columnOptions} from "./interaction-edits.ts";
import type {Write} from "./interaction-edits.ts";
import {referenceKey} from "./interaction-dependencies.ts";
import {validInkGeometry} from "./ink.ts";

type Touch=(cells:number,fields?:number)=>void;
export function flag(a:ScriptArgs,i:number,fallback=false){
  if(a.size<=i)return fallback;
  const v=a.value(i);
  if(typeof v!=="boolean")throw new Error("需要布尔参数");
  return v;
}
function acceptsField(kind:Interaction["kind"],field:Field){
  if(kind==="checkbox"||kind==="switch"||kind==="button")return field==="completed"||field==="value";
  if(kind==="range"||kind==="number")return ["progress","duration","text","value"].includes(field);
  if(kind==="date")return ["date","endDate","text","value"].includes(field);
  if(kind==="dates"||kind==="gantt")return field==="date";
  return true;
}
function defaultField(kind:Interaction["kind"],target:Reference|undefined):Field{
  if(kind==="gantt")return "date";
  if(!target&&kind!=="task")return "value";
  if(["checkbox","switch","button","task"].includes(kind))return "completed";
  if(kind==="progress"||kind==="range")return "progress";
  return kind==="date"||kind==="dates"?"date":"text";
}

export function newControl(get:Lookup,a:ScriptArgs,task:boolean):BoardObject{
  const offset=task?0:1,kind=task?"task":interactionKinds.find(k=>k===a.str(0));
  const at={x:a.coord(1+offset),y:a.coord(2+offset)};
  const target=a.size>4?a.handle(4).ref:undefined;
  if(kind==="variable")throw new Error('新建单行输入请使用 control.create("text", 名称, x, y)');
  if(!kind||kind==="hotspot"||kind==="form")throw new Error("请选择可独立创建的控件类型");
  const field=a.size>5?fields.find(k=>k===a.str(5)):defaultField(kind,target);
  if(!field||!acceptsField(kind,field)||target&&readField(get,target,field)===undefined)throw new Error("目标字段不可用");
  if(!target&&["button","progress","dates"].includes(kind)||kind==="task"&&target)throw new Error("请检查控件类型和绑定目标");
  if(kind==="gantt"){
    const chart=createBoardGantt(at);
    return {...chart,label:a.str(offset),interaction:{...chart.interaction,...(target?{target,field}:{})}};
  }
  const options=a.size>6?a.str(6).split("|").map(s=>s.trim()):undefined;
  if(["radio","multi","select"].includes(kind)&&!options?.length)throw new Error("下拉与选择控件需要选项，用 | 分隔");
  const interaction:Interaction={kind,version:1,field,...(options?{options}:{}),...(target?{target}:kind==="checkbox"||kind==="switch"?{value:"false"}:{}),
    ...(kind==="task"?{task:{}}:{}),...(kind==="button"?{command:"toggle" as const}:{})};
  if(!validInteraction(interaction))throw new Error("控件设置无效");
  return {...withFlowNodeLabel(shapePreset("process",at),a.str(offset)),at,width:176,height:52,interaction};
}
export function bindControl(item:BoardObject,target:Reference,key:string,get:Lookup):BoardObject{
  const c=item.interaction;
  if(!c||c.script||c.effects?.length||c.links||c.task||["form","hotspot"].includes(c.kind))
    throw new Error("请选择没有附加动作的基础控件");
  const field=fields.find(f=>f===key);
  if(!field||readField(get,target,field)===undefined||!acceptsField(c.kind,field))throw new Error("该目标不支持控件字段");
  return {...item,interaction:{...c,target,field}};
}
export function withOptions(item:BoardObject,handle:Handle,get:Lookup,touch:Touch,live=false):BoardObject{
  const c=item.interaction,t=get(handle.ref.id);
  if(!c||!["multi","select","radio"].includes(c.kind)||t?.kind!=="table")throw new Error("请选择下拉框或选择组和普通表格");
  if(live&&(c.script||c.trigger))throw new Error("动态选项请选择没有脚本的选择控件");
  const {rows,cols}=members(t,handle);
  touch(live?t.cells.length-rows[0]:rows.length*cols.length,1);
  const values=new Set<string>();
  for(const r of rows)for(const col of cols){
    const v=t.cells[r][col].text.trim();
    if(v)values.add(v);
    if(values.size>256)throw new Error("选项超过 256 个");
  }
  const {labels,match,...settings}=c.settings??{};
  const options=live?columnOptions(get,handle.ref,c.kind==="multi"):[...values];
  const aliases={...c.aliases};
  if(live)aliases.optionsFrom=handle.ref;
  else delete aliases.optionsFrom;
  const interaction={...c,version:live?2 as const:c.version,aliases,options,settings};
  const current=c.target?readField(get,c.target,c.field??"text"):c.value;
  if(current&&(c.kind==="multi"?current.split("、"):[current]).some(v=>!options.includes(v)))throw new Error("当前选项不在新区块中");
  if(!options.length||!validInteraction(interaction))throw new Error("请检查选项长度和数量");
  return {...item,interaction};
}
export function fromCoordinates(t:BoardObject,h:Handle,a:ScriptArgs,ink:boolean,touch:Touch):BoardObject{
  if(t.kind!=="table")throw new Error("请选择坐标区块");
  const {rows,cols}=members(t,h);
  if(cols.length<2||cols.length>(ink?3:2))throw new Error("路径需要 X、Y 两列，笔迹可加压力列");
  touch(rows.length*cols.length);
  const points=rows.map(row=>cols.map(col=>{
    const v=t.cells[row][col].text.trim();
    if(!v||!Number.isFinite(Number(v)))throw new Error("第 "+(row+1)+" 行不是有效坐标");
    return Number(v);
  }));
  const at={x:Math.round(points[0][0]),y:Math.round(points[0][1])};
  if(ink){
    const stroke={kind:"ink" as const,id:allocateId("ink"),at,brushVersion:1 as const,
      baseWidth:a.size>1?a.coord(1):3,color:a.size>2?a.str(2):"#334155",
      samples:points.map(([x,y,p])=>[Math.round(x)-at.x,Math.round(y)-at.y,p??.5] as const)};
    if(!validInkGeometry(stroke))throw new Error("检查坐标、画笔和 0 到 1 的压力值");
    return stroke;
  }
  const closed=flag(a,1);
  if(points.length<(closed?3:2))throw new Error("路径至少需要两个点，闭合至少三个点");
  return {kind:"path",id:allocateId("path"),at,closed,stroke:"#5c77a4",strokeWidth:2,
    vertices:points.map(([x,y])=>({x:Math.round(x)-at.x,y:Math.round(y)-at.y}))};
}
export function schedule(map:MindMap,root:string,get:Lookup,a:ScriptArgs,resolve:boolean):Write[]{
  const rows=scheduleRows(map,root);
  if(rows.length>10000)throw new Error("请缩小排期范围");
  const ref=(topicId:string)=>({id:map.id,topicId});
  if(resolve){
    const preview=previewDependencies(get,rows.map(r=>ref(r.topic.id)));
    if(preview.missing||preview.unscheduled)throw new Error("分支缺少前置任务或日期");
    return preview.writes;
  }
  const selected=new Set(rows.filter(r=>!r.topic.childIds.length).map(r=>r.topic.id));
  if(!selected.size)throw new Error("该分支没有末级任务");
  const changes=reschedule(rows,new Map(),selected,{kind:"chain",start:a.str(1),days:a.size>2?a.num(2):0,weekdayStart:flag(a,3)});
  if(!changes)throw new Error("日期或间隔无效");
  const writes:Write[]=[];
  for(const [id,dates] of changes)for(const field of ["date","endDate"] as const){
    const target=ref(id),value=dates[field]??"";
    if(readField(get,target,field)!==value)writes.push({target,field,value});
  }
  return writes;
}
export function chain(t:BoardObject,rows:readonly number[],col:number,edges:Iterable<BoardObject>,touch:Touch){
  if(t.kind!=="table")throw new Error("请选择生成节点的标题列");
  const connected=new Set<string>(),links=new Map(t.interaction?.links?.map(l=>[referenceKey(l.cell),l.task]));
  touch(rows.length);
  for(const item of edges){
    if(item.kind==="connector"&&item.from.kind==="anchor"&&item.to.kind==="anchor")
      connected.add(item.from.objectId+"/"+item.to.objectId);
  }
  const pairs:[Reference,Reference][]=[];
  let previous:Reference|undefined;
  for(const i of rows){
    if(!t.cells[i][col].text.trim())continue;
    const node=links.get(referenceKey(bindCell(t,i,col)));
    if(!node||node.lost||node.topicId)throw new Error("第 "+(i+1)+" 行没有关联的流程节点");
    if(previous){
      const key=previous.id+"/"+node.id;
      if(!connected.has(key)){pairs.push([previous,node]);connected.add(key);}
    }
    previous=node;
  }
  return pairs;
}
export function arrow(link:BoardObject,direction:string):Connector{
  if(link.kind!=="connector"||direction!=="start"&&direction!=="end"&&direction!=="none"&&direction!=="both")
    throw new Error("请选择连线和箭头方向 start、end、both 或 none");
  return {...link,arrow:direction};
}
