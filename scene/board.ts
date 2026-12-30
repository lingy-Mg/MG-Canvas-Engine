import {center,orientChild} from "../core/similarity.ts";
import {localPoint,localRect,placeTopics,topicPlacement} from "./topic-placement.ts";
import {SceneGrid} from "./spatial-grid.ts";
import {connectorArrows} from "./connector-arrows.ts";
import {layoutSceneLabels,registerConnectorLabel} from "./connector-labels.ts";
import {isCard,isDirectionalMindLayout,isGantt,isImageAsset} from "../core/document.ts";
import {controlLayout,todoLayout} from "./control-layout.ts";
import {isComponentOrGantt} from "../features/components.ts";
import {projectBoardChart} from "../features/board-gantt.ts";
import {enabled} from "../features/interaction-values.ts";
import type {CardObject,Connector} from "../core/document.ts";
import {filePreview,previewFormat} from "../features/file-preview.ts";
import {attachmentHeader,attachmentDownloadBox} from "./attachment.ts";
export {attachmentDownloadBox};
import {cardLayout} from "../features/card-content.ts";
import type {CardLayout} from "../features/card-content.ts";
import {timerGroup} from "./timer-layout.ts";
import {calendarLayout} from "./calendar-layout.ts";
import {tablePrimitives} from "./table-layout.ts";
import type {TableObject} from "../core/table.ts";
import type {CellAddress} from "../features/table.ts";
import type {ConnectorArrows} from "./connector-arrows.ts";
import { canvasThemes,diagramInk,paintWithContrast } from "../platform/theme.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import { DEFAULT_CONNECTOR_STROKE,DEFAULT_SHAPE_STROKE,flowLabelDefaults } from "../core/document.ts";
import {closestSegment,insideVector,mapSegment,pathSegments,segmentDistance,vectorBounds} from "../core/path-geometry.ts";
import type {PathSegment} from "../core/path-geometry.ts";
import { boxBounds, boxIntersectsRect, localToWorld, shapeOutlinePoints, worldToLocal } from "../core/geometry.ts";
import { hitInk,inkBounds,inkPoints,inkSegmentHull,inkVersions,isHighlighter } from "../features/ink.ts";
import type { InkNib,InkPoint } from "../features/ink.ts";
import type {TextFace,TextPaint} from "../core/text-style.ts";
import {automaticTextColor} from "../core/text-style.ts";
import { plainTextWidth,textBoxWithSize,textFrame,wrapPlainText } from "../features/plain-text.ts";
import {wireframeText} from "../features/wireframes.ts";
import {wireframeClips} from "../features/wireframe-content.ts";
import {flowLabelCapacity,normalizeBreaks} from "../features/text-layout.ts";
import {flowPictureLayout,pictureSize as topicPictureSize} from "../features/node-picture.ts";
import { flowLabelAnchor } from "../features/flow.ts";
import {connectorRoutes} from "../features/flow-ports.ts";
import { layoutGroups,layoutIndex,layoutMap,previousTaskLayout,topicCornerRadius,topicFoldBadge,topicHorizontalPadding,topicTextAlign,topicTier,topicUnderlined,TOPIC_CHECK_SPACE,TOPIC_IMAGE_GAP } from "../features/mindmap-layout.ts";
import type {LocalTopic} from "../features/mindmap-layout.ts";
import type {MindLayoutGroup} from "../features/mindmap-mixed.ts";
import {TIMELINE_TICK_FONT,timelineCaption} from "../features/mindmap-timeline.ts";
import {timelineDecoration} from "./timeline-decoration.ts";
import type {PaintedTopic} from "./mindmap-motion.ts";
import {darkFlowPaint} from "./flow-palette.ts";
import {mindPalette} from "./mindmap-palette.ts";
import {hitSummaryLayouts,layoutMindSummaries,type SummaryHit,type SummaryLayout} from "./mindmap-summary.ts";
import {isTierCard} from "../features/tier-list.ts";
import {tierPrimitives} from "./tier-list.ts";
import {sceneLanguage} from "./language.ts";
import {summaryPrimitives} from "./mindmap-summary-paint.ts";
import {mindBranches,mindBranchWidth} from "./mindmap-branches.ts";
import type {UnderlineJunction} from "./mindmap-branches.ts";
import {registerTimelinePicks} from "./timeline-picks.ts";
import type {TimelineTrack} from "./timeline-picks.ts";
import {ganttLayout} from "./gantt-layout.ts";
import {compactSection,projectSection,type SectionOverview} from "./section-layout.ts";
export { layoutMap } from "../features/mindmap-layout.ts";
import type { Box, Camera, Point, Rect, ShapeKind } from "../core/geometry.ts";
import type { BoardDocument, BoardObject, Id, ImageAsset, MindMap, ShapeObject, Topic, TopicAppearance } from "../core/document.ts";

export type Bounds = Rect;
type Underline="joined"|"left"|"right";
// Preserve semantic roles when geometry is flattened for drawing and HTML.
// No palette or typography decisions are stored on the board.
export type ChartRole="grid"|"track"|"value"|"guide"|"caption"|"weekend"|"active"|"disabled";
export type Primitive = Readonly<{summaryId?:Id;topicAlpha?:number;editorOnly?:true;topicDepth?:number;branch?:number;calendarTone?:import("./calendar-layout.ts").CalendarTone;chartRole?:ChartRole}>&(
  | Readonly<{kind:"cardText";box:CardObject;layout:CardLayout}>
  | Readonly<{kind:"tableGrid";box:Box;rowEdges:readonly number[];columnEdges:readonly number[];backgrounds:readonly {box:Box;color:string}[]}>
  | Readonly<{ kind:"box"; box:Box; shape:ShapeKind; radius:number; fill:string; darkFill?:string; stroke:string; darkStroke?:string; strokeWidth?:number; dashed?:boolean; darkStrokeWidth?:number; underline?:Underline; decoration?:true; rule?:true; topicId?:Id; topicSide?:"left"|"right"; calendarHeader?:number;eventDot?:true }>
  | Readonly<Pick<TextFace,"fontFamily">&{ kind:"text"; calendarDate?:"day"|"event"|"compact"|"compactEvent"; calendarFit?:{at:Point;size:number}; at:Point; text:string; color:string; darkColor?:string; size:number; align:"left"|"center"|"right"; weight:number; maxWidth?:number; foldWidth?:number; shapeFill?:string }>
  | Readonly<{ kind:"path"; points:readonly Point[]; color:string; darkColor?:string; width:number; segments?:readonly PathSegment[]; curved?:boolean; sampled?:true; closed?:boolean; fill?:string; arrow?:Connector["arrow"]; arrowhead?:Connector["arrowhead"]; linePattern?:Connector["linePattern"]; arrows?:ConnectorArrows; junction?:UnderlineJunction }>
  | Readonly<{ kind:"image"; box:Box; assetId:Id;shadow?:false }>
  | Readonly<{ kind:"ink"; points:readonly InkPoint[]; color:string; highlighter?:true; subpixel?:true; nib?:InkNib }>
  | Readonly<Pick<TextFace,"fontFamily">&{ kind:"nodeLabel"; box:Box; topicId?:Id; text:string; rows?:readonly string[]; align?:TopicAppearance["align"]; verticalAlign?:"top"|"middle"|"bottom"; fontSize:number; color:string; darkColor?:string; weight:number; maxLines:number; labelFill?:string; shapeFill?:string; vertical?:true }>
  | Readonly<TextFace & TextPaint & { kind:"textBlock"; box:Box; lines:readonly string[]; textAlign:"left"|"center"|"right"; fontSize:number;clip?:true;cell?:CellAddress;strike?:boolean;underline?:boolean }>);
