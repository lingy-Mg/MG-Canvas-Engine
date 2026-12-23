import {contrastInk,contrastRatio,mixHexColor} from "../platform/theme.ts";
import {textFallback} from "../platform/text-metrics.ts";
import {topicBranchProfile} from "./topic-branch.ts";
import type {DrawingPen,Frame,Line,PenPath} from "./drawing-theme.ts";

// At most two cubics per edge, independent of canvas scale or export size.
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
    else if(strength>=1&&length>60){
      // Join both halves with the same tangent to avoid a kink at the bend.
      const range=Math.min(3.4,length*.033)/length,t=.5+jitter(.085);
      const drift=jitter(range),tilt=jitter(range*.76),enter=jitter(range),leave=jitter(range);
      const mx=x+dx*t-dy*drift,my=y+dy*t+dx*drift;
      const tx=dx*.15-dy*tilt,ty=dy*.15+dx*tilt;
      path.bezierCurveTo(x+dx*.18-dy*enter,y+dy*.18+dx*enter,mx-tx,my-ty,mx,my);
      path.bezierCurveTo(mx+tx,my+ty,a-dx*.17-dy*leave,b-dy*.17+dx*leave,a,b);
    }else{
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
  const {move,edge,curve,jitter}=pencil(path,variant,item.decoration&&!item.calendarHeader?strength*.72:strength);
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
    const amount=Math.min(i?1.85:1.5,size*.054);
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
      const k=r*(.447715+jitter(.08)),shake=Math.min(amount,r*.18);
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

// Bow the sides of an arrowhead while locking its tip, notch and shaft join.
function heads(path:PenPath,item:Line,variant:number){
  if(!item.arrows)return;
  const {move,curve}=pencil(path,variant,1);
  for(const head of item.arrows.heads){
    move(head[0].x,head[0].y);
    for(let i=0;i<head.length;i++){
      const a=head[i],b=head[(i+1)%head.length],dx=b.x-a.x,dy=b.y-a.y;
      const swing=Math.min(1.4,Math.hypot(dx,dy)*.12);
      curve(a.x+dx*.3,a.y+dy*.3,a.x+dx*.7,a.y+dy*.7,b.x,b.y,swing);
    }
    path.closePath();
  }
}

const handwritten='"Segoe Print", "Chalkboard SE", KaiTi, STKaiti, "Kaiti SC", '+textFallback;
function createPen(strength:number,repeat=false):DrawingPen{
  return {
    frame:(path,item,variant)=>frame(path,item,variant,strength,repeat),
    line:(path,item,variant)=>line(path,item,variant,strength,repeat),
    lettering:strength?handwritten:undefined,
    uniform:strength===0,
  };
}
// The manuscript has clean crossing construction strokes and a continuous
// pen loop at the root. Keep the ellipse inside the same topic bounds.
function manuscriptFrame(path:PenPath,item:Frame,variant:number){
  const {width:w,height:h}=item.box;
  if(item.underline||item.rule||item.shape!=="rect")return frame(path,item,variant,.36);
  const {move,edge,curve,jitter}=pencil(path,variant,.62);
  if(item.topicId&&item.topicDepth===0){
    for(const offset of [0,2.45]){
      const cx=w*.5+jitter(1.6),cy=h*.5+jitter(2),x=w-offset,y=cy+jitter(3)+offset*1.8;
      move(x,y);
      curve(x,cy-h*.29,cx+w*.27,offset,cx,offset,2.6);
      curve(cx-w*.28,offset,offset,cy-h*.26,offset,cy,2.6);
      curve(offset,cy+h*.29,cx-w*.26,h-offset,cx,h-offset,2.6);
      curve(cx+w*.26,h-offset,x,cy+h*.26,x,y,2.6);
      path.closePath();
    }
    return;
  }
  if(item.radius||Math.min(w,h)<22)return frame(path,item,variant,.52);
  const tail=Math.min(5.5,Math.min(w,h)*.055);
  const extra=()=>tail*(.85+jitter(.45));
  move(0,0);edge(w,0);edge(w,h);edge(0,h);edge(0,0);path.closePath();
  for(const x of [0,w])for(const y of [0,h]){
    move(x+(x?1:-1)*extra(),y+jitter(.75));edge(x,y);edge(x+jitter(.75),y+(y?1:-1)*extra());
  }
}

export const finelinePen:DrawingPen={
  ...createPen(.54),handwriting:"fineline",heads,
  hatch:{size:27,width:1.12,selective:true,opacity:{shape:.54,mindmap:.51},
    path:"M-1 1L1 -1 M-1 14Q5 8 14 -1 M-1 28Q13 13 28 -1 M13 28Q18 22 28 13 M26 28L28 26"},
};
export const manuscriptPen:DrawingPen={...createPen(.46),handwriting:"manuscript",frame:manuscriptFrame,heads};

export const inkPen=createPen(.38);
export const markerPen:DrawingPen={...createPen(1.1),handwriting:"journal",heads};
export const blueprintPen=createPen(0);

// Preserve authored color relationships. Pale equal-color strokes on the
// original light paper need an ink edge to remain legible at overview scale.
export const sketchPen:DrawingPen={
  ...createPen(1.15,true),handwriting:"draft",heads,
  outline:(fill,stroke)=>(contrastRatio(fill,stroke)??Infinity)<1.75?mixHexColor(stroke,contrastInk(fill),.38):stroke,
  hatch:{size:36,width:1.2,opacity:{shape:.19,mindmap:.12},
    path:"M-1 1L1 -1 M-1 14Q9 7 14 -1 M-1 25Q11 11 25 -1 M-1 37Q19 21 37 -1 M14 37Q26 23 37 14 M25 37Q29 29 37 25"},
};
