import type {Id,MindMap,Topic} from "../core/document.ts";
import {allocateId} from "../core/id.ts";
import {MAX_MIND_DIMENSION_TITLE,MAX_MIND_TABLE_COLUMNS,validDimensionTitle,validMindCellValue} from "../core/mind-structure.ts";
import type {MindDimension,MindStructureData} from "../core/mind-structure.ts";
import {graphemePrefix,normalizeBreaks} from "./text-layout.ts";

function topicData<K extends keyof MindStructureData>(topic:Topic,key:K,value:MindStructureData[K]):Topic{
  const {structureData,...base}=topic;
  if(structureData?.[key]===value)return topic;
  const next={...structureData,[key]:value};
  if(value===undefined)delete next[key];
  return Object.keys(next).length?{...base,structureData:next}:base;
}
function mapData<K extends keyof MindStructureData>(map:MindMap,id:Id,key:K,value:MindStructureData[K]):MindMap{
  const topic=topicData(map.topics[id],key,value);
  return topic===map.topics[id]?map:{...map,topics:{...map.topics,[id]:topic}};
}
function nextId(prefix:string,occupied:(id:Id)=>boolean){
  let id=allocateId(prefix);while(occupied(id))id=allocateId(prefix);return id;
}

function shiftDimension(dimensions:readonly MindDimension[],id:Id,delta:-1|1){
  const from=dimensions.findIndex(item=>item.id===id),to=from+delta;
  if(from<0||to<0||to>=dimensions.length)return dimensions;
  const next=[...dimensions];[next[from],next[to]]=[next[to],next[from]];
  return next;
}
function renameDimension(dimensions:readonly MindDimension[],id:Id,title:string){
  if(!validDimensionTitle(title)||!dimensions.some(item=>item.id===id&&item.title!==title))return dimensions;
  return dimensions.map(item=>item.id===id?{...item,title}:item);
}

export function changeTreeTableColumn(map:MindMap,rootId:Id,action:"add"|"rename"|"left"|"right"|"remove",id?:Id,title?:string):MindMap{
  const columns=map.topics[rootId].structureData?.columns??[];
  if(action==="add"){
    if(columns.length>=MAX_MIND_TABLE_COLUMNS)return map;
    const key=nextId("column",id=>columns.some(column=>column.id===id));
    return mapData(map,rootId,"columns",[...columns,{id:key,title:`第 ${columns.length+1} 列`}]);
  }
  if(!id||!columns.some(column=>column.id===id))return map;
  if(action==="rename")return mapData(map,rootId,"columns",renameDimension(columns,id,title??""));
  if(action==="left"||action==="right")return mapData(map,rootId,"columns",shiftDimension(columns,id,action==="left"?-1:1));
  const remaining=columns.filter(column=>column.id!==id),topics={...map.topics},pending=[rootId];
  topics[rootId]=topicData(topics[rootId],"columns",remaining.length?remaining:undefined);
  while(pending.length){
    const topic=topics[pending.pop()!];
    for(const child of topic.childIds)pending.push(child);
    const cells=topic.structureData?.cells;
    if(!cells||!Object.hasOwn(cells,id))continue;
    const values={...cells};delete values[id];
    topics[topic.id]=topicData(topic,"cells",Object.keys(values).length?values:undefined);
  }
  return {...map,topics};
}

export function withTreeTableValue(map:MindMap,rootId:Id,topicId:Id,columnId:Id,value:string):MindMap{
  if(!validMindCellValue(value)||!map.topics[rootId].structureData?.columns?.some(column=>column.id===columnId))return map;
  const cells=map.topics[topicId].structureData?.cells;
  if((cells?.[columnId]??"")===value)return map;
  const next={...cells};
  if(value)next[columnId]=value;else delete next[columnId];
  return mapData(map,topicId,"cells",Object.keys(next).length?next:undefined);
}