export type ScenePick = Readonly<{ shape:ShapeKind; box:Box; radius?:number } | { points:readonly Point[]; hitPad?:number } | {segments:readonly PathSegment[];hitPad:number;filled:boolean} | { ink:readonly InkPoint[] }>;
const outlineRadii=new WeakMap<Box,number>();
export function outlineRadius(box:Box){return outlineRadii.get(box)??0;}
// Opt in by visual role before discarding executable data. A control can
// consist entirely of boxes and paths, just like a drawing.
export type DrawingRole="shape"|"card"|"sticky"|"text"|"connector"|"path"|"mindmap"|"section"|"calendar";
export type DrawGroup = Readonly<{ id:Id; drawing?:DrawingRole; items:readonly Primitive[]; picks:readonly ScenePick[]; bounds:Bounds; clip?:Box; table?:TableObject; calendar?:ReturnType<typeof calendarLayout>; gantt?:ReturnType<typeof ganttLayout>; filePreview?:Box; section?:SectionOverview; topicCount?:number; topicIds?:readonly Id[] }>;
export type Scene = readonly DrawGroup[];
export function sectionsBehind(scene:Scene):Scene{
  if(!scene.some(group=>group.section))return scene;
  return [...scene.filter(group=>group.section),...scene.filter(group=>!group.section)];
}
const point = (x:number,y:number):Point => ({ x,y });
const topicGeometry=new WeakMap<ReturnType<typeof layoutMap>,{id:Id;theme:MindMap["theme"];skin:MindMap["skin"];colors:MindMap["branchColors"];
  summaries?:MindMap["summaries"];language?:string;group:DrawGroup;branchCount:number;branchBounds?:Bounds}>();
const summaryTargets=new WeakMap<DrawGroup,readonly SummaryLayout[]>();
const monochromeLayouts=new Set<MindMap["layout"]>(["tree","org","grid","bracket","fishbone","timeline"]);
const makeBox = (at:Point,width:number,height:number):Box => ({ at,width,height,rotation:0 });

function withinShape(shape:ShapeObject,x:number,y:number,width:number,height:number):Box{
  const center=localToWorld(point(x+width/2,y+height/2),shape);
  return {at:point(center.x-width/2,center.y-height/2),width,height,rotation:shape.rotation};
}
function imageNodeContent(shape:ShapeObject,caption:boolean){
  const {width,height}=shape,short=Math.min(width,height);
  const padding=Math.min(short*.23,Math.max(Math.min(8,short*.12),Math.min(shape.cornerRadius,short/2)*.30));
  let x=padding,y=padding,w=width-2*padding,h=height-2*padding;
  if(shape.shape==="triangle"){x=width*.23;y=height*.57;w=width*.54;h=height*.36;}
  else if(shape.shape==="diamond"){x=width*.23;y=height*.29;w=width*.54;h=height*.42;}
  const font=shape.labelFontSize??flowLabelDefaults.shape.size;
  const gap=Math.min(5,w*.05,h*.10);
  if(!caption)return {image:{x,y,w,h}};
  if(shape.labelDirection==="vertical"){
    const size=Math.min(w*.33,font*1.4);
    return {image:{x,y,w:w-size-gap,h},label:withinShape(shape,x+w-size,y,size,h)};
  }
  const rows=shape.shape==="diamond"?1:normalizeBreaks(shape.label).split("\n").length;
  const size=Math.min(h*.5,font*1.4*rows);
  return {image:{x,y,w,h:h-size-gap},label:withinShape(shape,x,y+h-size,w,size)};
}
export function flowImageBox(shape:ShapeObject,asset:ImageAsset):Box{
  if(shape.imageSettings){
    const {x,y,width,height}=flowPictureLayout(shape,asset).image;
    return withinShape(shape,x,y,width,height);
  }
  const {x,y,w,h}=imageNodeContent(shape,Boolean(shape.label.trim())).image;
  const scale=Math.min(w/asset.pixelWidth,h/asset.pixelHeight);
  const width=asset.pixelWidth*scale,height=asset.pixelHeight*scale;
  return withinShape(shape,x+(w-width)/2,y+(h-height)/2,width,height);
}
export function flowLabelBox(shape:ShapeObject,asset?:ImageAsset):Box{
  if(asset&&shape.imageSettings){
    const label=flowPictureLayout(shape,asset).label;
    if(label)return withinShape(shape,label.x,label.y,label.width,label.height);
  }
  if(shape.assetId)return imageNodeContent(shape,true).label!;
  const triangle=shape.shape==="triangle",diamond=shape.shape==="diamond";
  const center=localToWorld(point(shape.width/2,shape.height*(triangle?.66:.5)),shape);
  const width=Math.max(0,shape.width*(triangle?.56:diamond?.82:1)-(diamond?10:16));
  const height=Math.max(0,shape.height*(triangle?.48:diamond?.34:1)-(diamond?8:10));
  return {at:point(center.x-width/2,center.y-height/2),width,height,rotation:shape.rotation};
}
export function topicContentBoxes({topic,box,depth,side,fold,checkLabelWidth,timelineDateHeight=0}:LocalTopic,scale:number):{label:Box;picture?:Box}{
  const image=topic.image;
  // Animated outlines can be taller or narrower than the measured image.
  if(image?.only){
    const fit=topicPictureSize(image,image,box.width/scale,box.height/scale);
    const w=fit.width*scale,h=fit.height*scale;
    return {label:box,picture:orientChild(box,makeBox(point(box.at.x+(box.width-w)/2,box.at.y+(box.height-h)/2),w,h))};
  }
  const completed=checkLabelWidth!==undefined,check=completed?TOPIC_CHECK_SPACE*scale:0;
  const x=topicHorizontalPadding(topic.appearance?.width,depth,completed)*scale,y=topicTier(depth).padY*scale;
  const extra=(fold?.spaceX??0)*scale,below=(fold?.spaceY??0)*scale;
  const left=box.at.x+x+check+(side==="left"?extra:0),top=box.at.y+y;
  const width=Math.max(0,box.width-2*x-check-extra),height=Math.max(0,box.height-2*y-timelineDateHeight-below);
  if(!image)return {label:orientChild(box,makeBox(point(left,top),width,height))};
  // Timeline dates can widen a fixed topic. Retain the measured picture so its caption still fits.
  const maxWidth=Math.min(box.width/scale,topic.appearance?.width??Infinity)-(2*x+check+extra)/scale;
  const fit=topicPictureSize(image,image,Math.max(0,maxWidth),Math.max(0,height/scale-TOPIC_IMAGE_GAP));
  const w=fit.width*scale,h=fit.height*scale,offset=h+TOPIC_IMAGE_GAP*scale;
  return {picture:orientChild(box,makeBox(point(left+(width-w)/2,top),w,h)),
    label:orientChild(box,makeBox(point(left,top+offset),width,Math.max(0,height-offset)))};
}
export function topicLabelBox(row:LocalTopic,scale=1):Box{
  return topicContentBoxes(row,scale).label;
}
function topicColors(theme:string|undefined,workspace:WorkspaceTheme,slot:number,depth:number,noFrame:boolean,style?:TopicAppearance){
  const palette=mindPalette(theme,workspace),branch=palette.branches[slot%palette.branches.length];
  const frame=depth===0?palette.root:depth===1?branch.primary:noFrame?undefined:branch.secondary;
  const {bg,ink}=canvasThemes[workspace];
  let fill=style?.fill??frame?.fill??"transparent";
  if(style?.textColor&&!style.fill){
    const surface=fill==="transparent"?bg:fill,readable=paintWithContrast(surface,style.textColor);
    if(readable!==surface)fill=readable;
  }
  const inheritedInk=depth>=2?branch.detailInk:ink;
  const textColor=style?.textColor??(style?.fill||depth===0?diagramInk(fill,workspace):inheritedInk);
  return {fill,stroke:style?.stroke??frame?.stroke??branch.line,textColor,branch:branch.line};
}
function branchSlot(map:MindMap,row?:LocalTopic){
  const index=Math.max(0,row?.branch??0);
  return row?.scopeRoot&&row.scopeRoot!==map.rootId?index:map.branchColors?.[index]??index;
}
export function topicPaint(map:MindMap,topic:Topic,placement:LocalTopic|"left"|"right",workspace:WorkspaceTheme="light"){
  const row=typeof placement==="string"?layoutIndex(layoutMap(map)).get(topic.id):placement;
  const depth=row?.depth??(topic.id===map.rootId?0:1),style=topic.appearance;
  const slot=branchSlot(map,row);
  const layout=row?.scopeLayout??map.layout,underline=topicUnderlined(layout,depth,topic);
  const plain=layout==="bracket"&&depth>=2||(layout==="tree"||layout==="logic")&&depth>=3;
  const dark=topicColors(map.theme,"dark",slot,depth,underline||plain,style);
  const paint=workspace==="dark"?dark:topicColors(map.theme,"light",slot,depth,underline||plain,style);
  const strokeWidth=style?.strokeWidth??(underline?mindBranchWidth(map):plain&&!style?.stroke?0:undefined);
  return {...paint,darkFill:dark.fill,darkStroke:dark.stroke,darkColor:dark.textColor,strokeWidth,underline,align:topicTextAlign(topic)};
}
export function mergeBounds(a:Bounds|undefined,b:Bounds):Bounds {
  if (!a) return b;
  return { min:point(Math.min(a.min.x,b.min.x),Math.min(a.min.y,b.min.y)), max:point(Math.max(a.max.x,b.max.x),Math.max(a.max.y,b.max.y)) };
}
export function pathBounds(points:readonly Point[]):Bounds {
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for (const p of points) { minX=Math.min(minX,p.x); minY=Math.min(minY,p.y); maxX=Math.max(maxX,p.x); maxY=Math.max(maxY,p.y); }
  return { min:point(minX,minY), max:point(maxX,maxY) };
}
/** World edges shared by drag guides and explicit alignment commands. */
export function alignmentBounds(item:BoardObject,projected:Rect):Rect{
  if(item.kind!=="shape"||item.shape==="rect")return projected;
  return pathBounds(shapeOutlinePoints(item,item.shape));
}
type Preview=Readonly<{objects:ReadonlyMap<Id,BoardObject>;extra?:readonly Id[];topicLayouts?:ReadonlyMap<Id,readonly PaintedTopic[]>;
  topicGroups?:ReadonlyMap<Id,readonly MindLayoutGroup[]>}>;
