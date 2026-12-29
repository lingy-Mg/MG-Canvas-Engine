const key="mg-canvas:desktop-auto-dock";
const listeners=new Set<()=>void>();
let cached:boolean|undefined,session:boolean|undefined;

// While the workbench is listening, pointer moves need no storage access.
export function desktopDockEnabled():boolean{
  if(cached!==undefined)return cached;
  if(session!==undefined)return session;
  try{return window.localStorage.getItem(key)==="on";}
  catch{return false;}
}

function notify(enabled:boolean){
  if(!listeners.size||cached===enabled)return;
  cached=enabled;
  for(const listener of listeners)listener();
}

export function setDesktopDockEnabled(enabled:boolean):boolean{
  try{
    window.localStorage.setItem(key,enabled?"on":"off");
    session=undefined;
  }catch{session=enabled;}
  notify(enabled);
  return session===undefined;
}

function external(event:StorageEvent){
  if(event.key!==key&&event.key!==null)return;
  if(event.storageArea&&event.storageArea!==window.localStorage)return;
  session=undefined;
  notify(event.newValue==="on");
}

export function subscribeDesktopDock(listener:()=>void):()=>void{
  if(!listeners.size){
    cached=desktopDockEnabled();
    window.addEventListener("storage",external);
  }
  listeners.add(listener);
  return ()=>{
    listeners.delete(listener);
    if(!listeners.size){
      window.removeEventListener("storage",external);
      cached=undefined;
    }
  };
}
