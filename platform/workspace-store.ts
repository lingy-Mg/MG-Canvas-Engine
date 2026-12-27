import {DOCUMENT_SCHEMA_VERSIONS,isId,isMindLayout,isPoint,isRecord,readDocument} from "../core/document.ts";
import {validOrigin,type AndroidOrigin} from "./android-document.ts";
import type {BoardDocument,MindLayout} from "../core/document.ts";
import {validCellStyle} from "../core/table.ts";
import {calendarDay} from "../core/calendar-date.ts";
import {MAX_DAY_TEXT,validHolidayName} from "../core/calendar.ts";
import type {CellStyle} from "../core/table.ts";
import {validCardStyle} from "../core/card.ts";
import type {CardStyle} from "../core/card.ts";
import type {TextFace,TextPaint} from "../core/text-style.ts";
import {onGrid,ZOOM} from "../core/geometry.ts";
import type {Camera,Point} from "../core/geometry.ts";
import {assertAsset,AssetVault,MAX_TOTAL_ASSET_BYTES,sameAssetMetadata} from "../features/image-assets.ts";
import type {AssetPayload} from "../features/image-assets.ts";
import type {LegacyMatrixDraftTarget} from "../features/mindmap-legacy-draft.ts";
import {decodeProject,encodeProject,readProjectNames} from "./project.ts";
import type {ProjectNames,ProjectPackage} from "./project.ts";

export type DraftTarget =
  | {kind:"text";id:string;at?:Point}
  | {kind:"label";id:string}
  | {kind:"calendar";id:string;day:string;before:string;holiday?:string;beforeHoliday?:string}
  | {kind:"card";id:string;at:Point;content:CardStyle;fill:string;sourceMode?:boolean}
  | {kind:"cell";id:string;row:number;col:number;style?:CellStyle}
  | LegacyMatrixDraftTarget
  | {kind:"tree-cell";id:string;mapId:string;rootId:string;columnId:string;header:boolean}
  | {kind:"topic";mapId:string;id:string}
  | {kind:"child";mapId:string;id:string;relativeTo:string;side?:"left"|"right"}
  | {kind:"sibling";mapId:string;id:string;relativeTo:string;before?:true}
  | {kind:"map";mapId:string;id:string;at:Point;layout?:MindLayout};
export type DraftStyle=TextFace&TextPaint&Readonly<{fontSize:number;align:"left"|"center"|"right"}>;
export type TextDraft = Readonly<{target:DraftTarget;value:string;start:number;end:number;style?:DraftStyle}>;
export type WorkspaceHead = Readonly<{version:1;token:string;camera:Camera;draft?:TextDraft;lineage?:BoardDocument["schemaVersion"];names?:ProjectNames;androidBoardId?:string;androidOrigin?:AndroidOrigin}>;
export type WorkspaceData = Readonly<{head:WorkspaceHead;project:ProjectPackage}>;
export type WorkspaceFrame = Readonly<{doc:BoardDocument;vault:AssetVault;camera:Camera;draft?:TextDraft;lineage?:BoardDocument["schemaVersion"];names?:ProjectNames;androidBoardId?:string;androidOrigin?:AndroidOrigin}>;
export type WorkspaceChanges = Readonly<{document:boolean;assets:boolean}>;
export interface WorkspaceStore {
  read():Promise<WorkspaceData|undefined>;
  write(base:string|null,head:WorkspaceHead,frame:WorkspaceFrame,changes:WorkspaceChanges):Promise<boolean>;
  close?():void;
}

