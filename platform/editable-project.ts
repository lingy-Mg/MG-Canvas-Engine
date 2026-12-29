import {timerDefaults} from "../core/timer.ts";
import {stabilize} from "../core/binding-keys.ts";
import {assertDocument,contentVersion,freezeData,isId,isRecord,baseSchema,organization} from "../core/document.ts";
import {DEFAULT_SECTION_TITLE} from "../core/section.ts";
import type {BoardDocument,BoardObject,Endpoint,Id} from "../core/document.ts";
import {fitsTable} from "../core/table.ts";
import {walkTopics} from "../core/topic-tree.ts";

export {EDITABLE_PROJECT_VERSION} from "./project-format.ts";
type Row=Record<string,unknown>;

// These are file-format defaults. Changes to editor presets must not change old files.
const shapeStyles={
  rect:{width:136,height:62,cornerRadius:9,fill:"#dee9fd",stroke:"#627ba8"},
  diamond:{width:112,height:90,cornerRadius:0,fill:"#f6e7cf",stroke:"#a27842"},
  triangle:{width:100,height:82,cornerRadius:0,fill:"#d8efe9",stroke:"#37877c"},
};
const cardStyles={
  tier:{width:660,height:484,cornerRadius:14,fill:"#ffffff",stroke:"#d9dce2"},
  todo:{width:320,height:220,cornerRadius:10,fill:"#ffffff",stroke:"#b7c5d9"},
  calculator:{width:660,height:352,cornerRadius:7,fill:"#ffffff",stroke:"#b7c5d9"},
  markdown:{width:470,height:240,cornerRadius:5,fill:"#fcfdff",stroke:"#b7c5d9"},
  sticky:{width:216,height:188,cornerRadius:3,fill:"#f9e7a6",stroke:"#be9b50"},
};
const cardFontSize=(kind:unknown)=>kind==="todo"?14:kind==="calculator"?22:kind==="sticky"?19:16;
function objectDefaults(item:Row):Row{
  switch(item.kind){
    case "shape":{
      const card=isRecord(item.content)?item.content.kind:undefined;
      const style=card==="tier"||card==="todo"||card==="calculator"||card==="markdown"||card==="sticky"?cardStyles[card]:
        item.shape==="diamond"||item.shape==="triangle"?shapeStyles[item.shape]:shapeStyles.rect;
      return {shape:"rect",rotation:0,label:"",...style};
    }
    case "text":return {width:240,height:24,rotation:0,text:"",fontSize:16,color:"#243854",align:"left"};
    case "connector":return {routing:"orthogonal",label:"",arrow:"end",stroke:"#617797"};
    case "mindmap":return {layout:"balanced"};
    case "timer":return timerDefaults;
    case "calendar":return {width:840,height:620,rotation:0,weekStart:1,weekends:true,lines:2,accent:"#ff6000"};
    case "gantt":return {rotation:0};
    case "table":return {width:288,height:96,rotation:0};
    case "section":return {rotation:0,title:DEFAULT_SECTION_TITLE,description:"",color:"blue"};
    case "image":return {rotation:0};
    case "attachment":return {width:272,height:54,rotation:0};
    default:return {};
  }
}
function withoutDefaults(row:Row,defaults:Row):Row{
  const copy={...row};
  for(const [key,value] of Object.entries(defaults))if(copy[key]===value)delete copy[key];
  return copy;
}
function withDefaults(row:Row,defaults:Row):Row{
  const copy={...row};
  for(const [key,value] of Object.entries(defaults))if(!Object.hasOwn(copy,key))copy[key]=value;
  return copy;
}
function packEndpoint(endpoint:Endpoint,port:"east"|"west"){
  return endpoint.kind==="anchor"&&endpoint.portId===port&&!("topicId" in endpoint)?endpoint.objectId:endpoint;
}
function expandEndpoint(value:unknown,port:"east"|"west"){
  return typeof value==="string"?{kind:"anchor",objectId:value,portId:port}:value;
}

