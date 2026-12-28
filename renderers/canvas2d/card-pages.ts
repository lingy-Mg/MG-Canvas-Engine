import type {PreviewBudget} from "./preview-budget.ts";

type Page={canvas:OffscreenCanvas;w:number;h:number;ink:string;stack?:string;scale:number;row:number;frame:number};
type Painter=(c:CanvasRenderingContext2D,top:number,bottom:number)=>void;

// 4 MP of camera pixels allow eight 640k pages plus rounded edges. Each
// additional 2 MP permits another 320k per page. Leave the remaining 2.8 MP
// of the original shared budget available for other previews.
const baseCamera=4_000_000,basePage=640_000,step=320_000;
function pageRatio(cameraPixels:number){
  return Number.isFinite(cameraPixels)?Math.min(3,Math.max(1,cameraPixels/baseCamera)):1;
}
export function cardPreviewBudget(cameraPixels:number){
  return 2_800_000+Math.floor(5_200_000*pageRatio(cameraPixels));
}

/** Tall documents exceed the 2048px card tile. Render one integral band at
 * a time while idle, but sample a continuous texture so there are no seams.
 * Never display an unfinished page or let the cache retain the source text. */
export class CardPages{
  private keys=new WeakMap<object,object>();
  private pages=new Map<object,Page>();
  private budget:PreviewBudget;
  private pixels=0;
  private frame=0;
  private ratio:number;
  constructor(budget:PreviewBudget,cameraPixels=baseCamera){
    this.budget=budget;this.ratio=pageRatio(cameraPixels);
  }
  setCameraPixels(cameraPixels:number){
    const ratio=pageRatio(cameraPixels);
    if(ratio<this.ratio)this.clear();
    this.ratio=ratio;
  }
  get detailed(){return this.ratio>1;}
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
    // Use the smallest matching tier even on a large screen. More detailed
    // pages remain usable on reversal. Never stretch an undersized page.
    // Reading-size pages can afford more detail within the same pool.
    // Rasterize at most one additional octave so a close-up can keep
    // sampling the same text even after rebuilding the camera surface.
    const area=w*h,reading=this.detailed&&area<=2_000_000&&h*.75<=2048;
    const desired=reading?Math.min(1.75,Math.max(1,resolution*2)):resolution;
    const requested=Math.ceil(area*desired*desired/step)*step;
    const target=Math.min((reading?1_536_000:basePage)*this.ratio,Math.max(basePage,requested));
    const scale=Math.min(reading?1.75:.75,2048/w,8192/h,Math.sqrt(target/area));
    if(scale<resolution)return false;
    let key=this.keys.get(layout);
    if(!key){key={};this.keys.set(layout,key);}
    let page=this.pages.get(key);
    if(page&&(page.w!==w||page.h!==h||page.stack!==stack||page.ink!==ink||page.scale<resolution)){
      this.drop(key,page);page=undefined;
    }
    if(!page){
      const width=Math.ceil(w*scale),height=Math.ceil(h*scale),size=width*height;
      while(this.pixels+size>5_200_000*this.ratio||this.pages.size>=32||!this.budget.fits(size)){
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
      // A partially painted higher tier can resume at a lower demand.
      ctx.scale(page.scale,page.scale);ctx.fillStyle=ink;
      paint(ctx as unknown as CanvasRenderingContext2D,row/page.scale,end/page.scale);
    }finally{ctx.restore();}
    page.row=end;
    return end<canvas.height?"continue" as const:true;
  }
}
