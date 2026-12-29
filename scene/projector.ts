import type { BoardDocument,BoardObject,Connector,Id } from "../core/document.ts";
import {rememberEmptyConnections} from "../core/connection-index.ts";
import {flowGroupOf,groupUnit,insideGroup,selectionGroupOf} from "../core/flow-groups.ts";
import {Dependencies} from "../features/interaction-dependencies.ts";
import {wireframeClips,wireframeList} from "../features/wireframe-content.ts";
import {isTaskSource} from "../features/task-view.ts";
import {formulaRevision} from "../platform/formulas.ts";
import type { Box,Rect } from "../core/geometry.ts";
import {boxBounds,gridPoint} from "../core/geometry.ts";
import type { ChangeSet } from "../core/history.ts";
import { alignmentBounds,marqueeBounds,marqueeHit,mergeBounds,projectGeometry,sectionsBehind,visibleBounds,type MarqueeRule } from "./board.ts";
import {connectorLabelPlacements,hasConnectorLabel,labelIndexBounds,placeConnectorLabels} from "./connector-labels.ts";
import {DragAlignment,wireframeGuides} from "../session/drag-alignment.ts";
import {ResizeAlignment} from "../session/resize-alignment.ts";
import {resizable} from "../session/resize.ts";
import {planBoardMove} from "./section-move.ts";
import type {MovePlan,ObjectCopies} from "../session/transform.ts";
import type { DrawGroup,Scene } from "./board.ts";
import type {PaintedTopic} from "./mindmap-motion.ts";
import {cellRange,SceneGrid} from "./spatial-grid.ts";
import {SnapSections,type SnapRegion} from "./snap-sections.ts";
import type {GridQueryWork} from "./spatial-grid.ts";
import {defaultFont} from "../platform/text-metrics.ts";

export type SceneOverride=Readonly<{objects:ReadonlyMap<Id,BoardObject>;extra?:readonly Id[];topicLayouts?:ReadonlyMap<Id,readonly PaintedTopic[]>}>;
// A frame can move or resize without changing its children's geometry.
function invalidateClips(before:ReadonlyMap<Id,Box>,after:ReadonlyMap<Id,Box>,dirty:Set<Id>){
  if(before===after)return;
  for(const [id,a] of before){
    const b=after.get(id);
    if(a!==b&&(!b||a.width!==b.width||a.height!==b.height||a.rotation!==b.rotation||a.at.x!==b.at.x||a.at.y!==b.at.y))
      dirty.add(id);
  }
  for(const id of after.keys())if(!before.has(id))dirty.add(id);
}
export type AlignmentQueryWork=Readonly<{cells:number;memberships:number;objects:number;returned:number;limited:boolean}>;
type WireframeSnaps={list:ReturnType<typeof wireframeList>;hidden:ReadonlySet<Id>;zones:SnapSections;
  guides:Map<Rect,ReturnType<typeof wireframeGuides>>;chrome:Set<Id>};
type SnapScope={region?:SnapRegion;wireframes?:WireframeSnaps};
export type ProjectionUpdate=Readonly<{mode:"none"|"full"|"incremental"|"reuse";projected:number}>;
// Optional drag assistance gives way to free movement above either budget.
const SNAP_PROBES=256,SNAP_ENTRIES=512;
const finite=(b:Rect)=>[b.min.x,b.min.y,b.max.x,b.max.y].every(Number.isFinite);
const overlaps=(a:Rect,b:Rect)=>a.min.x<=b.max.x&&b.min.x<=a.max.x&&a.min.y<=b.max.y&&b.min.y<=a.max.y;
function intersecting(groups:Scene,rect:Rect):Scene{
  const result:DrawGroup[]=[];
  for(const group of groups)if(overlaps(group.bounds,rect))result.push(group);
  return result;
}
function endpoints(connector:Connector):Set<Id>{
  const result=new Set<Id>();
  if(connector.from.kind==="anchor")result.add(connector.from.objectId);
  if(connector.to.kind==="anchor")result.add(connector.to.objectId);
  return result;
}

