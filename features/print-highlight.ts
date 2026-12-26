import type {Rect} from "../core/geometry.ts";
import {inkSegmentHull,type InkPoint} from "./ink.ts";

type Span={lo:number;hi:number};

// A page-sized dashed path behind a clip makes Chromium write the invisible
// dashes into the PDF too, once per stroke. Intersect the ink with x+y=constant
// instead. Along each diagonal y is the parameter, so a 1 mm dash cycle
// advances y by 1/sqrt(2) mm. Both phases stay fixed across overlapping tiles.
export function highlightDashes(points:readonly InkPoint[],{min,max}:Rect,mm:number,
  draw:(x:number,y:number,step:number)=>void){
  if(!(mm>0&&Number.isFinite(mm)))return;
  const pitch=2.8/mm,period=1/(mm*Math.SQRT2);
  const first=Math.ceil((min.x+min.y)/pitch),last=Math.floor((max.x+max.y)/pitch);
  const rows=new Map<number,Span[]>();
  function add(i:number,low:number,high:number){
    const sum=i*pitch;
    const lo=Math.max(low,min.y,sum-max.x),hi=Math.min(high,max.y,sum-min.x);
    if(hi<=lo)return;
    const spans=rows.get(i);
    if(!spans){rows.set(i,[{lo,hi}]);return;}
    // Most consecutive samples overlap. Do not keep a span for every disk.
    const tail=spans[spans.length-1];
    if(lo<=tail.hi&&hi>=tail.lo){
      tail.lo=Math.min(lo,tail.lo);tail.hi=Math.max(hi,tail.hi);
    }else spans.push({lo,hi});
  }
  for(let j=0;j<points.length;j++){
    const p=points[j],centre=p.x+p.y,r=p.radius*Math.SQRT2;
    const end=Math.min(last,Math.floor((centre+r)/pitch));
    for(let i=Math.max(first,Math.ceil((centre-r)/pitch));i<=end;i++){
      const delta=i*pitch-centre,mid=p.y+delta/2;
      const half=Math.sqrt(Math.max(0,r*r-delta*delta))/2;
      add(i,mid-half,mid+half);
    }
    // Use exactly the same tapered contact area as the color stroke.
    const hull=points[j+1]&&inkSegmentHull(p,points[j+1]);
    if(!hull)continue;
    const sums=hull.map(q=>q.x+q.y);
    const stop=Math.min(last,Math.floor(Math.max(...sums)/pitch));
    for(let i=Math.max(first,Math.ceil(Math.min(...sums)/pitch));i<=stop;i++){
      let low=Infinity,high=-Infinity;
      for(let a=3,b=0;b<4;a=b++){
        if(sums[a]===sums[b])continue;
        const t=(i*pitch-sums[a])/(sums[b]-sums[a]);
        if(t<0||t>1)continue;
        const y=hull[a].y+t*(hull[b].y-hull[a].y);
        low=Math.min(low,y);high=Math.max(high,y);
      }
      add(i,low,high);
    }
  }
  for(const [i,spans] of rows){
    spans.sort((a,b)=>a.lo-b.lo);
    for(let j=0;j<spans.length;j++){
      const lo=spans[j].lo;
      let hi=spans[j].hi;
      while(j+1<spans.length&&spans[j+1].lo<=hi)hi=Math.max(hi,spans[++j].hi);
      for(let k=Math.floor(lo/period);k*period<hi;k++){
        const y=Math.max(lo,k*period),to=Math.min(hi,(k+.35)*period);
        if(to>y)draw(i*pitch-y,y,to-y);
      }
    }
  }
}
