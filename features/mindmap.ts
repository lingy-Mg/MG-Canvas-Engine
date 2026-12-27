import {MAX_TOPIC_LENGTH} from "./plain-text.ts";
import {boundedTextEdit,normalizeBreaks} from "./text-layout.ts";
import { isDirectionalMindLayout,isMindLayout,isTextAlign,isTopicAppearance,objectById } from "../core/document.ts";
import {prunePredecessors,remapPredecessors} from "./topic-task.ts";
import {projectedSummaries,pruneMindSummaries,remapMindSummaries,summaryPasteSlots,validSplitSummaries,type SplitSummary} from "./mindmap-summary.ts";
import {summaryAnchor} from "../scene/mindmap-summary.ts";
import {scheduleRows,withSchedule} from "./mindmap-schedule.ts";
import type {ScheduledAddition,TopicDates} from "./mindmap-schedule.ts";
import {validStructureOption} from "../core/mind-structure.ts";
import type {MindStructureOptions} from "../core/mind-structure.ts";
import {withMindSpacing} from "./mindmap-density.ts";
import { allocateId } from "../core/id.ts";
import type { BoardDocument,Id,MindMap,Topic,TopicAppearance } from "../core/document.ts";
import type { Point } from "../core/geometry.ts";
import { gridPoint, roundWorld } from "../core/geometry.ts";
import type { EditorSession } from "../session/editor.ts";
import {inheritTopicParents,parentIndex,topicBox,topicStructureView,topicTextAlign} from "./mindmap-layout.ts";
import {removedTopicEndpointPatches} from "./flow-ports.ts";
export {parentIndex} from "./mindmap-layout.ts";
import {topicCompletionLabel,withTopicCompletion} from "./mindmap-completion.ts";
import {fillMatrixColumn,materializeMatrixRows,matrixCellTopic,withMatrixCellRow} from "./mindmap-table-data.ts";

export type TopicRef=Readonly<{mapId:Id;topicId:Id}>;
export type TopicRelation="child"|"sibling"|"sibling-before";
export type TopicDrop=Readonly<{target:Id;place:"child"|"before"|"after";side?:Topic["side"]}>;
export const MIND_THEMES=["spectrum","indigo","mint","warm"] as const;
export {MAX_TOPIC_LENGTH} from "./plain-text.ts";
export type MindTheme=typeof MIND_THEMES[number];
export type MatrixCellRef=Readonly<{mapId:Id;rootId:Id;columnId:Id;rowSlot:number}>;
export type TopicDraft=Readonly<{generation:symbol;before?:MindMap;map:MindMap;topicId:Id;newTopic:boolean;
  addition?:{relativeTo:Id;relation:TopicRelation};matrixCell?:MatrixCellRef}>;
