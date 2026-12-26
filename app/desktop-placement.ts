import {invoke} from "@tauri-apps/api/core";
import {isRecord} from "../core/document.ts";
import type {Camera} from "../core/geometry.ts";
import {readProjectNames,type BoardView} from "../platform/project.ts";

export const restoreFields=["boardView","windowSize","windowPosition"] as const;
type Field=typeof restoreFields[number];
type Anchor={id:string;x:number;y:number;scale:number};
type Size={width:number;height:number;maximized:boolean;scale?:number};
type Position={x:number;y:number;display?:Anchor};
type Bounds=Size&Position&{layout?:string};
type Snapshot={bounds:Bounds|null;key?:string};
type Geometry={windowSize?:Size;windowPosition?:Position};
type Memory=Geometry&{layouts?:Record<string,Geometry>;view?:BoardView};
const maxLayouts=4;
const prefix="mgcanvas.restore.v1.";
function read(key:string){
  try{return JSON.parse(localStorage.getItem(prefix+key)??"null");}catch{return null;}
}
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[0-9a-f]{64}$/.test(id);
const validScale=(n:unknown):n is number=>typeof n==="number"&&n>=0.5&&n<=10;
const integer=(n:unknown):n is number=>typeof n==="number"&&Number.isInteger(n)&&n>=-2147483648&&n<=2147483647;
function readGeometry(value:unknown):Geometry{
  if(!isRecord(value))return {};
  const {windowSize:size,windowPosition:position}=value,result:Geometry={};
  if(isRecord(size)&&integer(size.width)&&size.width>0&&integer(size.height)&&size.height>0&&typeof size.maximized==="boolean"){
    result.windowSize={width:size.width,height:size.height,maximized:size.maximized};
    if(validScale(size.scale))result.windowSize.scale=size.scale;
  }
  if(isRecord(position)&&integer(position.x)&&integer(position.y)){
    result.windowPosition={x:position.x,y:position.y};
    const d=position.display;
    if(isRecord(d)&&validId(d.id)&&integer(d.x)&&integer(d.y)&&validScale(d.scale))
      result.windowPosition.display={id:d.id,x:d.x,y:d.y,scale:d.scale};
  }
  return result;
}
// Validate each preference separately. A broken window record must not hide a valid view.
export function readMemory(value:unknown):Memory{
  if(!isRecord(value))return {};
  const result:Memory=readGeometry(value);
  if(isRecord(value.layouts)){
    for(const id of Object.keys(value.layouts).filter(validId).slice(0,maxLayouts)){
      const record=readGeometry(value.layouts[id]);
      if(record.windowSize||record.windowPosition)(result.layouts??={})[id]=record;
    }
  }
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
// Keep a bounded history per scope. Closing on the laptop alone must not
// replace the placement used with the external displays attached.
export function rememberGeometry(entry:Memory,bounds:Bounds,size:boolean,position:boolean){
  if(!size&&!position)return;
  const {width,height,maximized,scale,x,y,display,layout}=bounds,update:Geometry={};
  if(size)update.windowSize={width,height,maximized,...(scale&&{scale})};
  if(position)update.windowPosition={x,y,...(display&&{display})};
  Object.assign(entry,update);
  if(layout){
    const layouts=entry.layouts??{};
    const current={...layouts[layout],...update};
    delete layouts[layout];
    entry.layouts=Object.fromEntries(Object.entries({[layout]:current,...layouts}).slice(0,maxLayouts));
  }
}
export function geometryFor(entry:Memory|undefined,layout?:string):Geometry{
  const exact=layout?entry?.layouts?.[layout]:undefined;
  return {windowSize:exact?.windowSize??entry?.windowSize,windowPosition:exact?.windowPosition??entry?.windowPosition};
}
export function mergeBounds(current:Bounds,size?:Size,position?:Position):Bounds{
  const {width,height,maximized,scale}=size??current,{x,y,display}=position??current;
  return {width,height,maximized,x,y,...(scale&&{scale}),...(display&&{display}),...(current.layout&&{layout:current.layout})};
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
      if(bounds)rememberGeometry(entry,bounds,size===scope,position===scope);
      if(updateView)entry.view=updateView;
      // A later switch back to local mode should start with the saved file view.
      if(clearView)delete entry.view;
      if(Object.keys(entry).length)write(id,entry);
      else localStorage.removeItem(prefix+id);
    }
  }catch{/* Never block closing or switching files. */}
}
export function restoredView(mode:string,file?:BoardView,local?:BoardView){
  return mode==="fit"?undefined:mode==="local"?local??file:file;
}
export async function restoreDesktop(opening=false,openingKey?:string):Promise<BoardView|undefined>{
  // A hidden window can already have a preview or a password prompt before
  // the file is verified. Only reads may use the pending project's key.
  let local=openingKey?readMemory(read(openingKey)):undefined;
  try{
    const {key,bounds:normal}=await placement(),bounds=normal??windowed;
    if(!local&&key)local=readMemory(read(key));
    const global=readMemory(read("shared"));
    function source(field:Field){
      const mode=preference(field);
      return mode==="global"?global:mode==="local"?local:undefined;
    }
    if(!bounds)return local?.view;
    const size=geometryFor(source("windowSize"),bounds.layout).windowSize;
    const position=geometryFor(source("windowPosition"),bounds.layout).windowPosition;
    const target=mergeBounds(bounds,size,position);
    if(!normal)windowed=target;
    // Equal physical coordinates may represent different displays or DPI.
    // The native side compares the resolved rectangle before moving the window.
    else if(!opening||size||position)await placement(target).catch(()=>{});
  }catch{/* A display query failure must not discard the saved camera. */}
  return local?.view;
}
// Display changes are handled by the native window even while WebView2 is
// throttled in the background. Focus only has to rescue an unreachable title.
export function checkDesktopDisplay(){void placement(undefined,true).catch(()=>{});}
