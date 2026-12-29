import type {Id} from "../core/document.ts";
import type {Box,Point} from "../core/geometry.ts";
import type {TopicRef} from "../features/mindmap.ts";
import {timelineDateAt} from "../features/mindmap-timeline.ts";
import type {TimelineAxis} from "../features/mindmap-timeline.ts";
import {timelineTickAt,type TimelineGrip,type TimelineTick} from "../features/timeline-drag.ts";
import type {DrawGroup,Scene,SceneHit} from "./board.ts";
import {localPoint,topicPlacement} from "./topic-placement.ts";

export type TimelineTarget=TopicRef&({kind:"edit"}|{kind:"add";date?:string;endDate?:string});
export type TimelinePick={target:TimelineTarget;grip?:TimelineGrip};
export type TimelineTrack={
  rootId:Id;along:"x"|"y";cross:number;offset:number;scale:number;axis?:TimelineAxis;
  rails:{start:number;end:number}[];marks:{at:number;cross?:number;topicId:Id;radius?:number}[];ticks:TimelineTick[];
  bars:{box:Box;topicId:Id;start:number;end:number}[];
};
const picks=new WeakMap<DrawGroup,{tracks:readonly TimelineTrack[];dates:ReadonlyMap<Id,Box>}>();

export function registerTimelinePicks(group:DrawGroup,tracks:readonly TimelineTrack[],dates:ReadonlyMap<Id,Box>){
  picks.set(group,{tracks,dates});
}

function inside({x,y}:Point,{at,width,height}:Box){
  return x>=at.x&&x<=at.x+width&&y>=at.y&&y<=at.y+height;
}

function hitBar(track:TimelineTrack,point:Point,tolerance:number,mapId:Id):TimelinePick|undefined{
  const {along,axis,offset}=track,position=point[along];
  if(axis)for(const {box,topicId,start,end} of track.bars){
    if(!inside(point,box))continue;
    const edge=tolerance*1.5,resizable=end-start>=3*edge;
    const mode=!resizable?"move":position<=start+edge?"start":position>=end-edge?"end":"move";
    const middle=along==="x"?box.at.y+box.height/2:box.at.x+box.width/2;
    return {target:{kind:"edit",mapId,topicId},grip:{axis,along,offset,cross:middle,bar:true,resizable,mode}};
  }
}

function closestMark(track:TimelineTrack,at:number,tick:number|undefined,lateral:number,reach:number,tolerance:number,preferred?:Id){
  const {cross,scale}=track;
  let chosen:TimelineTrack["marks"][number]|undefined,best=Infinity;
  for(const mark of track.marks){
    const x=mark.at-at,y=tick===undefined?(mark.cross??cross)-lateral:0,distance=x*x+y*y;
    const limit=tick===undefined?Math.max(reach,tolerance+2*scale,mark.radius??0):0;
    if(distance>limit*limit)continue;
    if(distance<best||distance===best&&mark.topicId===preferred){
      chosen=mark;best=distance;
    }
  }
  return chosen;
}

function hitTrack(track:TimelineTrack,point:Point,tolerance:number,mapId:Id,preferred?:Id):TimelinePick|undefined{
  const {along,cross,scale,axis,offset}=track,position=point[along];
  const bar=hitBar(track,point,tolerance,mapId);
  if(bar)return bar;
  const lateral=point[along==="x"?"y":"x"],across=Math.abs(lateral-cross);
  // The rail is a thin line. Give it a forgiving screen-space target at fit
  // zoom, and let a milestone win throughout the same band.
  const reach=Math.max(1.5*tolerance,tolerance+1.2*scale);
  // A printed tick is an exact target even when a nearby marker's screen tolerance reaches it.
  const tick=timelineTickAt(track.ticks,along,point),at=tick??position;
  const chosen=closestMark(track,at,tick,lateral,reach,tolerance,preferred);
  if(chosen){
    const {topicId,at:anchor}=chosen;
    const target:TimelineTarget={kind:"edit",mapId,topicId};
    // A shared marker must never silently reschedule an arbitrary sibling.
    if(tick!==undefined||!axis)return {target};
    if(preferred!==topicId&&track.marks.some(mark=>mark!==chosen&&mark.at===anchor))return {target};
    if(axis.undated&&anchor>=offset+axis.undated.start){
      const padding=Math.max(20*scale,tolerance*2);
      return {target,grip:{axis,along,offset,cross,mode:"assign",
        drop:{min:cross-padding,max:cross+Math.max(padding,(along==="x"?30:94)*scale),ticks:track.ticks}}};
    }
    return {target,grip:{axis,along,offset,cross:chosen.cross??cross,mode:"move"}};
  }
  if(tick===undefined&&across>reach)return;
  const rail=track.rails.findIndex(({start,end})=>at>=start&&at<=end);
  if(rail>=0)return {target:{kind:"add",mapId,topicId:track.rootId,
    date:rail===0&&axis?timelineDateAt(axis,at-offset):undefined},
    grip:rail===0&&axis&&tick===undefined?{axis,along,offset,cross,mode:"create"}:undefined};
}

/** Timeline controls share the painted order without expanding ordinary object and marquee hits. */
export function pickTimeline(scene:Scene,world:Point,tolerance:number,front:SceneHit|undefined,focused?:TopicRef):TimelinePick|undefined{
  for(let i=scene.length-1;i>=0;i--){
    const group=scene[i],pose=topicPlacement(group),source=pose?.local??group,timeline=picks.get(source);
    if(timeline){
      const point=pose?localPoint(world,pose.origin):world;
      if(group===front?.group){
        const topicId=front.topicId,box=topicId&&timeline.dates.get(topicId);
        if(box&&inside(point,box))return {target:{kind:"edit",mapId:group.id,topicId}};
      }else{
        const preferred=focused?.mapId===group.id?focused.topicId:undefined;
        for(let j=timeline.tracks.length-1;j>=0;j--){
          const target=hitTrack(timeline.tracks[j],point,tolerance/(pose?.origin.transform?.scale??1),group.id,preferred);
          if(target)return target;
        }
      }
    }
    if(group===front?.group)return;
  }
}

export function hitTimeline(...args:Parameters<typeof pickTimeline>):TimelineTarget|undefined{
  return pickTimeline(...args)?.target;
}
