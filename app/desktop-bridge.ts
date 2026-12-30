import {getVersion} from "@tauri-apps/api/app";
import {invoke,isTauri} from "@tauri-apps/api/core";
import {getCurrentWindow} from "@tauri-apps/api/window";
import {isRecord} from "../core/document.ts";
import {CommandError} from "../features/board-commands.ts";
import type {CanvasToolPayload,CanvasTools} from "../platform/canvas-tools.ts";
import {readProjectNames} from "../platform/project.ts";
import {PROJECT_TRANSFER_CHUNK} from "../platform/project-archive.ts";
import {receiveProjectBuffer} from "./project-buffer.ts";
import {preloadProjectWorker} from "./project-transfer.ts";
import type {WorkspaceSource} from "./workspace-source.ts";
import type {MindMapExportFormat} from "./mindmap-export.ts";
import {isAndroidApp} from "./android-files.ts";
import {isMacApp,macNameHeader} from "./native-clipboard.ts";
import type desktopLinks from "./desktop-links.json";

type Job={id:string;action:string;args:unknown;data?:Promise<Blob>;shared?:Promise<ArrayBuffer|undefined>;prefix?:Map<number,Promise<Blob>>;recovery?:Promise<Blob>};
type Invoke=typeof invoke;
export type DesktopRecovery=Readonly<{read:()=>string|Blob|Promise<Blob>;draft?:unknown;copyOnly:boolean}>;
export type DesktopDraft=Readonly<{id:string;modified:number;size?:number;deleted?:number}>;
export type DesktopOpen=Readonly<{fileName:string;encoded?:string;read?:()=>Promise<Blob>;fileId:string;recovery?:DesktopRecovery;restoreLast?:boolean;firstFrame?:boolean;placementKey?:string;tailSave?:boolean;
  encrypted?:boolean;warning?:boolean;unlock?:(password:string)=>Promise<DesktopOpen>;
  startup?:{prefixSize:number;readPrefix:(offset:number)=>Promise<Blob|ArrayBuffer>;originalsChecked?:boolean}}>;
export type DesktopSaveMode="current"|"choose"|"desktop"|"automatic"|"rename";
export type DesktopSavedProject=Readonly<{fileId:string;fileName:string;filePath:string;renameError?:string;tailSave?:boolean;encrypted?:boolean;versionWarning?:string|null}>;
export type DesktopVersion=Readonly<{id:string;boardId:string;fileName:string;time:number;size:number;encrypted:boolean}>;
export const listDesktopVersions=(fileId?:string)=>invoke<DesktopVersion[]>("desktop_versions",{fileId});
export const readDesktopVersion=async(id:string,password?:string,fileId?:string)=>
  new Blob([await invoke<ArrayBuffer>("desktop_versions",{id,password,fileId})]);
type CheckpointSaved=Readonly<{warning:string|null;checkpoint:string|null;needsArchive?:boolean}>;
type DesktopProjectUpdate={kind:"current";watch?:boolean}|{kind:"deleted"}|{kind:"changed";revision:string;hasData?:boolean}|{kind:"invalid";revision:string};
type DesktopProjectUpdateRequest={kind:"wait"}|{kind:"probe";read:boolean;rejected?:string}|{kind:"accept";revision:string};
export type DesktopProjectPreferences=Readonly<{openMode:"newWindow"|"reuseWindow";startup:"blank"|"lastProject";prewarm:boolean;watchExternalChanges:boolean;blankStart:boolean;recentProjects?:readonly string[];
  recoveryDirectory?:string;customRecovery?:boolean;
  trayActive:boolean;startAtLogin:boolean|null;pinStartAtLogin?:boolean|null;loginApproval?:boolean;loginMoved?:boolean;loginError?:string|null;
  fileIcon:"branch"|"face"|"tag";thumbnails:boolean;fileDisplayInstalled:boolean;versionHistory:boolean}>;
export type DesktopPreferenceChange=
  {key:"fileIcon";value:DesktopProjectPreferences["fileIcon"]}|
  {key:"thumbnails"|"prewarm"|"startAtLogin"|"pinStartAtLogin"|"watchExternalChanges"|"versionHistory";value:boolean}|
  {key:"openMode";value:DesktopProjectPreferences["openMode"]}|
  {key:"startup";value:DesktopProjectPreferences["startup"]};
type BoardState={boardId:string;sessionId:string;revision:string;title:string};