export function getMap(editor:EditorSession,id:Id):MindMap|undefined{
  const item=objectById(editor.doc,id);return item?.kind==="mindmap"?item:undefined;
}
export function topSide(map:MindMap,id:Id):Topic["side"]|undefined{
  if(map.layout==="left"||map.layout==="right")return map.layout;
  if(id===map.rootId)return undefined;
  const parents=parentIndex(map);
  let child=id;
  while(parents.has(child)&&parents.get(child)!==map.rootId)child=parents.get(child)!;
  const i=map.topics[map.rootId].childIds.indexOf(child);
  if(i<0)return undefined;
  return map.topics[child].side??(i%2?"left":"right");
}
/** Switching one primary branch preserves sibling order, colors and the other siblings' displayed sides. */
export function withBranchSide(map:MindMap,id:Id,side:"left"|"right"):MindMap|undefined{
  return withBranchSides(map,new Set([id]),side);
}
function withBranchSides(map:MindMap,moved:ReadonlySet<Id>,side:"left"|"right"):MindMap|undefined{
  const children=map.topics[map.rootId].childIds;
  const fixed=map.layout==="left"||map.layout==="right"?map.layout:undefined;
  const priorSide=(id:Id,index:number)=>fixed??map.topics[id].side??(index%2?"left":"right");
  if(!children.some((id,i)=>moved.has(id)&&priorSide(id,i)!==side))return;
  const topics={...map.topics};
  children.forEach((child,index)=>{
    const current=topics[child];
    const next=moved.has(child)?side:priorSide(child,index);
    if(current.side!==next)topics[child]={...current,side:next};
  });
  return {...map,layout:isDirectionalMindLayout(map.layout)?"balanced":map.layout,topics};
}
/** Change the side and the visible sibling slot as a single tree transaction. */
export function planPrimaryDrop(map:MindMap,ids:readonly Id[],drop:TopicDrop):MindMap|undefined{
  const children=map.topics[map.rootId].childIds,moved=new Set(ids);
  if(!isDirectionalMindLayout(map.layout)||!drop.side||moved.has(drop.target))return;
  const switched=withBranchSides(map,moved,drop.side)??map;
  if(drop.place==="child")return drop.target===map.rootId&&switched!==map?switched:undefined;
  const peers=children.filter((child,i)=>switched.layout!=="balanced"||(switched.topics[child].side??(i%2?"left":"right"))===drop.side);
  const remaining=peers.filter(id=>!moved.has(id)),targetPos=remaining.indexOf(drop.target);
  if(targetPos<0)return;
  remaining.splice(targetPos+(drop.place==="after"?1:0),0,...ids);
  if(remaining.every((id,i)=>id===peers[i]))return switched===map?undefined:switched;
  return planTopicMoves(switched,ids,drop);
}
// Colors travel with primary branches. Only an order that differs from palette order needs storing.
function keepBranchColors(before:MindMap,after:MindMap):MindMap{
  const old=before.topics[before.rootId].childIds,ids=after.topics[after.rootId].childIds;
  if(old===ids)return after;
  const slots=new Map(old.map((id,i)=>[id,before.branchColors?.[i]??i]));
  const used=new Set(ids.map(id=>slots.get(id)));let firstFree=0;
  const branchColors=ids.map(id=>{
    const prior=slots.get(id);if(prior!==undefined)return prior;
    while(used.has(firstFree))firstFree++;
    return firstFree++;
  });
  if(branchColors.some((slot,i)=>slot!==i))return {...after,branchColors};
  const {branchColors:_colors,...natural}=after;return natural;
}
/** Project the chosen topics into trees, retaining their nearest chosen ancestor and sibling order. */
export function selectedTopicTrees(map:MindMap,include:(id:Id)=>boolean,split?:SplitSummary[]):MindMap[]{
  type Tree={rootId:Id;topics:Record<Id,Topic>};
  const trees:Tree[]=[];
  const pending:Array<{id:Id;tree?:Tree;children?:Id[]}>=[{id:map.rootId}];
  while(pending.length){
    const entry=pending.pop()!,topic=map.topics[entry.id];
    let {tree,children}=entry;
    if(include(topic.id)){
      if(!tree){tree={rootId:topic.id,topics:Object.create(null)};trees.push(tree);}
      children?.push(topic.id);children=[];
      const {side,...data}=topic;
      tree.topics[topic.id]={...data,childIds:children,...(side&&tree.rootId!==topic.id?{side}:{})};
    }
    for(let i=topic.childIds.length-1;i>=0;i--)pending.push({id:topic.childIds[i],tree,children});
  }
  const projected=trees.map(({rootId,topics},i)=>{
    const box=rootId!==map.rootId?topicBox(map,rootId)?.box:undefined;
    const origin=box?gridPoint({x:box.at.x+box.width/2,y:box.at.y+box.height/2}):map.origin;
    const {branchColors:_colors,...base}=map;
    prunePredecessors(topics);
    const tree={...base,id:i?allocateId("map"):map.id,rootId,origin,topics};
    return rootId===map.rootId?keepBranchColors(map,tree):tree;
  });
  return map.summaries?projectedSummaries(map,projected,split):projected;
}
/** A partial marquee can delete individual topics. Its surviving children stay in the tree. */
export function withoutSelectedTopics(map:MindMap,selected:ReadonlySet<Id>):MindMap|undefined{
  if(selected.size===Object.keys(map.topics).length)return;
  if(!selected.size||selected.size===1&&selected.has(map.rootId))return map;
  const remaining=pruneMindSummaries(map,selectedTopicTrees(map,id=>id===map.rootId||!selected.has(id))[0],summaryAnchor);
  const previous=map.topics[map.rootId].childIds,children=remaining.topics[map.rootId].childIds;
  if(map.layout==="left"||map.layout==="right"||children.length===previous.length&&children.every((id,i)=>id===previous[i]))return remaining;
  const topics=stabilizeRootSides(map,{...remaining.topics}),prior=new Set(previous);
  for(const id of children)if(!prior.has(id))topics[id]={...topics[id],side:topSide(map,id)};
  return {...remaining,topics};
}
// Pin imported/legacy implicit sides when changing root order; untouched branches
// must not flip from left to right just because an earlier sibling was moved.
function stabilizeRootSides(previous:MindMap,topics:Record<Id,Topic>,except?:ReadonlySet<Id>):Record<Id,Topic>{
  previous.topics[previous.rootId].childIds.forEach((id,i)=>{
    const topic=topics[id];
    if(!except?.has(id)&&topic&&!topic.side)topics[id]={...topic,side:i%2?"left":"right"};
  });
  return topics;
}
function newRootSide(map:MindMap,i:number):Topic["side"]{
  return map.layout==="left"||map.layout==="right"?map.layout:i%2?"left":"right";
}
export function visibleTopic(map:MindMap,id:Id):Id{
  if(!Object.hasOwn(map.topics,id))return map.rootId;
  const parents=parentIndex(map);
  let current=id, visible=id;
  while(parents.has(current)){
    current=parents.get(current)!;
    if(map.topics[current].collapsed)visible=current;
  }
  return visible;
}
const revealedPaths=new WeakMap<MindMap["topics"],{id:Id;topics:MindMap["topics"]}>();
/** Display-only. Unfold just the selected topic's ancestors, preserving all
 * committed objects for history, serialization and authoring commands. */
