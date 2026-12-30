import {MAX_OWNER_LENGTH,MAX_PREDECESSORS} from "../core/topic-task.ts";
import {GANTT_TEXT_LIMIT} from "../core/gantt.ts";
import {MAX_CELL_TEXT,MAX_TABLE_AXIS} from "../core/table.ts";
import {textFamilies} from "../core/text-style.ts";
import {MIND_DENSITIES,MIND_LAYOUTS,MAX_ELEMENT_NOTE} from "../core/document.ts";
import {MAX_CARD_TEXT,MAX_CALCULATOR_TITLE} from "../core/card.ts";
import {MAX_HOLIDAY_NAME} from "../core/calendar.ts";
import {drawingShapes,flowDirections} from "../features/flow-drawing-model.ts";
import {MAX_LABEL_LENGTH,MAX_TOPIC_LENGTH} from "../features/plain-text.ts";
import {arrangeCommands} from "../features/arrange.ts";

/** The page, WebMCP registration and local MCP transport share these JSON Schema definitions. */
export type ToolSchema={
  type?:string|readonly string[];description?:string;enum?:readonly string[];const?:string;pattern?:string;
  properties?:Record<string,ToolSchema>;required?:readonly string[];additionalProperties?:boolean|ToolSchema;
  items?:ToolSchema;oneOf?:readonly ToolSchema[];uniqueItems?:boolean;
  minimum?:number;maximum?:number;minItems?:number;maxItems?:number;minLength?:number;maxLength?:number;
};
const schemaObject=(properties:Record<string,ToolSchema>,required:string[]=[]):ToolSchema=>({
  type:"object",properties,required,additionalProperties:false,
});
const choice=(...values:string[]):ToolSchema=>({type:"string",enum:values});
const mapLayout=choice(...MIND_LAYOUTS);
const branchStructure=schemaObject({layout:mapLayout,options:{type:"object"}},["layout"]);
const mapDensity={...choice(...MIND_DENSITIES),description:"Only on left, right and balanced mind maps. Omit to preserve the current profile."};
const text=(maxLength:number):ToolSchema=>({type:"string",maxLength});
const stableId:ToolSchema={type:"string",pattern:"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$",description:"Stable document ID."};
const ids:ToolSchema={type:"array",items:stableId,minItems:1,maxItems:100,uniqueItems:true};
const integer:ToolSchema={type:"integer"},size:ToolSchema={type:"integer",minimum:1};
const index:ToolSchema={type:"integer",minimum:0};
const point=schemaObject({x:integer,y:integer},["x","y"]);
const write={
  baseRevision:{type:"string",minLength:1,maxLength:160,description:"Exact revision from canvas_read or the last successful write."},
  operationId:{...stableId,description:"Unique request ID. Reuse the same ID and identical arguments when retrying."},
};
const shape=choice("rect","diamond","triangle"),port=choice("north","east","south","west");
const label=text(MAX_LABEL_LENGTH);
const labelFontSize:ToolSchema={type:"integer",minimum:8,maximum:72,description:"Native node or edge label size in world pixels at 100% zoom."};
const labelDirection=choice("horizontal","vertical");
const nodeFields={id:stableId,label,labelFontSize,labelDirection,shape,width:size,height:size,fill:text(128),stroke:text(128)};
const edgeFields={id:stableId,from:stableId,to:stableId,fromPort:port,toPort:port,label,labelFontSize,
  routing:choice("straight","orthogonal","curve"),arrow:choice("none","start","end","both"),stroke:text(128)};
const op=(name:string,fields:Record<string,ToolSchema>,required:string[])=>schemaObject({op:{const:name},...fields},["op",...required]);
const endpoint:ToolSchema={oneOf:[
  schemaObject({kind:{const:"anchor"},objectId:stableId,topicId:stableId,portId:port},["kind","objectId","portId"]),
  schemaObject({kind:{const:"anchor"},objectId:stableId,relative:{
    ...schemaObject({x:{type:"number"},y:{type:"number"}},["x","y"]),
    description:"Local x/y fractions (0–1) on a box, or world-unit offsets from at for ink and paths."
  }},["kind","objectId","relative"]),
  schemaObject({kind:{const:"anchor"},objectId:stableId,along:{type:"number",minimum:0,maximum:1,
    description:"Fraction along another connector from start to end. Cycles are invalid."}},["kind","objectId","along"]),
  schemaObject({kind:{const:"free"},point},["kind","point"]),
]};
const note:ToolSchema={type:["string","null"],maxLength:MAX_ELEMENT_NOTE,minLength:1,description:"Nonblank note or null to clear."};
const holidays:ToolSchema={type:"object",additionalProperties:{type:["string","null"],maxLength:MAX_HOLIDAY_NAME},
  description:"Calendar only. Merge date labels by YYYY-MM-DD independently of schedules. Set a single-line label or clear it with an empty string or null."};
