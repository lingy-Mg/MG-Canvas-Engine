import {isDirectionalMindLayout,type Id,type MindMap,type MindSummary} from "../core/document.ts";
import type {Box,Point,Rect} from "../core/geometry.ts";
import {segmentDistance,type PathSegment} from "../core/path-geometry.ts";
import {center} from "../core/similarity.ts";
import {layoutIndex,layoutMap,mapLocalPoint,parentIndex,type LocalTopic} from "../features/mindmap-layout.ts";
import {estimatedTextWidth,textRows} from "../features/text-layout.ts";
import {inkWidth,nodeFont,topicMeasureContext} from "../platform/text-metrics.ts";

type Side="left"|"right";
type Rows=readonly LocalTopic[];
type Proxy=Readonly<{topicId:Id;count:number;box:Box}>;
/** All points are in the same scaled local space as layoutMap, before moving or rotating the map. */
export type SummaryLayout=Readonly<{
  summary:MindSummary;side:Side;box:Box;lines:readonly string[];bounds:Rect;
  paths:readonly (readonly PathSegment[])[];dots:readonly Point[];proxies:readonly Proxy[];
}>;
export type SummaryHit=Readonly<{layout:SummaryLayout;part:"title"|"line"|"proxy";topicId?:Id}>;

type Source={row:LocalTopic;side:Side};
// A folded ancestor may stand in for several sources. Never substitute its ID in the document.
function resolver(map:MindMap,rows:Rows){
  const visible=layoutIndex(rows),hidden=new Map<Id,Source>();
  let rootSides:Map<Id,Side>|undefined;
  return (id:Id):Source|undefined=>{
    if(id===map.rootId||!map.topics[id])return;
    const known=hidden.get(id);
    if(known)return known;
    const trail:Id[]=[];
    let row=visible.get(id),key=id;
    while(!row){
      trail.push(key);
      const parent=parentIndex(map).get(key);
      if(!parent)return;
      const prior=hidden.get(parent);
      if(prior){for(const k of trail)hidden.set(k,prior);return prior;}
      key=parent;
      row=visible.get(key);
    }
    if(row.scopeLayout&&!isDirectionalMindLayout(row.scopeLayout))return;
    let side=row.outerSide??row.side;
    if(key===map.rootId){
      if(!rootSides){
        rootSides=new Map();
        map.topics[map.rootId].childIds.forEach((child,i)=>{
          const direction=map.layout==="balanced"?map.topics[child].side??(i%2?"left":"right"):map.layout;
          if(direction==="left"||direction==="right")rootSides!.set(child,direction);
        });
      }
      side=rootSides.get(trail.at(-1)!)??side;
    }
    const source={row,side};
    for(const k of trail)hidden.set(k,source);
    return source;
  };
}

export function summarySide(map:MindMap,ids:readonly Id[],rows=layoutMap(map)):Side|undefined{
  if(!isDirectionalMindLayout(map.layout)||!ids.length)return;
  const resolve=resolver(map,rows);
  let side:Side|undefined;
  for(const id of ids){
    const source=resolve(id);
    if(!source||side&&side!==source.side)return;
    side=source.side;
  }
  return side;
}

export function measureSummary(summary:MindSummary,scale:number){
  const context=topicMeasureContext(),size=16;
  if(context)context.font=nodeFont(size,600);
  const measure=context?(value:string)=>inkWidth(context.measureText(value)):undefined;
  const lines=textRows(summary.text,194,size,{measure,wordWrap:true});
  let width=84;
  for(const line of lines)width=Math.max(width,measure?measure(line):estimatedTextWidth(line,size));
  const count=lines.length+Number(summary.topicIds.length<2);
  return {lines,width:(Math.ceil(width)+26)*scale,height:Math.max(44,Math.ceil(count*size*1.35)+16)*scale};
}