export function revealTopicPath(map:MindMap,id:Id):MindMap{
  if(!Object.hasOwn(map.topics,id))return map;
  const prior=revealedPaths.get(map.topics);
  if(prior?.id===id)return prior.topics===map.topics?map:{...map,topics:prior.topics};
  const parents=parentIndex(map);let topics:Record<Id,Topic>|undefined;
  for(let ancestor=parents.get(id);ancestor;ancestor=parents.get(ancestor)){
    const topic=map.topics[ancestor];if(!topic.collapsed)continue;
    topics??={...map.topics};topics[ancestor]={...topic,collapsed:false};
  }
  revealedPaths.set(map.topics,{id,topics:topics??map.topics});
  return topics?{...map,topics}:map;
}
export function initialMindMap(origin:Point,id:Id,rootId:Id):MindMap{
  return {
    id,kind:"mindmap",origin:gridPoint(origin),rootId,layout:"balanced",theme:"spectrum",
    topics:{[rootId]:{id:rootId,text:"中心主题",collapsed:false,childIds:[]}},
  };
}
export function newMindDraft(editor:EditorSession,origin:Point,id=allocateId("map"),rootId=allocateId("topic")):TopicDraft{
  return {generation:editor.generation,topicId:rootId,newTopic:true,map:initialMindMap(origin,id,rootId)};
}
export function topicDraft(editor:EditorSession,ref:TopicRef,relation?:TopicRelation,newId?:Id):TopicDraft|undefined{
  const map=getMap(editor,ref.mapId);
  if(!map||!Object.hasOwn(map.topics,ref.topicId))return;
  const target=map.topics[ref.topicId];
  if(!relation){
    const parents=parentIndex(map),column=map.topics[parents.get(target.id)??""],scope=column&&parents.get(column.id);
    const matrix=scope&&!column.branchStructure&&isMatrixRoot(map,scope)?materializeMatrixRows(map,scope):map;
    return {generation:editor.generation,before:map,map:matrix,topicId:target.id,newTopic:false};
  }
  const id=newId??allocateId("topic"), planned=planTopicAddition(map,target.id,relation,id);
  if(planned)return {generation:editor.generation,before:map,map:planned.map,topicId:id,newTopic:true,addition:{relativeTo:target.id,relation}};
}

function isMatrixRoot(map:MindMap,rootId:Id):boolean{
  return (rootId===map.rootId?map.layout:map.topics[rootId]?.branchStructure?.layout)==="matrix";
}

export function matrixCellDraft(editor:EditorSession,ref:MatrixCellRef,recoverId?:Id):TopicDraft|undefined{
  const {mapId,rootId,columnId,rowSlot}=ref,before=getMap(editor,mapId);
  if(!before||editor.isLocked(mapId)||editor.isHidden(mapId)||!isMatrixRoot(before,rootId))return;
  const root=before.topics[rootId],column=before.topics[columnId];
  if(root.collapsed||!column||column.branchStructure||!root.childIds.includes(columnId))return;
  const prepared=materializeMatrixRows(before,rootId),row=prepared.topics[rootId].structureData?.rows?.[rowSlot];
  if(!row)return;
  const existing=matrixCellTopic(prepared,columnId,row.id);
  if(existing){
    if(recoverId!==undefined&&existing.id!==recoverId)return;
    const map=column.collapsed?{...prepared,topics:{...prepared.topics,[columnId]:{...prepared.topics[columnId],collapsed:false}}}:prepared;
    return {generation:editor.generation,before,map,topicId:existing.id,newTopic:false,matrixCell:ref};
  }
  let id=recoverId??allocateId("topic");
  while(recoverId===undefined&&Object.hasOwn(prepared.topics,id))id=allocateId("topic");
  const inserted=planTopicAddition(prepared,columnId,"child",id);
  if(!inserted)return;
  const map=withMatrixCellRow(withTopicInput(inserted.map,id,"",false),id,row.id);
  return {generation:editor.generation,before,map,topicId:id,newTopic:true,matrixCell:ref};
}

export function planTopicAddition(map:MindMap,targetId:Id,relation:TopicRelation,id:Id) {
  if(!Object.hasOwn(map.topics,targetId)||Object.hasOwn(map.topics,id)||map.summaries?.some(s=>s.id===id))return;
  const target=map.topics[targetId];
  const parent=relation==="child"?target:map.topics[parentIndex(map).get(target.id)??""];
  if(!parent)return;
  const children=[...parent.childIds];
  const position=relation==="child"?children.length:children.indexOf(target.id)+(relation==="sibling"?1:0);
  children.splice(position,0,id);
  const side=parent.id!==map.rootId?undefined:relation==="child"?newRootSide(map,parent.childIds.length):topSide(map,target.id);
  const newTopic:Topic={id,text:"新主题",childIds:[],collapsed:false,...(side?{side}:{})};
  const topics={...map.topics,[parent.id]:{...parent,childIds:children,collapsed:false},[id]:newTopic};
  const next=keepBranchColors(map,{...map,topics:parent.id===map.rootId?stabilizeRootSides(map,topics):topics});
  return {map:next,parentId:parent.id,position};
}

