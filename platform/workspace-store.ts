import {assertDocument,DOCUMENT_SCHEMA_VERSIONS,isId,isMindLayout,isPoint,isRecord,readDocument} from "../core/document.ts";
import {previousKey,replaceLocalSnapshot} from "./store.ts";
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
import {decodeProject,encodeProject,readProjectNames} from "./project.ts";
import type {ProjectNames,ProjectPackage} from "./project.ts";

export type DraftTarget =
  | {kind:"text";id:string;at?:Point}
  | {kind:"label";id:string}
  | {kind:"calendar";id:string;day:string;before:string;holiday?:string;beforeHoliday?:string}
  | {kind:"card";id:string;at:Point;content:CardStyle;fill:string;sourceMode?:boolean}
  | {kind:"cell";id:string;row:number;col:number;style?:CellStyle}
  | {kind:"topic";mapId:string;id:string}
  | {kind:"child";mapId:string;id:string;relativeTo:string;side?:"left"|"right"}
  | {kind:"sibling";mapId:string;id:string;relativeTo:string;before?:true}
  | {kind:"map";mapId:string;id:string;at:Point;layout?:MindLayout};
export type DraftStyle=TextFace&TextPaint&Readonly<{fontSize:number;align:"left"|"center"|"right"}>;
export type TextDraft = Readonly<{target:DraftTarget;value:string;start:number;end:number;style?:DraftStyle}>;
export type WorkspaceHead = Readonly<{version:1;token:string;camera:Camera;draft?:TextDraft;lineage?:BoardDocument["schemaVersion"];names?:ProjectNames;androidBoardId?:string;androidOrigin?:AndroidOrigin;standbyFor?:string|null;
  rejoined?:Readonly<{token:string;source:string|null}>}>;
export type WorkspaceData = Readonly<{head:WorkspaceHead;project:ProjectPackage}>;
export type WorkspaceFrame = Readonly<{doc:BoardDocument;vault:AssetVault;camera:Camera;draft?:TextDraft;lineage?:BoardDocument["schemaVersion"];names?:ProjectNames;androidBoardId?:string;androidOrigin?:AndroidOrigin}>;
export type WorkspaceChanges = Readonly<{document:boolean;assets:boolean}>;
export interface WorkspaceStore {
  read():Promise<WorkspaceData|undefined>;
  write(base:string|null,head:WorkspaceHead,frame:WorkspaceFrame,changes:WorkspaceChanges):Promise<boolean>;
  peek?():Promise<WorkspaceHead|undefined>;
  fork?(token:string):Promise<WorkspaceStore>;
  onReserve?():boolean;
  close?():void;
}
// A pathname and board id cannot contain a literal NUL. A branch never shares
// a key with its source, another path, or the next generation of that source.
const branch=(entry:string,token:string)=>entry+"\0rescue:"+token;

function validMindTarget(t:Record<string,unknown>){
  if(!isId(t.mapId))return false;
  return t.kind==="topic"||t.kind==="child"&&isId(t.relativeTo)&&(t.side===undefined||t.side==="left"||t.side==="right")||
    t.kind==="sibling"&&isId(t.relativeTo)&&(t.before===undefined||t.before===true)||
    t.kind==="map"&&isPoint(t.at)&&onGrid(t.at)&&(t.layout===undefined||isMindLayout(t.layout));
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
  return validMindTarget(t);
}
function checkDraft(draft:unknown){
  if(draft!==undefined&&(!isRecord(draft)||!validTarget(draft.target)||typeof draft.value!=="string"||
    draft.target.kind==="calendar"&&(draft.value.length>MAX_DAY_TEXT||draft.value.includes("\r"))||
    !Number.isSafeInteger(draft.start)||!Number.isSafeInteger(draft.end)||Number(draft.start)<0||
    Number(draft.end)<Number(draft.start)||Number(draft.end)>draft.value.length))throw new Error("文字草稿无效。");
}
export function checkedHead(value:unknown):WorkspaceHead {
  if(!isRecord(value)||value.version!==1||value.androidBoardId!==undefined&&!isId(value.androidBoardId)||!isId(value.token)||!isRecord(value.camera)||!isPoint(value.camera.offset)||
    value.standbyFor!==undefined&&value.standbyFor!==null&&!isId(value.standbyFor)||
    value.rejoined!==undefined&&(!isRecord(value.rejoined)||!isId(value.rejoined.token)||
      value.rejoined.source!==null&&!isId(value.rejoined.source))||
    value.androidOrigin!==undefined&&!validOrigin(value.androidOrigin)||
    typeof value.camera.zoom!=="number"||!(value.camera.zoom>0&&value.camera.zoom<=ZOOM.max)||
    value.lineage!==undefined&&(typeof value.lineage!=="number"||!DOCUMENT_SCHEMA_VERSIONS.some(version=>version===value.lineage)))throw new Error("自动保存的现场信息无效。");
  checkDraft(value.draft);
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
    const row=frame.vault.get(id);if(!row)throw new Error("缺少图片原始数据。");
    if(!sameAssetMetadata(frame.doc.assets[id],row.meta))throw new Error("现场的资源不匹配。");
    return row;
  });
}

