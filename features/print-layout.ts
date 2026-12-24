import type {Point,Rect} from "../core/geometry.ts";

// World coordinates in, physical millimetres out.
export const printBatchSize=12;
export type PrintExtent={bounds:Rect}|{from:Point;to:Point;pad:number};
type Settings=Readonly<{
  width:number;height:number;margin:number;
  scale:"fit"|number|{columns:number;rows:number}; // 1 means 96 world units per inch
  overlap:number;
}>;

// Parameter interval of a segment inside a slab, including its stroke.
function interval(a:number,b:number,min:number,max:number){
  if(Math.max(a,b)<min||Math.min(a,b)>max)return;
  if(a===b)return [0,1];
  const u=(min-a)/(b-a),v=(max-a)/(b-a);
  return [Math.max(0,Math.min(u,v)),Math.min(1,Math.max(u,v))];
}

function axis(start:number,end:number,span:number,overlap:number,mmPerUnit:number){
  const length=(end-start)*mmPerUnit,step=span-overlap;
  // A scale chosen to fit exactly can overshoot by a few ulps.
  const extra=Math.max(0,(length-span)/step);
  const count=1+Math.ceil(extra-Number.EPSILON*Math.max(1,extra)*4);
  const inset=Math.max(0,(span+(count-1)*step-length)/2);
  return {count,range(low:number,high:number){
    const from=(low-start)*mmPerUnit+inset,to=(high-start)*mmPerUnit+inset;
    return [Math.max(0,Math.ceil((from-span)/step)),Math.min(count-1,Math.floor(to/step))];
  },at(index:number){
    const offset=index*step-inset;
    return {
      min:index===0?start:start+offset/mmPerUnit,
      max:index===count-1?end:start+(offset+span)/mmPerUnit,
      padding:Math.max(0,-offset),
    };
  }};
}

export function printPlan(area:Rect,{width,height,margin,scale,overlap}:Settings){
  const {min,max}=area,w=width-2*margin,h=height-2*margin;
  const limit=scale==="fit"?{columns:1,rows:1}:scale;
  if(typeof limit!=="number"&&![limit.columns,limit.rows].every(n=>Number.isSafeInteger(n)&&n>0))
    throw new RangeError("Invalid sheet limit");
  const mmPerUnit=typeof limit==="number"?limit*25.4/96:Math.min(
    (w+(limit.columns-1)*(w-overlap))/(max.x-min.x),
    (h+(limit.rows-1)*(h-overlap))/(max.y-min.y));
  if(![min.x,min.y,max.x,max.y,w,h,margin,overlap,mmPerUnit].every(Number.isFinite)||
    min.x>=max.x||min.y>=max.y||margin<0||overlap<0||overlap>=Math.min(w,h)||mmPerUnit<=0)
    throw new RangeError("Invalid print dimensions");
  const seam=scale==="fit"?0:overlap;
  const x=axis(min.x,max.x,w,seam,mmPerUnit),y=axis(min.y,max.y,h,seam,mmPerUnit);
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
  // Compute a single window on demand. Never allocate an array the size of the grid.
  return {width,height,columns:x.count,rows:y.count,count,mmPerUnit,
    // Jump across sparse gaps without visiting the intervening sheets.
    nextContent(start:number,groups:Iterable<PrintExtent>){
      let next=count;
      for(const part of groups){
        if("from" in part){
          next=Math.min(next,nextLine(start,part.from,part.to,part.pad));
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
