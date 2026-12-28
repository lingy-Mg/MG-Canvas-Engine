import {assertDocument} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "./project.ts";
import {checkedHead,checkedProject,DamagedCheckpoint} from "./workspace-store.ts";
import type {WorkspaceChanges,WorkspaceData,WorkspaceFrame,WorkspaceHead,WorkspaceStore} from "./workspace-store.ts";
import type {BoardVersions} from "./board-versions.ts";

const delay=280,maxDelay=1400;
export const workspaceVersionKey=(entry:string)=>"mg-canvas:workspace-version:"+entry;
const quotaError=(error:unknown)=>typeof error==="object"&&error!==null&&"name" in error&&error.name==="QuotaExceededError";
const unique=()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,"0")).join("");
type State="starting"|"ready"|"pending"|"saved"|"failed"|"quota"|"conflict"|"startup-edited"|"unavailable";
function changes(frame:WorkspaceFrame,prior?:WorkspaceFrame):WorkspaceChanges {
  return {document:frame.doc!==prior?.doc,assets:frame.vault!==prior?.vault||frame.doc.assets!==prior?.doc.assets};
}
function sameFrame(a:WorkspaceFrame,b:WorkspaceFrame|undefined):boolean {
  if(!b||a.doc!==b.doc||a.vault!==b.vault||a.androidBoardId!==b.androidBoardId||a.androidOrigin!==b.androidOrigin||a.lineage!==b.lineage||a.names?.title!==b.names?.title||a.names?.fileName!==b.names?.fileName||a.camera.zoom!==b.camera.zoom||
    a.camera.offset.x!==b.camera.offset.x||a.camera.offset.y!==b.camera.offset.y)return false;
  const d=a.draft,p=b.draft;
  return d===p||Boolean(d&&p&&d.value===p.value&&d.start===p.start&&d.end===p.end&&
    JSON.stringify(d.target)===JSON.stringify(p.target)&&JSON.stringify(d.style)===JSON.stringify(p.style));
}

