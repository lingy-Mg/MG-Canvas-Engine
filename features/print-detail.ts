// Physical targets for print. View zoom, browser zoom and device pixels never
// participate in these calculations.
export const smallTypePt=8;
export const minimumLineMm=.20;
const nativeMm=25.4/96;

// Ordered black dots retain midtone detail in photos. Anchor the screen
// to the source image, independent of page position, batch and strip size.
const dots=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
// Saturated yellow and blue should not vanish against pure white or black.
// Keep neutrals neutral and reserve the ends of the screen for near-paper
// white and near-solid black.
export function printLightness(r:number,g:number,b:number){
  const luma=(54*r+183*g+19*b+128)>>8;
  return Math.round((luma*6+Math.min(r,g,b)+Math.max(r,g,b))/8);
}
export function printDot(light:number,x:number,y:number){
  return light<8+16*dots[(y&3)*4+(x&3)]?0:255;
}

// When reducing a drawing, retain some of the difference between heavy and
// light strokes instead of collapsing them all onto a single hairline.
export function paperStroke(width:number,mm:number,floor=minimumLineMm){
  if(width<=0)return 0;
  const physical=width*mm;
  const compensated=Math.min(.48,width*Math.max(.18,Math.sqrt(mm*nativeMm)));
  return Math.max(physical,floor,compensated)/mm;
}

// Anchor the ink at its original alignment. Only expand into unoccupied
// space. A pre-existing overhang must not grow past the opposite edge.
export function typeRoom(start:number,length:number,low:number,high:number,align:number){
  const anchor=start+length*align;
  const before=align>0?(anchor-low)/(length*align):Infinity;
  const after=align<1?(high-anchor)/(length*(1-align)):Infinity;
  return {anchor,limit:length>0?Math.max(1,Math.min(before,after)):1};
}

export function typeGrowth(pt:number,roomX:number,roomY:number,cap=1.35){
  if(!(pt>0&&pt<smallTypePt))return 1;
  return Math.max(1,Math.min(smallTypePt/pt,roomX,roomY,cap));
}

// Use the unadjusted type size. At a higher print scale the same label
// may no longer receive any local enlargement.
export function readablePercent(originalPt:number,mmPerUnit:number){
  return Math.ceil(100*mmPerUnit/nativeMm*smallTypePt/originalPt-1e-6);
}
