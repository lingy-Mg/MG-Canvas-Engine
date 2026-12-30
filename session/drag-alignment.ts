import type {Id} from "../core/document.ts";
import {gridPoint,roundWorld} from "../core/geometry.ts";
import type {Point,Rect} from "../core/geometry.ts";
import type {CanvasGrid} from "../scene/canvas-grid.ts";
import type {SnapRegion} from "../scene/snap-sections.ts";

type Axis="x"|"y";
type Anchor=0|1|2;
// Frame guides are references only. They never occupy a row or obscure its guides.
type Target=Readonly<{id:Id;bounds:Rect;frame?:"edge"|"inset"}>;
type Span=Readonly<{min:number;max:number}>;
/** axis is the translation axis. Alignment lines cross it; spacing rulers run along it. */
type GuideSpan=Readonly<{axis:Axis;at:number;from:number;to:number;targetId:Id}>;
type SpacingGuide=GuideSpan & {kind:"spacing";label:string;lane:Span};
export type AlignmentGuide=SpacingGuide | (GuideSpan & {kind:"alignment";source:Anchor;edge:Anchor;runs:readonly Span[];count:number;paired?:boolean});
type Aligned={source:Anchor;edge:Anchor;at:number;peers:Target[];paired?:boolean};
type Pose={source:Anchor;at:number;delta:number};
type AnchorMatch=Pose & {kind:"alignment";target:Target;edge:Anchor;acrossGap:number};
type Slot="before"|"between"|"after";
type SpacingMatch=Pose & {kind:"spacing";first:Target;second:Target;slot:Slot;gap:number;lane:Span};
type Neighbor=(index:number)=>Target|undefined;
type Gap=Pick<SpacingGuide,"from"|"to"|"targetId">;
type RowLine=Span & {anchor:Anchor;tolerance:number};
type Match=AnchorMatch|SpacingMatch;
type Matches=Partial<Record<Axis,Match>>;
type Query=(neighborhood:Rect,strips:readonly Rect[],area?:Rect,editingGroup?:Id)=>readonly Target[];
const ALIGN_ACQUIRE=10,ALIGN_RELEASE=20,PRECISE_ACQUIRE=4,PRECISE_RELEASE=8;
// Hand off only when the pointer is almost exactly on a competing placement.
// Keep a dead band around the midpoint so subpixel jitter cannot alternate locks.
const SWITCH_NEAR=1.25,SWITCH_LEAD=1.5;
const axes=["x","y"] as const;
const anchors:readonly Anchor[]=[0,1,2];
const centerAnchor:readonly Anchor[]=[1];
const other=(axis:Axis):Axis=>axis==="x"?"y":"x";
const value=(b:Rect,a:Axis,i:Anchor)=>i===0?b.min[a]:i===2?b.max[a]:b.min[a]/2+b.max[a]/2;
const apart=(a:Rect,b:Rect,axis:Axis)=>Math.max(0,a.min[axis]-b.max[axis],b.min[axis]-a.max[axis]);
const shifted=(b:Rect,d:Point):Rect=>({min:{x:b.min.x+d.x,y:b.min.y+d.y},max:{x:b.max.x+d.x,y:b.max.y+d.y}});
export function wireframeGuides(id:Id,bounds:Rect){
  const {min,max}=bounds,pad=16;
  const inset={min:{x:min.x+pad,y:min.y+pad},max:{x:max.x-pad,y:max.y-pad}};
  const targets:Target[]=[{id,bounds,frame:"edge"}];
  if(inset.min.x<inset.max.x&&inset.min.y<inset.max.y)targets.push({id,bounds:inset,frame:"inset"});
  return {id,targets};
}
// Match like edges only. The inset shares the frame's center.
function supportsPair(target:Target,source:Anchor,edge:Anchor){
  return !target.frame||source===edge&&!(target.frame==="inset"&&edge===1);
}
function anchorRank(match:AnchorMatch):number{
  if(match.source===match.edge)return match.source===1?0:1;
  return match.source===1||match.edge===1?3:2;
}

