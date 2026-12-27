import {similarity} from "../core/similarity.ts";
import {GRID_STEP,gridCeiling,halfGridGap} from "../core/grid-metrics.ts";
import {previousTaskTopics} from "../core/task-edits.ts";
import {MAX_TOPIC_LENGTH} from "./plain-text.ts";
import {estimatedTextWidth,graphemePrefix,normalizeBreaks,textRows} from "./text-layout.ts";
import {inkWidth,nodeFont,topicMeasureContext} from "../platform/text-metrics.ts";
import {isDirectionalMindLayout} from "../core/document.ts";
import type { DirectionalMindLayout,Id,MindDensity,MindMap,Topic } from "../core/document.ts";
import {DEFAULT_TOPIC_GAP,mindDensity,mindSpacing,MIND_PRESETS} from "./mindmap-density.ts";
import type { Box,Point } from "../core/geometry.ts";
import {localToWorld} from "../core/geometry.ts";
import {completedTopicIds} from "./mindmap-completion.ts";
import {pictureSize} from "./node-picture.ts";
import {FOLD_FONT,foldedCount,foldPill,measureFold,type TopicFold} from "./mindmap-fold.ts";
import {structuredLayout} from "./mindmap-structures.ts";
import type {MatrixAddress,MatrixLayout} from "./mindmap-matrix.ts";
import {TIMELINE_DATE_HEIGHT,TIMELINE_TICK_FONT,timelineCaption} from "./mindmap-timeline.ts";
import type {TimelineAxis} from "./mindmap-timeline.ts";
import type {TreeTableLayout} from "./mindmap-tree-table.ts";
import {branchStructureView,mixedLayout,mixedLayoutGroups} from "./mindmap-mixed.ts";
import type {MeasureTopic,MindLayoutGroup} from "./mindmap-mixed.ts";

export type LocalTopic=Readonly<{topic:Topic;box:Box;depth:number;branch:number;side:"left"|"right";parent?:Id;
  lines:readonly string[];fontSize:number;checkLabelWidth?:number;fold?:TopicFold;gridRow?:number;gridRail?:number;
  matrixAddress?:MatrixAddress;matrixLayout?:MatrixLayout;treeTableLayout?:TreeTableLayout;
  timelineRail?:number;timelineMark?:number;timelineAxis?:TimelineAxis;timelineDateHeight?:number;timelineSide?:-1|1;
  scopeRoot?:Id;scopeLayout?:MindMap["layout"];scopeOffset?:Point;
  outerSide?:"left"|"right";outerDepth?:number;outerBranch?:number;outerMatrixAddress?:MatrixAddress}>;
export type TopicSize=Readonly<{width:number;height:number;lines:readonly string[];fontSize:number;checkLabelWidth?:number;fold?:TopicFold;
  pictureHeight?:number;timelineDateHeight?:number;branchCenterX?:number;branchCenterY?:number;branchWidth?:number}>;