function validTarget(t:unknown):t is DraftTarget {
  if(!isRecord(t)||!isId(t.id))return false;
  if(t.kind==="label")return true;
  if(t.kind==="calendar")return calendarDay(t.day)!==undefined&&typeof t.before==="string"&&t.before.length<=MAX_DAY_TEXT&&
    (t.holiday===undefined&&t.beforeHoliday===undefined||validHolidayName(t.holiday)&&validHolidayName(t.beforeHoliday));
  if(t.kind==="card")return isPoint(t.at)&&onGrid(t.at)&&validCardStyle(t.content)&&typeof t.fill==="string"&&
    (t.sourceMode===undefined||typeof t.sourceMode==="boolean");
  if(t.kind==="cell")return Number.isSafeInteger(t.row)&&Number(t.row)>=0&&Number.isSafeInteger(t.col)&&Number(t.col)>=0&&
    (t.style===undefined||validCellStyle(t.style));
  if(t.kind==="text")return t.at===undefined||isPoint(t.at)&&onGrid(t.at);
  if(!isId(t.mapId))return false;
  if(t.kind==="matrix-cell")return isId(t.rootId)&&isId(t.columnId)&&Number.isSafeInteger(t.rowSlot)&&Number(t.rowSlot)>=0;
  if(t.kind==="tree-cell")return isId(t.rootId)&&isId(t.columnId)&&typeof t.header==="boolean"&&(!t.header||t.id===t.rootId);
  return t.kind==="topic"||t.kind==="child"&&isId(t.relativeTo)&&(t.side===undefined||t.side==="left"||t.side==="right")||
    t.kind==="sibling"&&isId(t.relativeTo)&&(t.before===undefined||t.before===true)||
    t.kind==="map"&&isPoint(t.at)&&onGrid(t.at)&&(t.layout===undefined||isMindLayout(t.layout));
}
export function checkedHead(value:unknown):WorkspaceHead {
  if(!isRecord(value)||value.version!==1||value.androidBoardId!==undefined&&!isId(value.androidBoardId)||!isId(value.token)||!isRecord(value.camera)||!isPoint(value.camera.offset)||
    value.androidOrigin!==undefined&&!validOrigin(value.androidOrigin)||
    typeof value.camera.zoom!=="number"||!(value.camera.zoom>0&&value.camera.zoom<=ZOOM.max)||
    value.lineage!==undefined&&(typeof value.lineage!=="number"||!DOCUMENT_SCHEMA_VERSIONS.some(version=>version===value.lineage)))throw new Error("自动保存的现场信息无效。");
  const draft=value.draft;
  if(draft!==undefined&&(!isRecord(draft)||!validTarget(draft.target)||typeof draft.value!=="string"||
    draft.target.kind==="calendar"&&(draft.value.length>MAX_DAY_TEXT||draft.value.includes("\r"))||
    !Number.isSafeInteger(draft.start)||!Number.isSafeInteger(draft.end)||Number(draft.start)<0||
    Number(draft.end)<Number(draft.start)||Number(draft.end)>draft.value.length))throw new Error("文字草稿无效。");
  const head=value as WorkspaceHead;
  return head.names===undefined?head:{...head,names:readProjectNames(head.names)};
}
export function checkedProject(data:unknown,images:unknown):ProjectPackage {
  const document=readDocument(data);
  if(!Array.isArray(images)||images.length!==Object.keys(document.assets).length)throw new Error("现场的图片清单不完整。");
  const seen=new Set<string>();let total=0;
  for(const item of images){
    const meta=document.assets[item?.meta?.id];
    if(!meta||seen.has(meta.id)||!(item.bytes instanceof Uint8Array)||!sameAssetMetadata(meta,item.meta))throw new Error("现场的资源不匹配。");
    total+=item.bytes.length;
    if(total>MAX_TOTAL_ASSET_BYTES)throw new Error("现场图片超出总容量。");
    assertAsset(meta,item.bytes);seen.add(meta.id);
  }
  return {document,assets:images};
}
export function imageRows(frame:WorkspaceFrame):AssetPayload[] {
  return Object.keys(frame.doc.assets).map(id=>{
    const row=frame.vault.get(id);if(!row)throw new Error("缺少图片原始数据。");return row;
  });
}
export type BackgroundWrite=(entry:string,base:string|null,head:WorkspaceHead,doc:BoardDocument)=>Promise<boolean|undefined>;
export function indexedWorkspace(factory:IDBFactory,entry:string,background?:BackgroundWrite):Promise<WorkspaceStore> {
  return new Promise((resolve,reject)=>{
    const open=factory.open("mg-canvas-workspaces",1);
    open.onupgradeneeded=()=>open.result.createObjectStore("sessions");
    open.onerror=()=>reject(open.error);open.onblocked=()=>reject(new Error("现场存储被占用。"));
    open.onsuccess=()=>{
      const db=open.result;db.onversionchange=()=>db.close();
      const key=(part:string)=>[entry,part];
      resolve({
        close:()=>db.close(),
        read:()=>new Promise((done,fail)=>{
          const tx=db.transaction("sessions","readonly"),s=tx.objectStore("sessions");
          const head=s.get(key("head")),doc=s.get(key("document")),assets=s.get(key("assets"));
          tx.onabort=()=>fail(tx.error);
          tx.oncomplete=()=>{try{
            if(head.result===undefined&&doc.result===undefined&&assets.result===undefined){done(undefined);return;}
            done({head:checkedHead(head.result),project:checkedProject(doc.result,assets.result)});
          }catch(error){fail(error);}};
        }),
        async write(base,head,frame,changes){
          if(background&&changes.document&&!changes.assets&&frame.doc.order.length>=10000){
            const saved=await background(entry,base,head,frame.doc);
            if(saved!==undefined)return saved;
          }
          return new Promise<boolean>((done,fail)=>{
            const tx=db.transaction("sessions","readwrite",{durability:"strict"}),s=tx.objectStore("sessions"),prior=s.get(key("head"));
            let matched=false;
            prior.onsuccess=()=>{try{
              if((prior.result===undefined?null:checkedHead(prior.result).token)!==base)return;
              if(changes.document)s.put(frame.doc,key("document"));
              if(changes.assets)s.put(imageRows(frame),key("assets"));
              s.put(head,key("head"));matched=true;
            }catch(error){tx.abort();fail(error);}};
            tx.onabort=()=>fail(tx.error??new Error("现场写入中止。"));tx.oncomplete=()=>done(matched);
          });
        },
      });
    };
  });
}