export class SceneProjection {
  private identity=new Map<Id,DrawGroup>();
  private doc:BoardDocument;
  private ordered:Scene|undefined;
  private window?:{cells:ReturnType<typeof cellRange>;groups?:Scene};
  private invalidateOrder(){
    this.ordered=undefined;
    this.window=undefined;
  }
  private adjacency=new Map<Id,Set<Id>>();
  private controls?:Dependencies<Id>;
  private hidden:ReadonlySet<Id>=new Set();
  private grid=new SceneGrid();
  private sections=new SnapSections();
  private visibleLabels=0;
  private rank=new Map<Id,number>();
  private previous?:ReturnType<SceneProjection["snapshot"]>|{doc:BoardDocument;hidden:ReadonlySet<Id>;swap:()=>void};
  private markdownRevision=formulaRevision;
  private family=defaultFont();
  constructor(doc:BoardDocument, empty=false){this.doc=doc;if(!empty)this.reset(doc);}
  private snapshot(){
    const {doc,identity,ordered,adjacency,hidden,grid,visibleLabels,rank}=this;
    return {doc,identity,ordered,adjacency,hidden,grid,visibleLabels,rank,controls:this.controls,sections:this.sections};
  }
  private restore(state:ReturnType<SceneProjection["snapshot"]>):void{
    this.window=undefined;
    this.doc=state.doc;this.identity=state.identity;this.ordered=state.ordered;
    this.adjacency=state.adjacency;this.grid=state.grid;this.visibleLabels=state.visibleLabels;this.rank=state.rank;
    this.hidden=state.hidden;
    this.sections=state.sections;
    this.controls=state.controls;
  }
  usePrepared(prepared:SceneProjection,doc:BoardDocument):void{
    if(prepared.doc!==doc)throw new Error("Prepared projection is for a different document");
    this.previous=undefined;
    if(prepared.family!==defaultFont()){this.reset(doc);return;}
    this.family=prepared.family;
    this.restore(prepared.snapshot());
    this.markdownRevision=prepared.markdownRevision;
    this.refreshMarkdown();
  }
  refreshFonts(){
    this.previous=undefined;
    this.forgetPreparedMoves();
    this.reset(this.doc);
  }
  private reset(doc:BoardDocument):ProjectionUpdate{
    this.family=defaultFont();
    this.doc=doc;this.identity=new Map();this.adjacency=new Map();this.grid=new SceneGrid();
    this.visibleLabels=0;this.rank=new Map();this.invalidateOrder();this.sections=new SnapSections();
    const steps=this.build();
    let step=steps.next();
    while(!step.done)step=steps.next();
    return {mode:"full",projected:step.value};
  }
  /** Prebuild a detached projection for the same immutable snapshot handed to the editor. */
  static async prepare(doc:BoardDocument,checkpoint:()=>Promise<void>):Promise<SceneProjection>{
    const projection=new SceneProjection(doc,true);
    for(const _ of projection.build())await checkpoint();
    return projection;
  }
  private trimControls(){if(!this.controls?.size)this.controls=undefined;}
  private *build():Generator<void,number>{
    const {doc}=this,next:DrawGroup[]=[];
    this.controls=undefined;
    const linked=doc.schemaVersion>=9;
    for(let offset=0;offset<doc.order.length;offset+=192){
      const ids=doc.order.slice(offset,offset+192);
      for(const group of projectGeometry(doc,undefined,ids,this.hidden)){
        next.push(group);
        this.registerGroup(group);
      }
      ids.forEach((id,index)=>{
        this.rank.set(id,offset+index);
        const object=doc.objects[id];
        if(linked&&object.interaction)(this.controls??=new Dependencies()).display(id,object.interaction);
        if(object.kind==="connector")this.registerEdge(object);
      });
      if(offset+ids.length<doc.order.length)yield;
    }
    if(!this.adjacency.size&&doc.order.length>=10000)rememberEmptyConnections(doc);
    this.trimControls();
    if(this.visibleLabels){
      const near=(area:Rect)=>this.labelNeighbors(area);
      const placed:DrawGroup[]=[];
      for(const group of connectorLabelPlacements(next.filter(g=>!this.hidden.has(g.id)),near)){
        placed.push(group);
        if(placed.length%96===0)yield;
      }
      for(const group of placed)this.identity.set(group.id,group);
    }
    this.ordered=this.hidden.size||this.visibleLabels?undefined:sectionsBehind(next);
    return next.length;
  }
  private resetRank():void{this.rank.clear();this.doc.order.forEach((id,index)=>this.rank.set(id,index));}
  private registerGroup(group:DrawGroup):void{
    this.identity.set(group.id,group);
    if(!this.hidden.has(group.id))this.indexGroup(group);
  }
  private indexGroup(group:DrawGroup):void{
    if(group.section)this.sections.add(group.id,group.bounds);
    if(hasConnectorLabel(group))this.visibleLabels++;
    this.grid.add(group.id,labelIndexBounds(group));
  }
  private unregisterGroup(id:Id):void{
    const group=this.identity.get(id);
    if(group&&!this.hidden.has(id))this.unindexGroup(group);
    this.identity.delete(id);
  }
  private unindexGroup(group:DrawGroup):void{
    if(group.section)this.sections.remove(group.id,group.bounds);
    if(hasConnectorLabel(group))this.visibleLabels--;
    this.grid.remove(group.id,labelIndexBounds(group));
  }
  private labelNeighbors(area:Rect,patch:ReadonlyMap<Id,DrawGroup>=EMPTY,overlay?:SceneGrid,labelsOnly=false):DrawGroup[]{
    const candidates=new Set<Id>();
    const indexed=this.grid.collect(area,this.identity.size,candidates);
    const groups:DrawGroup[]=[];
    for(const id of indexed?candidates:this.identity.keys()){
      if(patch.has(id)||this.hidden.has(id))continue;
      const g=this.identity.get(id)!;
      if((!labelsOnly||hasConnectorLabel(g))&&overlaps(area,labelIndexBounds(g)))groups.push(g);
    }
    if(labelsOnly)return groups;
    if(overlay){
      candidates.clear();
      if(overlay.collect(area,patch.size,candidates)){
        for(const id of candidates){
          const g=patch.get(id)!;
          if(overlaps(area,labelIndexBounds(g)))groups.push(g);
        }
        return groups;
      }
    }
    for(const g of patch.values())if(!this.hidden.has(g.id)&&overlaps(area,labelIndexBounds(g)))groups.push(g);
    return groups;
  }
  private refreshLabels(changed:readonly DrawGroup[],patch?:Map<Id,DrawGroup>,viewport?:Rect):void{
    if(!this.visibleLabels&&!changed.some(hasConnectorLabel))return;
    // Query moved objects near each label instead of scanning the entire drag
    // for every member. Small previews can use the direct scan.
    const overlay=patch&&patch.size>=32?new SceneGrid():undefined;
    const seeds=new Set<DrawGroup>();
    // During a large interactive transform the frame already supplies the
    // selection bounds. Seed visible captions once. The collision walk still
    // follows every overlapping offscreen peer in stable document order.
    if(viewport&&patch){
      for(const g of this.labelNeighbors(viewport,patch,undefined,true))seeds.add(g);
    }
    // Every moved caption is already affected. Only stationary captions
    // need discovery at both the original and the new positions.
    if(patch)for(const group of patch.values()){
      if(this.hidden.has(group.id))continue;
      overlay?.add(group.id,labelIndexBounds(group));
      if(hasConnectorLabel(group)&&(!viewport||overlaps(viewport,labelIndexBounds(group))))seeds.add(group);
    }
    if(!viewport)for(const group of changed){
      for(const g of this.labelNeighbors(labelIndexBounds(group),patch,undefined,true))seeds.add(g);
    }
    const near=(area:Rect)=>this.labelNeighbors(area,patch,overlay);
    for(const g of placeConnectorLabels(seeds,near,true)){
      if(!patch)this.identity.set(g.id,g);
      else if(patch.has(g.id)||g!==this.identity.get(g.id))patch.set(g.id,g);
    }
  }
  /** Keep canonical geometry and adjacency available for restore and undo.
   * Only paintable groups occupy viewport and snap candidate budgets. */
  setHidden(ids:ReadonlySet<Id>):void{
    if(ids===this.hidden)return;
    const previous=this.hidden;this.hidden=ids;this.invalidateOrder();
    if(this.previous?.hidden!==ids)this.previous=undefined;
    const changed:DrawGroup[]=[];
    for(const id of ids)if(!previous.has(id)){const g=this.identity.get(id);if(g){this.unindexGroup(g);changed.push(g);}}
    for(const id of previous)if(!ids.has(id)){const g=this.identity.get(id);if(g){this.indexGroup(g);changed.push(g);}}
    this.refreshLabels(changed);
    if(this.controls){
      const schedules=new Set<Id>();
      let all=false;
      for(const {id} of changed){
        if(!isTaskSource(this.doc.objects[id]))continue;
        all=true;
        this.controls.windowsFor(id)?.forEach(reader=>schedules.add(reader));
      }
      if(all)this.controls.boardSchedules.forEach(reader=>schedules.add(reader));
      if(schedules.size)this.reproject([...schedules]);
    }
  }
  private registerEdge(connector:Connector):void{
    for(const id of endpoints(connector)){
      let nodes=this.adjacency.get(id);if(!nodes){nodes=new Set();this.adjacency.set(id,nodes);}
      nodes.add(connector.id);
    }
  }
  private unregisterEdge(connector:Connector):void{
    for(const id of endpoints(connector)){
      const nodes=this.adjacency.get(id);
      if(nodes){nodes.delete(connector.id);if(!nodes.size)this.adjacency.delete(id);}
    }
  }
  paintOrder(id:Id):number{
    const rank=this.rank.get(id)??this.doc.order.length;
    return this.doc.objects[id]?.kind==="section"?rank-this.doc.order.length-1:rank;
  }

