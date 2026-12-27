import type {Id,MindMap} from "../core/document.ts";
import type {Box} from "../core/geometry.ts";
import {layoutIndex,type LocalTopic} from "../features/mindmap-layout.ts";
import {TIMELINE_LANE,timelineMarkerSize} from "../features/mindmap-timeline.ts";
import {canvasThemes} from "../platform/theme.ts";
import {mindPalette} from "./mindmap-palette.ts";
import type {Primitive} from "./board.ts";
import type {TimelineTrack} from "./timeline-picks.ts";

/** The same local boxes drive the painted ruler, its hit regions and exports. */
export function timelineDecoration(map:MindMap,rows:readonly LocalTopic[],track:TimelineTrack,add:(item:Primitive&{box:Box})=>void){
  const {along,cross,axis,offset,scale,marks}=track,vertical=along==="y",index=layoutIndex(rows);
  const light=mindPalette(map.theme),dark=mindPalette(map.theme,"dark");
  const frame=(at:number,across:number,w:number,h:number):Box=>({
    at:vertical?{x:across-h/2,y:at-w/2}:{x:at-w/2,y:across-h/2},
    width:vertical?h:w,height:vertical?w:h,rotation:0,
  });
  function colors(id:Id){
    const row=index.get(id)!,slot=map.branchColors?.[row.branch]??row.branch;
    const tone=(palette:typeof light)=>slot<0?palette.root.stroke:palette.branches[slot%palette.branches.length].line;
    return {stroke:tone(light),darkStroke:tone(dark),done:row.checkLabelWidth!==undefined};
  }
  function badge(box:Box,id:Id,solid:boolean){
    const {stroke,darkStroke,done}=colors(id);
    add({kind:"box",box,decoration:true,shape:"rect",radius:Math.min(box.width,box.height)/2,
      fill:solid||done?stroke:canvasThemes.light.bg,darkFill:solid||done?darkStroke:canvasThemes.dark.bg,
      stroke,darkStroke,strokeWidth:(solid?0:2)*scale});
  }
  for(const {topicId,start,end,lane} of axis?.ranges??[]){
    const mid=cross-(axis?.markerHeight??0)-(18+lane*TIMELINE_LANE)*scale;
    const box=frame(offset+(start+end)/2,mid,end-start+8*scale,8*scale);
    badge(box,topicId,true);
    track.bars.push({topicId,start:offset+start,end:offset+end,
      box:frame(offset+(start+end)/2,mid,box[vertical?"height":"width"]+2*scale,12*scale)});
  }
  const counts=new Map<number,number>();
  for(const {at} of marks)counts.set(at,(counts.get(at)??0)+1);
  const seen=new Set<number>();
  for(const mark of marks){
    const {at,topicId}=mark,count=counts.get(at)!;
    const number=axis?count>1?String(count):"":String(index.get(topicId)!.branch+1);
    const size=timelineMarkerSize(number,scale);
    const date=index.get(topicId)!.timelineMark;
    mark.cross=cross-(date===undefined?0:axis?.markerOffsets?.get(date)??0);
    mark.radius=size/2;
    if(seen.has(at))continue;
    seen.add(at);
    const box=frame(at,mark.cross,size,size);
    badge(box,topicId,!!number);
    if(number)add({kind:"nodeLabel",box,text:number,rows:[number],fontSize:11*scale,weight:700,maxLines:1,
      color:"#ffffff",darkColor:canvasThemes.dark.bg});
  }
}
