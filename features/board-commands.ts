import { DocumentValidationError, FILE_ASSET_MIME, isId, isMindLayout, isRecord, MIND_LAYOUTS, excludeReferencedAssets, objectAssetIds, objectById, validAttachmentName } from "../core/document.ts";
import type { BoardDocument, BoardObject, GroupMembers, MindMap, Topic } from "../core/document.ts";
import type { GanttObject as CanvasGantt } from "../core/gantt.ts";
import { walkTopics } from "../core/topic-tree.ts";
import { dissolvedMembers, expandGroupSelection, flowGroupOf, groupedMembers, groupUnit, insideGroup } from "../core/flow-groups.ts";
import {similarity} from "../core/similarity.ts";
import {GroupGeometry} from "../session/group-transform.ts";
import {moveObjects,planMove} from "../session/transform.ts";
import { SceneProjection } from "../scene/projector.ts";
import { planFlowLayout } from "./flow-layout.ts";
import { acceptsGap, arrangeCommands, isArrangeCommand, planArrange } from "./arrange.ts";
import { newMindDraft, planTopicAddition, planTopicDeletion, planTopicMove, topSide, withBranchSide, withMindLayout, withTopicInput, withTopicRows } from "./mindmap.ts";
import {markdownOutline} from "./mindmap-markdown.ts";
import {mindDensity,withMindDensity} from "./mindmap-density.ts";
import {bindTask,detachTask,requireTask,reviseTask} from "./task-linking.ts";
import {memberOf,taskHost} from "../core/task-links.ts";
import {datedTask} from "./gantt-chart.ts";
import {resolveDependencies} from "./gantt.ts";
import {withSchedule} from "./mindmap-schedule.ts";
import {withTopicCompletion} from "./mindmap-completion.ts";
import {editHolidays} from "./calendar-holidays.ts";
import {MAX_CARD_TITLE} from "../core/card.ts";
import {todosFit} from "./todo.ts";
import {minimumCardWidth,newCard} from "./card-content.ts";
import {planCanvasFlow} from "./canvas-flow-plan.ts";
import {CommandError} from "./command-error.ts";
export {CommandError} from "./command-error.ts";
import {fitTableRows,reportTable} from "./report-table.ts";
import { MAX_CELL_TEXT } from "../core/table.ts";
import { cellRange, changeCells, withinTable } from "./table.ts";
import { planDownstream } from "./flow-keyboard.ts";
import { allocateId } from "../core/id.ts";
import { dispatch } from "../core/history.ts";
import type { Patch,Transaction } from "../core/history.ts";
import type { EditorSession } from "../session/editor.ts";
import { AssetVault, inspectImage, MAX_IMAGE_BYTES, MAX_TOTAL_ASSET_BYTES } from "./image-assets.ts";
import {fileFrame} from "./file-preview.ts";
import type { AssetPayload } from "./image-assets.ts";
import { referencedAssetIds } from "./standalone.ts";
import { removedEndpointPatches } from "./flow.ts";
import { removedTopicEndpointPatches } from "./flow-ports.ts";

export function reject(code: string, message: string): never { throw new CommandError(code, message); }
function checkBranchLayout(branch:unknown){
  if(isRecord(branch)&&!isMindLayout(branch.layout))
    reject("INVALID","Expected a branch layout: "+MIND_LAYOUTS.join(", "));
}
function checkMapLayouts(fields:Record<string,unknown>){
  if(fields.layout!==undefined&&!isMindLayout(fields.layout))reject("INVALID","Expected a mind map layout: "+MIND_LAYOUTS.join(", "));
  if(isRecord(fields.topics))for(const topic of Object.values(fields.topics)){
    if(isRecord(topic))checkBranchLayout(topic.branchStructure);
  }
}
function operationError(error:unknown,index:number):CommandError{
  const result=error instanceof CommandError?error:new CommandError("INVALID",error instanceof Error?error.message:String(error));
  result.operationIndex??=index;
  if(error instanceof DocumentValidationError)result.path??=error.issues[0]?.path;
  result.path??="arguments.operations["+index+"]";
  return result;
}
function issueOperation(error:DocumentValidationError,operations:readonly unknown[],end=operations.length):number{
  const path=error.issues[0]?.path;
  let best=-1,length=0;
  for(let i=0;i<end;i++){
    const op=operations[i];if(!isRecord(op))continue;
    const id=isRecord(op.value)?op.value.id:op.id;
    if(typeof id==="string"&&id.length>=length&&(path==="objects."+id||path?.startsWith("objects."+id+"."))){
      best=i;length=id.length;
    }
  }
  return best;
}
function record(input: unknown) {
  if (!isRecord(input)) reject("INVALID", "Expected a JSON object");
  return input;
}
function string(input: unknown, name: string): string {
  if (typeof input !== "string" || !input) reject("INVALID", "Expected " + name);
  return input;
}
function keys(input: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(input)) if (!allowed.includes(key)) reject("INVALID", "Unexpected field: " + key);
}
const interactionFields={
  control:["id","x","y","label","width","height","config"],
  upgradePrograms:[],
  defineComponent:["id","name","members","labels","generic"],
  renameComponent:["name","newName"],
  setVariables:["id","data","defaults","bindings","reset"],
  setProgram:["id","source","language","event","modules","refs"],
  setJSModule:["name","source"],
  inspectAutomation:["id","includeSource","includeValues"],
  previewAutomation:["id","event","value","time","watch"],
  runAutomation:["id","event","value","time","watch"],
  updateComponent:["name","source"],
  detachComponent:["id"],
  removeComponent:["name"],
  insertComponent:["name","newId","x","y","linked","parameters"],
  inspectComponents:["name","includeSource"],
  inspectProgram:["id","event","includeSource"],
  setEvent:["id","event","body"],
  setParameters:["id","parameters"],
  instantiateApp:["id","newId","x","y","members","parameters","linked","direction","gap","avoid"],
  layoutApps:["ids","layout","columns","gap","align","x","y","avoid"],
  inspectApp:["id","offset","limit","query"],
  inspectAttachments:["id","child","limit","offset"],
  editAttachment:["id","child","parent","line","x","y","anchorX","anchorY","remove"],
  syncAppParameters:["id","repairTypes"],
  setModule:["name","source"],
  removeModule:["name"],
  inspectLibrary:["name","includeSource"],
  configureScript:["id","config","group"],
  previewScript:["id","group","clicked","selection","steps","watch","checksOnly"],
  reviewRecords:["id","group","offset","limit","choices"],
  mapRecords:["id","action","matchBy","row","col","rows","task","field","mode","end","keyCol","x","y","template","labels","group","taskGroup"],
  configureInteraction:["id","config","group"],
  inspectInteraction:["id","topicId","group"],
  previewInteraction:["id","input","end","rules","group"],
  rebindInteraction:["id","slot","target","group"],
  triggerInteraction:["id","input","end","group"],
  setInteractionEnabled:["id","enabled","group"],
};
let interactionCommands:typeof import("./interaction-commands.ts")|undefined;
/** Only tool calls using the interaction directory need the deferred module. */
export async function scriptHelpForTools(query:string){
  const {scriptHelp}=await import("./interaction-commands.ts");
  try{return scriptHelp(query);}catch(error){reject("INVALID",(error as Error).message);}
}
export function loadInteractionCommands(raw:unknown,programmingEnabled=true){
  if(!Array.isArray(raw)||!raw.some(x=>typeof x?.op==="string"&&Object.hasOwn(interactionFields,x.op)))return;
  const execute=raw.some(x=>x?.op==="previewAutomation"||x?.op==="runAutomation");
  if(execute&&!programmingEnabled)reject("UNSUPPORTED","已关闭「原型设计」，请在设置 → 创作与输入中开启");
  if(interactionCommands)return execute?interactionCommands.initJSEngine():undefined;
  return import("./interaction-commands.ts").then(async api=>{
    interactionCommands=api;
    if(execute)await api.initJSEngine();
  });
}
const structureFields = {
  addTopic:["id","topicId","relation","newId","text","group"], deleteTopic:["id","topicId","group"],
  setMapLayout:["id","layout","density","group"], setBranchSide:["id","topicId","side","group"],
  taskLink:["id","key","action","targetId","targetKey","day","keep","completed"],
  resolveGanttDependencies:["id","preview","group"],ganttTask:["id","taskId","fields","group"],
  resolveTopicDependencies:["id","preview","group"],
  setTopicCompletion:["id","topicId","completed","group"],
  addDownstream:["id","nodeId","connectorId","group"],
};
type OperationInput = Record<string,unknown>;
type OperationName = keyof typeof operationFields;
type InteractionName = keyof typeof interactionFields;
type PutObject = (value:BoardObject)=>void;
type StructureOperation = keyof typeof structureFields;
type OperationResult = {index:number;op:StructureOperation|InteractionName|"arrange"|"mindmap"|"flowchart"|"card"|"table"|"fitTableRows"|"transformGroup"} & Record<string,unknown>;
export function scriptTrials(results:readonly OperationResult[]=[]){
  const trials=results.filter(r=>r.op==="previewScript");
  if(!trials.length)return {};
  return {scriptTrials:trials.slice(0,8).map(({id,topicId,added,updated,removed,writes,requiresConfirmation,frames,plannedWrites,checkedSteps})=>
    ({id,topicId,added,updated,removed,writes,requiresConfirmation,...(frames?{frames}:{}),
      ...(checkedSteps!==undefined?{checkedSteps}:{}),
      ...(plannedWrites!==undefined?{plannedWrites}:{})})),trialCount:trials.length};
}
export function interactionSummary(results:readonly OperationResult[]=[]){
  const copies=results.filter(r=>r.op==="instantiateApp"||r.op==="insertComponent");
  const reports=results.filter(r=>r.op==="inspectAutomation"||r.op==="previewAutomation"||r.op==="runAutomation"||r.op==="inspectProgram"||r.op==="inspectComponents"||r.op==="inspectApp"||r.op==="inspectLibrary"||r.op==="syncAppParameters"||
    r.op==="layoutApps"||r.op==="inspectAttachments"||r.op==="editAttachment");
  const summary={...scriptTrials(results),...(reports.length?{appReports:reports.slice(0,8),reportCount:reports.length}:{})};
  if(!copies.length)return summary;
  const appCopies=copies.slice(0,8).map(copy=>{
    const {id,newId,mapping,groupIds}=copy;
    const memberCount=Object.keys(mapping as Record<string,string>).length;
    const groupCount=(groupIds as string[]).length;
    if(memberCount<=32&&groupCount<=32)return copy;
    return {...copy,mapping:{[String(id)]:newId},memberCount,mappingTruncated:true,
      groupCount,groupIds:(groupIds as string[]).slice(0,32)};
  });
  return {...summary,appCopies,copyCount:copies.length};
}
function newId(value:unknown,prefix:string,exists:(id:string)=>boolean):string {
  if(value!==undefined){
    if(!isId(value))reject("INVALID","Invalid new " + prefix + " ID");
    if(exists(value))reject("CONFLICT","ID already in use: " + value);
    return value;
  }
  let id=allocateId(prefix);
  while(exists(id))id=allocateId(prefix);
  return id;
}

