export type ProjectBufferDelivery={additionalData?:{mgProject?:string};getBuffer():ArrayBuffer};
type Host={
  addEventListener(type:"sharedbufferreceived",listen:(event:ProjectBufferDelivery)=>void):void;
  removeEventListener(type:"sharedbufferreceived",listen:(event:ProjectBufferDelivery)=>void):void;
  releaseBuffer(bytes:ArrayBuffer):void;
};

/** Keep the renderer independent of the lifetime of the host's read-only mapping. */
export async function receiveProjectBuffer(size:number,request:(token:string)=>Promise<ArrayBuffer>,
    host=(globalThis as {chrome?:{webview?:Host}}).chrome?.webview):Promise<ArrayBuffer|undefined>{
  if(!host?.releaseBuffer||size>50*1024*1024)return;
  const token=crypto.randomUUID();
  let timer:ReturnType<typeof setTimeout>|undefined;
  let receive:((event:ProjectBufferDelivery)=>void)|undefined;
  try{
    return await new Promise<ArrayBuffer|undefined>(resolve=>{
      receive=event=>{
        if(event.additionalData?.mgProject!==token)return;
        try{
          const bytes=event.getBuffer();
          try{resolve(bytes.byteLength===size?bytes.slice(0):undefined);}
          finally{host.releaseBuffer(bytes);}
        }catch{resolve(undefined);}
      };
      host.addEventListener("sharedbufferreceived",receive);
      // Older runtimes give an immediate negative reply.
      // Also handle a lost event without leaving the editor in read-only mode.
      timer=setTimeout(()=>resolve(undefined),1500);
      void request(token).then(reply=>{if(new Uint8Array(reply)[0]!==1)resolve(undefined);},()=>resolve(undefined));
    });
  }catch{return;}
  finally{
    clearTimeout(timer);
    if(receive)host.removeEventListener("sharedbufferreceived",receive);
  }
}