// A damaged primary must never grant a write token, including when a usable
// document survives. The caller may still replay an exit record for this token.
export class DamagedCheckpoint extends Error {
  token?:string;
  assets?:unknown;
  fallback?:WorkspaceData;
  constructor(head:unknown,assets?:unknown){
    super("自动保存的现场读取失败。");
    if(isRecord(head)&&isId(head.token))this.token=head.token;
    this.assets=assets;
  }
  retain(head:unknown,project:ProjectPackage){
    try{this.fallback={head:checkedHead(head),project};}
    catch{
      // A malformed draft or camera must not hide a complete, verified board.
      this.fallback={head:{version:1,token:"rescue",camera:{offset:{x:0,y:0},zoom:1}},project};
    }
  }
}

export type BackgroundWrite=(entry:string,base:string|null,head:WorkspaceHead,doc:BoardDocument)=>Promise<boolean|undefined>;
export function indexedWorkspace(factory:IDBFactory,entry:string,background?:BackgroundWrite):Promise<WorkspaceStore> {
  return new Promise((resolve,reject)=>{
    const open=factory.open("mg-canvas-workspaces",1);
    open.onupgradeneeded=()=>open.result.createObjectStore("sessions");
    let blocked=false;
    open.onerror=()=>reject(open.error);open.onblocked=()=>{blocked=true;reject(new Error("现场存储被占用。"));};
    open.onsuccess=()=>{
      if(blocked){open.result.close();return;}
      const db=open.result;db.onversionchange=()=>db.close();
      const key=(part:string)=>[entry,part];
      const read=(keys:string[],probe?:string)=>new Promise<unknown[]>((done,fail)=>{
        const tx=db.transaction("sessions","readonly"),s=tx.objectStore("sessions");
        const requests=keys.map(part=>s.get(key(part)));
        if(probe)requests.push(s.getKey(key(probe)));
        tx.onabort=()=>fail(tx.error);
        tx.oncomplete=()=>done(requests.map(request=>request.result));
      });
      resolve({
        close:()=>db.close(),
        fork:token=>indexedWorkspace(factory,branch(entry,token),background),
        async peek(){
          const [head]=await read(["head"]);
          return head===undefined?undefined:checkedHead(head);
        },
        async read(){
          const values=await read(["head","document","assets"],"previous");
          if(values.every(row=>row===undefined))return;
          const [head,doc,assets]=values;
          let project:ProjectPackage;
          try{project=checkedProject(doc,assets);}
          catch{
            // Only a failed primary read pays for loading the backup. Match
            // mirrors by token so an older app or concurrent tab cannot mix
            // unrelated bytes with a document having the same asset ids.
            const [previous,mirror]=await read(["previous","mirror"]).catch(()=>[]);
            const damaged=new DamagedCheckpoint(head,assets);
            const validMirror=isRecord(mirror)&&isId(mirror.token);
            if(validMirror&&isRecord(head)&&mirror.token===head.mirror){
              damaged.assets=mirror.assets;
              try{damaged.retain(head,checkedProject(doc,mirror.assets));}catch{}
            }
            if(!damaged.fallback&&isRecord(previous)){
              const token=isRecord(previous.head)?previous.head.mirror:undefined;
              const rows=previous.assets??(validMirror&&mirror.token===token?mirror.assets:
                isId(token)&&isRecord(head)&&head.mirror===token?assets:undefined);
              try{damaged.retain(previous.head,checkedProject(previous.doc,rows));}catch{}
            }
            throw damaged;
          }
          try{return {head:checkedHead(head),project};}
          catch{
            const error=new DamagedCheckpoint(head,assets);
            error.retain(head,project);throw error;
          }
        },
        async write(base,head,frame,changes){
          if(background&&changes.document&&!changes.assets&&frame.doc.order.length>=10000){
            const saved=await background(entry,base,head,frame.doc);
            if(saved!==undefined)return saved;
          }
          checkedHead(head);
          if(changes.document||changes.assets)assertDocument(frame.doc);
          const rows=changes.assets?imageRows(frame):undefined;
          return new Promise<boolean>((done,fail)=>{
            const tx=db.transaction("sessions","readwrite",{durability:"strict"}),s=tx.objectStore("sessions"),prior=s.get(key("head"));
            let matched=false;
            // Rotate only on a board change. Typing drafts updates the head
            // without displacing the last distinct board or copying images.
            const publish=(previous?:IDBRequest,assets?:IDBRequest)=>{try{
              // Migrate a pre-mirror session on its first board change. After
              // that, document-only edits never read or write resource bytes.
              const copied=rows??assets?.result;
              const mirror=copied?head.token:prior.result?.mirror;
              if(previous){
                if(previous.result===undefined||assets&&assets.result===undefined)throw new Error("缺少自动保存的工程。");
                s.put({head:changes.assets?prior.result:{...prior.result,mirror},doc:previous.result,
                  assets:changes.assets?assets?.result:undefined},key("previous"));
              }
              if(copied)s.put({token:mirror,assets:copied},key("mirror"));
              if(changes.document)s.put(frame.doc,key("document"));
              if(rows)s.put(rows,key("assets"));
              s.put({...head,mirror},key("head"));matched=true;
            }catch(error){tx.abort();fail(error);}};
            prior.onsuccess=()=>{try{
              if((prior.result===undefined?null:checkedHead(prior.result).token)!==base)return;
              if(base===null||!changes.document&&!changes.assets){publish();return;}
              const previous=s.get(key("document"));
              const assets=changes.assets||!prior.result.mirror?s.get(key("assets")):undefined;
              (assets??previous).onsuccess=()=>publish(previous,assets);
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
    const head=pointer?.head;
    if(pointer&&(pointer.slot!==0&&pointer.slot!==1||pointer.docSlot!==undefined&&pointer.docSlot!==0&&pointer.docSlot!==1))
      throw new Error("本地现场指针无效。");
    const slot:0|1=pointer?.slot??0;
    const project=storage.getItem(key+":"+slot);
    if(project?.startsWith(LOCAL_SNAPSHOT)){
      const line=project.indexOf("\n",LOCAL_SNAPSHOT.length);
      if(line<0)throw new Error("缺少自动保存的工程。");
      const assetHead=JSON.parse(project.slice(LOCAL_SNAPSHOT.length,line));
      const current=Boolean(pointer&&pointer.assetToken===assetHead.token);
      return {head:current?head!:assetHead,slot,docSlot:current?pointer.docSlot:undefined,assetToken:assetHead.token,project:project.slice(line+1)};
    }
    if(!head)return;
    if(project===null)throw new Error("缺少自动保存的工程。");
    return {head,slot,docSlot:pointer.docSlot,project};
  };
  function documentOf(record:LocalCheckpoint){
    if(record.docSlot===undefined)return;
    const doc=storage.getItem(key+":doc:"+record.docSlot);
    if(doc===null)throw new Error("缺少自动保存的画板。");
    return doc;
  }
  function restore(){
    let record:LocalCheckpoint|undefined,project:ProjectPackage|undefined;
    try{
      record=load();
      if(!record){
        if(storage.getItem(previousKey(key))===null)return;
        throw new Error("缺少自动保存的工程。");
      }
      project=decodeProject(record.project);
      const doc=documentOf(record);
      if(doc!==undefined)project=checkedProject(JSON.parse(doc),project.assets);
      try{return {head:checkedHead(record.head),project};}
      catch{
        const error=new DamagedCheckpoint(record.head,project.assets);
        error.retain(record.head,project);throw error;
      }
    }catch(cause){
      if(cause instanceof DamagedCheckpoint)throw cause;
      const error=new DamagedCheckpoint(record?.head,project?.assets);
      try{
        const previous=JSON.parse(storage.getItem(previousKey(key))??"null");
        if(previous){
          const base=decodeProject(previous.project);
          error.retain(previous.head,previous.doc===undefined?base:checkedProject(JSON.parse(previous.doc),base.assets));
        }
      }catch{/* The asset slot itself can still contain a complete board. */}
      if(!error.fallback&&project)error.retain(record?.docSlot===undefined?record?.head:undefined,project);
      throw error;
    }
  }
  const discard=(suffix:string)=>{try{storage.removeItem(key+suffix);}catch{/* Neither slot is needed after publication. */}};
  return {
    fork:async token=>localWorkspace(storage,locks,branch(entry,token)),
    peek:()=>locks.request(key,()=>{
      const prior=load();return prior?checkedHead(prior.head):undefined;
    }),
    read:()=>locks.request(key,restore),
    write:(base,head,frame,changes)=>locks.request(key,()=>{
      const prior=load();if((prior?checkedHead(prior.head).token:null)!==base)return false;
      checkedHead(head);
      const slot=prior?.slot??0;
      let docSlot=prior?.docSlot;
      const previous=prior&&(changes.document||changes.assets)?JSON.stringify({head:prior.head,
        doc:documentOf(prior),project:prior.project}):undefined;
      if(!prior||changes.assets){
        const project=encodeProject(frame.doc,frame.vault);
        discard(":"+(1-slot));
        if(docSlot!==0)discard(":doc:0");
        if(docSlot!==1)discard(":doc:1");
        // The old pointer and its document stay usable until this single write succeeds.
        replaceLocalSnapshot(storage,key,previous,()=>storage.setItem(key+":"+slot,LOCAL_SNAPSHOT+JSON.stringify(head)+"\n"+project));
        if(docSlot!==undefined)discard(":doc:"+docSlot);
      }else{
        if(changes.document){
          docSlot=docSlot===0?1:0;
          const doc=JSON.stringify(frame.doc);
          assertDocument(JSON.parse(doc));
          storage.setItem(key+":doc:"+docSlot,doc);
        }
        replaceLocalSnapshot(storage,key,previous,()=>storage.setItem(key,JSON.stringify({head,slot,docSlot,assetToken:prior.assetToken})));
        if(docSlot!==undefined)discard(":doc:"+(1-docSlot));
      }
      return true;
    }),
  };
}

// The Web Lock fences the handoff between two independently atomic stores.
// standbyFor is the exact primary token the reserve was copied from. Once its
// token advances independently, writers still on that primary must stop.
export function pairedWorkspace(entry:string,locks:LockManager,primary:WorkspaceStore|undefined,
    reserve:WorkspaceStore,localReserve:boolean):WorkspaceStore{
  const lock="mg-canvas:workspace-pair:"+entry;
  let switched=false,source:string|null=null;
  const peek=async(store:WorkspaceStore)=>store.peek?store.peek():(await store.read())?.head;
  const writeReserve:WorkspaceStore["write"]=async(base,head,frame,changes)=>{
    if(primary){
      const token=await peek(primary).then(h=>h?.token??null,()=>source);
      if(token!==null&&token!==source)return false;
    }
    try{return await reserve.write(base,{...head,standbyFor:source},frame,changes);}
    catch(error){
      if(!primary)throw error;
      // A second outage may fill the reserve after the primary recovers.
      // Rejoin only after verifying both the complete original and the
      // reserve CAS token. A damaged primary never reaches this path.
      let anchor:WorkspaceData|undefined;
      try{anchor=await primary.read();}catch{throw error;}
      if((anchor?.head.token??null)!==source)throw error;
      const prior=await peek(reserve);
      if(!prior||prior.token!==base||prior.standbyFor!==source)return false;
      // Persist the exact reserve generation included in the new primary.
      // The reserve may still be full for several saves or across a restart.
      const rejoined={token:prior.token,source};
      if(!await primary.write(source,{...head,rejoined},frame,{document:true,assets:true}))return false;
      switched=false;return true;
    }
  };
  return {
    close(){primary?.close?.();reserve.close?.();},
    onReserve:()=>switched,
    read:()=>locks.request(lock,async()=>{
      let saved:WorkspaceData|undefined,problem:unknown;
      try{saved=await primary?.read();}catch(error){problem=error;}
      const head=await peek(reserve).catch(()=>undefined);
      const token=saved?.head.token;
      const ahead=head&&head.standbyFor!==head.token;
      if(!saved||ahead&&head.standbyFor===token){
        let copy:WorkspaceData|undefined;
        try{copy=await reserve.read();}
        catch(error){
          if(ahead||!saved&&!problem)throw error;
        }
        if(problem instanceof DamagedCheckpoint){
          // The original remains quarantined. Prefer an intact mirror over
          // the previous generation, never a stale mirror over a newer board.
          if(copy&&(copy.head.standbyFor===problem.token||!problem.fallback)){
            problem.fallback=copy;
            if(copy.head.standbyFor===problem.token)problem.assets=copy.project.assets;
          }
          throw problem;
        }
        if(copy){
          switched=true;source=copy.head.standbyFor??null;
          if(!saved){
            const {androidOrigin,androidBoardId,...detached}=copy.head;
            return {head:detached,project:copy.project};
          }
          return copy;
        }
      }
      if(problem)throw problem;
      if(!primary)throw new Error("上次使用的本地现场暂时不可用。");
      switched=false;return saved;
    }),
    write:(base,head,frame,changes)=>locks.request(lock,async()=>{
      if(switched)return writeReserve(base,head,frame,changes);
      if(!primary)throw new Error("上次使用的本地现场暂时不可用。");
      let prior:WorkspaceHead|undefined,readable=true;
      try{prior=await peek(reserve);}catch{readable=false;}
      let rejoined:WorkspaceHead["rejoined"];
      if(!readable||prior&&prior.standbyFor!==prior.token){
        if(prior&&prior.standbyFor===base)return false;
        const anchor=await peek(primary).catch(()=>undefined);
        if(anchor?.token===base)rejoined=anchor.rejoined;
        // Only the exact branch incorporated by a verified rejoin is safe to
        // refresh. A peer could have advanced the reserve independently.
        if(prior&&(!rejoined||prior.token!==rejoined.token||prior.standbyFor!==rejoined.source))readable=false;
      }
      const contiguous=prior&&prior.token===base;
      const canCopy=readable&&(!localReserve||frame.vault.byteLength<=3*1024*1024);
      const duplicate=(standbyFor:string|null)=>reserve.write(prior?.token??null,{...head,standbyFor},frame,
        contiguous?changes:{document:true,assets:true});
      try{
        if(!await primary.write(base,rejoined?{...head,rejoined}:head,frame,changes))return false;
      }catch(error){
        if(!canCopy)throw error;
        // A storage exception is not a CAS success. Check that another tab
        // has not advanced the primary before publishing a recovery branch.
        let current:WorkspaceHead|undefined;
        try{current=await peek(primary);}catch{if(!contiguous)throw error;current=prior;}
        if((current?.token??null)!==base)return false;
        if(!await duplicate(base))return false;
        source=base;switched=true;return true;
      }
      // A small independent copy is best-effort. Quota in one backend must
      // not invalidate an already committed transaction in the other.
      if(canCopy)await duplicate(head.token).catch(()=>false);
      return true;
    }),
  };
}

export async function workspaceBackend(host:Window,entry:string,background?:BackgroundWrite):Promise<WorkspaceStore> {
  let storage:Storage|undefined;try{storage=host.localStorage;}catch{}
  const marker="mg-canvas:workspace-backend:"+entry;
  let preferred:string|null=null;try{preferred=storage?.getItem(marker)??null;}catch{}
  const locks=host.navigator?.locks;
  if(!storage||!locks){
    if(preferred==="local")throw new Error("上次使用的本地现场暂时不可用。");
    return indexedWorkspace(host.indexedDB,entry,background);
  }
  const open=async(name:string,localFirst:boolean):Promise<WorkspaceStore>=>{
    const spare=name+"\0standby";
    const indexed=await Promise.resolve().then(()=>indexedWorkspace(host.indexedDB,localFirst?spare:name,background)).catch(()=>undefined);
    if(!indexed&&preferred===null&&name===entry)localFirst=true;
    if(name===entry&&preferred===null){
      try{storage.setItem(marker,localFirst?"local":"indexed");}catch{}
    }
    const local=localWorkspace(storage,locks,localFirst?name:spare);
    const store=localFirst?(indexed?pairedWorkspace(name,locks,local,indexed,false):local):
      pairedWorkspace(name,locks,indexed,local,true);
    // A branch can outlive even the header that identified its source. Keep
    // a small locator outside IndexedDB so a subsequent database outage can
    // still find the branch's reserve. A healthy primary always wins.
    const locator="mg-canvas:workspace-branch:"+name,read=store.read;
    store.read=async()=>{
      let token:string|null=null;
      try{token=storage.getItem(locator);}catch{}
      if(!isId(token))return read();
      let saved:WorkspaceData|undefined;
      try{saved=await read();}
      catch(error){
        if(error instanceof DamagedCheckpoint){error.token??=token;throw error;}
        if(indexed)throw error;
      }
      if(saved&&(!store.onReserve?.()||saved.head.token!==token&&saved.head.standbyFor!==token))return saved;
      const missing=new DamagedCheckpoint({token},saved?.project.assets);
      missing.fallback=saved;throw missing;
    };
    store.fork=async token=>{
      const child=await open(branch(name,token),localFirst),write=child.write;
      child.write=async(...args)=>{
        const saved=await write(...args);
        if(saved)try{storage.setItem(locator,token);}catch{}
        return saved;
      };
      return child;
    };
    return store;
  };
  return open(entry,preferred==="local");
}
