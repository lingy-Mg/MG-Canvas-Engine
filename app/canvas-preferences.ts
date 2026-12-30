import type {DockStyle} from "./dock-style.ts";
import {motionAllowed,motionPreferenceKey} from "./motion-preference.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";
import type {MarqueeMode} from "../session/editor.ts";
import type {CanvasBackground} from "../platform/theme.ts";
import {backgrounds,dockStyles,noteStyles,type NoteStyle} from "./settings-catalog.ts";
import {matchingPreset,parseSoundSettings,SoundPlayer,soundCues,soundPresetIds,soundPresets,soundStyles} from "./sound-effects.ts";

export type GroupDoubleClickMode="isolate"|"direct";
export type GroupIsolationPreferences=Readonly<{doubleClick:GroupDoubleClickMode;outsideOpacity:number}>;

// Keep the existing snap and Android navigation encodings for installed workspaces.
const switches={
  "desktop-clear-protect":{key:"mg-canvas:clear-protection",initial:true,on:"on",off:"off"},
  "desktop-zip-history":{key:"mg-canvas:zip-history",initial:true,on:"on",off:"off"},
  "programmable-controls":{key:"mg-canvas:programmable-controls",initial:true,on:"on",off:"off"},
  "smooth-zoom":{key:"mg-canvas:workspace-smooth-zoom",initial:false,on:"on",off:"off"},
  "object-avoidance":{key:"mg-canvas:workspace-object-avoidance",initial:false,on:"on",off:"off"},
  "delete-connected-lines":{key:"mg-canvas:workspace-delete-connected-lines",initial:true,on:"on",off:"off"},
  "reduce-motion":{key:motionPreferenceKey,initial:false,on:"on",off:"off"},
  "settings-drag-snap":{key:"mg-canvas:workspace-drag-snap",initial:false,on:"on",off:"off"},
  "settings-grid-snap":{key:"mg-canvas:workspace-grid-snap",initial:false,on:"on",off:"off"},
  "show-android-navigation":{key:"mgcanvas.android.showNavigation",initial:false,on:"true",off:"false"},
};

/** Preferences belong to the workspace. Apply external changes without writing them back. */
function preference<T>(ui:WorkspaceUI,signal:AbortSignal,key:string,decode:(raw:string|null)=>T,encode:(value:T)=>string,
  apply:(value:T,event?:MouseEvent)=>void){
  let raw=null;
  if(!ui.webGuest)try{raw=window.localStorage.getItem(key);}catch{/* Use the default in private windows. */}
  let current=decode(raw);
  apply(current);
  function update(value:T,event?:MouseEvent){
    if(value===current)return;
    current=value;
    apply(value,event);
    ui.preferences.changed();
  }
  if(key.startsWith("mg-canvas:workspace-")||key==="mg-canvas:programmable-controls")
    ui.preferences.bind(key,()=>key===motionPreferenceKey&&!motionAllowed()?"on":encode(current),value=>update(decode(value)));
  if(!ui.webGuest)window.addEventListener("storage",event=>{
    if((event.key===key||event.key===null)&&event.storageArea===window.localStorage)update(decode(event.newValue));
  },{signal});
  return {
    get value(){return current;},
    set(value:T,event?:MouseEvent){
      if(ui.webGuest||value===current)return;
      update(value,event);
      try{window.localStorage.setItem(key,encode(value));}catch{/* The current session still works. */}
    },
  };
}

export function bindCanvasSwitch(ui:WorkspaceUI,signal:AbortSignal,id:keyof typeof switches,
  apply:(enabled:boolean,event?:MouseEvent)=>void){
  const {key,initial,on,off}=switches[id];
  const pref=preference(ui,signal,key,raw=>raw===on?true:raw===off?false:initial,value=>value?on:off,(enabled,event)=>{
    ui.patch(id,{"aria-checked":enabled});
    apply(enabled,event);
  });
  const toggle=(event?:MouseEvent)=>pref.set(!pref.value,event);
  ui.on(id,"click",toggle);
  return toggle;
}

export function bindSounds(ui:WorkspaceUI,signal:AbortSignal){
  const player=new SoundPlayer();
  const pref=preference(ui,signal,"mg-canvas:workspace-sounds",parseSoundSettings,settings=>JSON.stringify({...settings,version:2}),settings=>{
    player.configure(settings);
    ui.patch("canvas-sounds",{"aria-checked":settings.enabled});
    ui.patch("sound-volume",{value:String(settings.volume)});
    ui.patch("sound-paper-volume",{value:String(settings.paperVolume),
      disabled:!settings.cues.includes("ink")&&!settings.cues.includes("erase")});
    ui.patch("sound-preview",{disabled:!player.enabled});
    ui.patch("sound-preview-ink",{disabled:!player.inkEnabled});
    ui.patch("sound-preview-erase",{disabled:!player.eraserEnabled});
    const preset=matchingPreset(settings.cues);
    ui.patch("sound-preset",{value:preset});
    for(const id of soundPresetIds)ui.patch("sound-preset-"+id,{checked:preset===id});
    ui.patch("sound-count",{caption:settings.cues.length+" / "+soundCues.length});
    ui.patch("sound-clear",{disabled:!settings.cues.length});
    for(const cue of soundCues)ui.patch("sound-cue-"+cue,{checked:settings.cues.includes(cue)});
    for(const style of soundStyles)ui.patch("sound-"+style,{checked:style===settings.style});
  });
  ui.on("canvas-sounds","click",()=>{
    pref.set({...pref.value,enabled:!pref.value.enabled});
    if(player.enabled)player.preview(true);
  });
  for(const style of soundStyles)ui.on("sound-"+style,"change",()=>{
    pref.set({...pref.value,style});
    player.preview(true);
  });
  for(const id of soundPresetIds)ui.on("sound-preset-"+id,"change",()=>{
    pref.set({...pref.value,cues:soundPresets[id]});
  });
  ui.on("sound-clear","click",()=>pref.set({...pref.value,cues:[]}));
  for(const cue of soundCues)ui.on("sound-cue-"+cue,"change",event=>{
    const on=(event.target as HTMLInputElement).checked;
    const cues=soundCues.filter(key=>key===cue?on:pref.value.cues.includes(key));
    pref.set({...pref.value,cues});
  });
  for(const [id,key] of [["sound-volume","volume"],["sound-paper-volume","paperVolume"]] as const){
    ui.on(id,"input",event=>{
      const volume=(event.target as HTMLInputElement).valueAsNumber;
      if(Number.isFinite(volume))pref.set({...pref.value,[key]:volume});
    });
  }
  ui.on("sound-preview","click",()=>player.preview());
  ui.on("sound-preview-ink","click",()=>player.previewPaper("ink"));
  ui.on("sound-preview-erase","click",()=>player.previewPaper("erase"));
  signal.addEventListener("abort",()=>player.dispose(),{once:true});
  return player;
}

