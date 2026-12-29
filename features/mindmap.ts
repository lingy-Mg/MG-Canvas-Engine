import {MAX_TOPIC_LENGTH} from "./plain-text.ts";
import {boundedTextEdit,normalizeBreaks} from "./text-layout.ts";
import { DEFAULT_MIND_LAYOUT,isDirectionalMindLayout,isMindLayout,isTextAlign,isTopicAppearance,objectById } from "../core/document.ts";
import {prunePredecessors,remapPredecessors} from "./topic-task.ts";
import {projectedSummaries,pruneMindSummaries,remapMindSummaries,summaryPasteSlots,validSplitSummaries,type SplitSummary} from "./mindmap-summary.ts";
import {summaryAnchor} from "../scene/mindmap-summary.ts";
import {scheduleRows,withSchedule} from "./mindmap-schedule.ts";
import type {ScheduledAddition,TopicDates} from "./mindmap-schedule.ts";
import {validStructureOption} from "../core/mind-structure.ts";
import type {MindStructureOptions} from "../core/mind-structure.ts";
import {withMindSpacing} from "./mindmap-density.ts";
import { allocateId } from "../core/id.ts";
import type { BoardDocument,Id,MindMap,SelectableMindLayout,Topic,TopicAppearance } from "../core/document.ts";
import type { Point } from "../core/geometry.ts";
import { gridPoint, roundWorld } from "../core/geometry.ts";
import type { EditorSession } from "../session/editor.ts";
import {inheritTopicParents,parentIndex,topicBox,topicStructureView,topicTextAlign} from "./mindmap-layout.ts";
import {removedTopicEndpointPatches} from "./flow-ports.ts";
export {parentIndex} from "./mindmap-layout.ts";
import {topicCompletionLabel,withTopicCompletion} from "./mindmap-completion.ts";
import {branchStructureView} from "./mindmap-mixed.ts";
import {canvasOrder,timelineSiblings} from "./mindmap-navigation.ts";

export type TopicRef=Readonly<{mapId:Id;topicId:Id}>;
export type TopicRelation="child"|"sibling"|"sibling-before";
export type TopicDrop=Readonly<{target:Id;place:"child"|"before"|"after";side?:Topic["side"]}>;
export const MIND_THEMES=["spectrum","indigo","mint","warm"] as const;
export {MAX_TOPIC_LENGTH} from "./plain-text.ts";
export type TopicDraft=Readonly<{generation:symbol;before?:MindMap;map:MindMap;topicId:Id;newTopic:boolean;
  addition?:{relativeTo:Id;relation:TopicRelation;side?:Topic["side"]}}>;
