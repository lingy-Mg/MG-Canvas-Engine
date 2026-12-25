import {invoke} from "@tauri-apps/api/core";
import {isRecord} from "../core/document.ts";
import type {Camera} from "../core/geometry.ts";
import {readProjectNames,type BoardView} from "../platform/project.ts";

export const restoreFields=["boardView","windowSize","windowPosition"] as const;
type Field=typeof restoreFields[number];
type Bounds={x:number;y:number;width:number;height:number;maximized:boolean};
type Snapshot={bounds:Bounds|null;key?:string};
type Size=Pick<Bounds,"width"|"height"|"maximized">;
type Position=Pick<Bounds,"x"|"y">;
type Memory={windowSize?:Size;windowPosition?:Position;view?:BoardView};
const prefix="mgcanvas.restore.v1.";
function read(key:string){
  try{return JSON.parse(localStorage.getItem(prefix+key)??"null");}catch{return null;}
}
// Validate each preference separately. A broken window record must not hide a valid view.
export function readMemory(value:unknown):Memory{
  if(!isRecord(value))return {};
  const {windowSize:size,windowPosition:position}=value;
  const result:Memory={};
  const integer=(n:unknown):n is number=>typeof n==="number"&&Number.isInteger(n)&&n>=-2147483648&&n<=2147483647;
  if(isRecord(size)&&integer(size.width)&&size.width>0&&integer(size.height)&&size.height>0&&typeof size.maximized==="boolean")
    result.windowSize={width:size.width,height:size.height,maximized:size.maximized};
  if(isRecord(position)&&integer(position.x)&&integer(position.y))result.windowPosition={x:position.x,y:position.y};
  const view=readProjectNames(value).view;
  if(view)result.view=view;
  return result;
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
export function sameView(a?:BoardView,b?:BoardView){
  return a===b||!!a&&!!b&&a.zoom===b.zoom&&Math.abs(a.center.x-b.center.x)<1e-7&&Math.abs(a.center.y-b.center.y)<1e-7;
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
// Each WebView owns one window. In F11 the native rectangle is the display,
// so keep the normal placement here and defer board switches until F11 exits.
let windowed:Bounds|undefined;
export async function changeDesktopFullscreen(active:boolean,toggle:(value:boolean)=>Promise<void>){
  if(active){
    const before=await placement().catch(()=>undefined);
    await toggle(true);
    windowed=before?.bounds??undefined;
  }else{
    await toggle(false);
    const target=windowed;
    windowed=undefined;
    await placement(target,true,true).catch(()=>{});
  }
}
export async function rememberDesktop(view?:BoardView){
  try{
    const {key,bounds:normal}=await placement(),bounds=normal??windowed;
    const size=preference("windowSize"),position=preference("windowPosition"),mode=preference("boardView");
    for(const scope of ["global","local"]){
      const id=scope==="global"?"shared":key;
      if(!id)continue;
      const entry=readMemory(read(id));
      const updateView=scope==="local"&&mode==="local"&&view;
      const clearView=scope==="local"&&mode==="file"&&entry.view;
      if((!bounds||size!==scope&&position!==scope)&&!updateView&&!clearView)continue;
      if(bounds){
        const {width,height,maximized,x,y}=bounds;
        if(size===scope)entry.windowSize={width,height,maximized};
        if(position===scope)entry.windowPosition={x,y};
      }
      if(updateView)entry.view=updateView;
      // A later switch back to local mode should start with the saved file view.
      if(clearView)delete entry.view;
      if(Object.keys(entry).length)write(id,entry);
      else localStorage.removeItem(prefix+id);
    }
  }catch{/* Never block closing or switching files. */}
}
export async function restoreDesktop(opening=false):Promise<BoardView|undefined>{
  try{
    const {key,bounds:normal}=await placement(),bounds=normal??windowed;
    const local=key?readMemory(read(key)):undefined,global=readMemory(read("shared"));
    function source(field:Field){
      const mode=preference(field);
      return mode==="global"?global:mode==="local"?local:undefined;
    }
    const size=source("windowSize")?.windowSize,position=source("windowPosition")?.windowPosition;
    if(!bounds)return local?.view;
    const target=mergeBounds(bounds,size,position);
    if(!normal)windowed=target;
    else if(!opening||target.x!==bounds.x||target.y!==bounds.y||target.width!==bounds.width||
      target.height!==bounds.height||target.maximized!==bounds.maximized)await placement(target).catch(()=>{});
    return local?.view;
  }catch{return undefined;}
}
export function checkDesktopDisplay(event:Event){void placement(undefined,true,event.type==="mgcanvas-displays-changed").catch(()=>{});}
