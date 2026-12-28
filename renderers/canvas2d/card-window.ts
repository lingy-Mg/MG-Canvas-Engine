import type {CardGlyphs,CardLayout} from "../../features/card-content.ts";

const stride=64;
type Index={tops:Float64Array;bottoms:Float64Array;minimum:number};
const indexes=new WeakMap<CardLayout,Index>();

// Formulas use unrounded baselines and can extend well beyond the line box.
// Keep the text painter's two-em margin and allow for baseline rounding.
function upper(g:CardGlyphs){
  const f=g.formula;
  return g.baseline+(f?f.top*(g.width/f.width):-2*g.size)-1;
}
function lower(g:CardGlyphs){
  const f=g.formula;
  return g.baseline+(f?(f.top+f.height)*(g.width/f.width):2*g.size)+1;
}
export function formulaVisible(g:CardGlyphs,top:number,bottom:number){
  return lower(g)>=top&&upper(g)<=bottom;
}

function index(layout:CardLayout){
  const old=indexes.get(layout);
  if(old)return old;
  const {glyphs}=layout,count=Math.ceil(glyphs.length/stride);
  const tops=new Float64Array(count),bottoms=new Float64Array(count);
  let minimum=Infinity,max=-Infinity;
  // Runs in adjacent columns can be out of order. Prefix maxima and suffix
  // minima preserve paint order and skip only entirely offscreen blocks.
  for(let i=0;i<count;i++){
    const end=Math.min((i+1)*stride,glyphs.length);
    let min=Infinity;
    for(let j=i*stride;j<end;j++){
      const g=glyphs[j];
      minimum=Math.min(minimum,g.size);
      min=Math.min(min,upper(g));max=Math.max(max,lower(g));
    }
    tops[i]=min;bottoms[i]=max;
  }
  for(let i=count-2;i>=0;i--)tops[i]=Math.min(tops[i],tops[i+1]);
  const result={tops,bottoms,minimum};
  indexes.set(layout,result);
  return result;
}

export function minimumCardSize(layout:CardLayout){return index(layout).minimum;}

/** A conservative interval in the original glyph array, with no sliced runs. */
export function cardWindow(layout:CardLayout,top:number,bottom:number){
  const n=layout.glyphs.length;
  if(n<=stride||top<=0&&bottom>=layout.height)return;
  const {tops,bottoms}=index(layout);
  let lo=0,hi=bottoms.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(bottoms[mid]<top)lo=mid+1;else hi=mid;
  }
  const start=Math.min(n,lo*stride);
  hi=tops.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(tops[mid]<=bottom)lo=mid+1;else hi=mid;
  }
  return {start,end:Math.min(n,lo*stride)};
}
