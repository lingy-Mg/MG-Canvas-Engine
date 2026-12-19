// The poster stays in ImageCache. Only the current frame of a playing image is retained.
// A decoder is pulled on demand so an inactive window has no animation clock.
export class AnimatedImage {
  private decoder?:ImageDecoder;
  private timer?:ReturnType<typeof setTimeout>;
  private awaitingPaint=false;
  private due=0;
  private remaining=0;
  private index=0;
  private repeats=0;
  private canvas?:HTMLCanvasElement;
  private changed:()=>void;
  private finished:()=>void;
  private stopped=false;
  private ended=false;
  failed=false;
  constructor(changed:()=>void,finished:()=>void){
    this.changed=changed;this.finished=finished;
  }
  get status(){
    const state=this.failed?"failed":this.ended?"ended":this.stopped?"paused":!this.active?"suspended":this.canvas?"playing":"loading";
    return {state,frameIndex:this.canvas?this.index:null,frameCount:this.decoder?.tracks.selectedTrack?.frameCount};
  }
  get hasFrame(){return Boolean(this.canvas);}
  // Don't advance while a frame is waiting on the viewport (e.g. throttled rendering).
  present(){
    if(this.awaitingPaint&&this.decoder&&this.canvas){
      this.awaitingPaint=false;
      this.schedule(this.decoder,this.canvas.width,this.canvas.height,Math.max(1,this.due-performance.now()));
    }
    return this.canvas;
  }
  get playing(){return !this.stopped&&!this.failed;}
  get active(){return Boolean(this.decoder);}
  pause(){
    this.stopped=true;
    this.suspend();
  }
  play(restart=false){
    if(restart||this.ended){
      this.suspend();
      this.index=this.repeats=this.remaining=0;
      this.ended=false;
    }
    this.stopped=false;
  }
  suspend(){
    if(this.timer!==undefined||this.awaitingPaint){
      clearTimeout(this.timer);
      this.timer=undefined;
      this.awaitingPaint=false;
      this.remaining=Math.max(0,this.due-performance.now());
    }
    const decoder=this.decoder;
    this.decoder=undefined;
    decoder?.close();
  }
  release(){
    this.suspend();
    if(this.canvas){this.canvas.width=this.canvas.height=0;this.canvas=undefined;}
  }
  // Restore the last displayed frame after eviction, including a manually paused frame.
  async start(bytes:Uint8Array,type:string,width:number,height:number){
    if(this.decoder||this.failed)return;
    let decoder:ImageDecoder|undefined;
    try{
      decoder=this.decoder=new ImageDecoder({type,data:bytes,preferAnimation:true,desiredWidth:width,desiredHeight:height});
      await decoder.tracks.ready;
      if(this.decoder!==decoder)return;
      const track=decoder.tracks.selectedTrack;
      if(!track||track.frameCount<2)throw new Error("No animation track");
      if(this.canvas&&this.remaining>0){
        this.schedule(decoder,width,height,this.remaining);
      }else await this.decode(decoder,width,height,this.index);
    }catch{if(this.decoder===decoder)this.fail();}
  }
  private fail(){
    this.failed=true;this.release();this.finished();
  }
  private schedule(decoder:ImageDecoder,width:number,height:number,delay:number){
    this.due=performance.now()+delay;
    this.timer=setTimeout(()=>{
      this.timer=undefined;
      if(this.decoder!==decoder)return;
      const track=decoder.tracks.selectedTrack!;
      const next=(this.index+1)%track.frameCount;
      if(!next&&this.repeats>=track.repetitionCount){
        this.ended=true;this.pause();this.finished();return;
      }
      this.remaining=0;
      void this.decode(decoder,width,height,next);
    },delay);
  }
  private async decode(decoder:ImageDecoder,width:number,height:number,index:number){
    const start=performance.now();
    try{
      const {image}=await decoder.decode({frameIndex:index});
      try{
        if(this.decoder!==decoder)return;
        if(!this.canvas){
          this.canvas=document.createElement("canvas");
          this.canvas.width=width;this.canvas.height=height;
        }
        const ctx=this.canvas.getContext("2d")!;
        ctx.globalCompositeOperation="copy";
        ctx.drawImage(image,0,0,width,height);
        if(index===0&&this.index!==0)this.repeats++;
        this.index=index;
        // WebCodecs durations are microseconds. Bound fast animations and never queue catch-up frames.
        const duration=(image.duration??0)/1000;
        const delay=this.remaining||Math.max(32,duration<=10?100:duration);
        this.remaining=0;
        if(this.playing){
          this.due=start+delay;
          this.awaitingPaint=true;
        }else this.suspend();
        this.changed();
      }finally{image.close();}
    }catch{if(this.decoder===decoder)this.fail();}
  }
}