// Keep only the latest revision while an IPC is in flight. No canvas objects or file paths.
export function publishDesktopBoard(read:()=>BoardState|null,signal:AbortSignal,send:Invoke=invoke){
  let scheduled=false,sending=false,changed=false,previous:string|undefined;
  async function flush(){
    scheduled=false;
    if(signal.aborted||sending)return;
    const board=read(),key=JSON.stringify(board);
    if(key===previous)return;
    sending=true;changed=false;
    try{
      await send("desktop_board_state",{board});
      previous=key;
    }catch{
      // A closing/reloaded window has no receiver. Retry on the next change.
    }finally{
      sending=false;
      if(changed)schedule();
    }
  }
  function schedule(){
    if(sending){changed=true;return;}
    if(!scheduled&&!signal.aborted){scheduled=true;queueMicrotask(flush);}
  }
  schedule();
  return schedule;
}

type Hooks={
  board?:()=>BoardState|null;
  signal:AbortSignal;
  ready:Promise<void>;
  tools:CanvasTools;
  open:(project:DesktopOpen)=>Promise<CanvasToolPayload>;
  invitation?:()=>Promise<void>;
  updateDirty?:()=>boolean;
  updateExit?:(token:string,confirm:boolean,save:boolean)=>Promise<boolean>;
  snapshot:()=>CanvasToolPayload|Promise<CanvasToolPayload>;
};

function startupArchive(job:Job,fileId:string,prefixSize:number,transport:Invoke){
  // Hold immutable Blobs for a possible remount. Read one chunk ahead while the worker consumes the current one.
  const parts=job.prefix??=new Map<number,Promise<Blob>>();
  function part(offset:number){
    let data=parts.get(offset);
    if(!data){
      data=transport<ArrayBuffer>("desktop_project_data",{fileId,startupOffset:offset}).then(bytes=>new Blob([bytes]));
      parts.set(offset,data);
    }
    return data;
  }
  return {prefixSize,async readPrefix(offset:number){
    const shared=await (job.shared??=receiveProjectBuffer(prefixSize,startupShared=>
      transport<ArrayBuffer>("desktop_project_data",{fileId,startupShared})));
    // A whole mapping moves to the worker once. A remount after transfer
    // can still recover from the immutable native snapshot in chunks.
    if(shared?.byteLength)return shared;
    const data=await part(offset),next=offset+PROJECT_TRANSFER_CHUNK;
    if(next<prefixSize)void part(next).catch(()=>{}); // A failed read is reported when requested.
    return data;
  }};
}

function prefixSize(args:Record<string,unknown>){
  const size=args.startupPrefix;
  return args.firstFrame===true&&!args.recovery&&args.hasData===true&&typeof size==="number"&&Number.isSafeInteger(size)&&size>0?size:0;
}

async function openProject(job:Job,args:Record<string,unknown>,hooks:Hooks,transport:Invoke):Promise<CanvasToolPayload>{
  const {fileName}=readProjectNames(args);
  const encoded=typeof args.encoded==="string"?args.encoded:undefined;
  const fileId=args.fileId;
  if(!fileName||typeof fileId!=="string")
    return {ok:false,code:"INVALID",message:"桌面打开请求缺少项目名称或内容。"};
  const firstFrame=args.firstFrame===true;
  const placementKey=firstFrame&&typeof args.placementKey==="string"&&/^[0-9a-f]{64}$/.test(args.placementKey)?args.placementKey:undefined;
  const opening={fileName,fileId,firstFrame,placementKey,restoreLast:args.restoreLast===true};
  if(args.encrypted===true){
    return await hooks.open({...opening,encrypted:true,async unlock(password){
      const result=await transport<{hasData:boolean;warning:boolean;recovery?:{draft?:unknown;copyOnly:boolean}}>(
        "desktop_unlock_project",{fileId,password});
      const recovery=result.recovery?{...result.recovery,read:()=>readDesktopProjectData(fileId,undefined,transport,true)}:undefined;
      return {...opening,encrypted:true,warning:result.warning,recovery,
        read:result.hasData?()=>readDesktopProjectData(fileId,undefined,transport):undefined};
    }});
  }
  const entry=args.recovery;
  let recovery:DesktopRecovery|undefined;
  if(isRecord(entry)){
    const previous=entry.encoded;
    const read=entry.hasData===true?()=>job.recovery??=readDesktopProjectData(fileId,undefined,transport,true):
      typeof previous==="string"?()=>previous:undefined;
    if(read)recovery={read,draft:entry.draft??undefined,copyOnly:entry.copyOnly===true};
  }
  if(encoded===undefined&&!recovery&&args.hasData!==true)
    return {ok:false,code:"INVALID",message:"桌面打开请求缺少项目名称或内容。"};
  const size=prefixSize(args);
  const startup=size?{...startupArchive(job,fileId,size,transport),originalsChecked:args.originalsChecked===true}:undefined;
  const read=args.hasData===true?()=>job.data??=readDesktopProjectData(fileId,undefined,transport,undefined,Boolean(startup)):undefined;
  return await hooks.open({...opening,encoded,read,recovery,tailSave:args.tailSave===true,startup});
}

