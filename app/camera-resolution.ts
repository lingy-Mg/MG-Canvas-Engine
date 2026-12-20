/** Limit only the live display surface when high-DPI camera frames repeatedly
 * start late. Keep the same scale until motion ends, even after pacing recovers. */
export class CameraResolution{
  private last=-Infinity;
  private samples=0;
  private delayed=0;
  private minDelay=0;
  private maxDelay=0;
  private limited=false;
  private slowUntil=-Infinity;
  private lastPixels=0;

  scale(area:number,native:number,moving:boolean,smoothZoom:boolean,timestamp:number,now:number){
    const pixels=area*native*native;
    const largeZoom=smoothZoom&&native>1&&pixels>10_000_000;
    const measure=moving&&!largeZoom&&native>1.25&&pixels>=2_000_000;
    const resized=pixels!==this.lastPixels;
    if(resized)this.slowUntil=-Infinity;
    if(!measure||resized||now-this.last>120){
      this.samples=0;
      this.limited=false;
    }
    this.lastPixels=pixels;
    this.last=now;
    // Neither a slow display clock nor a constant offset between the frame
    // clock and the callback implies missed frames. Require jitter as well.
    if(measure&&!this.limited){
      const delay=now-timestamp;
      if(!this.samples){this.minDelay=this.maxDelay=delay;this.delayed=0;}
      this.minDelay=Math.min(this.minDelay,delay);
      this.maxDelay=Math.max(this.maxDelay,delay);
      if(delay>=1.5)this.delayed++;
      // A repeated gesture can switch before several expensive native frames
      // are queued. Never resize on a single step or renew this hint on reuse.
      this.samples++;
      if(this.samples===2&&now<this.slowUntil)this.limited=true;
      else if(this.samples===4){
        this.limited=this.delayed>=3&&this.maxDelay-this.minDelay>=1;
        if(this.limited)this.slowUntil=now+3000;
        this.samples=0;
      }
    }
    // Preserve the existing first-frame cap on very large smooth zooms.
    if(largeZoom)return Math.max(1,Math.sqrt(6_000_000/area));
    if(this.limited)return Math.max(1,Math.min(native*.875,2,Math.sqrt(5_000_000/area)));
    return native;
  }
}
