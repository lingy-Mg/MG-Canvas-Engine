import type {Point} from "../../core/geometry.ts";
import type {CanvasBackground} from "../../platform/theme.ts";

const SIDE=8;
const RADIUS=.85;
const opacity={lines:.85,grid:.66,isometric:.55,cross:1};

const phase=(value:number,period:number)=>((value%period)+period)%period;

function mark(path:CanvasPath,x:number,y:number,cross:boolean){
  if(cross){
    path.moveTo(x-3,y);path.lineTo(x+3,y);
    path.moveTo(x,y-3);path.lineTo(x,y+3);
  }else{
    path.moveTo(x+RADIUS,y);path.arc(x,y,RADIUS,0,2*Math.PI);
  }
}

function appendMarks(path:CanvasPath,cols:number,rows:number,step:number,cross:boolean){
  for(let i=0;i<cols;i++)for(let j=0;j<rows;j++)mark(path,i*step,j*step,cross);
}

// Draw the intersecting grid lines in one path. Reduce the offset before
// applying the slope so the diagonals stay aligned even far from the origin.
function strokeGrid(ctx:CanvasRenderingContext2D,w:number,h:number,step:number,offset:Point,
  pattern:"grid"|"isometric"){
  ctx.beginPath();
  for(let x=phase(offset.x,step);x<w;x+=step){
    ctx.moveTo(x,0);ctx.lineTo(x,h);
  }
  if(pattern==="isometric"){
    const period=2*step/Math.sqrt(3),left=phase(offset.x,2*step),top=phase(offset.y,period);
    for(const slope of [1/Math.sqrt(3),-1/Math.sqrt(3)]){
      const rise=slope*w,min=Math.min(0,-rise),max=h+Math.max(0,-rise);
      for(let y=min+phase(top-slope*left-min,period);y<max;y+=period){
        ctx.moveTo(0,y);ctx.lineTo(w,y+rise);
      }
    }
  }else for(let y=phase(offset.y,step);y<h;y+=step){
    ctx.moveTo(0,y);ctx.lineTo(w,y);
  }
  ctx.stroke();
}

type Tile={cols:number;rows:number;path:Path2D};

/** CSS-space geometry only. The four slots represent full, right, bottom and corner
 * tiles. Color, device ratio and fractional pan are applied when painting. */
export class BackgroundPainter {
  private step=0;
  private cross=false;
  private tiles:(Tile|undefined)[]=[];
  private readonly Path=typeof Path2D==="function"?Path2D:undefined;

  private tile(cols:number,rows:number,step:number){
    if(!this.Path)return;
    const slot=(cols<SIDE?1:0)+(rows<SIDE?2:0),cached=this.tiles[slot];
    if(cached?.cols===cols&&cached.rows===rows)return cached.path;
    const path=new this.Path();appendMarks(path,cols,rows,step,this.cross);
    this.tiles[slot]={cols,rows,path};
    return path;
  }

  /** The caller sets the CSS-to-device transform and resets it before drawing objects. */
  draw(ctx:CanvasRenderingContext2D,width:number,height:number,ratio:number,zoom:number,offset:Point,
    pattern:CanvasBackground,color:string){
    if(pattern==="none")return;
    let step=22*zoom;
    if(!Number.isFinite(step)||step<=0)return;
    // The three crossing directions need more space than a square grid at low zoom.
    const minStep=pattern==="isometric"?20:14;
    while(step<minStep)step*=2;
    if(pattern==="dots"){
      ctx.fillStyle=color;
      this.marks(ctx,width,height,ratio,step,offset,false);
      return;
    }
    // A wide, intersecting stroke can dominate a software-rendered high-DPI frame.
    // Keep one device pixel and compensate for the thinner line with opacity.
    const density=Math.max(1,ratio),thickness=1/density;
    ctx.save();
    ctx.globalAlpha=Math.min(1,density*opacity[pattern]);
    if(pattern==="lines"){
      // Fill disjoint, axis-aligned rules together. This avoids both hairline
      // stroking across the viewport and a separate draw call for every row.
      ctx.fillStyle=color;
      ctx.beginPath();
      for(let y=phase(offset.y,step);y<height;y+=step)ctx.rect(0,y-thickness/2,width,thickness);
      ctx.fill();
    }else{
      // Each segment stands alone. A previous connector may have left round
      // caps behind, while a resized canvas starts with butt caps.
      ctx.lineCap="butt";
      ctx.lineJoin="miter";
      ctx.lineWidth=thickness;
      ctx.strokeStyle=color;
      if(pattern==="cross")this.marks(ctx,width,height,ratio,step,offset,true);
      else strokeGrid(ctx,width,height,step,offset,pattern);
    }
    ctx.restore();
  }

  private marks(ctx:CanvasRenderingContext2D,width:number,height:number,ratio:number,step:number,offset:Point,cross:boolean){
    const pad=cross?3:0;
    if(step!==this.step||cross!==this.cross){this.step=step;this.cross=cross;this.tiles=[];}
    const left=phase(offset.x+pad,step)-pad,top=phase(offset.y+pad,step)-pad;
    width+=pad;height+=pad;
    if(left>=width||top>=height)return;

    // Small grids (including high zoom) already fit in one inexpensive path.
    if(Math.ceil(width/step)*Math.ceil(height/step)<=SIDE*SIDE){
      ctx.beginPath();
      for(let x=left;x<width;x+=step)for(let y=top;y<height;y+=step){
        mark(ctx,x,y,cross);
      }
      if(cross)ctx.stroke();else ctx.fill();
      return;
    }

    // Advance the actual visible centers, including at the last partially visible tile.
    for(let x=left;x<width;){
      const tileX=x;let cols=0;
      while(cols<SIDE&&x<width){cols++;x+=step;}
      for(let y=top;y<height;){
        const tileY=y;let rows=0;
        while(rows<SIDE&&y<height){rows++;y+=step;}
        const path=this.tile(cols,rows,step);
        ctx.setTransform(ratio,0,0,ratio,tileX*ratio,tileY*ratio);
        if(path){
          if(cross)ctx.stroke(path);else ctx.fill(path);
        }else{
          ctx.beginPath();appendMarks(ctx,cols,rows,step,cross);
          if(cross)ctx.stroke();else ctx.fill();
        }
      }
    }
  }
}
