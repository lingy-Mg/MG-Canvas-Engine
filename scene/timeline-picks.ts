import type {Id} from "../core/document.ts";
import type {Box,Point} from "../core/geometry.ts";
import type {TopicRef} from "../features/mindmap.ts";
import {timelineDateAt} from "../features/mindmap-timeline.ts";
import type {TimelineAxis} from "../features/mindmap-timeline.ts";
import type {DrawGroup,Scene,SceneHit} from "./board.ts";
import {localPoint,topicPlacement} from "./topic-placement.ts";

export type TimelineTarget=TopicRef&({kind:"edit"}|{kind:"add";date?:string});
export type TimelineTrack={
  rootId:Id;along:"x"|"y";cross:number;offset:number;scale:number;axis?:TimelineAxis;
  rails:{start:number;end:number}[];marks:{at:number;topicId:Id;radius?:number}[];ticks:{at:number;box:Box}[];
  bars:{box:Box;topicId:Id}[];
};
const picks=new WeakMap<DrawGroup,{tracks:readonly TimelineTrack[];dates:ReadonlyMap<Id,Box>}>();

export function registerTimelinePicks(group:DrawGroup,tracks:readonly TimelineTrack[],dates:ReadonlyMap<Id,Box>){
  picks.set(group,{tracks,dates});
}

function inside({x,y}:Point,{at,width,height}:Box){
  return x>=at.x&&x<=at.x+width&&y>=at.y&&y<=at.y+height;
}

function hitTrack(track:TimelineTrack,point:Point,tolerance:number,mapId:Id,preferred?:Id):TimelineTarget|undefined{
  const {along,cross,scale,axis,offset}=track,position=point[along];
  for(const bar of track.bars)if(inside(point,bar.box))return {kind:"edit",mapId,topicId:bar.topicId};
  const across=Math.abs(point[along==="x"?"y":"x"]-cross);
  // A printed tick is an exact target even when a nearby marker's screen tolerance reaches it.
  let tick:number|undefined;
  for(const {at,box} of track.ticks){
    if(inside(point,box)&&(tick===undefined||Math.abs(position-at)<Math.abs(position-tick)))tick=at;
  }
  const at=tick??position;
  let topicId:Id|undefined,best=Infinity;
  for(const mark of track.marks){
    const distance=Math.abs(mark.at-at);
    const limit=tick===undefined?Math.max(tolerance+2*scale,mark.radius??0):0;
    if(distance>limit||tick===undefined&&across>limit)continue;
    if(distance<best||distance===best&&mark.topicId===preferred){
      topicId=mark.topicId;best=distance;
    }
  }
  if(topicId)return {kind:"edit",mapId,topicId};
  if(tick===undefined&&across>tolerance+1.2*scale)return;
  const rail=track.rails.findIndex(({start,end})=>at>=start&&at<=end);
  if(rail>=0)return {kind:"add",mapId,topicId:track.rootId,
    date:rail===0&&axis?timelineDateAt(axis,at-offset):undefined};
}

/** Timeline controls share the painted order without expanding ordinary object and marquee hits. */
export function hitTimeline(scene:Scene,world:Point,tolerance:number,front:SceneHit|undefined,focused?:TopicRef):TimelineTarget|undefined{
  for(let i=scene.length-1;i>=0;i--){
    const group=scene[i],pose=topicPlacement(group),source=pose?.local??group,timeline=picks.get(source);
    if(timeline){
      const point=pose?localPoint(world,pose.origin):world;
      if(group===front?.group){
        const topicId=front.topicId,box=topicId&&timeline.dates.get(topicId);
        if(box&&inside(point,box))return {kind:"edit",mapId:group.id,topicId};
      }else{
        const preferred=focused?.mapId===group.id?focused.topicId:undefined;
        for(let j=timeline.tracks.length-1;j>=0;j--){
          const target=hitTrack(timeline.tracks[j],point,tolerance,group.id,preferred);
          if(target)return target;
        }
      }
    }
    if(group===front?.group)return;
  }
}