type Entry={row:LocalTopic;hidden:number;y:number;port:number;badgeY?:number;above?:number;below?:number};
type Run={first:Entry;last:Entry;edge:number;port:number;leadY:number};
type Plan={summary:MindSummary;side:Side;entries:Entry[];mid:number};
const cy=(row:LocalTopic)=>row.box.at.y+row.box.height/2;
const edge=(row:LocalTopic,sign:number)=>sign===1?row.box.at.x+row.box.width:-row.box.at.x;
const leaf=(row:LocalTopic)=>row.topic.collapsed||!row.topic.childIds.length;

function plansFor(map:MindMap,rows:Rows){
  const plans:Plan[]=[],resolve=resolver(map,rows);
  for(const summary of map.summaries!){
    const entries:Entry[]=[],folded=new Map<Id,Entry>();
    let side:Side|undefined;
    for(const id of summary.topicIds){
      const source=resolve(id);
      if(!source||side&&source.side!==side){side=undefined;break;}
      side=source.side;
      const {row}=source,ancestor=row.topic.id;
      if(id!==ancestor&&folded.has(ancestor)){folded.get(ancestor)!.hidden++;continue;}
      const entry={row,hidden:Number(id!==ancestor),y:cy(row),port:0};
      if(entry.hidden)folded.set(ancestor,entry);
      entries.push(entry);
    }
    if(!side&&summary.topicIds.length)continue;
    entries.sort((a,b)=>a.y-b.y);
    const mid=entries.length?(entries[0].y+entries.at(-1)!.y)/2:(summary.anchor?.y??0)*(map.scale??1);
    plans.push({summary,side:side??((summary.anchor?.x??0)<0?"left":"right"),entries,mid});
  }
  return plans;
}

// Use final title order. A third coincident title can land above the first two.
function assignPorts(slots:readonly {entries:Entry[];y:number}[],scale:number){
  const attachments=new Map<LocalTopic,Entry[]>();
  for(const plan of [...slots].sort((a,b)=>a.y-b.y))for(const entry of plan.entries){
    const group=attachments.get(entry.row);
    if(group)group.push(entry);
    else attachments.set(entry.row,[entry]);
  }
  for(const [row,group] of attachments)if(group.length>1){
    const step=Math.min(9*scale,row.box.height*.66/(group.length-1));
    group.forEach((entry,i)=>{
      entry.port=i;
      entry.y+=step*(i-(group.length-1)/2);
      // A brace ending on a shared source must leave room for the next leader.
      if(i>0)entry.above=step/3;
      if(i+1<group.length)entry.below=step/3;
    });
  }
}

// Merge occupied bands only if even the smallest next item cannot fit between
// them. Keep exact-fit gaps open and retain the original edges for taller labels.
class VerticalSpace{
  private readonly spans:{top:number;bottom:number}[]=[];
  private readonly gap:number;
  private readonly minimumHalf:number;
  constructor(gap:number,minimumHeight:number){this.gap=gap;this.minimumHalf=minimumHeight/2;}
  private first(y:number,half:number){
    let start=0,end=this.spans.length;
    while(start<end){
      const mid=(start+end)>>1;
      if(this.spans[mid].bottom+this.gap+half<=y)start=mid+1;else end=mid;
    }
    return start;
  }
  reserve(y:number,height:number){
    const {spans,gap,minimumHalf:half}=this;
    let top=y-height/2,bottom=top+height;
    const start=this.first(top-gap-half,half);
    let end=start;
    while(end<spans.length&&spans[end].top-gap-half<bottom+gap+half){
      top=Math.min(top,spans[end].top);
      bottom=Math.max(bottom,spans[end].bottom);
      end++;
    }
    if(start===spans.length)spans.push({top,bottom});
    else spans.splice(start,end-start,{top,bottom});
  }
  place(at:number,height:number){
    const {spans,gap}=this,half=height/2,i=this.first(at,half);
    let y=at;
    if(i<spans.length&&at>spans[i].top-gap-half){
      let above=spans[i].top-gap-half,below=spans[i].bottom+gap+half;
      for(let j=i-1;j>=0&&spans[j].bottom+gap+half>above;j--)above=spans[j].top-gap-half;
      for(let j=i+1;j<spans.length&&spans[j].top-gap-half<below;j++)below=spans[j].bottom+gap+half;
      y=at-above<below-at?above:below;
    }
    this.reserve(y,height);
    return y;
  }
}