function sameMatch(a:Match,b:Match|undefined):boolean{
  if(a.kind==="alignment")return b?.kind===a.kind&&a.target.id===b.target.id&&a.target.frame===b.target.frame&&a.source===b.source&&a.edge===b.edge;
  return b?.kind===a.kind&&a.first.id===b.first.id&&a.second.id===b.second.id&&a.slot===b.slot;
}
function preferred(a:Match,b:Match):boolean{
  const distance=Math.abs(a.delta)-Math.abs(b.delta);
  if(distance)return distance<0;
  if(a.kind==="alignment"&&b.kind==="alignment"){
    const rank=a.acrossGap-b.acrossGap||anchorRank(a)-anchorRank(b);
    if(rank)return rank<0;
    if(a.target.id!==b.target.id)return a.target.id<b.target.id;
    return a.source<b.source||a.source===b.source&&a.edge<b.edge;
  }
  if(a.kind==="spacing"&&b.kind==="spacing"){
    if(a.gap!==b.gap)return a.gap<b.gap;
    const width=(a.lane.max-a.lane.min)-(b.lane.max-b.lane.min);
    if(width)return width>0;
    if(a.first.id!==b.first.id)return a.first.id<b.first.id;
    return a.second.id<b.second.id;
  }
  return a.kind==="spacing";
}

function pick(best:Match|undefined,latch:Match|undefined,z:number){
  if(!latch||!best||latch===best)return latch??best;
  // The 16-unit margin is often within the edge's release band.
  const lead=(Math.abs(latch.delta)-Math.abs(best.delta))*z;
  if(best.kind==="alignment"&&latch.kind==="alignment"&&best.target.frame&&latch.target.frame)
    return lead>=SWITCH_LEAD?best:latch;
  const competing=best.kind==="spacing"||latch.kind==="spacing"||
    best.target.id!==latch.target.id&&best.source===best.edge&&latch.source===latch.edge;
  return competing&&Math.abs(best.delta)*z<=SWITCH_NEAR&&lead>=SWITCH_LEAD?best:latch;
}

function lowerBound(sorted:readonly number[],key:number){
  let lo=0,hi=sorted.length;
  while(lo<hi){
    const mid=Math.floor((lo+hi)/2);
    if(sorted[mid]<key)lo=mid+1;else hi=mid;
  }
  return lo;
}

function rulerPlacement(across:Axis,match:SpacingMatch,box:Rect,view:Rect,zoom:number,parallel:readonly Aligned[]){
  const a=match.first.bounds,b=match.second.bounds;
  const min=Math.max(a.min[across],b.min[across],box.min[across],view.min[across]);
  const max=Math.min(a.max[across],b.max[across],box.max[across],view.max[across]);
  // With both edges marked, leave room for handles, ticks and the label
  // inside the shared strip instead of sacrificing the trailing edge.
  const inset=Math.min((max-min)/2,(parallel.length>1?20:8)/zoom),high=max-inset;
  const nearAlignment=parallel.some(line=>Math.abs(high-line.at)*zoom<12&&line.at>(min+max)/2+.5/zoom);
  const preferred=nearAlignment?min+inset:high;
  // Anchor to the painted boxes while the pointer moves within the snap band.
  // An intervening object can still constrain both end caps to a smaller clear lane.
  const start=Math.max(min,match.lane.min),end=Math.min(max,match.lane.max),cap=Math.min((end-start)/2,3/zoom);
  return {at:Math.max(start+cap,Math.min(end-cap,preferred)),lane:{min:start,max:end}};
}

/** Only show the exposed portions of an alignment. A parallel ruler gets the gap
 * to itself when a narrow row or column leaves too little room for both marks. */