const updateFields:ToolSchema={type:"object",properties:{at:point,origin:point,width:size,height:size,labelFontSize,labelDirection,from:endpoint,to:endpoint,note,holidays,layout:mapLayout},
  description:"Changed native fields only, e.g. {label}, {at:{x,y}} or {text}. To rewire a connector, set from or to to {kind:'anchor',objectId,portId}. For a mind-map port, use the map as objectId, add topicId, and choose east or west. Use canvas_read detail full to inspect other fields."};
const group={...stableId,description:"Immediate parent group ID from context. Required for a grouped object."};
const nativeObject:ToolSchema={type:"object",required:["id","kind"],properties:{id:stableId,layout:mapLayout,
  topics:{type:"object",additionalProperties:{type:"object",properties:{branchStructure}}},
  kind:choice("shape","connector","text","mindmap","ink","image","attachment","path","table","calendar","gantt","timer","section")},
  description:"Complete native object. Inspect a similar object with detail:full. Supply a fresh id and preserve required geometry and references."};
const configFields:ToolSchema={type:"object",required:["version","kind"],
  description:"Native Interaction. v1 basic, v2 extended scripts. Standalone components only. V2 script accepts object(name), cell(table,1,1), or first-line bind(object(name).field) with quoted names. Change can watch own value. Use settings.variant, layout, hideLabel, size, feedback. Optional settings.fieldStyle (line/filled/stacked) combines with input variants such as email. Discover styles with canvas_read detail:status script:variants or variants.text."};
const recordTarget=schemaObject({id:stableId,topicId:stableId},["id"]);
const cellPoint={id:stableId,row:index,col:index};
const scalar:ToolSchema={type:["string","number","boolean","null"],maxLength:16384};
const trialKey:ToolSchema={type:"string",pattern:"^(?:[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}|@[a-zA-Z][a-zA-Z0-9_]{0,47})$"};
const sheetTime:ToolSchema={type:"number",minimum:0,maximum:3600};
export const appSnapshotSchema=schemaObject({
  owner:{...stableId,description:"ID of a saved app, instance, timeline button or JS/TS program owner. JS/TS runs independent frame events only."},
  times:{type:"array",minItems:1,maxItems:12,items:sheetTime,description:"Seconds, in output order. Use [0] for an app without a clock."},
  columns:{type:"integer",minimum:1,maximum:4,description:"Contact sheet columns. Omit to fit the common world bounds."},
  maxEdge:{type:"integer",minimum:128,maximum:2048,description:"Maximum width or height in pixels for the entire PNG."},
  world:{...schemaObject({x:integer,y:integer,width:size,height:size},["x","y","width","height"]),
    description:"Optional fixed world rectangle for all tiles. Default fits visible content across samples."},
  playing:{type:"boolean",description:"Sample as playing (default for clocked apps) or paused."},
  events:{type:"array",maxItems:16,description:"App only. Isolated inputs, applied at or before each sample. Absolute seconds, default zero. No persisted writes.",
    items:schemaObject({event:{...trialKey,description:"press, reset, subscribed ID or @alias."},value:text(12000),time:sheetTime},["event"])}
},["owner","times"]);
const assertions=schemaObject({
  state:{type:"object",additionalProperties:scalar,description:"Subset of the current application's state, compared after the event."},
  objects:{type:"object",additionalProperties:{type:"object",additionalProperties:scalar},
    description:"Object ID or whole-object alias to expected fields, e.g. {caption:{text:'2'},button:{disabled:true}}. ID wins. Use @alias to select a local binding. Also accepts visible, value, x, y, width, height, rotation and fill."},
  plannedWrites:index
});
const trialSteps:ToolSchema={type:"array",minItems:1,maxItems:32,
  description:"App or timeline. Ordered samples from a fresh instance. Event before sample. Failed expectations reject the batch. No saved edits.",
  items:schemaObject({time:{type:"number",minimum:0,maximum:3600,description:"Seconds. Default previous time or zero."},
    playing:{type:"boolean"},event:{...trialKey,description:"app only: press, reset, subscribed control ID or alias. Use @alias to target this instance."},value:text(12000),expect:assertions})};