function planTaskLink(editor:EditorSession,doc:BoardDocument,item:BoardObject,hidden:ReadonlySet<string>,op:OperationInput,put:PutObject){
  const id=item.id;
  const key=string(op.key,"key"),from={id,key},action=op.action;
  if(!taskHost(item))reject("INVALID","Not a native task source");
  const value=requireTask(item,key);
  let edit:Transaction;
  if(action==="detach"){
    keys(op,["op","id","key","action"]);
    if(!memberOf(item,key)?.group)reject("INVALID","Not a linked task");
    edit=detachTask(doc,from);
  }else if(action==="complete"){
    keys(op,["op","id","key","action","completed"]);
    if(typeof op.completed!=="boolean")reject("INVALID","Expected completed");
    edit=reviseTask(doc,from,{...value,progress:op.completed?100:0});
  }else{
    const target=string(op.targetId,"targetId");
    if(!objectById(doc,target))reject("NOT_FOUND","Unknown target");
    if(flowGroupOf(doc,target)||hidden.has(target)||editor.isLocked(target))reject("CONFLICT","Target must be visible, unlocked and ungrouped");
    const allowed=["op","id","key","action","targetId"];
    if(action==="calendar"){
      keys(op,[...allowed,"day"]);
      edit=bindTask(doc,from,{kind:"calendar",id:target,day:string(op.day,"day")});
    }else if(action==="gantt"){
      keys(op,allowed);
      edit=bindTask(doc,from,{kind:"gantt",id:target});
    }else if(action==="bind"&&(op.keep==="source"||op.keep==="target")){
      keys(op,[...allowed,"targetKey","keep"]);
      edit=bindTask(doc,from,{kind:"existing",id:target,key:string(op.targetKey,"targetKey"),keep:op.keep});
    }else reject("INVALID","Specify calendar, gantt, complete, detach or bind with keep:source|target");
  }
  for(const patch of edit.patches)if(patch.op==="putObject")put(patch.value);
  return {id,key,action};
}

function planGanttTask(item:CanvasGantt,op:OperationInput,put:PutObject){
  const taskId=string(op.taskId,"taskId"),fields=record(op.fields),tasks=item.tasks.slice();
  const i=tasks.findIndex(t=>t.id===taskId);
  if(i<0)reject("NOT_FOUND","Unknown task in this chart: "+taskId);
  keys(fields,["text","date","endDate","owner","progress","predecessors"]);
  const next:Record<string,unknown>={...tasks[i],...fields};
  for(const key of ["date","endDate","owner","progress","predecessors"])if(next[key]===null)delete next[key];
  if(fields.date===null&&fields.endDate===undefined)delete next.endDate;
  tasks[i]=next as typeof tasks[number];
  put({...item,tasks});
  return {id:item.id,taskId};
}

function planDependencies(item:MindMap|CanvasGantt,preview:unknown,put:PutObject){
  if(typeof preview!=="boolean")reject("INVALID","Expected preview to be true or false");
  const dates=resolveDependencies(item),changes=[];
  if(item.kind==="gantt"){
    for(const {id:taskId,date,endDate} of item.tasks){
      const after=dates.get(taskId);
      if(after)changes.push({taskId,before:{date,endDate},after});
      if(changes.length===100)break;
    }
    if(!preview&&dates.size)put({...item,tasks:item.tasks.map(t=>dates.has(t.id)?datedTask(t,dates.get(t.id)!):t)});
  }else{
    for(const [topicId,after] of dates){
      const {date,endDate}=item.topics[topicId];
      changes.push({topicId,before:{date,endDate},after});
      if(changes.length===100)break;
    }
    if(!preview&&dates.size)put(withSchedule(item,dates)!);
  }
  return {id:item.id,preview,changed:!preview&&dates.size>0,count:dates.size,changes,truncated:dates.size>changes.length};
}

function planTopic(item:MindMap,name:"setTopicCompletion"|"addTopic"|"deleteTopic"|"setBranchSide",op:OperationInput,
    put:PutObject,removeTopicLinks:(next:MindMap)=>void){
  const id=item.id;
  const topicId=string(op.topicId,"topicId");
  if(!Object.hasOwn(item.topics,topicId))reject("NOT_FOUND","Unknown topic in this map: " + topicId);
  if(name==="setTopicCompletion"){
    if(typeof op.completed!=="boolean")reject("INVALID","Expected completed to be true or false");
    const next=withTopicCompletion(item,item.topics[topicId],op.completed);
    if(next!==item)put(next);
    return {id,topicId,completed:op.completed,changed:next!==item};
  }
  if(name==="addTopic"){
    if(op.relation!=="child"&&op.relation!=="sibling")reject("INVALID","Expected relation child or sibling");
    if(op.text!==undefined&&typeof op.text!=="string")reject("INVALID","Expected topic text");
    const addedId=newId(op.newId,"topic",candidate=>Object.hasOwn(item.topics,candidate));
    const plan=planTopicAddition(item,topicId,op.relation,addedId);
    if(!plan)reject("INVALID","The root cannot have a sibling");
    const next=op.text===undefined?plan.map:withTopicInput(plan.map,addedId,op.text,true);
    put(next);
    return {id,topicId:addedId,parentId:plan.parentId,position:plan.position,text:next.topics[addedId].text,side:topSide(next,addedId)};
  }
  if(name==="deleteTopic"){
    const plan=planTopicDeletion(item,topicId);
    if(!plan)reject("INVALID","The root cannot be deleted as a branch");
    put(plan.map);
    removeTopicLinks(plan.map);
    return {id,topicId,parentId:plan.parentId,removedIds:plan.removedIds};
  }
  if(op.side!=="left"&&op.side!=="right")reject("INVALID","Expected side left or right");
  if(!item.topics[item.rootId].childIds.includes(topicId))reject("INVALID","Only a direct child of the root can switch sides");
  const next=withBranchSide(item,topicId,op.side)??item;
  if(next!==item)put(next);
  return {id,topicId,layout:next.layout,side:topSide(next,topicId),changed:next!==item};
}

