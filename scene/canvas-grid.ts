import {gridPoint,roundWorld,type Point} from "../core/geometry.ts";
import {GRID_STEP} from "../core/grid-metrics.ts";
import type {CanvasBackground} from "../platform/theme.ts";

// A document can only store whole world units. Use the closest integral rise
// to 30° and double both axes together so every coarse vertex is a fine one.
export const ISO_SLOPE=Math.round(GRID_STEP/Math.sqrt(3))/GRID_STEP;
export type CanvasGrid=Readonly<{pattern:Exclude<CanvasBackground,"none">;step:number}>;

/** Visible spacing in world units. Camera translation and DPR never change the lattice. */
export function canvasGrid(pattern:CanvasBackground,zoom:number):CanvasGrid|undefined{
  if(pattern==="none"||!Number.isFinite(zoom)||zoom<=0)return;
  let step=GRID_STEP;
  while(step*zoom<14)step*=2;
  return {pattern,step};
}

type Limit={fixed:Point;direction:Point;minimum:{width:number;height:number}};

/** A side grip can only change one axis. Corners must land on an actual vertex,
 * including when the closest one would collapse a frame below its minimum size. */
export function gridTarget(point:Point,grid?:CanvasGrid,limit?:Limit):Point{
  if(!grid)return gridPoint(point);
  const {pattern,step}=grid;
  function nearest(axis:"x"|"y",period:number,offset=0){
    const raw=point[axis];
    if(limit&&!limit.direction[axis]||axis==="x"&&pattern==="lines")return raw;
    let index=Math.round((raw-offset)/period);
    if(limit){
      const size=axis==="x"?limit.minimum.width:limit.minimum.height;
      const fixed=limit.fixed[axis]-offset;
      index=limit.direction[axis]>0?Math.max(index,Math.ceil((fixed+size)/period)):
        Math.min(index,Math.floor((fixed-size)/period));
    }
    return index*period+offset;
  }
  if(pattern!=="isometric")return gridPoint({x:nearest("x",step),y:nearest("y",step)});
  const rise=roundWorld(step*ISO_SLOPE);
  if(limit&&(!limit.direction.x||!limit.direction.y))return gridPoint({x:nearest("x",step),y:nearest("y",rise)});
  // Interleaved even and odd columns. Rounding x and y independently can
  // otherwise choose the middle of a vertical segment instead of a crossing.
  const even={x:nearest("x",2*step),y:nearest("y",2*rise)};
  const odd={x:nearest("x",2*step,step),y:nearest("y",2*rise,rise)};
  const distance=(p:Point)=>(p.x-point.x)**2+(p.y-point.y)**2;
  return gridPoint(distance(even)<=distance(odd)?even:odd);
}
