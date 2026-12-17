/** Output pressures at 0%, 25%, 50%, 75% and 100% device pressure. */
export type InkPressureCurve=readonly [number,number,number,number,number];
export const linearPressure:InkPressureCurve=[0,.25,.5,.75,1];

export function validPressureCurve(value:unknown):value is InkPressureCurve{
  if(!Array.isArray(value)||value.length!==5)return false;
  let previous=0;
  for(const p of value){
    if(!Number.isFinite(p)||p<previous||p>1)return false;
    previous=p;
  }
  return true;
}

export function movePressurePoint(curve:InkPressureCurve,index:number,value:number):InkPressureCurve{
  const next=[...curve] as [number,number,number,number,number];
  next[index]=Math.round(Math.min(1,Math.max(0,value))*100)/100;
  // Push adjacent points only as far as needed to keep the curve monotone.
  for(let i=index-1;i>=0;i--)next[i]=Math.min(next[i],next[index]);
  for(let i=index+1;i<next.length;i++)next[i]=Math.max(next[i],next[index]);
  return next;
}

const slope=(a:number,b:number)=>a&&b?2*a*b/(a+b):0;

/** Monotone cubic Hermite interpolation on an evenly spaced grid. The
 * harmonic mean gives a smooth join and a horizontal tangent at plateaus. */
export function mapInkPressure(curve:InkPressureCurve,p:number):number{
  if(curve===linearPressure)return p;
  if(p<=0)return curve[0];
  if(p>=1)return curve[4];
  const x=4*p,i=Math.floor(x),t=x-i;
  const a=curve[i],b=curve[i+1],delta=b-a;
  if(!delta)return a;
  const left=i===0?delta:slope(a-curve[i-1],delta);
  const right=i===3?delta:slope(delta,curve[i+2]-b);
  const y=a+t*(left+t*(3*delta-2*left-right+t*(left+right-2*delta)));
  return Math.max(a,Math.min(b,y));
}
