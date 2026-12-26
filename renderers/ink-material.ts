import {inkVersions,type InkNib,type InkPoint} from "../features/ink.ts";

// Paper tooth is fixed to the sheet. Cluster fine particles around larger
// ridges, with a second, weaker diagonal fibre. Never use per-frame noise.
const tileSize=128;
const paper=new Map<string,HTMLCanvasElement|OffscreenCanvas>();
export function graphite(color:string){
  const cached=paper.get(color);
  if(cached)return cached;
  const tile=typeof document!=="undefined"?document.createElement("canvas"):
    typeof OffscreenCanvas!=="undefined"?new OffscreenCanvas(tileSize,tileSize):undefined;
  if(!tile)return;
  tile.width=tile.height=tileSize;
  const c=tile.getContext("2d");
  if(!c)return;
  const image=c.createImageData(tileSize,tileSize),rgb=parseInt(color.slice(1),16);
  let seed=731;
  const noise=Float32Array.from({length:tileSize*tileSize},()=>{
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;
  });
  const at=(x:number,y:number)=>noise[x%tileSize+(y%tileSize)*tileSize];
  for(let y=0;y<tileSize;y++)for(let x=0;x<tileSize;x++){
    const i=4*(y*tileSize+x),n=.65*at(x,y)+.22*at(x>>1,y>>1)+.13*at((x+y)>>2,y);
    image.data[i]=rgb>>16;image.data[i+1]=(rgb>>8)&255;image.data[i+2]=rgb&255;
    image.data[i+3]=255*(n-.26)*2.4;
  }
  c.putImageData(image,0,0);
  if(paper.size>=12)paper.delete(paper.keys().next().value!);
  paper.set(color,tile);
  return tile;
}

export type InkLayer={points:readonly InkPoint[];opacity:number;grain?:true};
const layers=new WeakMap<readonly InkPoint[],InkLayer[]>();

// Paper ridges take graphite first. Firmer pressure fills the valleys too.
// Split at each load threshold along the centreline, using the full contact
// width for every pass. Interpolate crossings even on widely spaced samples.
function graphiteLayers(points:readonly InkPoint[],result:InkLayer[]){
  result.push({points,opacity:.56,grain:true});
  for(let level=1;level<=7;level++){
    const threshold=level/8;
    let run:InkPoint[]=[];
    const flush=()=>{
      if(!run.length)return;
      result.push(level%2?{points:run,opacity:.27,grain:true}:{points:run,opacity:.14});
      run=[];
    };
    for(let i=0;i<points.length;i++){
      const a=points[i-1],b=points[i],loaded=b.pressure!>=threshold;
      if(a&&(a.pressure!>=threshold)!==loaded){
        const t=(threshold-a.pressure!)/(b.pressure!-a.pressure!);
        run.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,radius:a.radius+(b.radius-a.radius)*t});
        if(!loaded)flush();
      }
      if(loaded)run.push(b);
    }
    flush();
  }
}

/** Both the vector export and the canvas use the same pigment passes. */
export function pigment(points:readonly InkPoint[],nib:InkNib):InkLayer[]{
  const cached=layers.get(points);
  if(cached)return cached;
  const {baseWidth:w,brushVersion:v}=nib;
  const result:InkLayer[]=[];
  if(v===inkVersions.pencil){
    graphiteLayers(points,result);
  }else if(v===inkVersions.brush){
    let s=0;
    const core=points.map((p,i)=>{
      if(i)s+=Math.hypot(p.x-points[i-1].x,p.y-points[i-1].y)/w;
      const wet=.54+.25*Math.exp(-s/12)+.052*Math.sin(s*2.1)+.023*Math.sin(s*6.6);
      return {...p,radius:p.radius*wet};
    });
    result.push({points,opacity:.14},{points:core,opacity:.985});
  }else result.push({points,opacity:v===inkVersions.marker ? .72 : 1});
  layers.set(points,result);
  return result;
}

// Offset and half-width of each tuft, as a fraction of the contact radius.
const tufts=[[-.956,.014],[-.886,.024],[-.81,.044],[-.68,.072],[-.576,.095],[-.46,.095],
  [.51,.113],[.63,.08],[.712,.051],[.794,.036],[.86,.02],[.933,.014]];
const edges=[[-.93,.07],[.93,.07]];
/** Bristles follow a damped normal. Keep their orientation through a
 * reversal, so the hairs fold back instead of swapping sides at the turn. */
export function inkRibbons(points:readonly InkPoint[],nib:InkNib,path:Pick<CanvasPath,"moveTo"|"lineTo"|"closePath">,ox=0,oy=0){
  const brush=nib.brushVersion===inkVersions.brush;
  if((!brush&&nib.brushVersion!==inkVersions.marker)||points.length<2)return;
  let nx=0,ny=0,arc=0;
  const frames=points.map((p,i)=>{
    const a=points[i-1]??p,b=points[i+1]??p,len=Math.hypot(b.x-a.x,b.y-a.y);
    const ds=Math.hypot(p.x-a.x,p.y-a.y)/nib.baseWidth;
    arc+=ds;
    if(len){
      const x=(a.y-b.y)/len,y=(b.x-a.x)/len;
      const follow=nx||ny?1-Math.exp(-ds*3.8):1;
      const sign=nx*x+ny*y<0?-1:1;
      nx+=follow*(sign*x-nx);ny+=follow*(sign*y-ny);
      const length=Math.hypot(nx,ny)||1;nx/=length;ny/=length;
    }
    return {x:p.x-ox,y:p.y-oy,dx:p.radius*nx,dy:p.radius*ny,arc,load:Math.min(1,p.radius*1.8/nib.baseWidth)};
  });
  // Each pair of edges shares one load and bend sample. Keep only the
  // return distance and replay it in reverse to preserve the closed path.
  const back=brush?new Float64Array(frames.length):undefined;
  for(const [offset,spread] of brush?tufts:edges){
    // Vary the spacing and the pigment independently as the hairs splay,
    // run dry or bunch back together. Arc length keeps this stable on replay.
    const phase=offset*23;
    for(let i=0;i<frames.length;i++){
      const f=frames[i];
      let d=offset+spread;
      if(back){
        const bend=Math.sin(f.arc*2.7+phase)*.68+Math.cos(f.arc*5.6-phase)*.32;
        const load=.38+.58*f.load+.4*Math.cos(f.arc*3.1+phase)+.26*Math.sin(f.arc*9.3-phase);
        const center=offset+.045*bend,half=spread*Math.max(0,load);
        d=Math.max(-1,Math.min(1,center+half));
        back[i]=Math.max(-1,Math.min(1,center-half));
      }
      const x=f.x+f.dx*d,y=f.y+f.dy*d;
      if(!i)path.moveTo(x,y);else path.lineTo(x,y);
    }
    for(let i=frames.length-1;i>=0;i--){
      const f=frames[i],d=back?back[i]:offset-spread;
      path.lineTo(f.x+f.dx*d,f.y+f.dy*d);
    }
    path.closePath();
  }
  return brush ? .86 : .32;
}
