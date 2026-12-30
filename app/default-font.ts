import {isTextFamily,type TextFamily} from "../core/text-style.ts";
import {defaultFont,setDefaultFont,fontChoice,type FixedFamily} from "../platform/text-metrics.ts";

const key="mgcanvas.default-font.v1";
const listeners=new Set<()=>void>();
export function subscribeDefaultFont(listener:()=>void){
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
function apply(family:FixedFamily){
  if(setDefaultFont(family))for(const listener of listeners)listener();
}
export function saveDefaultFont(family:FixedFamily){
  apply(family);
  try{localStorage.setItem(key,family);return true;}
  catch{return false;}
}
export function applySharedFont(value:string){
  apply(isTextFamily(value)&&value!=="system"?value:"system-sans");
}
export function bindDefaultFont(signal:AbortSignal){
  function read(){
    let stored:string|null=null;
    try{stored=localStorage.getItem(key);}catch{/* Use the initial system face. */}
    apply(stored&&isTextFamily(stored)&&stored!=="system"?stored:"system-sans");
  }
  read();
  window.addEventListener("storage",event=>{
    if(event.key===key||event.key===null)read();
  },{signal});
}

// Only a new choice can bind an object. A previously fixed font stays fixed
// when the global preference happens to change to the same name.
export function matchesDefaultFont(family:TextFamily){
  return family==="system"||family===defaultFont()||
    fontChoice(family).label.toLowerCase()===fontChoice(defaultFont()).label.toLowerCase();
}
export const chosenFont=(family:TextFamily):TextFamily=>matchesDefaultFont(family)?"system":family;
