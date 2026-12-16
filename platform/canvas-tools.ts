import {MAX_CELL_TEXT} from "../core/table.ts";
import {MIND_LAYOUTS,MAX_ELEMENT_NOTE} from "../core/document.ts";
import {MAX_CARD_TEXT} from "../core/card.ts";
import {drawingShapes,flowDirections} from "../features/flow-drawing-model.ts";
import {MAX_LABEL_LENGTH,MAX_TOPIC_LENGTH} from "../features/plain-text.ts";

/** The page, WebMCP registration and local MCP transport share these JSON Schema definitions. */
export type ToolSchema={
  type?:string;description?:string;enum?:readonly string[];const?:string;pattern?:string;
  properties?:Record<string,ToolSchema>;required?:readonly string[];additionalProperties?:boolean;
  items?:ToolSchema;oneOf?:readonly ToolSchema[];uniqueItems?:boolean;
  minimum?:number;maximum?:number;minItems?:number;maxItems?:number;minLength?:number;maxLength?:number;
};
const schemaObject=(properties:Record<string,ToolSchema>,required:string[]=[]):ToolSchema=>({
  type:"object",properties,required,additionalProperties:false,
});
const choice=(...values:string[]):ToolSchema=>({type:"string",enum:values});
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
const updateFields:ToolSchema={type:"object",properties:{at:point,origin:point,width:size,height:size,labelFontSize,labelDirection,from:endpoint,to:endpoint},
  description:"Changed native fields only, e.g. {label}, {at:{x,y}} or {text}. To rewire a connector, set from or to to {kind:'anchor',objectId,portId}. For a mind-map port, use the map as objectId, add topicId, and choose east or west. Use canvas_read detail full to inspect other fields."};