export function buildScene(doc:BoardDocument,preview?:Preview,ids?:readonly Id[]):Scene{
  if(ids?.some(id=>{const item=preview?.objects.get(id)??doc.objects[id];return item?.kind==="connector"&&item.label;})){
    // An individual PNG uses the same label position as the full board.
    const all=[...new Set([...doc.order,...(preview?.extra??[]),...ids])];
    const groups=new Map(layoutSceneLabels(projectGeometry(doc,preview,all)).map(g=>[g.id,g]));
    return sectionsBehind(ids.flatMap(id=>groups.get(id)??[]));
  }
  return sectionsBehind(layoutSceneLabels(projectGeometry(doc,preview,ids)));
}

type Lookup=(id:Id)=>BoardObject;
function visualSource(doc:BoardDocument,raw:BoardObject,id:Id,lookup:Lookup,preview?:Preview,hidden?:ReadonlySet<Id>){
  const action=doc.schemaVersion>=9?raw.interaction:undefined;
  let visualObject=raw;
  if(action){
    // Static scenes and exported geometry must never carry executable definitions.
    const {interaction:_,...visual}=raw;
    const accent=action.settings?.accent;
    visualObject=accent&&visual.kind==="shape"&&/^#[0-9a-f]{6}$/i.test(accent)&&enabled(lookup,id,action)?{...visual,fill:accent}:visual;
  }
  const source:BoardObject=isGantt(raw)?projectBoardChart(doc,hidden??new Set(),raw,raw.interaction,raw.at,preview?lookup:undefined):visualObject;
  return {source,action};
}

function primitiveBuilder(object:BoardObject,raw:BoardObject){
  const items: Primitive[] = [], picks: ScenePick[] = [];
  let bounds: Bounds|undefined;
  const box = (range:Box, shape:ShapeKind, radius:number, fill:string, stroke:string, strokeWidth?:number,underline?:Underline,
    dark?:{fill:string;stroke:string;strokeWidth?:number},topic?:{topicId:Id;topicDepth:number;branch:number;topicSide?:"left"|"right"}) => {
    items.push({ kind:"box",box:range,shape,radius,fill,stroke,...(strokeWidth===undefined?{}:{strokeWidth}),...(underline?{underline}:{}),
      ...(dark&&dark.fill!==fill?{darkFill:dark.fill}:{}),...(dark&&dark.stroke!==stroke?{darkStroke:dark.stroke}:{}),
      ...(dark?.strokeWidth!==undefined?{darkStrokeWidth:dark.strokeWidth}:{}),
      ...(object.kind==="shape"&&object.linePattern==="dashed"&&{dashed:true}),...topic });
    const half=Math.min(range.width,range.height)/2;
    const round=shape==="rect"&&radius>=half&&object.kind==="shape"&&!isCard(object)&&!isComponentOrGantt(raw);
    picks.push({box:range,shape,...(round&&{radius:half})});outlineRadii.set(range,radius);
    const b=boxBounds(range), pad=strokeWidth!==undefined&&strokeWidth>DEFAULT_SHAPE_STROKE?strokeWidth/2:0;
    bounds = mergeBounds(bounds,pad?{min:point(b.min.x-pad,b.min.y-pad),max:point(b.max.x+pad,b.max.y+pad)}:b);
  };
  const line = (points:readonly Point[], color:string, width:number, arrow?:Connector["arrow"], curved=false, pick=true, pad=0,
    branch?:{branch?:number;topicDepth?:number;darkColor?:string;junction?:UnderlineJunction;segments?:readonly PathSegment[];sampled?:true;arrowhead?:Connector["arrowhead"];linePattern?:Connector["linePattern"];chartRole?:ChartRole}) => {
    const arrows=arrow&&connectorArrows(points,width,arrow,branch?.arrowhead);
    items.push({ kind:"path",points,color,width,arrow,curved,...(arrows?{arrows}:{}),...branch });
    if (pick) picks.push({ points:arrows?.shaft??points,...(pad?{hitPad:pad}:{}) });
    const b=branch?.segments?vectorBounds(branch.segments):pathBounds(points);
    bounds = mergeBounds(bounds,pad?{min:point(b.min.x-pad,b.min.y-pad),max:point(b.max.x+pad,b.max.y+pad)}:b);
    if(arrows)for(const head of arrows.heads){
      bounds=mergeBounds(bounds,pathBounds(head));
      picks.push({segments:head.map((from,i)=>({from,to:head[(i+1)%head.length]})),hitPad:0,filled:true});
    }
  };
  return {items,picks,box,line,get bounds(){return bounds;},set bounds(value:Bounds|undefined){bounds=value;}};
}
type Builder=ReturnType<typeof primitiveBuilder>;
type Item<K extends BoardObject["kind"]>=Extract<BoardObject,{kind:K}>;

