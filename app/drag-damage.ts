import {screenToWorld,worldToScreen,type Camera,type Rect} from "../core/geometry.ts";
import {mergeBounds,type DrawGroup} from "../scene/board.ts";
import type {SceneProjection} from "../scene/projector.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import type {SnapGuide} from "../renderers/canvas2d/snap-guides.ts";

type Patch=ReadonlyMap<string,DrawGroup>;

/** A drag can switch the visible outline before the session commits its selection. */
export function sameDragSelection(previous:readonly string[],next:readonly string[]):boolean{
  return !previous.length||previous===next||previous.length===next.length&&previous.every((id,i)=>id===next[i]);
}

/** Cover both poses, including neighbours and routed labels that join or
 * leave the preview. Keep the clip aligned to whole backing pixels. */
export function dragDamage(projector:SceneProjection,previous:Patch,current:Patch,camera:Camera,
  width:number,height:number,ratio:number,theme:WorkspaceTheme,
  previousGuides?:readonly SnapGuide[],currentGuides?:readonly SnapGuide[]):Rect|undefined{
  if(!previous.size&&!current.size)return;
  // Match CanvasView.size, including the last pixel of a fractional-DPR surface.
  const right=Math.ceil(Math.max(1,width)*ratio),bottom=Math.ceil(Math.max(1,height)*ratio);
  const clip=(bounds:Rect,pad:number):Rect|undefined=>{
    const a=worldToScreen(bounds.min,camera),b=worldToScreen(bounds.max,camera);
    const x0=Math.max(0,Math.floor((a.x-pad)*ratio)),y0=Math.max(0,Math.floor((a.y-pad)*ratio));
    const x1=Math.min(right,Math.ceil((b.x+pad)*ratio)),y1=Math.min(bottom,Math.ceil((b.y+pad)*ratio));
    if(x0>=x1||y0>=y1)return;
    return {min:{x:x0/ratio,y:y0/ratio},max:{x:x1/ratio,y:y1/ratio}};
  };
  // A selection frame can span the screen even when its members lie outside.
  // Clip each whole pose before merging, so a jump from offscreen stays local.
  const pose=(patch:Patch,other:Patch)=>{
    let bounds:Rect|undefined;
    for(const group of patch.values())bounds=mergeBounds(bounds,group.bounds);
    for(const id of other.keys()){
      if(patch.has(id))continue;
      const rest=projector.group(id);
      if(rest)bounds=mergeBounds(bounds,rest.bounds);
    }
    return bounds&&clip(bounds,52);
  };
  let area=pose(previous,current);
  const next=pose(current,previous);
  if(next)area=mergeBounds(area,next);
  // A gap between two runs can span the viewport. Clip each run separately,
  // allowing four CSS pixels for ticks and antialiasing at either end.
  // Spacing and size labels can move outside the runs to avoid other objects.
  for(const guides of [previousGuides,currentGuides]){
    if(!guides)continue;
    for(const guide of guides){
      if(guide.kind!=="alignment")return;
      const {axis,at,runs}=guide;
      for(const {min:from,max:to} of runs){
        const bounds=axis==="x"?{min:{x:at,y:from},max:{x:at,y:to}}:{min:{x:from,y:at},max:{x:to,y:at}};
        const run=clip(bounds,4);
        if(run)area=mergeBounds(area,run);
      }
    }
  }
  if(!area)return;
  // A transparent card chooses the ink of the entire card from a sample at
  // its centre. Never resample stale pixels or change only half its text.
  // Expand once, then fall back to a full paint for chains of overlaps.
  for(let pass=0;pass<2;pass++){
    const {min,max}=area;
    if((max.x-min.x)*(max.y-min.y)>=width*height*.38)return;
    const groups=projector.query({min:screenToWorld(min,camera),max:screenToWorld(max,camera)},current);
    for(const group of groups){
      if(group.topicCount||group.table||group.gantt||current.has(group.id))continue;
      const item=group.items[0];
      if(item?.kind!=="box"||(theme==="dark"?item.darkFill??item.fill:item.fill)!=="transparent")continue;
      const box=clip(group.bounds,2);
      if(!box)continue;
      if(box.min.x<area.min.x||box.min.y<area.min.y||box.max.x>area.max.x||box.max.y>area.max.y)
        area=mergeBounds(area,box);
    }
    if(area.min===min)return area;
  }
}
