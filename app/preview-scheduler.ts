type InputHints={isInputPending?:(options:{includeContinuous:boolean})=>boolean};
type PreviewStep=(shouldYield:()=>boolean)=>boolean;

/** One pending warmup per editor. A step checks shouldYield before each
 * indivisible draw and returns true if it still has candidates to process. */
export class PreviewScheduler{
  private idle?:number;
  private frame?:number;
  private version=0;
  private disposed=false;

  schedule(step:PreviewStep){
    this.cancel();
    if(this.disposed||typeof window==="undefined"||!window.requestIdleCallback)return;
    const hints=(window.navigator as Navigator&{scheduling?:InputHints})?.scheduling;
    let retries=0;
    const request=()=>{
      // A cancelled callback can still arrive after a handle has been reused.
      const version=++this.version;
      this.idle=window.requestIdleCallback(deadline=>{
        if(version!==this.version||this.idle===undefined)return;
        this.idle=undefined;
        const until=window.performance.now()+2;
        const shouldYield=()=>version!==this.version||window.performance.now()>=until||
          deadline.timeRemaining()<1||hints?.isInputPending?.({includeContinuous:true})===true;
        // Leave a margin for the next frame. Don't poll indefinitely on a busy page.
        if(deadline.timeRemaining()<3||shouldYield()){
          if(++retries<5&&version===this.version)request();
          return;
        }
        retries=0;
        if(!step(shouldYield)||version!==this.version)return;
        // Ask for the next idle slice after the browser has had a chance
        // to present input. No drawing or scene queries run in this rAF.
        if(!window.requestAnimationFrame){request();return;}
        this.frame=window.requestAnimationFrame(()=>{
          if(version!==this.version)return;
          this.frame=undefined;
          request();
        });
      });
    };
    request();
  }

  cancel(){
    this.version++;
    if(this.idle!==undefined)window.cancelIdleCallback?.(this.idle);
    if(this.frame!==undefined)window.cancelAnimationFrame?.(this.frame);
    this.idle=this.frame=undefined;
  }

  dispose(){
    this.disposed=true;
    this.cancel();
  }
}
