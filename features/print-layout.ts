import {boxIntersectsRect,shapeOutlinePoints,worldToLocal,type Box,type Point,type Rect} from "../core/geometry.ts";

// World coordinates in, physical millimetres out.
export const printBatchSize=12;
export type PrintExtent={bounds:Rect}|{from:Point;to:Point;pad:number}|{box:Box};
type Settings=Readonly<{
  width:number;height:number;margin:number;
  scale:"fit"|number|{columns:number;rows:number}; // 1 means 96 world units per inch
  overlap:number;
  autoRotate?:boolean;
  // Fraction of the largest uncropped fit and position in the remaining space.
  single?:{fraction:number;position:Point};
}>;

// Parameter interval of a segment inside a slab, including its stroke.
function interval(a:number,b:number,min:number,max:number){
  if(Math.max(a,b)<min||Math.min(a,b)>max)return;
  if(a===b)return [0,1];
  const u=(min-a)/(b-a),v=(max-a)/(b-a);
  return [Math.max(0,Math.min(u,v)),Math.min(1,Math.max(u,v))];
}

// A clip on the SVG alone does not keep Chromium from writing every dash
// of a poster-length line on every page. Keep joins inside the margin and
// the distance from the original start, including the invisible segments.
export function printLineRuns(points:readonly Point[],{min,max}:Rect,pad:number){
  type Run={points:Point[];distance:number};
  const runs:Run[]=[];
  let run:Run|undefined,distance=0;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
    const x=interval(a.x,b.x,min.x-pad,max.x+pad);
    const y=interval(a.y,b.y,min.y-pad,max.y+pad);
    const from=x&&y?Math.max(x[0],y[0]):1,to=x&&y?Math.min(x[1],y[1]):0;
    if(from<=to){
      if(!run){
        run={distance:distance+from*length,points:[from?{x:a.x+from*dx,y:a.y+from*dy}:a]};
        runs.push(run);
      }
      run.points.push(to===1?b:{x:a.x+to*dx,y:a.y+to*dy});
    }
    if(to<1)run=undefined;
    distance+=length;
  }
  return runs;
}

// A rotated document can enter the tile from any corner. Return local
// vertical bounds without changing its line breaks or its original origin.
export function printRows(box:Box,{min,max}:Rect){
  if(!box.rotation)return {top:min.y-box.at.y,bottom:max.y-box.at.y};
  const ys=[min,max,{x:min.x,y:max.y},{x:max.x,y:min.y}].map(p=>worldToLocal(p,box).y);
  return {top:Math.min(...ys),bottom:Math.max(...ys)};
}

// Project the portion of the box inside a strip. Extrema lie on clipped
// edges, even if the box surrounds the entire crop or the current sheet.
function stripRange(points:readonly Point[],axis:"x"|"y",low:number,high:number){
  const other=axis==="x"?"y":"x";
  let min=Infinity,max=-Infinity;
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    const t=interval(a[axis],b[axis],low,high);
    if(!t)continue;
    const d=b[other]-a[other],p=a[other]+d*t[0],q=a[other]+d*t[1];
    min=Math.min(min,p,q);max=Math.max(max,p,q);
  }
  return [min,max];
}

function axis(start:number,end:number,span:number,overlap:number,mmPerUnit:number,position=.5){
  const length=(end-start)*mmPerUnit,step=span-overlap;
  // A scale chosen to fit exactly can overshoot by a few ulps.
  const extra=Math.max(0,(length-span)/step);
  const count=1+Math.ceil(extra-Number.EPSILON*Math.max(1,extra)*4);
  const inset=Math.max(0,span+(count-1)*step-length)*position;
  function at(index:number){
    const offset=index*step-inset;
    return {
      min:index===0?start:start+offset/mmPerUnit,
      max:index===count-1?end:start+(offset+span)/mmPerUnit,
      padding:Math.max(0,-offset),
    };
  }
  return {count,at,range(low:number,high:number,strict=false){
    const from=((low-start)*mmPerUnit+inset-span)/step,to=((high-start)*mmPerUnit+inset)/step;
    if(!strict)return [Math.max(0,Math.ceil(from)),Math.min(count-1,Math.floor(to))];
    if(low>=end||high<=start)return [count,-1];
    // Compare the nearest seams in the same world coordinates as the actual
    // clip. Converting the edge back to millimetres can round a touch to a hit.
    const left=Math.max(0,Math.round(from)),right=Math.min(count-1,Math.round(to));
    return [at(left).max<=low?left+1:left,at(right).min>=high?right-1:right];
  }};
}

// Compare physical layouts, never preview pixels. Fixed-scale tiling may use
// fewer sheets in the opposite direction to the long axis of the drawing.
export function printPlan(area:Rect,settings:Settings){
  const {width,height,autoRotate}=settings;
  const first=layout(area,settings);
  if(!autoRotate||width===height)return first;
  const second=layout(area,{...settings,width:height,height:width});
  if(first.mmPerUnit!==second.mmPerUnit)return first.mmPerUnit>second.mmPerUnit?first:second;
  if(first.count!==second.count)return first.count<second.count?first:second;
  const wide=area.max.x-area.min.x>=area.max.y-area.min.y;
  return (width>height)===wide?first:second;
}

