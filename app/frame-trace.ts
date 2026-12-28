export const longFramePrefix="MG Canvas long frame";

type FrameInfo=Readonly<{phase:string;paint:string;cache:string;zoom:number;canvasGroups:number;cacheGroups:number;selected:number}>;
type FrameTimes=Readonly<{start:number;scene:number;cache:number;query:number;canvas:number;end:number}>;
export type FrameDetail=Readonly<{phase:string;zoom:number;queuedMs:number;workMs:number}>;
const rounded=(value:number)=>Math.round(value*10)/10;
const traceThreshold=40;

/** Keep a small, local trail of expensive frames in the browser's User Timing track. */
export class FrameTrace{
  private previous?:{timestamp:number;start:number;end:number;breakdown:ReturnType<FrameTrace["breakdown"]>};
  private entries:string[]=[];
  private count=0;

  pause(){this.previous=undefined;}
  dispose(){
    for(const name of this.entries)performance.clearMeasures(name);
    this.entries.length=0;
    this.pause();
  }

  record(timestamp:number,requested:number|undefined,times:FrameTimes,info:FrameInfo,expectedGap?:number){
    const at=Number.isFinite(timestamp)?timestamp:times.start;
    const previous=this.previous;
    // The time before a new refresh request is not time spent in the queue.
    const inputGap=requested!==undefined&&previous?Math.max(0,requested-previous.end):undefined;
    const continuous=previous&&inputGap!==undefined&&inputGap<=100;
    const gap=continuous?at-previous.timestamp:0;
    const queued=requested===undefined?0:Math.max(0,times.start-requested);
    const work=times.end-times.start;
    const response=requested===undefined?0:Math.max(0,times.end-requested);
    const current=this.breakdown(times,info,queued);
    if(requested!==undefined)this.previous={timestamp:at,start:times.start,end:times.end,breakdown:current};
    // Allow for deliberate pacing and refresh quantization. The cap cannot
    // account for time spent inside the callback itself.
    const limit=Math.max(traceThreshold,(expectedGap??0)*1.25);
    if(work<traceThreshold&&Math.max(gap,response)<limit)return current;
    const name=longFramePrefix+" "+ ++this.count;
    const start=Math.max(0,Math.min(requested??times.start,continuous?previous.timestamp:times.start));
    // These are browser timestamps, not GPU execution or presentation times.
    performance.measure(name,{start,end:times.end,detail:{
      gapMs:gap?rounded(gap):undefined,queuedMs:requested!==undefined?rounded(queued):undefined,current,
      requestToEndMs:requested!==undefined?rounded(response):undefined,
      inputGapMs:inputGap!==undefined?rounded(inputGap):undefined,
      rafDelayMs:Number.isFinite(timestamp)?rounded(times.start-at):undefined,
      callbackGapMs:continuous?rounded(times.start-previous.start):undefined,
      expectedGapMs:expectedGap!==undefined?rounded(expectedGap):undefined,
      previous:continuous?previous.breakdown:undefined
    }});
    this.entries.push(name);
    if(this.entries.length>16)performance.clearMeasures(this.entries.shift()!);
    return current;
  }

  private breakdown(t:FrameTimes,info:FrameInfo,queued:number){
    return {...info,queuedMs:rounded(queued),workMs:rounded(t.end-t.start),sceneMs:rounded(t.scene-t.start),cacheMs:rounded(t.cache-t.scene),
      queryMs:rounded(t.query-t.cache),canvasMs:rounded(t.canvas-t.query),overlayMs:rounded(t.end-t.canvas)};
  }
}
