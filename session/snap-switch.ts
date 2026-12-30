// Switch only when the pointer is almost on a better target. A small dead
// band prevents jitter between close edges, equal gaps and matching sizes.
export function shouldSwitchSnap(bestPixels:number,heldPixels:number,frameMargin=false):boolean{
  // Even a one-pixel step can land exactly on the next editable position.
  if(bestPixels<1e-7&&heldPixels>=1e-7)return true;
  return (frameMargin||bestPixels<=1.25)&&heldPixels-bestPixels>=1.5;
}
