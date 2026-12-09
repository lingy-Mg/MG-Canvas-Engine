export function chooseRecovery(dialog:HTMLDialogElement,signal:AbortSignal):Promise<string>{
  if(signal.aborted)return Promise.resolve("cancel");
  dialog.returnValue="";
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{
      dialog.removeEventListener("close",closed);
      signal.removeEventListener("abort",aborted);
    };
    const closed=()=>{
      cleanup();
      resolve(dialog.returnValue);
    };
    const aborted=()=>{
      cleanup();
      resolve("cancel");
      if(dialog.open)dialog.close("cancel");
    };
    dialog.addEventListener("close",closed,{once:true});
    signal.addEventListener("abort",aborted,{once:true});
    try{dialog.showModal();}
    catch(error){cleanup();reject(error);}
  });
}
