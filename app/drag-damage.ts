import {screenToWorld,worldToScreen,type Camera,type Rect} from "../core/geometry.ts";
import {mergeBounds,type DrawGroup} from "../scene/board.ts";
import type {SceneProjection} from "../scene/projector.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";

type Patch=ReadonlyMap<string,DrawGroup>;

/** Cover both poses, including neighbours and routed labels that join or
 * leave the preview. Keep the clip aligned to whole backing pixels. */
export function dragDamage(projector:SceneProjection,previous:Patch,current:Patch,camera:Camera,
  width:number,height:number,ratio:number,theme:WorkspaceTheme):Rect|undefined{
  let total:Rect|undefined;
  function include(patch:Patch,other:Patch){
    for(const [id,group] of patch){
      total=mergeBounds(total,group.bounds);
      const rest=!other.has(id)&&projector.group(id);
      if(rest)total=mergeBounds(total,rest.bounds);
    }
  }
  include(previous,current);include(current,previous);
  if(!total)return;
  const clip=(bounds:Rect,pad:number)=>{
    const a=worldToScreen(bounds.min,camera),b=worldToScreen(bounds.max,camera);
    return {
      min:{x:Math.max(0,Math.floor((a.x-pad)*ratio)/ratio),y:Math.max(0,Math.floor((a.y-pad)*ratio)/ratio)},
      max:{x:Math.min(width,Math.ceil((b.x+pad)*ratio)/ratio),y:Math.min(height,Math.ceil((b.y+pad)*ratio)/ratio)}
    };
  };
  let area=clip(total,52);
  // A transparent card chooses the ink of the entire card from a sample at
  // its centre. Never resample stale pixels or change only half its text.
  // Expand once, then fall back to a full paint for chains of overlaps.
  for(let pass=0;pass<2;pass++){
    const {min,max}=area;
    if(max.x<=min.x||max.y<=min.y||(max.x-min.x)*(max.y-min.y)>=width*height*.38)return;
    const groups=projector.query({min:screenToWorld(min,camera),max:screenToWorld(max,camera)},current);
    for(const group of groups){
      if(group.topicCount||group.table||group.gantt||current.has(group.id))continue;
      const item=group.items[0];
      if(item?.kind!=="box"||(theme==="dark"?item.darkFill??item.fill:item.fill)!=="transparent")continue;
      const box=clip(group.bounds,2);
      if(box.min.x<area.min.x||box.min.y<area.min.y||box.max.x>area.max.x||box.max.y>area.max.y)
        area=mergeBounds(area,box);
    }
    if(area.min===min)return area;
  }
}
