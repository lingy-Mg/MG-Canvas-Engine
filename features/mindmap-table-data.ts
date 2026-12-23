import type {Id,MindMap,Topic} from "../core/document.ts";
import {prunePredecessors} from "./topic-task.ts";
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
  const topic=map.topics[topicId],next=withTreeCell(topic,columnId,value);
  if(next===topic)return map;
  return {...map,topics:{...map.topics,[topic.id]:next}};
}
/** The caller resolves the column against its owning table before staging a row. */
export function withTreeCell(topic:Topic,columnId:Id,value:string):Topic{
  if(!validMindCellValue(value))throw new Error("树型表格单元格最多 400 个字符");
  const cells=topic.structureData?.cells;
  if((cells?.[columnId]??"")===value)return topic;
  const next={...cells};
  if(value)next[columnId]=value;else delete next[columnId];
  return topicData(topic,"cells",Object.keys(next).length?next:undefined);
}

type MatrixBand={id?:Id;title:string};
const rowTitle=(index:number)=>`第 ${index+1} 行`;

export function matrixBands(map:MindMap,rootId:Id){
  const root=map.topics[rootId],bands:MatrixBand[]=[...root.structureData?.rows??[]],byTopic=new Map<Id,number>();
  const byId=new Map(bands.map((row,index)=>[row.id!,index])),byTitle=new Map<string,number[]>(),positional:number[]=[];
  const columns=root.childIds.map(id=>map.topics[id]).filter(column=>!column.branchStructure).map(column=>
    column.childIds.map(id=>({topic:map.topics[id],key:normalizeBreaks(map.topics[id].text).trim()})));
  const seen=new Set<string>(),shared=new Set<string>();
  for(const column of columns)for(const key of new Set(column.map(cell=>cell.key))){
    if(!key)continue;
    if(seen.has(key))shared.add(key);else seen.add(key);
  }
  function locate(title:string,index:number){
    let matches=byTitle.get(title);if(!matches)byTitle.set(title,matches=[]);
    matches.push(index);
  }
  bands.forEach(({title},index)=>locate(title,index));
  for(const column of columns){
    const used=new Set<number>(),nextMatch=new Map<string,number>();
    for(const {topic} of column){
      const rowId=topic.structureData?.rowId,index=rowId===undefined?undefined:byId.get(rowId);
      if(index!==undefined&&!used.has(index)){byTopic.set(topic.id,index);used.add(index);}
    }
    let position=0;
    for(const {topic,key} of column){
      if(byTopic.has(topic.id))continue;
      const matches=byTitle.get(key)??[];
      let next=nextMatch.get(key)??0,index:number|undefined;
      while(next<matches.length&&used.has(matches[next]))next++;
      if(next<matches.length){index=matches[next];nextMatch.set(key,next+1);}
      else if(shared.has(key)){index=bands.length;bands.push({title:key});locate(key,index);nextMatch.set(key,next+1);}
      else{
        index=positional[position++];
        if(index===undefined){index=bands.length;positional.push(index);bands.push({title:rowTitle(index)});}
      }
      byTopic.set(topic.id,index);used.add(index);
    }
  }
  if(!bands.length&&columns.length)bands.push({title:rowTitle(0)});
  return {bands,byTopic};
}

export function materializeMatrixRows(map:MindMap,rootId:Id):MindMap{
  const explicit=map.topics[rootId].structureData?.rows,{bands,byTopic}=matrixBands(map,rootId);
  if((explicit?.length??0)===bands.length&&Array.from(byTopic).every(([id,index])=>map.topics[id].structureData?.rowId===bands[index].id))return map;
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

export function matrixCellTopic(map:MindMap,columnId:Id,rowId:Id):Topic|undefined{
  return map.topics[columnId].childIds.map(id=>map.topics[id]).find(topic=>topic.structureData?.rowId===rowId);
}

export function withMatrixCellRow(map:MindMap,topicId:Id,rowId:Id):MindMap{
  return mapData(map,topicId,"rowId",rowId);
}

export function renameMatrixRowAt(map:MindMap,rootId:Id,slot:number,title:string):MindMap{
  const band=matrixBands(map,rootId).bands[slot];
  if(!band||band.title===title||!validDimensionTitle(title))return map;
  const prepared=materializeMatrixRows(map,rootId),row=prepared.topics[rootId].structureData!.rows![slot];
  return changeMatrixRow(prepared,rootId,"rename",row.id,title);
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
    const row={id:nextId("row",id=>rows.some(row=>row.id===id)),title:rowTitle(rows.length)};
    const topics={...map.topics,[rootId]:topicData(root,"rows",[...rows,row])};
    for(const column of root.childIds)if(!topics[column].branchStructure)addCells(topics,column,[row]);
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
  prunePredecessors(topics);
  return {...map,topics};
}
