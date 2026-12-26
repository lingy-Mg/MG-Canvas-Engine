import {worldToScreen,type Box,type Camera} from "../../core/geometry.ts";
import {canvasThemes,type WorkspaceTheme} from "../../platform/theme.ts";
import {nodeFont} from "../../platform/text-metrics.ts";
import type {Scene} from "../../scene/board.ts";
import type {AlignmentGuide} from "../../session/drag-alignment.ts";
import type {SizeGuide} from "../../session/resize-alignment.ts";
import {rotationHandle} from "../../session/resize.ts";

export type SnapGuide=AlignmentGuide|SizeGuide;
type Area={left:number;top:number;right:number;bottom:number};
export type MeasurementSpace=Area & {occlusions?:readonly Area[];widthLabel:string;heightLabel:string};
type Label=Area & {text:string;x:number;y:number};
const gap=2;
const overlaps=(a:Area,b:Area)=>a.left<b.right+gap&&a.right>b.left-gap&&a.top<b.bottom+gap&&a.bottom>b.top-gap;
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));

/** Geometry is in CSS pixels throughout. Lay out labels only after the latest
 * selection handles, panels and the actually visible part of the ruler are known. */
export function drawSnapGuides(c:CanvasRenderingContext2D,guides:readonly SnapGuide[],camera:Camera,theme:WorkspaceTheme,
    width:number,height:number,space?:MeasurementSpace,box?:Box,scene:Scene=[]){
  const palette=canvasThemes[theme],z=camera.zoom,o=camera.offset;
  const area=space??{left:0,top:0,right:width,bottom:height};
  const taken:Area[]=[...space?.occlusions??[]];
  c.save();c.lineCap="butt";c.font=nodeFont(11,650);c.textAlign="center";c.textBaseline="middle";
  if(box&&guides.some(g=>g.kind!=="alignment")){
    const {knob,base}=rotationHandle(box,camera);
    taken.push({left:Math.min(knob.x,base.x)-7,right:Math.max(knob.x,base.x)+7,top:knob.y-7,bottom:base.y+7});
    const start=worldToScreen(box.at,camera);
    for(const u of [0,.5,1])for(const v of [0,.5,1]){
      if(u===.5&&v===.5)continue;
      const x=start.x+box.width*z*u,y=start.y+box.height*z*v;
      taken.push({left:x-6,right:x+6,top:y-6,bottom:y+6});
    }
  }
  const halfWidth=(text:string)=>Math.ceil((c.measureText(text)?.width??text.length*7)/2)+5;
  function candidate(text:string,x:number,y:number,half:number,checkObjects=false):Label|undefined{
    const label={text,x,y,left:x-half,right:x+half,top:y-9,bottom:y+9};
    if(label.left<area.left+gap||label.right>area.right-gap||label.top<area.top+gap||label.bottom>area.bottom-gap||
      taken.some(r=>overlaps(label,r)))return;
    // Objects outside the gap must not be covered by an external label.
    if(checkObjects&&scene.length<=512&&scene.some(({bounds:b,section})=>!section&&overlaps(label,{
      left:o.x+b.min.x*z,right:o.x+b.max.x*z,top:o.y+b.min.y*z,bottom:o.y+b.max.y*z})))return;
    return label;
  }
  function paint(label:Label,color:string){
    c.fillStyle=color;c.beginPath();c.roundRect(label.left,label.top,label.right-label.left,18,5);c.fill();
    c.fillStyle=palette.bg;c.fillText(label.text,label.x,label.y);
  }
  function line(vertical:boolean,at:number,start:number,end:number,tick=0){
    const point=(v:number,p:number)=>vertical?[p,v] as const:[v,p] as const;
    c.moveTo(...point(start,at));c.lineTo(...point(end,at));
    if(tick>0)for(const v of [start,end]){c.moveTo(...point(v,at-tick));c.lineTo(...point(v,at+tick));}
  }
  function size(guide:SizeGuide){
    const vertical=guide.axis==="y",cross=vertical?"x":"y";
    const low=vertical?area.top:area.left,high=vertical?area.bottom:area.right;
    c.strokeStyle=palette.guide;c.lineWidth=1.2;c.setLineDash([]);
    for(const frame of [guide.box,guide.reference]){
      const min=worldToScreen(frame.min,camera),max=worldToScreen(frame.max,camera);
      const start=min[guide.axis],end=max[guide.axis],mid=(start+end)/2;
      const other=frame===guide.box?guide.reference:guide.box;
      const first=frame.max[cross]<=other.min[cross]?-1:1;
      const value=String(guide.size),prefix=frame===guide.box&&space?(vertical?space.heightLabel:space.widthLabel):"";
      let label:Label|undefined,at:number|undefined;
      for(const text of prefix?[prefix+value,value]:[value]){
        const half=halfWidth(text),along=vertical?9:half,offset=vertical?half+12:21;
        const a=Math.max(low,start)+along+gap,b=Math.min(high,end)-along-gap;
        if(a>b)continue;
        const pos=clamp(mid,a,b);
        for(const side of [first,-first]){
          const next=side<0?min[cross]-offset:max[cross]+offset;
          label=candidate(text,vertical?next:pos,vertical?pos:next,half,true);
          if(label){at=next;break;}
        }
        if(label)break;
      }
      at??=first<0?min[cross]-12:max[cross]+12;
      c.beginPath();line(vertical,at,start,end,3.5);c.stroke();
      if(label){taken.push(label);paint(label,palette.guide);}
    }
  }
  const measured=new Set<string>();
  const small:{axis:"x"|"y";key:string;text:string;low:number;high:number;start:number;end:number;at:number;distance:number}[]=[];
  for(const guide of guides){
    if(guide.kind==="size"){size(guide);continue;}
    const vertical=guide.kind==="alignment"?guide.axis==="x":guide.axis==="y";
    const along=vertical?"y":"x",cross=vertical?"x":"y",offset=o[along],at=o[cross]+guide.at*z;
    c.beginPath();
    if(guide.kind==="alignment"){
      if(!guide.runs.length)continue;
      const center=guide.source===1||guide.edge===1;
      c.strokeStyle=palette.guide;c.lineWidth=guide.paired?1.4:1.2;c.setLineDash(center?[4,3]:[]);
      for(const run of guide.runs){
        const length=(run.max-run.min)*z;
        line(vertical,at,offset+run.min*z,offset+run.max*z,!center&&length>=7?2.5:0);
      }
      c.stroke();continue;
    }
    const start=offset+guide.from*z,end=offset+guide.to*z,mid=(start+end)/2;
    const low=o[cross]+guide.lane.min*z,high=o[cross]+guide.lane.max*z;
    const half=halfWidth(guide.label),span=vertical?9:half,side=vertical?half:9;
    const p=clamp(at,low+side+2,high-side-2);
    const label=end-start>=2*span+10&&high-low>=2*side+4?
      candidate(guide.label,vertical?p:mid,vertical?mid:p,half):undefined;
    if(label){
      c.strokeStyle=palette.spacing;c.lineWidth=1.2;c.setLineDash([]);
      line(vertical,p,start,end,3);c.stroke();taken.push(label);paint(label,palette.spacing);measured.add(along+guide.label);
    }else{
      const center=box?offset+(box.at[along]+(vertical?box.height:box.width)/2)*z:mid;
      small.push({axis:along,key:along+guide.label,text:guide.label,low,high,start,end,at,distance:Math.abs(center-mid)});
    }
  }
  if(!small.length){c.restore();return;}
  // Keep every short bracket but only one number per equally spaced run.
  // Prefer the open side, then the opposite side, then the gap itself.
  const sides=new Map<string,number>();
  const labels:Label[]=[];
  c.strokeStyle=palette.spacing;c.lineWidth=1.2;c.setLineDash([]);
  for(const {key,text,axis,low,high,start,end,at} of small.sort((a,b)=>a.distance-b.distance)){
    if(measured.has(key))continue;
    const vertical=axis==="y",mid=(start+end)/2;
    const half=halfWidth(text),extent=vertical?half:9;
    const near=at>=(low+high)/2?1:-1;
    for(const sign of [near,-near,0]){
      if(!sign&&high-low<2*extent+24)continue;
      const edge=sign>0?high:low;
      const free=sign>0?(vertical?area.right:area.bottom)-edge:edge-(vertical?area.left:area.top);
      const inset=clamp(free-extent*2-gap,7,12);
      const pos=sign?edge+sign*(extent+inset):clamp(at,low+extent+12,high-extent-12);
      const label=candidate(text,vertical?pos:mid,vertical?mid:pos,half,!!sign);
      if(!label)continue;
      const anchor=sign&&sign!==near?low+high-at:at;
      sides.set(key,anchor);
      // In a very short gutter the leader can cross a corner grip. Leave
      // the grip intact, continuing the leader outside the selection.
      const root=sign&&end-start<10?edge+sign*6:anchor;
      c.beginPath();line(!vertical,mid,root,pos);c.stroke();
      labels.push(label);taken.push(label);measured.add(key);break;
    }
  }
  for(const {axis,key,at,low,high,start,end} of small){
    const cap=Math.max(0,Math.min(3,(high-low)/2));
    const anchor=clamp(sides.get(key)??at,low+cap,high-cap);
    c.beginPath();line(axis==="y",anchor,start,end,cap);c.stroke();
  }
  for(const label of labels)paint(label,palette.spacing);
  c.restore();
}