export function bindDockStyle(ui:WorkspaceUI,signal:AbortSignal,apply:(style:DockStyle)=>void){
  const pref=preference<DockStyle>(ui,signal,"mg-canvas:workspace-dock-style",
    raw=>raw==="classic"?"classic":"icons",style=>style,style=>{
      ui.dockStyle.set(style);
      for(const [mode] of dockStyles)ui.patch("dock-style-"+mode,{checked:mode===style});
      apply(style);
    });
  for(const [mode] of dockStyles)ui.on("dock-style-"+mode,"change",()=>pref.set(mode));
}

export function bindNoteStyle(ui:WorkspaceUI,signal:AbortSignal,apply:(style:NoteStyle)=>void){
  const pref=preference<NoteStyle>(ui,signal,"mg-canvas:workspace-note-style",
    raw=>raw==="card"?"card":"margin",style=>style,style=>{
      for(const [mode] of noteStyles)ui.patch("note-style-"+mode,{checked:mode===style});
      apply(style);
    });
  for(const [mode] of noteStyles)ui.on("note-style-"+mode,"change",()=>pref.set(mode));
}

export function bindSelectionPreferences(ui:WorkspaceUI,signal:AbortSignal){
  function choice<T extends string>(id:string,decode:(raw:string|null)=>T){
    const pref=preference(ui,signal,"mg-canvas:workspace-"+id,decode,String,value=>ui.patch(id,{value}));
    ui.on(id,"change",event=>pref.set(decode((event.target as HTMLSelectElement|HTMLInputElement).value)));
    return pref;
  }
  const marquee=choice<MarqueeMode>("marquee-mode",raw=>
    raw==="contain"||raw==="center"||raw==="direction"?raw:"intersect");
  const direction=choice("flow-creation-direction",raw=>raw==="default"?"default":"pointer");
  return {
    marqueeMode:():MarqueeMode=>ui.lite()?"intersect":marquee.value,
    followPointer:()=>ui.lite()||direction.value==="pointer",
  };
}

export function bindGroupIsolationPreferences(ui:WorkspaceUI,signal:AbortSignal,refresh:()=>void){
  const mode=preference<GroupDoubleClickMode>(ui,signal,"mg-canvas:workspace-group-double-click",
    raw=>raw==="direct"?"direct":"isolate",value=>value,value=>{
      ui.patch("group-double-click",{value});refresh();
    });
  const decodeOpacity=(raw:string|null)=>{
    const n=raw?.trim()?Number(raw):NaN;
    return Number.isFinite(n)&&n>=0&&n<=100?Math.round(n/5)*5:25;
  };
  const opacity=preference(ui,signal,"mg-canvas:workspace-group-outside-opacity",decodeOpacity,String,value=>{
    ui.patch("group-outside-opacity",{value:String(value)});
    ui.patch("group-outside-opacity-readout",{caption:value+"%"});refresh();
  });
  ui.on("group-double-click","change",event=>{
    const value=(event.target as HTMLSelectElement).value;
    if(value==="isolate"||value==="direct")mode.set(value);
  });
  ui.on("group-outside-opacity","input",event=>opacity.set(decodeOpacity((event.target as HTMLInputElement).value)));
  return {get value():GroupIsolationPreferences{return {doubleClick:mode.value,outsideOpacity:opacity.value};}};
}

export function bindCanvasBackground(ui:WorkspaceUI,signal:AbortSignal,apply:(pattern:CanvasBackground)=>void){
  // Legacy on/off values still mean dots/blank. Only the additional patterns need new values.
  const pref=preference<CanvasBackground>(ui,signal,"mg-canvas:workspace-grid",
    raw=>raw==="off"?"none":backgrounds.find(([mode])=>mode===raw)?.[0]??"dots",
    mode=>mode==="none"?"off":mode==="dots"?"on":mode,
    pattern=>{
      ui.canvasBackground.set(pattern);
      apply(pattern);
    });
  for(const [mode] of backgrounds)ui.on("background-"+mode,"change",()=>pref.set(mode));
}