async function dispatch(job:Job,hooks:Hooks,transport:Invoke):Promise<CanvasToolPayload>{
  const args=job.args;
  try{
    if(!isRecord(args))return {ok:false,code:"INVALID",message:"桌面请求必须提供参数对象。"};
    switch(job.action){
      case "update-review":
        return hooks.updateDirty?{ok:true,dirty:hooks.updateDirty()}:{ok:false,code:"BUSY"};
      case "update-prepare":
      case "update-confirm":
        return typeof args.token==="string"&&await hooks.updateExit?.(args.token,job.action==="update-confirm",args.save===true)
          ?{ok:true}:{ok:false,code:"BUSY",message:"Update was cancelled"};
      case "invitation":
        await hooks.invitation?.();
        return {ok:true};
      case "tools":return {ok:true,tools:hooks.tools.listTools()};
      case "call":
        if(typeof args.name!=="string")return {ok:false,code:"INVALID",message:"桌面请求缺少工具名称。"};
        if(args.boardId!==undefined){
          const current=hooks.board?.();
          if(!current||current.boardId!==args.boardId||current.sessionId!==args.sessionId)
            return {ok:false,code:"STALE",message:"Target board or session changed before dispatch"};
        }
        return (await hooks.tools.callTool(args.name,args.arguments,hooks.signal)).structuredContent;
      case "open":return await openProject(job,args,hooks,transport);
      case "snapshot":return hooks.snapshot();
      default:return {ok:false,code:"INVALID",message:"未知的桌面操作。"};
    }
  }catch(error){
    if(hooks.signal.aborted&&error===hooks.signal.reason)throw error;
    return {ok:false,code:error instanceof CommandError?error.code:"INVALID",message:error instanceof Error?error.message:String(error)};
  }
}

// A document owns one poll, including across editor mounts. Keep any delivered job
// until a ready editor can receive it, and retry an interrupted acknowledgement by ID.
export function createDesktopBridge(transport:Invoke){
  let receiver:{hooks:Hooks;ready:boolean}|undefined;
  let polling=false;
  let pending:{job:Job;result?:CanvasToolPayload}|undefined;
  let first:Promise<Job|null>|undefined;
  // The window owns the first poll. Prepare immutable inputs while React mounts,
  // but keep dispatch, binding and acknowledgement behind the editor-ready gate.
  function prime(){
    if(first||polling||receiver)return;
    const host=globalThis as {__MGCANVAS_FIRST_JOB__?:Promise<Job|null|undefined>};
    const early=host.__MGCANVAS_FIRST_JOB__;
    delete host.__MGCANVAS_FIRST_JOB__;
    const poll=()=>transport<Job|null>("desktop_next",{prefetch:true});
    first=(early?early.then(job=>job===undefined?poll():job):poll()).then(job=>{
      const args=job?.args;
      if(job?.action==="open"&&isRecord(args)&&args.encrypted!==true&&args.firstFrame===true&&args.hasData===true&&
          !args.recovery&&typeof args.fileId==="string"){
        job.data=readDesktopProjectData(args.fileId,undefined,transport,undefined,Boolean(prefixSize(args)));
        void job.data.catch(()=>{}); // dispatch reports the original read error.
        preloadProjectWorker();
      }
      return job;
    },()=>null);
  }
  const runnable=()=>receiver?.ready||Boolean(receiver&&pending?.result);
  async function poll(){
    if(polling||!runnable())return;
    polling=true;
    try{
      while(runnable()){
        const hooks=receiver!.hooks;
        try{
          if(!pending){
            const primed=first;
            const request=primed??transport<Job|null>("desktop_next");
            first=undefined;
            const job=await request;
            if(job)pending={job};
            else{
              if(!primed)await pause(125,hooks.signal);
              continue;
            }
          }
          // The next reply may have arrived during an unmount or while recovery is pending.
          if(!pending.result){
            if(!receiver?.ready)break;
            const current=receiver.hooks;
            try{pending.result=await dispatch(pending.job,current,transport);}
            catch(error){
              if(current.signal.aborted&&error===current.signal.reason)continue;
              throw error;
            }
          }
          await transport("desktop_complete",{id:pending.job.id,result:pending.result});
          pending=undefined;
        }catch{
          await pause(750,hooks.signal);
        }
      }
    }finally{polling=false;}
  }
  const attach=(hooks:Hooks)=>{
    if(hooks.signal.aborted)return;
    const mounted={hooks,ready:false};
    receiver=mounted;
    hooks.signal.addEventListener("abort",()=>{if(receiver===mounted)receiver=undefined;},{once:true});
    void hooks.ready.then(()=>{
      if(receiver!==mounted)return;
      mounted.ready=true;
      void poll();
    },()=>{if(receiver===mounted)receiver=undefined;});
  };
  return Object.assign(attach,{prime});
}

