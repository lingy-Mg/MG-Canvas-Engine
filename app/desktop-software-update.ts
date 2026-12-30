import {desktopSoftwareUpdate,type SoftwareUpdateAction,type SoftwareUpdateStatus} from "./desktop-bridge.ts";
import {openPopover} from "./popovers.ts";
import {observeViewportVisibility} from "./viewport-lifecycle.ts";

export type UpdatePanel="intro"|"settings"|"confirm"|"save"|"recap";
export type UpdatePlatform="windows"|"mac"|"android";
// Windows coordinates all open editors natively. A DMG or APK is handed to
// the OS without quitting this editor. Keep its save guard until handoff completes.
type UpdateHost={
  platform:"mac"|"android";
  dirty:()=>boolean;
  prepare:(save:boolean)=>Promise<(()=>void)|undefined>;
};
type Choice=Exclude<SoftwareUpdateAction,"status"|"notes"|"prompt"|"shown"|"tick"|"review">;
type View=Readonly<{
  platform?:UpdatePlatform;
  status?:SoftwareUpdateStatus;
  panel?:UpdatePanel;
  pending?:Choice;
  warning?:string;
  updated?:boolean;
  discovered?:boolean;
  dirty?:number;
}>;

// Every window observes the same native transfer. Only the active workbench
// may claim a first-run prompt. Opening a panel never starts a network request.
export function createSoftwareUpdates(request:typeof desktopSoftwareUpdate){
  const listeners=new Set<()=>void>();
  let view:View={},lifetime:AbortSignal|undefined,acknowledged=false;
  let host:UpdateHost|undefined;
  function publish(next:View){
    view=next;
    for(const listener of listeners)listener();
  }
  function apply(status:SoftwareUpdateStatus){
    if(view.status&&status.revision<view.status.revision)return;
    if(!status?.supported){publish({});return;}
    let panel=view.panel;
    if(status.phase==="preparing"||panel==="intro"&&status.enabled)panel=undefined;
    if((panel==="confirm"||panel==="save")&&(status.phase!=="ready"||status.version!==view.status?.version||
      status.windows!==view.status?.windows))panel="settings";
    // If a manual check finishes after the panel closed, leave a way back
    // to the notes. Cancelling a download also returns to available.
    const discovered=status.phase==="available"&&!panel&&
      (view.status?.phase==="checking"||view.pending==="check"||view.discovered&&view.status?.version===status.version);
    publish({...view,platform:host?.platform??"windows",status,panel,discovered});
  }
  // Install returns "preparing" before native re-verification and opening the
  // system installer. A backgrounded WebView may miss the completion event.
  function waitForHandoff(signal:AbortSignal){
    if(signal.aborted||view.status?.phase!=="preparing")return;
    return new Promise<void>(resolve=>{
      let timer:ReturnType<typeof setTimeout>;
      function finish(){
        clearTimeout(timer);
        signal.removeEventListener("abort",finish);
        listeners.delete(changed);
        resolve();
      }
      function changed(){
        if(view.status?.phase!=="preparing")finish();
      }
      async function poll(){
        try{
          const state=await request("status");
          if(!listeners.has(changed))return;
          apply(state);
        }catch{/* Retry the local status read if the WebView was suspended. */}
        if(listeners.has(changed))timer=setTimeout(poll,1500);
      }
      listeners.add(changed);
      signal.addEventListener("abort",finish,{once:true});
      timer=setTimeout(poll,1500);
    });
  }
  function start(signal:AbortSignal,canPrompt:()=>boolean,localHost?:UpdateHost){
    if(signal.aborted)return;
    lifetime=signal;
    host=localHost;
    acknowledged=false;
    let hidden=true,claiming=false,refreshing=false,again=false,claimed:"intro"|"updated"|undefined;
    let retriable=false,shown=false;
    let retry:ReturnType<typeof setTimeout>|undefined,notice:ReturnType<typeof setTimeout>|undefined;
    async function read(action:"status"|"prompt"|"tick"){
      try{
        const state=await request(action);
        if(signal.aborted||signal!==lifetime)return;
        // A successful claim reports the previously pending flag to this
        // caller. Subsequent focus changes must not claim it a second time.
        apply(action==="prompt"?{...state,prompt:false,updated:false}:state);
        return state;
      }catch{/* A missing native capability leaves the entry hidden. */}
    }
    function ready(){
      return !hidden&&document.hasFocus()&&!view.panel&&!view.pending&&canPrompt()&&
        !document.querySelector("dialog[open],"+openPopover);
    }
    async function prompt(){
      clearTimeout(retry);
      if(signal.aborted||shown||claiming||hidden||!view.status||!document.hasFocus())return;
      if(!claimed&&!view.status.prompt&&!view.status.updated)return;
      if(!ready()){retry=setTimeout(prompt,1000);return;}
      if(!claimed){
        claiming=true;
        const result=await read("prompt");
        claiming=false;
        if(signal.aborted||!view.status)return;
        // WebView focus can precede native close_ready. An unsuccessful
        // claim also occurs when another window wins. Read the real pending
        // flag again before retrying, never infer consent from a refusal.
        if(!result?.prompt&&!result?.updated){
          retriable=!result?.error;
          if(retriable)retry=setTimeout(()=>{if(!hidden&&document.hasFocus())void refresh();},1000);
          return;
        }
        claimed=result.updated?"updated":result.prompt?"intro":undefined;
        // Focus or another startup dialog may have changed during the IPC.
        if(!ready()){retry=setTimeout(prompt,1000);return;}
      }
      shown=true;
      if(claimed==="updated"){
        publish({...view,updated:true});
        notice=setTimeout(()=>publish({...view,updated:false}),8000);
      }else if(!view.status.enabled)publish({...view,panel:"intro"});
      claimed=undefined;
    }
    async function refresh(){
      if(signal.aborted)return;
      // Coalesce progress notifications without missing the final revision.
      if(refreshing){again=true;return;}
      refreshing=true;
      do{
        again=false;
        if(await read("status"))retriable=false;
      }while(again&&!signal.aborted);
      refreshing=false;
      void prompt();
    }
    function tick(){
      if(!signal.aborted&&!hidden&&view.status?.enabled)void read("tick");
    }
    window.addEventListener("mgcanvas-software-update",refresh,{signal});
    window.addEventListener("focus",()=>{if(retriable)void refresh();else void prompt();},{signal});
    observeViewportVisibility(next=>{
      hidden=next;
      if(!hidden)void refresh().then(tick);
    },signal);
    const schedule=setInterval(tick,30*60*1000);
    signal.addEventListener("abort",()=>{
      clearInterval(schedule);clearTimeout(retry);clearTimeout(notice);
      if(lifetime===signal){lifetime=undefined;host=undefined;publish({});}
    },{once:true});
  }
  async function choose(action:Choice){
    const signal=lifetime;
    if(!signal||!view.status||view.pending||view.status.phase==="preparing")return;
    if((action==="install"||action==="later")&&
      (view.panel!=="confirm"&&view.panel!=="save"||view.status.phase!=="ready"||!view.status.version))return;
    if(action==="install"&&view.panel==="confirm"&&(view.dirty||host?.dirty())){
      publish({...view,panel:"save"});
      return;
    }
    const confirmation=action==="install"||action==="later"?
      {version:view.status.version!,windows:view.status.windows,save:view.panel==="save"}:undefined;
    const panel=view.panel==="settings"?view.panel:undefined;
    publish({...view,panel,pending:action,warning:undefined});
    let release:(()=>void)|undefined;
    try{
      if(action==="install"&&host&&confirmation){
        release=await host.prepare(confirmation.save).catch(()=>undefined);
        if(signal.aborted)return;
        if(!release||document.hidden||view.status?.phase!=="ready"||view.status.version!==confirmation.version||
          view.status.windows!==confirmation.windows){
          publish({...view,warning:"busy",panel:"settings"});
          return;
        }
      }
      const status=await request(action,confirmation);
      if(!signal.aborted){
        apply(status);
        if(host&&action==="install"){
          await waitForHandoff(signal);
          if(!signal.aborted&&view.status?.error)publish({...view,panel:"settings"});
        }
      }
    }catch(error){
      if(signal.aborted)return;
      const fallback=action==="enable"||action==="disable"?"preferences":action==="install"?"install":"network";
      publish({...view,warning:typeof error==="string"?error:fallback,panel:"settings"});
    }finally{
      release?.();
      if(!signal.aborted)publish({...view,pending:undefined});
    }
  }
  return {
    start,choose,
    async shown(){
      const signal=lifetime;
      if(!signal||acknowledged||view.panel!=="intro")return;
      acknowledged=true;
      try{
        const status=await request("shown");
        if(!signal.aborted)apply(status);
      }catch{
        if(!signal.aborted)publish({...view,warning:"preferences"});
      }
    },
    subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};},
    snapshot:()=>view,supported:()=>!!view.status,
    async notes(version:string,id:string){
      const signal=lifetime;
      if(!signal||view.status?.version!==version||view.status.notesId!==id)return;
      const reply=await request("notes");
      if(!signal.aborted&&view.status?.version===version&&view.status.notesId===id&&
        reply.version===version&&reply.notesId===id&&reply.notes?.version===version)return reply.notes;
    },
    recap(){
      if(!view.status||view.pending||view.status.phase==="preparing")return;
      publish({...view,panel:"recap",updated:false});
    },
    settings(){
      if(!view.status||view.status.phase==="preparing")return;
      publish({...view,panel:"settings",updated:false,discovered:false});
    },
    async confirm(){
      const signal=lifetime,version=view.status?.version;
      if(!signal||view.panel!=="settings"||view.status?.phase!=="ready"||view.pending)return;
      // Opening another board does not start a new transfer. Fetch the live
      // window count and ensure we still have the package the user reviewed.
      try{
        const state=await request("review");
        if(signal.aborted)return;
        apply(state);
        if(view.panel==="settings"&&view.status?.phase==="ready"&&version===view.status.version&&!view.pending&&
          state.revision===view.status.revision&&state.windows===view.status.windows)
          publish({...view,panel:"confirm",dirty:host?Number(host.dirty()):state.dirty,warning:undefined});
      }catch{
        if(!signal.aborted)publish({...view,warning:"busy"});
      }
    },
    dismiss(){
      if(view.panel==="intro"){void choose("disable");return;}
      if(view.panel==="confirm"||view.panel==="save"){void choose("later");return;}
      publish({...view,panel:undefined});
    },
  };
}

export const softwareUpdates=createSoftwareUpdates(desktopSoftwareUpdate);
export function startSoftwareUpdate(signal:AbortSignal,canPrompt:()=>boolean,host?:UpdateHost):void{
  softwareUpdates.start(signal,canPrompt,host);
}