const assetFields={assetId:stableId,base64:{type:"string",description:"Original Base64 without data URL prefix. Desktop arguments are limited to 1 MiB. Use disk file operations for large inputs."}};
const objectIds:ToolSchema={type:"array",items:stableId,minItems:1,uniqueItems:true};
const cellStyle=schemaObject({
  fontFamily:choice(...textFamilies),fontSize:{type:"number",minimum:6,maximum:160},
  fontWeight:{type:"integer",description:"400, 500, 600 or 700"},align:choice("left","center","right"),
  color:{type:"string",pattern:"^(auto|#[0-9a-fA-F]{6})$"},background:{type:"string",pattern:"^(transparent|#[0-9a-fA-F]{6})$"},
  italic:{type:"boolean"},strike:{type:"boolean"},underline:{type:"boolean"},
});
const tableCell:ToolSchema={...schemaObject({text:text(MAX_CELL_TEXT),style:cellStyle},["text"]),
  type:["string","object"],maxLength:MAX_CELL_TEXT,description:"String or {text,style}. Per-cell style overrides header and table style."};
const editOperation:ToolSchema={oneOf:[
  op("create",{value:nativeObject},["value"]),
  op("addImage",{...assetFields,value:{...nativeObject,description:"Native image or ordinary shape, with matching assetId. Preserve original animated bytes."}},["assetId","base64","value"]),
  op("addAttachment",{...assetFields,value:{...nativeObject,description:"attachment with matching assetId, name including extension and at. Omit dimensions for default file preview size."}},["assetId","base64","value"]),
  op("groups",{members:{type:"object",additionalProperties:{type:"array",minItems:2,uniqueItems:true,items:stableId},
    description:"Replace ALL groups. Read context kind:group first. Map each group ID to direct members, including subgroups. Omit sections and bound lines."}},["members"]),
  op("groupObjects",{groupId:stableId,members:{...objectIds,minItems:2,description:"Sibling object or subgroup IDs. Creates one group without replacing other groups. Exclude sections and bound lines."}},["groupId","members"]),
  op("ungroup",{groupId:{...stableId,description:"Dissolve this group only, preserving subgroups."}},["groupId"]),
  op("transformGroup",{groupId:stableId,scale:{type:"number",minimum:0.01,maximum:100,description:"Relative uniform scale around the current group bounds center."},
    degrees:{type:"number",description:"Relative clockwise rotation."},dx:integer,dy:integer},["groupId"]),
  op("setGroupLocked",{groupId:stableId,locked:{type:"boolean",description:"Submit alone. Set saved locks on all descendants and internal connectors. Unlock only on explicit request."}},["groupId","locked"]),
  op("setLocked",{ids:{...objectIds,description:"Explicit object IDs. Use group.objectIds to include nested members and internal connectors."},
    locked:{type:"boolean",description:"Save or remove project locks. Must be the only operation in the batch."}},["ids","locked"]),
  op("arrange",{ids:objectIds,command:choice(...arrangeCommands),group:stableId,gap:{...index,description:"Fixed gap for distribute-x/y or stack-x/y. Size and stack commands use the first selected frame as the size reference."}},["ids","command"]),
  op("layoutFlow",{ids:objectIds,group:stableId},["ids"]),
  op("addDownstream",{id:stableId,nodeId:stableId,connectorId:stableId,group},["id"]),
  op("order",{ids:{type:"array",items:stableId,uniqueItems:true,description:"All object IDs in bottom-to-top order."}},["ids"]),
  op("theme",{theme:{type:"string",minLength:1,description:"Board drawing styles include paper (default), fineline, manuscript, sketch, press, block, mist, blueprint, ink and marker. Tables, Gantt and interactive controls stay unchanged."}},["theme"]),
  op("table",{id:stableId,x:integer,y:integer,width:size,
    cells:{type:"array",minItems:1,maxItems:MAX_TABLE_AXIS,description:"Native table. Equal row lengths, 10000 cells total. Rows grow to fit.",
      items:{type:"array",minItems:1,maxItems:MAX_TABLE_AXIS,items:tableCell}},
    style:cellStyle,headerStyle:{...cellStyle,description:"Style the first supplied row. No separate header shapes."},
    minRowHeight:{...size,description:"Minimum row height before wrapping, default 32."},
    rowHeights:{type:"array",minItems:1,maxItems:MAX_TABLE_AXIS,items:size,description:"Instead of minRowHeight, set a minimum per row including the header."},
    columnWeights:{type:"array",minItems:1,maxItems:MAX_TABLE_AXIS,items:{type:"number"},description:"Positive proportions, one per column."}},
    ["id","x","y","width","cells"]),
  op("fitTableRows",{id:{...stableId,description:"Grow existing rows to fit wrapped cell text. Check for collisions below."},group},["id"]),
  op("card",{id:stableId,x:integer,y:integer,kind:choice("sticky","markdown","calculator"),title:{...text(MAX_CALCULATOR_TITLE),description:"Single-line title for calculator only."},text:{...text(MAX_CARD_TEXT),
    description:"Literal sticky text, Markdown with optional LaTeX or one calculator expression or local assignment per line. Height fits content."},
    width:{...size,minimum:84,description:"World width. Minimum 84 for sticky, 160 for markdown, 336 for calculator."},
    fill:{type:"string",pattern:"^(#[0-9a-fA-F]{6}|transparent)$",description:"Use transparent for a borderless sticky."}},
    ["id","kind","x","y","text"]),
  op("mindmap",{id:stableId,rootId:stableId,x:integer,y:integer,markdown:text(100000),layout:mapLayout,density:mapDensity},["id","x","y","markdown"]),
  op("addTopic",{id:stableId,topicId:stableId,group,newId:stableId,relation:choice("child","sibling"),text:text(MAX_TOPIC_LENGTH)},["id","topicId","relation"]),
  op("deleteTopic",{id:stableId,topicId:stableId,group},["id","topicId"]),
  op("moveTopic",{id:stableId,topicId:stableId,group,targetId:stableId,place:choice("child","before","after"),side:choice("left","right")},["id","topicId","targetId","place"]),
  op("setMapLayout",{id:stableId,group,layout:mapLayout,density:mapDensity},["id","layout"]),
  op("setBranchSide",{id:stableId,topicId:stableId,group,side:choice("left","right")},["id","topicId","side"]),
  op("control",{id:stableId,x:integer,y:integer,width:size,height:size,label,config:configFields},["id","x","y","label","config"]),
  op("upgradePrograms",{},[]),
  op("setVariables",{id:stableId,data:{type:"object"},defaults:{type:"object"},bindings:{type:"object"},reset:{type:"boolean"}},[]),
  op("setJSModule",{name:text(80),source:text(65536)},["name","source"]),
  op("setProgram",{id:stableId,refs:{type:"object",additionalProperties:stableId},language:choice("js","ts"),event:text(64),source:text(65536),modules:{type:"object",additionalProperties:text(65536)}},["source"]),
  op("inspectAutomation",{id:stableId,includeSource:{type:"boolean"},includeValues:{type:"boolean"}},[]),
  ...["previewAutomation","runAutomation"].map(name=>op(name,{id:stableId,event:text(64),value:{},time:{type:"number",minimum:0},watch:{...ids,maxItems:32}},[])),
  op("renameComponent",{name:text(48),newName:text(48)},["name","newName"]),
  op("defineComponent",{id:stableId,name:text(48),generic:{type:"boolean"},labels:{type:"object",additionalProperties:text(64)},members:{...ids,minItems:0,maxItems:1000}},["id","name"]),
  op("updateComponent",{name:text(48),source:text(16384)},["name","source"]),
  op("detachComponent",{id:stableId},["id"]),
  op("removeComponent",{name:text(48)},["name"]),
  op("inspectComponents",{name:text(48),includeSource:{type:"boolean"}},[]),
  op("insertComponent",{name:text(48),newId:stableId,x:integer,y:integer,
    linked:{type:"boolean",description:"Opt in to script updates from this definition. Data and layout stay local."},
    parameters:{type:"object",additionalProperties:{type:["string","number","boolean"],maxLength:1024}}},["name","newId"]),
  op("inspectProgram",{id:stableId,event:text(48),includeSource:{type:"boolean"}},["id"]),
  op("setParameters",{id:stableId,parameters:{type:"object",additionalProperties:{type:["string","number","boolean"],maxLength:1024}}},["id","parameters"]),
  op("setEvent",{id:stableId,event:text(48),body:{type:"string",maxLength:16384,description:"Only the body of one on event. Empty removes it. Editing detaches this placement."}},["id","event","body"]),
  op("setModule",{name:text(48),source:{...text(16384),description:"Board-local fn and action declarations, optionally preceded by use library(\"name\"). No button needed."}},["name","source"]),
  op("removeModule",{name:text(48)},["name"]),
  op("inspectLibrary",{name:text(48),includeSource:{type:"boolean",description:"Only for a named module. Omit to read usage without code."}},[]),
  op("inspectApp",{id:stableId,query:text(160),offset:{type:"integer",minimum:0,maximum:1000},
    limit:{type:"integer",minimum:0,maximum:100,description:"Default 12. Use 0 for bounds and compatibility only."}},["id"]),
  op("inspectAttachments",{id:stableId,child:stableId,offset:{type:"integer",minimum:0},
    limit:{type:"integer",minimum:1,maximum:100,description:"Return frame.attach links with line numbers. Default 16."}},["id"]),
  op("editAttachment",{id:stableId,child:{...stableId,description:"Child member object ID, not alias."},parent:stableId,
    line:{type:"integer",minimum:1,description:"Guard existing frame.attach by its source line."},
    x:{type:"number",minimum:-100000,maximum:100000},y:{type:"number",minimum:-100000,maximum:100000},
    anchorX:{type:"number",minimum:-100000,maximum:100000},anchorY:{type:"number",minimum:-100000,maximum:100000},
    remove:{type:"boolean",description:"Detach with id,child and optional line only. New link requires parent,x,y."}},["id","child"]),
  op("syncAppParameters",{id:stableId,repairTypes:{type:"boolean",description:"Explicit type repair for one conflicting instance only. Back up old values as nameLocal, use the original defaults. Omit to only fill missing defaults."}},["id"]),
  op("layoutApps",{ids,layout:choice("row","column","grid"),columns:{type:"integer",minimum:1,maximum:100},
    gap:{type:"integer",minimum:0,maximum:2000},align:choice("start","center","end"),x:integer,y:integer,
    avoid:{type:"boolean",description:"Default true. Move whole applications and groups together to avoid other objects."}},["ids"]),
  op("instantiateApp",{id:{...stableId,description:"Source app owner button, even inside a group."},newId:stableId,x:integer,y:integer,
    direction:choice("right","down"),gap:{type:"integer",minimum:0,maximum:2000},
    avoid:{type:"boolean",description:"Omit both x and y for automatic placement. With explicit coordinates use true to avoid overlaps."},
    members:{...ids,minItems:0,maxItems:1000,description:"Extra object IDs. Local aliases, complete groups and internal connectors are included automatically. Maximum 1000 objects total."},
    parameters:{type:"object",additionalProperties:{type:["string","number","boolean"],maxLength:1024},description:"Override declared parameters only. Keep each parameter's original type."},
    linked:{type:"boolean",description:"Independent by default. True uses a saved definition or creates one automatically. x/y locate the copy's owner button. Returns source-to-copy object mapping and group IDs."}},
    ["id","newId"]),
  op("configureScript",{id:stableId,group,config:{...configFields,required:["version","kind","script"]}},["id","config"]),
  op("previewScript",{id:stableId,group,steps:trialSteps,
    checksOnly:{type:"boolean",description:"App or timeline with explicit steps and no watch. Return checkedSteps and plannedWrites without frames. Failed checks still identify the step and field."},
    watch:{...ids,items:trialKey,maxItems:8,description:"Object IDs or whole-object aliases. IDs take precedence. Use @alias for this instance. Preserves keys."},clicked:schemaObject(cellPoint,["id","row","col"]),
    selection:schemaObject({...cellPoint,endRow:index,endCol:index},["id","row","col","endRow","endCol"])},["id"]),
  op("reviewRecords",{id:stableId,group,offset:index,limit:{type:"integer",minimum:1,maximum:100},
    choices:{type:"array",minItems:1,maxItems:256,description:"Omit to list differences. Reuse stable cell references at the same revision. use=task refreshes the cell, use=cell updates a task from a two-way cell.",
      items:schemaObject({cell:{type:"object",required:["id"]},use:choice("task","cell"),taskGroup:group},["cell","use"])}},["id"]),
  op("mapRecords",{id:stableId,group,taskGroup:group,matchBy:choice("text","id","note","tags"),row:index,col:index,rows:{type:"array",items:index,minItems:1,maxItems:256,uniqueItems:true},
    action:choice("bind","tasks","records","nodes","match","column","unlink","restore","refresh"),
    mode:{...choice("both","read","push","import","export"),description:"both: task first, bidirectional. push: cell first, bidirectional. read: task to cell. import/export: one-time cell to task/task to cell."},
    task:recordTarget,template:recordTarget,keyCol:index,end:index,x:integer,y:integer,
    labels:{type:"array",items:text(80),minItems:2,maxItems:4},
    field:choice("text","completed","status","progress","owner","priority","tags","date","endDate","duration")},["id","action"]),
  op("configureInteraction",{id:stableId,group,config:{type:"object",required:["version","kind"]}},["id","config"]),
  op("inspectInteraction",{id:stableId,topicId:stableId,group},["id"]),
  op("previewInteraction",{id:stableId,group,input:text(12000),end:text(10),rules:{type:"boolean"}},["id"]),
  op("triggerInteraction",{id:stableId,group,input:text(12000),end:text(10)},["id"]),
  op("setInteractionEnabled",{id:stableId,group,enabled:{type:"boolean"}},["id","enabled"]),
  op("rebindInteraction",{id:stableId,group,slot:text(140),target:schemaObject({
    id:stableId,topicId:stableId,row:index,col:index},["id"])},["id","slot","target"]),
  op("taskLink",{id:stableId,key:stableId,action:choice("bind","calendar","gantt","detach","complete"),targetId:stableId,
    targetKey:stableId,keep:choice("source","target"),day:{type:"string",pattern:"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"},
    completed:{type:"boolean"}},["id","key","action"]),
  op("ganttTask",{id:stableId,taskId:stableId,group,fields:schemaObject({
    text:{...text(GANTT_TEXT_LIMIT),minLength:1},owner:{type:["string","null"],maxLength:MAX_OWNER_LENGTH,minLength:1},
    progress:{type:["integer","null"],minimum:0,maximum:100},predecessors:{...ids,type:["array","null"]},
    date:{type:["string","null"],pattern:"^[0-9]{4}-[0-9]{2}-[0-9]{2}$",description:"Null clears both dates."},
    endDate:{type:["string","null"],pattern:"^[0-9]{4}-[0-9]{2}-[0-9]{2}$",description:"Inclusive end, null restores a milestone."},
  })},["id","taskId","fields"]),
  op("resolveGanttDependencies",{id:stableId,group,preview:{type:"boolean",
    description:"Standalone gantt. True only reports shifts, false reschedules unfinished dated tasks after all dated predecessors."}},["id","preview"]),
  op("resolveTopicDependencies",{id:stableId,group,preview:{type:"boolean",
    description:"True only reports shifts for this operation. False delays all unfinished dated tasks in this map past dated predecessors, retaining durations. Other batch edits still apply. Up to 100 shifts returned."}},["id","preview"]),
  op("setTopicCompletion",{id:stableId,topicId:stableId,group,completed:{type:"boolean",
    description:"Complete (true) or reopen (false) the entire branch including folded descendants. Root affects the whole map."}},["id","topicId","completed"]),
  op("node",{...nodeFields,x:integer,y:integer},["id","x","y"]),
  op("edge",edgeFields,["id","from","to"]),
  op("update",{id:stableId,group,fields:updateFields},["id","fields"]),
  op("remove",{id:stableId,group},["id"]),
  op("topic",{id:stableId,topicId:stableId,group,fields:schemaObject({text:text(MAX_TOPIC_LENGTH),collapsed:{type:"boolean"},
    appearance:{type:"object"},branchStructure,note,
    task:{...schemaObject({owner:{...text(MAX_OWNER_LENGTH),minLength:1},progress:{type:"integer",minimum:1,maximum:99},
      predecessors:{...ids,maxItems:MAX_PREDECESSORS}}),type:["object","null"],
      description:"Replace task details, or null to remove them. Predecessor IDs must be acyclic in this map. Leaf progress defaults to 0. Use setTopicCompletion for 100% or reopening."},
    date:{type:["string","null"],pattern:"^[0-9]{4}-[0-9]{2}-[0-9]{2}$",description:"Start date or null to clear both dates."},
    endDate:{type:["string","null"],pattern:"^[0-9]{4}-[0-9]{2}-[0-9]{2}$",description:"Inclusive end date on or after date. Null restores a milestone."}})},["id","topicId","fields"]),
  op("cell",{id:stableId,group,row:index,col:index,text:text(MAX_CELL_TEXT)},["id","row","col","text"]),
]};
const graph=schemaObject({
  direction:choice(...flowDirections),
  nodes:{type:"array",minItems:1,maxItems:1000,items:schemaObject({id:stableId,label,shape:choice(...drawingShapes)},["id"])},
  edges:{type:"array",maxItems:1000,items:schemaObject({id:stableId,from:stableId,to:stableId,label,arrow:choice("end","none","both")},["from","to"])},
  groups:{type:"array",maxItems:1000,items:schemaObject({id:stableId,label,nodeIds:{type:"array",minItems:1,maxItems:1000,uniqueItems:true,items:stableId}},["id","nodeIds"])},
},["nodes","edges"]);
export const outlineFields={map:text(MAX_TOPIC_LENGTH),branch:text(MAX_TOPIC_LENGTH),depth:index,includeIds:{type:"boolean"}};
export const canvasReadSchema=schemaObject({scope:choice("board","selection","viewport"),ids,...outlineFields,
  kind:{...choice("shape","connector","text","mindmap","ink","image","attachment","path","table","calendar","gantt","timer","section","topic","ganttTask","taskLink","cell","group","interaction","binding"),description:"topic, cell, ganttTask, taskLink, binding, interaction and group require detail:context. Read group at board scope for direct members, expanded objectIds and saved lockedIds. Attachment previewFrame checks format and geometry only."},
  query:text(256),detail:choice("summary","full","context","outline"),offset:index,limit:{type:"integer",minimum:1,maximum:100},
  baseRevision:{...write.baseRevision,description:"Optional exact document revision from the previous page. A changed document returns STALE."},
});
export const diskReadSchema=schemaObject({...canvasReadSchema.properties,scope:choice("board"),detail:choice("outline","context","full")});
const revision={baseRevision:write.baseRevision};
const reviewFields={
  ids, minGap:{type:"integer",minimum:0,maximum:512,description:"Minimum world gap. Default 12. Use 0 for overlap only."},
  minFontPx:{type:"number",minimum:0,maximum:160,description:"Minimum CSS text size at target zoom. Default 12. Use 0 to disable."},
  zoom:{type:"number",minimum:0.01,maximum:100,description:"Readability zoom, defaults to current viewport zoom."},
  limit:{type:"integer",minimum:1,maximum:100,description:"Maximum issues to return. Default 40."},
};
const auditFields={...revision,...reviewFields,offset:index};
export const diskAuditSchema=schemaObject({...auditFields,detail:{const:"audit"}},["detail"]);
const operations={type:"array",minItems:1,maxItems:1000,items:editOperation} satisfies ToolSchema;
const brief={type:"boolean",description:"Return counts and concise findings instead of bounds and repeated hints."} satisfies ToolSchema;
export const statusReadSchema=schemaObject({...canvasReadSchema.properties,
  detail:choice("summary","full","context","outline","status","runtime","bounds"),
  sectionId:{...stableId,description:"Read visible objects entirely inside this section, excluding its header. For summary, full or bounds. Do not combine with ids or a different scope."},
  idPrefix:{...stableId,description:"Filter summary, full or bounds by case-sensitive ID prefix without searching labels. Bounds returns only IDs and world bounds per object."},
  fields:{type:"array",items:{type:"string",pattern:"^[a-zA-Z][a-zA-Z0-9_]{0,47}$"},minItems:1,maxItems:32,uniqueItems:true,
    description:"With detail:runtime, return only these state keys. Missing keys are omitted."},
  trace:{type:"boolean",description:"With detail:runtime, omit for recent event summaries. False omits history. True includes source and saved-field locations if available, without old/new values."},
  script:{...text(64),description:"With status, look up script signatures by family or name (index, app, frame, variants.select, table, task.complete)."},
  ops:{type:"array",items:stableId,minItems:1,maxItems:5,uniqueItems:true,
    description:"With detail:status request full schemas for 1–5 edit operations, e.g. ['table','cell']."},
});
export function operationSchema(name:string){
  return editOperation.oneOf!.find(s=>s.properties!.op.const===name);
}

