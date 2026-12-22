import {contrastInk,mixHexColor} from "../platform/theme.ts";
import {textFallback} from "../platform/text-metrics.ts";
import {topicBranchProfile} from "./topic-branch.ts";
import type {DrawingPen,Frame,Line,PenPath} from "./drawing-theme.ts";

// One low-frequency bend per edge. The cost of a 100,000-unit frame is
// identical to that of a small node, even at high export resolutions.
function pencil(path:PenPath,variant:number,strength:number){
  let state=(variant+1)*7919,x=0,y=0;
  function jitter(amplitude:number){
    state=(Math.imul(1664525,state)+1013904223)>>>0;
    return (state/2147483648-1)*amplitude*strength;
  }
  function move(a:number,b:number){
    x=a;y=b;path.moveTo(a,b);
  }
  function edge(a:number,b:number){
    const dx=a-x,dy=b-y,length=Math.sqrt(dx*dx+dy*dy);
    if(!strength||length<7)path.lineTo(a,b);
    else{
      const sway=Math.min(3.6,length*.045)/length;
      const k=jitter(sway),l=jitter(sway);
      path.bezierCurveTo(x+dx*.31-dy*k,y+dy*.31+dx*k,x+dx*.72-dy*l,y+dy*.72+dx*l,a,b);
    }
    x=a;y=b;
  }
  function curve(cx:number,cy:number,dx:number,dy:number,a:number,b:number,amount:number){
    path.bezierCurveTo(cx+jitter(amount),cy+jitter(amount),dx+jitter(amount),dy+jitter(amount),a,b);
    x=a;y=b;
  }
  return {move,edge,curve,jitter};
}

function frame(path:PenPath,item:Frame,variant:number,strength:number,repeat=false){
  const {width:w,height:h}=item.box;
  const {move,edge,curve,jitter}=pencil(path,variant,strength);
  if(item.rule){
    if(w>h){move(0,h/2);edge(w,h/2);}
    else{move(w/2,0);edge(w/2,h);}
    return;
  }
  if(item.underline){
    move(0,h);edge(w,h);
    return;
  }
  const size=Math.min(w,h),r=Math.min(item.calendarTone==="weekend"?14:item.radius,size/2);
  if(!strength&&item.shape==="rect"&&size>=18&&r<size*.45&&(!item.decoration||item.calendarHeader)){
    const k=Math.min(10,size*.18);
    move(k,0);edge(w,0);edge(w,h-k);edge(w-k,h);edge(0,h);edge(0,k);path.closePath();
    return;
  }
  const passes=repeat&&size>=28&&!item.decoration?2:1;
  for(let i=0;i<passes;i++){
    const amount=Math.min(i?2.1:1.25,size*.049);
    const n=()=>jitter(amount);
    if(item.shape!=="rect"){
      const x=w/2+n(),y=n();
      move(x,y);
      if(item.shape==="diamond"){
        edge(w+n(),h/2+n());edge(w/2+n(),h+n());edge(n(),h/2+n());
      }else{edge(w+n(),h+n());edge(n(),h+n());}
      edge(x,y);
    }else if(r<1){
      const x=n(),y=n();
      move(x,y);edge(w+n(),n());edge(w+n(),h+n());edge(n(),h+n());edge(x,y);
    }else{
      // Offset each corner as a unit so small radii don't reverse direction.
      const k=r*.447715,shake=Math.min(amount,r*.18);
      const x=n(),y=n(),a=n(),b=n(),c=n(),d=n(),e=n(),f=n();
      move(r+x,y);edge(w-r+a,b);
      curve(w-k+a,b,w+a,k+b,w+a,r+b,shake);
      edge(w+c,h-r+d);curve(w+c,h-k+d,w-k+c,h+d,w-r+c,h+d,shake);
      edge(r+e,h+f);curve(k+e,h+f,e,h-k+f,e,h-r+f,shake);
      edge(x,r+y);curve(x,k+y,k+x,y,r+x,y,shake);
    }
    path.closePath();
  }
}

function line(path:PenPath,item:Line,variant:number,strength:number,repeat=false){
  const points=item.arrows?.shaft??item.points;
  if(points.length<2)return;
  const {move,edge,curve,jitter}=pencil(path,variant,strength);
  // Never double an even-odd fill or offset the phase of a dashed route.
  const passes=!repeat||item.closed||item.linePattern&&item.linePattern!=="solid"||points.length>64?1:2;
  for(let pass=0;pass<passes;pass++){
    const first=points[0],last=points[points.length-1];
    if(item.junction){
      const {xStart,mid,xEnd}=topicBranchProfile(item);
      move(xStart,first.y);curve(mid,first.y,mid,last.y,xEnd,last.y,Math.min(3,Math.abs(xEnd-xStart)*.08));
      continue;
    }
    move(first.x,first.y);
    if(item.segments){
      for(const {from,to,controls} of item.segments){
        if(!controls)edge(to.x,to.y);
        else curve(controls.c1.x,controls.c1.y,controls.c2.x,controls.c2.y,to.x,to.y,
          Math.min(3,(Math.abs(from.x-to.x)+Math.abs(from.y-to.y))*.055));
      }
    }else if(item.curved&&points.length===4){
      curve(points[1].x,points[1].y,points[2].x,points[2].y,last.x,last.y,3);
    }else if(item.sampled&&points.length>2){
      // Sampled curves need smooth drift across adjacent short samples.
      // Lock both ends to their ports, including the trimmed arrow shafts.
      const dx=jitter(1.9),dy=jitter(1.9);
      for(let i=1;i<points.length-1;i++){
        const t=i/(points.length-1),s=4*t*(1-t);
        path.lineTo(points[i].x+dx*s,points[i].y+dy*s);
      }
      path.lineTo(last.x,last.y);
    }else for(let i=1;i<points.length;i++)edge(points[i].x,points[i].y);
    if(item.closed)path.closePath();
  }
}

const handwritten='"Segoe Print", "Chalkboard SE", KaiTi, STKaiti, "Kaiti SC", '+textFallback;
function createPen(strength:number,repeat=false):DrawingPen{
  return {
    frame:(path,item,variant)=>frame(path,item,variant,strength,repeat),
    line:(path,item,variant)=>line(path,item,variant,strength,repeat),
    lettering:strength?handwritten:undefined,
    outline:(_,stroke)=>stroke,
    uniform:strength===0,
  };
}
export const inkPen=createPen(.38);
export const markerPen=createPen(.64);
export const blueprintPen=createPen(0);

// Keep the authored colors of older sketches, with a much quieter second
// contour and more space between pencil strokes. Leave text-heavy cards clean.
export const sketchPen:DrawingPen={
  ...createPen(.55,true),
  outline:(fill,stroke)=>fill===stroke&&fill!=="transparent"?mixHexColor(stroke,contrastInk(fill),.36):stroke,
  hatch:{size:32,width:1,opacity:{shape:.13,mindmap:.08},
    path:"M-1 1L1 -1 M-1 17Q8 7 17 -1 M-1 33Q14 16 33 -1 M15 33Q24 25 33 15 M31 33L33 31"},
};