function packObject(item:BoardObject):Row{
  let row:Row=item;
  switch(item.kind){
    case "mindmap":{
      const {topics:_topics,rootId:_rootId,...map}=item;
      const topics=Array.from(walkTopics(item),({topic:{childIds,...fields},parentId})=>
        withoutDefaults({...fields,...(parentId===null?{}:{parentId})},{collapsed:false}));
      row={...map,topics};break;
    }
    case "connector":{
      const {from,to,waypoints,...fields}=item;
      row={...fields,from:packEndpoint(from,"east"),to:packEndpoint(to,"west"),...(waypoints.length?{waypoints}:{})};break;
    }
    case "table":row={...item,cells:item.cells.map(cells=>cells.map(cell=>cell.style?cell:cell.text))};break;
    case "shape":
      if(item.content)row={...item,content:withoutDefaults(item.content,{fontSize:cardFontSize(item.content.kind)})};
      break;
  }
  return withoutDefaults(row,objectDefaults(row));
}

export function packEditableBoard(doc:BoardDocument,bytes:Readonly<Record<Id,string>>){
  const assets=Object.values(doc.assets).map(meta=>({...meta,base64:bytes[meta.id]}));
  const base=baseSchema(doc);
  return {id:doc.id,...(doc.theme!=="paper"?{theme:doc.theme}:{}),
    ...(base===2&&contentVersion(Object.values(doc.objects))===1?{baseVersion:2}:{}),
    objects:doc.order.map(id=>packObject(doc.objects[id])),
    ...(doc.scriptObjects?{scriptObjects:doc.scriptObjects}:{}),
    ...(doc.automation?{automation:doc.automation}:{}),
    ...(doc.componentDefinitions?{componentDefinitions:doc.componentDefinitions}:{}),
    ...(doc.scriptLibrary?{scriptLibrary:doc.scriptLibrary}:{}),
    ...(doc.flowGroups?{groups:doc.flowGroups.members}:{}),...(doc.layerLocks?{lockedIds:doc.layerLocks.ids}:{}),...(assets.length?{assets}:{})};
}

function writeList<T>(rows:readonly T[],indent:string,write:(row:T)=>string=JSON.stringify):string{
  if(!rows.length)return "[]";
  return "[\n"+rows.map(row=>indent+"  "+write(row)).join(",\n")+"\n"+indent+"]";
}
function writeObject(row:Row):string{
  const listKey=row.kind==="mindmap"?"topics":row.kind==="table"?"cells":row.kind==="gantt"?"tasks":undefined;
  if(!listKey)return JSON.stringify(row);
  const fields=Object.entries(row).filter(([,value])=>value!==undefined).map(([key,value])=>{
    const text=key===listKey&&Array.isArray(value)?writeList(value,"      "):JSON.stringify(value);
    return `      ${JSON.stringify(key)}: ${text}`;
  });
  return "{\n"+fields.join(",\n")+"\n    }";
}
export function formatEditableBoard(data:Row&{objects:readonly Row[];assets?:readonly Row[]}):string{
  const fields=Object.entries(data).filter(([,value])=>value!==undefined).map(([key,value])=>{
    const text=key==="objects"?writeList(data.objects,"  ",writeObject):
      key==="assets"&&data.assets?writeList(data.assets,"  "):JSON.stringify(value);
    return `  ${JSON.stringify(key)}: ${text}`;
  });
  return "{\n"+fields.join(",\n")+"\n}\n";
}

function invalid(path:string,message:string):never{throw new Error(`${path} · ${message}`);}
function readRows(value:unknown,path:string){
  if(!Array.isArray(value))invalid(path,"应为数组。");
  return value;
}
function readRow(value:unknown,path:string):Row&{id:Id}{
  if(!isRecord(value)||!isId(value.id))invalid(path,"需要有效的 ID。");
  return value as Row&{id:Id};
}
function expandTopics(item:Row,path:string){
  if(Object.hasOwn(item,"rootId"))invalid(path,"根主题由 parentId 确定。");
  const topics:Record<Id,Row&{childIds:Id[]}>={};
  const parents:[Id,Id][]=[];
  let rootId:Id|undefined;
  for(const [index,raw] of readRows(item.topics,path+".topics").entries()){
    const field=path+`.topics[${index}]`;
    const {parentId,...row}=readRow(raw,field),id=row.id;
    if(Object.hasOwn(topics,id)||Object.hasOwn(row,"childIds"))invalid(field,"主题 ID 必须唯一，子主题由 parentId 确定。");
    if(parentId===undefined||parentId===null){
      if(rootId!==undefined)invalid(field,"每张脑图只能有一个根主题。");
      rootId=id;
    }else{
      if(!isId(parentId))invalid(field+".parentId","需要有效的父主题 ID。");
      parents.push([parentId,id]);
    }
    topics[id]={...withDefaults(row,{collapsed:false}),childIds:[]};
  }
  if(rootId===undefined)invalid(path+".topics","缺少根主题。");
  for(const [parentId,id] of parents){
    const parent=topics[parentId];
    if(!parent)invalid(path+`.topics.${id}.parentId`,"父主题不存在。");
    parent.childIds.push(id);
  }
  return {rootId,topics};
}