const editOperation:ToolSchema={oneOf:[
  op("card",{id:stableId,x:integer,y:integer,kind:choice("sticky","markdown"),text:{...text(MAX_CARD_TEXT),
    description:"Literal sticky text (including URLs) or Markdown with optional LaTeX. Height fits content."},
    width:{...size,minimum:84,description:"World width. Minimum 84 for sticky, 160 for markdown."},
    fill:{type:"string",pattern:"^(#[0-9a-fA-F]{6}|transparent)$",description:"Use transparent for a borderless sticky."}},
    ["id","kind","x","y","text"]),
  op("mindmap",{id:stableId,rootId:stableId,x:integer,y:integer,markdown:text(100000),layout:choice(...MIND_LAYOUTS)},["id","x","y","markdown"]),
  op("addTopic",{id:stableId,topicId:stableId,newId:stableId,relation:choice("child","sibling"),text:text(MAX_TOPIC_LENGTH)},["id","topicId","relation"]),
  op("deleteTopic",{id:stableId,topicId:stableId},["id","topicId"]),
  op("moveTopic",{id:stableId,topicId:stableId,targetId:stableId,place:choice("child","before","after"),side:choice("left","right")},["id","topicId","targetId","place"]),
  op("setMapLayout",{id:stableId,layout:choice(...MIND_LAYOUTS)},["id","layout"]),
  op("setBranchSide",{id:stableId,topicId:stableId,side:choice("left","right")},["id","topicId","side"]),
  op("setTopicCompletion",{id:stableId,topicId:stableId,completed:{type:"boolean",
    description:"Complete (true) or reopen (false) the entire branch including folded descendants. Root affects the whole map."}},["id","topicId","completed"]),
  op("node",{...nodeFields,x:integer,y:integer},["id","x","y"]),
  op("edge",edgeFields,["id","from","to"]),
  op("update",{id:stableId,group:stableId,fields:updateFields},["id","fields"]),
  op("remove",{id:stableId,group:stableId},["id"]),
  op("topic",{id:stableId,topicId:stableId,fields:schemaObject({text:text(MAX_TOPIC_LENGTH),collapsed:{type:"boolean"},
    note:{...text(MAX_ELEMENT_NOTE),minLength:1},date:{type:"string",pattern:"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"}})},["id","topicId","fields"]),
  op("cell",{id:stableId,row:index,col:index,text:text(MAX_CELL_TEXT)},["id","row","col","text"]),
]};
const graph=schemaObject({
  direction:choice(...flowDirections),
  nodes:{type:"array",minItems:1,maxItems:1000,items:schemaObject({id:stableId,label,shape:choice(...drawingShapes)},["id"])},
  edges:{type:"array",maxItems:1000,items:schemaObject({id:stableId,from:stableId,to:stableId,label,arrow:choice("end","none","both")},["from","to"])},
  groups:{type:"array",maxItems:1000,items:schemaObject({id:stableId,label,nodeIds:{type:"array",minItems:1,maxItems:1000,uniqueItems:true,items:stableId}},["id","nodeIds"])},
},["nodes","edges"]);
export const outlineFields={map:text(MAX_TOPIC_LENGTH),branch:text(MAX_TOPIC_LENGTH),depth:index,includeIds:{type:"boolean"}};
export const canvasReadSchema=schemaObject({scope:choice("board","selection","viewport"),ids,...outlineFields,
  kind:{...choice("shape","connector","text","mindmap","ink","image","attachment","path","table","section","topic","cell"),description:"Row type. topic and cell require detail:context."},
  query:text(256),detail:choice("summary","full","context","outline"),offset:index,limit:{type:"integer",minimum:1,maximum:100},
  baseRevision:{...write.baseRevision,description:"Optional exact document revision from the previous page. A changed document returns STALE."},
});
export const diskReadSchema=schemaObject({...canvasReadSchema.properties,scope:choice("board"),detail:choice("outline","context","full")});
export const canvasToolDefinitions=[
  {name:"canvas_read",description:"Use detail:outline for a board directory or Markdown tree. Set map and optional branch by exact title or ID, depth relative to that root, includeIds for editing. Default map depth is one, branch depth is unlimited. Page using nextOffset and baseRevision. Use detail:context to search topics (effective completed, date, hasNote), endpoints or cells; full returns up to ten native objects.",
    inputSchema:canvasReadSchema,
    annotations:{readOnlyHint:true}},
  {name:"canvas_edit",description:"Atomically edit by stable ID. Create sticky or Markdown cards, nodes, bound edges and mind maps. Add, rename, move, annotate, date, complete or delete topics, set layout or branch side. Update or remove objects, edit table cells. Use the group ID for member edits. One successful batch is one undo step.",
    inputSchema:schemaObject({...write,label:text(160),operations:{type:"array",minItems:1,maxItems:1000,items:editOperation}},["baseRevision","operationId","operations"])},
  {name:"canvas_draw_flow",description:"Add a laid-out flowchart in one undo step. Supply exactly one of graph (unused document IDs and optional groups) or mermaid (local IDs; one level of subgraph). Returns editable node/edge ID maps and groups with actual id, titleId and nodeIds.",
    inputSchema:schemaObject({...write,graph,mermaid:text(100000),origin:point},["baseRevision","operationId"])},
  {name:"canvas_history",description:"Undo or redo one accessible edit in the open board's shared history. Retry with the original request ID and revision.",
    inputSchema:schemaObject({...write,action:choice("undo","redo")},["baseRevision","operationId","action"])},
  {name:"canvas_view",description:"Fit the board or selected ids clear of the visible toolbars. Locate centers ids at the current zoom. Returns actual CSS viewport, toolbar rectangles, final zoom and screen font sizes for ids or measureIds. Only moves the camera.",
    inputSchema:schemaObject({action:choice("fit","locate"),ids,measureIds:ids},["action"])},
] satisfies {name:string;description:string;inputSchema:ToolSchema;annotations?:{readOnlyHint:boolean}}[];

export type CanvasToolPayload=Record<string,unknown>&{ok:boolean};
export type CanvasToolResult={content:{type:"text";text:string}[];structuredContent:CanvasToolPayload;isError?:boolean};
export interface CanvasTools {
  listTools():typeof canvasToolDefinitions;
  callTool(name:string,args?:unknown,signal?:AbortSignal):Promise<CanvasToolResult>;
}