function alignmentRuns(axis:Axis,at:number,from:number,to:number,source:Rect,targets:readonly Target[],rulers:readonly SpacingGuide[],zoom:number,paired=false):Span[]{
  const along=other(axis),pad=2/zoom,covered:Span[]=[];
  function cover(min:number,max:number){
    if(max+pad>from&&min-pad<to)covered.push({min:min-pad,max:max+pad});
  }
  function coverBox(box:Rect){
    if(at>=box.min[axis]-pad&&at<=box.max[axis]+pad)cover(box.min[along],box.max[along]);
  }
  // The square grips extend 4.5 CSS pixels past the selected corners.
  if(paired)cover(source.min[along]-4/zoom,source.max[along]+4/zoom);
  else coverBox(source);
  for(const target of targets)if(!target.frame)coverBox(target.bounds);
  for(const ruler of rulers)if(ruler.axis===along&&Math.abs(ruler.at-at)*zoom<12)cover(ruler.from,ruler.to);
  covered.sort((a,b)=>a.min-b.min);
  const runs:Span[]=[];
  let start=from;
  for(const block of covered){
    if(start<block.min)runs.push({min:start,max:block.min});
    start=Math.max(start,block.max);
    if(start>=to)return runs;
  }
  if(start<to)runs.push({min:start,max:to});
  return runs;
}

/** The lock determines a single movement. Describe the actual rounded pose
 * separately, so a simultaneous equal gap cannot hide the aligned edges. */
function alignedLines(axis:Axis,match:Match|undefined,box:Rect,targets:readonly Target[],centersOnly:boolean,view:Rect,zoom:number):Aligned[]{
  const aligned=(i:Anchor,n:number,source=i)=>targets.filter(t=>supportsPair(t,source,i)&&Math.abs(value(t.bounds,axis,i)-n)<1e-7);
  const primary=match?.kind==="alignment"?{source:match.source,edge:match.edge,at:match.at,peers:aligned(match.edge,match.at,match.source)}:undefined;
  if(centersOnly||primary&&primary.source!==primary.edge||(box.max[axis]-box.min[axis])*zoom<24)return primary?[primary]:[];
  const lines:Aligned[]=[];
  for(const i of anchors){
    const at=value(box,axis,i);
    if(at<view.min[axis]||at>view.max[axis])continue;
    const peers=aligned(i,at);
    if(peers.length)lines.push({source:i,edge:i,at,peers});
  }
  const first=lines[0],last=lines.at(-1);
  if(first?.source===0&&last?.source===2){
    // Counts may only be combined for the exact same set of references.
    if(first.peers.length===last.peers.length&&first.peers.every((peer,i)=>last.peers[i]===peer))
      first.paired=last.paired=true;
    return [first,last];
  }
  let best=primary;
  for(const line of lines)if(!best||line.peers.length>best.peers.length||
    line.peers.length===best.peers.length&&line.source<best.source)best=line;
  return best?[best]:[];
}

// Compare the full boxes, not the visible strip left by clipping or a blocker.
// Allow slight imperfections in an existing row, at most four world units
// and never more than the edge-snap distance or half the smaller box.
function extendLines(lines:RowLine[],across:Axis,box:Rect){
  const next:RowLine[]=[];
  for(const line of lines){
    const at=value(box,across,line.anchor),min=Math.min(line.min,at),max=Math.max(line.max,at);
    const tolerance=Math.min(line.tolerance,(box.max[across]-box.min[across])/2);
    if(max-min<=tolerance)next.push({anchor:line.anchor,min,max,tolerance});
  }
  return next;
}
function rowLines(across:Axis,box:Rect,a:Rect,b:Rect,zoom:number){
  const tolerance=Math.min(4,ALIGN_ACQUIRE/zoom,(box.max[across]-box.min[across])/2);
  const lines=anchors.map(anchor=>{
    const at=value(box,across,anchor);
    return {anchor,min:at,max:at,tolerance};
  });
  return extendLines(extendLines(lines,across,a),across,b);
}

/** Sweep the cross-axis edges of the visible neighbors. In each band, the
 * nearest two facing edges on either side suffice for all three placements. */
