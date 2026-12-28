import type {PreviewBudget} from "./preview-budget.ts";

type Page={canvas:OffscreenCanvas;w:number;h:number;ink:string;stack?:string;scale:number;row:number;frame:number};
type Painter=(c:CanvasRenderingContext2D,top:number,bottom:number)=>void;

/** Tall documents exceed the 2048px card tile. Render one integral band at
 * a time while idle, but sample a continuous texture so there are no seams.
 * Never display an unfinished page or let the cache retain the source text. */
export class CardPages{
  private keys=new WeakMap<object,object>();
  private pages=new Map<object,Page>();
  private budget:PreviewBudget;
  private pixels=0;
  private frame=0;
  constructor(budget:PreviewBudget){this.budget=budget;}
  begin(){this.frame++;}
  private drop(key:object,page:Page){
    const size=page.canvas.width*page.canvas.height;
    this.budget.release(size);this.pixels-=size;
    page.canvas.width=0;this.pages.delete(key);
  }
  clear(){
    for(const [key,page] of this.pages)this.drop(key,page);
  }
  find(layout:object,ink:string,w:number,h:number,stack:string|undefined,resolution:number){
    const key=this.keys.get(layout);
    const page=key&&this.pages.get(key);
    if(!page||page.row<page.canvas.height||page.ink!==ink||page.w!==w||page.h!==h||
      page.stack!==stack||page.scale<resolution)return;
    page.frame=this.frame;this.pages.delete(key);this.pages.set(key,page);
    return page;
  }
  warm(layout:object,ink:string,w:number,h:number,stack:string|undefined,resolution:number,paint:Painter){
    if(typeof OffscreenCanvas==="undefined"||!(w>0&&h>0&&resolution>0))return false;
    // Keep a stable scale across neighbouring zooms. A page that would be
    // too coarse for this capture leaves the visible-line renderer in charge.
    const scale=Math.min(.75,2048/w,8192/h,Math.sqrt(640_000/(w*h)));
    if(scale<resolution)return false;
    let key=this.keys.get(layout);
    if(!key){key={};this.keys.set(layout,key);}
    let page=this.pages.get(key);
    if(page&&(page.w!==w||page.h!==h||page.stack!==stack||page.ink!==ink)){
      this.drop(key,page);page=undefined;
    }
    if(!page){
      const width=Math.ceil(w*scale),height=Math.ceil(h*scale),size=width*height;
      while(this.pixels+size>5_200_000||this.pages.size>=32||!this.budget.fits(size)){
        const oldest=this.pages.entries().next().value;
        if(!oldest||oldest[1].frame>=this.frame-1)return false;
        this.drop(...oldest);
      }
      if(!this.budget.reserve(size))return false;
      const canvas=new OffscreenCanvas(width,height);
      page={canvas,w,h,ink,stack,scale,row:0,frame:this.frame};
      this.pixels+=size;this.pages.set(key,page);
    }else{
      page.frame=this.frame;this.pages.delete(key);this.pages.set(key,page);
    }
    const {canvas,row}=page;
    if(row>=canvas.height)return false;
    const ctx=canvas.getContext("2d");
    if(!ctx){this.drop(key,page);return false;}
    const end=Math.min(canvas.height,row+384);
    ctx.save();
    try{
      ctx.beginPath();ctx.rect(0,row,canvas.width,end-row);ctx.clip();
      ctx.scale(scale,scale);ctx.fillStyle=ink;
      paint(ctx as unknown as CanvasRenderingContext2D,row/scale,end/scale);
    }finally{ctx.restore();}
    page.row=end;
    return end<canvas.height?"continue" as const:true;
  }
}