export const canvasToolDefinitions=[
  {name:"canvas_read",description:"Start with detail:status for board identity, revision, blockers, selection and optional ops schemas. Use detail:runtime for active app state and recent events by owner ids, without running code. Use detail:outline for a board directory or Markdown tree. Set map and optional branch by exact title or ID, depth relative to that root, includeIds for editing. Default map depth is one, branch depth is unlimited. Page using nextOffset and baseRevision. Use detail:context to search topics, endpoints or cells; full returns up to ten native objects.",
    inputSchema:statusReadSchema,
    annotations:{readOnlyHint:true}},
  {name:"canvas_edit",description:"Atomically edit by stable ID. Create interactive controls, bind records or compile scripts. previewScript only simulates. Create cards, nodes, edges, maps and native objects. Import small images and attachments by Base64. Edit topics, dates, notes, cells and layouts. Arrange, group or lock objects. Supply the immediate group for member edits. Submit setLocked or setGroupLocked alone. One successful batch is one undo step.",
    inputSchema:schemaObject({...write,label:text(160),operations,
      brief:{type:"boolean",description:"Only return counts and receipt. Omit when generated IDs or per-operation results are needed."},
      planId:{...stableId,description:"Instead of operations, commit an explicitly retained canvas_plan batch at its original revision."}},["baseRevision","operationId"])},
  {name:"canvas_draw_flow",description:"Add a laid-out flowchart in one undo step. Supply exactly one of graph (unused document IDs and optional groups) or mermaid (local IDs; one level of subgraph). Returns editable node/edge ID maps and groups with actual id, titleId and nodeIds.",
    inputSchema:schemaObject({...write,graph,mermaid:text(100000),origin:point},["baseRevision","operationId"])},
  {name:"canvas_history",description:"Undo or redo one accessible edit in the open board's shared history. Retry with the original request ID and revision.",
    inputSchema:schemaObject({...write,action:choice("undo","redo")},["baseRevision","operationId","action"])},
  {name:"canvas_view",description:"Fit the board, selected ids or a cell range of one native table clear of the visible toolbars. Locate centers ids at the current zoom. Returns actual CSS viewport, toolbar rectangles, final zoom and screen font sizes for ids or measureIds. Only moves the camera.",
    inputSchema:schemaObject({...revision,action:choice("fit","locate"),ids,measureIds:ids,
      cells:{...schemaObject({row:index,col:index,endRow:index,endCol:index},["row","col"]),
        description:"Use with ids:[tableId] and no measureIds. Zero-based inclusive corners. Omit endRow/endCol for a single cell. No selection change."}},["action"])},
  {name:"canvas_snapshot",description:"Capture the painted viewport including animation, file pages and vector controls. Or pass owner + times for an isolated app/timeline or JS/TS frame sheet. Optional world. Events only for saved apps. No live playback, edits or camera changes in this mode. Returns one PNG image block. No desktop, menus or DOM capture.",
    inputSchema:schemaObject({...revision,...appSnapshotSchema.properties,
      region:{...schemaObject({x:index,y:index,width:size,height:size},["x","y","width","height"]),description:"Optional rectangle inside the current canvas in CSS pixels."}}),annotations:{readOnlyHint:true}},
  {name:"canvas_media",description:"Read live animation frame, playback state, file decoder status and current page. Does not activate readers or change playback. Page with nextOffset and baseRevision.",
    inputSchema:schemaObject({...revision,ids,offset:index,limit:{type:"integer",minimum:1,maximum:100}}),annotations:{readOnlyHint:true}},
  {name:"canvas_audit",description:"Check visible board objects for overlap, close spacing, text overflow, small type and compact preview frames. IDs focus the review but include collisions with neighbors. Text overflow and collisions first. Page with nextOffset and baseRevision. Confirm visually. Optionally include media and group summaries.",
    inputSchema:schemaObject({...auditFields,brief,includeMedia:{type:"boolean"},includeGroups:{type:"boolean"}}),annotations:{readOnlyHint:true}},
  {name:"canvas_plan",description:"Dry-run canvas_edit on an isolated copy with current locks. Supply operations OR repairIds for conservative layout suggestions. Focus ids may include objects created by create or control in this batch. Compare before/after and review unresolved issues. Never commits. Submit approved operations separately via canvas_edit with the original revision and a new operationId.",
    inputSchema:schemaObject({...revision,...reviewFields,brief,
      trialsOnly:{type:"boolean",description:"Run 1–8 previewScript operations with no layout audits or retention. Returns scriptTrials. Use with baseRevision and operations only."},
      retain:{type:"boolean",description:"Keep this batch for 5 minutes. Use the returned planId in canvas_edit to avoid repeating operations."},operations,repairIds:{...ids,description:"Explicit movable IDs. Suggest translations or larger frames only. No automatic unlock or deletion."}},["baseRevision"]),annotations:{readOnlyHint:true}},
] satisfies {name:string;description:string;inputSchema:ToolSchema;annotations?:{readOnlyHint:boolean}}[];

