import {tr} from "./i18n.ts";
import {scope,shortcutCommands,type ShortcutCommand,type ShortcutPlatform,type ShortcutScope} from "./shortcut-commands.ts";

export const shortcutStorageKey="mg-canvas:shortcuts:v1";
export function appleShortcuts(nav:Navigator):boolean{
  return /Mac|iPhone|iPad|iPod/i.test((nav as Navigator&{userAgentData?:{platform?:string}}).userAgentData?.platform||nav.platform||nav.userAgent);
}
export type ShortcutEvent=Pick<KeyboardEvent,"key"|"code"|"ctrlKey"|"metaKey"|"shiftKey"|"altKey"|"isComposing"|"keyCode"|"getModifierState">;
const shifted="~!@#$%^&*()_+{}|:\"<>?",unshifted="\x601234567890-=[]\\;',./";
const valid=/^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9\x60\-=\[\]\\;',./]|F(?:[1-9]|1\d|2[0-4])|Arrow(?:Left|Right|Up|Down)|Enter|Space|Tab|Backspace|Delete|Escape|Insert|Home|End|PageUp|PageDown|ContextMenu)$/;
export function shortcutChord(event:ShortcutEvent){
  if(event.isComposing||event.keyCode===229||event.ctrlKey&&event.metaKey||event.getModifierState?.("AltGraph"))return "";
  let key=event.key;
  if(key===" ")key="Space";
  else if(key==="+"&&!event.shiftKey&&(event.ctrlKey||event.metaKey))key="=";
  else if(key.length===1){
    if(event.altKey&&event.code?.startsWith("Key"))key=event.code.slice(3);
    else if(event.shiftKey&&shifted.includes(key))key=unshifted[shifted.indexOf(key)];
    else key=key.toUpperCase();
  }else if(!key||key==="Control"||key==="Alt"||key==="Shift"||key==="Meta"||key==="Process"||key==="Dead")return "";
  return (event.ctrlKey||event.metaKey?"Ctrl+":"")+(event.altKey?"Alt+":"")+(event.shiftKey?"Shift+":"")+key;
}
export function recordable(chord:string){return valid.test(chord);}
export function legend(chord:string,apple=false){
  const label=chord.replace("Escape","Esc");
  return apple?label.replace("Ctrl+Shift+","⇧⌘").replace("Ctrl+","⌘"):label;
}
type Overrides=Record<string,string[]>;
const same=(a:string[],b:string[])=>a.length===b.length&&a.every((value,i)=>value===b[i]);
export type Binding={id:string;keys:string;keycap:string;label:string};
function parseOverrides(raw:string|null){
  try{
    const obj=raw&&raw.length<65536&&JSON.parse(raw);
    if(obj&&typeof obj==="object"&&!Array.isArray(obj))return obj;
  }catch{/* Corrupted settings must not stop workspace startup. */}
}
export function loadShortcuts(platform:ShortcutPlatform="web"){
  let raw=null;
  try{raw=window.localStorage.getItem(shortcutStorageKey);}catch{/* Optional in private windows and offline previews. */}
  return new Shortcuts(platform,typeof navigator!=="undefined"&&appleShortcuts(navigator),raw);
}

const contexts=Object.values(scope);
export class Shortcuts{
  readonly commands:ShortcutCommand[];
  private byId=new Map<string,ShortcutCommand>();
  private overrides:Overrides=Object.create(null);
  private index=new Map<ShortcutScope,Map<string,string>>();
  private bindings=new Map<string,Binding>();
  readonly platform:ShortcutPlatform;
  readonly apple:boolean;
  constructor(platform:ShortcutPlatform,apple=false,raw:string|null=null){
    this.platform=platform;this.apple=apple;
    this.commands=shortcutCommands(platform);
    for(const context of contexts)this.index.set(context,new Map());
    const stored=parseOverrides(raw);
    for(const command of this.commands){
      this.byId.set(command.id,command);
      const keys=stored?.[command.id];
      if(Array.isArray(keys)&&keys.length<=2&&keys.every(k=>typeof k==="string"&&recordable(k))&&!same(keys,command.defaults))
        this.overrides[command.id]=[...new Set<string>(keys)];
    }
    // Rebuild only on load/change. Explicit bindings take precedence over new defaults after upgrades.
    for(const custom of [true,false])for(const command of this.commands){
      const {id,mask,defaults}=command;
      if(this.changed(id)!==custom)continue;
      const keys=this.keys(id).filter(key=>!contexts.some(c=>c&mask&&this.index.get(c)!.has(key)));
      if(!same(keys,defaults))this.overrides[id]=keys;
      for(const context of contexts)if(context&mask)for(const key of keys)this.index.get(context)!.set(key,id);
      const shown=apple&&id==="redo"&&!custom?keys.filter(k=>k!=="Ctrl+Y"):keys;
      if(shown.length)this.bindings.set(id,{
        id,keys:shown.map(k=>k.replace("Ctrl+",apple?"Meta+":"Control+")).join(" "),
        keycap:legend(shown[0],apple),label:shown.map(k=>legend(k,apple)).join(tr(" 或 ")),
      });
    }
  }
  lookup(chord:string,context:ShortcutScope=scope.canvas){return this.index.get(context)!.get(chord);}
  match(event:ShortcutEvent,context:ShortcutScope=scope.canvas){
    const chord=shortcutChord(event);
    if(event.metaKey&&chord==="Ctrl+Y"&&!this.changed("redo"))return;
    return this.lookup(chord,context);
  }
  binding(id:string){return this.bindings.get(id);}
  label(id:string){return this.binding(id)?.keycap;}
  keys(id:string){return this.overrides[id]??this.byId.get(id)?.defaults??[];}
  changed(id:string){return Object.hasOwn(this.overrides,id);}
  get count(){return Object.keys(this.overrides).length;}
  conflicts(id:string,keys:string[]){
    const command=this.byId.get(id);
    if(!command||!keys.length)return [];
    return this.commands.filter(other=>other!==command&&(other.mask&command.mask)&&this.keys(other.id).some(key=>keys.includes(key)));
  }
  withKeys(id:string,keys:string[],conflicts=this.conflicts(id,keys)){
    const command=this.byId.get(id);
    if(!command||keys.length>2||!keys.every(recordable))throw new Error(tr("无效的快捷键"));
    const next={...this.overrides,[id]:keys};
    for(const other of conflicts)next[other.id]=this.keys(other.id).filter(k=>!keys.includes(k));
    return new Shortcuts(this.platform,this.apple,JSON.stringify(next));
  }
  reset(){return new Shortcuts(this.platform,this.apple);}
  serialize(){return JSON.stringify(this.overrides);}
  save(){
    try{
      if(this.count)window.localStorage.setItem(shortcutStorageKey,this.serialize());
      else window.localStorage.removeItem(shortcutStorageKey);
      return true;
    }catch{return false;}
  }
}