function planStructure(editor:EditorSession,doc:BoardDocument,name:StructureOperation,op:OperationInput,
    put:PutObject,removeTopicLinks:(next:MindMap)=>void):Record<string,unknown> {
  const id=string(op.id,"object ID"),item=objectById(doc,id);
  if(!item)reject("NOT_FOUND","Unknown object: " + id);
  const hidden=editor.hiddenIdsFor(doc);
  if(editor.isLocked(id)||hidden.has(id))reject("CONFLICT","The target is locked or hidden: " + id);
  if(name==="addDownstream"){
    if(item.kind!=="shape")reject("INVALID","Downstream source must be a shape");
    const occupiedId=(candidate:string)=>Object.hasOwn(doc.objects,candidate)||Object.hasOwn(doc.assets,candidate)
      ||Object.hasOwn(doc.flowGroups?.members??{},candidate);
    const nodeId=newId(op.nodeId,"node",occupiedId);
    const connectorId=newId(op.connectorId,"line",candidate=>candidate===nodeId||occupiedId(candidate));
    const scene=new SceneProjection(doc);
    scene.setHidden(hidden);
    const plan=planDownstream(doc,item,area=>scene.query(area).some(group=>doc.objects[group.id].kind!=="connector"),nodeId,connectorId);
    if(!plan)reject("CONFLICT","No legal downstream position was found");
    put(plan.node);put(plan.line);
    return {id,nodeId,connectorId,at:plan.node.at,from:plan.line.from,to:plan.line.to};
  }
  if(name==="taskLink")return planTaskLink(editor,doc,item,hidden,op,put);
  if(name==="ganttTask"||name==="resolveGanttDependencies"){
    if(item.kind!=="gantt")reject("INVALID","Expected a canvas Gantt chart: "+id);
    return name==="ganttTask"?planGanttTask(item,op,put):planDependencies(item,op.preview,put);
  }
  if(item.kind!=="mindmap")reject("INVALID","Expected a mind map: " + id);
  if(name==="setMapLayout"){
    const laidOut=isMindLayout(op.layout)&&withMindLayout(item,op.layout);
    if(!laidOut)reject("INVALID","Expected a mind map layout: "+MIND_LAYOUTS.join(", "));
    const next=op.density===undefined?laidOut:withMindDensity(laidOut,op.density);
    if(!next)reject("INVALID","Expected compact, default or loose density on a directional mind map");
    if(next!==item)put(next);
    return {id,layout:next.layout,...(op.density===undefined?{}:{density:mindDensity(next)}),changed:next!==item};
  }
  if(name==="resolveTopicDependencies")return planDependencies(item,op.preview,put);
  return planTopic(item,name,op,put,removeTopicLinks);
}
const arrangeArguments={
  command:{type:"string",enum:arrangeCommands},
  ids:{type:"array",minItems:1,uniqueItems:true,items:{type:"string",minLength:1}},
  group:{type:"string",minLength:1},
  gap:{type:"integer",minimum:0},
};
export const arrangeSchema={
  type:"object",additionalProperties:false,required:["op","command","ids"],
  properties:{op:{const:"arrange"},...arrangeArguments},
};
export const contentOperationDetails={
  groupObjects:{required:["groupId","members"],limits:"Create a new group from at least two sibling object or subgroup IDs. Other groups are preserved. Omit sections and bound lines.",
    example:{op:"groupObjects",groupId:"media",members:["demo","notes"]}},
  ungroup:{required:["groupId"],limits:"Dissolve only the named group, preserving child groups and their geometry.",example:{op:"ungroup",groupId:"media"}},
  transformGroup:{required:["groupId"],optional:["scale","degrees","dx","dy"],limits:"Apply a relative uniform scale and clockwise degrees around the current bounds center, then translate by integer world units. Refuses protected members.",
    example:{op:"transformGroup",groupId:"media",scale:1.25,degrees:15,dx:40,dy:0}},
  addImage:{required:["assetId","base64","value"],limits:"Raw Base64, no data URL. Use a complete image or regular shape with the same assetId. GIF, animated WebP and AVIF retain original bytes. Max 8 MiB and 24 MP per image, 48 MiB total assets."},
  addAttachment:{required:["assetId","base64","value"],limits:"Raw Base64. value requires id, kind:attachment, matching assetId, at and name including extension. Omit width, height and rotation for workbench defaults. Max 48 MiB total assets."},
  topic:{required:["id","topicId","fields"],optional:["group"],branchStructure:{layout:MIND_LAYOUTS},limits:"Supply the immediate group of a grouped map. Use date YYYY-MM-DD and optional endDate >= date. Use endDate:null for a milestone or date:null to clear both. Use note:null to remove a note. task:{owner (1-64 characters),progress (1-99),predecessors (1-100 distinct IDs, same map, acyclic)} replaces task details. Keys optional, task:null clears details. Use setTopicCompletion for 100% or reopening. Nested fields replace the entire previous field."},
  setGroupLocked:{required:["groupId","locked"],limits:"Submit alone. Set saved locks on every current descendant object including implicit internal connectors. Unlock only with explicit authorization.",
    example:{op:"setGroupLocked",groupId:"media",locked:true}},
  setLocked:{required:["ids","locked"],limits:"One operation per batch. Explicit object IDs only. Saved in the project, independent of temporary session locks.",
    example:{op:"setLocked",ids:["reference"],locked:true}},
  groups:{required:["members"],limits:"Replace all groups. Each row contains at least two objects or subgroups. A member has at most one parent. Bound lines are implicit. Sections stay separate.",
    example:{op:"groups",members:{pair:["reference","picture"]}}},
  table:{required:["id","x","y","width","cells"],optional:["columnWeights","minRowHeight","rowHeights","style","headerStyle"],
    limits:"Native editable table. Rectangular cells of strings or {text,style}. Up to 256 per axis, 10000 cells. Positive relative columnWeights. Rows grow to fit. Choose minRowHeight (default 32) or rowHeights (per-row minimums including header). First row uses headerStyle, cell style wins. Use background/color (#RRGGBB), align, fontSize (6-160), fontWeight (400/500/600/700).",
    example:{op:"table",id:"report",x:0,y:0,width:560,columnWeights:[1,3],minRowHeight:40,style:{fontSize:16},
      headerStyle:{background:"#17324D",color:"#FFFFFF",fontWeight:700},cells:[["编号","复现条件"],["M01","手机 · 默认字号"]]}},
  fitTableRows:{required:["id"],optional:["group"],limits:"Grow rows to fit current content. Preserve widths and styles. Preview with canvas_plan to check neighbors.",
    example:{op:"fitTableRows",id:"report"}},
  card:{required:["id","kind","x","y","text"],optional:["width","fill","title"],kind:["sticky","markdown","calculator","todo"],
    limits:"Top-left integer world coordinates. Width >= 84 for sticky, 160 for markdown, 200 for todo or 336 for calculator. Todo accepts an optional title and one task per line (- [x] done, - [ ] open), up to 12000 characters including markers. Calculator takes an optional title and one arithmetic expression or local assignment per line. Height fits content except scrollable todo lists. Use #RRGGBB or transparent (sticky only).",
    example:{op:"card",id:"reference",kind:"sticky",x:0,y:0,fill:"transparent",text:"https://example.org"}},
  taskLink:{required:["id","key","action"],optional:["targetId","targetKey","keep","day","completed"],
    limits:"Native task sync, no script. Keys are topic ID, Gantt row ID, calendar entry key or node for a flow shape. Bind to an existing targetId/targetKey with keep:source|target. Calendar requires targetId and day, gantt appends a row, complete needs completed, detach retains all values. Use ungrouped objects.",
    example:{op:"taskLink",id:"schedule",key:"shelves",action:"calendar",targetId:"month",day:"2026-12-19"}},
  ganttTask:{required:["id","taskId","fields"],optional:["group"],
    limits:"Patch one task by local ID on a standalone gantt. Fields: text, date, endDate, owner, progress (integer 0–100), predecessors (distinct local task IDs). Null clears an optional field. date:null clears the whole range. Create a chart with create, inspect --kind ganttTask for row IDs.",
    example:{op:"ganttTask",id:"schedule",taskId:"shelves",fields:{date:"2026-12-21",endDate:"2026-12-27",progress:55}}},
  resolveGanttDependencies:{required:["id","preview"],optional:["group"],
    limits:"Standalone gantt only. True reports shifts without applying this operation. False delays dated unfinished tasks past their predecessors. Other batch edits still apply.",
    result:"count and up to 100 taskId, before, after entries. Check truncated.",
    example:{op:"resolveGanttDependencies",id:"schedule",preview:true}},
  resolveTopicDependencies:{required:["id","preview"],optional:["group"],
    limits:"Whole map, including folded branches. Delay unfinished dated tasks until after all dated predecessors finish, retaining inclusive durations. preview:true reports only this operation, preview:false applies. Other batch edits still apply.",
    result:"count is all shifts. changes reports up to 100 topicId, before, after entries. Check truncated.",
    example:{op:"resolveTopicDependencies",id:"map",preview:true}},
  setTopicCompletion:{required:["id","topicId","completed"],optional:["group"],
    limits:"Set a leaf, an entire branch including folded descendants, or the whole map at its root. Read effective completed via context.",
    example:{op:"setTopicCompletion",id:"map",topicId:"task",completed:true}},
};
export const operationFields = {
  ...interactionFields,
  ...structureFields,
  table:[...contentOperationDetails.table.required,...contentOperationDetails.table.optional],
  fitTableRows:["id","group"],
  card:[...contentOperationDetails.card.required,...contentOperationDetails.card.optional],
  mindmap:["id","x","y","markdown","rootId","layout","density"],
  flowchart:["origin","mermaid","graph"],
  arrange:Object.keys(arrangeArguments),
  groupObjects:["groupId","members"],ungroup:["groupId"],transformGroup:["groupId","scale","degrees","dx","dy"],
  create: ["value"], update: ["id", "fields", "group"], remove: ["id", "group"],
  topic: ["id", "topicId", "fields","group"], cell: ["id", "row", "col", "text","group"], order: ["ids"], groups: ["members"], setLocked:["ids","locked"],setGroupLocked:["groupId","locked"], theme: ["theme"],
  addImage: ["assetId", "base64", "value"], addAttachment:["assetId","base64","value"],
  layoutFlow: ["ids", "group"], moveTopic: ["id", "topicId", "targetId", "place", "side","group"],
};
function selectedObjectIds(doc:BoardDocument,op:Record<string,unknown>) {
  if (!Array.isArray(op.ids) || !op.ids.length) reject("INVALID",op.op+" requires object IDs");
  const ids = op.ids.map(id=>string(id,"selected object ID"));
  if (new Set(ids).size !== ids.length) reject("INVALID","Duplicate "+op.op+" object ID");
  const group = op.group === undefined ? undefined : string(op.group,"group");
  for (const id of ids) {
    if (!objectById(doc,id)) reject("NOT_FOUND","Unknown selected object: " + id);
    if (group && !insideGroup(doc,id,group)) reject("CONFLICT","Selected object is outside the specified flow group: " + id);
  }
  return {ids,group};
}
function planIdArrangement(editor:EditorSession,doc:BoardDocument,op:Record<string,unknown>) {
  const command=op.command;
  if(!isArrangeCommand(command))reject("INVALID","Unknown arrange command; see capabilities");
  if(op.gap!==undefined&&(!acceptsGap(command)||typeof op.gap!=="number"||!Number.isSafeInteger(op.gap)||op.gap<0))
    reject("INVALID","Expected a nonnegative integer gap with distribute-x, distribute-y, stack-x or stack-y");
  const {ids,group}=selectedObjectIds(doc,op);
  const hiddenIds=editor.hiddenIdsFor(doc);
  for(const id of ids)if(hiddenIds.has(id))reject("CONFLICT","Cannot select a hidden layer: "+id);
  const selectedIds=editor.visibleSelection(ids,group,doc);
  const plan=planArrange({doc,selectedIds,editingGroup:group,hiddenIds,busy:editor.busy,
    selectionLocked:editor.anyLocked(selectedIds),permitsOrder:order=>editor.permitsOrder(order,doc)},command,op.gap as number|undefined);
  if(plan.kind==="refused")reject("CONFLICT",plan.message);
  let changedIds:string[]=[];
  if(plan.kind==="move"){
    changedIds=[...plan.objects.keys()];
    if(editor.anyLocked(changedIds))reject("CONFLICT","The arrangement would move a locked object or connector waypoint");
  }else if(plan.kind==="order"){
    const selected=new Set(selectedIds);
    changedIds=doc.order.filter((id,index)=>selected.has(id)&&plan.order[index]!==id);
  }
  return {plan,result:{command,selectedIds,changed:changedIds.length>0,changedIds}};
}
function planSelectedFlow(editor:EditorSession, doc:BoardDocument, op:Record<string,unknown>) {
  const {ids,group}=selectedObjectIds(doc,op);
  const selectedIds = expandGroupSelection(doc,ids,group), hidden = editor.hiddenIdsFor(doc);
  const scene = new SceneProjection(doc);
  scene.setHidden(hidden);
  const plan = planFlowLayout({
    doc, selectedIds, editingGroup:group, busy:editor.busy,
    isHidden:id=>hidden.has(id), isLocked:id=>editor.isLocked(id), anyLocked:ids=>editor.anyLocked(ids),
  },scene);
  if (plan.state === "refused") reject("CONFLICT",plan.message);
  return plan.state === "planned" ? plan.nodes : [];
}