function spacingMatches(axis:Axis,box:Rect,targets:readonly Target[],view:Rect,zoom:number,
    consider:(m:SpacingMatch,neighbor:Neighbor,lines:RowLine[])=>void,projected=box){
  if(targets.length<2)return;
  const across=other(axis),min=Math.max(view.min[across],projected.min[across]),max=Math.min(view.max[across],projected.max[across]);
  if(min>=max)return;
  const before:Target[]=[],after:Target[]=[],center=value(box,axis,1);
  for(const t of targets){
    if(t.frame)continue;
    const b=t.bounds;
    if(Math.max(b.min[across],min)>=Math.min(b.max[across],max)||b.min[axis]>view.max[axis]||b.max[axis]<view.min[axis])continue;
    (value(b,axis,1)<center?before:after).push(t);
  }
  if(before.length+after.length<2)return;
  const byEdge=(edge:"min"|"max")=>(a:Target,b:Target)=>a.bounds[edge][axis]-b.bounds[edge][axis]||(a.id<b.id?-1:a.id>b.id?1:0);
  const ordered=before.sort(byEdge("max")).concat(after.sort(byEdge("min")));
  const events:{at:number;rank:number;enter:boolean}[]=[];
  for(const [rank,{bounds}] of ordered.entries()){
    events.push({at:Math.max(min,bounds.min[across]),rank,enter:true},{at:Math.min(max,bounds.max[across]),rank,enter:false});
  }
  events.sort((a,b)=>a.at-b.at);
  const size=box.max[axis]-box.min[axis];
  function add(first:Target|undefined,second:Target|undefined,slot:Slot,lane:Span,neighbor:Neighbor,opposite?:Target){
    if(!first||!second)return;
    const a=first.bounds,b=second.bounds;
    const space=b.min[axis]-a.max[axis],gap=slot==="between"?(space-size)/2:space;
    if(!(gap>0))return;
    const source=slot==="before"?2:0;
    const at=slot==="before"?a.min[axis]-gap:slot==="between"?a.max[axis]+gap:b.max[axis]+gap;
    const delta=at-value(box,axis,source);
    if(Math.abs(delta)*zoom>PRECISE_RELEASE)return;
    if(opposite&&(slot==="after"?opposite.bounds.min[axis]<at+size:opposite.bounds.max[axis]>at-size))return;
    const lines=rowLines(across,projected,a,b,zoom);
    if(lines.length)consider({kind:"spacing",first,second,slot,gap,lane,source,at,delta},neighbor,lines);
  }
  const active:number[]=[];
  for(let i=0;i<events.length;){
    const start=events[i].at;
    do{
      const {rank,enter}=events[i++],index=lowerBound(active,rank);
      if(enter)active.splice(index,0,rank);else active.splice(index,1);
    }while(i<events.length&&events[i].at===start);
    if(i===events.length||active.length<2)continue;
    const split=lowerBound(active,before.length),lane={min:start,max:events[i].at};
    // Neighbors -1 and 0 face the moving box. Keep off-row objects in
    // the sweep so they can still block an otherwise valid ruler.
    const neighbor:Neighbor=index=>ordered[active[split+index]];
    const left=neighbor(-1),right=neighbor(0);
    add(neighbor(-2),left,"after",lane,neighbor,right);
    add(left,right,"between",lane,neighbor);
    add(right,neighbor(1),"before",lane,neighbor,left);
  }
}

/** Measure the actual pose. Follow adjacent edges in each clear strip before
 * placing the ruler, so a narrower aligned box can extend the same run. */