  get canStageShapes(){return !this.controls&&!this.visibleLabels;}
  hasBindings(id:Id){return this.adjacency.has(id);}
  forgetPreparedMoves(){if(this.previous&&"swap" in this.previous)this.previous=undefined;}
  /** Stage only independent shapes with unchanged identities, paint order
   * and bindings. A cancelled move never changes the visible projection. */
  *prepareShapeMoves(before:BoardDocument,after:BoardDocument,change:ChangeSet):Generator<void,(()=>void)|undefined>{
    const hidden=this.hidden,grid=this.grid;
    if(this.doc!==before||this.visibleLabels||this.controls||before.order!==after.order)return;
    const staged=grid.stageMoves(),groups:DrawGroup[]=[];
    for(let i=0;i<change.updated.length;i+=96){
      const ids=change.updated.slice(i,i+96);
      for(const id of ids){
        const item=after.objects[id];
        if(item?.kind!=="shape"||item.content||item.interaction||this.adjacency.has(id)||hidden.has(id))return;
      }
      for(const g of projectGeometry(after,undefined,ids)){
        const old=this.identity.get(g.id);
        if(!old||!staged.move(g.id,labelIndexBounds(old),labelIndexBounds(g)))return;
        groups.push(g);
      }
      yield;
    }
    if(groups.length!==change.updated.length)return;
    // Keep only changed cells and groups for the immediately preceding edit.
    const swap=()=>{
      staged.swap();
      for(let i=0;i<groups.length;i++){
        const g=groups[i];
        groups[i]=this.identity.get(g.id)!;
        this.identity.set(g.id,g);
      }
      this.previous={doc:this.doc,hidden,swap};
      this.invalidateOrder();this.doc=this.doc===before?after:before;
    };
    return ()=>{
      if(this.doc===before&&this.hidden===hidden&&this.grid===grid)swap();
    };
  }

