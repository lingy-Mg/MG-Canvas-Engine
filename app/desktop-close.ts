export const DESKTOP_CLOSE_WAIT_MS=10000;
type Preparation="ready"|"choose"|"failed"|"cancel";

// A stalled volume must not leave the workbench inert indefinitely. The write
// itself may still finish. Abort only the close sequence and its pending prompt.
export async function prepareDesktopClose(
    prepare:(signal:AbortSignal)=>Promise<Preparation>,
    slow:(signal:AbortSignal)=>Promise<string>):Promise<Preparation|"force">{
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>;
  const choice=new Promise<"cancel"|"force">((resolve,reject)=>{
    timer=setTimeout(()=>{
      slow(controller.signal).then(value=>resolve(value==="force"?"force":"cancel"),reject);
    },DESKTOP_CLOSE_WAIT_MS);
  });
  try{return await Promise.race([prepare(controller.signal),choice]);}
  finally{clearTimeout(timer!);controller.abort();}
}
