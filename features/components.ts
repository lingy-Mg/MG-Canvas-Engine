import {isGantt,type BoardObject,type GanttObject,type ShapeObject} from "../core/document.ts";
import type {Interaction,ControlKind,Reference,Field} from "../core/interactions.ts";
import type {Point} from "../core/geometry.ts";
import {readField,type Lookup} from "./interaction-values.ts";

export type ComponentKind=Exclude<ControlKind,"hotspot">;
// Old documents may still contain a variable object with a stable script identity.
export type InsertKind=Exclude<ComponentKind,"variable">;
export type Component=ShapeObject&{interaction:Interaction&{kind:ComponentKind}};
// Both the chart and standalone controls use a shape with a binding in older files.
// Neither is a flow node. Only controls belong to the programming inspector.
export function isComponentOrGantt(item?:BoardObject):item is Component|GanttObject{
  return isComponent(item)||isGantt(item);
}
export function isComponent(item?:BoardObject):item is Component{
  return item?.kind==="shape"&&!item.content&&!item.assetId&&!!item.interaction&&
    item.interaction.kind!=="hotspot"&&item.interaction.kind!=="gantt"&&!item.interaction.sourceTopic;
}

// Older CLI and desktop presets use these light fills for the theme default.
export function standardFill(fill:string):boolean{
  return ["#ffffff","#dee9fd","#f6f9fe"].includes(fill.toLowerCase());
}

export const skins=[
  {name:"标准",fill:"#FFFFFF",stroke:"#ABA9A5"},
  {name:"强调",fill:"#FF6000",stroke:"#FF6000"},
  {name:"柔和",fill:"#FFE9DA",stroke:"#FFB47E"},
  {name:"信息",fill:"#E7EFFF",stroke:"#4D75D5"},
  {name:"成功",fill:"#DEF4E9",stroke:"#27845F"},
  {name:"警告",fill:"#FFF1D2",stroke:"#B07A12"},
  {name:"危险",fill:"#FFE7E8",stroke:"#C94454"},
  {name:"深色",fill:"#292723",stroke:"#54514D"}
] as const;
export const presets:Record<InsertKind,[string,number,number,Partial<Interaction>?]>={
  button:["按钮",164,48,{value:"false"}],
  checkbox:["复选框",176,46,{value:"false"}],
  switch:["开关",168,46,{value:"true"}],
  select:["下拉框",244,52,{options:["待办","进行中","已完成"],value:"待办"}],
  radio:["单选",280,58,{options:["低","中","高"],value:"中"}],
  multi:["多选",310,64,{options:["设计","开发","测试"],value:"设计、测试"}],
  text:["单行输入",254,52],
  textarea:["多行输入",284,104],
  number:["数量",202,52,{value:"1",min:0,max:100,step:1}],
  range:["滑块",268,52,{min:0,max:100,step:1,value:"50"}],
  date:["日期",248,52],
  dates:["日期范围",374,56],
  task:["待完成的任务",224,48,{task:{}}],
  progress:["进度",256,50,{value:"60"}],
  display:["文本",220,48,{value:"待更新"}],
  form:["填写表单",184,48]
};

export function newComponent(kind:InsertKind,id:string,at:Point):Component{
  const [label,width,height,config]=presets[kind];
  const {fill,stroke}=skins[kind==="button"||kind==="form"?1:0];
  const group=["button","task","display","progress"].includes(kind)?{}:{settings:{group:"表单 1"}};
  return {id,at,kind:"shape",shape:"rect",label,width,height,fill,stroke,rotation:0,cornerRadius:10,
    interaction:{version:1,...group,...config,kind}};
}

export function targetFields(get:Lookup,kind:ComponentKind|"gantt",ref:Reference):Field[]{
  const allowed:Field[]=kind==="checkbox"||kind==="switch"?["completed","value"]:
    kind==="dates"?["date"]:kind==="date"?["date","endDate","value","text"]:
    kind==="progress"||kind==="range"||kind==="number"?["progress","value","duration","text"]:
    kind==="select"||kind==="radio"?["status","value","priority","owner","text","tags"]:
    kind==="multi"?["tags","value","text"]:kind==="display"?["text","value","count","status","progress","owner","priority","date","endDate","duration","tags","note"]:
    ["value","text","owner","priority","note","tags","description"];
  return allowed.filter(field=>readField(get,ref,field)!==undefined);
}