  private invalidateControls(doc:BoardDocument,change:ChangeSet,direct:Set<Id>,dirty:Set<Id>){
    if(doc.schemaVersion>=9&&(this.controls||change.added.some(id=>doc.objects[id]?.interaction)||
        change.updated.some(id=>doc.objects[id]?.interaction))){
      const base=(id:Id)=>this.doc.objects[id],get=(id:Id)=>doc.objects[id];
      let tasksChanged=change.orderChanged;
      for(const id of direct){
        const before=base(id)?.interaction,after=get(id)?.interaction;
        if(this.controls?.boardSchedules.size)tasksChanged||=isTaskSource(base(id))||isTaskSource(get(id));
        if(before!==after){
          if(before)this.controls?.display(id,before,true);
          if(after)(this.controls??=new Dependencies()).display(id,after);
        }
        this.controls?.changes(id,base,get,reader=>dirty.add(reader));
      }
      if(tasksChanged)this.controls?.boardSchedules.forEach(reader=>dirty.add(reader));
      this.trimControls();
    }
  }

  /** Accept exactly the authoritative ChangeSet for this preceding document. A
   * new board/missing delta/broad edit deliberately falls back. Painting
   * styles are resolved after projection and never change hit geometry. */
  update(doc:BoardDocument,change?:ChangeSet):ProjectionUpdate{
    if(doc===this.doc)return {mode:"none",projected:0};
    const previous=this.previous;
    this.previous=undefined;
    if(change&&previous?.doc===doc&&previous.hidden===this.hidden){
      if("swap" in previous)previous.swap();
      else {this.previous=this.snapshot();this.restore(previous);}
      return {mode:"reuse",projected:0};
    }
    if(!change||doc.id!==this.doc.id)return this.reset(doc);
    // A broad deletion replaces the index anyway, including when it drops a schema feature.
    // Keep only the preceding state for an immediate undo/redo.
    if(change.removed.length>512&&doc.order.length<this.doc.order.length*.78){
      this.previous=this.snapshot();
      return this.reset(doc);
    }
    const dirty=new Set<Id>();
    invalidateClips(wireframeClips(this.doc),wireframeClips(doc),dirty);
    if(!dirty.size&&doc.objects===this.doc.objects&&doc.order===this.doc.order&&doc.assets===this.doc.assets){
      this.doc=doc;return {mode:"none",projected:0};
    }
    if(doc.schemaVersion!==this.doc.schemaVersion)return this.reset(doc);
    const direct=new Set([...change.added,...change.updated,...change.removed]);
    for(const id of direct)dirty.add(id);
    for(const id of change.invalidatedMaps)dirty.add(id);
    for(const id of change.invalidatedConnectors)dirty.add(id);
    this.invalidateControls(doc,change,direct,dirty);
    if(dirty.size>Math.max(512,doc.order.length*.22))return this.reset(doc);
    for(const id of direct){
      const before=this.doc.objects[id],after=doc.objects[id];
      if(before?.kind==="connector")this.unregisterEdge(before);
      if(after?.kind==="connector")this.registerEdge(after);
    }
    this.doc=doc;
    if(change.orderChanged)this.resetRank();
    if(dirty.size||change.orderChanged)this.invalidateOrder();
    return this.reproject([...dirty]);
  }
  /** Invalidate only formula cards, including a projection prepared while
   * the optional typesetter was still loading. */
  refreshMarkdown(){
    if(this.markdownRevision===formulaRevision)return;
    this.markdownRevision=formulaRevision;
    this.previous=undefined;
    const ids=this.doc.order.filter(id=>this.doc.objects[id].kind==="shape"&&
      this.identity.get(id)?.items.some(item=>item.kind==="cardText"&&item.layout.hasMath));
    if(!ids.length)return;
    this.invalidateOrder();
    this.reproject(ids);
  }
  private reproject(dirty:readonly Id[]):ProjectionUpdate{
    const before=dirty.flatMap(id=>this.group(id)??[]);
    for(const id of dirty)this.unregisterGroup(id);
    const updated=projectGeometry(this.doc,undefined,dirty,this.hidden);
    for(const group of updated)this.registerGroup(group);
    this.refreshLabels([...before,...updated]);
    return {mode:"incremental",projected:updated.length};
  }