function hasOperation<T extends object>(fields:T,name:string):name is keyof T & string {
  return Object.hasOwn(fields,name);
}

function checkProgrammingDisabled(name:OperationName,op:OperationInput){
  const library=["defineComponent","renameComponent","removeComponent","inspectComponents","insertComponent"].includes(name);
  const gantt=name==="control"&&isRecord(op.config)&&op.config.kind==="gantt";
  if(Object.hasOwn(interactionFields,name)&&!library&&!gantt||
      name==="create"&&isRecord(op.value)&&isRecord(op.value.interaction)&&op.value.interaction.kind!=="gantt"||
      name==="update"&&isRecord(op.fields)&&"interaction" in op.fields)
    reject("UNSUPPORTED","已关闭「原型设计」，请在设置 → 创作与输入中开启");
}

function loadedCommands(){
  if(!interactionCommands)reject("INVALID","Interaction tools have not loaded");
  return interactionCommands;
}

function attachmentPage(op:OperationInput,report:ReturnType<typeof import("./interaction-commands.ts").inspectAttachments>){
  const {attachments,members,linked,sourceId}=report;
  const child=op.child===undefined?undefined:string(op.child,"child ID");
  if(child!==undefined&&!isId(child))reject("INVALID","Expected a child object ID");
  const {offset=0,limit=16}=op;
  if(typeof offset!=="number"||!Number.isSafeInteger(offset)||offset<0||
    typeof limit!=="number"||!Number.isSafeInteger(limit)||limit<1||limit>100)
    reject("INVALID","Expected a nonnegative offset and a limit of 1–100");
  const rows=child===undefined?attachments:attachments.filter(row=>row.child===child);
  return {linked,...(linked?{sourceId}:{}),memberCount:members.length,matches:rows.length,
    attachments:rows.slice(offset,offset+limit),...(offset+limit<rows.length?{nextOffset:offset+limit}:{})};
}