/** One writer per page. The IndexedDB head is the authority across page and process lifetimes. */
export class WorkspaceRecovery {
  state:State="starting";
  rescued=false;
  private store?:WorkspaceStore;
  private base:string|null=null;
  private last?:WorkspaceFrame;
  private writing?:{frame:WorkspaceFrame;head:WorkspaceHead;serial:number};
  private serial=0;
  private durable=0;
  private quotaSerial?:number;
  private exitQuotaSerial?:number;
  private journal?:{serial:number;parents:(string|null)[]};
  private armed=false;
  private disposed=false;
  private retryJournal=false;
  private seedCopy=false;
  private timer?:ReturnType<typeof setTimeout>;
  private first=0;
  private eager=false;
  private queued=false;
  private prefix:string;
  private ownKey:string;
  private storage?:Storage;
  private capture:()=>WorkspaceFrame;
  private notify:()=>void;
  private inGesture:()=>boolean;
  private versions?:BoardVersions;
  private readonly versionKey:string;
  constructor(entry:string,storage:Storage|undefined,capture:()=>WorkspaceFrame,notify:()=>void,inGesture:()=>boolean,versions?:BoardVersions){
    this.versions=versions;
    this.versionKey=workspaceVersionKey(entry);
    this.prefix="mg-canvas:workspace-exit:"+encodeURIComponent(entry)+":";
    this.ownKey=this.prefix+unique();this.storage=storage;this.capture=capture;this.notify=notify;this.inGesture=inGesture;
  }
  private status(value:State){if(value!==this.state){this.state=value;if(!this.disposed)this.notify();}}
  get pending(){return this.serial!==this.durable;}
  get onReserve(){return Boolean(this.store?.onReserve?.());}
  /** A closing page leaves a synchronous, parent-tagged record until the browser finishes its transaction. */
  private newestJournal(saved:WorkspaceData|undefined,damaged?:DamagedCheckpoint){
    const candidates:{key:string;time:number;head:WorkspaceHead;project?:unknown;document?:unknown}[]=[],s=this.storage;
    if(!s||damaged&&!damaged.token)return;
    const parent=damaged?.token??saved?.head.token??null;
    const images=damaged?.assets??saved?.project.assets;
    let keys:string[];
    try{keys=Array.from({length:s.length},(_,i)=>s.key(i)).filter((k):k is string=>!!k&&k.startsWith(this.prefix));}catch{return;}
    for(const key of keys){try{
      const row=JSON.parse(s.getItem(key)??"null"),head=checkedHead(row.head);
      if(head.token===saved?.head.token){s.removeItem(key);continue;}
      if(!Array.isArray(row.parents)||!row.parents.includes(parent)){
        if(!damaged&&Date.now()-row.time>7*86400000)s.removeItem(key);
        continue;
      }
      if(Number.isFinite(row.time))candidates.push({key,time:row.time,head,project:row.project,document:row.document});
    }catch{/* A torn or unavailable exit record cannot displace a verified checkpoint. */}}
    candidates.sort((a,b)=>b.time-a.time||b.key.localeCompare(a.key));
    for(const row of candidates){try{
      const assets=typeof row.project==="string";
      const project=typeof row.project==="string"?decodeProject(row.project):row.document&&images?
        checkedProject(row.document,images):saved?.project;
      if(project)return {key:row.key,data:{head:row.head,project},changes:{document:assets||row.document!==undefined,assets}};
    }catch{/* Try the preceding compatible checkpoint. */}}
  }
  async prepare(backend:Promise<WorkspaceStore>):Promise<WorkspaceData|undefined>{
    try{
      let store=await backend,seed:WorkspaceData|undefined;
      if(this.disposed){store.close?.();return;}
      this.store=store;
      while(!this.disposed){
        let saved:WorkspaceData|undefined;
        try{saved=await store.read();}
        catch(error){
          if(this.disposed)return;
          if(!(error instanceof DamagedCheckpoint))throw error;
          const copy=this.newestJournal(undefined,error)?.data??error.fallback??seed;
          if(copy){
            const {androidBoardId,androidOrigin,standbyFor,...head}=copy.head;
            seed={head,project:copy.project};
          }
          // Neither the damaged record nor its exit journal grants permission
          // to overwrite it. A second failure starts a child of this branch.
          this.rescued=true;
          const token=error.token??error.fallback?.head.token??"orphan";
          const next=await store.fork?.(token).catch(()=>undefined);
          if(!next){
            if(!seed)throw error;
            this.status("unavailable");return seed;
          }
          if(this.disposed){next.close?.();return;}
          store.close?.();this.store=store=next;
          this.prefix=this.prefix.slice(0,-1)+"%00rescue%3A"+encodeURIComponent(token)+":";
          this.ownKey=this.prefix+unique();
          continue;
        }
        if(this.disposed)return;
        this.base=saved?.head.token??null;
        const journal=this.newestJournal(saved);
        if(!journal){
          if(saved)return saved;
          if(this.rescued&&!seed)throw new Error("无法恢复自动保存的现场。");
          this.seedCopy=Boolean(seed);return seed;
        }
        const {project,head}=journal.data;
        const frame={doc:project.document,vault:new AssetVault(project.assets),camera:head.camera};
        try{
          if(!await store.write(this.base,head,frame,journal.changes))continue;
          this.base=head.token;
          try{this.storage?.removeItem(journal.key);}catch{}
        }catch{this.retryJournal=true;}
        return this.disposed?undefined:journal.data;
      }
    }catch(error){if(this.disposed)return;this.status("unavailable");throw error;}
  }
  activate(restored:boolean,edited=false,eager=false){
    if(this.disposed||!this.store||this.state==="unavailable")return;
    this.armed=true;this.eager=eager;
    // A recovered seed is not yet present in the new store. Even a draft-only
    // first edit must write a self-contained board with all its assets.
    if(restored&&!this.retryJournal&&!this.seedCopy)this.last=this.capture();
    this.status(restored&&!this.seedCopy?"saved":"ready");
    if(edited||this.retryJournal)this.changed();
  }
  conflict(reason:"conflict"|"startup-edited"="conflict"){this.armed=false;clearTimeout(this.timer);this.status(reason);}
  /** Only document and draft edits start the timer. Capture samples the live camera when that edit is saved. */
  changed(){
    if(this.disposed||!this.armed)return;
    this.serial++;this.status("pending");
    this.first||=Date.now();
    if(this.eager||!this.writing)this.scheduleEdit();
  }
  private scheduleEdit(){
    if(!this.eager){this.schedule(Math.max(0,Math.min(delay,this.first+maxDelay-Date.now())));return;}
    // Let the synchronous edit finish installing its assets, origin and draft.
    // A phone may be stopped before even a short debounce timer gets to run.
    if(this.queued)return;
    this.queued=true;
    queueMicrotask(()=>{
      this.queued=false;
      if(this.disposed||!this.armed)return;
      if(!this.writing)this.flush();
      else if(this.writing.serial!==this.serial&&!this.inGesture()){
        // An older write may still be waiting for another tab's lock.
        const frame=this.capture();
        this.stageJournal(frame,this.head(frame),true);
      }
    });
  }
  private schedule(ms:number){clearTimeout(this.timer);this.timer=setTimeout(()=>this.flush(),ms);}
  private head(frame:WorkspaceFrame):WorkspaceHead {
    return {version:1,token:unique(),camera:frame.camera,draft:frame.draft,lineage:frame.lineage,...(frame.names?{names:frame.names}:{}),...(frame.androidBoardId?{androidBoardId:frame.androidBoardId}:{}),...(frame.androidOrigin?{androidOrigin:frame.androidOrigin}:{})};
  }
  flush(force=false){
    clearTimeout(this.timer);
    if(!this.armed||!this.store||!this.pending||this.writing||this.quotaSerial===this.serial)return;
    if(!force&&this.inGesture()){this.schedule(delay);return;}
    const frame=this.capture(),serial=this.serial;
    if(sameFrame(frame,this.last)){
      this.durable=serial;this.first=0;this.clearJournal();this.status("saved");return;
    }
    const head=this.head(frame),changed=changes(frame,this.last);
    // Android can stop a WebView without a pagehide event. Preserve the
    // edit before waiting for the pair lock or starting any IDB transaction.
    if(this.eager&&this.journal?.serial!==serial)this.stageJournal(frame,head,true);
    // A draft, pan, zoom or grant acknowledgement cannot displace a
    // distinct, committed version. A rejected primary save has no receipt.
    const record=changed.document||changed.assets?this.versions?.prepare(frame,key=>{
      // A locator only, never a grant or a document. A failed save cannot
      // redirect recovery to an unrelated board.
      try{this.storage?.setItem(this.versionKey,key);}catch{}
    }):undefined;
    this.writing={frame,head,serial};this.first=0;
    void this.store.write(this.base,head,frame,changed).then(matched=>{
      if(!matched){this.conflict();return;}
      this.base=head.token;this.last=frame;this.durable=serial;this.retryJournal=false;
      record?.();
      if(!this.pending){
        this.clearJournal();
        this.status("saved");
      }
    },error=>{
      const quota=quotaError(error);
      if(quota)this.quotaSerial=serial;
      this.status(quota?"quota":"failed");
    }).finally(()=>{
      this.writing=undefined;
      if(this.disposed){
        // A previous write may have been holding the final edit behind it when the viewport left.
        if(this.armed&&serial!==this.serial&&this.pending)this.flush(true);
        if(!this.writing)this.closeStore();
      }else if(this.armed&&this.pending&&this.quotaSerial!==this.serial){
        if(this.state==="failed"&&serial===this.serial)this.schedule(5000);
        else this.scheduleEdit();
      }
    });
  }
  private closeStore(){
    this.armed=false;this.store?.close?.();this.store=undefined;
  }
  /** Capture a pending draft while its editor is still mounted, then release this writer. */
  dispose(){
    if(this.disposed)return;
    this.disposed=true;clearTimeout(this.timer);
    if(this.armed&&this.pending){
      const final=this.capture();
      this.capture=()=>final;
      this.protectExit();
    }
    if(!this.writing)this.closeStore();
  }
  private clearJournal(){
    if(!this.journal)return;
    try{this.storage?.removeItem(this.ownKey);this.journal=undefined;}catch{}
  }
  protectExit():boolean {
    if(!this.armed)return false;
    if(!this.pending)return true;
    if(this.journal?.serial===this.serial&&this.journal.parents.includes(this.base)){this.flush(true);return true;}
    if(this.exitQuotaSerial===this.serial)return false;
    const frame=this.capture(),written=this.stageJournal(frame,this.head(frame),false);
    this.flush(true);return written;
  }
  private stageJournal(frame:WorkspaceFrame,head:WorkspaceHead,early:boolean){
    const parents=[this.base];
    let written=false;
    try{
      if(this.storage){
        const base=changes(frame,this.last),active=this.writing;
        const flight=active?changes(frame,active.frame):undefined;
        if(active)parents.push(active.head.token);
        // Keep worker-sized documents off the input thread. Draft-only
        // deltas still get a synchronous journal on very large boards.
        if(early&&(base.document||flight?.document)&&frame.doc.order.length>=10000)return false;
        // Never expand a large attachment into base64 on the lifecycle thread.
        // A delta against an in-flight asset set is valid only if that write lands.
        let includeAssets=base.assets||flight?.assets;
        if(includeAssets&&frame.vault.byteLength>3*1024*1024){
          if(!active||flight?.assets)return false;
          parents.shift();includeAssets=false;
        }
        checkedHead(head);
        if(!includeAssets&&(base.document||flight?.document))assertDocument(frame.doc);
        const data=includeAssets?{project:encodeProject(frame.doc,frame.vault)}:
          base.document||flight?.document?{document:frame.doc}:{};
        this.storage.setItem(this.ownKey,JSON.stringify({parents,head,time:Date.now(),...data}));
        this.journal={serial:this.serial,parents};written=true;
      }
    }catch(error){
      if(early)return false; // The primary store can still accept this edit.
      const quota=quotaError(error);
      if(quota)this.exitQuotaSerial=this.serial;
      this.status(quota?"quota":"failed");
    }
    return written;
  }
}