type MatrixBand={id?:Id;title:string};
export function matrixBands(rows:Iterable<{topic:Topic;depth:number}>,explicit:readonly MindDimension[]|undefined){
  const bands:MatrixBand[]=[...explicit??[]],byTopic=new Map<Id,number>(),byId=new Map<Id,number>();
  const byTitle=new Map<string,number[]>(),used=new Set<number>(),nextMatch=new Map<string,number>();
  function locate(title:string,index:number){
    let matches=byTitle.get(title);if(!matches)byTitle.set(title,matches=[]);
    matches.push(index);
  }
  bands.forEach(({id,title},i)=>{byId.set(id!,i);locate(title,i);});
  for(const {topic,depth} of rows){
    if(depth===1){used.clear();nextMatch.clear();continue;}
    if(depth!==2)continue;
    const key=normalizeBreaks(topic.text).trim();
    let index=topic.structureData?.rowId&&byId.get(topic.structureData.rowId);
    if(index===undefined||used.has(index)){
      const matches=byTitle.get(key)??[];
      let i=nextMatch.get(key)??0;
      while(i<matches.length&&used.has(matches[i]))i++;
      nextMatch.set(key,i+1);
      index=matches[i];
      if(index===undefined){index=bands.length;bands.push({title:key||"未命名"});locate(key,index);}
    }
    byTopic.set(topic.id,index);used.add(index);
  }
  return {bands,byTopic};
}

function* columnCells(map:MindMap,rootId:Id){
  for(const id of map.topics[rootId].childIds){
    const topic=map.topics[id];yield {topic,depth:1};
    for(const child of topic.childIds)yield {topic:map.topics[child],depth:2};
  }
}

export function materializeMatrixRows(map:MindMap,rootId:Id):MindMap{
  const explicit=map.topics[rootId].structureData?.rows,{bands,byTopic}=matrixBands(columnCells(map,rootId),explicit);
  if(explicit?.length===bands.length&&Array.from(byTopic).every(([id,index])=>map.topics[id].structureData?.rowId===bands[index].id))return map;
  const occupied=new Set(explicit?.map(row=>row.id)),rows:MindDimension[]=bands.map(row=>{
    if(row.id)return {id:row.id,title:row.title};
    const id=nextId("row",id=>occupied.has(id));occupied.add(id);
    const title=graphemePrefix(row.title.replace(/\s+/gu," ").trim(),MAX_MIND_DIMENSION_TITLE)||"未命名";
    return {id,title};
  });
  const topics={...map.topics,[rootId]:topicData(map.topics[rootId],"rows",rows)};
  for(const [id,index] of byTopic)topics[id]=topicData(topics[id],"rowId",rows[index].id);
  return {...map,topics};
}

function addCells(topics:Record<Id,Topic>,columnId:Id,rows:readonly MindDimension[]){
  const column=topics[columnId],childIds=[...column.childIds];
  for(const row of rows){
    const id=nextId("topic",id=>Object.hasOwn(topics,id));
    topics[id]={id,text:"",childIds:[],collapsed:false,structureData:{rowId:row.id}};
    childIds.push(id);
  }
  topics[columnId]={...column,childIds};
}

export function fillMatrixColumn(map:MindMap,rootId:Id,columnId:Id):MindMap{
  const rows=map.topics[rootId].structureData?.rows??[];
  const topics={...map.topics,[columnId]:{...map.topics[columnId],text:"新列"}};
  addCells(topics,columnId,rows);
  return {...map,topics};
}

export function changeMatrixRow(input:MindMap,rootId:Id,action:"add"|"rename"|"up"|"down"|"remove",id?:Id,title?:string):MindMap{
  const map=action==="add"?materializeMatrixRows(input,rootId):input;
  const root=map.topics[rootId],rows=root.structureData?.rows??[];
  if(action==="add"){
    const row={id:nextId("row",id=>rows.some(row=>row.id===id)),title:`第 ${rows.length+1} 行`};
    const topics={...map.topics,[rootId]:topicData(root,"rows",[...rows,row])};
    for(const column of root.childIds)addCells(topics,column,[row]);
    return {...map,topics};
  }
  if(!id||!rows.some(row=>row.id===id))return map;
  if(action==="rename")return mapData(map,rootId,"rows",renameDimension(rows,id,title??""));
  if(action==="up"||action==="down")return mapData(map,rootId,"rows",shiftDimension(rows,id,action==="up"?-1:1));
  const topics={...map.topics,[rootId]:topicData(root,"rows",rows.filter(row=>row.id!==id))};
  for(const columnId of root.childIds){
    const column=topics[columnId],pending:Id[]=[],childIds=column.childIds.filter(child=>{
      if(topics[child].structureData?.rowId!==id)return true;
      pending.push(child);return false;
    });
    if(!pending.length)continue;
    topics[columnId]={...column,childIds};
    while(pending.length){
      const item=pending.pop()!;
      for(const child of topics[item].childIds)pending.push(child);
      delete topics[item];
    }
  }
  return {...map,topics};
}
