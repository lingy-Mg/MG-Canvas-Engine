import type {Camera,Rect} from "../core/geometry.ts";
import {ZOOM} from "../core/geometry.ts";
import {fitBounds,groupBounds,mergeBounds} from "../scene/board.ts";
import type {Scene} from "../scene/board.ts";

export type CanvasControl={id:string;edge:"top"|"bottom";left:number;right:number;top:number;bottom:number};
export type CanvasInsets={left:number;right:number;top:number;bottom:number};
export type CanvasViewport={width:number;height:number;usableWidth?:number;windowWidth?:number;windowHeight?:number;
  safeInsets?:CanvasInsets;occlusions?:readonly CanvasControl[]};

/** Only objects under a control's horizontal span need to clear it.
 * When revealing an edit, keep the current zoom and drop point if they fit. */
export function fitCanvas(groups:Scene,view:CanvasViewport,draft?:Rect,current?:Camera):Camera{
  const {safeInsets,occlusions=[]}=view;
  const safeLeft=safeInsets?.left??0,safeTop=safeInsets?.top??0;
  const right=Math.min(view.usableWidth??view.width,view.width-(safeInsets?.right??0));
  const width=Math.max(1,right-safeLeft),height=Math.max(1,view.height-safeTop-(safeInsets?.bottom??0));
  const centerOfView={x:safeLeft+width/2,y:safeTop+height/2};
  const board=groupBounds(groups),box=draft?mergeBounds(board,draft):board,fit=fitBounds(box,width,height);
  const original={zoom:fit.zoom,offset:{x:fit.offset.x+safeLeft,y:fit.offset.y+safeTop}};
  if(!box||!occlusions.length&&!current)return original;
  const frames=draft?[...groups,{bounds:draft}]:groups;
  const {min,max}=box,centerX=(min.x+max.x)/2,centerY=(min.y+max.y)/2;
  const gap=8;
  function atX(zoom:number,x:number,preferredY=centerOfView.y-centerY*zoom):Camera|undefined{
    let low=safeTop+gap-min.y*zoom,high=safeTop+height-gap-max.y*zoom;
    for(const {bounds} of frames){
      const left=x+bounds.min.x*zoom,right=x+bounds.max.x*zoom;
      for(const control of occlusions){
        if(right<=control.left-gap||left>=control.right+gap)continue;
        if(control.edge==="bottom")high=Math.min(high,control.top-gap-bounds.max.y*zoom);
        else low=Math.max(low,control.bottom+gap-bounds.min.y*zoom);
      }
      if(low>high)return;
    }
    const y=Math.min(high,Math.max(low,preferredY));
    return {zoom,offset:{x,y}};
  }
  function placement(zoom:number,refine=false):Camera|undefined{
    const center=centerOfView.x-centerX*zoom,centered=atX(zoom,center);
    if(centered)return centered;
    // A lateral shift can move the top row past the zoom controls or frame meter without reducing text size.
    const free=(width-(max.x-min.x)*zoom)/2-gap;
    if(free<=0)return;
    for(const shift of [-free/2,free/2,-free,free]){
      let side=atX(zoom,center+shift);
      if(!side)continue;
      if(refine){
        let outside=center;
        for(let step=0;step<12&&Math.abs(side.offset.x-outside)>1;step++){
          const x=(side.offset.x+outside)/2,closer=atX(zoom,x);
          if(closer)side=closer;else outside=x;
        }
      }
      return side;
    }
  }
  if(current){
    const {zoom,offset}=current,left=safeLeft+gap-min.x*zoom,right=safeLeft+width-gap-max.x*zoom;
    if(left<=right){
      const translated=atX(zoom,Math.min(right,Math.max(left,offset.x)),offset.y)??placement(zoom,true);
      if(translated)return translated;
    }
  }
  const normal=placement(original.zoom,true);
  if(normal)return normal;
  // Only shrink when translating at the original scale cannot clear the controls.
  let hi=original.zoom,lo=Math.min(ZOOM.min,hi);
  if(!placement(lo))lo=0;
  for(let i=0;i<12;i++){
    const mid=(lo+hi)/2;
    if(placement(mid))lo=mid;else hi=mid;
  }
  return lo>0?placement(lo,true)??original:original;
}