function pause(ms:number,signal:AbortSignal):Promise<void>{
  if(signal.aborted)return Promise.resolve();
  return new Promise(resolve=>{
    const timer=setTimeout(done,ms);
    function done(){
      clearTimeout(timer);
      signal.removeEventListener("abort",done);
      resolve();
    }
    signal.addEventListener("abort",done,{once:true});
  });
}

export const usesNativeWorkspace=(source:WorkspaceSource)=>source.kind==="local"&&!source.embeddedProject&&isTauri()&&!isAndroidApp();
export const usesWindowsProjectFiles=()=>/^Win/i.test(navigator.platform)||/Windows NT/i.test(navigator.userAgent);
export const getDesktopVersion=getVersion;
export const isNewNativeWindow=()=>getCurrentWindow().label.startsWith("project-");
export const isPracticeWindow=()=>getCurrentWindow().label.startsWith("project-practice-");
export const isEncryptedWindow=()=>getCurrentWindow().label.startsWith("project-secure-");
export const minimizeDesktopWindow=()=>getCurrentWindow().minimize();
export const desktopAlwaysOnTop=()=>getCurrentWindow().isAlwaysOnTop();
export const setDesktopAlwaysOnTop=(active:boolean)=>getCurrentWindow().setAlwaysOnTop(active);
export const desktopMaximized=()=>getCurrentWindow().isMaximized();
export const toggleDesktopMaximized=()=>getCurrentWindow().toggleMaximize();
export const desktopFullscreen=()=>getCurrentWindow().isFullscreen();
export const setDesktopFullscreen=(active:boolean)=>getCurrentWindow().setFullscreen(active);
export const setDesktopTheme=(theme:"light"|"dark"|null)=>getCurrentWindow().setTheme(theme);
export const attachDesktopBridge=createDesktopBridge(invoke);
export const newDesktopProject=(practice=false,encrypted=false)=>invoke<void>("desktop_new_project",{practice,...encrypted&&{encrypted}});
export const closeDesktopProject=(keepDraft=false)=>invoke<void>("desktop_close_project",{keepDraft});
export const cancelDesktopQuit=()=>invoke<void>("desktop_cancel_quit");
export const openDesktopLink=(resource:keyof typeof desktopLinks)=>invoke<void>("desktop_open_link",{resource});
export const openNativeStickyLink=(url:string)=>invoke<void>("open_sticky_link",{url});
// The existing recovery command can reveal only a window with a pending open.
export const showDesktopOpeningProject=()=>invoke<void>("desktop_show_project_recovery");
export const printMacDocument=(widthMm:number,heightMm:number)=>
  invoke<void>("desktop_export_document",{widthMm,heightMm});
export const syncMacMenu=(english:boolean,custom:string[])=>
  invoke<void>("desktop_project_settings",{menu:{english,custom}});
export const desktopProjectPreferences=(change?:DesktopPreferenceChange,recoveryLocation?:"choose"|"default")=>
  invoke<DesktopProjectPreferences>("desktop_project_settings",{change,recoveryLocation});
export type SoftwareUpdateAction="status"|"notes"|"prompt"|"shown"|"enable"|"disable"|"tick"|"check"|"download"|"cancel"|"later"|"review"|"install";
export type ReleaseNotes=Readonly<{version:string;title:string;changes:readonly string[]}>;
export type SoftwareUpdateStatus=Readonly<{
  supported:boolean;testBuild:boolean;enabled:boolean;prompt:boolean;updated?:boolean;current:string;
  notesId?:string;notes?:ReleaseNotes;
  phase:"idle"|"checking"|"cancelled"|"available"|"downloading"|"verifying"|"ready"|"latest"|"error"|"preparing";
  version?:string;size?:number;received:number;error?:string;later?:string;windows:number;revision:number;dirty?:number;
}>;
export const desktopSoftwareUpdate=(action:SoftwareUpdateAction,confirmation?:{version:string;windows:number;save:boolean})=>
  invoke<SoftwareUpdateStatus>("desktop_software_update",{action,confirmation});
