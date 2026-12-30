import {GroupTransform} from "./group-transform.ts";
import {wireframeMembershipPatches} from "./wireframe-members.ts";
import {wireframeInfo} from "../features/wireframes.ts";
import type {MarqueeRule} from "../scene/board.ts";
import {transformCompletedInk} from "../features/ink.ts";
import {rotatedFlowLinks,rotatedFlowNode} from "../features/flow-ports.ts";
import type {CreationStyles} from "../features/creation-styles.ts";
import {pinchDelta,wheelZoomFactor} from "./navigation.ts";
import {LayerVisibility} from "./layer-visibility.ts";
import {preservesLayerLocks,preservesLockedOrder} from "./layer-locks.ts";
import {allocateId} from "../core/id.ts";
import {pruneGroups,dissolvedMembers,expandGroupSelection,flowGroupOf,groupedMembers,groupUnit,groupableNodes,insideGroup,selectionGroupOf} from "../core/flow-groups.ts";
import {planShapeTransform} from "./shape-properties.ts";
import {planImageTransform} from "./image-properties.ts";
import type {ImageTransform} from "./image-properties.ts";
import type {ShapeTransform} from "./shape-properties.ts";
import { objectById } from "../core/document.ts";
import { completeInsertion,createHistory,createValidatedHistory, dispatch, groupEdits, integrateDocument, redo, undo } from "../core/history.ts";
import { pointDistance, gridPoint, localToWorld, moveZoomAnchor, panBy, rectBetween, screenToWorld, worldToScreen, zoomAt } from "../core/geometry.ts";
import {pathFrame,pathHandleBox,transformPath} from "../core/path-transform.ts";
import type {PathFrame} from "../core/path-transform.ts";
import { constrainRotation,cornerPoint,dragRotation,gridResizeDelta,isResizeSide,resizable,resizeObject,rotatable } from "./resize.ts";
import type { BoxHandle,Resizable,ResizeOptions } from "./resize.ts";
import {resizeTextWidth,textWidthTravel} from "./text-width.ts";
import type {TextEdge} from "./text-width.ts";
import {resizeTableBand} from "../features/table-geometry.ts";
import type {TableDivider} from "../features/table-geometry.ts";
import type {GanttObject} from "../core/gantt.ts";
import {previewSchedule,type GanttDrag} from "../features/gantt-geometry.ts";
import {boardSource,canEditChart,chartFor,isChart} from "../features/board-gantt.ts";
import {boardDatePatches} from "../features/board-gantt-edits.ts";
import type {TableObject} from "../core/table.ts";
import { moveGridOrigin, moveObjects, movePatches, objectOrigin, planMapOrigin } from "./transform.ts";
import {canvasGrid,gridTarget} from "../scene/canvas-grid.ts";
import type {CanvasBackground} from "../platform/theme.ts";
import {planBoardMove} from "../scene/section-move.ts";
import type {DragAlignment} from "./drag-alignment.ts";
import type {ResizeAlignment} from "./resize-alignment.ts";
import type { MovePlan, MovePreview, ObjectCopies } from "./transform.ts";
import type { BoardDocument,BoardObject,Id,TextObject,VectorPath } from "../core/document.ts";
import type { ValidatedDocument } from "../core/document.ts";
import type { Box,Camera, Point, Rect } from "../core/geometry.ts";
import type { ChangeSet, History, HistoryResult, ReplayChange, Transaction } from "../core/history.ts";

/** Transient notification metadata, independent of document history and translated labels. */
export type ChangeOrigin="undo"|"redo"|"remote"|"batch"|"series";
type SessionListener=(change?:ChangeSet,origin?:ChangeOrigin)=>void;

export type Tool = "select" | "hand";
/** Owned by the input handling one continuous press, never saved with the board. */
export type NudgeGesture={series?:{
  start:History;head:History;ids:readonly Id[];delta:Point;scope?:Id;locks:number;visibility:number;
}};
export type DragSetup={plan:MovePlan;alignment?:DragAlignment;copies?:ObjectCopies};
type PrepareDrag=(ids:readonly Id[],camera:Camera,copy:boolean)=>DragSetup|undefined;
type PrepareResize=(id:Id,camera:Camera)=>ResizeAlignment;
export type MarqueeMode=MarqueeRule|"direction";
type MarqueeHit=(world:Rect,topics:Map<Id,Set<Id>>,rule:MarqueeRule)=>readonly Id[];
type MarqueeSelection=Readonly<{ids:readonly Id[];topics:ReadonlyMap<Id,ReadonlySet<Id>>;count:number}>;
const emptyMarquee:MarqueeHit=()=>[];
function elementCount(ids:readonly Id[],topics:ReadonlyMap<Id,ReadonlySet<Id>>){
  let count=ids.length;
  for(const range of topics.values())count+=range.size-1; // A partial map stands for its selected topics.
  return count;
}
type Active = Readonly<{ point: Point; type: string }>;
type Gesture = GroupTransform
  | { kind: "pending"; id: number; start: Point; target?: Id; action: "drag" | "pan" | "marquee" | "tap" | "resize";
      shift:boolean; tapSelect:boolean; moved:boolean; copy?:boolean; bypass?:boolean; centersOnly?:boolean; marqueeMode?:MarqueeMode;
      dragIds?:readonly Id[]; drag?:DragSetup; delta?:Point; gridOrigin?:Point; resize?:ResizeOptions&{item:Resizable|TextObject|VectorPath;alignment?:ResizeAlignment} }
  | { kind: "pinch"; ids: [number, number] }
  | { kind: "rotate"; id:number; item:Extract<Resizable,{kind:"shape"|"image"}>; pivot:Point; start:Point; rawAngle:number; moved:boolean; preview?:MovePreview }
  | { kind:"pathTransform"; id:number; item:VectorPath; frame:PathFrame; box:Box; pivot:Point; start:Point;
      axis?:Point; moved:boolean; rawAngle:number; angle:number; scale:number }
  | { kind:"textWidth"; id:number; item:TextObject; edge:TextEdge; start:Point; moved:boolean }
  | { kind:"gantt"; id:number; item:GanttObject; range:GanttDrag; start:Point; moved:boolean; days?:number }
  | { kind:"tableBand"; id:number; item:TableObject; divider:TableDivider; start:Point; moved:boolean }
  | { kind: "blocked" };
type EditableGesture=Exclude<Gesture,{kind:"blocked"|"pinch"}>;
type Pending=Extract<Gesture,{kind:"pending"}>;
type Handle=BoxHandle|{id:Id;range:GanttDrag};
const sub = (a: Point, b: Point): Point => ({ x: a.x-b.x, y: a.y-b.y });