function planNewGroup(current:BoardDocument,rows:GroupMembers,groupId:string,op:OperationInput){
  newId(groupId,"group",key=>Object.hasOwn(rows,key)||!!objectById(current,key)||Object.hasOwn(current.assets,key));
  if(!Array.isArray(op.members)||op.members.length<2||new Set(op.members).size!==op.members.length)
    reject("INVALID","Expected at least two distinct sibling IDs");
  const members=op.members.map(key=>string(key,"member ID")),parent=flowGroupOf(current,members[0]);
  for(const key of members){
    const item=objectById(current,key);
    if(!item&&!Object.hasOwn(rows,key))reject("NOT_FOUND","Unknown object or subgroup: "+key);
    if(item?.kind==="section"||item?.kind==="connector"&&(item.from.kind!=="free"||item.to.kind!=="free"))
      reject("INVALID","Sections and bound lines cannot be explicit members");
    if(flowGroupOf(current,key)!==parent)reject("CONFLICT","Group members must have the same direct parent");
  }
  return groupedMembers(current,groupId,members,parent);
}

function planGroupTransform(editor:EditorSession,current:BoardDocument,groupId:string,op:OperationInput){
  const {scale=1,degrees=0,dx=0,dy=0}=op,ids=groupUnit(current,groupId),hidden=editor.hiddenIdsFor(current);
  const geometry=new GroupGeometry(current,ids);
  if(typeof scale!=="number"||!Number.isFinite(scale)||scale<geometry.min||scale>geometry.max||
    typeof degrees!=="number"||!Number.isFinite(degrees)||!Number.isSafeInteger(dx)||!Number.isSafeInteger(dy))
    reject("INVALID","Invalid group scale, degrees or translation");
  const rotation=degrees%360*Math.PI/180;
  const affected=rotation||scale!==1?[...ids,...geometry.related]:ids;
  if(editor.anyLocked(affected)||affected.some(id=>hidden.has(id)))reject("CONFLICT","Group or related line is locked or hidden");
  const delta={x:dx as number,y:dy as number};
  let changed;
  if(rotation||scale!==1){
    const box=new SceneProjection(current).selectedBounds(ids);
    if(!box)reject("CONFLICT","Group has no measurable bounds");
    const pivot={x:(box.min.x+box.max.x)/2,y:(box.min.y+box.max.y)/2};
    changed=geometry.apply(similarity({x:pivot.x+delta.x,y:pivot.y+delta.y},rotation,scale,pivot));
    if(!changed)reject("CONFLICT","Group geometry cannot be transformed");
  }else changed=moveObjects(planMove(current,ids),delta);
  return changed;
}