export const openDesktopFile=(copy=false,recent?:string)=>invoke<CanvasToolPayload>("desktop_open_project",{copy,recent});
export async function openMacProject(options:{copy?:boolean;recent?:string;pending?:boolean;markdownOnly?:boolean}={}){
  type Entry={fileId:string;fileName:string;encrypted?:boolean;hasData?:boolean;warning?:boolean;openError?:string;restoreLast?:boolean;recovery?:{key:string;draft?:unknown;copyOnly:boolean}};
  const picked=await invoke<{invitation:true}|Entry|null>("desktop_open_project",options);
  if(!picked)return;
  if("invitation" in picked)return "invitation" as const;
  const {fileId,fileName}=picked;
  const opening=({warning,recovery,hasData}:Entry):DesktopOpen=>({
    fileId,fileName,warning,restoreLast:picked.restoreLast,encrypted:picked.encrypted,
    read:hasData===false?undefined:()=>readDesktopProjectData(fileId),
    recovery:recovery&&{draft:recovery.draft,copyOnly:recovery.copyOnly,read:()=>readDesktopProjectData(fileId,recovery.key,invoke,true)},
  });
  return {...opening(picked),openError:picked.openError,
    unlock:picked.encrypted?async(password:string)=>opening(await invoke<Entry>("desktop_unlock_project",{fileId,password})):undefined,
    release:()=>invoke<void>("desktop_open_project",{release:fileId}),
    readMarkdownFiles:(markdownPaths:string[])=>invoke<[string,string][]>("desktop_project_data",{fileId,markdownPaths}),
  };
}
export async function unlockDesktopCopy(data:string|Blob,password:string){
  const secret=new TextEncoder().encode(password),length=new Uint8Array(4);
  new DataView(length.buffer).setUint32(0,secret.length,true);
  const frame=await new Blob([length,secret,typeof data==="string"?"":data]).arrayBuffer();
  secret.fill(0);
  try{
    return new Blob([await invoke<ArrayBuffer>("desktop_unlock_copy",frame,typeof data==="string"?
      {headers:{"x-mgcanvas-import":data}}:undefined)]);
  }finally{new Uint8Array(frame).fill(0);}
}
export async function openDesktopMindMap():Promise<File|undefined>{
  const bytes=new Uint8Array(await invoke<ArrayBuffer>("desktop_import_mindmap"));
  if(!bytes.length)return;
  const line=bytes.indexOf(10);
  if(line<=0)throw new Error("无法读取脑图文件。");
  const name=new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,line));
  return new File([bytes.subarray(line+1)],name);
}
export function copyDesktopImage(bytes:Uint8Array,mime:string,fileId?:string){
  const headers:Record<string,string>={"x-mgcanvas-format":mime};
  if(fileId)headers["x-mgcanvas-owner"]=fileId;
  return invoke<void>("desktop_copy_image",bytes,{headers});
}
export function saveDesktopExport(bytes:Uint8Array,format:MindMapExportFormat|"md"|"png"|"zip"|"html"|"mgcanvas"|"mgcanvas-editable"|"attachment",title:string,
    release?:{fileId:string;password?:string},ticket?:string){
  const name=title.toWellFormed();
  const suggestedName=format==="attachment"?name:Array.from(name).slice(0,120).join("");
  const headers:Record<string,string>={"x-mgcanvas-format":format,"x-mgcanvas-title":encodeURIComponent(suggestedName)};
  if(ticket)headers["x-mgcanvas-folder"]=ticket;
  const command=isMacApp()?"macos_export":"desktop_export_document";
  if(command==="macos_export"){
    const suffix=format==="attachment"?"":format==="mgcanvas-editable"?".mgcanvas":"."+format;
    headers["x-mgcanvas-name"]=macNameHeader(suggestedName+suffix);
  }
  if(release){
    headers["x-mgcanvas-owner"]=release.fileId;
    if(release.password!==undefined){
      const secret=new TextEncoder().encode(release.password),frame=new Uint8Array(4+secret.length+bytes.length);
      new DataView(frame.buffer).setUint32(0,secret.length,true);
      frame.set(secret,4);frame.set(bytes,4+secret.length);secret.fill(0);
      headers["x-mgcanvas-plaintext"]="1";
      return invoke<string|null>(command,frame,{headers}).finally(()=>frame.fill(0));
    }
    if(format!=="mgcanvas")headers["x-mgcanvas-confirmed"]="1";
  }
  return invoke<string|null>(command,bytes,{headers});
}
async function writeNativeProject<T>(command:string,args:Record<string,unknown>,archive?:Blob){
  if(!archive)return invoke<T>(command,args);
  // Bound each WebView2 request. The native side adopts the completed archive
  // only when the corresponding save or checkpoint is admitted.
  if(archive.size>PROJECT_TRANSFER_CHUNK&&!isMacApp()){
    const uploadId=crypto.randomUUID();
    for(let offset=0;offset<archive.size;offset+=PROJECT_TRANSFER_CHUNK){
      const chunk=await archive.slice(offset,offset+PROJECT_TRANSFER_CHUNK).arrayBuffer();
      await invoke<void>("desktop_project_upload",chunk,{headers:{"x-mgcanvas-upload":uploadId,
        "x-mgcanvas-offset":String(offset),"x-mgcanvas-size":String(archive.size)}});
    }
    return invoke<T>(command,{...args,uploadId});
  }
  const meta=new TextEncoder().encode(JSON.stringify(args)),header=new Uint8Array(4);
  new DataView(header.buffer).setUint32(0,meta.length,true);
  const frame=await new Blob([header,meta,archive]).arrayBuffer();
  if(!args.password)return invoke<T>(command,frame);
  meta.fill(0);
  try{return await invoke<T>(command,frame);}
  finally{new Uint8Array(frame).fill(0);}
}
export function saveDesktopProject(archive:Blob|undefined,fileId:string|undefined,suggestedName:string,mode:DesktopSaveMode,
    options:{emptyBoard:boolean;checkpoint?:string;manifest?:boolean;recreateMissing?:boolean;prepared?:string;password?:string;oldPassword?:string}){
  // Native filenames use the first 110 Unicode characters of the suggestion.
  return writeNativeProject<DesktopSavedProject|null>("desktop_save_project",
    {fileId,suggestedName:Array.from(suggestedName).slice(0,110).join(""),mode,...options},archive);
}
export const checkpointDesktop=(archive:Blob|undefined,fileId:string|undefined,draftId:string,draft?:unknown,manifest=false)=>
  writeNativeProject<CheckpointSaved>("desktop_checkpoint",{fileId,draftId,draft,...manifest&&{manifest}},archive);
