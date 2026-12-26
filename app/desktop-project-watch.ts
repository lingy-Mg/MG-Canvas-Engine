// A successful probe arms one native directory notification. Use a timed
// retry only for unsupported volumes, a busy editor or a failed check.
export function watchDesktopProject(signal:AbortSignal,
    probe:(fileId:string,active:()=>boolean)=>Promise<boolean|undefined>,wait:(fileId:string)=>Promise<unknown>){
  let timer:ReturnType<typeof setTimeout>|undefined;
  let current:{id:string;retry:boolean}|undefined,hidden=false;
  async function check(){
    timer=undefined;
    const file=current;
    if(!file||signal.aborted)return;
    file.retry=false;
    const active=()=>!signal.aborted&&current===file;
    try{
      while(active()){
        const watch=await probe(file.id,active);
        if(!watch||!active())return;
        // A failed wait falls back to the ordinary probe and its error reporting.
        try{await wait(file.id);}catch{return;}
      }
    }finally{
      if(active()){
        file.retry=true;
        if(!hidden)timer=setTimeout(check,750);
      }
    }
  }
  signal.addEventListener("abort",()=>clearTimeout(timer),{once:true});
  return (fileId:string|undefined,paused=false)=>{
    if(current?.id===fileId){
      if(hidden===paused)return;
      hidden=paused;
      // Leave a native directory wait or an in-flight probe alone. Only the
      // fallback loop sleeps, with one catch-up probe when the view returns.
      if(current?.retry&&!signal.aborted){
        clearTimeout(timer);
        timer=hidden?undefined:setTimeout(check,0);
      }
      return;
    }
    hidden=paused;
    current=fileId?{id:fileId,retry:false}:undefined;
    clearTimeout(timer);
    // Let the current open/save finish binding before the initial probe.
    if(current&&!signal.aborted)timer=setTimeout(check,0);
  };
}