function planSlots(rows:Rows,plans:Plan[],side:Side,scale:number,sign:number){
  const previous=new Map<LocalTopic,LocalTopic>(),last=new Map<Id,LocalTopic>();
  const subtree=new Map<Id,{top:number;bottom:number}>();
  for(const row of rows){
    subtree.set(row.topic.id,{top:row.box.at.y,bottom:row.box.at.y+row.box.height});
    if(!row.parent||(row.outerSide??row.side)!==side)continue;
    const prior=last.get(row.parent);
    if(prior)previous.set(row,prior);
    last.set(row.parent,row);
  }
  // Parent nodes cannot send a horizontal leader straight through their own children.
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i],parent=row.parent&&subtree.get(row.parent);
    if(!parent)continue;
    const child=subtree.get(row.topic.id)!;
    parent.top=Math.min(parent.top,child.top);
    parent.bottom=Math.max(parent.bottom,child.bottom);
  }
  const labels=plans.length>1?new VerticalSpace(12*scale,44*scale):undefined,folded:Entry[]=[];
  const slots=plans.map(({summary,entries,mid})=>{
    const {width,height,lines}=measureSummary(summary,scale);
    const desired=mid+(summary.offsetY??0)*scale;
    const y=labels?.place(desired,height)??desired;
    return {summary,entries,mid,width,height,lines,y,runs:[] as Run[],low:y-height/2,high:y+height/2};
  });
  // A single range only shares a port when an ancestor and its hidden descendants coincide.
  if(slots.length>1||slots[0].entries.some(entry=>entry.hidden))assignPorts(slots,scale);
  for(const slot of slots){
    const {entries,runs,mid}=slot;
    for(const entry of entries){
      const {top,bottom}=subtree.get(entry.row.topic.id)!;
      slot.low=Math.min(slot.low,top-4*scale);slot.high=Math.max(slot.high,bottom+4*scale);
      const prior=runs.at(-1),row=entry.row;
      if(prior&&!entry.hidden&&!prior.last.hidden&&leaf(row)&&leaf(prior.last.row)&&previous.get(row)===prior.last.row){
        prior.last=entry;
        prior.edge=Math.max(prior.edge,edge(row,sign));
        prior.port=Math.max(prior.port,entry.port);
        prior.leadY=(prior.first.y+entry.y)/2;
      }else{
        const leadY=leaf(row)?entry.y:entry.y<=mid?top-3*scale:bottom+3*scale;
        runs.push({first:entry,last:entry,edge:edge(row,sign),port:entry.port,leadY});
      }
      if(entry.hidden)folded.push(entry);
    }
  }
  if(folded.length)placeFolded(slots,folded,scale);
  return slots;
}
type Slots=ReturnType<typeof planSlots>;
function placeFolded(slots:Slots,folded:Entry[],scale:number){
  // Keep the badge column clear of every horizontal leader, including bracket tips.
  const badges=new VerticalSpace(6*scale,30*scale);
  for(const slot of slots)for(const run of slot.runs)
    if(!run.first.hidden)badges.reserve(run.leadY,6*scale);
  folded.sort((a,b)=>a.y-b.y);
  const centers=folded.map(entry=>badges.place(entry.y,30*scale)).sort((a,b)=>a-b);
  folded.forEach((entry,i)=>entry.badgeY=centers[i]);
  for(const slot of slots)for(const {badgeY} of slot.entries)if(badgeY!==undefined){
    slot.low=Math.min(slot.low,badgeY-15*scale);slot.high=Math.max(slot.high,badgeY+15*scale);
  }
}
function summaryBands(rows:Rows,slots:Slots,sign:number,scale:number){
  // Only vertically overlapping ranges need common columns. A folded or
  // very deep branch elsewhere must not push every title outwards.
  type Band={low:number;high:number;outer:number;brace:number;fold:boolean;members:typeof slots};
  const bands:Band[]=[];
  for(const slot of [...slots].sort((a,b)=>a.low-b.low)){
    let band=bands.at(-1);
    if(!band||slot.low>band.high+6*scale){
      band={low:slot.low,high:slot.high,outer:0,brace:0,fold:false,members:[]};
      bands.push(band);
    }
    band.members.push(slot);
    band.high=Math.max(band.high,slot.high);
    for(const run of slot.runs){
      if(run.first.hidden)band.fold=true;
      if(run.first!==run.last)band.brace=Math.max(band.brace,run.edge+(34+run.port*24)*scale);
    }
  }
  for(const row of rows){
    const top=row.box.at.y,bottom=top+row.box.height;
    let i=0,end=bands.length;
    while(i<end){
      const mid=(i+end)>>1;
      if(bands[mid].high<top)i=mid+1;else end=mid;
    }
    for(;i<bands.length&&bands[i].low<=bottom;i++)bands[i].outer=Math.max(bands[i].outer,edge(row,sign));
  }
  return bands;
}