export function getMap(editor:EditorSession,id:Id):MindMap|undefined{
  const item=objectById(editor.doc,id);return item?.kind==="mindmap"?item:undefined;
}
const slotSide=(i:number):"left"|"right"=>i%2?"left":"right";
export function topSide(map:MindMap,id:Id):Topic["side"]|undefined{
  if(map.layout==="left"||map.layout==="right")return map.layout;
  if(id===map.rootId)return undefined;
  const parents=parentIndex(map);
  let child=id;
  while(parents.has(child)&&parents.get(child)!==map.rootId)child=parents.get(child)!;
  const i=map.topics[map.rootId].childIds.indexOf(child);
  if(i<0)return undefined;
  return map.topics[child].side??slotSide(i);
}
/** Switching one primary branch preserves sibling order, colors and the other siblings' displayed sides. */
export function withBranchSide(map:MindMap,id:Id,side:"left"|"right"):MindMap|undefined{
  return withBranchSides(map,new Set([id]),side);
}
// The children of a mixed-layout root have their own side preferences.
// A setting on the root itself belongs to its parent layout.
function rootLayout(map:MindMap,id:Id){
  return id===map.rootId?map.layout:map.topics[id]?.branchStructure?.layout;
}
function childSide(map:MindMap,parent:Id,id:Id,index:number){
  const layout=rootLayout(map,parent);
  return layout==="left"||layout==="right"?layout:map.topics[id].side??slotSide(index);
}
function withBranchSides(map:MindMap,moved:ReadonlySet<Id>,side:"left"|"right",rootId=map.rootId):MindMap|undefined{
  const children=map.topics[rootId].childIds,layout=rootLayout(map,rootId);
  const fixed=layout==="left"||layout==="right"?layout:undefined;
  const priorSide=(id:Id,index:number)=>fixed??map.topics[id].side??slotSide(index);
  if(!children.some((id,i)=>moved.has(id)&&priorSide(id,i)!==side))return;
  const topics={...map.topics};
  children.forEach((child,index)=>{
    const current=topics[child];
    const next=moved.has(child)?side:priorSide(child,index);
    if(current.side!==next)topics[child]={...current,side:next};
  });
  if(rootId!==map.rootId)return withBranchLayout({...map,topics},rootId,"balanced");
  return {...map,layout:isDirectionalMindLayout(map.layout)?"balanced":map.layout,topics};
}
/** Change the side and the visible sibling slot as a single tree transaction. */
export function planPrimaryDrop(map:MindMap,ids:readonly Id[],drop:TopicDrop,rootId=map.rootId):MindMap|undefined{
  const moved=new Set(ids);
  if(!isDirectionalMindLayout(rootLayout(map,rootId))||!drop.side||moved.has(drop.target)||!ids.length||
    ids.length!==moved.size||ids.some(id=>parentIndex(map).get(id)!==rootId))return;
  const children=map.topics[rootId].childIds;
  const switched=withBranchSides(map,moved,drop.side,rootId)??map;
  if(drop.place==="child")return drop.target===rootId&&switched!==map?switched:undefined;
  const peers=children.filter((child,i)=>childSide(switched,rootId,child,i)===drop.side);
  const remaining=peers.filter(id=>!moved.has(id)),targetPos=remaining.indexOf(drop.target);
  if(targetPos<0)return;
  remaining.splice(targetPos+(drop.place==="after"?1:0),0,...ids);
  if(remaining.every((id,i)=>id===peers[i]))return switched===map?undefined:switched;
  // The side change, if any, is already applied. A reorder on a one-sided
  // canvas must not overwrite a saved preference from a balanced view.
  return planTopicMoves(switched,ids,drop,true);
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
  const pending:Array<{id:Id;tree?:Tree;children?:Id[];primary?:boolean}>=[{id:map.rootId}];
  while(pending.length){
    const entry=pending.pop()!,topic=map.topics[entry.id];
    let {tree,children,primary}=entry;
    if(include(topic.id)){
      if(!tree){tree={rootId:topic.id,topics:Object.create(null)};trees.push(tree);}
      children?.push(topic.id);children=[];
      const {side,...data}=topic;
      tree.topics[topic.id]={...data,childIds:children,...(side&&primary?{side}:{})};
      primary=tree.rootId===topic.id||!!topic.branchStructure;
    }
    for(let i=topic.childIds.length-1;i>=0;i--)pending.push({id:topic.childIds[i],tree,children,primary});
  }
  const projected=trees.map(({rootId,topics},i)=>{
    const box=rootId!==map.rootId?topicBox(map,rootId)?.box:undefined;
    const origin=box?gridPoint({x:box.at.x+box.width/2,y:box.at.y+box.height/2}):map.origin;
    const {branchColors:_colors,...base}=rootId===map.rootId?map:branchStructureView(map,topics[rootId]);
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
  const index=parentIndex(map),parents=new Set<Id>();
  for(const id of selected){
    const parent=index.get(id);
    if(parent&&!selected.has(parent))parents.add(parent);
  }
  const projection=pruneMindSummaries(map,selectedTopicTrees(map,id=>id===map.rootId||!selected.has(id))[0],summaryAnchor);
  const remaining={...projection,topics:{...projection.topics}};
  for(const id of parents)if(id!==map.rootId&&rootLayout(map,id)==="balanced"){
    stabilizeRootSides(map,remaining.topics,selected,id);
  }
  const previous=map.topics[map.rootId].childIds,children=remaining.topics[map.rootId].childIds;
  if(map.layout==="left"||map.layout==="right"||children.length===previous.length&&children.every((id,i)=>id===previous[i]))return remaining;
  const topics=stabilizeRootSides(map,remaining.topics),prior=new Set(previous);
  for(const id of children)if(!prior.has(id))topics[id]={...topics[id],side:topSide(map,id)};
  return {...remaining,topics};
}
// Pin imported/legacy implicit sides when changing root order; untouched branches
// must not flip from left to right just because an earlier sibling was moved.
function stabilizeRootSides(previous:MindMap,topics:Record<Id,Topic>,except?:ReadonlySet<Id>,rootId=previous.rootId):Record<Id,Topic>{
  const layout=rootLayout(previous,rootId);
  if(layout==="left"||layout==="right"||rootId!==previous.rootId&&layout!=="balanced")return topics;
  previous.topics[rootId].childIds.forEach((id,i)=>{
    const topic=topics[id];
    if(!except?.has(id)&&topic&&!topic.side)topics[id]={...topic,side:slotSide(i)};
  });
  return topics;
}
/** Leave automatic sides unset in a one-sided map. In a balanced scope
 * fill the shorter list first, counting existing pins
 * once per import and never moving an existing branch. */
function appendSides(map:MindMap,parent:Id):(slot:number)=>Topic["side"]{
  const layout=rootLayout(map,parent);
  if(layout==="left"||layout==="right"||parent!==map.rootId&&layout!=="balanced")return ()=>undefined;
  if(layout!=="balanced")return slotSide;
  let balance=0;
  map.topics[parent].childIds.forEach((id,i)=>{
    balance+=(map.topics[id].side??slotSide(i))==="right"?1:-1;
  });
  return ()=>{
    const next=balance>0?"left":"right";
    balance+=next==="right"?1:-1;
    return next;
  };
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
    id,kind:"mindmap",origin:gridPoint(origin),rootId,layout:DEFAULT_MIND_LAYOUT,theme:"spectrum",
    topics:{[rootId]:{id:rootId,text:"中心主题",collapsed:false,childIds:[]}},
  };
}
export function newMindDraft(editor:EditorSession,origin:Point,id=allocateId("map"),rootId=allocateId("topic")):TopicDraft{
  return {generation:editor.generation,topicId:rootId,newTopic:true,map:initialMindMap(origin,id,rootId)};
}
export function timelineDraft(editor:EditorSession,ref:TopicRef):TopicDraft|undefined{
  return topicDraft(editor,ref);
}
export function topicDraft(editor:EditorSession,ref:TopicRef,relation?:TopicRelation,newId?:Id,side?:Topic["side"]):TopicDraft|undefined{
  const map=getMap(editor,ref.mapId);
  if(!map||!Object.hasOwn(map.topics,ref.topicId))return;
  const target=map.topics[ref.topicId];
  if(!relation)return {generation:editor.generation,before:map,map,topicId:target.id,newTopic:false};
  const id=newId??allocateId("topic"), planned=planTopicAddition(map,target.id,relation,id);
  if(!planned)return;
  const directed=side&&relation==="child"?withTopicSide(planned.map,id,side):undefined;
  return {generation:editor.generation,before:map,map:directed??planned.map,topicId:id,newTopic:true,
    addition:{relativeTo:target.id,relation,...(directed?{side}:{})}};
}

export function planTopicAddition(map:MindMap,targetId:Id,relation:TopicRelation,id:Id) {
  if(!Object.hasOwn(map.topics,targetId)||Object.hasOwn(map.topics,id)||map.summaries?.some(s=>s.id===id))return;
  const target=map.topics[targetId];
  const parent=relation==="child"?target:map.topics[parentIndex(map).get(target.id)??""];
  if(!parent)return;
  const children=[...parent.childIds];
  const position=relation==="child"?children.length:children.indexOf(target.id)+(relation==="sibling"?1:0);
  children.splice(position,0,id);
  const layout=rootLayout(map,parent.id);
  const side=relation==="child"?appendSides(map,parent.id)(position):
    layout==="balanced"||parent.id===map.rootId&&!isDirectionalMindLayout(layout)?
      childSide(map,parent.id,target.id,parent.childIds.indexOf(target.id)):undefined;
  const newTopic:Topic={id,text:"新主题",childIds:[],collapsed:false,...(side?{side}:{})};
  const topics={...map.topics,[parent.id]:{...parent,childIds:children,collapsed:false},[id]:newTopic};
  const next=keepBranchColors(map,{...map,topics:stabilizeRootSides(map,topics,undefined,parent.id)});
  return {map:next,parentId:parent.id,position};
}

export function planTopicPaste(map:MindMap,targetId:Id,trees:readonly MindMap[],split?:readonly SplitSummary[]){
  if(!trees.length||!Object.hasOwn(map.topics,targetId)||split&&!validSplitSummaries(split,trees))return;
  const parent=map.topics[targetId],childIds=[...parent.childIds],topics={...map.topics};
  const used=new Set(Object.keys(topics));
  const summaries=[...map.summaries??[]],owners=new Map<Id,Map<Id,Id>>();
  const grouped=split!==undefined&&split.length>0&&targetId===map.rootId;
  const slots=grouped&&map.layout==="balanced"?summaryPasteSlots(trees,split):undefined;
  const nextSide=appendSides(map,targetId);
  for(const [i,tree] of trees.entries())pasteTree(tree,i);
  topics[targetId]={...parent,childIds,collapsed:false};
  for(const {summary,owners:keys} of split??[]){
    const topicIds=summary.topicIds.map((id,i)=>owners.get(keys[i])!.get(id)!);
    summaries.push({...summary,id:allocateId("summary"),topicIds});
  }
  if(summaries.length)map={...map,summaries};
  const next=keepBranchColors(map,{...map,topics:stabilizeRootSides(map,topics,undefined,targetId)});
  return {map:next,topicId:childIds[parent.childIds.length]};

  function pasteTree(tree:MindMap,i:number){
    const ids=new Map<Id,Id>();
    for(const oldId of Object.keys(tree.topics)){
      let id=allocateId("topic");while(used.has(id))id=allocateId("topic");
      used.add(id);ids.set(oldId,id);
    }
    if(split)owners.set(tree.id,ids);
    if(tree.summaries)for(const s of remapMindSummaries(tree.summaries,ids))summaries.push(s);
    // Linked fragments must stay together when switching to a balanced map.
    const side=slots?slotSide(parent.childIds.length+slots[i]):
      grouped&&(map.layout==="left"||map.layout==="right")?map.layout:nextSide(childIds.length);
    const rootId=ids.get(tree.rootId)!;
    const inherited=tree.topics[tree.rootId].branchStructure?undefined:new Set(tree.topics[tree.rootId].childIds);
    childIds.push(rootId);
    for(const {side:storedSide,...source} of Object.values(tree.topics)){
      const id=ids.get(source.id)!;
      const after=source.work?.after;
      const previous=after&&!after.lost&&after.id===tree.id&&after.topicId?ids.get(after.topicId):undefined;
      topics[id]={...remapPredecessors(source,ids),id,childIds:source.childIds.map(child=>ids.get(child)!),
        ...(after?{work:{...source.work,after:previous?{id:map.id,topicId:previous}:{...after,lost:true as const}}}:{}),
        collapsed:source.collapsed&&source.childIds.length>0,...(id===rootId?side?{side}:{}:
          storedSide&&!inherited?.has(source.id)?{side:storedSide}:{})};
    }
  }
}

export function importTopicOutline(editor:EditorSession,text:string,origin:Point,target?:TopicRef,layout?:SelectableMindLayout):TopicRef|undefined{
  if(editor.busy||target&&(editor.isLocked(target.mapId)||editor.isHidden(target.mapId)))return;
  if(target&&!Object.hasOwn(getMap(editor,target.mapId)?.topics??{},target.topicId))return;
  return importTopicRows(editor,parseTopicOutline(text),origin,{target,layout,label:"粘贴导入脑图"});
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
  {target,rootTitle,label="导入脑图文件",layout=DEFAULT_MIND_LAYOUT}:{target?:TopicRef;rootTitle?:string;label?:string;layout?:SelectableMindLayout}={}):TopicRef|undefined{
  if(!rows.length||!isMindLayout(layout)||editor.busy||target&&(editor.isLocked(target.mapId)||editor.isHidden(target.mapId)))return;
  const map=target?getMap(editor,target.mapId):{...newMindDraft(editor,origin).map,...editor.creationStyles.mindmap,layout};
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
  const nextSide=appendSides(map,parentId);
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
    const side=!parentRow?nextSide(children.length):undefined;
    children.push(id);additions.set(id,{id,text:row.text,collapsed:false,childIds:[],...(side?{side}:{})});
  }
  const topics={...map.topics,...Object.fromEntries(additions),[parentId]:{...parent,childIds,collapsed:false,
    text:useFirstAsRoot?rows[0].text:!target&&rootTitle?rootTitle:parent.text}};
  const next=keepBranchColors(map,{...map,topics:stabilizeRootSides(map,topics,undefined,parentId)});
  return next;
}
export function finishTopicDraft(editor:EditorSession,draft:TopicDraft,input:string):boolean{
  if(editor.generation!==draft.generation||objectById(editor.doc,draft.map.id)!==draft.before)return false;
  const topic=draft.map.topics[draft.topicId];
  if(!draft.newTopic&&normalizeBreaks(input)===normalizeBreaks(topic.text))return false;
  const map=withTopicInput(draft.map,topic.id,input,draft.newTopic);
  const label=draft.newTopic?(draft.before?"新增脑图主题":"创建脑图"):"修改脑图主题";
  return editor.commitEdit({label,patches:[{op:"putObject",value:map}]},draft.generation,[map.id]);
}
export function withTopicInput(map:MindMap,id:Id,input:string,newTopic:boolean):MindMap {
  const topic=map.topics[id],before=newTopic?"":normalizeBreaks(topic.text);
  const entered=boundedTextEdit(before,normalizeBreaks(input),Math.max(MAX_TOPIC_LENGTH,before.length));
  const text=newTopic&&!entered?topic.text:entered;
  if(text===topic.text)return map;
  return {...map,topics:{...map.topics,[id]:{...topic,text}}};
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
  if(layout===map.layout)return map;
  return isMindLayout(layout)?{...map,layout}:undefined;
}
export function withFishboneDirection(map:MindMap,value:unknown):MindMap|undefined{
  if(map.layout!=="fishbone"||value!=="left"&&value!=="right")return;
  const {fishboneDirection,...base}=map;
  if(value===(fishboneDirection??"left"))return map;
  return value==="right"?{...base,fishboneDirection:value}:base;
}
export function withMindStructureOption<K extends keyof MindStructureOptions>(map:MindMap,key:K,value:MindStructureOptions[K]):MindMap|undefined{
  if(value!==undefined&&!validStructureOption(key,value))return;
  if(key==="fishboneDirection")return withFishboneDirection(map,value??"left");
  const {structureOptions,...base}=map;
  if(structureOptions?.[key]===value)return map;
  const options={...structureOptions,[key]:value};
  if(value===undefined)delete options[key];
  return Object.keys(options).length?{...base,structureOptions:options}:base;
}
export function withTopicSide(map:MindMap,id:Id,side:Topic["side"]):MindMap|undefined{
  const parent=parentIndex(map).get(id);
  if(!parent||rootLayout(map,parent)!=="balanced"||side!==undefined&&side!=="left"&&side!=="right")return;
  const {side:previous,...topic}=map.topics[id];
  if(side===previous)return map;
  return {...map,topics:{...map.topics,[id]:side===undefined?topic:{...topic,side}}};
}
export function withBranchLayout(map:MindMap,id:Id,layout:unknown):MindMap|undefined{
  if(id===map.rootId||!Object.hasOwn(map.topics,id)||layout!==undefined&&!isMindLayout(layout))return;
  const {branchStructure,...topic}=map.topics[id];
  if(branchStructure?.layout===layout)return map;
  const topics={...map.topics,[id]:layout===undefined?topic:{...topic,branchStructure:{...branchStructure,layout}}};
  if(layout===undefined)for(const child of topic.childIds){
    if(!topics[child].side)continue;
    const {side,...inherited}=topics[child];topics[child]=inherited;
  }
  return {...map,topics};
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
  const next=keepBranchColors(map,{...map,topics:stabilizeRootSides(map,topics,undefined,parentId)});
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
function movedChildren(parent:Topic,moved:ReadonlySet<Id>,ids:readonly Id[],drop:TopicDrop){
  const nextKids=parent.childIds.filter(id=>!moved.has(id));
  let slot=nextKids.length;
  if(drop.place!=="child"){
    const i=nextKids.indexOf(drop.target);
    if(i<0)return;
    slot=i+(drop.place==="after"?1:0);
  }
  nextKids.splice(slot,0,...ids);
  return nextKids;
}
export function planTopicMoves(map:MindMap,ids:readonly Id[],drop:TopicDrop,preserveSides=false):MindMap|undefined{
  const moved=new Set(ids);
  if(!ids.length||moved.size!==ids.length||moved.has(drop.target)||!Object.hasOwn(map.topics,drop.target))return;
  const index=parentIndex(map),oldParents=new Set<Id>();
  for(const id of ids){
    const parent=index.get(id);if(!parent)return;
    oldParents.add(parent);
  }
  // Reject overlapping branches and cycles in the new parent chain.
  function inMovedBranch(id:Id|undefined){
    for(;id;id=index.get(id))if(moved.has(id))return true;
    return false;
  }
  if(ids.length>1)for(const parent of oldParents)if(inMovedBranch(parent))return;
  const nextParentId = drop.place==="child"?drop.target:index.get(drop.target);
  if(!nextParentId||inMovedBranch(nextParentId))return;
  const parent=map.topics[nextParentId],nextKids=movedChildren(parent,moved,ids,drop);
  if(!nextKids)return;
  const sameOrder=nextKids.length===parent.childIds.length&&nextKids.every((child,i)=>child===parent.childIds[i]);
  const layout=rootLayout(map,nextParentId);
  const sideOf=(topic:Topic):Topic["side"]=>{
    if(nextParentId!==map.rootId&&layout!=="balanced")return;
    const staysAtRoot=index.get(topic.id)===nextParentId;
    if((layout==="left"||layout==="right")&&(!drop.side||preserveSides))return staysAtRoot?topic.side:undefined;
    if(preserveSides&&staysAtRoot)return sameOrder?topic.side:topic.side??childSide(map,nextParentId,topic.id,parent.childIds.indexOf(topic.id));
    if(drop.side)return drop.side;
    if(staysAtRoot&&!isDirectionalMindLayout(layout))return sameOrder?topic.side:topSide(map,topic.id);
    if(drop.place!=="child")return childSide(map,nextParentId,drop.target,parent.childIds.indexOf(drop.target));
    return staysAtRoot?topic.side:undefined;
  };
  if(oldParents.size===1&&oldParents.has(nextParentId)&&sameOrder&&
    (drop.place!=="child"||!parent.collapsed)&&ids.every(id=>sideOf(map.topics[id])===map.topics[id].side))return map;
  const parents=new Set([...oldParents,nextParentId]);
  const nextParent={...map.topics[nextParentId],childIds:nextKids,...(drop.place==="child"?{collapsed:false}:{})};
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
  for(const id of parents)stabilizeRootSides(map,topics,moved,id);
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
/** The outline owns stored order. Canvas moves follow the visible side,
 * date group and direction of the selected sibling. */
export function canvasSiblings(map:MindMap,id:Id){
  const parent=parentIndex(map).get(id);
  if(!parent)return [];
  const peers=map.topics[parent].childIds;
  if(rootLayout(map,parent)==="balanced"){
    const side=childSide(map,parent,id,peers.indexOf(id));
    return peers.filter((peer,i)=>childSide(map,parent,peer,i)===side);
  }
  if(canvasOrder(map,id).reverse)return [...peers].reverse();
  return timelineSiblings(map,id)??peers;
}
export function reorderTopic(editor:EditorSession,ref:TopicRef,delta:-1|1,outline=false):boolean{
  const map=getMap(editor,ref.mapId);
  if(!map)return false;
  const parent=parentIndex(map).get(ref.topicId);
  if(!parent)return false;
  const stored=map.topics[parent].childIds,peers=outline?stored:canvasSiblings(map,ref.topicId);
  const target=peers[peers.indexOf(ref.topicId)+delta];
  if(!target)return false;
  const place=stored.indexOf(target)<stored.indexOf(ref.topicId)?"before":"after";
  const next=planTopicMoves(map,[ref.topicId],{target,place},true);
  return !!next&&next!==map&&editMap(editor,next,"调整脑图层级或顺序");
}
