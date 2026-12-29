import type {PreferenceChange} from "./protocol.ts";

// Only these editor settings can cross the sandbox. Project data, credentials,
// desktop layout and the host's own settings never enter the preference map.
const keys = new Set([
  ...["language","sounds","smooth-zoom","object-avoidance","reduce-motion","drag-snap","grid-snap",
    "note-style","marquee-mode","flow-creation-direction","group-double-click","group-outside-opacity",
    "grid","surface","dock","placement-preview","frame-rate"].map(name=>"mg-canvas:workspace-"+name),
  "mg-canvas:programmable-controls","mg-canvas:component-dock","mg-canvas:creation-preferences:v1",
  "mg-canvas:shortcuts:v1","mg-canvas:ink-pressure:v1","mg-canvas:latex:v1",
  "mgcanvas.default-font.v1","mgcanvas.quick-fonts.v1","mgcanvas.node-paints.v1","mgcanvas.editor.wheel",
]);

export function isPreference(key:string,value:unknown):value is string|null {
  return keys.has(key)&&(value===null||typeof value==="string"&&value.length<=128*1024);
}

export function readPreferences(saved:unknown):Record<string,string>{
  const result:Record<string,string>={};
  if(saved&&typeof saved==="object"){
    for(const [key,value] of Object.entries(saved))
      if(isPreference(key,value)&&value!==null)result[key]=value;
  }
  return result;
}

// The opaque iframe has no browser storage. Give only this frame the synchronous
// Storage API that the mainline editor uses, backed by an in-memory vault snapshot.
export function boardPreferences(initial:unknown,send:(change:PreferenceChange)=>void){
  const values=new Map(Object.entries(readPreferences(initial)));
  function update(key:string,value:string|null){
    if(!isPreference(key,value))return false;
    if((values.get(key)??null)===value)return false;
    if(value===null)values.delete(key);
    else values.set(key,value);
    return true;
  }
  function write(key:string,value:string|null){
    if(!isPreference(key,value))throw new Error("不支持的画板设置");
    if(update(key,value))send({type:"preference",key,value});
  }
  const storage:Storage={
    get length(){return values.size;},
    key:index=>Array.from(values.keys())[index]??null,
    getItem:key=>values.get(key)??null,
    setItem:(key,value)=>write(key,String(value)),
    removeItem:key=>write(key,null),
    clear:()=>{for(const key of values.keys())write(key,null);},
  };
  return {storage,update};
}

export function installBoardPreferences(initial:unknown,send:(change:PreferenceChange)=>void){
  const {storage,update}=boardPreferences(initial,send);
  Object.defineProperty(window,"localStorage",{value:storage,configurable:true});
  return ({key,value}:PreferenceChange)=>{
    const oldValue=storage.getItem(key);
    if(!update(key,value))return;
    const event=new StorageEvent("storage",{key,oldValue,newValue:value});
    // StorageEventInit accepts only native Storage instances.
    Object.defineProperty(event,"storageArea",{value:storage});
    window.dispatchEvent(event);
  };
}