  /** A viewport limits caption placement for transient frames only. Callers
   * that need all bounds (export, hit regions, committed geometry) omit it. */
  overlay(override?:SceneOverride,viewport?:Rect):ReadonlyMap<Id,DrawGroup>{
    if(!override||!override.objects.size&&!override.topicLayouts?.size)return EMPTY;
    const dirty=new Set(override.objects.keys());
    invalidateClips(wireframeClips(this.doc),wireframeClips(this.doc,override.objects),dirty);
    for(const id of override.topicLayouts?.keys()??[])dirty.add(id);
    for(const id of dirty)for(const link of this.adjacency.get(id)??[])dirty.add(link);
    const ids=[...dirty].filter(id=>!this.hidden.has(id));
    const updated=projectGeometry(this.doc,override,ids,this.hidden),patch=new Map(updated.map(g=>[g.id,g]));
    if(viewport&&ids.length>=64)this.refreshLabels(updated,patch,viewport);
    else this.refreshLabels([...ids.flatMap(id=>this.group(id)??[]),...updated],patch);
    return patch;
  }
  group(id:Id,patch:ReadonlyMap<Id,DrawGroup>=EMPTY){
    if(!this.hidden.has(id))return patch.get(id)??this.identity.get(id);
  }
  /** Editing queries may defer work. Never convert a rejected local probe
   * into the full paint-order traversal needed by query(). */
  nearby(rect:Rect,out:Set<Id>,budget:{probes:number;memberships:number}){
    return this.grid.collect(rect,this.identity.size,out,work=>{
      budget.probes-=work.tiles+work.fineProbes;
      budget.memberships-=work.memberships;
    },budget);
  }
  selectedBounds(ids:readonly Id[],patch:ReadonlyMap<Id,DrawGroup>=EMPTY,visible=false){
    let result:Rect|undefined;
    for(const id of ids){
      const group=this.group(id,patch);
      const bounds=group&&(visible?visibleBounds(group):group.bounds);
      if(bounds)result=mergeBounds(result,bounds);
    }
    return result;
  }
  marquee(area:Rect,topics:Map<Id,Set<Id>>,rule:MarqueeRule,scope?:Id,patch:ReadonlyMap<Id,DrawGroup>=EMPTY){
    const doc=this.doc,near=this.query(area,patch);
    const visible=scope?near.filter(item=>insideGroup(doc,item.id,scope)):near;
    if(!doc.flowGroups||rule==="intersect")return marqueeHit(visible,area,topics,rule);

    // A group's center can lie in the gap between members, outside the spatial query.
    const groups=new Set<Id>();
    if(rule==="center"){
      for(const id of Object.keys(doc.flowGroups.members))if(flowGroupOf(doc,id)===scope)groups.add(id);
    }
    const singles=visible.filter(item=>{
      const group=selectionGroupOf(doc,item.id,scope);
      if(group)groups.add(group);
      return !group;
    });
    const hits=marqueeHit(singles,area,topics,rule);
    for(const group of groups){
      const ids=groupUnit(doc,group),bounds=this.selectedBounds(ids,patch,true);
      if(!bounds||!marqueeBounds(area,bounds,rule))continue;
      // The session expands one visible member to the unit and applies its locks.
      const first=ids.find(id=>this.group(id,patch));
      if(first)hits.push(first);
    }
    return hits.sort((a,b)=>this.paintOrder(a)-this.paintOrder(b));
  }
  all(patch:ReadonlyMap<Id,DrawGroup>=EMPTY):Scene{
    const scene=this.ordered??=sectionsBehind(this.doc.order.flatMap(id=>{const group=this.identity.get(id);return group&&!this.hidden.has(id)?[group]:[];}));
    if(!patch.size)return scene;
    return sectionsBehind([...scene.map(group=>patch.get(group.id)??group),...[...patch.values()].filter(group=>!this.hidden.has(group.id)&&!this.identity.has(group.id))]);
  }
  /** Search nearby first, then use the tile directory to reach across sparse strips. */
  private alignmentTargets(near:Rect,strips:readonly Rect[],excluded:ReadonlySet<Id>,
      scope:SnapScope & {area?:Rect;editingGroup?:Id;frames:boolean},audit?:(work:AlignmentQueryWork)=>void){
    const {region,area,editingGroup,frames}=scope;
    const chrome=area&&scope.wireframes?.guides.has(area)?scope.wireframes.chrome:undefined;
    const targets:{id:Id;bounds:Rect}[]=[];
    let cells=0,memberships=0,objects=0;
    const finish=(limited=false)=>{
      audit?.({cells,memberships,objects,returned:targets.length,limited});
      return targets;
    };
    const ids=new Set<Id>(),searched:Rect[]=[];
    const collect=(rect:Rect)=>{
      if(area)rect={min:{x:Math.max(rect.min.x,area.min.x),y:Math.max(rect.min.y,area.min.y)},
        max:{x:Math.min(rect.max.x,area.max.x),y:Math.min(rect.max.y,area.max.y)}};
      const complete=this.grid.collect(rect,this.identity.size,ids,work=>{
        cells+=work.tiles+work.fineProbes;memberships+=work.memberships;
      },{probes:SNAP_PROBES-cells,memberships:SNAP_ENTRIES-memberships});
      if(complete)searched.push(rect);
      return complete;
    };
    let limited=false;
    const members=editingGroup&&groupUnit(this.doc,editingGroup);
    const direct=members&&members.length<=SNAP_ENTRIES;
    // A small isolated group remains editable even on top of a dense background.
    if(direct){
      for(const id of members)if(!this.hidden.has(id))ids.add(id);
      searched.push(near,...strips);memberships=members.length;
    }else{
      if(!collect(near))return finish(true);
      for(const strip of strips)if(!collect(strip))limited=true;
    }
    for(const id of ids){
      if(excluded.has(id)||chrome?.has(id)||!direct&&editingGroup&&!insideGroup(this.doc,id,editingGroup))continue;
      const group=this.identity.get(id);
      if(!group||!!group.section!==frames||!searched.some(rect=>overlaps(group.bounds,rect)))continue;
      const item=this.doc.objects[id];objects++;
      if(item.kind==="connector")continue;
      const bounds=alignmentBounds(item,group.bounds);
      if(finite(bounds)&&searched.some(rect=>overlaps(bounds,rect))&&region?.(bounds)===area)targets.push({id,bounds});
    }
    return finish(limited);
  }