export function addMatrixColumn(map:MindMap,rootId:Id):MindMap{
  const withRows=materializeMatrixRows(map,rootId);
  let id=allocateId("topic");while(Object.hasOwn(withRows.topics,id))id=allocateId("topic");
  const added=planTopicAddition(withRows,rootId,"child",id);
  return added?fillMatrixColumn(added.map,rootId,id):map;
}

export function commitMindTableChange(editor:EditorSession,map:MindMap,label:string,removedTopics=false):boolean{
  const before=getMap(editor,map.id);
  if(before?.summaries&&map.topics!==before.topics)map=pruneMindSummaries(before,map,summaryAnchor);
  if(!before||map===before)return false;
  if(!removedTopics)return editMap(editor,map,label);
  const patches=[{op:"putObject" as const,value:map},...removedTopicEndpointPatches(editor.doc,map,editor.deleteConnectedLines)];
  return editor.commitEdit({label,patches},editor.generation,[map.id]);
}

export function planTopicPaste(map:MindMap,targetId:Id,trees:readonly MindMap[],split?:readonly SplitSummary[]){
  if(!trees.length||!Object.hasOwn(map.topics,targetId)||split&&!validSplitSummaries(split,trees))return;
  const parent=map.topics[targetId],childIds=[...parent.childIds],topics={...map.topics};
  const used=new Set(Object.keys(topics));
  const summaries=[...map.summaries??[]],owners=new Map<Id,Map<Id,Id>>();
  const slots=split&&targetId===map.rootId&&map.layout==="balanced"?summaryPasteSlots(trees,split):undefined;
  for(const [i,tree] of trees.entries()){
    const ids=new Map<Id,Id>();
    for(const oldId of Object.keys(tree.topics)){
      let id=allocateId("topic");while(used.has(id))id=allocateId("topic");
      used.add(id);ids.set(oldId,id);
    }
    if(split)owners.set(tree.id,ids);
    if(tree.summaries)for(const s of remapMindSummaries(tree.summaries,ids))summaries.push(s);
    const slot=slots?parent.childIds.length+slots[i]:childIds.length;
    const rootId=ids.get(tree.rootId)!,side=targetId===map.rootId?newRootSide(map,slot):undefined;
    childIds.push(rootId);
    for(const {side:_side,...source} of Object.values(tree.topics)){
      const id=ids.get(source.id)!;
      const after=source.work?.after;
      const previous=after&&!after.lost&&after.id===tree.id&&after.topicId?ids.get(after.topicId):undefined;
      topics[id]={...remapPredecessors(source,ids),id,childIds:source.childIds.map(child=>ids.get(child)!),
        ...(after?{work:{...source.work,after:previous?{id:map.id,topicId:previous}:{...after,lost:true as const}}}:{}),
        collapsed:source.collapsed&&source.childIds.length>0,...(id===rootId&&side?{side}:{})};
    }
  }
  topics[targetId]={...parent,childIds,collapsed:false};
  for(const {summary,owners:keys} of split??[]){
    const topicIds=summary.topicIds.map((id,i)=>owners.get(keys[i])!.get(id)!);
    summaries.push({...summary,id:allocateId("summary"),topicIds});
  }
  if(summaries.length)map={...map,summaries};
  const next=keepBranchColors(map,{...map,topics:targetId===map.rootId?stabilizeRootSides(map,topics):topics});
  return {map:next,topicId:childIds[parent.childIds.length]};
}

