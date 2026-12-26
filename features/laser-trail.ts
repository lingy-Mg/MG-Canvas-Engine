import type {Point} from "../core/geometry.ts";

export const LASER_HOLD_PX=72;
export type LaserSegment=Readonly<{from:Point;to:Point;length:number}>;

/** Retain the end by travelled distance, not sample count or elapsed time.
 * Return just the part that has left the tail, ready to start fading. */
export class LaserTail {
  private distance=0;
  private segments:LaserSegment[]=[];
  get held():readonly LaserSegment[]{return this.segments;}
  append(points:readonly Point[],zoom:number){
    for(let i=1;i<points.length;i++){
      const from=points[i-1],to=points[i],length=Math.hypot(to.x-from.x,to.y-from.y)*zoom;
      if(!Number.isFinite(length)||length<=0)continue;
      this.segments.push({from,to,length});
      this.distance+=length;
    }
    const fading:LaserSegment[]=[];
    let consumed=0;
    while(consumed<this.segments.length&&this.distance>LASER_HOLD_PX){
      const first=this.segments[consumed],excess=this.distance-LASER_HOLD_PX;
      if(first.length<=excess){
        fading.push(first);this.distance-=first.length;consumed++;
      }else{
        const {from,to,length}=first,t=excess/length;
        const cut={x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t};
        fading.push({from,to:cut,length:excess});
        this.segments[consumed]={from:cut,to,length:length-excess};
        this.distance=LASER_HOLD_PX;
      }
    }
    if(consumed)this.segments.splice(0,consumed);
    return fading;
  }
}