function layout(area:Rect,{width,height,margin,scale,overlap,single}:Settings){
  const {min,max}=area,w=width-2*margin,h=height-2*margin;
  const limit=scale==="fit"?{columns:1,rows:1}:scale;
  const fit=scale==="fit"?single:undefined;
  if(fit&&(!(fit.fraction>0&&fit.fraction<=1)||![fit.position.x,fit.position.y].every(p=>p>=0&&p<=1)))
    throw new RangeError("Invalid single-page placement");
  if(typeof limit!=="number"&&![limit.columns,limit.rows].every(n=>Number.isSafeInteger(n)&&n>0))
    throw new RangeError("Invalid sheet limit");
  const mmPerUnit=typeof limit==="number"?limit*25.4/96:Math.min(
    (w+(limit.columns-1)*(w-overlap))/(max.x-min.x),
    (h+(limit.rows-1)*(h-overlap))/(max.y-min.y))*(fit?.fraction??1);
  if(![min.x,min.y,max.x,max.y,w,h,margin,overlap,mmPerUnit].every(Number.isFinite)||
    min.x>=max.x||min.y>=max.y||margin<0||overlap<0||overlap>=Math.min(w,h)||mmPerUnit<=0)
    throw new RangeError("Invalid print dimensions");
  const seam=scale==="fit"?0:overlap;
  const x=axis(min.x,max.x,w,seam,mmPerUnit,fit?.position.x);
  const y=axis(min.y,max.y,h,seam,mmPerUnit,fit?.position.y);
  const count=x.count*y.count;
  if(!Number.isSafeInteger(count))throw new RangeError("Too many pages");
  // Intersect the line with the crop first. In row-major order only the
  // current row and the next intersected row can contain the earliest hit.
  function nextLine(start:number,a:Point,b:Point,pad:number){
    const across=interval(a.x,b.x,min.x-pad,max.x+pad);
    if(!across)return count;
    const y0=a.y+(b.y-a.y)*across[0],y1=a.y+(b.y-a.y)*across[1];
    const [top,bottom]=y.range(Math.min(y0,y1)-pad,Math.max(y0,y1)+pad);
    const first=Math.max(top,Math.floor(start/x.count));
    for(let row=first;row<=Math.min(first+1,bottom);row++){
      const band=y.at(row),down=interval(a.y,b.y,band.min-pad,band.max+pad);
      if(!down)continue;
      const t0=Math.max(across[0],down[0]),t1=Math.min(across[1],down[1]);
      if(t0>t1)continue;
      const x0=a.x+(b.x-a.x)*t0,x1=a.x+(b.x-a.x)*t1;
      const [left,right]=x.range(Math.min(x0,x1)-pad,Math.max(x0,x1)+pad);
      const hit=Math.max(start,row*x.count+left);
      if(hit<=row*x.count+right)return hit;
    }
    return count;
  }
  function nextBox(start:number,box:Box){
    if(start>=count||!boxIntersectsRect(box,area))return count;
    const corners=box.rotation?shapeOutlinePoints(box,"rect"):undefined;
    const [lo,hi]=corners?stripRange(corners,"x",min.x,max.x):[box.at.y,box.at.y+box.height];
    const [top,bottom]=y.range(lo,hi,true);
    // The clipped rectangle is convex. Its occupied rows are contiguous.
    const first=Math.max(top,Math.floor(start/x.count));
    for(let row=first;row<=Math.min(first+1,bottom);row++){
      const band=y.at(row),[a,b]=corners?stripRange(corners,"y",band.min,band.max):[box.at.x,box.at.x+box.width];
      const [left,right]=x.range(a,b,true);
      const hit=Math.max(start,row*x.count+left);
      if(hit<=row*x.count+right)return hit;
    }
    return count;
  }
  // Compute a single window on demand. Never allocate an array the size of the grid.
  return {width,height,columns:x.count,rows:y.count,count,mmPerUnit,
    // Jump across sparse gaps without visiting the intervening sheets.
    nextContent(start:number,groups:Iterable<PrintExtent>){
      let next=count;
      for(const part of groups){
        if("from" in part||"box" in part){
          next=Math.min(next,"box" in part?nextBox(start,part.box):nextLine(start,part.from,part.to,part.pad));
          if(next===start)break;
          continue;
        }
        const b=part.bounds;
        if(b.max.x<min.x||b.min.x>max.x||b.max.y<min.y||b.min.y>max.y)continue;
        const [left,right]=x.range(b.min.x,b.max.x),[top,bottom]=y.range(b.min.y,b.max.y);
        let row=Math.max(top,Math.floor(start/x.count));
        if(row*x.count+right<start)row++;
        if(row<=bottom)next=Math.min(next,Math.max(start,row*x.count+left));
        if(next===start)break;
      }
      return next<count?next:undefined;
    },
    page(index:number){
      if(!Number.isInteger(index)||index<0||index>=count)throw new RangeError("Invalid print page");
      const col=x.at(index%x.count),row=y.at(Math.floor(index/x.count));
      return {
        clip:{min:{x:col.min,y:row.min},max:{x:col.max,y:row.max}},
        left:margin+col.padding,top:margin+row.padding,
        width:(col.max-col.min)*mmPerUnit,height:(row.max-row.min)*mmPerUnit,
      };
    }};
}
