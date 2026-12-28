// A 144 Hz frame lasts 6.94 ms. Leave room for input, compositing and overlays.
const expensiveMs=3.5,consecutiveMs=120,holdMs=1500;

/** Learn from complete canvas draws only. Input gaps, the refresh rate and a
 * cheap bitmap transfer are not measurements of the underlying scene cost. */
export class MotionCost{
  private lastSlow=-Infinity;
  private until=-Infinity;

  reset(){this.lastSlow=this.until=-Infinity;}
  active(now:number){return now<this.until;}

  record(now:number,drawMs:number){
    if(drawMs<expensiveMs){
      this.lastSlow=-Infinity;
      return;
    }
    if(drawMs>=10||now-this.lastSlow<=consecutiveMs)this.until=now+holdMs;
    this.lastSlow=now;
  }

  // Don't alternate between expensive probes and cheap previews mid-gesture.
  reused(now:number){if(this.active(now))this.until=now+holdMs;}
}