function drawShape(builder:Builder,object:ShapeObject,doc:BoardDocument,id:Id,lookup:Lookup,action:BoardObject["interaction"]){
  const {items,box}=builder;
  if(isTierCard(object)){
    box(object,"rect",object.cornerRadius,object.fill,object.stroke,object.strokeWidth,undefined,{fill:"#27282d",stroke:"#474a53"});
    items.push(...tierPrimitives(object));
  }else if(object.content?.kind==="todo"){
    box(object,object.shape,object.cornerRadius,object.fill,object.stroke,object.strokeWidth);
    todoLayout({...object,label:object.content.title||"待办清单",fontFamily:object.content.fontFamily},object.label,items);
  }else if(isCard(object)){
    const layout=cardLayout(object);
    // Older documents may not have reserved room for rich previews.
    // Expand only the projected paper, without editing the shared document.
    // Reuse the old note's bottom padding first. Additional projected space
    // is needed only if the new callout or source line would be clipped.
    const needed=layout.hasMath||layout.media||layout.hasJson?layout.height:
      layout.hasNote?Math.min(layout.height,Math.ceil((layout.blocks.at(-1)?.bottom??0)+object.content.fontSize*.5)):0;
    const paper=needed>object.height?{...object,height:needed}:object;
    box(paper,paper.shape,paper.cornerRadius,paper.fill,paper.stroke,paper.strokeWidth);
    items.push({kind:"cardText",box:paper,layout});
    for(const m of layout.media??[]){
      if(!m.image)continue;
      const {width,height}=m,center=localToWorld(point(m.x+width/2,m.y+height/2),paper);
      items.push({kind:"image",assetId:m.media.assetId,shadow:false,
        box:{at:point(center.x-width/2,center.y-height/2),width,height,rotation:paper.rotation}});
    }
  }else drawFlowNode(builder,object,doc,id,lookup,action);
}

function drawFlowNode(builder:Builder,object:ShapeObject,doc:BoardDocument,id:Id,lookup:Lookup,action:BoardObject["interaction"]){
  const {items,picks,box,line}=builder;
  const dark=darkFlowPaint(object);
  const media=object.assetId&&doc.assets[object.assetId],asset=media&&isImageAsset(media)?media:undefined;
  const only=asset&&object.imageSettings?.only;
  if(only){
    picks.push({box:object,shape:"rect"});
    builder.bounds=boxBounds(object);
  }else box(object,object.shape,object.cornerRadius,object.fill,object.stroke,object.strokeWidth,undefined,dark);
  if(asset)items.push({kind:"image",box:flowImageBox(object,asset),assetId:asset.id,shadow:false});
  const caption=only?"":action?controlLayout(id,object,action,lookup,items,(points,color,width,chartRole)=>
    line(points,color,width,undefined,false,false,0,{chartRole})):object.label;
  if(caption){
    const labelBox=flowLabelBox(object,asset),fontSize=object.labelFontSize??flowLabelDefaults.shape.size;
    items.push({kind:"nodeLabel",box:labelBox,fontFamily:object.fontFamily,text:caption,
      fontSize,weight:object.labelFontWeight??flowLabelDefaults.shape.weight,
      color:object.nodeStyle?.textColor??diagramInk(object.fill,"light"),
      ...(object.nodeStyle?.align&&{align:object.nodeStyle.align}),
      ...(object.nodeStyle?.verticalAlign&&{verticalAlign:object.nodeStyle.verticalAlign}),
      ...(object.labelDirection==="vertical"?{vertical:true as const}:{}),
      ...(object.nodeStyle?.textColor?{shapeFill:object.fill}:{labelFill:object.fill}),
      ...(dark&&dark.fill!=="transparent"&&!object.nodeStyle?.keepFill&&!object.nodeStyle?.textColor&&{darkColor:canvasThemes.dark.ink}),
      maxLines:object.shape==="diamond"?1:flowLabelCapacity(labelBox.height,fontSize)});
  }
}

function drawBranches(builder:Builder,object:MindMap,scope:MindLayoutGroup,style:MindMap,light:ReturnType<typeof mindPalette>,dark:ReturnType<typeof mindPalette>,track?:TimelineTrack){
  const {items,line}=builder;
  const {rows,offset,attachments}=scope;
  const along=track?.along??"x";
  const shift=({x,y}:Point)=>point(x+offset.x,y+offset.y);
  for(const {map,branch,alpha,points,segments,width,curved,junction,rule,timelineRail,timelinePoint} of mindBranches(style,rows,attachments)){
    const colors=map.theme===object.theme?light:mindPalette(map.theme);
    const darkColors=map.theme===object.theme?dark:mindPalette(map.theme,"dark");
    const slot=map.branchColors?.[branch]??branch;
    const monochrome=monochromeLayouts.has(map.layout);
    const color=monochrome?canvasThemes.light.mutedInk:rule?canvasThemes.light.tableGrid:
      slot<0?colors.root.stroke:colors.branches[slot%colors.branches.length].line;
    const darkColor=monochrome?canvasThemes.dark.mutedInk:rule?canvasThemes.dark.tableGrid:
      slot<0?darkColors.root.stroke:darkColors.branches[slot%darkColors.branches.length].line;
    const shifted=offset.x||offset.y,placed=shifted?points.map(shift):points;
    const curves=segments&&(shifted?segments.map(segment=>mapSegment(segment,shift)):segments);
    line(placed,color,width,undefined,curved,false,
      junction?Math.max(width,junction.end)/2:curved&&!segments?0:width/2,
      {branch:slot,darkColor,...(junction?{junction}:{}),...(curves?{segments:curves}:{})});
    if(alpha!==undefined&&alpha<1)items[items.length-1]={...items[items.length-1],topicAlpha:alpha};
    if(timelineRail)track?.rails.push({start:placed[0][along],end:placed[1][along]});
    if(timelinePoint)track?.marks.push({at:placed[0][along],topicId:timelinePoint});
  }
}