const LOCAL_SNAPSHOT="MG-CANVAS-LOCAL/2\n";
type LocalCheckpoint={head:WorkspaceHead;slot:0|1;docSlot?:0|1;assetToken?:string;project:string};

/** The asset slot itself commits a complete snapshot in one localStorage write. */
export function localWorkspace(storage:Storage,locks:LockManager,entry:string):WorkspaceStore {
  const key="mg-canvas:workspace-local:"+entry;
  const load=():LocalCheckpoint|undefined=>{
    const raw=storage.getItem(key),pointer=raw===null?undefined:JSON.parse(raw);
    const head=raw===null?undefined:checkedHead(pointer.head);
    if(pointer&&(pointer.slot!==0&&pointer.slot!==1||pointer.docSlot!==undefined&&pointer.docSlot!==0&&pointer.docSlot!==1))
      throw new Error("本地现场指针无效。");
    const slot:0|1=pointer?.slot??0;
    const project=storage.getItem(key+":"+slot);
    if(project?.startsWith(LOCAL_SNAPSHOT)){
      const line=project.indexOf("\n",LOCAL_SNAPSHOT.length);
      if(line<0)throw new Error("缺少自动保存的工程。");
      const assetHead=checkedHead(JSON.parse(project.slice(LOCAL_SNAPSHOT.length,line)));
      const current=Boolean(head&&pointer.assetToken===assetHead.token);
      return {head:current?head!:assetHead,slot,docSlot:current?pointer.docSlot:undefined,assetToken:assetHead.token,project:project.slice(line+1)};
    }
    if(!head)return;
    if(project===null)throw new Error("缺少自动保存的工程。");
    return {head,slot,docSlot:pointer.docSlot,project};
  };
  const discard=(suffix:string)=>{try{storage.removeItem(key+suffix);}catch{/* Neither slot is needed after publication. */}};
  return {
    read:()=>locks.request(key,()=>{
      const record=load();if(!record)return;
      let project=decodeProject(record.project);
      if(record.docSlot!==undefined){
        const doc=storage.getItem(key+":doc:"+record.docSlot);if(doc===null)throw new Error("缺少自动保存的画板。");
        project=checkedProject(JSON.parse(doc),project.assets);
      }
      return {head:record.head,project};
    }),
    write:(base,head,frame,changes)=>locks.request(key,()=>{
      const prior=load();if((prior?.head.token??null)!==base)return false;
      const slot=prior?.slot??0;
      let docSlot=prior?.docSlot;
      if(!prior||changes.assets){
        const project=encodeProject(frame.doc,frame.vault);
        discard(":"+(1-slot));
        if(docSlot!==0)discard(":doc:0");
        if(docSlot!==1)discard(":doc:1");
        // The old pointer and its document stay usable until this single write succeeds.
        storage.setItem(key+":"+slot,LOCAL_SNAPSHOT+JSON.stringify(head)+"\n"+project);
        if(docSlot!==undefined)discard(":doc:"+docSlot);
      }else{
        if(changes.document){
          docSlot=docSlot===0?1:0;
          storage.setItem(key+":doc:"+docSlot,JSON.stringify(frame.doc));
        }
        storage.setItem(key,JSON.stringify({head,slot,docSlot,assetToken:prior.assetToken}));
        if(docSlot!==undefined)discard(":doc:"+(1-docSlot));
      }
      return true;
    }),
  };
}

export function workspaceBackend(host:Window,entry:string,background?:BackgroundWrite):Promise<WorkspaceStore> {
  const local=()=>{try{return host.localStorage;}catch{return undefined;}};const storage=local();
  const marker="mg-canvas:workspace-backend:"+entry;
  let preferred:string|null=null;try{preferred=storage?.getItem(marker)??null;}catch{}
  const locks=host.navigator?.locks;
  if(preferred==="local")return storage&&locks?Promise.resolve(localWorkspace(storage,locks,entry)):
    Promise.reject(new Error("上次使用的本地现场暂时不可用。"));
  const remember=(kind:string)=>{try{storage?.setItem(marker,kind);}catch{}};
  return Promise.resolve().then(()=>indexedWorkspace(host.indexedDB,entry,background)).then(store=>{
    remember("indexed");return store;
  },error=>{
    if(!storage||!locks||preferred==="indexed")throw error;
    remember("local");return localWorkspace(storage,locks,entry);
  });
}
