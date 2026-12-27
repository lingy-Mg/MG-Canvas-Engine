import {tr} from "./i18n.ts";
import {changeDesktopFullscreen} from "./desktop-placement.ts";
import {desktopFullscreen,setDesktopFullscreen} from "./desktop-bridge.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";

/** Fullscreen belongs to this window, including changes made outside the editor. */
export function bindFullscreen(ui:WorkspaceUI,signal:AbortSignal,native:boolean,failed:(message:string)=>void){
  const supported=native||document.fullscreenEnabled;
  ui.patch("fullscreen",{hidden:!supported,"aria-pressed":false});
  if(!supported)return;
  const root=document.documentElement;
  let pending=false,revision=0;
  const reflect=(active:boolean)=>{
    if(!signal.aborted)ui.patch("fullscreen",{"aria-pressed":active});
  };
  function sync(){
    if(!native){reflect(document.fullscreenElement===root);return;}
    if(pending)return;
    const request=++revision;
    void desktopFullscreen().then(active=>{
      if(request===revision)reflect(active);
    },()=>{/* A failed status query must not change the last known state. */});
  }
  if(native){
    window.addEventListener("resize",sync,{signal});
    window.addEventListener("focus",sync,{signal});
  }else document.addEventListener("fullscreenchange",sync,{signal});
  sync();
  return async function toggle(){
    if(pending||signal.aborted)return;
    pending=true;
    revision++;
    const active=ui.control("fullscreen").read()["aria-pressed"]===true;
    try{
      if(native){
        if(ui.projectFiles)await changeDesktopFullscreen(!active,setDesktopFullscreen);
        else await setDesktopFullscreen(!active);
        reflect(!active);
      }else if(document.fullscreenElement===root)await document.exitFullscreen();
      else await root.requestFullscreen();
    }catch{
      if(!signal.aborted)failed(active?tr("退出全屏失败，请重试。"):tr("无法进入全屏，请检查窗口或浏览器的全屏权限。"));
    }finally{
      pending=false;
      if(!signal.aborted)sync();
    }
  };
}