// Keep strict per-operation validation on the host. Advertise signatures once and let
// clients request the few full schemas they need in their initial board status read.
const signatures=editOperation.oneOf!.map(schema=>{
  const {op,...fields}=schema.properties!;
  return op.const+"("+Object.keys(fields).map(k=>k+(schema.required!.includes(k)?"":"?")).join(",")+")";
}).join(" ");
const names=editOperation.oneOf!.map(s=>s.properties!.op.const!);
export const canvasToolDirectory=canvasToolDefinitions.map(tool=>{
  if(tool.name!=="canvas_edit"&&tool.name!=="canvas_plan")return tool;
  const concise={...operations,items:{type:"object",properties:{op:choice(...names)},required:["op"]},
    description:tool.name==="canvas_plan"?"Same operations as canvas_edit. Use canvas_read detail:status ops for schemas.":
      "Supply operations OR planId. Objects have op plus named fields. ? optional. Get exact fields with canvas_read detail:status ops. "+signatures};
  return {...tool,inputSchema:schemaObject({...tool.inputSchema.properties,operations:concise},[...tool.inputSchema.required??[]])};
});

export type CanvasToolPayload=Record<string,unknown>&{ok:boolean};
export type CanvasToolResult={content:{type:"text";text:string}[];structuredContent:CanvasToolPayload;isError?:boolean};
export interface CanvasTools {
  listTools():typeof canvasToolDirectory;
  callTool(name:string,args?:unknown,signal?:AbortSignal):Promise<CanvasToolResult>;
}
