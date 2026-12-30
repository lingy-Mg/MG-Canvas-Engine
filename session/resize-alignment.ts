import type {Id} from "../core/document.ts";
import type {Point,Rect} from "../core/geometry.ts";
import type {CanvasGrid} from "../scene/canvas-grid.ts";
import type {SnapRegion} from "../scene/snap-sections.ts";
import {resizable,resizeObject,type Resizable,type ResizeHandle} from "./resize.ts";
import {shouldSwitchSnap} from "./snap-switch.ts";

type Dimension="width"|"height";
type Candidate={item:Resizable;error:number;distance:number};
export type SizeGuide=Readonly<{kind:"size";axis:"x"|"y";targetId:Id;size:number;reference:Rect;box:Rect}>;
const dimensions=["width","height"] as const;
const frame=(item:Resizable):Rect=>({min:item.at,max:{x:item.at.x+item.width,y:item.at.y+item.height}});
const gap=(a:Rect,b:Rect,axis:"x"|"y")=>Math.max(0,a.min[axis]-b.max[axis],b.min[axis]-a.max[axis]);
const ACQUIRE=8,RELEASE=14,NEARBY=240; // CSS pixels

function preferred(candidate:Candidate,current:Candidate|undefined){
  if(!current)return true;
  if(candidate.error!==current.error)return candidate.error<current.error;
  if(candidate.distance!==current.distance)return candidate.distance<current.distance;
  return candidate.item.id<current.item.id;
}

/** A size match is measured on the editable frame, independent of stroke or shadow. */
export class ResizeAlignment {
  private zoom:number;
  private view:Rect;
  private region?:SnapRegion;
  private priorArea?:Rect;
  private query:(near:Rect,area?:Rect,editingGroup?:Id)=>readonly Resizable[];
  guides:SizeGuide[]=[];
  constructor(view:Rect,zoom:number,query:ResizeAlignment["query"],region?:SnapRegion){
    this.view=view;this.zoom=zoom;this.query=query;this.region=region;
  }
  displayedGuides(item:Resizable,displayed:(id:Id)=>Resizable|undefined):SizeGuide[]{
    const box=frame(item);
    if(this.region?.(box)!==this.priorArea)return [];
    return this.guides.flatMap(guide=>{
      const other=displayed(guide.targetId),dim=guide.axis==="x"?"width":"height";
      const reference=other?frame(other):guide.reference;
      if(this.region?.(reference)!==this.priorArea||item[dim]!==guide.size||other&&other[dim]!==guide.size)return [];
      return [{...guide,box,reference}];
    });
  }
  resolve(item:Resizable,corner:ResizeHandle,delta:Point,bypass:boolean,grid?:CanvasGrid,editingGroup?:Id){
    const prior=this.guides;
    this.guides=[];
    const raw=resizeObject(item,corner,delta,false);
    if(bypass||!resizable(raw))return raw;
    const box=frame(raw),pad=NEARBY/this.zoom,view=this.view;
    const region=this.region?.(box);
    if(region===null)return raw;
    const previous=region===this.priorArea?prior:[];
    this.priorArea=region;
    const area={min:{x:Math.max(view.min.x,box.min.x-pad),y:Math.max(view.min.y,box.min.y-pad)},
      max:{x:Math.min(view.max.x,box.max.x+pad),y:Math.min(view.max.y,box.max.y+pad)}};
    if(area.min.x>=area.max.x||area.min.y>=area.max.y)return raw;
    const sign={width:corner.includes("e")?1:corner.includes("w")?-1:0,height:corner.includes("s")?1:corner.includes("n")?-1:0};
    const chooseSize=()=>{
      const best:Partial<Record<Dimension,Candidate>>={},latched:typeof best={};
      for(const target of this.query(area,region,editingGroup)){
        if(target.id===item.id||target.rotation!==0)continue;
        const other=frame(target),distance=Math.hypot(gap(box,other,"x"),gap(box,other,"y"))*this.zoom;
        if(distance>NEARBY)continue;
        for(const dim of dimensions){
          if(!sign[dim])continue;
          const axis=dim==="width"?"x":"y",held=previous.find(g=>g.axis===axis)?.targetId;
          if(region&&target[dim]>(sign[dim]>0?region.max[axis]-box.min[axis]:box.max[axis]-region.min[axis]))continue;
          const error=Math.abs(raw[dim]-target[dim])*this.zoom;
          if(grid&&(axis==="y"||grid.pattern!=="lines")&&error)continue;
          // A live gesture back at its starting size can still show exact matches.
          if(error>(held===target.id?RELEASE:ACQUIRE)||!delta[axis]&&error)continue;
          const candidate={item:target,error,distance};
          if(held===target.id)latched[dim]=candidate;
          if(preferred(candidate,best[dim]))best[dim]=candidate;
        }
      }
      for(const dim of dimensions){
        const held=latched[dim],next=best[dim];
        if(!held||!next||held===next)continue;
        // Use continuous pointer travel for handoff. Rounding first could switch
        // back and forth at the midpoint of sizes just one world unit apart.
        const size=item[dim]+sign[dim]*delta[dim==="width"?"x":"y"];
        const pixels=(c:Candidate)=>Math.abs(size-c.item[dim])*this.zoom;
        if(!shouldSwitchSnap(pixels(next),pixels(held)))best[dim]=held;
      }
      return best;
    };
    const best=chooseSize();
    const {width,height}=best;
    if(!width&&!height)return raw;
    // Re-run the ordinary handle constraints from the original grab. An unachievable
    // match (e.g. a card's minimum content height) must never acquire a guide.
    const snapped=resizeObject(item,corner,{
      x:width?sign.width*(width.item.width-item.width):delta.x,
      y:height?sign.height*(height.item.height-item.height):delta.y,
    },false);
    if(!resizable(snapped)||this.region?.(frame(snapped))!==region)return raw;
    for(const dim of dimensions){
      const target=best[dim]?.item;
      if(target&&snapped[dim]===target[dim])this.guides.push({kind:"size",axis:dim==="width"?"x":"y",
        size:target[dim],targetId:target.id,reference:frame(target),box:frame(snapped)});
    }
    return this.guides.length?snapped:raw;
  }
}