const layouts=new WeakMap<MindMap["topics"],{context?:CanvasRenderingContext2D;entries:Map<string,readonly LocalTopic[]>}>();
const MAX_LAYOUT_VARIANTS=4;
const reusedRows=new WeakMap<readonly LocalTopic[],WeakRef<readonly LocalTopic[]>>();
export const previousTaskLayout=(rows:readonly LocalTopic[])=>reusedRows.get(rows)?.deref();
// Immutable topics survive sibling style edits. Reflow the visible tree, but measure only changed topics.
const measurements=new WeakMap<Topic,{context?:CanvasRenderingContext2D;tiers:TopicSize[]}>();
export {DEFAULT_TOPIC_GAP};
const MIN_COMPACT_GAP=6;
const limitedGaps=new WeakSet<readonly LocalTopic[]>();
export function mindGapLimited(map:MindMap):boolean{
  if(mindDensity(map)!=="compact")return false;
  const rows=layoutMap(map);
  return limitedGaps.has(rows)||!!mixedLayoutGroups(rows)?.some(group=>limitedGaps.has(group.rows));
}
export const TOPIC_CHECK_SPACE=16;
export const TOPIC_IMAGE_GAP=6;
// Outer width before map scaling.
export const MAX_AUTO_TOPIC_WIDTH=14*GRID_STEP;
// Many CJK fonts resolve both 600 and 700 to bold. Keep supporting text in
// the regular range and stop shrinking after the fourth branch level.
const tiers=[
  {fontSize:24,weight:800,minWidth:132,minHeight:60,padX:22,padY:13,gap:1},
  {fontSize:18,weight:700,minWidth:84,minHeight:44,padX:15,padY:9,gap:1},
  {fontSize:14,weight:450,minWidth:64,minHeight:32,padX:6,padY:6,gap:.8},
  {fontSize:13,weight:400,minWidth:60,minHeight:28,padX:5,padY:5,gap:.65},
  {fontSize:12,weight:400,minWidth:52,minHeight:25,padX:4,padY:4,gap:.65},
] as const;
export const topicTier=(depth:number)=>tiers[Math.min(depth,tiers.length-1)];
export const topicTextAlign=(topic:Topic)=>topic.appearance?.align??"center";
export function topicHorizontalPadding(fixedWidth:number|undefined,depth:number,completed:boolean):number{
  const {padX,fontSize}=topicTier(depth);
  // Keep the parent-facing text edge stationary as an automatic topic grows.
  if(fixedWidth===undefined)return padX;
  // Budget up to about 15% of a fixed frame for both margins, reserving
  // a full-width glyph even when the completion mark is present.
  const spare=fixedWidth-fontSize-(completed?TOPIC_CHECK_SPACE:0);
  return Math.max(0,Math.min(padX,Math.round(fixedWidth*.075),spare/2));
}
const point=(x:number,y:number):Point=>({x,y});
const box=(at:Point,width:number,height:number):Box=>({at,width,height,rotation:0});
export function topicSidePort(box:Box,left:boolean,underlined=false):Point{
  if(box.rotation)return localToWorld(point(left?0:box.width,box.height*(underlined?1:.5)),box);
  return point(box.at.x+(left?0:box.width),box.at.y+box.height*(underlined?1:.5));
}
export function topicUnderlined(layout:MindMap["layout"],depth:number,topic?:Topic):boolean{
  return !topic?.image?.only&&depth>=3&&isDirectionalMindLayout(layout);
}
export function topicCornerRadius(map:MindMap,row:Pick<LocalTopic,"depth"|"box">&{topic?:Topic}):number{
  const scale=map.scale??1;
  if(row.topic?.image?.only)return 0;
  if(map.skin!=="capsule")return map.skin==="square"?2:(row.depth===0?12:8)*scale;
  if(!row.topic?.image)return row.box.height/2;
  // Stop the capsule arc at the nearest corner of its padded content.
  const x=topicHorizontalPadding(row.topic.appearance?.width,row.depth,false),y=topicTier(row.depth).padY;
  return Math.min(row.box.height/2,(x+y+Math.sqrt(2*x*y))*scale);
}
export function mapLocalPoint(map:MindMap,p:Point):Point{
  const t=map.boardTransform;
  return t?similarity(map.origin,t.rotation,t.scale).local(p):{x:p.x-map.origin.x,y:p.y-map.origin.y};
}
export function topicWorldBox(map:MindMap,box:Box):Box{
  const t=map.boardTransform;
  if(t)return similarity(map.origin,t.rotation,t.scale).box(box);
  return {...box,at:point(box.at.x+map.origin.x,box.at.y+map.origin.y)};
}
function size(topic:Topic,depth:number,completed:boolean,hidden:number,context?:CanvasRenderingContext2D):TopicSize{
  const role=Math.min(depth,tiers.length-1),tier=tiers[role];
  let cached=measurements.get(topic);
  if(!cached||cached.context!==context){cached={context,tiers:[]};measurements.set(topic,cached);}
  const key=role*2+Number(completed),previous=cached.tiers[key];
  // Editing a grandchild need not replace the folded topic object.
  if(previous&&(previous.fold?.count??0)===hidden)return previous;
  const {fontSize,weight,minWidth,minHeight,padX,padY}=tier;
  const image=topic.image;
  if(image?.only)return cached.tiers[key]={...pictureSize(image,image),lines:[],fontSize};
  const original=normalizeBreaks(topic.text||"未命名"),text=graphemePrefix(original,MAX_TOPIC_LENGTH);
  const display=text.length<original.length?text+"…":text;
  const fixed=topic.appearance?.width;
  const check=completed?TOPIC_CHECK_SPACE:0;
  const padding=topicHorizontalPadding(fixed,depth,completed);
  const fold=hidden?measureFold(topic,hidden,(fixed??MAX_AUTO_TOPIC_WIDTH)-2*padding-check,fontSize,context):undefined;
  const adornments=check+(fold?.spaceX??0);
  if(context)context.font=nodeFont(fontSize,weight,topic.appearance?.fontFamily);
  const measure=context?(s:string)=>inkWidth(context.measureText(s)):undefined;
  const lineWidth=measure??((s:string)=>estimatedTextWidth(s,fontSize));
  const longest=(rows:readonly string[])=>Math.max(...rows.map(lineWidth));
  const paragraphs=display.split("\n");
  const natural=fixed===undefined?longest(paragraphs):0;
  const picture=image&&pictureSize(image,image,fixed===undefined?undefined:fixed-2*padding-adornments);
  const textWidth=Math.min(MAX_AUTO_TOPIC_WIDTH,gridCeiling(Math.max(minWidth,Math.ceil(natural)+2*padX+2+adornments)));
  const width=fixed??(picture?Math.max(textWidth,gridCeiling(picture.width+2*padding+adornments)):textWidth);
  const available=width-2*padding-adornments;
  const lines=fixed===undefined&&natural<=available?paragraphs:paragraphs.flatMap(paragraph=>{
    const wrap=(limit:number)=>textRows(paragraph,limit,fontSize,{measure,wordWrap:fixed===undefined});
    const rows=wrap(available);
    // Balance a short Chinese caption with a stranded ending. Never cross a
    // hard break or add height, and keep long passages at their full measure.
    if(rows.length<2||rows.length>4||available<4*fontSize||!/\p{Script=Han}/u.test(paragraph))return rows;
    const last=lineWidth(rows.at(-1)!);
    if(last>=available*.4)return rows;
    const balanced=wrap(Math.min(available,lineWidth(paragraph)/rows.length+fontSize));
    return balanced.length===rows.length&&lineWidth(balanced.at(-1)!)>last?balanced:rows;
  });
  const height=gridCeiling(Math.max(minHeight,Math.ceil(lines.length*fontSize*1.35)+2*padY)+(fold?.spaceY??0))+
    (picture?picture.height+TOPIC_IMAGE_GAP:0);
  const checkLabelWidth=completed?Math.min(available,lines===paragraphs?natural:longest(lines)):undefined;
  return cached.tiers[key]={width,height,lines,fontSize,checkLabelWidth,fold,...(picture?{pictureHeight:picture.height}:undefined)};
}
// Leave text measurements shared across layouts. Only discard the extra grid
// rounding when the original line, padding and decorations fit in 1.5 cells.
function compactHeight(base:TopicSize,topic:Topic,depth:number){
  const extra=base.pictureHeight===undefined?0:base.pictureHeight+TOPIC_IMAGE_GAP;
  if(depth<2||base.lines.length!==1||base.height!==2*GRID_STEP+extra||topic.appearance?.width!==undefined||
    topic.collapsed&&topic.childIds.length||topic.branchStructure)return base.height;
  const {minHeight,padY}=topicTier(depth),stroke=topic.appearance?.strokeWidth??0;
  const target=1.5*GRID_STEP;
  const content=Math.max(Math.ceil(base.fontSize*1.35),base.checkLabelWidth===undefined?0:TOPIC_CHECK_SPACE);
  return Math.max(minHeight,content+2*padY+stroke)<=target&&stroke<=4?target+extra:base.height;
}
export function layoutMap(map:MindMap):readonly LocalTopic[]{
  const scale=map.scale??1,spacing=map.spacing??DEFAULT_TOPIC_GAP,mode=mindDensity(map),gap=mindSpacing(map);
  const direction=map.layout==="fishbone"?map.fishboneDirection??"left":"";
  const key=[map.rootId,map.layout,scale,spacing,mode,gap,direction,JSON.stringify(map.structureOptions??{})].join("/");
  const context=topicMeasureContext();
  let cached=layouts.get(map.topics);
  if(!cached||cached.context!==context){cached={context,entries:new Map()};layouts.set(map.topics,cached);}
  const cache=cached.entries,previous=cache.get(key);
  if(previous){
    cache.delete(key);cache.set(key,previous);
    return previous;
  }
  const completed=completedTopicIds(map);
  function measure(topic:Topic,depth:number,layout:MindMap["layout"],outerTimeline=false):TopicSize{
    const base=size(topic,depth,completed.has(topic.id),foldedCount(map.topics,topic),context);
    const dated=(layout==="timeline"||outerTimeline)&&topic.date!==undefined;
    const display=layout==="matrix"&&depth===2&&topic.text===""?{...base,lines:[""]}:base;
    const height=mode==="compact"&&isDirectionalMindLayout(layout)?compactHeight(base,topic,depth):base.height;
    const scaled=scale===1&&height===base.height?display:{...display,width:base.width*scale,height:height*scale,fontSize:base.fontSize*scale};
    if(!dated||topic.image?.only)return scaled;
    const caption=timelineCaption(topic);
    if(context)context.font=nodeFont(TIMELINE_TICK_FONT,600,topic.appearance?.fontFamily);
    const dateWidth=context?inkWidth(context.measureText(caption)):estimatedTextWidth(caption,TIMELINE_TICK_FONT);
    return {...scaled,width:Math.max(scaled.width,gridCeiling(dateWidth+30)*scale),height:scaled.height+gridCeiling(TIMELINE_DATE_HEIGHT)*scale,
      timelineDateHeight:TIMELINE_DATE_HEIGHT*scale};
  }
  function place(view:MindMap,proxySize?:(topic:Topic)=>TopicSize|undefined,outerTimeline=false){
    const measureTopic:MeasureTopic=(topic,depth)=>proxySize?.(topic)??measure(topic,depth,view.layout,outerTimeline&&!depth);
    return isDirectionalMindLayout(view.layout)?directionalLayout(view,view.layout,measureTopic,scale,gap,mode):
      structuredLayout(view,view.layout,measureTopic,scale,spacing,map);
  }
  const prior=previousTaskTopics(map.topics);
  if(prior){
    inheritTopicParents(prior,map.topics);
    const source=layouts.get(prior);
    const rows=source?.context===context?source?.entries.get(key):undefined;
    if(rows&&isDirectionalMindLayout(map.layout)&&!mixedLayoutGroups(rows)){
      const next=refreshTaskRows(map,rows,completed,measure);
      if(next){
        if(next!==rows){
          reusedRows.set(next,new WeakRef(rows));
          if(limitedGaps.has(rows))limitedGaps.add(next);
        }
        cache.set(key,next);
        if(cache.size>MAX_LAYOUT_VARIANTS)cache.delete(cache.keys().next().value!);
        return next;
      }
    }
  }
  const hasBranches=Object.values(map.topics).some(topic=>topic.id!==map.rootId&&topic.branchStructure);
  const output=hasBranches?mixedLayout(map,place):place(map);
  cache.set(key,output);
  if(cache.size>MAX_LAYOUT_VARIANTS)cache.delete(cache.keys().next().value!);
  return output;
}