// Recovery expands rows independently so one malformed row cannot suppress
// defaults or valid topology in the remaining rows. Validation is still required.
export function expandObject(item:Row,path:string):BoardObject{
  const row=withDefaults(item,objectDefaults(item));
  switch(row.kind){
    case "mindmap":Object.assign(row,expandTopics(row,path));break;
    case "connector":
      row.from=expandEndpoint(row.from,"east");row.to=expandEndpoint(row.to,"west");
      if(row.waypoints===undefined)row.waypoints=[];
      break;
    case "table":{
      const cells=readRows(row.cells,path+".cells"),first=cells[0];
      if(!Array.isArray(first)||!fitsTable(cells.length,first.length))invalid(path+".cells","表格行列数量无效。");
      row.cells=cells.map((raw,index)=>{
        const field=path+`.cells[${index}]`,values=readRows(raw,field);
        if(values.length!==first.length)invalid(field,"每行的单元格数量必须相同。");
        return values.map(cell=>typeof cell==="string"?{text:cell}:cell);
      });
      break;
    }
    case "shape":
      if(isRecord(row.content))row.content=withDefaults(row.content,{fontSize:cardFontSize(row.content.kind)});
      break;
    case "attachment":delete row.fontFamily;break;
  }
  return row as unknown as BoardObject;
}

export function readEditableBoard(data:Row){
  for(const key of Object.keys(data))if(!["format","version","title","fileName","view","largeAssets","id","theme","baseVersion","objects","groups","lockedIds","assets","scriptObjects","scriptLibrary","automation","componentDefinitions"].includes(key))
    invalid(key,"易读工程中没有这个字段。");
  const objects:Record<Id,BoardObject>={},order:Id[]=[];
  for(const [index,raw] of readRows(data.objects,"objects").entries()){
    const field=`objects[${index}]`,row=readRow(raw,field);
    if(Object.hasOwn(objects,row.id))invalid(field+".id","对象 ID 重复。");
    objects[row.id]=expandObject(row,field);order.push(row.id);
  }
  const assets:Record<Id,Row>={},payload:Record<Id,unknown>=Object.create(null);
  if(data.assets!==undefined)for(const [index,raw] of readRows(data.assets,"assets").entries()){
    const field=`assets[${index}]`,{base64,...meta}=readRow(raw,field);
    if(Object.hasOwn(assets,meta.id))invalid(field+".id","图片资源 ID 重复。");
    assets[meta.id]=meta;payload[meta.id]=base64;
  }
  const derived=contentVersion(Object.values(objects));
  if(data.baseVersion!==undefined&&(data.baseVersion!==2||derived!==1))invalid("baseVersion","与工程内容不一致。");
  const baseVersion=data.baseVersion===2?2:derived;
  if(data.groups!==undefined&&!isRecord(data.groups))invalid("groups","应为分组 ID 到成员 ID 列表的对象。");
  if(data.lockedIds!==undefined&&(!Array.isArray(data.lockedIds)||!data.lockedIds.length))invalid("lockedIds","应为非空对象 ID 列表。");
  const document={id:data.id,theme:data.theme===undefined?"paper":data.theme,objects,order,assets,
    ...(data.scriptObjects!==undefined?{scriptObjects:data.scriptObjects}:{}),
    ...(data.automation!==undefined?{automation:data.automation}:{}),
    ...(data.componentDefinitions!==undefined?{componentDefinitions:data.componentDefinitions}:{}),
    ...(data.scriptLibrary!==undefined?{scriptLibrary:data.scriptLibrary}:{}),
    ...organization(baseVersion,objects,data.groups as Record<Id,Id[]>|undefined,data.lockedIds as Id[]|undefined)};
  assertDocument(document);
  const linked=document.schemaVersion>=9?stabilize(document.objects):document.objects;
  return {document:freezeData(linked===document.objects?document:{...document,objects:linked}),payload};
}
