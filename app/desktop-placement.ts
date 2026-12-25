import {invoke} from "@tauri-apps/api/core";
import type {Camera} from "../core/geometry.ts";
import {readProjectNames,type BoardView} from "../platform/project.ts";

export const restoreFields=["boardView","windowSize","windowPosition"] as const;
type Field=typeof restoreFields[number];
type Bounds={x:number;y:number;width:number;height:number;maximized:boolean};
type Snapshot={bounds:Bounds;key?:string};
type Size=Pick<Bounds,"width"|"height"|"maximized">;
type Position=Pick<Bounds,"x"|"y">;
type Memory={windowSize?:Size;windowPosition?:Position;view?:BoardView};
const prefix="mgcanvas.restore.v1.";
function read(key:string){
  try{return JSON.parse(localStorage.getItem(prefix+key)??"null");}catch{return null;}
}
function write(key:string,value:unknown){
  try{localStorage.setItem(prefix+key,JSON.stringify(value));}catch{/* Local preferences are optional. */}
}
export function preference(field:Field){
  const value=read(field);
  return field==="boardView"?value==="file"||value==="fit"?value:"local":
    value==="local"||value==="off"?value:"global";
}
export function setPreference(field:Field,value:string){write(field,value);}

export function captureView(camera:Camera,width:number,height:number):BoardView|undefined{
  if(width>0&&height>0)return readProjectNames({view:{zoom:camera.zoom,center:{
    x:(width/2-camera.offset.x)/camera.zoom,y:(height/2-camera.offset.y)/camera.zoom}}}).view;
}
export function viewCamera({zoom,center}:BoardView,width:number,height:number):Camera{
  return {zoom,offset:{x:width/2-center.x*zoom,y:height/2-center.y*zoom}};
}
export function mergeBounds(current:Bounds,size?:Size,position?:Position):Bounds{
  const {width,height,maximized}=size??current,{x,y}=position??current;
  return {width,height,maximized,x,y};
}
function placement(restore?:Bounds,check=false,displaysChanged=false){
  return invoke<Snapshot>("desktop_placement",{restore,check,displaysChanged});
}
export async function rememberDesktop(view?:BoardView){
  try{
    const {key,bounds}=await placement();
    const size=preference("windowSize"),position=preference("windowPosition"),localView=preference("boardView")==="local"&&view;
    for(const scope of ["global","local"]){
      const id=scope==="global"?"shared":key;
      if(!id)continue;
      const entry:Memory=read(id)??{};
      const {width,height,maximized,x,y}=bounds;
      if(size===scope)entry.windowSize={width,height,maximized};
      if(position===scope)entry.windowPosition={x,y};
      if(scope==="local"&&localView)entry.view=localView;
      if(size===scope||position===scope||scope==="local"&&localView)write(id,entry);
    }
  }catch{/* Never block closing or switching files. */}
}
export async function restoreDesktop(opening=false):Promise<BoardView|undefined>{
  try{
    const {key,bounds}=await placement();
    const local:Memory|undefined=key?read(key):undefined,global:Memory|undefined=read("shared");
    function source(field:Field){
      const mode=preference(field);
      return mode==="global"?global:mode==="local"?local:undefined;
    }
    const size=source("windowSize")?.windowSize,position=source("windowPosition")?.windowPosition;
    const target=mergeBounds(bounds,size,position);
    if(!opening||target.x!==bounds.x||target.y!==bounds.y||target.width!==bounds.width||
      target.height!==bounds.height||target.maximized!==bounds.maximized)await placement(target);
    return readProjectNames(local).view;
  }catch{return undefined;}
}
export function checkDesktopDisplay(event:Event){void placement(undefined,true,event.type==="mgcanvas-displays-changed").catch(()=>{});}
