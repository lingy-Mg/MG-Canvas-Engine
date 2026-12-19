// A successful probe arms one native directory notification. Use a timed
// retry only for unsupported volumes, a busy editor or a failed check.
export function watchDesktopProject(signal:AbortSignal,
    probe:(fileId:string,active:()=>boolean)=>Promise<boolean|undefined>,wait:(fileId:string)=>Promise<unknown>){
  let timer:ReturnType<typeof setTimeout>|undefined;
  let current:{id:string}|undefined;
  async function check(){
    timer=undefined;
    const file=current;
    if(!file||signal.aborted)return;
    const active=()=>!signal.aborted&&current===file;
    try{
      while(active()){
        const watch=await probe(file.id,active);
        if(!watch||!active())return;
        // A failed wait falls back to the ordinary probe and its error reporting.
        try{await wait(file.id);}catch{return;}
      }
    }finally{
      if(active())timer=setTimeout(check,750);
    }
  }
  signal.addEventListener("abort",()=>clearTimeout(timer),{once:true});
  return (fileId:string|undefined)=>{
    if(current?.id===fileId)return;
    current=fileId?{id:fileId}:undefined;
    clearTimeout(timer);
    // Let the current open/save finish binding before the initial probe.
    if(current&&!signal.aborted)timer=setTimeout(check,0);
  };
}
