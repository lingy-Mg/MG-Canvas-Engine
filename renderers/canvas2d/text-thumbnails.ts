import {PreviewBudget} from "./preview-budget.ts";

type Preview={canvas:OffscreenCanvas;scale:number;style:string;w:number;h:number;frame:number};

/** Small text is still useful as a visual landmark. Cache the real lines,
 * not the surrounding paper, selection handles or a copy of the document. */
export class TextThumbnails{
  // LRU entries must not keep deleted documents or their layout runs alive.
  private keys=new WeakMap<object,object>();
  private tiles=new Map<object,Preview>();
  private pixels=0;
  private frame=0;
  private budget:PreviewBudget;
  constructor(budget=new PreviewBudget()){this.budget=budget;}
  begin(){this.frame++;}
  clear(){
    for(const tile of this.tiles.values())tile.canvas.width=0;
    this.budget.release(this.pixels);
    this.tiles.clear();this.pixels=0;
  }
  private remove(key:object,tile:Preview){
    this.tiles.delete(key);
    const size=tile.canvas.width*tile.canvas.height;
    this.pixels-=size;this.budget.release(size);
    tile.canvas.width=0;
  }
  draw(c:CanvasRenderingContext2D,layout:object,style:string,w:number,h:number,fontSize:number,
    paint:(ctx:CanvasRenderingContext2D)=>void){
    if(typeof OffscreenCanvas==="undefined"||!(w>0&&h>0))return false;
    let key=this.keys.get(layout);
    if(!key){key={};this.keys.set(layout,key);}
    let tile=this.tiles.get(key);
    if(tile&&(tile.style!==style||tile.w!==w||tile.h!==h)){
      this.remove(key,tile);tile=undefined;
    }
    if(!tile){
      const scale=Math.min(1,10/fontSize,1024/w,1024/h,Math.sqrt(160_000/(w*h)));
      const width=Math.ceil(w*scale),height=Math.ceil(h*scale);
      while(this.pixels+width*height>1_500_000||this.tiles.size>=128){
        const first=this.tiles.keys().next().value!,entry=this.tiles.get(first)!;
        // Never evict the visible set in a loop on a crowded board.
        if(entry.frame>=this.frame-1)return false;
        this.remove(first,entry);
      }
      if(!this.budget.fits(width*height))return false;
      const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext("2d");
      if(!ctx){canvas.width=0;return false;}
      ctx.scale(scale,scale);
      paint(ctx as unknown as CanvasRenderingContext2D);
      if(!this.budget.reserve(width*height)){canvas.width=0;return false;}
      tile={canvas,scale,style,w,h,frame:this.frame};
      this.pixels+=width*height;
    }else{
      tile.frame=this.frame;this.tiles.delete(key);
    }
    this.tiles.set(key,tile);
    c.drawImage(tile.canvas,0,0,tile.canvas.width/tile.scale,tile.canvas.height/tile.scale);
    return true;
  }
}
