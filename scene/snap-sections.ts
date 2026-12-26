import type {Id} from "../core/document.ts";
import type {Rect} from "../core/geometry.ts";
import {sectionContains} from "../features/sections.ts";
import {SceneGrid} from "./spatial-grid.ts";

/** A stable frame bounds reference identifies the innermost region. Undefined
 * denotes the open canvas, null a border crossing where object snaps pause. */
export type SnapRegion=(box:Rect)=>Rect|undefined|null;
const area=(b:Rect)=>(b.max.x-b.min.x)*(b.max.y-b.min.y);

/** Query visible frames separately. A background spanning the entire
 * viewport is a region boundary, not an obstacle in every gutter. */
export class SnapSections{
  private boxes=new Map<Id,Rect>();
  private grid=new SceneGrid();
  add(id:Id,box:Rect){this.boxes.set(id,box);this.grid.add(id,box);}
  remove(id:Id,box:Rect){this.boxes.delete(id);this.grid.remove(id,box);}

  resolver(rank:ReadonlyMap<Id,number>,excluded:ReadonlySet<Id>,frames:boolean):SnapRegion|undefined{
    if(!this.boxes.size)return;
    return box=>{
      let ids:Iterable<Id>=this.boxes.keys();
      if(this.boxes.size>16){
        const nearby=new Set<Id>();
        if(!this.grid.collect(box,this.boxes.size,nearby,undefined,{probes:256,memberships:512}))return null;
        ids=nearby;
      }
      let best:Rect|undefined,order=-1;
      for(const id of ids){
        if(excluded.has(id))continue;
        const frame=this.boxes.get(id)!;
        // A frame is compared with siblings, never with itself or its contents.
        if(frames&&area(frame)<=area(box))continue;
        if(!sectionContains(frame,box)){
          if(box.min.x<frame.max.x&&box.max.x>frame.min.x&&box.min.y<frame.max.y&&box.max.y>frame.min.y)return null;
          continue;
        }
        const layer=rank.get(id)!;
        if(!best||area(frame)<area(best)||area(frame)===area(best)&&layer>order){best=frame;order=layer;}
      }
      return best;
    };
  }
}
