import type {WorkspaceUI} from "./react/workspace-ui.ts";
import type {CanvasBackground} from "../platform/theme.ts";
import {backgrounds,noteStyles,type NoteStyle} from "./settings-catalog.ts";

// Keep the existing snap and Android navigation encodings for installed workspaces.
const switches={
  "programmable-controls":{key:"mg-canvas:programmable-controls",initial:true,on:"on",off:"off"},
  "smooth-zoom":{key:"mg-canvas:workspace-smooth-zoom",initial:false,on:"on",off:"off"},
  "object-avoidance":{key:"mg-canvas:workspace-object-avoidance",initial:false,on:"on",off:"off"},
  "reduce-motion":{key:"mg-canvas:workspace-reduce-motion",initial:false,on:"on",off:"off"},
  "settings-drag-snap":{key:"mg-canvas:workspace-drag-snap",initial:false,on:"on",off:"off"},
  "settings-grid-snap":{key:"mg-canvas:workspace-grid-snap",initial:false,on:"on",off:"off"},
  "show-android-navigation":{key:"mgcanvas.android.showNavigation",initial:false,on:"true",off:"false"},
};

/** Preferences belong to the workspace. Apply external changes without writing them back. */
function preference<T>(signal:AbortSignal,key:string,decode:(raw:string|null)=>T,encode:(value:T)=>string,
  apply:(value:T,event?:MouseEvent)=>void){
  let raw=null;
  try{raw=window.localStorage.getItem(key);}catch{/* Use the default in private windows. */}
  let current=decode(raw);
  apply(current);
  function update(value:T,event?:MouseEvent){
    if(value===current)return;
    current=value;
    apply(value,event);
  }
  window.addEventListener("storage",event=>{
    if((event.key===key||event.key===null)&&event.storageArea===window.localStorage)update(decode(event.newValue));
  },{signal});
  return {
    get value(){return current;},
    set(value:T,event?:MouseEvent){
      if(value===current)return;
      update(value,event);
      try{window.localStorage.setItem(key,encode(value));}catch{/* The current session still works. */}
    },
  };
}

export function bindCanvasSwitch(ui:WorkspaceUI,signal:AbortSignal,id:keyof typeof switches,
  apply:(enabled:boolean,event?:MouseEvent)=>void){
  const {key,initial,on,off}=switches[id];
  const pref=preference(signal,key,raw=>raw===on?true:raw===off?false:initial,value=>value?on:off,(enabled,event)=>{
    ui.patch(id,{"aria-checked":enabled});
    apply(enabled,event);
  });
  const toggle=(event?:MouseEvent)=>pref.set(!pref.value,event);
  ui.on(id,"click",toggle);
  return toggle;
}

export function bindNoteStyle(ui:WorkspaceUI,signal:AbortSignal,apply:(style:NoteStyle)=>void){
  const pref=preference<NoteStyle>(signal,"mg-canvas:workspace-note-style",
    raw=>raw==="card"?"card":"margin",style=>style,style=>{
      for(const [mode] of noteStyles)ui.patch("note-style-"+mode,{checked:mode===style});
      apply(style);
    });
  for(const [mode] of noteStyles)ui.on("note-style-"+mode,"change",()=>pref.set(mode));
}

export function bindCanvasBackground(ui:WorkspaceUI,signal:AbortSignal,apply:(pattern:CanvasBackground)=>void){
  // Legacy on/off values still mean dots/blank. Only the additional patterns need new values.
  const pref=preference<CanvasBackground>(signal,"mg-canvas:workspace-grid",
    raw=>raw==="off"?"none":backgrounds.find(([mode])=>mode===raw)?.[0]??"dots",
    mode=>mode==="none"?"off":mode==="dots"?"on":mode,
    pattern=>{
      ui.canvasBackground.set(pattern);
      apply(pattern);
    });
  for(const [mode] of backgrounds)ui.on("background-"+mode,"change",()=>pref.set(mode));
}