  private wireframeSnaps?:WireframeSnaps;
  private snapScope(excluded:ReadonlySet<Id>,frames:boolean):SnapScope{
    const {doc,hidden,rank}=this,section=this.sections.resolver(rank,excluded,frames);
    if(frames||!doc.flowGroups)return {region:section};
    const list=wireframeList(doc);
    if(!list.length)return {region:section};
    if(this.wireframeSnaps?.list!==list||this.wireframeSnaps.hidden!==hidden){
      const zones=new SnapSections(),guides=new Map<Rect,ReturnType<typeof wireframeGuides>>(),chrome=new Set<Id>();
      for(const {outline,content,ids} of list){
        // World-axis guides are accurate only for axis-aligned content areas.
        if(hidden.has(outline.id)||Math.abs(Math.sin(2*content.rotation))>1e-7)continue;
        const area=boxBounds(content);
        zones.add(outline.id,area);guides.set(area,wireframeGuides(outline.id,area));
        for(const id of ids)chrome.add(id);
      }
      this.wireframeSnaps={list,hidden,zones,guides,chrome};
    }
    const {zones,chrome}=this.wireframeSnaps;
    const interior=zones.resolver(rank,excluded,false);
    if(!interior)return {region:section};
    for(const id of excluded)if(chrome.has(id))return {region:section};
    // Keep the innermost region, including a wireframe placed inside a section.
    const size=(b:Rect)=>(b.max.x-b.min.x)*(b.max.y-b.min.y);
    const region:SnapRegion=section?box=>{
      const a=section(box),b=interior(box);
      if(a===null||b===null)return null;
      return a&&b?(size(a)<size(b)?a:b):a??b;
    }:interior;
    return {region,wireframes:this.wireframeSnaps};
  }
  private dragAlignment(source:Rect|undefined,viewport:Rect,zoom:number,excluded:ReadonlySet<Id>,frames:boolean,audit?:(work:AlignmentQueryWork)=>void){
    if(!source||!finite(source)||!finite(viewport)||zoom<=0||!Number.isFinite(zoom))return;
    const doc=this.doc,scope=this.snapScope(excluded,frames);
    return new DragAlignment(source,viewport,zoom,(near,strips,area,editingGroup)=>{
      if(this.doc!==doc)return [];
      const targets=this.alignmentTargets(near,strips,excluded,{...scope,area,editingGroup,frames},audit);
      const guides=area&&scope.wireframes?.guides.get(area);
      if(guides&&(!editingGroup||insideGroup(doc,guides.id,editingGroup)))targets.push(...guides.targets);
      return targets;
    },scope.region);
  }
  prepareResize(id:Id,viewport:Rect,zoom:number){
    const doc=this.doc,excluded=new Set([id]);
    const frames=doc.objects[id]?.kind==="section",scope=this.snapScope(excluded,frames);
    return new ResizeAlignment(viewport,zoom,(near,area,editingGroup)=>{
      if(this.doc!==doc)return [];
      return this.alignmentTargets(near,[],excluded,{...scope,area,editingGroup,frames}).map(t=>doc.objects[t.id]).filter(resizable);
    },scope.region);
  }
  /** Split a contiguous run of freely moving objects from its static surroundings.
   * Backdrop-dependent drawing and connector routing still use the live projection. */
  translationLayer(plan:MovePlan){
    const {movers,connectors}=plan,{doc}=this;
    if(!movers.length||connectors.length||this.visibleLabels)return;
    const independent=(item:BoardObject)=>item.kind==="ink"||item.kind==="image"||item.kind==="attachment"||item.kind==="timer"||
      item.kind==="shape"&&!item.content&&item.fill!=="transparent";
    const ids=new Set<Id>(),foreground=new Set<Id>(),groups:DrawGroup[]=[];
    let first=doc.order.length,last=-1;
    for(const item of movers){
      if(item!==doc.objects[item.id]||this.hidden.has(item.id)||this.adjacency.has(item.id)||!independent(item))return;
      const rank=this.rank.get(item.id),group=this.identity.get(item.id);
      if(rank===undefined||!group||group.clip)return;
      first=Math.min(first,rank);last=Math.max(last,rank);
      ids.add(item.id);groups.push(group);
    }
    for(let i=first;i<doc.order.length;i++){
      const id=doc.order[i],item=doc.objects[id];
      // Sections always paint below regular objects regardless of document rank.
      if(ids.has(id)||this.hidden.has(id)||item.kind==="section")continue;
      if(i<last||!independent(item))return;
      foreground.add(id);
    }
    return {ids,groups,foreground};
  }