function layoutSide(rows:Rows,plans:Plan[],side:Side,scale:number,result:Map<MindSummary,SummaryLayout>){
  if(!plans.length)return;
  // Work outwards in positive x on both sides. Mirror coordinates only as shapes are emitted.
  const sign=side==="right"?1:-1;
  const p=(x:number,y:number):Point=>({x:sign*x,y});
  const frame=(left:number,y:number,width:number,height:number):Box=>({
    at:p(left+(sign===1?0:width),y-height/2),width,height,rotation:0
  });
  const slots=planSlots(rows,plans,side,scale,sign);
  const bands=summaryBands(rows,slots,sign,scale);
  for(const band of bands)for(const {summary,runs,width,height,lines,y} of band.members){
    const outer=Math.max(band.outer,band.brace-8*scale);
    const rail=band.fold?outer+118*scale:Math.max(band.outer,band.brace-38*scale);
    const left=summary.anchor?summary.anchor.x*sign*scale-width/2:rail+112*scale;
    const box=frame(left,y,width,height);
    const paths:PathSegment[][]=[],dots:Point[]=[],proxies:Proxy[]=[];
    const junction=p(left-18*scale,y);
    function join(x:number,fromY:number){
      const start=Math.max(x,rail+38*scale),half=(start+left-18*scale)/2;
      const path:PathSegment[]=[];
      if(x<start)path.push({from:p(x,fromY),to:p(start,fromY)});
      path.push({from:p(start,fromY),to:junction,controls:{c1:p(half,fromY),c2:p(half,y)}});
      paths.push(path);
    }
    for(const {first,last,edge:boundary,port,leadY} of runs){
      const {row}=first;
      if(first.hidden){
        const py=first.badgeY!;
        const badge=frame(outer+16*scale,py,94*scale,30*scale);
        proxies.push({topicId:row.topic.id,count:first.hidden,box:badge});
        paths.push([{from:p(boundary+3*scale,first.y),to:p(outer+6*scale,first.y)},
          {from:p(outer+6*scale,first.y),to:p(outer+16*scale,py)}]);
        join(outer+110*scale,py);
      }else if(first!==last){
        const a=boundary+(12+port*24)*scale,b=a+11*scale,c=b+11*scale;
        const top=first.y-Math.min(first.above??16*scale,row.box.height/2);
        const bottom=last.y+Math.min(last.below??16*scale,last.row.box.height/2);
        const middle=leadY,r=Math.min(11*scale,(bottom-top)/4);
        paths.push([
          {from:p(a,top),to:p(b,top+r),controls:{c1:p(b,top),c2:p(b,top+r*.5)}},
          {from:p(b,top+r),to:p(b,middle-r)},
          {from:p(b,middle-r),to:p(c,middle),controls:{c1:p(b,middle-r*.5),c2:p(b,middle)}},
          {from:p(c,middle),to:p(b,middle+r),controls:{c1:p(b,middle),c2:p(b,middle+r*.5)}},
          {from:p(b,middle+r),to:p(b,bottom-r)},
          {from:p(b,bottom-r),to:p(a,bottom),controls:{c1:p(b,bottom-r*.5),c2:p(b,bottom)}},
        ]);
        join(c,middle);
      }else{
        const x=boundary+8*scale;
        dots.push(p(x,first.y));
        if(leaf(row))join(x,first.y);
        else{
          const turn=x+5*scale;
          paths.push([{from:p(x,first.y),to:p(turn,first.y)},{from:p(turn,first.y),to:p(turn,leadY)}]);
          join(turn,leadY);
        }
      }
    }
    if(runs.length)paths.push([{from:junction,to:p(left,y)}]);
    // The bezier hull contains the complete stroke. Include dot radii and a small antialiasing margin.
    let minX=box.at.x,minY=box.at.y,maxX=box.at.x+box.width,maxY=box.at.y+box.height;
    function include({x,y}:Point){
      minX=Math.min(minX,x);minY=Math.min(minY,y);
      maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
    }
    for(const path of paths)for(const {from,to,controls} of path){
      include(from);include(to);
      if(controls){include(controls.c1);include(controls.c2);}
    }
    for(const {box} of proxies){include(box.at);include({x:box.at.x+box.width,y:box.at.y+box.height});}
    const pad=4*scale,bounds={min:{x:minX-pad,y:minY-pad},max:{x:maxX+pad,y:maxY+pad}};
    result.set(summary,{summary,side,box,lines,paths,dots,proxies,bounds});
  }
}

