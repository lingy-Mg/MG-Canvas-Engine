import {tr} from "./i18n.ts";
import {decodeBase64,encodeBase64,MAX_PROJECT_CHARS} from "../platform/project.ts";

type Mode="inline"|"fullscreen";
type Ticket={ticket:string;size:number;directory:string};
type Context={displayMode?:Mode;availableDisplayModes?:Mode[];safeAreaInsets?:Record<string,number>};
type Result={structuredContent?:Ticket;isError?:boolean;content?:{text?:string}[]};
type Response={hostContext?:Context;mode?:Mode};
type Packet={jsonrpc:string;id?:number;method?:string;params?:Context&Result;result?:Response;error?:{message?:string}};

// MCP Apps View transport. Only the host can supply the tool result. No network access,
// workspace path or filesystem commands are exposed to the document.
export async function connectBoardHost(onMode:(mode:Mode)=>void){
  if(window.parent===window)throw new Error(tr("请在支持 MCP Apps 的客户端中打开画板。"));
  let sequence=0,context:Context={},received=false;
  const pending=new Map<number,{resolve:(value:unknown)=>void;reject:(reason:Error)=>void}>();
  let receive!:(ticket:Ticket)=>void,fail!:(reason:Error)=>void;
  const ready=new Promise<Ticket>((resolve,reject)=>{receive=resolve;fail=reject;});
  const send=(method:string,params:object,id?:number)=>window.parent.postMessage({jsonrpc:"2.0",method,params,...(id?{id}:{})},"*");
  function request<T>(method:string,params:object,timeout=30000){
    return new Promise<T>((resolve,reject)=>{
      const id=++sequence;
      const timer=setTimeout(()=>{pending.delete(id);reject(new Error(tr("客户端没有响应，请检查连接。")));},timeout);
      pending.set(id,{resolve:value=>{clearTimeout(timer);resolve(value as T);},reject:error=>{clearTimeout(timer);reject(error);}});
      send(method,params,id);
    });
  }
  function update(next:Context){
    context={...context,...next};
    if(next.safeAreaInsets)for(const side of ["top","right","bottom","left"]){
      const value=next.safeAreaInsets[side];
      if(Number.isFinite(value))document.documentElement.style.setProperty("--host-"+side,Math.max(0,value)+"px");
    }
    if(next.displayMode)onMode(next.displayMode);
  }
  window.addEventListener("message",event=>{
    const msg=event.data as Packet;
    if(event.source!==window.parent||!msg||msg.jsonrpc!=="2.0")return;
    if(msg.method==="ui/notifications/host-context-changed"&&msg.params)update(msg.params);
    if(msg.method==="ui/notifications/tool-result"&&!received){
      received=true;
      if(msg.params?.structuredContent?.ticket)receive(msg.params.structuredContent);
      else fail(new Error(msg.params?.content?.[0]?.text||tr("未收到画板。")));
    }
    if(msg.method==="ui/resource-teardown"){
      window.parent.postMessage({jsonrpc:"2.0",id:msg.id,result:{}},"*");return;
    }
    if(msg.id===undefined||msg.method)return;
    const waiter=pending.get(msg.id);
    if(!waiter)return;
    pending.delete(msg.id);
    if(msg.error)waiter.reject(new Error(msg.error.message||tr("客户端拒绝了请求。")));
    else waiter.resolve(msg.result);
  });
  const init=await request<Response>("ui/initialize",{
    protocolVersion:"2026-01-26",appInfo:{name:"mg-canvas",version:"1.0.0"},
    appCapabilities:{availableDisplayModes:["inline","fullscreen"]},
  });
  update(init.hostContext??{});
  send("ui/notifications/initialized",{});
  const resize=(height:number)=>send("ui/notifications/size-changed",{height});
  resize(460);
  const {ticket,size,directory}=await ready;
  if(!Number.isSafeInteger(size)||size<1||size>MAX_PROJECT_CHARS)throw new Error(tr("工程大小异常。"));
  async function call<T>(name:string,args:object){
    const result=await request<Result>("tools/call",{name,arguments:{ticket,...args}},90000);
    if(result.isError||!result.structuredContent)throw new Error(result.content?.[0]?.text||tr("工程读写失败。"));
    return result.structuredContent as T;
  }
  const bytes=new Uint8Array(size);
  for(let offset=0;offset<size;){
    const part=await call<{data:string}>("board_read",{offset});
    const data=decodeBase64(part.data,size-offset);
    if(!data.length)throw new Error(tr("未收到完整的工程。"));
    bytes.set(data,offset);offset+=data.length;
  }
  return {
    project:new TextDecoder("utf-8",{fatal:true}).decode(bytes),
    directory,
    async changeMode(mode:Mode){
      if(context.availableDisplayModes?.includes("fullscreen")!==false){
        try{
          const result=await request<Response>("ui/request-display-mode",{mode},3000);
          if(result.mode===mode){update({displayMode:mode});if(mode==="inline")resize(460);return;}
        }catch{/* Some hosts support inline only. Keep the same workbench usable there. */}
      }
      resize(mode==="inline"?460:820);
    },
    async saveAs(name:string,blob:Blob){
      const step=192*1024;
      if(blob.size>MAX_PROJECT_CHARS)throw new Error(tr("工程超出单文件容量。"));
      const upload=crypto.randomUUID();
      for(let offset=0;offset<blob.size;offset+=step){
        const data=encodeBase64(new Uint8Array(await blob.slice(offset,offset+step).arrayBuffer()));
        const result=await call<{path?:string}>("board_save_copy",{name,upload,offset,size:blob.size,data});
        if(offset+step>=blob.size&&result.path)return result.path;
      }
      throw new Error(tr("未收到保存结果，请先核对目标文件夹。"));
    },
  };
}
