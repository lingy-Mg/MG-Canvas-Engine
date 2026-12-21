import {mission} from "./timeline.mjs";
import {createRenderer,renderFrame} from "./flight.mjs";
const c=document.querySelector("canvas");
const scene=createRenderer();
window.snapshotAt=t=>{
  renderFrame(c,scene,mission(t),t,{record:true});
  return c.toDataURL("image/webp",.86).split(",")[1];
};