function drawScopes(builder:Builder,object:MindMap,scopes:readonly MindLayoutGroup[],tracks:TimelineTrack[]){
  const {items}=builder;
  const light=mindPalette(object.theme),dark=mindPalette(object.theme,"dark");
  for(const scope of scopes){
    const {view,rows,offset}=scope;
    const shift=({x,y}:Point)=>point(x+offset.x,y+offset.y);
    const style=view.rootId===object.rootId?object:{...view,theme:object.theme,skin:object.skin};
    const root=rows[0],axis=root?.timelineAxis,scale=object.scale??1,vertical=style.structureOptions?.timelineFlow==="vertical";
    const along=vertical?"y":"x",cross=vertical?"x":"y";
    const track:TimelineTrack|undefined=root&&style.layout==="timeline"?{
      rootId:root.topic.id,along,offset:offset[along],scale,axis,
      cross:root.box.at[cross]+(vertical?root.box.width:root.box.height)/2+offset[cross],rails:[],marks:[],ticks:[],bars:[],
    }:undefined;
    drawBranches(builder,object,scope,style,light,dark,track);
    if(axis&&track){
      const edge=track.cross-offset[cross]+12*scale;
      function tickLabel(coordinate:number,text:string){
        const box=makeBox(shift(vertical?point(edge,coordinate-7.5*scale):point(coordinate-39*scale,edge)),78*scale,15*scale);
        items.push({kind:"nodeLabel",fontFamily:root.topic.appearance?.fontFamily,box,text,rows:[text],fontSize:TIMELINE_TICK_FONT*scale,weight:560,maxLines:1,
          color:canvasThemes.light.mutedInk,darkColor:canvasThemes.dark.mutedInk});
        builder.bounds=mergeBounds(builder.bounds,boxBounds(box));
        track!.ticks.push({at:coordinate+offset[along],box});
      }
      for(const tick of axis.ticks)tickLabel(tick.x,tick.label);
      if(axis.undated)tickLabel(axis.undated.start+(vertical?14:36)*scale,"未排期");
    }
    if(track){
      timelineDecoration(style,rows,track,item=>{
        items.push(item);builder.bounds=mergeBounds(builder.bounds,boxBounds(item.box));
      });
      tracks.push(track);
    }
  }
}

function drawTopicCaption(builder:Builder,node:PaintedTopic,paint:ReturnType<typeof topicPaint>,branch:number,scale:number,textBox:Box,dateBoxes:Map<Id,Box>){
  const {items,line}=builder,topicDepth=node.depth,at=node.box.at;
  const tone=paint.darkColor!==paint.textColor?{darkColor:paint.darkColor}:{};
  items.push({kind:"nodeLabel",topicDepth,branch,box:textBox,fontFamily:node.topic.appearance?.fontFamily,topicId:node.topic.id,text:node.topic.text||"未命名",rows:node.lines,fontSize:node.fontSize,
    weight:topicTier(node.depth).weight,color:paint.textColor,maxLines:node.lines.length,align:paint.align,...tone,
    ...(topicDepth<=1&&paint.fill==="transparent"?{shapeFill:paint.fill}:{})});
  if(node.timelineDateHeight&&node.topic.date){
    const dateBox=makeBox(point(at.x+4*scale,at.y+node.box.height-node.timelineDateHeight-3*scale),node.box.width-8*scale,node.timelineDateHeight);
    const text=timelineCaption(node.topic);
    items.push({kind:"nodeLabel",topicDepth,branch,box:dateBox,fontFamily:node.topic.appearance?.fontFamily,text,rows:[text],fontSize:TIMELINE_TICK_FONT*scale,weight:600,
      color:paint.textColor,maxLines:1,...tone});
    if(!node.retiring)dateBoxes.set(node.topic.id,dateBox);
  }
  if(node.checkLabelWidth!==undefined){
    const offset=paint.align==="left"?0:paint.align==="right"?1:.5;
    const x=textBox.at.x+(textBox.width-node.checkLabelWidth*scale)*offset,y=textBox.at.y+textBox.height/2;
    line([point(x-15*scale,y),point(x-12*scale,y+3*scale),point(x-6*scale,y-3*scale)],
      paint.textColor,1.8*scale,undefined,false,false,.9*scale,{topicDepth,branch,darkColor:paint.darkColor});
  }
  const badge=topicFoldBadge(node,scale);
  if(badge)items.push({kind:"text",topicDepth,branch,...badge,fontFamily:node.topic.appearance?.fontFamily,
    color:paint.textColor,align:"center",weight:700,...tone,...(topicDepth<=1&&paint.fill==="transparent"?{shapeFill:paint.fill}:{})});
}

function drawTopic(builder:Builder,object:MindMap,node:PaintedTopic,directional:boolean,topicIds:Id[],dateBoxes:Map<Id,Box>){
  const {items,picks,box}=builder;
  const first=items.length,paint=topicPaint(node.retiring??object,node.topic,node);
  const radius=topicCornerRadius(object,node);
  const underline=paint.underline?(node.topic.collapsed||!node.topic.childIds.length?node.side:"joined"):undefined;
  const topicDepth=node.depth,branch=branchSlot(object,node);
  const side=(node.scopeLayout?isDirectionalMindLayout(node.scopeLayout):directional)?node.side:undefined;
  const image=node.topic.image;
  if(image?.only){
    picks.push({shape:"rect",box:node.box});
    builder.bounds=mergeBounds(builder.bounds,boxBounds(node.box));
  }else box(node.box,"rect",radius,paint.fill,paint.stroke,paint.strokeWidth,underline,{fill:paint.darkFill,stroke:paint.darkStroke},
    {topicId:node.topic.id,topicDepth,branch,topicSide:side});
  if(node.retiring)picks.pop();
  else topicIds.push(node.topic.id);
  const scale=(node.retiring??object).scale??1,{label:textBox,picture}=topicContentBoxes(node,scale);
  if(image&&picture){
    items.push({kind:"image",box:picture,assetId:image.assetId,shadow:false,topicDepth,branch,
      ...(node.alpha!==undefined&&node.alpha<1?{topicAlpha:node.alpha}:{})});
    if(image.only)return;
  }
  drawTopicCaption(builder,node,paint,branch,scale,textBox,dateBoxes);
  if(node.alpha!==undefined&&node.alpha<1)for(let i=first;i<items.length;i++)items[i]={...items[i],topicAlpha:node.alpha};
}

function drawTopics(builder:Builder,object:MindMap,local:readonly PaintedTopic[],prior:readonly LocalTopic[]|undefined,reuse:DrawGroup|undefined,dateBoxes:Map<Id,Box>){
  const {items,picks}=builder;
  const topicIds:Id[]=[];
  const directional=isDirectionalMindLayout(object.layout);
  let previousIndex=items.length;
  for (const node of local) {
    if(reuse&&prior){
      // Image-only topics emit a single bitmap. Captions may include a check, fold and picture.
      const row=prior[topicIds.length],start=previousIndex;
      previousIndex+=row.topic.image?.only?1:2+Number(!!row.topic.image)+Number(row.checkLabelWidth!==undefined)+Number(!!row.fold);
      const item=reuse.items[start];
      if(node===row&&row.checkLabelWidth===undefined&&item.kind==="box"&&
        (item.strokeWidth??0)<=DEFAULT_SHAPE_STROKE){
        for(let i=start;i<previousIndex;i++)items.push(reuse.items[i]);
        picks.push(reuse.picks[topicIds.length]);
        topicIds.push(node.topic.id);builder.bounds=mergeBounds(builder.bounds,boxBounds(node.box));
        continue;
      }
    }
    drawTopic(builder,object,node,directional,topicIds,dateBoxes);
  }
  return topicIds;
}