/** Directional leaves grow away from the branch. Only reuse a layout if its
 * stack heights, branch endpoints and parent origins are exactly unchanged. */
function refreshTaskRows(map:MindMap,rows:readonly LocalTopic[],completed:ReadonlySet<Id>,
    measure:(topic:Topic,depth:number,layout:MindMap["layout"])=>TopicSize){
  let next:LocalTopic[]|undefined;
  for(let i=0;i<rows.length;i++){
    const row=rows[i],topic=map.topics[row.topic.id];
    if(row.topic===topic&&completed.has(topic.id)===(row.checkLabelWidth!==undefined))continue;
    const size=measure(topic,row.depth,map.layout);
    let box=row.box;
    if(size.height!==box.height)return;
    if(size.width!==box.width){
      if(!row.depth||!topic.collapsed&&topic.childIds.length)return;
      const edge=box.at.x+box.width,x=row.side==="right"?box.at.x:edge-size.width;
      if(row.side==="left"&&x+size.width!==edge)return;
      box={...box,width:size.width,at:{x,y:box.at.y}};
    }
    (next??=rows.slice())[i]={...row,box,topic,lines:size.lines,checkLabelWidth:size.checkLabelWidth,fold:size.fold};
  }
  return next??rows;
}

export function layoutGroups(map:MindMap,rows:readonly LocalTopic[]):readonly MindLayoutGroup[]{
  return mixedLayoutGroups(rows)??[{view:map,rows,offset:{x:0,y:0}}];
}

