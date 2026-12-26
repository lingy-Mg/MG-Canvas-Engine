import type {Point,Rect} from "../core/geometry.ts";
import {inkSegmentHull,type InkPoint} from "../features/ink.ts";

// Two contacts with a shared outside bit cannot touch this sheet.
export function inkOutside(view:Rect,x:number,y:number,r=0){
  return (x+r<view.min.x?1:x-r>view.max.x?2:0)|(y+r<view.min.y?4:y-r>view.max.y?8:0);
}

const xy=(p:Point)=>p.x+" "+p.y;
const arc=(r:number,sweep:number,to:Point)=>
  `A${r} ${r} 0 ${Math.abs(sweep)>Math.PI?1:0} ${sweep>0?1:0} ${xy(to)}`;
function disk({x,y,radius:r}:InkPoint){
  const half=`A${r} ${r} 0 1 1 `;
  return `M${x+r} ${y}${half}${x-r} ${y}${half}${x+r} ${y}Z`;
}

// Trace both tangents of each pressure segment. At a shared disk the two
// round caps cover one full turn plus the two exposed join arcs. Removing
// that redundant turn preserves the nonzero fill even on a retraced stroke.
export function printInkPath(points:readonly InkPoint[],view:Rect){
  const first=points[0],parts:string[]=[];
  if(!first)return {d:""};
  if(points.length===1)return {d:inkOutside(view,first.x,first.y,first.radius)?"":disk(first)};
  const round=points.every(p=>p.radius===first.radius);
  const back:string[]=[];
  let heading=0,tilt=0,returnTo:Point=first,active=false;
  function finish(p:InkPoint){
    if(active&&!round){
      parts.push(arc(p.radius,Math.PI+2*tilt,returnTo),back.reverse().join(""),"Z");
      back.length=0;
    }
    active=false;
  }
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    if(inkOutside(view,a.x,a.y,a.radius+.01)&inkOutside(view,b.x,b.y,b.radius+.01)){
      finish(a);continue;
    }
    if(round){
      if(!active)parts.push("M"+xy(a));
      parts.push("L"+xy(b));active=true;continue;
    }
    const hull=inkSegmentHull(a,b);
    if(!hull){
      finish(a);parts.push(disk(a.radius>=b.radius?a:b));continue;
    }
    const dx=b.x-a.x,dy=b.y-a.y;
    const angle=Math.atan2(dy,dx),slope=Math.asin((b.radius-a.radius)/Math.hypot(dx,dy));
    if(!active){
      parts.push("M"+xy(hull[1]));
      back.push(arc(a.radius,Math.PI-2*slope,hull[1]));
    }else{
      const turn=Math.atan2(Math.sin(angle-heading),Math.cos(angle-heading));
      parts.push(arc(a.radius,turn+tilt-slope,hull[1]));
      back.push(arc(a.radius,-turn+tilt-slope,returnTo));
    }
    parts.push("L"+xy(hull[2]));
    back.push("L"+xy(hull[0]));
    returnTo=hull[3];heading=angle;tilt=slope;active=true;
  }
  finish(points[points.length-1]);
  return {d:parts.join(""),width:round?first.radius*2:undefined};
}
