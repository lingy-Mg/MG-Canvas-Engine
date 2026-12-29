import {isImageAsset,objectById} from "../core/document.ts";
import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import {flowGroupOf,groupUnit} from "../core/flow-groups.ts";
import {address} from "../core/binding-keys.ts";
import {filePreview,previewFormat} from "./file-preview.ts";
import {taskValue} from "../core/task-links.ts";
import {walkTopics} from "../core/topic-tree.ts";
import {ganttPlan} from "./gantt.ts";
import {localToday} from "./gantt-chart.ts";
import {completedTopicIds} from "./mindmap-completion.ts";
import {mindDensity,mindSpacing} from "./mindmap-density.ts";
import {reject} from "./board-commands.ts";
import {graphemePrefix} from "./text-layout.ts";
import {DEFAULT_SECTION_TITLE} from "../core/section.ts";

export const CONTEXT_FORMAT="mgcanvas-context/1";
const TEXT_LIMIT=512;
export type ContextKind=BoardObject["kind"]|"taskLink"|"ganttTask"|"topic"|"cell"|"group"|"interaction"|"binding";
export type ContextQuery={ids?:readonly Id[];kind?:ContextKind;query?:string;offset?:number;limit?:number};
type Entry={kind:ContextKind;id:Id;topicId?:Id;text?:string}&Record<string,unknown>;

function objectEntry(doc:BoardDocument,item:BoardObject):Entry{
  const {id,kind}=item,group=flowGroupOf(doc,id),base={id,kind,...(group?{group}:{})};
  switch(item.kind){
    case "shape":return {...base,shape:item.shape,text:item.label,...(item.content?{contentKind:item.content.kind}:{}),
      ...(item.assetId?{assetId:item.assetId}:{}),...(item.imageSettings?{imageSettings:item.imageSettings}:{})};
    case "connector":return {...base,text:item.label,from:item.from,to:item.to,arrow:item.arrow};
    case "mindmap":return {...base,rootId:item.rootId,layout:item.layout,text:item.topics[item.rootId].text,
      ...(item.density?{density:mindDensity(item),spacing:mindSpacing(item)}:{})};
    case "text":return {...base,text:item.text};
    case "gantt":return {...base,text:item.title,rows:item.tasks.length};
    case "timer":return {...base,at:item.at,width:item.width,height:item.height,rotation:item.rotation,mode:item.mode,seconds:item.seconds,audible:item.audible,
      ...(item.title?{title:item.title}:{}),...(item.progress?{progress:item.progress}:{})};
    case "calendar":return {...base,at:item.at,width:item.width,height:item.height,rotation:item.rotation,month:item.month};
    case "table":return {...base,at:item.at,width:item.width,height:item.height,rotation:item.rotation,rows:item.cells.length,cols:item.cells[0].length};
    case "section":return {...base,text:item.title.trim()||DEFAULT_SECTION_TITLE,description:item.description,color:item.color};
    case "image":{
      const asset=doc.assets[item.assetId];
      return isImageAsset(asset)?{...base,assetId:asset.id,mime:asset.mime,pixelWidth:asset.pixelWidth,pixelHeight:asset.pixelHeight}:base;
    }
    case "attachment":{
      const asset=item.assetId?doc.assets[item.assetId]:undefined;
      return {...base,text:item.name,assetId:item.assetId,width:item.width,height:item.height,
        previewFormat:previewFormat(item.name)??null,previewFrame:Boolean(filePreview(item)),
        ...(item.reference?{reference:item.reference.kind}:asset&&!isImageAsset(asset)?{byteLength:asset.byteLength}:{})};
    }
    default:return base;
  }
}

function* interactionEntries(doc:BoardDocument,id:Id,item:BoardObject):Generator<Entry>{
  const c=item.interaction;
  if(!c)return;
  const label=(objectEntry(doc,item) as Entry).text??id;
  for(const config of [c,...c.hotspots??[]]){
    const topicId=config.sourceTopic;
    const title=topicId&&item.kind==="mindmap"?item.topics[topicId]?.text:label;
    yield {kind:"interaction",id,topicId,text:[title,config.kind,config.command].filter(Boolean).join(" · "),control:config.kind,
      version:config.version,enabled:!config.disabled,script:!!config.script,trigger:config.trigger,
      target:config.target,field:config.field,actions:config.effects?.length,links:config.links?.length};
  }
}

function* topicEntries(id:Id,item:Extract<BoardObject,{kind:"mindmap"}>):Generator<Entry>{
  const completed=completedTopicIds(item);
  for(const {topic,parentId,depth,position} of walkTopics(item)){
    yield {kind:"topic",id,topicId:topic.id,parentId,depth,position,collapsed:topic.collapsed,
      ...(topic.image?{image:topic.image}:{}),
      completed:completed.has(topic.id),...(topic.date?{date:topic.date}:{}),...(topic.endDate?{endDate:topic.endDate}:{}),...(topic.note?{hasNote:true}:{}),
      ...(topic.work?{work:topic.work}:{}),...(topic.task?{task:topic.task}:{}),childCount:topic.childIds.length,text:topic.text};
  }
}