export function projectMindMap(object:MindMap,local:readonly PaintedTopic[]=layoutMap(object),groups?:readonly MindLayoutGroup[]){
  const id=object.id,cached=topicGeometry.get(local);
  const language=object.summaries&&sceneLanguage;
  if(cached?.id===id&&cached.theme===object.theme&&cached.skin===object.skin&&cached.colors===object.branchColors&&
    cached.summaries===object.summaries&&cached.language===language)return placeTopics(cached.group,object.origin,object.boardTransform);
  const builder=primitiveBuilder(object,object),{items,picks}=builder;
  const prior=previousTaskLayout(local),geometry=prior&&topicGeometry.get(prior);
  const reuse=geometry?.id===id&&geometry.theme===object.theme&&geometry.skin===object.skin&&geometry.colors===object.branchColors?geometry:undefined;
  if(reuse){
    for(let i=0;i<reuse.branchCount;i++)items.push(reuse.group.items[i]);
    builder.bounds=reuse.branchBounds;
  }
  const tracks:TimelineTrack[]=[],dateBoxes=new Map<Id,Box>();
  if(!reuse)drawScopes(builder,object,groups??layoutGroups(object,local),tracks);
  const branchCount=items.length,branchBounds=builder.bounds;
  const topicIds=drawTopics(builder,object,local,prior,reuse?.group,dateBoxes);
  let bounds=builder.bounds;
  if(bounds){
    // Keep summary hit targets separate from the one-to-one topic marquee index.
    const summaries=object.summaries&&layoutMindSummaries(object,local);
    if(summaries)for(const layout of summaries){
      for(const primitive of summaryPrimitives(layout,object.scale??1))items.push(primitive);
      bounds=mergeBounds(bounds,layout.bounds);
    }
    const group:DrawGroup={id,drawing:"mindmap",items,picks,bounds,topicCount:topicIds.length,topicIds};
    if(summaries?.length)summaryTargets.set(group,summaries);
    if(tracks.length)registerTimelinePicks(group,tracks,dateBoxes);
    topicGeometry.set(local,{id,theme:object.theme,skin:object.skin,colors:object.branchColors,
      summaries:object.summaries,language,group,branchCount,branchBounds});
    return placeTopics(group,object.origin,object.boardTransform);
  }
}

function gridGroup(object:Item<"calendar"|"table"|"gantt">,raw:BoardObject,doc:BoardDocument,id:Id,hidden?:ReadonlySet<Id>):DrawGroup{
  if(object.kind==="calendar"){
    const calendar=calendarLayout(object);
    const range=makeBox(object.at,object.width,object.height);
    return {id,drawing:"calendar",calendar,bounds:boxBounds(range),picks:[{box:range,shape:"rect"}],get items(){return calendar();}};
  }
  if(object.kind==="gantt"){
    const original=doc.objects[id];
    const prior=original?.kind==="gantt"?original:raw.kind==="gantt"&&isGantt(original)?
      projectBoardChart(doc,hidden??new Set(),original):undefined;
    const gantt=ganttLayout(object,prior);
    return {id,gantt,bounds:boxBounds(object),picks:[{box:object,shape:"rect"}],get items(){return gantt();}};
  }
  // Bounds and hit testing do not need cell text. Only materialize a complete
  // item list on demand, for example for SVG or full-board inspection.
  let full:Primitive[]|undefined;
  return {id,table:object,bounds:boxBounds(object),picks:[{box:object,shape:"rect"}],
    get items(){return full??=tablePrimitives(object);}};
}

function drawText(builder:Builder,object:Item<"text">,doc:BoardDocument,id:Id){
  const {items,picks}=builder;
  const fixed=object.heightMode==="fixed";
  const lines=wrapPlainText(object.text,object.width,object.fontSize,object,fixed&&wireframeText(doc,id)?1:undefined);
  const range=textFrame(object,lines);
  let width=object.width;
  if(!fixed&&width<object.fontSize)for(const row of lines)width=Math.max(width,plainTextWidth(row,object.fontSize,object));
  const offset=object.align==="left"?0:object.align==="right"?object.width-width:(object.width-width)/2;
  const visible=textBoxWithSize(range,width,range.height,offset);
  picks.push({box:visible,shape:"rect"});builder.bounds=mergeBounds(builder.bounds,boxBounds(visible));
  const {align:textAlign,fontSize,color,background,fontFamily,fontWeight,italic}=object;
  const colorMode=automaticTextColor(object)?"auto":object.colorMode;
  items.push({kind:"textBlock",box:range,lines,textAlign,fontSize,color,colorMode,background,fontFamily,fontWeight,italic,...(fixed?{clip:true}:{})});
}

function drawContent(builder:Builder,object:Item<"text"|"path"|"ink"|"attachment"|"image">,doc:BoardDocument,id:Id):DrawGroup|undefined{
  const {items,picks,box}=builder;
  if(object.kind==="text"){
    drawText(builder,object,doc,id);
  } else if(object.kind==="path"){
    const segments=pathSegments(object),pad=object.strokeWidth/2;
    const points=[segments[0].from,...segments.slice(0,object.vertices.length-1).map(s=>s.to)];
    items.push({kind:"path",points,segments,closed:object.closed,fill:object.fill,color:object.stroke,width:object.strokeWidth,
      ...(object.linePattern&&{linePattern:object.linePattern})});
    picks.push({segments,hitPad:pad,filled:Boolean(object.closed&&object.fill)});
    const b=vectorBounds(segments);builder.bounds={min:point(b.min.x-pad,b.min.y-pad),max:point(b.max.x+pad,b.max.y+pad)};
  } else if(object.kind==="ink"){
    const points=inkPoints(object);
    items.push({kind:"ink",points,color:object.color,...(isHighlighter(object.brushVersion)?{highlighter:true as const}:{}),
      ...(object.brushVersion>=inkVersions.pencil?{nib:{brushVersion:object.brushVersion,baseWidth:object.baseWidth}}:{}),
      ...(object.subpixel?{subpixel:true as const}:{})});
    picks.push({ink:points});builder.bounds=inkBounds(points);
  } else if(object.kind==="attachment"&&object.web){
    box(object,"rect",12,"#ffffff","#cad2dd",1,undefined,{fill:"#222934",stroke:"#465364"});
    const {at,width,height,web}=object;
    const title=web.kind==="empty"?"Web":object.name;
    const limit=Math.max(4,Math.floor(width/18)-2);
    items.push({kind:"text",at:point(at.x+width/2,at.y+height/2),text:title.length>limit?title.slice(0,limit)+"…":title,
      size:16,weight:600,color:"#45576c",darkColor:"#ccd6e5",align:"center"});
  } else if(object.kind==="attachment"){
    const preview=filePreview(object),asset=object.assetId?doc.assets[object.assetId]:undefined;
    const format=preview?.format??previewFormat(object.name),nested=format==="mgcanvas";
    box(object,"rect",14,nested?"#fffbf6":"#ffffff",nested?"#eaa66f":"#cad2dd",1,undefined,
      {fill:nested?"#302722":"#222934",stroke:nested?"#ad7048":"#465364"});
    attachmentHeader(items,object,preview,format,!asset||isImageAsset(asset)?0:asset.byteLength);
    if(preview&&builder.bounds)return {id,items,picks,bounds:builder.bounds,filePreview:preview.box};
  } else {
    const range = object;
    items.push({kind:"image",box:range,assetId:object.assetId,...(object.shadow===false?{shadow:false as const}:{})});
    picks.push({box:range,shape:"rect"});
    builder.bounds=mergeBounds(builder.bounds,boxBounds(range));
  }
}

