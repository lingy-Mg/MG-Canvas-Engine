import {worldToScreen,type Camera,type Point} from "../core/geometry.ts";
import type {InkPoint} from "./ink.ts";

export type LaserSample=Point&{timeStamp?:number};
type Knot=Point&{time:number};
const trailMs=160;
export const LASER_RELEASE_MS=980;

function between(a:Knot,b:Knot,t:number):Knot{
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,time:a.time+(b.time-a.time)*t};
}

// The moving cutoff can fall between two readings. Interpolate it so the
// tail recedes continuously even when the pointer reports large steps.
function since(points:Knot[],cutoff:number){
  if(points[0].time>=cutoff)return points;
  const first=points.findIndex(p=>p.time>cutoff);
  if(first<0)return [];
  const a=points[first-1],b=points[first];
  return [between(a,b,(cutoff-a.time)/(b.time-a.time)),...points.slice(first)];
}

// Round the joins with midpoint quadratics. Keep both endpoints exact and
// subdivide long time steps too, so a sparse event still has a curved taper.
function smooth(points:readonly Knot[]){
  if(points.length<2)return points.slice();
  const curve=[points[0]];
  for(let i=0;i<points.length;i++){
    const a=curve.at(-1)!,b=points[i],c=points[i+1]?between(b,points[i+1],.5):b;
    const steps=Math.max(2,Math.ceil((c.time-a.time)/12));
    for(let j=1;j<steps;j++){
      const t=j/steps;
      curve.push(between(between(a,b,t),between(b,c,t),t));
    }
    curve.push(c);
  }
  return curve;
}

/** The live trail follows the last fraction of a second of motion. Lifting
 * freezes that centerline and lets each part thin out on its own clock. */
export class LaserTail {
  private points:Knot[]=[];
  private curve:Knot[]=[];

  append(samples:readonly LaserSample[],now:number){
    const points=this.points;
    for(const {x,y,timeStamp} of samples){
      const last=points.at(-1);
      if(last&&last.x===x&&last.y===y)continue;
      const time=Math.max(last?.time??0,timeStamp!==undefined&&Number.isFinite(timeStamp)?timeStamp:now);
      points.push({x,y,time});
    }
    if(!points.length)return;
    // Bound bursts from devices that report many positions on the same tick.
    if(points.length>256)points.splice(0,points.length-256);
    this.points=since(points,points.at(-1)!.time-trailMs);
    this.curve=smooth(this.points);
  }

  frame(camera:Camera,elapsed=0):InkPoint[]{
    if(!this.curve.length||elapsed>=LASER_RELEASE_MS)return [];
    const head=this.curve.at(-1)!.time;
    return since(this.curve,head+elapsed-LASER_RELEASE_MS).map(p=>{
      const age=head-p.time;
      const taper=Math.max(0,1-(age/trailMs)**3);
      const release=Math.max(0,1-((elapsed+age)/LASER_RELEASE_MS)**5);
      return {...worldToScreen(p,camera),radius:2*taper*release};
    });
  }
}