function directionalLayout(map:MindMap,layout:DirectionalMindLayout,measure:(topic:Topic,depth:number)=>TopicSize,scale:number,spacing:number,mode:MindDensity){
  const levelGap=(depth:number)=>spacing*scale*topicTier(depth).gap;
  let limited=false;
  function horizontalGap(depth:number){
    if(mode==="default")return halfGridGap((depth===1?94:depth===2?32:30)*scale+levelGap(depth));
    const preset=MIND_PRESETS[mode],base=depth===1?preset.first:preset.level;
    return halfGridGap((base+(spacing-preset.spacing)*topicTier(depth).gap)*scale);
  }
  const root=map.topics[map.rootId], dimensions=new Map<Id,TopicSize>(), height=new Map<Id,number>();
  const hasSubtree=(id:Id)=>{
    const topic=map.topics[id];
    // A nested layout arrives as a single measured box with a branch center.
    return !topic.collapsed&&(topic.childIds.length>0||dimensions.get(id)!.branchCenterY!==undefined);
  };
  const stackGap=(above:Id,below:Id,depth:number)=>{
    const separate=hasSubtree(above)&&hasSubtree(below);
    const gap=levelGap(depth)*(separate?2:depth===1?1.5:.55);
    if(mode==="compact"&&gap<MIN_COMPACT_GAP*scale){limited=true;return MIN_COMPACT_GAP*scale;}
    return gap;
  };
  function stackHeight(ids:readonly Id[],depth:number){
    let span=0;
    for(let i=0;i<ids.length;i++){
      if(i>0)span+=stackGap(ids[i-1],ids[i],depth);
      span+=height.get(ids[i])!;
    }
    return span;
  }
  type Side="left"|"right";
  const pending:Array<[Topic,number,boolean]>=[[root,0,false]];
  while(pending.length){
    const [topic,depth,exit]=pending.pop()!,kids=topic.collapsed?[]:topic.childIds;
    if(!exit){
      dimensions.set(topic.id,measure(topic,depth));
      pending.push([topic,depth,true]);
      for(const id of kids)pending.push([map.topics[id],depth+1,false]);
    }else if(depth){
      height.set(topic.id,Math.max(stackHeight(kids,depth+1),dimensions.get(topic.id)!.height));
    }
  }
  const rootSize=dimensions.get(root.id)!;
  const output:LocalTopic[]=[{topic:root,box:box(point(-rootSize.width/2,-rootSize.height/2),rootSize.width,rootSize.height),
    depth:0,branch:-1,side:"right",lines:rootSize.lines,fontSize:rootSize.fontSize,checkLabelWidth:rootSize.checkLabelWidth,
    fold:rootSize.fold,...(rootSize.timelineDateHeight?{timelineDateHeight:rootSize.timelineDateHeight}:{})}];
  if(!root.collapsed){
    const sides:{left:Id[];right:Id[]}={left:[],right:[]};
    const branchIndex=new Map<Id,number>();
    root.childIds.forEach((id,i)=>{
      branchIndex.set(id,i);
      const side=layout==="balanced"?(map.topics[id].side??(i%2?"left":"right")):layout;sides[side].push(id);
    });
    const rows:Array<{id:Id;depth:number;branch:number;y:number;side:"left"|"right";parent:Id;parentEdge:number}>=[];
    const enqueue=(ids:readonly Id[],depth:number,mid:number,side:"left"|"right",parent:Id,parentEdge:number,branch?:number)=>{
      let top=mid-stackHeight(ids,depth)/2;
      for(let i=0;i<ids.length;i++){
        const id=ids[i],h=height.get(id)!;
        if(i>0)top+=stackGap(ids[i-1],id,depth);
        rows.push({id,depth,branch:branch??branchIndex.get(id)!,y:top+h/2,side,parent,parentEdge});
        top+=h;
      }
    };
    enqueue(sides.left,1,0,"left",root.id,-rootSize.width/2);enqueue(sides.right,1,0,"right",root.id,rootSize.width/2);
    for(let i=0;i<rows.length;i++){
      const r=rows[i],topic=map.topics[r.id],d=dimensions.get(r.id)!;
      const sign=r.side==="left"?-1:1;
      // Keep the root's wider fan. Siblings share the edge facing their own parent and grow outwards.
      // Only quantize the clear distance between frames. Keep the compact sibling stack.
      const gap=horizontalGap(r.depth);
      const entry=r.parentEdge+sign*gap;
      const x=r.side==="left"?entry-d.width:entry;
      output.push({topic,box:box(point(x,r.y-d.height/2),d.width,d.height),depth:r.depth,branch:r.branch,side:r.side,parent:r.parent,
        lines:d.lines,fontSize:d.fontSize,checkLabelWidth:d.checkLabelWidth,fold:d.fold});
      if(!topic.collapsed)enqueue(topic.childIds,r.depth+1,r.y,r.side,topic.id,entry+sign*d.width,r.branch);
    }
  }
  if(limited)limitedGaps.add(output);
  return output;
}
export function topicBoxes(map:MindMap):readonly (LocalTopic&{box:Box})[]{
  return layoutMap(map).map(t=>({...t,box:topicWorldBox(map,t.box)}));
}
const parentsByTopics=new WeakMap<MindMap["topics"],ReadonlyMap<Id,Id>>();
export function parentIndex(map:MindMap):ReadonlyMap<Id,Id>{
  const cached=parentsByTopics.get(map.topics);if(cached)return cached;
  const result=new Map<Id,Id>();
  for(const topic of Object.values(map.topics))for(const id of topic.childIds)result.set(id,topic.id);
  parentsByTopics.set(map.topics,result);return result;
}
export function inheritTopicParents(before:MindMap["topics"],next:MindMap["topics"]):void{
  const parents=parentsByTopics.get(before);
  if(parents)parentsByTopics.set(next,parents);
}
export function topicStructureView(map:MindMap,id:Id):MindMap{
  const parents=parentIndex(map);
  for(let topic=map.topics[id];topic&&topic.id!==map.rootId;topic=map.topics[parents.get(topic.id)??""]){
    if(topic.branchStructure)return branchStructureView(map,topic);
  }
  return map;
}
const topicIndexes=new WeakMap<readonly LocalTopic[],ReadonlyMap<Id,LocalTopic>>();
export function layoutIndex(rows:readonly LocalTopic[]):ReadonlyMap<Id,LocalTopic>{
  let index=topicIndexes.get(rows);
  if(!index){index=new Map(rows.map(row=>[row.topic.id,row]));topicIndexes.set(rows,index);}
  return index;
}
export function topicFoldBadge(row:LocalTopic,scale:number){
  const {fold,box,side,topic,depth,checkLabelWidth,timelineDateHeight=0}=row;
  if(!fold)return;
  const pad=topicHorizontalPadding(topic.appearance?.width,depth,checkLabelWidth!==undefined);
  const inset=(pad+fold.width/2)*scale,body=box.height-timelineDateHeight;
  const x=fold.spaceY?box.width/2:side==="left"?inset:box.width-inset;
  const y=fold.spaceY?body-fold.spaceY*scale/2:body/2;
  return {at:point(box.at.x+x,box.at.y+y),size:FOLD_FONT*scale,foldWidth:fold.width,text:fold.text};
}
export function hitTopicFold(map:MindMap,topicId:Id,world:Point,rows=layoutMap(map)):boolean{
  if(!map.topics[topicId]?.collapsed)return false;
  const row=layoutIndex(rows).get(topicId),scale=map.scale??1;
  const marker=row&&topicFoldBadge(row,scale);
  if(!marker)return false;
  const {x,y}=mapLocalPoint(map,world),pill=foldPill(marker.at,marker.size,marker.foldWidth),pad=2*scale;
  return x>=pill.x-pad&&x<=pill.x+pill.width+pad&&y>=pill.y-pad&&y<=pill.y+pill.height+pad;
}
export function topicBox(map:MindMap,id:Id,rows=layoutMap(map)):LocalTopic|undefined{
  const row=layoutIndex(rows).get(id);
  if(row){
    const k=map.boardTransform?.scale??1;
    return {...row,box:topicWorldBox(map,row.box),...(k===1?{}:{fontSize:row.fontSize*k,
      ...(row.timelineDateHeight?{timelineDateHeight:row.timelineDateHeight*k}:{})})};
  }
}
export function topicTableSource(rows:readonly LocalTopic[],row:LocalTopic):LocalTopic|undefined{
  const root=row.scopeRoot?layoutIndex(rows).get(row.scopeRoot):rows[0];
  if(root?.treeTableLayout)return root;
}
export function topicAt(map:MindMap,point:Point,margin=0,locals=layoutMap(map)):{topicId:Id;box:Box;columnId?:Id}|undefined{
  const {x,y}=mapLocalPoint(map,point);
  margin/=map.boardTransform?.scale??1;
  if(margin>0&&mindDensity(map)==="compact")margin=Math.min(margin,MIN_COMPACT_GAP*(map.scale??1)/2);
  for(let i=locals.length-1;i>=0;i--){
    const row=locals[i],{topic,box}=row;
    if(y>=box.at.y-margin&&y<=box.at.y+box.height+margin){
      if(x>=box.at.x-margin&&x<=box.at.x+box.width+margin)return {topicId:topic.id,box:topicWorldBox(map,box)};
      const root=topicTableSource(locals,row),table=root?.treeTableLayout,localX=x-(root?.scopeOffset?.x??0);
      const column=table?.columnIds.find((_,i)=>localX>=table.edges[i]&&localX<table.edges[i+1]);
      if(column)return {topicId:topic.id,box:topicWorldBox(map,box),columnId:column};
    }
  }
}