const cache=new WeakMap<Rows,{source:MindMap["summaries"];layouts:readonly SummaryLayout[]}>();
export function layoutMindSummaries(map:MindMap,rows:Rows=layoutMap(map)):readonly SummaryLayout[]{
  if(!map.summaries?.length||!isDirectionalMindLayout(map.layout))return [];
  const cached=cache.get(rows);
  if(cached?.source===map.summaries)return cached.layouts;
  const active=rows.some(row=>"retiring" in row&&row.retiring)?rows.filter(row=>!("retiring" in row&&row.retiring)):rows;
  const plans=plansFor(map,active),result=new Map<MindSummary,SummaryLayout>();
  for(const side of ["left","right"] as const)layoutSide(active,plans.filter(plan=>plan.side===side),side,map.scale??1,result);
  const layouts=plans.map(plan=>result.get(plan.summary)!);
  cache.set(rows,{source:map.summaries,layouts});
  return layouts;
}

export function summaryAnchor(map:MindMap,id:Id):Point|undefined{
  const layout=layoutMindSummaries(map).find(item=>item.summary.id===id);
  if(!layout)return;
  const {x,y}=center(layout.box),scale=map.scale??1;
  return {x:x/scale,y:y/scale};
}

export function hitSummaryLayouts(layouts:readonly SummaryLayout[],point:Point,margin:number):SummaryHit|undefined{
  const {x,y}=point;
  const inside=({at,width,height}:Box)=>x>=at.x&&x<=at.x+width&&y>=at.y&&y<=at.y+height;
  const area={min:point,max:point};
  let line:SummaryHit|undefined,distance=margin;
  for(let i=layouts.length-1;i>=0;i--){
    const layout=layouts[i],{min,max}=layout.bounds;
    if(x<min.x-margin||x>max.x+margin||y<min.y-margin||y>max.y+margin)continue;
    if(inside(layout.box))return {layout,part:"title"};
    for(const proxy of layout.proxies)if(inside(proxy.box))return {layout,part:"proxy",topicId:proxy.topicId};
    for(const path of layout.paths)for(const segment of path){
      const d=segmentDistance(segment,area,distance);
      if(d<distance||!line&&d===distance){line={layout,part:"line"};distance=d;}
    }
  }
  return line;
}

export function hitMindSummary(map:MindMap,world:Point,margin:number,rows:Rows=layoutMap(map)):SummaryHit|undefined{
  return hitSummaryLayouts(layoutMindSummaries(map,rows),mapLocalPoint(map,world),margin/(map.boardTransform?.scale??1));
}
