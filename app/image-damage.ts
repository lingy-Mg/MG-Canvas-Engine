import type {Id} from "../core/document.ts";
import {boxBounds,screenToWorld,worldToScreen,type Box,type Camera,type Rect} from "../core/geometry.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import {mergeBounds} from "../scene/board.ts";
import type {SceneProjection} from "../scene/projector.ts";

/** Missing bitmaps in one complete, stationary paint. A card, diagram or map
 * can use the same asset several times. Keep the actual painted image boxes. */
export class ImageDamage{
  private references=new Map<Id,Rect>();
  private pending?:Rect;
  private readonly camera:Camera;
  private readonly width:number;
  private readonly height:number;
  private readonly ratio:number;
  constructor(camera:Camera,width:number,height:number,ratio:number){
    this.camera=camera;this.width=width;this.height=height;this.ratio=ratio;
  }
  private clip(bounds:Rect,pad:number):Rect|undefined{
    const {camera,width,height,ratio:r}=this;
    const a=worldToScreen(bounds.min,camera),b=worldToScreen(bounds.max,camera);
    const x=Math.max(0,Math.floor((a.x-pad)*r)),y=Math.max(0,Math.floor((a.y-pad)*r));
    const right=Math.min(Math.ceil(width*r),Math.ceil((b.x+pad)*r));
    const bottom=Math.min(Math.ceil(height*r),Math.ceil((b.y+pad)*r));
    if(right>x&&bottom>y)return {min:{x:x/r,y:y/r},max:{x:right/r,y:bottom/r}};
  }
  missing(id:Id,box:Box){
    // Cover both the placeholder border and the full CSS-space shadow.
    const rect=this.clip(boxBounds(box),32);
    if(rect)this.references.set(id,mergeBounds(this.references.get(id),rect));
  }
  loaded(id:Id){
    const rect=this.references.get(id);
    if(!rect)return false;
    this.references.delete(id);
    this.pending=mergeBounds(this.pending,rect);
    return true;
  }
  take(){
    const area=this.pending;
    this.pending=undefined;
    return area;
  }
  /** Transparent labels sample the background at their centre. Repaint the
   * whole label or use the regular full paint if dependencies keep expanding. */
  resolve(area:Rect,projector:SceneProjection,theme:WorkspaceTheme):Rect|undefined{
    for(let pass=0;pass<2;pass++){
      const {min,max}=area;
      if((max.x-min.x)*(max.y-min.y)>=this.width*this.height*.38)return;
      const scene=projector.query({min:screenToWorld(min,this.camera),max:screenToWorld(max,this.camera)});
      for(const group of scene){
        if(group.filePreview||group.section)return;
        if(group.topicCount||group.table||group.gantt||group.calendar)continue;
        const first=group.items[0];
        if(first?.kind!=="box"||(theme==="dark"?first.darkFill??first.fill:first.fill)!=="transparent")continue;
        const card=this.clip(group.bounds,2);
        if(card&&(card.min.x<area.min.x||card.min.y<area.min.y||card.max.x>area.max.x||card.max.y>area.max.y))
          area=mergeBounds(area,card);
      }
      if(area.min===min)return area;
    }
  }
}
