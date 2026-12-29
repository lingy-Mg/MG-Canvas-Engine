import type {Point,Rect} from "../../core/geometry.ts";
import type {CanvasBackground} from "../../platform/theme.ts";
import {canvasGrid,ISO_SLOPE} from "../../scene/canvas-grid.ts";
import type {CanvasTexture} from "./texture.ts";

const SIDE=8;
const RADIUS=.85;
const opacity={lines:.85,grid:.66,isometric:.55,cross:1};

function phase(value:number,period:number){
  const offset=((value%period)+period)%period;
  // Reversing a pan can leave the camera a few ulps either side of a
  // grid line. Keep the mark at the viewport edge in both directions.
  return offset<1e-7||period-offset<1e-7?0:offset;
}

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
    const period=2*step*ISO_SLOPE,left=phase(offset.x,2*step),top=phase(offset.y,period);
    for(const slope of [ISO_SLOPE,-ISO_SLOPE]){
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
  private texture?:{tile:HTMLCanvasElement;pattern:CanvasPattern};
  private dot?:{step:number;ratio:number;color:string;pattern:CanvasPattern};
  private step=0;
  private cross=false;
  private tiles:(Tile|undefined)[]=[];
  private readonly Path=typeof Path2D==="function"?Path2D:undefined;

  // Anchor the tile at world (0,0), even on offset export strips and pan buffers.
  // One native fill keeps work bounded at any zoom. The caller clips damaged areas.
  textureFill(ctx:CanvasRenderingContext2D,width:number,height:number,zoom:number,offset:Point,texture?:CanvasTexture){
    if(!texture){this.texture=undefined;return;}
    const {tile,opacity}=texture,scale=zoom*texture.scale;
    if(!opacity||!Number.isFinite(scale)||scale<=0)return;
    if(this.texture?.tile!==tile){
      const pattern=ctx.createPattern(tile,"repeat");
      if(!pattern?.setTransform)return;
      this.texture={tile,pattern};
    }
    const {pattern}=this.texture;
    pattern.setTransform({a:scale,d:scale,e:phase(offset.x,scale*tile.width),f:phase(offset.y,scale*tile.height)});
    ctx.save();
    ctx.globalAlpha=opacity;
    ctx.fillStyle=pattern;
    ctx.fillRect(0,0,width,height);
    ctx.restore();
  }

  // A bounded 5K motion surface can contain 80,000 subpixel circles.
  // Repeat one antialiased mark, keeping the fractional world step in CSS
  // coordinates. The native, settled pass still draws the original paths.
  private repeatDots(ctx:CanvasRenderingContext2D,width:number,height:number,ratio:number,step:number,offset:Point,color:string){
    if(typeof OffscreenCanvas==="undefined"||!ctx.createPattern)return false;
    const side=Math.ceil(step*ratio)|1;
    let dot=this.dot;
    if(!dot||dot.step!==step||dot.ratio!==ratio||dot.color!==color){
      const tile=new OffscreenCanvas(side,side),brush=tile.getContext("2d");
      if(!brush)return false;
      brush.fillStyle=color;brush.beginPath();
      brush.arc(side/2,side/2,RADIUS*side/step,0,2*Math.PI);brush.fill();
      const pattern=ctx.createPattern(tile,"repeat");
      if(!pattern?.setTransform)return false;
      this.dot=dot={step,ratio,color,pattern};
    }
    dot.pattern.setTransform({a:step/side,d:step/side,e:phase(offset.x,step)-step/2,f:phase(offset.y,step)-step/2});
    ctx.fillStyle=dot.pattern;
    ctx.fillRect(0,0,width,height);
    return true;
  }

  private tile(cols:number,rows:number,step:number){
    if(!this.Path)return;
    const slot=(cols<SIDE?1:0)+(rows<SIDE?2:0),cached=this.tiles[slot];
    if(cached?.cols===cols&&cached.rows===rows)return cached.path;
    const path=new this.Path();appendMarks(path,cols,rows,step,this.cross);
    this.tiles[slot]={cols,rows,path};
    return path;
  }

  /** The caller applies the CSS-to-device transform and any CSS-space damage clip. */
  draw(ctx:CanvasRenderingContext2D,width:number,height:number,ratio:number,zoom:number,offset:Point,
    pattern:CanvasBackground,color:string,damage?:Rect,preview=false){
    if(damage&&(Math.max(0,damage.min.x)>=Math.min(width,damage.max.x)||
      Math.max(0,damage.min.y)>=Math.min(height,damage.max.y)))return;
    const grid=canvasGrid(pattern,zoom);
    if(!grid||pattern==="none")return;
    const step=grid.step*zoom;
    if(!Number.isFinite(step)||step<=0)return;
    if(pattern==="dots"){
      if(preview&&ratio<.9&&width*height>15_000*step*step&&this.repeatDots(ctx,width,height,ratio,step,offset,color))return;
      ctx.fillStyle=color;
      this.marks(ctx,width,height,ratio,step,offset,false,damage);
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
      if(pattern==="cross")this.marks(ctx,width,height,ratio,step,offset,true,damage);
      else strokeGrid(ctx,width,height,step,offset,pattern);
    }
    ctx.restore();
  }

  private marks(ctx:CanvasRenderingContext2D,width:number,height:number,ratio:number,step:number,offset:Point,cross:boolean,damage?:Rect){
    const pad=cross?3:0;
    if(step!==this.step||cross!==this.cross){this.step=step;this.cross=cross;this.tiles=[];}
    const left=phase(offset.x+pad,step)-pad,top=phase(offset.y+pad,step)-pad;
    width+=pad;height+=pad;
    if(left>=width||top>=height)return;

    // Keep the full-frame tile origins and edge shapes, even on a fractional pan.
    // Marks outside the clip can reach it by their radius plus one device pixel.
    const reach=(cross?pad:RADIUS)+1/ratio;
    const minX=damage?damage.min.x-reach:-Infinity,maxX=damage?damage.max.x+reach:Infinity;
    const minY=damage?damage.min.y-reach:-Infinity,maxY=damage?damage.max.y+reach:Infinity;

    const drawMarks=()=>{
      ctx.beginPath();
      for(let x=left;x<width;x+=step)for(let y=top;y<height;y+=step){
        if(x>=minX&&x<=maxX&&y>=minY&&y<=maxY)mark(ctx,x,y,cross);
      }
      if(cross)ctx.stroke();else ctx.fill();
    };
    // Small grids (including high zoom) already fit in one inexpensive path.
    if(Math.ceil(width/step)*Math.ceil(height/step)<=SIDE*SIDE){
      drawMarks();
      return;
    }

    // Advance the actual visible centers, including at the last partially visible tile.
    for(let x=left;x<width&&x<=maxX;){
      const tileX=x;let cols=0;
      while(cols<SIDE&&x<width){cols++;x+=step;}
      if(x-step<minX)continue;
      for(let y=top;y<height&&y<=maxY;){
        const tileY=y;let rows=0;
        while(rows<SIDE&&y<height){rows++;y+=step;}
        if(y-step<minY)continue;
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