export const bindDesktopProject=(previousId?:string,fileId?:string,draftId?:string)=>
  invoke<void>("desktop_bind_project",{previousId,fileId,draftId});
export const desktopProjectUpdate=(fileId:string,request:DesktopProjectUpdateRequest)=>
  invoke<DesktopProjectUpdate|null>("desktop_project_update",{fileId,request});
export async function readDesktopProjectData(fileId:string,revision?:string,transport:Invoke=invoke,recovery?:boolean,startupTail=false):Promise<Blob>{
  return new Blob([await transport<ArrayBuffer>("desktop_project_data",{fileId,revision,recovery,...startupTail&&{startupTail}})]);
}
export const listDesktopDrafts=()=>invoke<DesktopDraft[]>("desktop_drafts");
export const listTrashedNotes=()=>invoke<DesktopDraft[]>("desktop_drafts",{action:"trash"});
export const moveDesktopNote=({id,modified,deleted}:DesktopDraft)=>invoke<boolean>("desktop_drafts",{action:"move",draftId:id,modified,deleted});
export const migrateDesktopHistory=(fileId:string,cleanup=false)=>invoke<number>("desktop_drafts",{action:cleanup?"cleanup":"migrate",draftId:fileId});
export async function readDesktopDraft(draftId:string,password?:string):Promise<DesktopRecovery>{
  const frame=await invoke<ArrayBuffer>("desktop_drafts",{draftId,password});
  if(frame.byteLength<4)throw new Error("无法读取恢复文件。");
  const size=new DataView(frame).getUint32(0,true);
  if(4+size>frame.byteLength)throw new Error("无法读取恢复文件。");
  const meta:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(new Uint8Array(frame,4,size)));
  if(!isRecord(meta))throw new Error("无法读取恢复文件。");
  const blob=new Blob([new Uint8Array(frame,4+size)]);
  return {read:()=>blob,draft:meta.draft,copyOnly:meta.copyOnly===true};
}