function connectorGroup(builder:Builder,object:Connector,id:Id,route:ReturnType<typeof connectorRoutes>):DrawGroup|undefined{
  const {items,picks,line}=builder;
  const path=route(object);
  if (!path) return;
  if(path.length===1){
    // Folded topics may resolve to the same visible port. Keep an empty group in the overlay.
    return {id,items,picks,bounds:{min:path[0],max:path[0]}};
  }
  const width=object.strokeWidth??DEFAULT_CONNECTOR_STROKE;
  line(path,object.stroke,width,object.arrow,false,true,width>DEFAULT_CONNECTOR_STROKE?width/2:0,
    {arrowhead:object.arrowhead,linePattern:object.linePattern,...(object.routing==="curve"?{sampled:true as const}:{})});
  const size=object.labelFontSize??flowLabelDefaults.connector.size,anchor=object.label&&flowLabelAnchor(path,object.portCurve,size);
  if(anchor)items.push({kind:"text",at:anchor.point,fontFamily:object.fontFamily,text:object.label,size,align:anchor.align,weight:object.labelFontWeight??flowLabelDefaults.connector.weight,
    color:canvasThemes.light.mutedInk,darkColor:canvasThemes.dark.mutedInk});
  if(!builder.bounds)return;
  const group:DrawGroup={id,drawing:"connector",items,picks,bounds:builder.bounds};
  if(items[0]?.kind==="path"&&items[1]?.kind==="text")registerConnectorLabel(group,items[0],items[1]);
  return group;
}

type Projection={doc:BoardDocument;lookup:Lookup;route:ReturnType<typeof connectorRoutes>;preview?:Preview;hidden?:ReadonlySet<Id>};
function projectObject(context:Projection,object:BoardObject,raw:BoardObject,id:Id,action:BoardObject["interaction"]):DrawGroup|undefined{
  const {doc,lookup,route,preview,hidden}=context;
  if(object.kind==="section")return projectSection(object);
  if(object.kind==="timer")return timerGroup(object);
  if(object.kind==="calendar"||object.kind==="table"||object.kind==="gantt")return gridGroup(object,raw,doc,id,hidden);
  if(object.kind==="mindmap")return projectMindMap(object,preview?.topicLayouts?.get(id),preview?.topicGroups?.get(id));
  const builder=primitiveBuilder(object,raw);
  if(object.kind==="connector")return connectorGroup(builder,object,id,route);
  if(object.kind==="shape")drawShape(builder,object,doc,id,lookup,action);
  else{
    const complete=drawContent(builder,object,doc,id);
    if(complete)return complete;
  }
  const {items,picks,bounds}=builder;
  if(!bounds)return;
  const drawing=object.kind==="shape"&&!isTierCard(object)&&!isComponentOrGantt(raw)?isCard(object)?object.content.kind==="sticky"?"sticky":"card":"shape":
    object.kind==="path"||object.kind==="text"?object.kind:undefined;
  return {id,drawing,items,picks,bounds};
}

