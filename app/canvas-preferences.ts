import type {WorkspaceUI} from "./react/workspace-ui.ts";

// Keep the existing snap and Android navigation encodings for installed workspaces.
const switches={
  "smooth-zoom":{key:"mg-canvas:workspace-smooth-zoom",initial:false,on:"on",off:"off"},
  "canvas-grid":{key:"mg-canvas:workspace-grid",initial:true,on:"on",off:"off"},
  "reduce-motion":{key:"mg-canvas:workspace-reduce-motion",initial:false,on:"on",off:"off"},
  "settings-drag-snap":{key:"mg-canvas:workspace-drag-snap",initial:false,on:"on",off:"off"},
  "show-android-navigation":{key:"mgcanvas.android.showNavigation",initial:false,on:"true",off:"false"},
};

/** Preferences belong to the workspace. Apply external changes without writing them back. */
export function bindCanvasSwitch(ui:WorkspaceUI,signal:AbortSignal,id:keyof typeof switches,
  apply:(enabled:boolean,event?:MouseEvent)=>void){
  const {key,initial,on,off}=switches[id];
  const decode=(raw:string|null)=>raw===on?true:raw===off?false:initial;
  let current:boolean|undefined;
  function update(enabled:boolean,event?:MouseEvent){
    if(enabled===current)return;
    current=enabled;
    ui.patch(id,{"aria-checked":enabled});
    apply(enabled,event);
  }
  let raw=null;
  try{raw=window.localStorage.getItem(key);}catch{/* Use the default in private windows. */}
  update(decode(raw));
  function toggle(event:MouseEvent){
    update(!current,event);
    try{window.localStorage.setItem(key,current?on:off);}catch{/* The current session still works. */}
  }
  ui.on(id,"click",toggle);
  window.addEventListener("storage",event=>{
    if((event.key===key||event.key===null)&&event.storageArea===window.localStorage)update(decode(event.newValue));
  },{signal});
  return toggle;
}