function planCard(op:OperationInput,occupiedBoardId:(id:string)=>boolean){
  const {kind,x,y,width,fill,text}=op;
  if(kind!=="sticky"&&kind!=="markdown"&&kind!=="calculator"&&kind!=="todo")reject("INVALID","Expected card kind sticky, markdown, calculator or todo");
  const title=op.title;
  if(title!==undefined&&(kind!=="calculator"&&kind!=="todo"||typeof title!=="string"||title.length>MAX_CARD_TITLE||/[\r\n]/.test(title)))
    reject("INVALID","Expected a single-line card title up to "+MAX_CARD_TITLE+" characters");
  if(typeof text!=="string"||!Number.isSafeInteger(x)||!Number.isSafeInteger(y))reject("INVALID","Expected card text and integer x and y");
  if(width!==undefined&&(typeof width!=="number"||!Number.isSafeInteger(width)||width<minimumCardWidth(kind)))
    reject("INVALID","Minimum card width is "+minimumCardWidth(kind));
  if(fill!==undefined&&(typeof fill!=="string"||!(/^#[0-9a-f]{6}$/i.test(fill)||kind==="sticky"&&fill==="transparent")))
    reject("INVALID","Expected #RRGGBB or transparent for a sticky");
  const id=newId(string(op.id,"card ID"),"card",occupiedBoardId);
  const base=newCard(kind,{x:x as number,y:y as number},text,fill,width);
  if(kind==="todo"&&!todosFit(base.label))reject("INVALID","Todo list exceeds 12000 characters");
  return {...base,id,content:typeof title==="string"?{...base.content,title}:base.content};
}

function planMindMap(editor:EditorSession,current:BoardDocument,op:OperationInput){
  const id=newId(op.id,"map",key=>Object.hasOwn(current.objects,key)||Object.hasOwn(current.assets,key)||Object.hasOwn(current.flowGroups?.members??{},key));
  if(!Number.isSafeInteger(op.x)||!Number.isSafeInteger(op.y))reject("INVALID","Expected integer world coordinates x and y");
  const rootId=newId(op.rootId,"topic",()=>false);
  let map=newMindDraft(editor,{x:op.x as number,y:op.y as number},id,rootId).map;
  if(op.layout!==undefined)map=withMindLayout(map,op.layout)??reject("INVALID","Unknown mind map layout");
  if(op.density!==undefined)map=withMindDensity(map,op.density)??reject("INVALID","Expected compact, default or loose density on a directional mind map");
  const markdown=string(op.markdown,"Markdown outline");
  if(markdown.length>100000)reject("TOO_LARGE","Markdown exceeds 100000 characters");
  const imported=withTopicRows(map,markdownOutline(markdown));
  if(!imported)reject("INVALID","Markdown contains no topics");
  return imported;
}

function planMoveTopic(current:BoardDocument,op:OperationInput,put:PutObject){
  const map = objectById(current,string(op.id,"map ID"));
  const topicId = string(op.topicId,"topicId"), target = string(op.targetId,"targetId");
  if (map?.kind !== "mindmap" || !Object.hasOwn(map.topics,topicId) || !Object.hasOwn(map.topics,target))
    reject("NOT_FOUND","Both topic IDs must exist in the specified mind map");
  const {place,side} = op;
  if (place !== "child" && place !== "before" && place !== "after") reject("INVALID","Expected place child, before or after");
  if (side !== undefined && side !== "left" && side !== "right") reject("INVALID","Expected side left or right");
  const next = planTopicMove(map,topicId,{target,place,side});
  if (!next) reject("INVALID","Cannot move the root, target itself or its descendants, or place a sibling of the root");
  if (next !== map) put(next);
}

function planUpdate(current:BoardObject,name:"topic"|"update",op:OperationInput,put:PutObject){
  const fields = record(op.fields);
  if(Object.hasOwn(fields,"taskLinks"))reject("INVALID","Use taskLink to change native task bindings");
  if(Object.hasOwn(fields,"interaction"))reject("INVALID","Configure an existing control using configureInteraction or configureScript");
  if (Object.hasOwn(fields,"id") || Object.hasOwn(fields,"kind")) reject("INVALID", "Object identity is immutable");
  if (name === "topic") {
    const topicId = string(op.topicId, "topicId");
    if (current.kind !== "mindmap" || !Object.hasOwn(current.topics, topicId)) reject("NOT_FOUND", "Unknown map/topic");
    checkBranchLayout(fields.branchStructure);
    const topic = {...current.topics[topicId], ...fields} as Record<string,unknown>;
    if(fields.date===null){
      delete topic.date;
      if(fields.endDate===undefined)delete topic.endDate;
    }
    if(fields.endDate===null)delete topic.endDate;
    if(fields.task===null)delete topic.task;
    if(fields.note===null)delete topic.note;
    put({...current, topics:{...current.topics, [topicId]:topic as Topic}});
  } else {
    if(current.kind==="calendar"&&Object.hasOwn(fields,"holidays")){
      const {holidays,...other}=fields;
      const calendar=editHolidays(current,record(holidays));
      put({...calendar,...other} as BoardObject);
      return;
    }
    if(current.kind==="mindmap")checkMapLayouts(fields);
    const next={...current,...fields};
    if(fields.note===null&&(next.kind==="shape"||next.kind==="connector"))delete next.note;
    put(next as BoardObject);
  }
}

/** Native planning for a script only accepts operations constructed by the host.
 * Staged changes are private until the caller confirms the complete transaction. */
export function planBoardOperations(editor:EditorSession,prior:Transaction,operations:readonly unknown[],base=editor.history):Transaction{
  if(!operations.length)return prior;
  const seed=prior.patches.length?dispatch(base,prior,editor.programmingEnabled).state:base;
  const {patches,assets}=prepare(editor,operations,true,undefined,seed);
  if(assets.length)throw new Error("资源导入需要单独确认");
  return {...prior,patches:[...prior.patches,...patches]};
}
function prepare(editor: EditorSession, input: unknown,detachEdgesOnRemove:boolean,assetFiles?:ReadonlyMap<number,Uint8Array>,seed=editor.history) {
  const doc = seed.doc;
  if (!Array.isArray(input) || !input.length || input.length > 1000) reject("INVALID", "A batch requires 1–1000 operations");
  const operationCount=input.length;
  // Only retain this batch's writes and tombstones. A one-item arrangement
  // should not allocate an entry for every unrelated object on the board.
  const overlay=new Map<string,BoardObject|undefined>();
  const objects={
    get:(id:string)=>overlay.has(id)?overlay.get(id):objectById(doc,id),
    has:(id:string)=>overlay.has(id)?!!overlay.get(id):Object.hasOwn(doc.objects,id),
    set:(id:string,item:BoardObject)=>overlay.set(id,item),
    delete:(id:string)=>overlay.set(id,undefined),
    *values(){
      for(const id of doc.order)if(!overlay.has(id))yield doc.objects[id];
      for(const item of overlay.values())if(item)yield item;
    }
  };
  const patches: Patch[] = [], assets: AssetPayload[] = [];
  let remainingBytes=MAX_TOTAL_ASSET_BYTES,replaySteps=0,replayBytes=0,copiedObjects=0;
  const released = new Set<string>();
  const results:OperationResult[]=[];
  // Derived operations read a validated, private snapshot of all prior operations in this batch.
  let staged = seed, stagedCount = 0, pendingGroups=false;
  function setGroups(members:GroupMembers){
    patches.push({op:"setFlowGroups",members});
    pendingGroups=true;
  }
  function stagedDocument() {
    if (stagedCount < patches.length) {
      staged = dispatch(staged,{label:"CLI",patches:patches.slice(stagedCount)},editor.programmingEnabled).state;
      stagedCount = patches.length;
      pendingGroups=false;
    }
    return staged.doc;
  }
  const put = (value: BoardObject) => {
    for(const asset of objectAssetIds(objects.get(value.id)))released.add(asset);
    objects.set(value.id, value); patches.push({op:"putObject",value});
  };
  function applyEndpointPatches(changes:ReturnType<typeof removedEndpointPatches>){
    for(const patch of changes){
      const linked=patch.op==="putObject"?patch.value.id:patch.id;
      if(editor.isLocked(linked)||editor.isHidden(linked))reject("CONFLICT","An incident connector is locked or hidden: "+linked);
      if(patch.op==="putObject")objects.set(linked,patch.value);else objects.delete(linked);
      patches.push(patch);
    }
  }
  const occupiedBoardId=(key:string)=>objects.has(key)||Object.hasOwn(doc.assets,key)||
    assets.some(asset=>asset.meta.id===key)||Object.hasOwn(doc.flowGroups?.members??{},key);

  function requireCurrentGroup(name:OperationName,op:OperationInput){
    const group=flowGroupOf(pendingGroups?stagedDocument():staged.doc,string(op.id,"object ID"));
    // Read-only trials may follow an instantiation before its group IDs are known.
    if(group!==op.group&&!(name==="previewScript"&&op.group===undefined))
      reject("CONFLICT","Member edits require the current group ID: "+(group??"(none)"));
  }

  function applyChanges(changes:readonly Patch[]){
    for(const change of changes){
      if(change.op==="putObject")put(change.value);
      else patches.push(change);
    }
  }

  function accessibleObjects(){
    const current=stagedDocument(),hidden=editor.hiddenIdsFor(current);
    const available=(key:string)=>!!objectById(current,key)&&!hidden.has(key)&&!editor.isLocked(key);
    return {current,available};
  }

  function planAutomation(name:InteractionName,op:OperationInput,index:number){
    const tools=loadedCommands();
    const current=stagedDocument(),hidden=editor.hiddenIdsFor(current);
    const {changes,report,web}=tools.automationCommand(current,op,id=>!hidden.has(id)&&!editor.isLocked(id));
    if(web?.length)throw Error("网页操作需要在工作台运行，可先使用 previewAutomation 预演");
    applyChanges(changes);
    results.push({index,op:name,...report});
  }

  function planComponent(name:InteractionName,op:OperationInput,index:number){
    const tools=loadedCommands(),{current,available}=accessibleObjects();
    const base={index,op:name};
    if(name==="inspectProgram"){
      results.push({...base,...tools.inspectProgram(current,string(op.id,"component ID"),op,available)});
      return;
    }
    if(name==="inspectComponents"){
      results.push({...base,...tools.inspectComponents(current,op,available)});
      return;
    }
    const id=op.id!==undefined?string(op.id,"component ID"):"";
    const key=op.name!==undefined?string(op.name,"component name"):"";
    const changes=name==="upgradePrograms"?tools.upgradeLegacyPrograms(current,available):name==="defineComponent"?tools.defineComponent(current,id,key,available,op.members,op.labels,op.generic):
      name==="renameComponent"?tools.renameComponent(current,key,string(op.newName,"new component name"),available):
      name==="updateComponent"?tools.updateComponent(current,key,string(op.source,"component source"),available):
      name==="detachComponent"?tools.detachComponent(current,id,available):
      name==="removeComponent"?tools.removeComponent(current,key):tools.editProgram(current,id,op,available);
    applyChanges(changes);
    results.push({...base,...(id?{id}:{}),...(key?{name:key}:{}),changed:changes.length});
  }

  function planLibrary(name:InteractionName,op:OperationInput,index:number){
    const tools=loadedCommands(),{current,available}=accessibleObjects();
    const base={index,op:name};
    if(name==="setModule"||name==="removeModule"){
      const key=string(op.name,"module name");
      const source=name==="setModule"?string(op.source,"module source"):null;
      const tx=tools.libraryPlan(current,key,source,available);
      patches.push(...tx.patches);
      results.push({...base,name:key,changed:!!tx.patches.length});
    }else if(name==="inspectLibrary"){
      results.push({...base,...tools.inspectLibrary(current,op,available)});
    }else if(name==="layoutApps"){
      const {objects:moved,frames:_,...plan}=tools.layoutApps(current,op,available);
      for(const item of moved)put(item);
      results.push({...base,...plan,moved:moved.length});
    }else{
      const id=string(op.id,"application ID");
      if(!available(id))reject("CONFLICT","Expected an accessible application");
      if(name==="inspectApp")results.push({...base,...tools.inspectApp(current,id,op,available)});
      else if(name==="inspectAttachments"){
        results.push({...base,id,...attachmentPage(op,tools.inspectAttachments(current,id,available))});
      }else if(name==="editAttachment"){
        const {patches:changes,line,child,parent}=tools.editAttachment(current,op,available);
        for(const change of changes)put(change.value);
        results.push({...base,id,child,parent,line,updated:changes.length});
      }else{
        if(op.repairTypes!==undefined&&typeof op.repairTypes!=="boolean")reject("INVALID","repairTypes must be boolean");
        const repair=op.repairTypes?tools.repairParameterTypes(current,id,available):undefined;
        const changes=repair?.patches??tools.syncAppParameters(current,id,available);
        for(const change of changes){
          if(change.op!=="putObject")reject("INVALID","Expected parameter changes only");
          put(change.value);
        }
        results.push({...base,id,updated:changes.length,...(repair?{backups:repair.backups}:{})});
      }
    }
  }

  function applyCopy(existing:GroupMembers,copy:string,plan:ReturnType<typeof import("./interaction-commands.ts").instantiateApp>){
    const {objects:added,groups,mapping,automationPatches}=plan;
    if((copiedObjects+=added.length)>1000)reject("TOO_LARGE","A batch supports up to 1000 copied application objects");
    const groupIds=Object.keys(groups),group=groupIds.find(key=>groups[key].includes(copy));
    for(const item of added)put(item);
    if(groupIds.length)setGroups({...existing,...groups});
    patches.push(...automationPatches??[]);
    return {mapping,groupIds,...(group?{group}:{})};
  }

  function planInsertComponent(op:OperationInput,index:number){
    const tools=loadedCommands(),{current,available}=accessibleObjects();
    const plan=tools.insertComponent(current,op,available);
    const {id,x,y}=plan;
    const report=applyCopy(current.flowGroups?.members??{},String(op.newId),plan);
    results.push({index,op:"insertComponent",name:op.name,id,newId:op.newId,linked:op.linked===true,...report,x,y});
  }

  function planInstantiateApp(op:OperationInput,index:number){
    const tools=loadedCommands();
    let current=stagedDocument();
    const hidden=editor.hiddenIdsFor(current),existing=current.flowGroups?.members??{};
    const id=string(op.id,"application ID"),copy=string(op.newId,"new application ID");
    const available=(key:string)=>!!objectById(current,key)&&!hidden.has(key)&&!editor.isLocked(key);
    if(!isId(id)||!Object.hasOwn(current.objects,id))reject("NOT_FOUND","Unknown application ID: "+id);
    if(!available(id))reject("CONFLICT","Source application is locked or hidden");
    newId(copy,"application",key=>objects.has(key)||Object.hasOwn(current.assets,key)||Object.hasOwn(existing,key));
    if((op.x===undefined)!==(op.y===undefined))reject("INVALID","Supply both x and y, or omit both for automatic placement");
    if(op.avoid!==undefined&&typeof op.avoid!=="boolean")reject("INVALID","avoid must be boolean");
    const auto=op.x===undefined;
    if(auto&&op.avoid===false)reject("INVALID","Explicit x and y required for avoid:false");
    if(!auto&&!op.avoid&&(op.direction!==undefined||op.gap!==undefined))reject("INVALID","Set avoid:true for gap or direction with explicit coordinates");
    // Legacy callers requested a live link to a button. Promote on explicit
    // opt-in so even old batches now get a durable board-owned definition.
    if(op.linked===true&&!current.objects[id].interaction?.definition){
      let n=1;
      while(current.componentDefinitions?.["组件"+n])n++;
      const changes=tools.defineComponent(current,id,"组件"+n,available,op.members);
      applyChanges(changes);
      current=stagedDocument();
    }
    const position=auto||op.avoid?tools.placeApp(current,op,available):undefined;
    const report=applyCopy(existing,copy,tools.instantiateApp(current,{...op,...position},available));
    results.push({index,op:"instantiateApp",id,newId:copy,linked:op.linked===true,
      ...(op.linked?{definition:current.objects[id].interaction?.definition}:{}),...report,...position});
  }

  function planControl(name:InteractionName,op:OperationInput,index:number){
    requireCurrentGroup(name,op);
    const tools=loadedCommands();
    if(name==="previewScript"&&Array.isArray(op.steps)&&(replaySteps+=op.steps.length)>128)
      reject("TOO_LARGE","A batch supports up to 128 replay steps. Split the trials.");
    const {current,available}=accessibleObjects();
    if(name==="control")newId(string(op.id,"id"),"control",key=>objects.has(key)||Object.hasOwn(current.assets,key)||Object.hasOwn(current.flowGroups?.members??{},key));
    const result=tools.interactionOperation(current,op,put,available,
      (prior,ops)=>planBoardOperations(editor,prior,ops,staged),tx=>dispatch(staged,tx).changeSet);
    if(name==="previewScript"&&"frames" in result&&
      (replayBytes+=new TextEncoder().encode(JSON.stringify(result.frames)).length)>512*1024)
      reject("TOO_LARGE","Replay output exceeds 512 KiB. Reduce steps or watch fewer objects.");
    results.push({index,op:name,...result});
  }

  function planInteraction(name:InteractionName,op:OperationInput,index:number){
    switch(name){
      case "setVariables": case "setProgram": case "setJSModule":
      case "inspectAutomation": case "previewAutomation": case "runAutomation":
        return planAutomation(name,op,index);
      case "renameComponent": case "upgradePrograms": case "inspectProgram": case "inspectComponents":
      case "setEvent": case "setParameters": case "defineComponent": case "updateComponent":
      case "removeComponent": case "detachComponent":
        return planComponent(name,op,index);
      case "setModule": case "removeModule": case "inspectLibrary": case "layoutApps":
      case "inspectApp": case "syncAppParameters": case "inspectAttachments": case "editAttachment":
        return planLibrary(name,op,index);
      case "insertComponent": return planInsertComponent(op,index);
      case "instantiateApp": return planInstantiateApp(op,index);
      default: return planControl(name,op,index);
    }
  }

  function planGroup(name:"groupObjects"|"ungroup"|"transformGroup",op:OperationInput,index:number){
    const current=stagedDocument(),rows=current.flowGroups?.members??{},groupId=string(op.groupId,"group ID");
    if(name==="groupObjects")return setGroups(planNewGroup(current,rows,groupId,op));
    if(!Object.hasOwn(rows,groupId))reject("NOT_FOUND","Unknown group: "+groupId);
    if(name==="ungroup")return setGroups(dissolvedMembers(current,[groupId]));
    const changed=planGroupTransform(editor,current,groupId,op);
    for(const item of changed.values())put(item);
    results.push({index,op:name,groupId,changedIds:[...changed.keys()]});
  }

  function planLocks(name:"setLocked"|"setGroupLocked",op:OperationInput){
    if(operationCount!==1||typeof op.locked!=="boolean")reject("INVALID","Submit "+name+" alone with a boolean locked");
    const group=name==="setGroupLocked"?string(op.groupId,"group ID"):undefined;
    if(group!==undefined&&!Object.hasOwn(doc.flowGroups?.members??{},group))reject("NOT_FOUND","Unknown group: "+group);
    const ids=group===undefined?selectedObjectIds(doc,op).ids:groupUnit(doc,group),next=new Set(doc.layerLocks?.ids);
    for(const id of ids)if(op.locked)next.add(id);else next.delete(id);
    patches.push({op:"setLocks",ids:[...next]});
  }

  function planInsert(name:"table"|"card"|"flowchart"|"mindmap",op:OperationInput,index:number){
    if(name==="table"){
      const id=newId(string(op.id,"table ID"),"table",occupiedBoardId);
      const table=reportTable(id,op);
      put(table);
      results.push({index,op:name,id,width:table.width,height:table.height,rows:table.cells.length,cols:table.cells[0].length});
      return;
    }
    if(name==="card"){
      const card=planCard(op,occupiedBoardId);
      put(card);
      results.push({index,op:name,id:card.id,width:card.width,height:card.height});
      return;
    }
    if(name==="flowchart"){
      const plan=planCanvasFlow(stagedDocument(),op);
      for(const generated of plan.operations)planOperation(generated,index);
      results.push({index,op:name,...plan.report});return;
    }
    const map=planMindMap(editor,stagedDocument(),op);
    put(map);
    results.push({index,op:name,id:map.id,rootId:map.rootId,...(op.density===undefined?{}:{density:mindDensity(map)})});
  }

  function addAsset(name:"addImage"|"addAttachment",op:OperationInput,index:number,value:OperationInput){
    const assetId = string(op.assetId, "assetId"), local = assetFiles?.get(index);
    const image=name==="addImage",limit=image?Math.min(remainingBytes,MAX_IMAGE_BYTES):remainingBytes;
    if (value.assetId!==assetId||(image?value.kind!=="image"&&value.kind!=="shape":value.kind!=="attachment"||!validAttachmentName(value.name)))
      reject("INVALID","Expected a matching assetId and "+(image?"image or shape":"attachment with a valid filename"));
    if(Object.hasOwn(doc.assets,assetId)||assets.some(item=>item.meta.id===assetId))reject("CONFLICT","Asset already exists: "+assetId);
    const data=local!==undefined?"":op.base64;
    if(typeof data!=="string"||data.length>Math.ceil(limit/3)*4)reject("INVALID","Invalid or oversized Base64 asset");
    const bytes=local??(typeof Uint8Array.fromBase64==="function"?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),c=>c.charCodeAt(0)));
    if(bytes.length>limit)reject("TOO_LARGE","Asset exceeds the image or batch limit");
    remainingBytes-=bytes.length;
    let meta:AssetPayload["meta"];
    if(image){
      const {width,height,mime}=inspectImage(bytes);
      meta={id:assetId,pixelWidth:width,pixelHeight:height,mime};
    }else{
      meta={id:assetId,mime:FILE_ASSET_MIME,byteLength:bytes.length};
      value={...fileFrame(value.name as string,bytes.length),...value};
    }
    assets.push({meta,bytes});patches.push({op:"putAsset",value:meta});
    return value;
  }

  function planCreate(name:"create"|"addImage"|"addAttachment",op:OperationInput,index:number){
    let value = record(op.value);
    if(value.kind==="mindmap")checkMapLayouts(value);
    if(Object.hasOwn(value,"taskLinks"))reject("INVALID","Use taskLink to link native tasks");
    if(Object.hasOwn(value,"interaction"))reject("INVALID","Create standalone controls using control and bind tables with mapRecords");
    const id = string(value.id, "object ID");
    if (objects.has(id)) reject("INVALID", "Object already exists: " + id);
    if(name!=="create")value=addAsset(name,op,index,value);
    put(value as BoardObject);
  }

  function planEdit(name:"moveTopic"|"remove"|"fitTableRows"|"cell"|"topic"|"update",op:OperationInput,index:number){
    requireCurrentGroup(name,op);
    if(name==="moveTopic")return planMoveTopic(stagedDocument(),op,put);
    const id = string(op.id, "object ID"), current = objects.get(id);
    if (!current) reject("NOT_FOUND", "Unknown object: " + id);
    if(editor.isLocked(id)||editor.isHidden(id))reject("CONFLICT","The target is locked or hidden: "+id);
    if (name === "remove") {
      if(detachEdgesOnRemove)applyEndpointPatches(removedEndpointPatches(stagedDocument(),new Set([id]),editor.deleteConnectedLines));
      for(const asset of objectAssetIds(current))released.add(asset);
      objects.delete(id); patches.push({op:"removeObject", id}); return;
    }
    if(name==="fitTableRows"){
      if(current.kind!=="table")reject("INVALID","Expected a table: "+id);
      // Validate any earlier raw cell or geometry changes before measuring them.
      const table=stagedDocument().objects[id];
      if(table.kind!=="table")reject("INVALID","Expected a table: "+id);
      const next=fitTableRows(table);
      if(next!==table)put(next);
      results.push({index,op:name,id,width:next.width,height:next.height,previousHeight:table.height});
      return;
    }
    if (name === "cell") {
      const {row,col,text}=op;
      if (current.kind!=="table") reject("INVALID","Expected a table: "+id);
      if (typeof row!=="number"||typeof col!=="number"||!withinTable(current,{row,col}))
        reject("INVALID","Expected a zero-based row and col in the table");
      if (typeof text!=="string"||text.length>MAX_CELL_TEXT) reject("INVALID","Invalid cell text");
      const next=changeCells(current,cellRange({row,col}),cell=>text===cell.text?cell:{...cell,text});
      if(next!==current)put(next);
      return;
    }
    planUpdate(current,name,op,put);
  }

  function planOperation(raw:unknown,index:number):void {
    const op=record(raw),name=string(op.op,"op");
    if(!hasOperation(operationFields,name))reject("INVALID","Unknown operation: " + name);
    keys(op, ["op", ...operationFields[name]]);
    if(!editor.programmingEnabled)checkProgrammingDisabled(name,op);
    if(hasOperation(interactionFields,name))return planInteraction(name,op,index);
    if(hasOperation(structureFields,name)){
      requireCurrentGroup(name,op);
      const current=stagedDocument();
      const result=planStructure(editor,current,name,op,put,next=>
        applyEndpointPatches(removedTopicEndpointPatches(current,next,detachEdgesOnRemove&&editor.deleteConnectedLines)));
      results.push({index,op:name,...result});
      return;
    }
    if(name==="groupObjects"||name==="ungroup"||name==="transformGroup")return planGroup(name,op,index);
    if(name==="setLocked"||name==="setGroupLocked")return planLocks(name,op);
    if(name==="table"||name==="card"||name==="flowchart"||name==="mindmap")return planInsert(name,op,index);
    if(name==="create"||name==="addImage"||name==="addAttachment")return planCreate(name,op,index);
    if (name === "arrange") {
      const {plan,result}=planIdArrangement(editor,stagedDocument(),op);
      if(plan.kind==="order")patches.push({op:"setOrder",ids:plan.order});
      if(plan.kind==="move")for(const item of plan.objects.values())put(item);
      results.push({index,op:name,...result});
      return;
    }
    if (name === "layoutFlow") {
      for (const node of planSelectedFlow(editor,stagedDocument(),op)) put(node);
      return;
    }
    if (name === "order") {
      if (!Array.isArray(op.ids)) reject("INVALID", "Expected order.ids");
      patches.push({op:"setOrder", ids:op.ids}); return;
    }
    if (name === "groups") { setGroups(record(op.members) as GroupMembers);return; }
    if (name === "theme") { patches.push({op:"setTheme", theme:string(op.theme,"theme")}); return; }
    planEdit(name,op,index);
  }

  for(const [index,raw] of input.entries()){
    try{
      planOperation(raw,index);
      if(isRecord(raw)&&raw.op==="taskLink"){
        const linked=stagedDocument();
        // A later operation in the same batch must see the reconciled peers.
        for(const id of linked.order)if(linked.objects[id]!==doc.objects[id]&&(linked.objects[id].taskLinks||objects.get(id)?.taskLinks))objects.set(id,linked.objects[id]);
      }
    }catch(error){
      const source=error instanceof DocumentValidationError?issueOperation(error,input,index):-1;
      throw operationError(error,source<0?index:source);
    }
  }
  if (released.size) {
    excludeReferencedAssets(released,objects.values(),stagedDocument().componentDefinitions);
    for (const id of released) patches.push({op:"removeAsset",id});
  }
  if(input.some(o=>isRecord(o)&&o.op==="taskLink")){
    const final=stagedDocument();
    for(const id of final.order)if(final.objects[id]!==doc.objects[id]&&(final.objects[id].taskLinks||doc.objects[id]?.taskLinks))put(final.objects[id]);
  }
  return {patches, assets, results};
}

export function readBoard(doc: BoardDocument, query: Record<string, unknown> = {}) {
  keys(query, ["id", "kind", "map"]);
  if (Object.keys(query).length > 1) reject("INVALID", "Choose one inspect filter");
  if (query.id !== undefined) return objectById(doc, string(query.id,"id")) ?? reject("NOT_FOUND","Unknown object");
  if (query.kind !== undefined) {
    if (!["shape","connector","mindmap","text","image","attachment","ink","path","table","calendar","gantt","timer","section"].includes(string(query.kind,"kind"))) reject("INVALID","Unknown object kind");
    return doc.order.map(id => doc.objects[id]).filter(item => item.kind === query.kind);
  }
  if (query.map === undefined) return doc;
  const map = objectById(doc, string(query.map,"map"));
  if (map?.kind !== "mindmap") reject("NOT_FOUND", "Unknown mind map");
  const rows = Array.from(walkTopics(map),({topic,parentId,depth})=>({parent:parentId,depth,...topic}));
  return {id:map.id, rootId:map.rootId, topics:rows};
}
export function executeBatch(editor: EditorSession, vault: AssetVault, operations: unknown, label = "CLI 批量编辑",
  options:{detachEdgesOnRemove?:boolean;assetFiles?:ReadonlyMap<number,Uint8Array>}={}) {
  const {patches, assets, results} = prepare(editor, operations,Boolean(options.detachEdgesOnRemove),options.assetFiles);
  const tx = {label, patches};
  let retainAssets=false;
  try{
    const result=editor.commitBatchEdit(tx,editor.generation,()=>{
      retainAssets=true;
      for(const item of assets)vault.add(item);
    });
    if(result==="conflict")reject("CONFLICT","The editor is busy or the edit touches protected layers");
    return {changed:result==="committed",results};
  }catch(error){
    if(error instanceof DocumentValidationError&&Array.isArray(operations)){
      const index=issueOperation(error,operations);
      if(index>=0)throw operationError(error,index);
    }
    throw error;
  }finally{
    if(retainAssets)vault.retain(referencedAssetIds(editor));
  }
}
export function commitBatch(editor:EditorSession,vault:AssetVault,operations:unknown,label?:string):boolean {
  return executeBatch(editor,vault,operations,label).changed;
}