export class EditorSession {
  /** Local defaults are consulted only by interactive creation tools. */
  creationStyles:CreationStyles={};
  /** Workspace preference. It never travels with the board or its undo history. */
  deleteConnectedLines=true;
  private state:History;
  // Session-only access. Remote revisions still integrate without becoming local edits.
  private viewing=false;
  get readOnly(){return this.viewing;}
  setReadOnly(value:boolean){
    if(value===this.viewing)return;
    this.viewing=value;
    this.locksRevision++;
    if(value)this.resetPointers();
    this.emit();
  }
  private temporaryLocks=new Set<Id>();
  private lockCache?:{saved:readonly Id[];revision:number;ids:ReadonlySet<Id>};
  private get locked():ReadonlySet<Id>{
    const saved=this.doc.layerLocks?.ids;
    if(!saved)return this.temporaryLocks;
    if(!this.temporaryLocks.size)return this.savedIds(saved);
    if(this.lockCache?.saved!==saved||this.lockCache.revision!==this.locksRevision)
      this.lockCache={saved,revision:this.locksRevision,ids:new Set([...saved,...this.temporaryLocks])};
    return this.lockCache.ids;
  }
  get lockCount(){return this.locked.size;}
  private savedCache?:{ids:readonly Id[];set:Set<Id>};
  private savedIds(ids:readonly Id[]){
    if(this.savedCache?.ids!==ids)this.savedCache={ids,set:new Set(ids)};
    return this.savedCache.set;
  }
  savedLock(id:Id){
    const ids=this.doc.layerLocks?.ids;
    return !!ids&&this.savedIds(ids).has(id);
  }
  private visibility=new LayerVisibility();
  get visibilityRevision():number{return this.visibility.revision;}
  get hiddenIds():ReadonlySet<Id>{return this.hiddenIdsFor(this.doc);}
  hiddenIdsFor(doc:BoardDocument):ReadonlySet<Id>{return this.visibility.hidden(doc);}
  isHidden(id:Id):boolean{return this.hiddenIds.has(id);}
  isDirectlyHidden(id:Id):boolean{return this.visibility.isDirectlyHidden(id);}
  hasHiddenEndpoint(id:Id):boolean{return this.visibility.hasHiddenEndpoint(this.doc,id);}
  onTaskLinkError?:(message:string)=>void;
  onHiddenEdit?:()=>void;
  onOutsideEdit?:()=>void;
  confirmLostBindings?:(ids:readonly Id[])=>boolean;
  setLayerVisibility(ids:readonly Id[],visible:boolean):boolean{
    if(this.busy||ids.some(id=>!this.isInEditingScope(id))||!this.visibility.set(this.doc,ids,visible))return false;
    if(!visible){
      const remaining=this.picked.filter(id=>!this.isHidden(id));
      for(const id of this.topicRanges.keys())if(this.isHidden(id))this.topicRanges.delete(id);
      if(remaining.length!==this.picked.length){this.picked=Object.freeze(remaining);this.directMember=undefined;}
    }
    this.emit();return true;
  }
  showAllLayers():boolean{
    if(this.busy)return false;
    if(this.groupScope){
      const ids=groupUnit(this.doc,this.groupScope).filter(id=>this.visibility.isDirectlyHidden(id));
      if(!this.visibility.set(this.doc,ids,true))return false;
      this.emit();return true;
    }
    if(!this.visibility.clear())return false;
    this.emit();return true;
  }
  visibleSelection(ids:readonly Id[],scope?:Id,doc:BoardDocument=this.doc):readonly Id[]{
    const hidden=this.hiddenIdsFor(doc);
    if(!hidden.size)return expandGroupSelection(doc,ids,scope);
    return expandGroupSelection(doc,ids.filter(id=>!hidden.has(id)),scope).filter(id=>!hidden.has(id));
  }
  private locksRevision=0;
  onLockedEdit?:()=>void;
  private historyAccess?:{scope?:Id;state:History;undo:boolean;redo:boolean};
  get history():History{return this.state;}
  get lockRevision():number{return this.locksRevision;}
  isLocked(id:Id):boolean{return this.locked.has(id);}
  anyLocked(ids:Iterable<Id>):boolean{
    if(this.locked.size)for(const id of ids)if(this.locked.has(id))return true;
    return false;
  }
  private countedLocks?:{ids:readonly Id[];revision:number;count:number};
  get lockedSelectionCount():number{
    const cached=this.countedLocks;
    if(cached?.ids===this.picked&&cached.revision===this.lockRevision)return cached.count;
    let count=0;if(this.locked.size)for(const id of this.picked)if(this.isLocked(id))count++;
    this.countedLocks={ids:this.picked,revision:this.lockRevision,count};return count;
  }
  get selectionLocked():boolean{return this.lockedSelectionCount>0;}
  setLayerLocks(ids:readonly Id[],on:boolean):boolean{
    if(this.busy||!ids.length||ids.some(id=>!objectById(this.doc,id)||!this.isInEditingScope(id)))return false;
    if(ids.every(id=>this.temporaryLocks.has(id)===on))return false;
    for(const id of ids){if(on)this.temporaryLocks.add(id);else this.temporaryLocks.delete(id);}
    this.locksRevision++;this.historyAccess=undefined;this.emit();return true;
  }
  /** Saved locks are a single undoable document edit. A deliberate unlock also
   * clears local locks on the same objects, without persisting session state. */
  setBoardLocks(ids:readonly Id[],on:boolean):boolean{
    if(this.busy||!ids.length||ids.some(id=>!objectById(this.doc,id)||!this.isInEditingScope(id)))return false;
    const next=new Set(this.doc.layerLocks?.ids);
    let changed=false;
    for(const id of ids)if(next.has(id)!==on){
      if(on)next.add(id);else next.delete(id);
      changed=true;
    }
    if(!changed)return !on&&this.setLayerLocks(ids,false);
    const result=this.apply({label:on?"锁定对象":"解锁对象",patches:[{op:"setLocks",ids:[...next]}]});
    if(!result)return false;
    if(!on)for(const id of ids)this.temporaryLocks.delete(id);
    this.emit(result);return true;
  }
  unlockAll():boolean{
    const ids=this.groupScope?groupUnit(this.doc,this.groupScope).filter(id=>this.isLocked(id)):[...this.locked];
    return ids.length>0&&this.setBoardLocks(ids,false);
  }
  // New objects (for example an explicit downstream node) can be independent.
  // Permit replay of that insertion only from its originating scope.
  private insertionScopes=new WeakMap<ChangeSet,Id>();
  private outsideCache?:{doc:BoardDocument;scope:Id;ids:Set<Id>};
  private outsideGroup(){
    const doc=this.doc,scope=this.groupScope;
    if(!scope)return;
    if(this.outsideCache?.doc!==doc||this.outsideCache.scope!==scope)
      this.outsideCache={doc,scope,ids:new Set(doc.order.filter(id=>!insideGroup(doc,id,scope)))};
    return this.outsideCache.ids;
  }
  /** Check completed changes, including indirect moves and detached wires. */
  private preservesScope(after:BoardDocument,change:ChangeSet){
    const scope=this.groupScope;
    if(!scope)return true;
    const before=this.doc;
    if(change.updated.some(id=>!insideGroup(before,id,scope))||
      change.removed.some(id=>!insideGroup(before,id,scope)&&!insideGroup(after,id,scope)))return false;
    if(change.locksChanged){
      const next=new Set(after.layerLocks?.ids);
      for(const id of this.outsideGroup()!)if(next.has(id)!==this.savedLock(id))return false;
    }
    if(!change.orderChanged&&!change.assetsChanged.length&&!change.groupsChanged&&!change.automationChanged)return true;
    // Pruning the isolated pair promotes its surviving member in the parent.
    // Compare outside ancestry against that expected tree, not the old roster.
    const expected=change.groupsChanged&&change.removed.length&&before.flowGroups?
      {...before,flowGroups:{...before.flowGroups,members:pruneGroups(before.flowGroups.members,after.objects)}}:before;
    return preservesLayerLocks(expected,after,change,this.outsideGroup()!);
  }
  permitsOrder(order:readonly Id[],doc:BoardDocument=this.doc):boolean{
    return (!this.groupScope||preservesLockedOrder(doc.order,order,this.outsideGroup()!))&&preservesLockedOrder(doc.order,order,this.locked)&&preservesLockedOrder(doc.order,order,this.hiddenIdsFor(doc));
  }
  private scopeAllowsReplay(frame:History["past"][number]){
    const scope=this.groupScope;
    if(!scope||this.insertionScopes.get(frame.forward)===scope)return true;
    const other=frame.kind==="geometry"?this.doc:frame.doc;
    return frame.forward.added.every(id=>insideGroup(this.doc,id,scope)||insideGroup(other,id,scope))&&
      this.preservesScope(other,frame.forward);
  }
  private permittedHistory(){
    if(this.historyAccess?.state===this.state&&this.historyAccess.scope===this.groupScope)return this.historyAccess;
    const allowed=(frame:History["past"][number]|undefined)=>Boolean(frame&&
      this.scopeAllowsReplay(frame)&&
      preservesLayerLocks(this.doc,frame.kind==="geometry"?this.doc:frame.doc,frame.forward,this.locked));
    return this.historyAccess={scope:this.groupScope,state:this.state,undo:allowed(this.state.past.at(-1)),redo:allowed(this.state.future.at(-1))};
  }
  get canUndo():boolean{return !this.readOnly&&this.permittedHistory().undo;}
  get canRedo():boolean{return !this.readOnly&&this.permittedHistory().redo;}

  camera: Camera;
  private picked: readonly Id[] = [];
  private stickyStep?:{selection:readonly Id[];revision:number;delta:Point};
  /** Only a freshly selected copy can continue a row. A new selection has a
   * different array even if it later contains the same note again. */
  takeStickyStep(){
    const step=this.stickyStep;
    this.stickyStep=undefined;
    if(step?.selection===this.picked&&step.revision===this.state.revision)return step.delta;
  }
  rememberStickyCopy(source:BoardObject,id:Id){
    if(this.picked.length!==1||this.selection!==id||source.kind!=="shape"||source.content?.kind!=="sticky")return;
    const copy=this.doc.objects[id],change=this.state.past.at(-1)?.forward;
    if(copy?.kind!=="shape"||copy.content?.kind!=="sticky"||change?.added.length!==1||
      change.added[0]!==id||change.updated.length||change.removed.length)return;
    const delta=sub(copy.at,source.at);
    if(delta.x||delta.y)this.stickyStep={selection:this.picked,revision:this.state.revision,delta};
  }
  /** A member explicitly chosen from the full canvas. It is not expanded to its group. */
  private directMember?:Id;
  private topicRanges=new Map<Id,Set<Id>>();
  get selectedTopics():ReadonlyMap<Id,ReadonlySet<Id>>{return this.topicRanges;}
  get selectedElementCount():number{return elementCount(this.picked,this.topicRanges);}
  private groupScope?:Id;
  preview: MovePreview | undefined;
  marqueeMode:()=>MarqueeMode=()=>"intersect";
  marquee?:Rect & {rule:MarqueeRule;directional:boolean};
  onMarqueeCommit?:()=>void;
  private marqueeCache?:{area:Rect;camera:Camera;picked:readonly Id[];ranges:ReadonlyMap<Id,ReadonlySet<Id>>;hit:MarqueeHit;result:MarqueeSelection};
  tool: Tool = "select";
  readonly pointers = new Map<number, Active>();
  private gesture?: Gesture;
  private savedRevision = -1;
  private sessionId = Symbol("board session");
  private listeners = new Set<SessionListener>();