function measuredSpacing(axis:Axis,box:Rect,targets:readonly Target[],view:Rect,zoom:number){
  let result:{match:SpacingMatch;gaps:Gap[]}|undefined;
  const across=other(axis);
  spacingMatches(axis,box,targets,view,zoom,(match,neighbor,common)=>{
    const {first,second,slot,gap}=match;
    if(Math.abs(match.delta)>1e-7)return;
    const a=first.bounds,b=second.bounds;
    const [start,middle,end]=slot==="before"?[box,a,b]:slot==="between"?[a,box,b]:[a,b,box];
    const gaps:Gap[]=[{from:start.max[axis],to:middle.min[axis],targetId:first.id},
      {from:middle.max[axis],to:end.min[axis],targetId:second.id}];
    const index=slot==="before"?0:slot==="between"?-1:-2;
    for(const before of [true,false]){
      let cursor=before?start.min[axis]:end.max[axis];
      for(let k=before?index-1:index+2;;k+=before?-1:1){
        const target=neighbor(k);
        if(!target)break;
        const {bounds,id}=target;
        const from=before?bounds.max[axis]:cursor,to=before?cursor:bounds.min[axis];
        if(from<view.min[axis]||to>view.max[axis]||Math.abs(to-from-gap)>1e-7)break;
        const next=extendLines(common,across,bounds);
        if(!next.length)break;
        common=next;
        const segment={from,to,targetId:id};
        if(before)gaps.unshift(segment);else gaps.push(segment);
        cursor=before?bounds.min[axis]:bounds.max[axis];
      }
    }
    if(!result||gaps.length>result.gaps.length||gaps.length===result.gaps.length&&preferred(match,result.match))
      result={match,gaps};
  });
  return result;
}

/** Exists only for one ordinary drag. All coordinates are in world space.
 * The raw pose always comes from the initial grab, including after bypass. */
