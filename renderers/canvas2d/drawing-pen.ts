import type {DrawingRole} from "../../scene/board.ts";
import type {AccentMark} from "../drawing-palette.ts";
import {drawingTheme,hatchOpacity,penVariant,type DrawingPen,type Frame,type Line} from "../drawing-theme.ts";

// Views for the live canvas, drag layers and export can share immutable
// geometry. Weak keys release deleted items, including transient previews.
const pens=new WeakMap<DrawingPen,CanvasPen>();
const marks=new WeakMap<AccentMark,Path2D>();
export function paintMark(c:CanvasRenderingContext2D,mark:AccentMark){
  if(typeof Path2D==="undefined")return;
  let path=marks.get(mark);
  if(!path){path=new Path2D(mark.path);marks.set(mark,path);}
  if(mark.strokeWidth){
    c.save();c.lineCap="round";c.lineWidth=mark.strokeWidth;c.strokeStyle=mark.fill;c.stroke(path);c.restore();
  }else{c.fillStyle=mark.fill;c.fill(path);}
}
export function canvasPen(token?:string){
  const pen=drawingTheme(token).pen;
  if(!pen||typeof Path2D==="undefined")return;
  let renderer=pens.get(pen);
  if(!renderer){renderer=new CanvasPen(pen);pens.set(pen,renderer);}
  return renderer;
}

export class CanvasPen{
  readonly style:DrawingPen;
  private readonly paths=new WeakMap<Frame|Line,Path2D>();
  private readonly arrows=new WeakMap<Line,Path2D>();
  private readonly frames=new Map<string,Path2D>();
  private readonly colors=new Map<string,string>();
  private readonly tiles=new Map<string,CanvasPattern>();
  constructor(pen:DrawingPen){this.style=pen;}

  line(item:Line,owner:string){
    const hit=this.paths.get(item);
    if(hit)return hit;
    const path=new Path2D();
    this.style.line(path,item,penVariant(owner));
    this.paths.set(item,path);
    return path;
  }
  heads(item:Line,owner:string){
    if(!item.arrows||!this.style.heads)return;
    let path=this.arrows.get(item);
    if(!path){
      path=new Path2D();
      this.style.heads(path,item,penVariant(owner));
      this.arrows.set(item,path);
    }
    return path;
  }
  frame(item:Frame,owner:string){
    const hit=this.paths.get(item);
    if(hit)return hit;
    const variant=this.style.uniform?0:penVariant(item.topicId??owner),{width,height}=item.box;
    const key=[variant,item.shape,width,height,item.radius,item.underline,item.rule,item.decoration,item.calendarTone,item.topicDepth].join("/");
    let path=this.frames.get(key);
    if(!path){
      path=new Path2D();
      this.style.frame(path,item,variant);
      if(this.frames.size>=512)this.frames.delete(this.frames.keys().next().value!);
      this.frames.set(key,path);
    }
    this.paths.set(item,path);
    return path;
  }
  outline(fill:string,stroke:string){
    if(!this.style.outline)return stroke;
    const key=fill+"/"+stroke;
    let ink=this.colors.get(key);
    if(ink===undefined){
      ink=this.style.outline(fill,stroke);
      if(this.colors.size>=256)this.colors.delete(this.colors.keys().next().value!);
      this.colors.set(key,ink);
    }
    return ink;
  }
  shade(c:CanvasRenderingContext2D,path:Path2D,item:Frame,role:DrawingRole,fill:string,stroke:string){
    const hatch=this.style.hatch;
    if(!hatch||stroke==="transparent"||!c.createPattern)return;
    const opacity=hatchOpacity(this.style,role,item,fill);
    if(!opacity)return;
    stroke=item.hatchInk??stroke;
    let tile=this.tiles.get(stroke);
    if(!tile){
      const scale=3,side=hatch.size*scale;
      const surface=typeof OffscreenCanvas!=="undefined"?new OffscreenCanvas(side,side):document.createElement("canvas");
      surface.width=surface.height=side;
      const ctx=surface.getContext("2d")!;
      ctx.scale(scale,scale);
      ctx.lineWidth=hatch.width;ctx.strokeStyle=stroke;ctx.stroke(new Path2D(hatch.path));
      tile=c.createPattern(surface,"repeat")??undefined;
      if(!tile)return;
      tile.setTransform(new DOMMatrix().scale(1/scale));
      if(this.tiles.size>=48)this.tiles.delete(this.tiles.keys().next().value!);
      this.tiles.set(stroke,tile);
    }
    const alpha=c.globalAlpha;
    c.globalAlpha=alpha*opacity;c.fillStyle=tile;c.fill(path);c.globalAlpha=alpha;
  }
}