export function importTopicOutline(editor:EditorSession,text:string,origin:Point,target?:TopicRef):TopicRef|undefined{
  if(editor.busy||target&&(editor.isLocked(target.mapId)||editor.isHidden(target.mapId)))return;
  if(target&&!Object.hasOwn(getMap(editor,target.mapId)?.topics??{},target.topicId))return;
  return importTopicRows(editor,parseTopicOutline(text),origin,{target,label:"粘贴导入脑图"});
}
export function parseTopicOutline(text:string):readonly TopicOutlineRow[]{
  const rows:{text:string;depth:number;parent?:number}[]=[],stack:number[]=[];
  for(const [index,line] of normalizeBreaks(text).split("\n").entries()){
    const indent=/^(?:[ \t\u00a0\u3000]|&#x20;)+/i.exec(line)?.[0]??"";
    const body=line.slice(indent.length).trimEnd();
    const label=body.replace(/^\\?-(?:[ \t\u00a0\u3000]+|$)/,"").replace(/\\$/,match=>body.startsWith("\\-")?"":match).trim()
      .replace(/\\\\n|\\n/g,match=>match==="\\n"?"\n":"\\n");
    if(!label.trim())continue;
    if(label.length>MAX_TOPIC_LENGTH)throw new Error(`第 ${index+1} 行过长，每个主题最多 ${MAX_TOPIC_LENGTH} 个字符。`);
    let depth=0;
    for(const char of indent.replaceAll(/&#x20;/gi," "))depth+=char==="\t"?4-depth%4:char==="\u3000"?2:1;
    while(stack.length&&rows[stack.at(-1)!].depth>=depth)stack.pop();
    rows.push({text:label,depth,parent:stack.at(-1)});stack.push(rows.length-1);
  }
  if(!rows.length)throw new Error("请粘贴至少一行主题文字。");
  return rows;
}

export type TopicOutlineRow=Readonly<{text:string;parent?:number}>;
export function importTopicRows(editor:EditorSession,rows:readonly TopicOutlineRow[],origin:Point,
  {target,rootTitle,label="导入脑图文件"}:{target?:TopicRef;rootTitle?:string;label?:string}={}):TopicRef|undefined{
  if(!rows.length||editor.busy||target&&(editor.isLocked(target.mapId)||editor.isHidden(target.mapId)))return;
  const map=target?getMap(editor,target.mapId):newMindDraft(editor,origin).map;
  if(!map)return;
  const next=withTopicRows(map,rows,target?.topicId,rootTitle);
  if(next&&editor.commitEdit({label,patches:[{op:"putObject",value:next}]},editor.generation,[map.id]))return {mapId:map.id,topicId:target?.topicId??map.rootId};
}

export function withTopicRows(map:MindMap,rows:readonly TopicOutlineRow[],target?:Id,rootTitle?:string):MindMap|undefined{
  if(!rows.length)return;
  const parentId=target??map.rootId;
  if(!Object.hasOwn(map.topics,parentId))return;
  let roots=0;
  for(const [i,row] of rows.entries()){
    if(typeof row.text!=="string"||row.text.length>MAX_TOPIC_LENGTH||row.parent!==undefined&&
      (!Number.isInteger(row.parent)||row.parent<0||row.parent>=i))throw new Error("脑图大纲包含无效主题或层级。");
    if(row.parent===undefined)roots++;
  }

  const useFirstAsRoot=!target&&roots===1;
  const parent=map.topics[parentId],childIds=[...parent.childIds];
  const additions=new Map<Id,Topic&{childIds:Id[]}>();
  const used=new Set(Object.keys(map.topics));
  const ids:Id[]=[];
  for(const [i,row] of rows.entries()){
    if(i===0&&useFirstAsRoot){ids.push(parentId);continue;}
    let id=allocateId("topic");while(used.has(id))id=allocateId("topic");
    used.add(id);ids.push(id);
    const parentRow=row.parent===undefined?undefined:additions.get(ids[row.parent]);
    const children=parentRow?.childIds??childIds;
    const side=!parentRow&&parentId===map.rootId?newRootSide(map,children.length):undefined;
    children.push(id);additions.set(id,{id,text:row.text,collapsed:false,childIds:[],...(side?{side}:{})});
  }
  const topics={...map.topics,...Object.fromEntries(additions),[parentId]:{...parent,childIds,collapsed:false,
    text:useFirstAsRoot?rows[0].text:!target&&rootTitle?rootTitle:parent.text}};
  return keepBranchColors(map,{...map,topics:parentId===map.rootId?stabilizeRootSides(map,topics):topics});
}
export function finishTopicDraft(editor:EditorSession,draft:TopicDraft,input:string):boolean{
  if(editor.generation!==draft.generation||objectById(editor.doc,draft.map.id)!==draft.before)return false;
  const topic=draft.map.topics[draft.topicId];
  if(!draft.newTopic&&normalizeBreaks(input)===normalizeBreaks(topic.text))return false;
  if(draft.newTopic&&draft.matrixCell&&!input.trim())return false;
  const map=withTopicInput(draft.map,topic.id,input,draft.newTopic);
  const label=draft.matrixCell?"编辑矩阵单元格":draft.newTopic?(draft.before?"新增脑图主题":"创建脑图"):"修改脑图主题";
  return editor.commitEdit({label,patches:[{op:"putObject",value:map}]},draft.generation,[map.id]);
}
export function withTopicInput(map:MindMap,id:Id,input:string,newTopic:boolean):MindMap {
  const topic=map.topics[id],before=newTopic?"":normalizeBreaks(topic.text);
  const entered=boundedTextEdit(before,normalizeBreaks(input),Math.max(MAX_TOPIC_LENGTH,before.length));
  const text=newTopic&&!entered?topic.text:entered;
  return text===topic.text?map:{...map,topics:{...map.topics,[id]:{...topic,text}}};
}
export function withTopicDate(map:MindMap,id:Id,date:string|undefined,endDate?:string):MindMap|undefined{
  return withSchedule(map,new Map([[id,{date,endDate}]]));
}
export function finishTimelineDraft(editor:EditorSession,draft:TopicDraft,date:string|undefined,title:string,endDate?:string):boolean{
  const {before,map,topicId,newTopic,generation}=draft;
  if(!before||editor.busy||editor.generation!==generation||getMap(editor,map.id)!==before||
    editor.isLocked(map.id)||editor.isHidden(map.id)||newTopic&&date===undefined)return false;
  const dated=withTopicDate(map,topicId,date,endDate);
  if(!dated)return false;
  const next=newTopic?withTopicInput(dated,topicId,title,true):dated;
  return next===before||editMap(editor,next,newTopic?"新增时间点":date?"修改主题日期":"清除主题日期");
}
export function finishSchedule(editor:EditorSession,draft:TopicDraft,changes:ReadonlyMap<Id,TopicDates>,additions:readonly ScheduledAddition[]):boolean{
  const {before,map,topicId:rootId,generation}=draft;
  if(before!==map||editor.busy||editor.generation!==generation||getMap(editor,map.id)!==map||
    editor.isLocked(map.id)||editor.isHidden(map.id)||!Object.hasOwn(map.topics,rootId))return false;
  const scope=topicStructureView(map,rootId);
  if(scope.layout!=="timeline"||scope.rootId!==rootId)return false;
  const allowed=new Set(scheduleRows(map,rootId).map(({topic})=>topic.id));
  for(const id of changes.keys())if(!allowed.has(id))return false;
  if(additions.some(row=>!row.date||!row.text.trim()||row.text.length>MAX_TOPIC_LENGTH))return false;
  const expanded=additions.length?withTopicRows(map,additions.map(({text})=>({text})),rootId):map;
  if(!expanded)return false;
  const dates=new Map(changes),children=expanded.topics[rootId].childIds,first=map.topics[rootId].childIds.length;
  additions.forEach((row,i)=>dates.set(children[first+i],row));
  const next=withSchedule(expanded,dates);
  return !!next&&(next===map||editMap(editor,next,"调整时间轴排期"));
}
function editMap(editor:EditorSession,map:MindMap,label:string):boolean{
  return editor.commitEdit({label,patches:[{op:"putObject",value:map}]},editor.generation,[map.id]);
}
export function setTopicCompletion(editor:EditorSession,ref:TopicRef,complete:boolean):boolean{
  if(editor.busy||editor.isLocked(ref.mapId)||editor.isHidden(ref.mapId))return false;
  const map=getMap(editor,ref.mapId);
  if(!map||!Object.hasOwn(map.topics,ref.topicId))return false;
  const topic=map.topics[ref.topicId],next=withTopicCompletion(map,topic,complete);
  return next!==map&&editMap(editor,next,topicCompletionLabel(map,topic,complete));
}
export function withMindLayout(map:MindMap,layout:unknown):MindMap|undefined {
  if(!isMindLayout(layout))return;
  return layout===map.layout?map:{...map,layout};
}
export function withFishboneDirection(map:MindMap,value:unknown):MindMap|undefined{
  if(map.layout!=="fishbone"||value!=="left"&&value!=="right")return;
  const {fishboneDirection,...base}=map;
  if(value===(fishboneDirection??"left"))return map;
  return value==="right"?{...base,fishboneDirection:value}:base;
}
export function withMindStructureOption<K extends keyof MindStructureOptions>(map:MindMap,key:K,value:MindStructureOptions[K]):MindMap|undefined{
  if(value!==undefined&&!validStructureOption(key,value))return;
  const {structureOptions,...base}=map;
  if(structureOptions?.[key]===value)return map;
  const options={...structureOptions,[key]:value};
  if(value===undefined)delete options[key];
  return Object.keys(options).length?{...base,structureOptions:options}:base;
}
export function withTopicSide(map:MindMap,id:Id,side:Topic["side"]):MindMap|undefined{
  if(map.layout!=="balanced"||!map.topics[map.rootId].childIds.includes(id)||side!==undefined&&side!=="left"&&side!=="right")return;
  const {side:previous,...topic}=map.topics[id];
  if(side===previous)return map;
  return {...map,topics:{...map.topics,[id]:side===undefined?topic:{...topic,side}}};
}
export function withBranchLayout(map:MindMap,id:Id,layout:unknown):MindMap|undefined{
  if(id===map.rootId||!Object.hasOwn(map.topics,id)||layout!==undefined&&!isMindLayout(layout))return;
  const {branchStructure,...topic}=map.topics[id];
  if(branchStructure?.layout===layout)return map;
  return {...map,topics:{...map.topics,[id]:layout===undefined?topic:{...topic,branchStructure:{...branchStructure,layout}}}};
}
export function withBranchOption<K extends keyof MindStructureOptions>(map:MindMap,id:Id,key:K,value:MindStructureOptions[K]):MindMap|undefined{
  const topic=Object.hasOwn(map.topics,id)?map.topics[id]:undefined;
  if(id===map.rootId||!topic?.branchStructure||value!==undefined&&!validStructureOption(key,value))return;
  const {options,...settings}=topic.branchStructure;
  if(options?.[key]===value)return map;
  const next={...options,[key]:value};
  if(value===undefined)delete next[key];
  const branchStructure=Object.keys(next).length?{...settings,options:next}:settings;
  return {...map,topics:{...map.topics,[id]:{...topic,branchStructure}}};
}
export function setMindStyle(editor:EditorSession,id:Id,layout:MindMap["layout"],theme:string|undefined,
  style?:Pick<MindMap,"spacing"|"scale"|"skin">):boolean{
  const map=getMap(editor,id);
  const next=map&&withMindStyle(map,layout,theme,style);
  return Boolean(next&&editMap(editor,next,"修改整张脑图样式"));
}
export function withMindStyle(map:MindMap,layout:MindMap["layout"],theme:string|undefined,style?:Pick<MindMap,"spacing"|"scale"|"skin">){
  if(theme!==map.theme&&!MIND_THEMES.some(value=>value===theme))return;
  const laidOut=withMindLayout(map,layout);
  if(!laidOut)return;
  const {spacing,...appearance}=style??{};
  const next=spacing===undefined?laidOut:withMindSpacing(laidOut,spacing);
  if(!next||appearance.scale!==undefined&&(!Number.isFinite(appearance.scale)||appearance.scale<.5||appearance.scale>2)||
    appearance.skin!==undefined&&!["rounded","square","capsule"].includes(appearance.skin))return;
  if(theme===map.theme&&!Object.keys(appearance).length)return next;
  return {...next,...(theme!==map.theme?{theme}:{}),...appearance};
}
/** Build the canonical edit; temporary tree expansion belongs to the view. */
export function withTopicAppearance(map:MindMap,id:Id,style?:TopicAppearance):MindMap|undefined{
  return withTopicAppearances(map,[id],()=>style);
}
export function withTopicAppearances(map:MindMap,ids:Iterable<Id>,update:(style:TopicAppearance|undefined)=>TopicAppearance|undefined):MindMap|undefined{
  const keys=["width","strokeWidth","fill","textColor","align","stroke","fontFamily"] as const;
  let topics:Record<Id,Topic>|undefined;
  for(const id of ids){
    if(!Object.hasOwn(map.topics,id))return;
    const {appearance:old,...base}=map.topics[id];
    let style=update(old);
    if(style!==undefined&&!isTopicAppearance(style))return;
    if(style?.width!==undefined)style={...style,width:roundWorld(style.width)};
    if(keys.every(key=>old?.[key]===style?.[key])&&(style!==undefined||old===undefined))continue;
    topics??={...map.topics};
    topics[id]=style&&Object.keys(style).length?{...base,appearance:{...style}}:base;
  }
  if(!topics)return map;
  inheritTopicParents(map.topics,topics);
  return {...map,topics};
}
type TopicTargets=ReadonlyMap<Id,Iterable<Id>>;
export function commonTopicAlignment(doc:BoardDocument,targets:TopicTargets){
  let common:TopicAppearance["align"];
  for(const [mapId,ids] of targets){
    const map=objectById(doc,mapId);
    if(map?.kind!=="mindmap")return;
    for(const id of ids){
      if(!Object.hasOwn(map.topics,id))return;
      const align=topicTextAlign(map.topics[id]);
      if(common&&common!==align)return;
      common=align;
    }
  }
  return common;
}
export function planTopicAlignment(doc:BoardDocument,targets:TopicTargets,align:unknown){
  if(!isTextAlign(align))return;
  const changed=new Map<Id,MindMap>();
  for(const [mapId,ids] of targets){
    const map=objectById(doc,mapId);
    if(map?.kind!=="mindmap")return;
    const next=withTopicAppearances(map,ids,old=>{
      if(align!=="center")return {...old,align};
      if(!old?.align||old.align==="center")return old;
      const {align:_,...rest}=old;
      return rest;
    });
    if(!next)return;
    if(next!==map)changed.set(mapId,next);
  }
  return changed;
}
export function setTopicAppearance(editor:EditorSession,ref:TopicRef,style?:TopicAppearance):boolean{
  const map=getMap(editor,ref.mapId),next=map&&withTopicAppearance(map,ref.topicId,style);
  return !!next&&next!==map&&editMap(editor,next,"修改脑图主题外观");
}
export function foldTopic(editor:EditorSession,ref:TopicRef):boolean{
  const map=getMap(editor,ref.mapId),topic=map?.topics[ref.topicId];
  if(!map||!topic||!topic.childIds.length)return false;
  return editMap(editor,{...map,topics:{...map.topics,[topic.id]:{...topic,collapsed:!topic.collapsed}}},"展开或折叠脑图分支");
}
export function deleteTopic(editor:EditorSession,ref:TopicRef):Id|undefined{
  const map=getMap(editor,ref.mapId);
  const plan=map&&planTopicDeletion(map,ref.topicId);
  if(!plan)return;
  const patches=[{op:"putObject" as const,value:plan.map},...removedTopicEndpointPatches(editor.doc,plan.map,editor.deleteConnectedLines)];
  if(editor.commitEdit({label:"删除脑图分支",patches},editor.generation,[ref.mapId]))return plan.parentId;
}
export function planTopicDeletion(map:MindMap,topicId:Id) {
  if(topicId===map.rootId)return;
  const parentId=parentIndex(map).get(topicId);
  if(!parentId)return;
  const parent=map.topics[parentId];
  const topics={...map.topics,[parentId]:{...parent,childIds:parent.childIds.filter(id=>id!==topicId)}};
  const pending=[topicId],removedIds:Id[]=[];
  while(pending.length){
    const id=pending.pop()!,children=topics[id].childIds;
    for(let i=children.length-1;i>=0;i--)pending.push(children[i]);
    removedIds.push(id);
    delete topics[id];
  }
  prunePredecessors(topics);
  const next=keepBranchColors(map,{...map,topics:parentId===map.rootId?stabilizeRootSides(map,topics):topics});
  return {map:pruneMindSummaries(map,next,summaryAnchor),parentId,removedIds};
}
/** A legal drop already at its destination returns the original map. */
export function planTopicMove(map:MindMap,id:Id,drop:TopicDrop):MindMap|undefined{
  return planTopicMoves(map,[id],drop);
}
export function selectedBranchRoots(map:MindMap,selected:ReadonlySet<Id>):Id[]{
  const roots:Id[]=[],pending=[map.rootId];
  while(pending.length){
    const id=pending.pop()!;
    if(id!==map.rootId&&selected.has(id)){roots.push(id);continue;}
    const children=map.topics[id].childIds;
    for(let i=children.length-1;i>=0;i--)pending.push(children[i]);
  }
  return roots;
}
export function planTopicMoves(map:MindMap,ids:readonly Id[],drop:TopicDrop,preserveSides=false):MindMap|undefined{
  const moved=new Set(ids);
  if(!ids.length||moved.size!==ids.length||moved.has(drop.target)||!Object.hasOwn(map.topics,drop.target))return;
  const index=parentIndex(map),oldParents=new Set<Id>();
  for(const id of ids){
    const parent=index.get(id);if(!parent)return;
    oldParents.add(parent);
  }
  const nextParentId = drop.place==="child"?drop.target:index.get(drop.target);
  if(!nextParentId)return;
  for(let cursor:Id|undefined=nextParentId;cursor;cursor=index.get(cursor))if(moved.has(cursor))return;
  const parent=map.topics[nextParentId],nextKids=parent.childIds.filter(id=>!moved.has(id));
  let slot=nextKids.length;
  if(drop.place!=="child"){
    const i=nextKids.indexOf(drop.target);
    if(i<0)return;
    slot=i+(drop.place==="after"?1:0);
  }
  nextKids.splice(slot,0,...ids);
  const sameOrder=nextKids.length===parent.childIds.length&&nextKids.every((child,i)=>child===parent.childIds[i]);
  function sideOf(topic:Topic):Topic["side"]{
    if(nextParentId!==map.rootId)return;
    if(preserveSides)return sameOrder?topic.side:topic.side??topSide(map,topic.id);
    if(drop.side)return drop.side;
    const staysAtRoot=index.get(topic.id)===nextParentId;
    if(staysAtRoot&&!isDirectionalMindLayout(map.layout))return sameOrder?topic.side:topSide(map,topic.id);
    return drop.place==="child"?(staysAtRoot?topic.side:undefined):topSide(map,drop.target);
  }
  const nextParent={...parent,childIds:nextKids,...(drop.place==="child"?{collapsed:false}:{})};
  if(oldParents.size===1&&oldParents.has(nextParentId)&&sameOrder&&
    nextParent.collapsed===parent.collapsed&&ids.every(id=>sideOf(map.topics[id])===map.topics[id].side))return map;
  const topics={...map.topics,[nextParentId]:nextParent};
  for(const id of oldParents){
    if(id===nextParentId)continue;
    const old=map.topics[id];topics[id]={...old,childIds:old.childIds.filter(child=>!moved.has(child))};
  }
  for(const id of ids){
    const topic=map.topics[id],side=sideOf(topic);
    if(side===topic.side)continue;
    const {side:_oldSide,...withoutSide}=topic;
    topics[id]=side?{...withoutSide,side}:withoutSide;
  }
  if(oldParents.has(map.rootId)||nextParentId===map.rootId)stabilizeRootSides(map,topics,moved);
  return keepBranchColors(map,{...map,topics});
}
export function dropPlan(map:MindMap,id:Id,drop:TopicDrop):MindMap|undefined{
  const next=planTopicMove(map,id,drop);
  return next===map?undefined:next;
}
export function moveTopic(editor:EditorSession,ref:TopicRef,drop:TopicDrop):boolean{
  const map=getMap(editor,ref.mapId),next=map&&dropPlan(map,ref.topicId,drop);
  return next?editMap(editor,next,"调整脑图层级或顺序"):false;
}
export function reorderTopic(editor:EditorSession,ref:TopicRef,delta:-1|1):boolean{
  const map=getMap(editor,ref.mapId);
  if(!map)return false;
  const parent=map.topics[parentIndex(map).get(ref.topicId)??""];
  if(!parent)return false;
  const position=parent.childIds.indexOf(ref.topicId),target=parent.childIds[position+delta];
  if(!target)return false;
  return moveTopic(editor,ref,{target,place:delta<0?"before":"after",side:topSide(map,ref.topicId)});
}
