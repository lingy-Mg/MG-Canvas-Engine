import type {Rect} from "../core/geometry.ts";

// World coordinates in, physical millimetres out.
export const printBatchSize=12;
type Settings=Readonly<{
  width:number;height:number;margin:number;
  scale:"fit"|number|{columns:number;rows:number}; // 1 means 96 world units per inch
  overlap:number;
}>;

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
  // Compute a single window on demand. Never allocate an array the size of the grid.
  return {width,height,columns:x.count,rows:y.count,count,mmPerUnit,
    // Jump across sparse gaps without visiting the intervening sheets.
    nextContent(start:number,groups:Iterable<{bounds:Rect}>){
      let next=count;
      for(const {bounds:b} of groups){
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