  private prepareDrag?:PrepareDrag;
  private prepareResize?:PrepareResize;
  private snapObjects=true;
  private gridPattern:CanvasBackground="none";
  constructor(doc: BoardDocument, camera: Camera,prepareDrag?:PrepareDrag,prepareResize?:PrepareResize) {
    this.state=createHistory(doc);this.camera=camera;this.prepareDrag=prepareDrag;this.prepareResize=prepareResize;
  }
  /** Isolated edit preview with the same direct visibility and temporary protections. */
  // Local capability, never serialized or copied into a board.
  programmingEnabled=true;
  forkForPlan(){
    const fork=new EditorSession(this.doc,this.camera);
    fork.deleteConnectedLines=this.deleteConnectedLines;
    fork.programmingEnabled=this.programmingEnabled;fork.groupScope=this.groupScope;
    fork.temporaryLocks=new Set(this.temporaryLocks);
    fork.visibility.set(this.doc,[...this.hiddenIds].filter(id=>this.isDirectlyHidden(id)),false);
    return fork;
  }
  get doc(): BoardDocument { return this.history.doc; }
  get selection(): Id | undefined { return this.picked.at(-1); }
  get selectedIds(): readonly Id[] { return this.picked; }
  get dirty(): boolean { return this.savedRevision !== this.history.revision; }
  get generation(): symbol { return this.sessionId; }
  private pendingDrop?:Promise<void>;
  get finishingDrop(){return this.pendingDrop;}
  get busy(): boolean { return this.pointers.size > 0||!!this.pendingDrop; }
  get navigating():boolean{return this.gesture?.kind==="pinch"||this.gesture?.kind==="pending"&&this.gesture.action==="pan";}
  get draggingObjects():boolean{return this.gesture?.kind==="pending"&&this.gesture.action==="drag";}
  previewsOnFrame(id:number):boolean{
    const g=this.gesture;
    return !!g&&g.kind!=="blocked"&&g.kind!=="pinch"&&g.id===id&&g.moved&&(g.kind==="groupTransform"||g.kind==="pending"&&(g.action==="drag"||g.action==="marquee"));
  }
  repeatsPointerPreview(id:number,screen:Point,snap:boolean,bypass:boolean):boolean{
    const g=this.gesture,point=this.pointers.get(id)?.point;
    return g?.kind==="pending"&&g.id===id&&g.moved&&point?.x===screen.x&&point.y===screen.y&&
      (g.action==="marquee"||g.action==="drag"&&g.bypass===bypass&&g.centersOnly===snap);
  }
  outlineGroup(id:Id){
    const copies=this.gesture?.kind==="pending"&&this.gesture.drag?.copies;
    return copies?copies.outlineGroups?.get(id):this.groupAt(id);
  }
  get draggingCopies():boolean{return this.gesture?.kind==="pending"&&this.gesture.action==="drag"&&this.gesture.copy===true;}
  get dragTranslation():{plan:MovePlan;delta:Point}|undefined{
    const g=this.gesture;
    if(g?.kind==="pending"&&g.drag&&!g.copy&&g.delta&&(g.delta.x||g.delta.y)&&this.preview)return {plan:g.drag.plan,delta:g.delta};
  }
  get resizingObject(){return this.gesture?.kind==="pending"&&this.gesture.action==="resize";}
  get activeResizeHandle(){return this.gesture?.kind==="pending"?this.gesture.resize?.corner:undefined;}
  get alignmentGuides(){
    const g=this.gesture;
    // A copy returned to the original has no preview or separate outline.
    if(g?.kind==="pending"&&g.drag?.copies&&!this.preview)return;
    if(g?.kind==="pending")return g.drag?.alignment?.guides??g.resize?.alignment?.guides;
  }
  /** Describe only relationships still true on the displayed avoidance frame.
   * The original preview remains the input for the next pointer sample and commit. */
  guidesForPreview(shown:MovePreview){
    const raw=this.preview,g=this.gesture;
    if(!raw||g?.kind!=="pending"||!this.alignmentGuides?.length||shown===raw)return this.alignmentGuides;
    if(g.resize?.alignment){
      const item=shown.objects.get(g.resize.id);
      return resizable(item)?g.resize.alignment.displayedGuides(item,id=>{
        const ref=shown.objects.get(id);
        return resizable(ref)?ref:undefined;
      }):[];
    }
    const drag=g.drag;
    if(!drag?.alignment||!shown.objects.size)return [];
    const mover=drag.plan.movers[0],requested=mover&&raw.objects.get(mover.id),visible=mover&&shown.objects.get(mover.id);
    const a=requested&&objectOrigin(requested),b=visible&&objectOrigin(visible);
    if(!a||!b)return [];
    return drag.alignment.displayedGuides(sub(b,a),id=>{
      const moved=shown.objects.get(id);
      if(!moved)return;
      const old=this.doc.objects[id],start=old&&objectOrigin(old),end=objectOrigin(moved);
      if(start&&end)return sub(end,start);
    });
  }
  get alignmentBypassed(){return this.gesture?.kind==="pending"&&this.gesture.bypass===true;}
  get alignmentCentersOnly(){return this.gesture?.kind==="pending"&&this.gesture.centersOnly===true;}
  get rotating(): boolean { return this.gesture?.kind==="rotate"; }
  private frames=new WeakMap<BoardDocument,Map<Id,Box>>();
  // History can rebuild a geometry document on redo, so remember its handles
  // by transition too. Frames never hold documents or enter the save format.
  private frameHistory=new WeakMap<ChangeSet,{before?:Map<Id,Box>;after?:Map<Id,Box>}>();
  get groupTransform(){return this.gesture?.kind==="groupTransform"?this.gesture:undefined;}
  get transformableGroup():Id|undefined{
    const id=this.selectedGroup;
    if(id&&!this.selectionLocked&&!this.topicRanges.size&&groupUnit(this.doc,id).length===this.picked.length)return id;
  }
  groupFrame(group:Id,measure:()=>Rect|undefined):Box|undefined{
    const active=this.groupTransform;
    if(active?.group===group)return active.box;
    const frameInfo=wireframeInfo(this.doc,group);
    if(frameInfo)return frameInfo.box;
    const cached=this.frames.get(this.doc)?.get(group);
    if(cached)return cached;
    const bounds=measure();if(!bounds)return;
    const {min,max}=bounds,width=Math.max(1,max.x-min.x),height=Math.max(1,max.y-min.y);
    const frame={at:{x:(min.x+max.x-width)/2,y:(min.y+max.y-height)/2},width,height,rotation:0};
    this.rememberFrame(group,frame);return frame;
  }
  private rememberFrame(group:Id,box:Box){
    let frames=this.frames.get(this.doc);
    if(!frames)this.frames.set(this.doc,frames=new Map());
    frames.set(group,box);
    const last=this.history.past.at(-1)?.forward;
    if(last){
      const pair=this.frameHistory.get(last);
      if(pair)pair.after=frames;
    }
  }
  get pathTransforming():boolean {return this.gesture?.kind==="pathTransform";}
  get resizingText():boolean {return this.gesture?.kind==="textWidth";}
  get resizingTableAxis(){return this.gesture?.kind==="tableBand"?this.gesture.divider.axis:undefined;}
  get transforming():boolean {return !!this.groupTransform||this.rotating||this.pathTransforming||this.resizingText||Boolean(this.resizingTableAxis);}
  get pathGestureHint():string|undefined{
    const g=this.gesture;
    if(g?.kind!=="pathTransform")return;
    return g.axis?`等比缩放 ${Number((g.scale*100).toFixed(2))}% · Esc 取消`:
      `旋转增量 ${Number((g.angle*180/Math.PI).toFixed(1))}° · Shift 每 15° 吸附 · Esc 取消`;
  }
  get pathGestureBox():Box|undefined{
    const g=this.gesture;
    if(g?.kind!=="pathTransform")return;
    const width=g.box.width*g.scale,height=g.box.height*g.scale;
    return {at:{x:g.frame.center.x-width/2,y:g.frame.center.y-height/2},width,height,rotation:g.frame.rotation+g.angle};
  }
  listen(callback: SessionListener): () => void {
    this.listeners.add(callback); return () => this.listeners.delete(callback);
  }
  private emit(change?: ChangeSet,origin?:ChangeOrigin): void {
    if(change?.locksChanged){this.locksRevision++;this.historyAccess=undefined;}
    for(const listener of this.listeners)listener(change,origin);
  }
  get editingGroup():Id|undefined{return this.groupScope;}
  isInEditingScope(id:Id):boolean{return !this.groupScope||insideGroup(this.doc,id,this.groupScope);}
  get groupPath():Id[]{
    const path:Id[]=[];
    for(let id=this.groupScope;id;id=flowGroupOf(this.doc,id))path.unshift(id);
    return path;
  }
  // A deletion, replay or remote revision can prune one or more ancestors.
  private installState(next:History){
    while(this.groupScope&&!groupUnit(next.doc,this.groupScope).length)
      this.groupScope=flowGroupOf(this.doc,this.groupScope);
    this.state=next;this.outsideCache=undefined;
  }
  get hiddenInEditingScope():boolean{
    if(!this.hiddenIds.size)return false;
    if(!this.groupScope)return true;
    return groupUnit(this.doc,this.groupScope).some(id=>this.isHidden(id));
  }
  groupAt(id?:Id){return id===this.directMember?undefined:selectionGroupOf(this.doc,id,this.groupScope);}
  private groupCache?:{doc:BoardDocument;ids:readonly Id[];scope?:Id;visibility:number;single?:Id;groups:Id[];nodes?:Id[]};
  private groupSelectionInfo(){
    const cache=this.groupCache,ids=this.picked,doc=this.doc,scope=this.groupScope,visibility=this.visibilityRevision;
    if(cache?.doc===doc&&cache.ids===ids&&cache.scope===scope&&cache.visibility===visibility)return cache;
    const selected=new Set<Id>();
    let groupsOnly=!!doc.flowGroups&&ids.length>0;
    if(groupsOnly)for(const id of ids){
      const g=this.groupAt(id);if(!g){groupsOnly=false;break;}
      selected.add(g);
    }
    const groups=groupsOnly?[...selected]:[];
    const single=groups.length===1?groups[0]:undefined;
    const nodes=single?undefined:groupableNodes(doc,ids,scope);
    return this.groupCache={doc,ids,scope,visibility,single,groups,nodes};
  }
  get selectedGroup():Id|undefined{return this.groupSelectionInfo().single;}
  private protectedGroup(group:Id){
    const unit=groupUnit(this.doc,group);
    return this.anyLocked(unit)||this.hiddenIds.size>0&&unit.some(id=>this.isHidden(id));
  }
  get canGroup():boolean{
    if(this.busy||this.selectionLocked||!this.groupSelectionInfo().nodes||
      this.groupScope&&this.protectedGroup(this.groupScope))return false;
    // A root can stand for its tree only for this explicit command. Copying,
    // styling and deleting must continue to use the exact topic selection.
    for(const [id,topics] of this.topicRanges){
      const map=this.doc.objects[id];
      if(map?.kind!=="mindmap"||topics.size!==1||!topics.has(map.rootId))return false;
    }
    return true;
  }
  groupSelection():boolean{
    if(!this.canGroup)return false;
    const nodes=this.groupSelectionInfo().nodes!,id=allocateId("group");
    if(Object.hasOwn(this.doc.flowGroups?.members??{},id)||objectById(this.doc,id)||Object.hasOwn(this.doc.assets,id))return false;
    const members=groupedMembers(this.doc,id,nodes,this.groupScope);
    return this.commitEdit({label:"创建分组",patches:[{op:"setFlowGroups",members}]},this.generation,this.picked);
  }
  private groupsToDissolve(){
    const {groups}=this.groupSelectionInfo();
    return groups.length?groups:this.groupScope?[this.groupScope]:[];
  }
  get canUngroup(){
    if(this.busy||!this.doc.flowGroups||this.topicRanges.size)return false;
    const groups=this.groupsToDissolve();
    return groups.length>0&&groups.every(id=>!this.protectedGroup(id))&&
      (!this.groupScope||!this.protectedGroup(this.groupScope));
  }
  ungroupSelection():boolean{
    if(!this.canUngroup)return false;
    const groups=this.groupsToDissolve(),members=dissolvedMembers(this.doc,groups);
    const ids=groups.flatMap(group=>groupUnit(this.doc,group));
    return this.commitEdit({label:"取消分组",patches:[{op:"setFlowGroups",members}]},this.generation,ids);
  }
  enterGroup(member?:Id):boolean{
    const group=member?this.groupAt(member):this.selectedGroup;
    if(this.busy||!group||member&&!this.isInEditingScope(member))return false;
    const target=member??groupUnit(this.doc,group).find(id=>!this.isHidden(id)&&this.doc.objects[id].kind!=="connector")
      ??groupUnit(this.doc,group).find(id=>!this.isHidden(id));
    if(!target||this.isHidden(target))return false;
    this.groupScope=group;this.directMember=undefined;this.keep([target]);this.emit();return true;
  }
  leaveGroup(level:Id|null=flowGroupOf(this.doc,this.groupScope)??null):boolean{
    const parent=level??undefined;
    if(this.busy||!this.groupScope||parent&&!insideGroup(this.doc,this.groupScope,parent))return false;
    const ids=groupUnit(this.doc,this.groupScope);
    this.groupScope=parent;this.outsideCache=undefined;this.directMember=undefined;this.keep(ids);this.emit();return true;
  }
  private normalizedIds(ids:readonly Id[]){
    const scope=this.groupScope;
    if(scope)ids=ids.filter(id=>insideGroup(this.doc,id,scope));
    if(ids.length===1&&!this.hiddenIds.size&&objectById(this.doc,ids[0])){
      const group=selectionGroupOf(this.doc,ids[0],scope);
      return group?groupUnit(this.doc,group):[ids[0]];
    }
    const visible=this.visibleSelection(ids,scope);
    return (this.doc.flowGroups?visible:[...new Set(visible)]).filter(id=>Boolean(objectById(this.doc,id)));
  }
  private keep(ids:readonly Id[]):boolean {
    const direct=this.directMember;
    if(direct&&(ids.length!==1||ids[0]!==direct||!this.isInEditingScope(direct)||this.isHidden(direct)||!flowGroupOf(this.doc,direct)))
      this.directMember=undefined;
    let unique=this.directMember?[this.directMember]:this.normalizedIds(ids);
    for(const [id,topics] of this.topicRanges){
      const map=this.doc.objects[id];
      if(this.groupAt(id)||!unique.includes(id)||map?.kind!=="mindmap")this.topicRanges.delete(id);
      else{
        for(const topic of topics)if(!Object.hasOwn(map.topics,topic))topics.delete(topic);
        if(!topics.size){this.topicRanges.delete(id);unique=unique.filter(item=>item!==id);}
      }
    }
    if(unique===this.picked||unique.length===this.picked.length && unique.every((id,i)=>id===this.picked[i]))return direct!==this.directMember;
    this.picked=Object.freeze(unique);return true;
  }
  private pick(id?:Id,shift=false):boolean {
    if(id&&!this.isInEditingScope(id))return false;
    if (!shift){
      const hadTopics=this.topicRanges.size>0;if(hadTopics)this.topicRanges=new Map();
      return this.keep(id?[id]:[])||hadTopics;
    }
    if (!id) return false;
    if(!this.picked.includes(id))return this.keep([...this.picked,id]);
    const unit=new Set(expandGroupSelection(this.doc,[id],this.groupScope));
    return this.keep(this.picked.filter(item=>!unit.has(item)));
  }
  select(id?: Id, shift=false): void { if(this.pick(id,shift)){if(this.transforming||this.draggingObjects)this.cancel();else this.emit();} }
  /** Bypass group expansion for this member until selection changes. */
  selectDirect(id:Id):boolean{
    if(this.busy||!objectById(this.doc,id)||!this.isInEditingScope(id)||this.isHidden(id)||!flowGroupOf(this.doc,id))return false;
    this.topicRanges=new Map();this.directMember=id;
    this.picked=Object.freeze([id]);this.groupCache=undefined;this.emit();return true;
  }
  toggleTopic(mapId:Id,topicId:Id,focused?:{mapId:Id;topicId:Id}):void {
    const map=objectById(this.doc,mapId);
    if(this.busy||!this.isInEditingScope(mapId)||this.groupAt(mapId)||map?.kind!=="mindmap"||this.isHidden(mapId)||!Object.hasOwn(map.topics,topicId))return;
    const ranges=new Map(this.topicRanges);
    if(focused&&this.picked.includes(focused.mapId))ranges.set(focused.mapId,new Set([focused.topicId]));
    const topics=new Set(ranges.get(mapId));
    if(topics.has(topicId))topics.delete(topicId);else topics.add(topicId);
    if(topics.size)ranges.set(mapId,topics);else ranges.delete(mapId);
    this.topicRanges=ranges;
    this.keep(topics.size?[...this.picked,mapId]:this.picked.filter(id=>id!==mapId));
    this.emit();
  }
  selectObjects(ids:readonly Id[]):void {
    const reset=this.topicRanges.size>0||!!this.directMember;
    if(this.topicRanges.size)this.topicRanges=new Map();
    this.directMember=undefined;this.groupCache=undefined;
    if(this.keep(ids)||reset){if(this.transforming||this.draggingObjects)this.cancel();else this.emit();}
  }
  selectAll():void {this.selectObjects(this.groupScope?groupUnit(this.doc,this.groupScope):this.doc.order);}
  /** Restore a local navigation bookmark without replaying a sequence of selection events. */
  selectionBookmark(){
    const {generation,doc,editingGroup,visibilityRevision,lockRevision,readOnly}=this;
    const ids=this.picked,direct=this.directMember,topics=this.topicRanges;
    return ()=>{
      if(this.busy||this.generation!==generation||this.doc!==doc||this.groupScope!==editingGroup||
        this.visibilityRevision!==visibilityRevision||this.lockRevision!==lockRevision||this.readOnly!==readOnly)return false;
      this.directMember=direct;this.groupCache=undefined;
      this.topicRanges=new Map([...topics].map(([id,range])=>[id,new Set(range)]));
      this.keep(ids);this.emit();return true;
    };
  }
  setTool(tool: Tool): void { this.cancel(); this.tool = tool; this.emit(); }
  setCamera(camera: Camera): void {
    if(camera.zoom===this.camera.zoom&&camera.offset.x===this.camera.offset.x&&camera.offset.y===this.camera.offset.y)return;
    this.camera=camera;
    if(this.transforming||this.draggingObjects)this.cancel();else this.emit();
  }
  zoomAt(screen: Point, factor: number): void { this.setCamera(zoomAt(this.camera, screen, this.camera.zoom * factor)); }
  pan(delta: Point): void { this.setCamera(panBy(this.camera, delta)); }
  wheel(screen: Point, delta: Point, zoom: boolean): void {
    if (this.busy) return;
    if (zoom) {
      if (delta.y) this.zoomAt(screen, wheelZoomFactor(delta.y));
    }
    else this.pan({ x:-delta.x, y:-delta.y });
  }
  open(doc: BoardDocument, saved: boolean): void {
    this.switchBoard(createHistory(doc),saved);
  }
  openValidated(doc:ValidatedDocument,saved:boolean):void{
    this.switchBoard(createValidatedHistory(doc),saved);
  }
  integrate(doc:ValidatedDocument,replay:ReplayChange,stageAssets:()=>void):void{
    if(this.busy||this.preview)throw new Error("请先完成当前操作。");
    const result=integrateDocument(this.state,doc,replay);
    if(result.state===this.state)return;
    stageAssets();
    this.installState(result.state);
    for(const id of result.changeSet.removed)if(this.temporaryLocks.delete(id))this.locksRevision++;
    this.keep(this.picked);
    this.emit(result.changeSet,"remote");
  }
  private switchBoard(state:History,saved:boolean):void{
    this.resetPointers();
    this.viewing=false;
    this.prepareInteraction=undefined;
    this.state=state;this.groupScope=undefined;this.outsideCache=undefined;this.visibility.clear();this.temporaryLocks.clear();this.lockCache=undefined;this.groupCache=undefined;this.locksRevision++;this.historyAccess=undefined;
    this.savedRevision = saved ? 0 : -1;
    this.sessionId = Symbol("board session");
    this.keep([]);
    this.emit();
  }
  markSaved(generation: symbol, revision: number): void {
    if (generation !== this.sessionId || revision > this.history.revision || revision <= this.savedRevision) return;
    this.savedRevision = revision;
    this.emit();
  }
  undo(): void {
    this.cancel();
    if(!this.canUndo)return;
    const frames=this.frameHistory.get(this.history.past.at(-1)!.forward)?.before;
    const r=undo(this.history);
    if(frames)this.frames.set(r.state.doc,frames);
    if(r.state===this.history)return;
    this.installState(r.state);this.keep(this.picked);this.emit(r.changeSet,"undo");
  }
  redo(): void {
    this.cancel();
    if(!this.canRedo)return;
    const frames=this.frameHistory.get(this.history.future.at(-1)!.forward)?.after;
    const r=redo(this.history);
    if(frames)this.frames.set(r.state.doc,frames);
    if(r.state===this.history)return;
    this.installState(r.state);this.keep(this.picked);this.emit(r.changeSet,"redo");
  }
  private accepts(result:HistoryResult,report:boolean):boolean{
    if(this.readOnly)return false;
    if(!this.preservesScope(result.state.doc,result.changeSet)){
      if(report)this.onOutsideEdit?.();
      return false;
    }
    if(!preservesLayerLocks(this.doc,result.state.doc,result.changeSet,this.locked)){
      if(report)this.onLockedEdit?.();
      return false;
    }
    if(preservesLayerLocks(this.doc,result.state.doc,result.changeSet,this.hiddenIds))return true;
    if(report)this.onHiddenEdit?.();
    return false;
  }
  private evaluate(transaction:Transaction){
    const result=dispatch(this.history,transaction,this.programmingEnabled);
    if(result.state===this.history||!this.doc.flowGroups)return result;
    const extra=wireframeMembershipPatches(this.doc,result.state.doc,result.changeSet,this.hiddenIds,
      id=>!this.isLocked(id)&&!this.isHidden(id)&&this.isInEditingScope(id));
    // Rebuild only a membership-changing edit, keeping a single undo frame.
    return extra.length?dispatch(this.history,{...transaction,patches:[...transaction.patches,...extra]},this.programmingEnabled):result;
  }
  private proposal(transaction:Transaction,report=false){
    try{
      const result=this.evaluate(transaction);
      if(result.state!==this.state&&this.accepts(result,report))return result;
    }catch(error){
      // An invalid final overlap or numeric transform must not publish partial history.
      if(!(error instanceof Error && error.name==="DocumentValidationError"))throw error;
      if(report&&error.message.startsWith("taskLinks: "))this.onTaskLinkError?.(error.message.slice(11));
    }
  }
  permitsEdit(transaction:Transaction):boolean{return !this.readOnly&&!this.busy&&(!this.groupScope&&!this.locked.size&&!this.hiddenIds.size||Boolean(this.proposal(transaction)));}
  private rotationRoutes(objects:ReadonlyMap<Id,BoardObject|undefined>){
    return rotatedFlowLinks(this.doc,objects,id=>!this.isLocked(id)&&!this.isHidden(id)&&this.isInEditingScope(id));
  }
  private rotationPreview(raw?:MovePreview):MovePreview|undefined{
    if(!raw)return;
    const routes=this.rotationRoutes(raw.objects);
    if(!routes.length)return raw;
    const objects=new Map(raw.objects);
    for(const line of routes)objects.set(line.id,line);
    return {...raw,objects};
  }
  private apply(transaction:Transaction,translation?:Point):ChangeSet|undefined{
    if(this.readOnly)return;
    if(this.prepareAvoidance){
      const planned=this.prepareAvoidance(transaction);
      if(!planned)return;
      // A constrained drag can end short of the requested translation.
      if(planned!==transaction)translation=undefined;
      transaction=planned;
    }
    // Resolve from the final geometry, including numeric property edits and avoidance.
    if(transaction.patches.some(p=>p.op==="putObject"&&rotatedFlowNode(this.doc,p.value))){
      const objects=new Map<Id,BoardObject|undefined>();
      for(const patch of transaction.patches){
        if(patch.op==="putObject")objects.set(patch.value.id,patch.value);
        if(patch.op==="removeObject")objects.set(patch.id,undefined);
      }
      const routes=this.rotationRoutes(objects);
      if(routes.length)transaction={...transaction,patches:[...transaction.patches,
        ...routes.map(value=>({op:"putObject" as const,value,automaticRoute:true as const}))]};
    }
    const result=this.proposal(transaction,true);if(!result)return;
    if(result.lostBindings&&this.confirmLostBindings&&!this.confirmLostBindings(result.lostBindings))return;
    const before=this.frames.get(this.doc),next=result.state.doc;
    let after:Map<Id,Box>|undefined;
    if(before&&next.objects===this.doc.objects&&!result.changeSet.groupsChanged)after=before;
    else if(before&&translation){
      const group=this.transformableGroup,frame=group&&before.get(group);
      if(group&&frame){
        const delta=gridPoint(translation);
        after=new Map([[group,{...frame,at:{x:frame.at.x+delta.x,y:frame.at.y+delta.y}}]]);
      }
    }
    if(after)this.frames.set(next,after);
    if(before||this.groupTransform)this.frameHistory.set(result.changeSet,{before,after});
    if(this.groupScope&&result.changeSet.added.length)this.insertionScopes.set(result.changeSet,this.groupScope);
    this.installState(result.state);return result.changeSet;
  }
  /** Installed only for explicitly enabled, board-local change rules. Never called on history replay. */
  prepareInteraction?:(transaction:Transaction)=>Transaction|undefined;
  /** Local workspace edits only. History, remote revisions and explicit tool
   * batches must reproduce their original coordinates. */
  prepareAvoidance?:(transaction:Transaction,mode?:"check")=>Transaction|undefined;
  prepareDrop?:(raw:MovePreview)=>Promise<{result:HistoryResult;install?:()=>void}|undefined>|"blocked"|undefined;
  commitPreparedMoves(base:History,{result,install}:{result:HistoryResult;install?:()=>void}){
    if(this.busy||this.state!==base||!this.accepts(result,true))return false;
    this.installState(result.state);
    install?.();
    this.emit(result.changeSet);
    return true;
  }
  commitEdit(transaction:Transaction, generation: symbol, selected?: readonly Id[],placement?:History,series?:{start:History;head:History}):boolean {
    if(this.readOnly||this.busy||this.generation!==generation||series&&series.head!==this.state)return false;
    if(this.prepareInteraction&&!series){
      const planned=this.prepareInteraction(transaction);if(!planned)return false;
      transaction=planned;
    }
    const previous=this.state;
    const r=this.apply(transaction);
    if(!r)return false;
    const patch=transaction.patches[0];
    if(previous===placement&&transaction.patches.length===1&&patch.op==="putObject")this.state=completeInsertion(previous,this.state,patch.value.id);
    if(series){
      if(previous!==series.start)this.state=groupEdits(series.start,this.state,transaction.label);
      series.head=this.state;
    }
    this.keep(selected??this.picked);this.emit(r,series?"series":undefined);return true;
  }
  /** Confirm a fully planned preview without running its automatic rules twice. */
  prepareConfirmation(transaction:Transaction){
    const base=this.state,generation=this.generation,locks=this.lockRevision,visibility=this.visibilityRevision,rule=this.prepareInteraction,scope=this.groupScope;
    const result=this.evaluate(transaction);
    if(!this.accepts(result,false))throw new Error("受保护的目标不能修改");
    let used=false;
    return {change:result.changeSet,after:result.state.doc,losses:result.lostBindings,commit:()=>{
      if(used||this.busy||this.state!==base||scope!==this.groupScope||this.generation!==generation||this.lockRevision!==locks||
        this.visibilityRevision!==visibility||this.prepareInteraction!==rule||!this.accepts(result,true))
        throw new Error("画板或授权已变化，请重新预演");
      used=true;
      if(result.state===base)return;
      this.installState(result.state);
      this.keep(this.picked);this.emit(result.changeSet);
    }};
  }
  /** Stage the validated result once. Publish resource bytes before notifying document observers. */
  commitBatchEdit(transaction:Transaction,generation:symbol,stageAssets:()=>void):"unchanged"|"conflict"|"committed" {
    if(this.readOnly)return "conflict";
    const previous=this.state;
    if(this.prepareInteraction){
      if(this.busy||this.generation!==generation)return "conflict";
      const planned=this.prepareInteraction(transaction);if(!planned)return "conflict";
      transaction=planned;
    }
    const result=this.evaluate(transaction);
    if(result.state===previous)return "unchanged";
    if(this.busy||this.generation!==generation||!this.accepts(result,true))return "conflict";
    const locks=this.lockRevision,visibility=this.visibilityRevision,scope=this.groupScope;
    stageAssets();
    if(this.busy||this.generation!==generation||this.state!==previous||this.groupScope!==scope)return "conflict";
    if((this.lockRevision!==locks||this.visibilityRevision!==visibility)&&!this.accepts(result,true))return "conflict";
    this.installState(result.state);
    this.keep(this.picked);
    this.emit(result.changeSet,"batch");
    return "committed";
  }
  moveSelection(delta:Point,gesture?:NudgeGesture):boolean {
    const prior=gesture?.series;
    if(gesture)gesture.series=undefined;
    if(this.busy||!this.picked.length||this.selectionLocked)return false;
    const previous=this.state,label="微移对象";
    const r=this.apply({label,patches:movePatches(moveObjects(planBoardMove(this.doc,this.picked,this.hiddenIds),delta))},delta);
    if(!r)return false;
    if(gesture){
      const start=prior?.head===previous&&prior.ids===this.picked&&prior.scope===this.groupScope&&
        prior.locks===this.lockRevision&&prior.visibility===this.visibilityRevision&&
        prior.delta.x===delta.x&&prior.delta.y===delta.y?prior.start:previous;
      if(start!==previous){
        this.state=groupEdits(start,this.state,label);
        // A rotated group's handles belong to the entire move, not its final step.
        const before=this.frames.get(start.doc),after=this.frames.get(this.doc);
        if((before||after)&&this.doc!==start.doc)this.frameHistory.set(this.state.past.at(-1)!.forward,{before,after});
      }
      gesture.series={start,head:this.state,ids:this.picked,delta,scope:this.groupScope,locks:this.lockRevision,visibility:this.visibilityRevision};
    }
    this.emit(r);
    return true;
  }
  transformSelection(values:ShapeTransform&ImageTransform):boolean {
    if(this.busy||this.picked.length!==1||!this.selection||!Number.isFinite(values.x)||!Number.isFinite(values.y))return false;
    const item=objectById(this.doc,this.selection);
    if(!item||item.kind!=="image"&&(values.imageRotation!==undefined||values.imageNaturalRatio))return false;
    if(values.shapeStyle&&item.kind!=="shape")return false;
    if(item.kind==="shape"||item.kind==="image"){
      const changed=item.kind==="image"?planImageTransform(this.doc,item,values):planShapeTransform(this.doc,item,values,this.hiddenIds);
      return Boolean(changed?.size&&this.commitEdit({label:"修改对象变换",patches:movePatches(changed)},this.generation));
    }
    if(item.kind==="path"){
      const next=transformPath(item,0,1,undefined,{x:values.x,y:values.y});
      return Boolean(next&&next!==item&&this.commitEdit({label:"变换整条路径",patches:[{op:"putObject",value:next}]},this.generation));
    }
    if(item.kind==="mindmap"){
      const changed=planMapOrigin(item,values.x,values.y);
      return Boolean(changed?.size&&this.commitEdit({label:"修改整张脑图位置",patches:movePatches(changed)},this.generation));
    }
    if(item.kind==="ink"){
      const next=transformCompletedInk(item,item,0,1,{x:values.x,y:values.y});
      return Boolean(next&&next!==item&&this.commitEdit({label:"变换笔迹",patches:[{op:"putObject",value:next}]},this.generation));
    }
    const origin=objectOrigin(item);
    if(!origin)return false;
    const delta={x:values.x-origin.x,y:values.y-origin.y};
    if(!delta.x&&!delta.y)return false;
    const moved=moveObjects(planBoardMove(this.doc,this.picked,this.hiddenIds),delta);
    const r=this.apply({label:"修改对象变换",patches:movePatches(moved)});
    if(r)this.emit(r);
    return Boolean(r);
  }
  toggleRootFold(id: Id): boolean {
    if (this.busy) return false;
    const item = objectById(this.doc,id);
    if (item?.kind !== "mindmap") return false;
    const root = item.topics[item.rootId];
    const r = this.apply({ label:"展开或折叠脑图", patches:[{ op:"putObject", value:{
      ...item, topics:{ ...item.topics, [root.id]:{ ...root, collapsed:!root.collapsed } },
    } }] });
    if(r)this.emit(r);
    return Boolean(r);
  }
  private beginHandle(id:number,screen:Point,hit:Id|undefined,options:Handle,useHand:boolean,paintedPath?:Box){
    if("groupBox" in options&&options.groupBox&&!useHand){
      const group=this.transformableGroup;
      const frame=wireframeInfo(this.doc,group);
      if(!group||hit!==group||options.id!==group||"corner" in options&&isResizeSide(options.corner)&&!frame){
        this.gesture={kind:"blocked"};return true;
      }
      const gesture=new GroupTransform(id,group,this.doc,this.picked,frame?.box??options.groupBox,this.camera,screen,"corner" in options?options.corner:undefined,frame);
      if(this.anyLocked(gesture.related)||gesture.related.some(key=>this.isHidden(key))){
        this.gesture={kind:"blocked"};this.onLockedEdit?.();return true;
      }
      this.gesture=gesture;this.emit();return true;
    }
    const box=!useHand&&!this.isLocked(options.id)&&this.picked.length===1&&this.selection===options.id?objectById(this.doc,options.id):undefined;
    if("range" in options){
      const raw=hit?objectById(this.doc,hit):undefined;
      const item=isChart(raw)?chartFor(this,raw):undefined;
      const task=item?.tasks[options.range.index];
      if(!useHand&&hit===options.id&&item&&task&&canEditChart(this,item,task.id)&&options.range.step>0){
        this.keep([hit]);this.gesture={kind:"gantt",id,item,range:options.range,start:screen,moved:false};
        this.emit();return true;
      }
      this.gesture={kind:"blocked"};return true;
    }
    return this.beginResize(id,screen,hit,options,useHand,box,paintedPath);
  }
  private beginResize(id:number,screen:Point,hit:Id|undefined,options:BoxHandle,useHand:boolean,box:BoardObject|undefined,paintedPath?:Box){
    if("divider" in options){
      if(!useHand&&hit===options.id&&!this.groupAt(hit)&&this.selectedIds.length<=1&&!this.isLocked(hit)&&!this.isHidden(hit)){
        const item=objectById(this.doc,hit);
        if(item?.kind==="table"){
          this.keep([hit]);this.gesture={kind:"tableBand",id,item,divider:options.divider,start:screen,moved:false};
          this.emit();return true;
        }
      }
    }else if("textEdge" in options){
      if(box?.kind==="text"){
        this.gesture={kind:"textWidth",id,item:box,edge:options.textEdge,start:screen,moved:false};
        this.emit();return true;
      }
    }else if("corner" in options&&isResizeSide(options.corner)&&
      (box?.kind==="path"||box?.kind==="text"&&(options.corner==="n"||options.corner==="s"))){
      this.gesture={kind:"pending",id,start:screen,target:box.id,action:"resize",shift:false,tapSelect:false,moved:false,resize:{...options,item:box}};
      return true;
    }else if(box?.kind==="path"){
      const frame=pathFrame(box),outline=pathHandleBox(frame,this.camera),grab=paintedPath??outline;
      // Measure the gesture on the handle the user saw, and apply only its delta to the committed contour.
      const pivot=worldToScreen(paintedPath?localToWorld({x:grab.width/2,y:grab.height/2},grab):frame.center,this.camera);
      const axis="corner" in options?sub(worldToScreen(cornerPoint(grab,options.corner),this.camera),pivot):undefined;
      this.gesture={kind:"pathTransform",id,item:box,frame,box:outline,pivot,start:screen,axis,moved:false,rawAngle:0,angle:0,scale:1};
      this.emit();return true;
    }else if(resizable(box)){
      if("rotate" in options&&rotatable(box)){
        const pivot=worldToScreen(localToWorld({x:box.width/2,y:box.height/2},box),this.camera);
        this.gesture={kind:"rotate",id,item:box,pivot,start:screen,rawAngle:box.rotation,moved:false};
        this.emit();return true;
      }
      if("corner" in options){
        this.gesture={kind:"pending",id,start:screen,target:options.id,action:"resize",shift:false,tapSelect:false,moved:false,resize:{...options,item:box}};
        return true;
      }
    }
    return false;
  }
  private beginSelection(id:number,screen:Point,hit:Id|undefined,type:string,shift:boolean,useHand:boolean,copy:boolean){
    const target = !useHand && hit && !this.isHidden(hit) && objectById(this.doc,hit) ? hit : undefined;
    const isTouch = type === "touch";
    shift=shift&&!isTouch;
    const selected = target ? this.picked.includes(target) : false;
    let action: "pan"|"drag"|"tap"|"marquee" = useHand || (isTouch && (!target || !selected)) ? "pan" : target ? "drag" : isTouch ? "tap" : "marquee";
    const rawIds=target&&action==="drag"?(selected?this.picked:shift?[...this.picked,target]:[target]):undefined;
    const direct=target&&target===this.directMember&&!shift;
    const dragIds=rawIds?(direct?rawIds:this.visibleSelection(rawIds,this.groupScope)):undefined;
    if(dragIds&&!copy&&this.anyLocked(dragIds)){
      action=isTouch?"pan":target&&!selected&&this.savedLock(target)?"marquee":"tap";
    }
    this.gesture = { kind:"pending", id, start:screen, target, action, shift, tapSelect:isTouch && !useHand, moved:false,dragIds,copy };
  }
  down(id: number, type: string, screen: Point, hit: Id | undefined, hand: boolean, shift=false, intent?:Handle|"copy"|"multi",paintedPath?:Box): void {
    if(this.pendingDrop)return;
    if(hit&&!this.isInEditingScope(hit))hit=undefined;
    if (this.pointers.has(id)||type==="touch"&&this.gesture?.kind==="pinch") return;
    this.pointers.set(id, { point:screen, type });
    if (this.pointers.size > 1) {
      this.clearPreview();
      const touch = [...this.pointers].filter(([,p]) => p.type === "touch");
      if (this.gesture?.kind !== "blocked" && this.pointers.size === 2 && touch.length === 2) {
        this.gesture = {kind:"pinch",ids:[touch[0][0],touch[1][0]]};
      } else this.gesture = { kind:"blocked" };
      this.emit();
      return;
    }
    const useHand = this.readOnly || hand || this.tool === "hand";
    if(intent==="multi"&&!useHand){
      const target=hit&&!this.isHidden(hit)&&objectById(this.doc,hit)?hit:undefined;
      this.gesture={kind:"pending",id,start:screen,target,action:target?"tap":"marquee",shift:true,tapSelect:false,moved:false};
      return;
    }
    const copy=intent==="copy",options=copy||intent==="multi"?undefined:intent;
    if(options&&this.beginHandle(id,screen,hit,options,useHand,paintedPath))return;
    this.beginSelection(id,screen,hit,type,shift,useHand,copy);
  }
  setRotationSnap(snap:boolean):void {
    const g=this.gesture;
    if(g?.kind==="rotate"||g?.kind==="pathTransform"&&!g.axis||g?.kind==="groupTransform"&&(!g.scaling||g.resize)){
      const pointer=this.pointers.get(g.id);
      if(pointer)this.move(g.id,pointer.point,snap);
    }
  }
  get activeGrid(){return canvasGrid(this.gridPattern,this.camera.zoom);}
  get gestureGrid(){
    const g=this.gesture;
    if(g?.kind!=="pending")return;
    if(g.resize&&(g.resize.lockRatio||!resizable(g.resize.item)||g.resize.item.rotation!==0))return;
    return this.activeGrid;
  }
  setSnapping(objects:boolean,pattern:CanvasBackground):void{
    if(objects===this.snapObjects&&pattern===this.gridPattern)return;
    this.snapObjects=objects;this.gridPattern=pattern;
    const bypass=this.alignmentBypassed;
    // A background change can arrive from another window with the pointer still.
    if(this.gesture?.kind==="pending")this.gesture.bypass=undefined;
    this.refreshMoveSnap(this.alignmentCentersOnly,bypass);
  }
  setMoveBypass(bypass:boolean):void{
    this.refreshMoveSnap(this.alignmentCentersOnly,bypass);
  }
  setMoveCenterSnap(centersOnly:boolean):void{
    this.refreshMoveSnap(centersOnly,this.alignmentBypassed);
  }
  private refreshMoveSnap(centersOnly:boolean,bypass:boolean):void{
    const g=this.gesture;
    if(g?.kind!=="pending"||g.action!=="drag"&&g.action!=="resize"||!g.moved)return;
    const held=this.pointers.get(g.id);if(held)this.move(g.id,held.point,centersOnly,bypass);
  }
  private previewItem(item:BoardObject,next:BoardObject|undefined){
    this.preview=next&&next!==item?{ids:[item.id],objects:new Map([[item.id,next]])}:undefined;
    this.emit();
  }
  private moveGantt(g:Extract<Gesture,{kind:"gantt"}>,screen:Point,threshold:number){
    const travel=(screen.x-g.start.x)*Math.cos(g.item.rotation)+(screen.y-g.start.y)*Math.sin(g.item.rotation);
    if(!g.moved&&Math.abs(travel)<threshold)return;
    g.moved=true;
    // New intervals include the release cell. Moving a bar snaps relative to the grab point.
    const delta=travel/(this.camera.zoom*g.range.step);
    const days=g.range.mode==="draw"?Math.floor(g.range.fraction+delta):Math.round(delta);
    if(days===g.days)return;
    g.days=days;
    const next=previewSchedule(g.item,g.range,days);
    this.previewItem(g.item,next);
  }
  private resizeBand(g:Extract<Gesture,{kind:"tableBand"}>,screen:Point,threshold:number){
    const dx=screen.x-g.start.x,dy=screen.y-g.start.y,c=Math.cos(g.item.rotation),s=Math.sin(g.item.rotation);
    const travel=g.divider.axis==="row"?dy*c-dx*s:dx*c+dy*s;
    if(!g.moved&&Math.abs(travel)<threshold)return;
    g.moved=true;
    const next=resizeTableBand(g.item,g.divider,travel/this.camera.zoom);
    const shown=this.preview?.objects.get(g.item.id)??g.item;
    if(shown.kind==="table"&&shown.width===next.width&&shown.height===next.height)return;
    this.previewItem(g.item,next);
  }
  private resizeText(g:Extract<Gesture,{kind:"textWidth"}>,screen:Point,samePoint:boolean,threshold:number){
    if(g.moved&&samePoint)return;
    const travel=textWidthTravel(g.item,g.start,screen);
    if(!g.moved&&Math.abs(travel)<threshold)return;
    g.moved=true;
    const next=resizeTextWidth(g.item,g.edge,travel/this.camera.zoom);
    const shown=this.preview?.objects.get(g.item.id)??g.item;
    if(shown.kind==="text"&&shown.width===next.width)return;
    this.previewItem(g.item,next);
  }
  private movePath(g:Extract<Gesture,{kind:"pathTransform"}>,screen:Point,snap:boolean){
    let angle=0,scale=1;
    if(g.axis){
      const {x,y}=g.axis,delta=sub(screen,g.start);
      scale=1+(delta.x*x+delta.y*y)/(x*x+y*y);
    }else{
      const raw=dragRotation(0,g.pivot,g.start,screen,g.rawAngle);
      if(raw!==undefined)g.rawAngle=raw;
      angle=raw===undefined?NaN:constrainRotation(raw,0,snap);
    }
    const candidate=transformPath(g.item,angle,scale,g.frame);
    this.preview=candidate&&candidate!==g.item?{ids:[g.item.id],objects:new Map([[g.item.id,candidate]])}:undefined;
    g.angle=candidate?angle:0;g.scale=candidate?scale:1;
    this.emit();
  }
  private rotateItem(g:Extract<Gesture,{kind:"rotate"}>,screen:Point,snap:boolean){
    g.rawAngle=dragRotation(g.item.rotation,g.pivot,g.start,screen,g.rawAngle)??g.rawAngle;
    const rotation=constrainRotation(g.rawAngle,g.item.rotation,snap);
    const previous=this.preview?.objects.get(g.item.id);
    if(rotation===(resizable(previous)?previous.rotation:g.item.rotation))return;
    g.preview=rotation===g.item.rotation?undefined:{ids:[g.item.id],objects:new Map([[g.item.id,{...g.item,rotation}]])};
    this.preview=this.rotationPreview(g.preview);
    this.emit();
  }
  private resizeItem(g:Pending,resize:NonNullable<Pending["resize"]>,screen:Point,bypass:boolean){
    const {id,item,corner,lockRatio}=resize;
    const raw=sub(screenToWorld(screen,this.camera),screenToWorld(g.start,this.camera));
    g.bypass=bypass;
    const grid=bypass?undefined:this.gestureGrid,skip=bypass||!this.snapObjects;
    const delta=grid&&resizable(item)?gridResizeDelta(item,corner,raw,grid):raw;
    if(!skip&&!lockRatio&&resizable(item)&&item.rotation===0)resize.alignment??=this.prepareResize?.(id,this.camera);
    const next=resize.alignment&&resizable(item)?resize.alignment.resolve(item,corner,delta,skip,grid,this.groupScope):resizeObject(item,corner,delta,lockRatio);
    this.previewItem(item,next);
  }
  private movePending(g:Pending,old:Active,screen:Point,snap:boolean,bypass:boolean,threshold:number){
    const distance = pointDistance(g.start, screen);
    if (g.action === "pan") {
      if (old.type === "touch" && !g.moved && distance < 8) return;
      const delta = sub(screen, g.moved ? old.point : g.start);
      if (delta.x || delta.y) { g.moved = true; this.pan(delta); }
      return;
    }
    if (!g.moved && distance < threshold) return;
    g.moved=true;
    if(g.action==="resize"&&g.resize)return this.resizeItem(g,g.resize,screen,bypass);
    if(g.action==="marquee"){
      // Freeze the preference for this gesture, but follow every reversal past the start.
      const mode=g.marqueeMode??=this.marqueeMode();
      const rule=mode==="direction"?(screen.x<g.start.x?"intersect":"contain"):mode;
      this.marquee={...rectBetween(g.start,screen),rule,directional:mode==="direction"};
      this.emit();return;
    }
    if(g.action==="drag")this.dragSelection(g,screen,snap,bypass);
  }
  private dragSelection(g:Pending,screen:Point,snap:boolean,bypass:boolean){
    if(!g.dragIds)return;
    if(!g.drag){
      const prepared=this.prepareDrag?.(g.dragIds,this.camera,Boolean(g.copy));
      if(g.copy&&!prepared?.copies){g.action="tap";this.emit();return;}
      g.drag=prepared??{plan:planBoardMove(this.doc,g.dragIds,this.hiddenIds)};
    }
    const {plan,alignment,copies}=g.drag;
    if(!plan.movers.length&&!plan.connectors.length)return;
    const raw=sub(screenToWorld(screen,this.camera),screenToWorld(g.start,this.camera));
    const priorGuides=alignment?.guides,modified=g.bypass!==bypass||g.centersOnly!==snap;
    g.bypass=bypass;g.centersOnly=snap;
    const grid=bypass?undefined:this.activeGrid;
    let travel=raw;
    if(grid&&(raw.x||raw.y)){
      const origin=g.gridOrigin??=moveGridOrigin(plan);
      if(origin)travel=sub(gridTarget({x:origin.x+raw.x,y:origin.y+raw.y},grid),origin);
    }
    const delta=gridPoint(alignment?.resolve(travel,bypass||!this.snapObjects,snap,grid,this.groupScope)??travel);
    if(!modified&&g.delta?.x===delta.x&&g.delta.y===delta.y&&priorGuides===alignment?.guides)return;
    g.delta=delta;
    // A cached drag only needs the displacement. Materialize the immutable
    // snapshot on demand for geometry consumers or once at commit.
    if(!copies&&!this.locked.size&&!plan.connectors.length&&plan.movers.length>=120){
      let moved:ReturnType<typeof moveObjects>|undefined;
      this.preview={ids:g.dragIds,get objects(){return moved??=moveObjects(plan,delta);}};
      this.emit();return;
    }
    const objects=moveObjects(plan,delta);
    if(copies){
      // Fully bound connectors without bends follow their copied endpoints and
      // have no move patch of their own, but must still be drawn and inserted.
      this.preview=objects.size?{ids:copies.ids,objects:new Map(copies.ids.map(id=>[id,objects.get(id)??copies.objects.get(id)!]))}:undefined;
      this.emit();return;
    }
    if(this.anyLocked(objects.keys())){
      g.drag=undefined;g.action="tap";this.clearPreview();this.onLockedEdit?.();this.emit();return;
    }
    this.preview={ids:g.dragIds,objects};
    this.emit();
  }
  move(id: number, screen: Point, snap=false,bypass=false): void {
    const old = this.pointers.get(id);
    if (!old) return;
    if(this.repeatsPointerPreview(id,screen,snap,bypass))return;
    const samePoint=old.point.x===screen.x&&old.point.y===screen.y;
    if(!samePoint)this.pointers.set(id,{ ...old,point:screen });
    const g = this.gesture;
    if (!g || g.kind === "blocked") return;
    if (g.kind === "pinch") {
      const other=this.pointers.get(g.ids[0]===id?g.ids[1]:g.ids[0]);
      if(!other||samePoint)return;
      const {previous,next,scale}=pinchDelta(old.point,screen,other.point);
      this.setCamera(moveZoomAnchor(this.camera,previous,next,scale));
      return;
    }
    if(g.id!==id)return;
    const threshold=old.type==="touch"?8:3;
    switch(g.kind){
      case "pending":return this.movePending(g,old,screen,snap,bypass,threshold);
      case "gantt":return this.moveGantt(g,screen,threshold);
      case "tableBand":return this.resizeBand(g,screen,threshold);
      case "textWidth":return this.resizeText(g,screen,samePoint,threshold);
    }
    if(!g.moved&&pointDistance(g.start,screen)<threshold)return;
    g.moved=true;
    if(g.kind==="groupTransform"){
      if(g.update(screen,snap)){this.preview=g.scaling?g.preview:this.rotationPreview(g.preview);this.emit();}
    }else if(g.kind==="pathTransform")this.movePath(g,screen,snap);
    else this.rotateItem(g,screen,snap);
  }
  marqueeSelection(hit:MarqueeHit):MarqueeSelection|undefined{
    const area=this.marquee,g=this.gesture;
    if(!area||g?.kind!=="pending"||g.action!=="marquee")return;
    const cached=this.marqueeCache;
    if(cached?.area===area&&cached.camera===this.camera&&cached.picked===this.picked&&cached.ranges===this.topicRanges&&cached.hit===hit)return cached.result;
    const found=new Map<Id,Set<Id>>();
    let matches=hit(rectBetween(screenToWorld(area.min,this.camera),screenToWorld(area.max,this.camera)),found,area.rule);
    if(this.groupScope){
      matches=matches.filter(id=>insideGroup(this.doc,id,this.groupScope!));
      for(const id of found.keys())if(!insideGroup(this.doc,id,this.groupScope))found.delete(id);
    }
    // A background locked in the file should not trap a marquee. Direct clicks,
    // Shift-click and Select All still allow unlocking and copying it.
    const scope=this.groupScope;
    if(this.doc.layerLocks){
      const blocked=new Map<Id,boolean>();
      matches=matches.filter(id=>{
        const group=selectionGroupOf(this.doc,id,scope);
        if(group&&!blocked.has(group))blocked.set(group,groupUnit(this.doc,group).some(key=>this.savedLock(key)));
        if(!(group?blocked.get(group):this.savedLock(id)))return true;
        found.delete(id);return false;
      });
    }
    const requested=g.shift?[...this.picked,...matches]:matches;
    const ids=this.normalizedIds(requested);
    const topics=g.shift?new Map(this.topicRanges):found;
    if(g.shift&&(topics.size||found.size)){
      const selected=new Set(this.picked);
      for(const id of matches){
        const range=found.get(id);
        // A whole-map hit supersedes an earlier partial selection on this map.
        if(!range){topics.delete(id);continue;}
        const previous=topics.get(id);
        if(previous)topics.set(id,new Set([...previous,...range]));
        else if(!selected.has(id))topics.set(id,range);
      }
    }
    if(this.doc.flowGroups&&topics.size){
      for(const id of topics.keys())if(selectionGroupOf(this.doc,id,scope))topics.delete(id);
    }
    const result={ids,topics,count:elementCount(ids,topics)};
    this.marqueeCache={area,camera:this.camera,picked:this.picked,ranges:this.topicRanges,hit,result};
    return result;
  }
  invalidateMarqueeHits(){this.marqueeCache=undefined;}
  private deferDrop(g:Pending,raw:MovePreview){
    if(!this.prepareDrop)return false;
    const work=this.prepareDrop(raw);
    if(work==="blocked"){this.cancel();return true;}
    if(!work)return false;
    const base=this.state,locks=this.lockRevision,visibility=this.visibilityRevision,rule=this.prepareDrop;
    const done:Promise<void>=work.then(prepared=>{
      if(this.pendingDrop!==done)return;
      const current=this.preview===raw&&this.state===base&&locks===this.lockRevision&&
        visibility===this.visibilityRevision&&rule===this.prepareDrop;
      let change:ChangeSet|undefined;
      if(current&&prepared&&this.accepts(prepared.result,true)){
        this.installState(prepared.result.state);change=prepared.result.changeSet;
        prepared.install?.();
      }else if(current&&!prepared){
        change=this.apply({label:"移动对象",patches:movePatches(raw.objects)},g.delta);
      }
      this.gesture=undefined;this.clearPreview();this.emit(change);
    },()=>{
      if(this.pendingDrop===done)this.cancel();
    });
    this.pendingDrop=done;
    this.emit();return true;
  }
  private commitPreview(g:EditableGesture,preview:MovePreview){
    let change:ChangeSet|undefined;
    const label=g.kind==="gantt"?"调整甘特图排期":g.kind==="groupTransform"?(g.resize?"调整外框尺寸":g.scaling?"等比缩放分组":"旋转分组"):g.kind==="tableBand"?(g.divider.axis==="row"?"调整表格行高":"调整表格列宽"):
      g.kind==="textWidth"?"调整文字行宽":g.kind==="pathTransform"?(g.axis?"等比缩放路径":"旋转路径"):g.kind==="rotate"?"旋转对象":g.action==="resize"?"调整对象尺寸":"移动对象";
    if(g.kind==="gantt"&&boardSource(g.item)){
      const next=preview.objects.get(g.item.id);
      const task=next?.kind==="gantt"&&next.tasks[g.range.index];
      if(task)try{
        const patches=boardDatePatches(this,g.item,new Map([[task.id,task]]));
        if(patches.length)change=this.apply({label,patches});
      }catch(error){this.onTaskLinkError?.(error instanceof Error?error.message:String(error));}
    }else{
      const raw=g.kind==="rotate"||g.kind==="groupTransform"?g.preview!:preview;
      change=this.apply({label,patches:movePatches(raw.objects)},g.kind==="pending"?g.delta:undefined);
    }
    if(change&&g.kind==="groupTransform")this.rememberFrame(g.group,g.box);
    return change;
  }
  private finishSelection(g:Pending,hitMarquee?:MarqueeHit){
    if(g.action==="marquee"&&this.marquee){
      const result=this.marqueeSelection(hitMarquee??emptyMarquee)!;
      this.topicRanges=new Map([...result.topics].map(([id,topics])=>[id,new Set(topics)]));
      this.keep(result.ids);
      this.onMarqueeCommit?.();
    } else if ((g.action!=="pan" || (g.tapSelect&&!g.moved))) {
      if(g.moved&&g.dragIds)this.keep(g.dragIds);
      else if(!g.moved||g.action!=="tap")this.pick(g.target,g.shift);
    }
  }
  up(id: number, screen: Point, hitMarquee?:MarqueeHit, snap=false,bypass=false): void {
    if (!this.pointers.has(id)) return;
    const g = this.gesture;
    // pointerup supplies a final position even if no final pointermove was delivered.
    const editable=g&&g.kind!=="blocked"&&g.kind!=="pinch";
    if(editable||g?.kind==="pinch")this.move(id,screen,snap,bypass);
    this.pointers.delete(id);
    if(g?.kind==="pinch"){
      const remaining=g.ids[0]===id?g.ids[1]:g.ids[0],held=this.pointers.get(remaining);
      // A normal lift continues navigation. Never re-arm the previous edit or a tap.
      this.gesture=held?{kind:"pending",id:remaining,start:held.point,action:"pan",shift:false,tapSelect:false,moved:true}:undefined;
      this.emit();return;
    }
    let change: ChangeSet | undefined;
    if (editable && g.id === id) {
      if(this.preview&&g.kind==="pending"&&g.drag?.copies){
        const {copies}=g.drag,patches=[...movePatches(this.preview.objects)];
        if(copies.groupPatch)patches.push(copies.groupPatch);
        if(copies.automationPatches)patches.push(...copies.automationPatches);
        change=this.apply({label:"拖动复制所选对象",patches});
        if(change){
          this.keep(copies.ids);
          if(copies.ids.length===1)this.rememberStickyCopy(copies.objects.get(copies.ids[0])!,copies.ids[0]);
        }
      } else if (this.preview) {
        this.keep(this.preview.ids);
        if(g.kind==="pending"&&g.action==="drag"&&!g.copy&&this.deferDrop(g,this.preview))return;
        change=this.commitPreview(g,this.preview);
      }else if(g.kind==="pending")this.finishSelection(g,hitMarquee);
    }
    this.clearPreview();
    this.gesture = this.pointers.size ? { kind:"blocked" } : undefined;
    this.emit(change);
  }
  private clearPreview():void { this.pendingDrop=undefined;this.preview=undefined;this.marquee=undefined;this.marqueeCache=undefined; }
  pointerCancelled(id: number): void {
    if (!this.pointers.delete(id)) return;
    this.clearPreview();
    this.gesture = this.pointers.size ? { kind:"blocked" } : undefined;
    this.emit();
  }
  cancel(): void {
    if (!this.gesture && !this.preview && !this.marquee) return;
    this.clearPreview();
    this.gesture = this.pointers.size ? { kind:"blocked" } : undefined;
    this.emit();
  }
  resetPointers(): void {
    if (!this.gesture && !this.preview && !this.marquee && !this.pointers.size) return;
    this.pointers.clear();
    this.clearPreview();
    this.gesture = undefined;
    this.emit();
  }
}