export class DragAlignment{
  private held:Matches={};
  private sample?:{box:Rect;targets:readonly Target[];centersOnly:boolean};
  guides:readonly AlignmentGuide[]=[];
  private source:Rect;
  private viewport:Rect;
  private zoom:number;
  private query:Query;
  private region?:SnapRegion;
  private priorArea?:Rect;
  constructor(source:Rect,viewport:Rect,zoom:number,query:Query,region?:SnapRegion){
    this.source=source;this.viewport=viewport;this.zoom=zoom;this.query=query;this.region=region;
  }
  private candidates(axis:Axis,box:Rect,raw:Point,targets:readonly Target[],centersOnly:boolean,grid?:CanvasGrid,area?:Rect){
    const prior=this.held[axis],across=other(axis),view=this.viewport,z=this.zoom;
    let best:Match|undefined,latch:Match|undefined;
    const consider=(match:Match)=>{
      // Keep coincident guides, but never pull a snapped axis off the visible grid.
      if(grid&&(axis==="y"||grid.pattern!=="lines")&&match.delta!==0)return;
      const held=sameMatch(match,prior),sameAnchor=match.kind==="alignment"&&match.source===match.edge;
      const acquire=sameAnchor?ALIGN_ACQUIRE:PRECISE_ACQUIRE,release=sameAnchor?ALIGN_RELEASE:PRECISE_RELEASE;
      const distance=Math.abs(match.delta)*z;
      if(distance>(held?release:acquire)||match.at<view.min[axis]||match.at>view.max[axis]||
        (!held&&!centersOnly&&!raw[axis]&&match.delta!==0))return;
      // moveObjects commits a whole-world-unit translation. Never promise equal
      // gutters it cannot produce, or show an alignment line visibly off the object.
      const initial=value(this.source,axis,match.source),offset=match.at-initial;
      const roundoff=8*Number.EPSILON*Math.max(1,Math.abs(initial),Math.abs(match.at));
      const tolerance=match.kind==="spacing"?roundoff:Math.max(roundoff,.5/z);
      const move=roundWorld(offset);
      if(Math.abs(offset-move)>tolerance)return;
      // Discard an impossible snap on this axis before it can suppress a
      // valid alignment along the other edge of the section.
      if(area&&(this.source.min[axis]+move<area.min[axis]||this.source.max[axis]+move>area.max[axis]))return;
      if(held&&(!latch||preferred(match,latch)))latch=match;
      if(!best||preferred(match,best))best=match;
    };
    const candidates=centersOnly?centerAnchor:anchors;
    for(const target of targets){
      if(apart(box,target.bounds,axis)*z>ALIGN_RELEASE)continue;
      const acrossGap=apart(box,target.bounds,across);
      for(const i of candidates)for(const j of candidates){
        if(!supportsPair(target,i,j))continue;
        const at=value(target.bounds,axis,j),delta=at-value(box,axis,i);
        if(Math.abs(delta)*z<=ALIGN_RELEASE)consider({kind:"alignment",target,source:i,edge:j,at,delta,acrossGap});
      }
    }
    const alignment=pick(best,latch,z);
    return {alignment,withSpacing(projected:Rect){
      if(centersOnly||grid&&(axis==="y"||grid.pattern!=="lines"))return alignment;
      spacingMatches(axis,box,targets,view,z,consider,projected);
      return pick(best,latch,z);
    }};
  }
  private placement(box:Rect,raw:Point,targets:readonly Target[],centersOnly:boolean,grid?:CanvasGrid,area?:Rect){
    // An active drag can be back in its original grid cell. Drop all locks
    // without moving it, but still measure the exact gaps at that position.
    if(!raw.x&&!raw.y){this.held={};return raw;}
    const x=this.candidates("x",box,raw,targets,centersOnly,grid,area);
    const y=this.candidates("y",box,raw,targets,centersOnly,grid,area);
    const travel=(axis:Axis,match?:Match)=>match?match.at-value(this.source,axis,match.source):raw[axis];
    // A held perpendicular edge may be well away from the pointer. Test
    // spacing in that row, keeping distances along the drag axis unrounded.
    const projected=shifted(this.source,gridPoint({x:travel("x",x.alignment),y:travel("y",y.alignment)}));
    this.held={x:x.withSpacing(projected),y:y.withSpacing(projected)};
    const delta={x:travel("x",this.held.x),y:travel("y",this.held.y)};
    if(this.held.x?.kind==="spacing"&&this.held.y?.kind==="spacing"){
      // Simultaneous gaps can change each other's row. Retain the original
      // edge choice on an axis whose spacing no longer fits.
      const final=shifted(this.source,gridPoint(delta));
      for(const axis of axes){
        const match=this.held[axis]!,across=other(axis);
        if(match.kind==="spacing"&&(!rowLines(across,final,match.first.bounds,match.second.bounds,this.zoom).length||
            Math.max(match.lane.min,final.min[across])>=Math.min(match.lane.max,final.max[across]))){
          this.held[axis]=axis==="x"?x.alignment:y.alignment;
          delta[axis]=travel(axis,this.held[axis]);
        }
      }
    }
    return delta;
  }
  private targetSpan(box:Rect,axis:Axis):Span{
    const pad=ALIGN_ACQUIRE/this.zoom,view=this.viewport,prior=this.held[axis];
    let min=box.min[axis]-pad,max=box.max[axis]+pad;
    // Extend the search only toward a held guide when it is outside the entry band.
    if(prior?.kind==="alignment"&&Math.abs(prior.at-value(box,axis,prior.source))*this.zoom<=ALIGN_RELEASE){
      min=Math.min(min,prior.at);max=Math.max(max,prior.at);
    }
    return {min:Math.max(view.min[axis],min),max:Math.min(view.max[axis],max)};
  }
  resolve(raw:Point,bypass=false,centersOnly=false,grid?:CanvasGrid,editingGroup?:Id):Point{
    this.guides=[];this.sample=undefined;
    const box=shifted(this.source,raw),view=this.viewport;
    if(bypass||!Number.isFinite(raw.x)||!Number.isFinite(raw.y)||
      apart(box,view,"x")||apart(box,view,"y")){
      this.held={};return raw;
    }
    // Classify the unsnapped selection, never the previous snapped pose or the
    // grab point. A fast move can skip the entire crossing in one pointer event.
    const area=this.region?.(shifted(this.source,gridPoint(raw)));
    if(area!==this.priorArea)this.held={};
    if(area===null)return raw;
    this.priorArea=area;
    const horizontal=this.targetSpan(box,"x"),vertical=this.targetSpan(box,"y");
    const region={min:{x:horizontal.min,y:vertical.min},max:{x:horizontal.max,y:vertical.max}};
    // A target only has to be near on the axis being aligned.
    const row={min:{x:view.min.x,y:region.min.y},max:{x:view.max.x,y:region.max.y}};
    const column={min:{x:region.min.x,y:view.min.y},max:{x:region.max.x,y:view.max.y}};
    const targets=this.query(region,[row,column],area,editingGroup);
    const delta=this.placement(box,raw,targets,centersOnly,grid,area);
    const final=shifted(this.source,gridPoint(delta));
    if(this.region?.(final)!==area){this.held={};return raw;}
    this.guides=this.describe(final,targets,centersOnly,this.held);
    if(this.guides.length)this.sample={box:final,targets,centersOnly};
    return delta;
  }
  /** Avoidance can shorten a drag, push references or ease them back. Reuse
   * the gesture's bounded candidate list, without changing its locks or pose. */
  displayedGuides(correction:Point,offset:(id:Id)=>Point|undefined):readonly AlignmentGuide[]{
    if(!this.sample||!this.guides.length)return [];
    const {box,targets,centersOnly}=this.sample,final=shifted(box,correction);
    if(this.region?.(final)!==this.priorArea)return [];
    const visible:Target[]=[],locks:Matches={};
    for(const target of targets){
      const d=offset(target.id);
      const next=d?{...target,bounds:shifted(target.bounds,d)}:target;
      if(d&&(this.region?.(next.bounds)!==this.priorArea||apart(next.bounds,this.viewport,"x")||apart(next.bounds,this.viewport,"y")))continue;
      visible.push(next);
      for(const axis of axes){
        const lock=this.held[axis];
        if(lock?.kind!=="alignment"||lock.target!==target)continue;
        const at=value(next.bounds,axis,lock.edge);
        if(Math.abs(at-value(final,axis,lock.source))<1e-7&&at>=this.viewport.min[axis]&&at<=this.viewport.max[axis])
          locks[axis]={...lock,at,target:next};
      }
    }
    return this.describe(final,visible,centersOnly,locks);
  }
  private describe(final:Rect,targets:readonly Target[],centersOnly:boolean,locks:Matches):AlignmentGuide[]{
    const view=this.viewport;
    // A guide describes painted geometry, even when it coincides with a
    // grid point or a rounded position outside the pointer's acquisition band.
    const measured=centersOnly?undefined:{
      x:measuredSpacing("x",final,targets,view,this.zoom),y:measuredSpacing("y",final,targets,view,this.zoom)};
    const lines:Record<Axis,Aligned[]>={x:[],y:[]};
    for(const axis of axes){
      const match=locks[axis];
      if(match||measured?.x||measured?.y)lines[axis]=alignedLines(axis,match,final,targets,centersOnly,view,this.zoom);
    }
    const rulers:SpacingGuide[]=[];
    for(const axis of axes){
      const row=measured?.[axis];
      if(!row)continue;
      const {match,gaps}=row,across=other(axis);
      const placement=rulerPlacement(across,match,final,view,this.zoom,lines[across]);
      const label=String(Number(match.gap.toFixed(2)));
      for(const gap of gaps)rulers.push({kind:"spacing",axis,...placement,...gap,label});
    }
    const guides:AlignmentGuide[]=[];
    for(const axis of axes)for(const {source,edge,at,peers,paired} of lines[axis]){
      const match=locks[axis];
      const across=other(axis),margin=paired||peers.some(peer=>peer.frame)?0:4/this.zoom;
      let from=final.min[across],to=final.max[across];
      for(const {bounds} of peers){from=Math.min(from,bounds.min[across]);to=Math.max(to,bounds.max[across]);}
      from=Math.max(view.min[across],from-margin);to=Math.min(view.max[across],to+margin);
      const target=match?.kind==="alignment"&&peers.includes(match.target)?match.target:peers[0];
      if(from<=to)guides.push({kind:"alignment",axis,at,from,to,targetId:target.id,
        source,edge,...(paired&&{paired}),count:peers.length+1,runs:alignmentRuns(axis,at,from,to,final,targets,rulers,this.zoom,paired)});
    }
    return [...guides,...rulers];
  }
}
