import type {Point} from "../core/geometry.ts";
import type {InkBrushVersion,InkGeometry,InkPoint} from "./ink.ts";
import {mapInkPressure} from "./ink-pressure.ts";
import {roundJoins} from "./note-nib.ts";

// Versions 2 (round highlighter) and 3 (simulated nib) retain their old geometry.
export const inkVersions={pen:1,pencil:4,fountain:5,brush:6,marker:7,highlighter:8} as const;
const distance=(a:Point,b:Point)=>Math.hypot(b.x-a.x,b.y-a.y);

/** Contact diameter relative to the size dial, before projection and taper.
 * The device curve calibrates the hand first. Each material then responds
 * independently: rigid graphite, springy nib, splaying hairs, compressed felt. */
export function nibScale(version:InkBrushVersion|undefined,p=.5){
  switch(version){
    case inkVersions.pencil:return .52;
    case inkVersions.fountain:return .62+.52*mapInkPressure([0,.29,.6,.86,1],p);
    case inkVersions.brush:return .08+2*mapInkPressure([0,.17,.58,.90,1],p);
    case inkVersions.marker:return 1.36+.14*mapInkPressure([0,.54,.8,.94,1],p);
    case inkVersions.highlighter:return 1.74+.08*mapInkPressure([0,.55,.82,.95,1],p);
    default:return 1;
  }
}

/** No hardware pressure yet. Filter velocity in CSS pixels/ms with a time
 * constant, so coalescing, DPI and zoom don't change the weight of a gesture.
 * Only the resulting pressure is stored. Real readings supersede it. */
export class SpeedPressure {
  private previous?:Point;
  private time?:number;
  private pressure=.5;
  private readonly zoom:number;
  constructor(zoom:number){this.zoom=zoom;}
  sample(at:Point,time?:number){
    const step=this.previous?distance(this.previous,at)*this.zoom:0;
    const dt=(time??NaN)-(this.time??NaN);
    if(step>0&&Number.isFinite(dt)&&dt>0){
      const speed=step/Math.min(64,dt);
      const target=.18+.57/(1+(speed/.67)**1.6);
      this.pressure+=(target-this.pressure)*(1-Math.exp(-dt/32));
    }
    this.previous={...at};this.time=time;
    return this.pressure;
  }
}

const ease=(v:number)=>{const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t);};

/** Vary width over arc length, including explicit knots inside long, sparsely
 * sampled flicks. A tap or very short dash retains the footprint of the tip. */
function flex(line:readonly InkPoint[],width:number,tip:{entry:number;exit:number;attack:number;lift:number}){
  let length=0;
  const arc=line.map((p,i)=>length+=i?distance(line[i-1],p):0);
  const strength=ease((length/width-.35)/1.7);
  if(!strength)return line;
  const entry=Math.min(width*tip.entry,length*.24);
  const exit=Math.min(width*tip.exit,length*.42);
  const cuts=[entry*.25,entry*.5,entry*.75,entry,length-exit,length-exit*.75,length-exit*.5,length-exit*.25];
  const result:InkPoint[]=[];
  function add(p:InkPoint,s:number){
    const attack=tip.attack*(1-ease(s/entry));
    const lift=tip.lift*(1-ease((length-s)/exit));
    result.push({...p,radius:p.radius*(1-strength*Math.max(attack,lift))});
  }
  add(line[0],0);
  let cut=0;
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i];
    while(cut<cuts.length&&cuts[cut]<=arc[i]){
      const s=cuts[cut++];
      if(s<=arc[i-1]||s>=arc[i])continue;
      const t=(s-arc[i-1])/(arc[i]-arc[i-1]);
      const pressure=a.pressure===undefined?{}:{pressure:a.pressure+(b.pressure!-a.pressure)*t};
      add({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,radius:a.radius+(b.radius-a.radius)*t,...pressure},s);
    }
    add(b,arc[i]);
  }
  return result;
}

/** The bristles spread under load and take slightly longer to spring back.
 * Integrate a damped response over distance with linearly changing pressure.
 * Stationary pen readings are intentional changes, not motion to smooth. */
function splay(line:readonly InkPoint[],width:number){
  let radius=line[0].radius;
  return line.map((p,i)=>{
    const a=line[i-1];
    const ds=i?distance(a,p)/width:0;
    if(!ds){radius=p.radius;return p;}
    const step=ds/(p.radius>=a.radius ? .18 : .34),gain=-Math.expm1(-step);
    radius+=(a.radius-radius)*gain+(p.radius-a.radius)*(1-gain/step);
    return {...p,radius};
  });
}

/** Width of the footprint projected onto the normal to the stroke. Use a
 * local chord spanning the nib to reject one-sample changes of direction.
 * The italic nib is elliptical, the broad felt tip has two flat faces. */
function directional(line:readonly InkPoint[],width:number,degrees:number,aspect:number,flat=false){
  const angle=degrees*Math.PI/180,ux=Math.cos(angle),uy=Math.sin(angle);
  let s=0,lo=0,hi=0;
  const arc=line.map((p,i)=>s+=i?distance(line[i-1],p):0);
  function at(i:number,j:number,d:number){
    const a=line[i],b=line[j];
    if(!b||arc[j]===arc[i])return a;
    const t=Math.max(0,Math.min(1,(d-arc[i])/(arc[j]-arc[i])));
    return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
  }
  return line.map((p,i)=>{
    const start=arc[i]-width*.45,end=arc[i]+width*.45;
    while(lo<i&&arc[lo+1]<=start)lo++;
    while(hi<line.length-1&&arc[hi]<end)hi++;
    const a=at(lo,lo+1,start),b=at(hi,hi-1,end),len=distance(a,b);
    if(!len)return p;
    const x=(b.x-a.x)/len,y=(b.y-a.y)/len;
    const across=Math.abs(x*uy-y*ux),along=Math.abs(x*ux+y*uy);
    const k=flat?across+aspect*along:Math.hypot(across,aspect*along);
    return {...p,radius:p.radius*k};
  });
}

/** A single swept-disk envelope feeds rendering, bounds, selection and erasing.
 * The paper grain and individual bristles are painted inside this envelope. */
export function expressiveNib({samples,at,baseWidth:w,brushVersion:v}:InkGeometry):readonly InkPoint[]{
  const raw=samples.map(([x,y,p])=>({x:x+at.x,y:y+at.y,radius:w*nibScale(v,p)/2,
    ...(v===inkVersions.pencil?{pressure:p}:{})}));
  if(raw.length<2)return raw;
  if(v===inkVersions.pencil)return flex(raw,w,{entry:.48,exit:.76,attack:.10,lift:.14});
  // A stationary pressure change must survive corner rounding.
  const line=raw.some((p,i)=>i&&p.x===raw[i-1].x&&p.y===raw[i-1].y)?raw:roundJoins(raw,w);
  if(v===inkVersions.marker)return directional(line,w,-65,.2,true);
  if(v===inkVersions.highlighter)return directional(line,w,-78,.4,true);
  if(v===inkVersions.brush)return flex(splay(line,w),w,{entry:1.6,exit:3.4,attack:.73,lift:.97});
  return flex(directional(line,w,-28,.40),w,{entry:.57,exit:1.36,attack:.18,lift:.54});
}