function* contextEntries(doc:BoardDocument,ids:readonly Id[],kind:ContextKind|undefined):Generator<Entry>{
  if(kind==="group"){
    const locked=new Set(doc.layerLocks?.ids);
    for(const id of ids){
      const group=flowGroupOf(doc,id),objectIds=groupUnit(doc,id);
      yield {kind,id,...(group?{group}:{}),members:doc.flowGroups!.members[id],objectIds,lockedIds:objectIds.filter(key=>locked.has(key))};
    }
    return;
  }
  for(const id of ids){
    const item=doc.objects[id];
    if(kind==="taskLink"){
      for(const m of item.taskLinks??[])yield {kind,id,key:m.key,linkId:m.group,host:item.kind,...taskValue(item,m.key)};
      continue;
    }
    if(kind==="binding"){
      for(const link of item.interaction?.links??[]){
        const {cell,task,field,both}=link;
        yield {kind,id,cell,task,field,both:!!both,text:[id,task.id,task.topicId,field].filter(Boolean).join(" · ")};
      }
      continue;
    }
    if(kind==="interaction"){
      yield* interactionEntries(doc,id,item);
      continue;
    }
    if(!kind||kind===item.kind)yield objectEntry(doc,item);
    if(item.kind==="mindmap"&&(!kind||kind==="topic")){
      yield* topicEntries(id,item);
    }
    if(item.kind==="gantt"&&(!kind||kind==="ganttTask")){
      for(const row of ganttPlan(item,localToday()).rows){
        const {topic,progress,parentId,depth,summary,conflicts}=row;
        yield {kind:"ganttTask",id,taskId:topic.id,text:topic.text,parentId,depth,progress,summary,
          date:row.start,endDate:summary?row.finish:topic.endDate,owner:topic.task?.owner,predecessors:topic.task?.predecessors,conflicts};
      }
    }
    if(item.kind==="table"&&(!kind||kind==="cell")){
      for(const [row,cells] of item.cells.entries())for(const [col,cell] of cells.entries()){
        yield {kind:"cell",id,row,col,text:cell.text,...(item.bindingKeys?{rowKey:item.bindingKeys.rows[row],colKey:item.bindingKeys.cols[col]}:{})};
      }
    }
  }
}

export function readBoardContext(doc:BoardDocument,{ids,kind,query,offset=0,limit=20}:ContextQuery,title?:string){
  if(kind==="group"){
    const groups=doc.flowGroups?.members??{};
    for(const id of ids??[])if(!Object.hasOwn(groups,id))reject("NOT_FOUND","Unknown group ID: "+id);
    ids??=Object.keys(groups);
  }else for(const id of ids??[])if(!objectById(doc,id))reject("NOT_FOUND","Unknown object ID: "+id);
  const needle=query?.trim().normalize("NFC");
  const pattern=needle&&new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"iu");
  const entries:Entry[]=[];
  let skipped=0,nextOffset:number|null=null;
  for(const entry of contextEntries(doc,ids??doc.order,kind)){
    const source=(pattern?entry.text?.normalize("NFC"):entry.text)??"";
    const match=pattern?pattern.exec(source):null;
    if(pattern&&!match&&!pattern.test(entry.topicId??String(entry.taskId??entry.id)))continue;
    if(skipped<offset){skipped++;continue;}
    if(entries.length===limit){nextOffset=offset+entries.length;break;}
    // Resolve stable keys only for returned rows, after filtering and paging.
    if(entry.kind==="binding"){
      const table=doc.objects[entry.id];
      if(table.kind==="table")Object.assign(entry,address(table,entry.cell as import("../core/interactions.ts").Reference));
    }
    if(entry.text!==undefined&&entry.text.length>TEXT_LIMIT){
      const start=graphemePrefix(source,Math.max(0,(match?.index??0)-80)).length;
      entries.push({...entry,text:graphemePrefix(source.slice(start),TEXT_LIMIT),textTruncated:true});
    }else entries.push(entry);
  }
  addEditContext(doc,entries);
  return {format:CONTEXT_FORMAT,board:{id:doc.id,title:title&&graphemePrefix(title,TEXT_LIMIT),schemaVersion:doc.schemaVersion,objectCount:doc.order.length},
    offset,nextOffset,entries};
}

function addEditContext(doc:BoardDocument,entries:Entry[]){
  if(doc.layerLocks){
    const locked=new Set(doc.layerLocks.ids);
    for(const entry of entries)if(locked.has(entry.id))entry.savedLock=true;
  }
  if(doc.flowGroups)for(const entry of entries){
    if(entry.kind!=="taskLink"&&entry.kind!=="ganttTask"&&entry.kind!=="topic"&&entry.kind!=="cell"&&entry.kind!=="interaction"&&entry.kind!=="binding")continue;
    const group=flowGroupOf(doc,entry.id);
    if(group)entry.group=group;
  }
}