  prepareCopyDrag(copies:ObjectCopies,viewport:Rect,zoom:number){
    const items=[...copies.objects.values()];
    const plan={movers:items.filter(item=>item.kind!=="connector"),connectors:items.filter(item=>item.kind==="connector")};
    let source:Rect|undefined;
    for(const group of projectGeometry(this.doc,copies,copies.ids,this.hidden)){
      const item=copies.objects.get(group.id)!;
      if(item.kind!=="connector")source=mergeBounds(source,alignmentBounds(item,group.bounds));
    }
    // Original objects remain available as committed alignment and spacing targets.
    return {copies,plan,alignment:this.dragAlignment(source,viewport,zoom,new Set(copies.ids),items.some(item=>item.kind==="section"))};
  }
  prepareDrag(selected:readonly Id[],viewport:Rect,zoom:number,audit?:(work:AlignmentQueryWork)=>void,
    display?:ReadonlyMap<Id,BoardObject>,patch?:ReadonlyMap<Id,DrawGroup>){
    const excluded=new Set(selected),doc=this.doc;
    let plan=planBoardMove(doc,selected,this.hidden,{query:area=>this.query(area,patch),incident:id=>this.adjacency.get(id),display});
    let source:Rect|undefined;
    for(const mover of plan.movers){
      excluded.add(mover.id);
      const item=display?.get(mover.id)??mover,group=this.group(mover.id,patch);
      if(group)source=mergeBounds(source,alignmentBounds(item,group.bounds));
    }
    if(display?.size){
      // Take over the visible layout pose. Drag transactions keep integer document coordinates.
      const movers=plan.movers.map(item=>{
        const pose=display.get(item.id);
        if(!pose||pose.kind==="connector")return item;
        return pose.kind==="mindmap"?{...pose,origin:gridPoint(pose.origin)}:{...pose,at:gridPoint(pose.at)};
      });
      const connectors=plan.connectors.map(line=>{
        const pose=display.get(line.id);if(pose?.kind!=="connector")return line;
        const endpoint=(e:Connector["from"])=>e.kind==="free"?{...e,point:gridPoint(e.point)}:e;
        return {...pose,from:endpoint(pose.from),to:endpoint(pose.to),waypoints:pose.waypoints.map(gridPoint)};
      });
      plan={...plan,movers,connectors};
    }
    return {plan,alignment:this.dragAlignment(source,viewport,zoom,excluded,plan.movers.some(item=>item.kind==="section"),audit)};
  }
  private sortGroups(groups:DrawGroup[],canonical:boolean){
    // In an unpatched scene every group has a unique document rank. Sort
    // numeric ranks so comparisons don't look up both ids over and over.
    if(canonical&&groups.length>=16){
      const order=this.doc.order;
      const ranks=groups.map(group=>this.rank.get(group.id)!-(group.section?order.length:0));
      ranks.sort((a,b)=>a-b);
      for(let i=0;i<ranks.length;i++){
        const rank=ranks[i];
        groups[i]=this.identity.get(order[rank<0?rank+order.length:rank])!;
      }
      return groups;
    }
    if(groups.length>1)groups.sort((a,b)=>Number(Boolean(b.section))-Number(Boolean(a.section))||
      (this.rank.get(a.id)??this.doc.order.length)-(this.rank.get(b.id)??this.doc.order.length));
    return groups;
  }
  private queryAll(rect:Rect,patch:ReadonlyMap<Id,DrawGroup>,always:ReadonlySet<Id>|undefined,cells:ReturnType<typeof cellRange>,cacheable:boolean){
    // A crowded/very broad query is cheaper in paint order, without deduplication or a sort.
    if(!patch.size&&!always){
      const groups=this.all();
      if(cacheable)this.window={cells,groups};
      return intersecting(groups,rect);
    }
    const result:DrawGroup[]=[];
    for(const original of this.all()){
      const group=patch.get(original.id)??original;
      if(always?.has(group.id)||overlaps(group.bounds,rect))result.push(group);
    }
    for(const [id,group] of patch)
      if(!this.hidden.has(id)&&!this.identity.has(id)&&(always?.has(id)||overlaps(group.bounds,rect)))result.push(group);
    return patch.size?sectionsBehind(result):result;
  }
  private sameWindow(cells:ReturnType<typeof cellRange>){
    const last=this.window;
    if(last&&last.cells.x1===cells.x1&&last.cells.x2===cells.x2&&last.cells.y1===cells.y1&&last.cells.y2===cells.y2)return last;
    this.window={cells};
  }
  query(rect:Rect,patch:ReadonlyMap<Id,DrawGroup>=EMPTY,include:readonly Id[]=[],audit?:(work:GridQueryWork)=>void):Scene{
    // A small pan often visits exactly the same grid cells. Cache their ordered
    // candidates, never the clipped result: either edge can reveal a new object.
    const cells=cellRange(rect),cacheable=cells.safe&&!patch.size&&!include.length&&!audit;
    const repeat=cacheable?this.sameWindow(cells):undefined;
    if(repeat?.groups)return intersecting(repeat.groups,rect);
    const candidates=new Set<Id>(),always=include.length?new Set(include):undefined;
    const count=Math.max(0,this.identity.size-this.hidden.size);
    // For a few hundred or thousand objects the ordinary 2048-membership
    // floor can cost more than walking the whole, already ordered snapshot.
    const budget=count<=3072?{probes:Infinity,memberships:Math.max(256,count*.25)}:undefined;
    if(!this.grid.collectCells(cells,count,candidates,audit,budget)){
      return this.queryAll(rect,patch,always,cells,cacheable);
    }
    const result:DrawGroup[]=[];
    if(!patch.size&&!always){
      // Only sort the unclipped candidates on a repeat visit. Random jumps
      // and single point hits continue to sort only their actual matches.
      if(repeat&&candidates.size<=1024){
        for(const id of candidates){
          const group=this.identity.get(id);
          if(group)result.push(group);
        }
        repeat.groups=this.sortGroups(result,true);
        return intersecting(result,rect);
      }
      // The grid already excludes hidden objects. Only explicit additions
      // below can introduce a hidden id or replace the indexed bounds.
      for(const id of candidates){
        const group=this.identity.get(id);
        if(group&&overlaps(group.bounds,rect))result.push(group);
      }
    }else{
      for(const id of patch.keys())candidates.add(id);
      for(const id of include)candidates.add(id);
      for(const id of candidates){
        if(this.hidden.has(id))continue;
        const group=patch.get(id)??this.identity.get(id);
        if(group&&(always?.has(id)||overlaps(group.bounds,rect)))result.push(group);
      }
    }
    return this.sortGroups(result,!patch.size);
  }
}
const EMPTY:ReadonlyMap<Id,DrawGroup>=new Map();
