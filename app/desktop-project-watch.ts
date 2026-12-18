// A bound project has either a retry timer or one outstanding native request.
// On a local volume with reliable file stamps, Rust waits through unchanged
// checks. Always re-evaluate editor state before reading any changed contents.
export function watchDesktopProject(signal:AbortSignal,
    probe:(fileId:string)=>Promise<boolean|undefined>,wait:(fileId:string)=>Promise<unknown>){
  let timer:ReturnType<typeof setTimeout>|undefined;
  let current:{id:string}|undefined;
  function schedule(){
    if(current&&!signal.aborted)timer=setTimeout(check,750);
  }
  async function check(){
    timer=undefined;
    const file=current;
    if(!file||signal.aborted)return;
    const active=()=>!signal.aborted&&current===file;
    try{
      while(active()){
        const watch=await probe(file.id);
        if(!watch||!active())return;
        // A failed wait falls back to the ordinary probe and its error reporting.
        try{await wait(file.id);}catch{return;}
      }
    }finally{
      if(active())schedule();
    }
  }
  signal.addEventListener("abort",()=>clearTimeout(timer),{once:true});
  return (fileId:string|undefined)=>{
    if(current?.id===fileId)return;
    current=fileId?{id:fileId}:undefined;
    clearTimeout(timer);
    schedule();
  };
}