export function projectGeometry(doc:BoardDocument,preview?:Preview,ids?:readonly Id[],hidden?:ReadonlySet<Id>):Scene {
  const lookup = (id:Id) => preview?.objects.get(id) ?? doc.objects[id];
  const topicRows=preview?.topicLayouts&&((id:Id)=>preview.topicLayouts?.get(id));
  const route=connectorRoutes(lookup,topicRows);
  const groups: DrawGroup[] = [];
  const context={doc,lookup,route,preview,hidden};
  const ordered=ids ?? (preview?.extra?.length ? [...doc.order,...preview.extra] : doc.order);
  for (const id of ordered) {
    const raw=lookup(id);
    if(!raw)continue;
    const {source,action}=visualSource(doc,raw,id,lookup,preview,hidden);
    // Lay out cells and file controls once in their own axes. Preserve the
    // local geometry for rendering, and expose projected bounds for queries.
    const oriented=(isTierCard(source)||source.kind==="table"||source.kind==="calendar"||source.kind==="attachment"||source.kind==="gantt")&&source.rotation!==0;
    const object=oriented?{...source,rotation:0}:source;
    const group=projectObject(context,object,raw,id,action);
    if(group)groups.push(oriented?placeTopics(group,center(source),{rotation:source.rotation,scale:1},center(source)):group);
  }
  const clips=wireframeClips(doc,preview?.objects);
  if(clips.size)for(let i=0;i<groups.length;i++){
    const group=groups[i],clip=clips.get(group.id);
    if(!clip)continue;
    // Maps at (0,0) can be their cached local geometry. Keep the mask on
    // a projection of its own so another view can still use that geometry.
    if(group.drawing==="mindmap"&&!topicPlacement(group))
      groups[i]=placeTopics(group,point(0,0),{rotation:0,scale:1});
    Object.assign(groups[i],{clip});
  }
  return groups;
}
function nearSegment(p:Point,a:Point,b:Point):number {
  const x=b.x-a.x,y=b.y-a.y;
  const denom=x*x+y*y;
  const q=denom?Math.max(0,Math.min(1,((p.x-a.x)*x+(p.y-a.y)*y)/denom)):0;
  return Math.hypot(p.x-a.x-q*x,p.y-a.y-q*y);
}
function hitShape(p:Point,range:Box,shape:ShapeKind,radius=0):boolean {
  const q=worldToLocal(p,range), x=q.x/range.width,y=q.y/range.height;
  if(radius){
    const dx=Math.max(radius-q.x,0,q.x+radius-range.width),dy=Math.max(radius-q.y,0,q.y+radius-range.height);
    return dx*dx+dy*dy<=radius*radius;
  }
  if (shape === "diamond") return Math.abs(x-.5)+Math.abs(y-.5)<=.5;
  if (shape === "triangle") return y>=0 && y<=1 && Math.abs(x-.5)<=y*.5;
  return x>=0 && x<=1 && y>=0 && y<=1;
}
export type SceneHit=Readonly<{group:DrawGroup;target:ScenePick;topicId?:Id;origin?:Point;summary?:SummaryHit}>;
const topicPickGrids=new WeakMap<DrawGroup,SceneGrid>();
function nearbyTopics(source:DrawGroup,region:Rect){
  if(!source.topicIds||source.topicIds.length<128)return;
  let grid=topicPickGrids.get(source);
  if(!grid){
    grid=new SceneGrid();
    source.picks.forEach((pick,i)=>{if("box" in pick)grid!.add(String(i),boxBounds(pick.box));});
    topicPickGrids.set(source,grid);
  }
  const nearby=new Set<Id>();
  if(grid.collect(region,source.picks.length,nearby))return Array.from(nearby,Number).sort((a,b)=>a-b);
}
export function hitDetail(scene:Scene, world:Point,tolerance:number,zoom=1):SceneHit|undefined {
  for (let i=scene.length-1;i>=0;i--) {
    const group=scene[i],pose=topicPlacement(group),point=pose?localPoint(world,pose.origin):world;
    if(group.clip&&!hitShape(world,group.clip,"rect"))continue;
    const source=pose?.local??group,near=nearbyTopics(source,{min:point,max:point});
    const picks=compactSection(group,zoom)?.picks??source.picks;
    for(let j=0,n=near?.length??picks.length;j<n;j++){
      const index=near?near[n-1-j]:picks.length-1-j,target=picks[index];
      if ("box" in target ? hitShape(point,target.box,target.shape,target.radius) : "ink" in target ? hitInk(target.ink,point,tolerance) :
        "segments" in target ? closestSegment(target.segments,point,tolerance+target.hitPad)!==undefined||target.filled&&insideVector(target.segments,point) : target.points.some((b,index) => index > 0 && nearSegment(point,target.points[index-1],b)<=tolerance+(target.hitPad??0)))
        return pose?.origin.transform&&"box" in target?
          {group,target:{...target,box:pose.origin.transform.box(target.box)},topicId:source.topicIds?.[index]}:
          {group,target,topicId:source.topicIds?.[index],origin:pose?.origin};
    }
    const summaries=source.topicIds&&summaryTargets.get(source);
    if(summaries){
      const transform=pose?.origin.transform;
      const summary=hitSummaryLayouts(summaries,point,Math.max(tolerance,6/zoom)/(transform?.scale??1));
      if(summary){
        const box=summary.layout.proxies.find(p=>p.topicId===summary.topicId)?.box??summary.layout.box;
        return {group,summary,target:{shape:"rect",box:transform?transform.box(box):box},origin:transform?undefined:pose?.origin};
      }
    }
  }
}
export function hitTest(scene:Scene,world:Point,tolerance:number):Id|undefined{return hitDetail(scene,world,tolerance)?.group.id;}
function clippedBounds(bounds:Bounds,clip?:Box):Bounds|undefined {
  if(!clip)return bounds;
  const area=boxBounds(clip);
  if(!overlaps(area,bounds))return;
  // A straight connector or an axis-aligned marquee can be a line.
  if(clip.rotation&&bounds.min.x<bounds.max.x&&bounds.min.y<bounds.max.y&&!boxIntersectsRect(clip,bounds))return;
  const {min,max}=area;
  return {min:point(Math.max(min.x,bounds.min.x),Math.max(min.y,bounds.min.y)),
    max:point(Math.min(max.x,bounds.max.x),Math.min(max.y,bounds.max.y))};
}
export function visibleBounds(group:DrawGroup){return clippedBounds(group.bounds,group.clip);}
export function groupBounds(scene:Scene, ids?:ReadonlySet<Id>):Bounds|undefined {
  let bounds:Bounds|undefined;
  for(const group of scene)if(!ids||ids.has(group.id)){
    const visible=visibleBounds(group);
    if(visible)bounds=mergeBounds(bounds,visible);
  }
  return bounds;
}
const contains=(r:Bounds,p:Point,epsilon=0):boolean=>p.x>=r.min.x-epsilon&&p.x<=r.max.x+epsilon&&p.y>=r.min.y-epsilon&&p.y<=r.max.y+epsilon;
const overlaps=(a:Bounds,b:Bounds):boolean=>a.min.x<=b.max.x&&b.min.x<=a.max.x&&a.min.y<=b.max.y&&b.min.y<=a.max.y;
function segmentIntersectsRect(a:Point,b:Point,r:Bounds):boolean {
  // Intersect two axis slabs, clipping the segment's parametric interval.
  let start=0,end=1;
  for (const axis of ["x","y"] as const) {
    const delta=b[axis]-a[axis];
    if(delta===0){if(a[axis]<r.min[axis]||a[axis]>r.max[axis])return false;continue;}
    const one=(r.min[axis]-a[axis])/delta,two=(r.max[axis]-a[axis])/delta;
    start=Math.max(start,Math.min(one,two));end=Math.min(end,Math.max(one,two));
    if(start>end)return false;
  }
  return true;
}
function corners(r:Bounds):Point[]{return [r.min,point(r.max.x,r.min.y),r.max,point(r.min.x,r.max.y)];}
export type MarqueeRule="intersect"|"contain"|"center";
export function marqueeBounds(area:Bounds,bounds:Bounds,rule:MarqueeRule):boolean{
  if(rule==="intersect")return overlaps(area,bounds);
  const {min,max}=bounds;
  if(rule==="center")return contains(area,point((min.x+max.x)/2,(min.y+max.y)/2),1e-7);
  return contains(area,min,1e-7)&&contains(area,max,1e-7);
}
export function marqueeHit(scene:Scene, world:Bounds,topics?:Map<Id,Set<Id>>,rule:MarqueeRule="intersect"):Id[]{
  return scene.filter(group=>{
    const bounds=visibleBounds(group);
    if(!bounds||!overlaps(bounds,world))return false;
    if(group.section)return contains(world,bounds.min)&&contains(world,bounds.max);
    const area=clippedBounds(world,group.clip);
    if(!area)return false;
    const pose=topicPlacement(group),rectangle=pose?localRect(area,pose.origin):area;
    const source=pose?.local??group;
    if(topics&&source.topicIds){
      // Full enclosure selects the map itself. Allow only screen/world round-off
      // at the edges; intersecting every topic is still a partial marquee.
      if(marqueeBounds(world,bounds,"contain"))return true;
      const ids=new Set<Id>();
      const near=nearbyTopics(source,rectangle);
      for(let j=0,n=near?.length??source.picks.length;j<n;j++){
        const i=near?near[j]:j,target=source.picks[i];
        if("box" in target&&marqueeBounds(rectangle,boxBounds(target.box),rule))ids.add(source.topicIds![i]);
      }
      if(ids.size)topics.set(group.id,ids);
      return ids.size>0;
    }
    if(rule!=="intersect")return source.picks.length>0&&marqueeBounds(world,bounds,rule);
    return source.picks.some(target=>{
      if("ink" in target){
        if(corners(rectangle).some(corner=>hitInk(target.ink,corner)))return true;
        return target.ink.some((p,i)=>{
          const x=Math.max(rectangle.min.x,Math.min(rectangle.max.x,p.x));
          const y=Math.max(rectangle.min.y,Math.min(rectangle.max.y,p.y));
          if(Math.hypot(x-p.x,y-p.y)<=p.radius)return true;
          const next=target.ink[i+1],quad=next&&inkSegmentHull(p,next);
          return quad&&quad.some((a,j)=>segmentIntersectsRect(a,quad[(j+1)%4],rectangle));
        });
      }
      if("segments" in target){
        return target.segments.some(s=>segmentDistance(s,rectangle,target.hitPad)<=target.hitPad)||
          target.filled&&corners(rectangle).some(p=>insideVector(target.segments,p));
      }
      if("points" in target)return target.points.some((p,i)=>i>0&&segmentIntersectsRect(target.points[i-1],p,rectangle));
      const {box,shape,radius:r}=target;
      // A circle or capsule is the set of points within r of its center segment.
      if(r)return segmentDistance({from:localToWorld(point(r,r),box),
        to:localToWorld(point(box.width-r,box.height-r),box)},rectangle,r)<=r;
      const world=shapeOutlinePoints(box,shape);
      return world.some(p=>contains(rectangle,p))||corners(rectangle).some(p=>hitShape(p,box,shape))||
        world.some((a,i)=>segmentIntersectsRect(a,world[(i+1)%world.length],rectangle));
    });
  }).map(group=>group.id);
}
export function fitScene(scene:Scene, width:number,height:number):Camera {
  return fitBounds(groupBounds(scene),width,height);
}
export function fitBounds(box:Bounds|undefined,width:number,height:number):Camera{
  if (!box) return { offset:point(width/2,height/2),zoom:1 };
  const padding=Math.min(74,Math.max(18,Math.min(width,height)*.12));
  const sceneW=Math.max(1,box.max.x-box.min.x), sceneH=Math.max(1,box.max.y-box.min.y);
  // An overview must include widely separated objects even when manual zoom stops at 5%.
  const zoom=Math.min(1.3,Math.max(1,width-padding*2)/sceneW,Math.max(1,height-padding*2)/sceneH);
  return { offset:point(width/2-(box.min.x+sceneW/2)*zoom,height/2-(box.min.y+sceneH/2)*zoom),zoom };
}
