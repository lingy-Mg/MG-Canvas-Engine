import {isId,isRecord,objectById,readDocument} from "../core/document.ts";
import type {BoardAsset,BoardDocument,BoardObject,ValidatedDocument} from "../core/document.ts";
import {preservesLayerLocks} from "../session/layer-locks.ts";
import {diffDocuments} from "../core/history.ts";
import {applyRevision,replayRevision,revisionBetween,revisionKeys} from "../core/revision.ts";
import type {Revision} from "../core/revision.ts";
import {assertAsset,assetByteLimit,MAX_BOARD_ASSET_BYTES,sameAssetMetadata} from "../features/image-assets.ts";
import type {AssetPayload,AssetVault} from "../features/image-assets.ts";
import type {EditorSession} from "../session/editor.ts";
import {decodeBase64,encodeBase64} from "./project.ts";
import type {ProjectPackage} from "./project.ts";

type Files=Record<string,string>;
type Move=[string,number,number];
type Change={delta:Revision;files:Files;moves?:Move[]};
export type Snapshot={kind:"snapshot";seq:number;document:BoardDocument;files:Files};
export type ShareAccess=Readonly<{readOnly:boolean;revision:number}>;
export type Proposal={kind:"edit";base:number;ticket?:number;after?:number;accessRevision?:number}&Change;
export type Decision={kind:"commit";seq:number;author:number}&Change|{kind:"reject";seq:number;accessRevision?:number};
export type Ack={kind:"ack";seq:number;ticket:number};
export type SharedEditor={editor:EditorSession;vault:()=>AssetVault};
const invalid=():never=>{throw new Error("共享画板数据无效。");};
const number=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>=0;

export function readShareAccess(value:unknown):ShareAccess|undefined{
  if(value===undefined)return; // Older hosts always allow edits.
  if(!isRecord(value)||typeof value.readOnly!=="boolean"||!number(value.revision))return invalid();
  return {readOnly:value.readOnly,revision:Number(value.revision)};
}

function pack(vault:AssetVault,assets:readonly BoardAsset[]):Files{
  const files:Files=Object.create(null);
  for(const meta of assets){
    const asset=vault.get(meta.id);
    if(!asset)return invalid();
    files[meta.id]=encodeBase64(asset.bytes);
  }
  return files;
}

function unpack(files:Files,assets:readonly BoardAsset[]):AssetPayload[]{
  if(!isRecord(files)||Object.keys(files).length!==assets.length)return invalid();
  let left=MAX_BOARD_ASSET_BYTES;
  return assets.map(meta=>{
    const bytes=decodeBase64(files[meta.id],Math.min(left,assetByteLimit(meta)));
    assertAsset(meta,bytes);left-=bytes.length;
    return {meta,bytes};
  });
}

export function openSnapshot(snapshot:Snapshot):ProjectPackage{
  if(snapshot.kind!=="snapshot"||!number(snapshot.seq))return invalid();
  const document=readDocument(snapshot.document);
  if(document.schemaVersion===16)return invalid();
  return {document,assets:unpack(snapshot.files,Object.values(document.assets))};
}

export function changeAssets(edit:Change):AssetPayload[]{
  return unpack(edit.files,edit.delta.assets);
}

// The browser owns the decoded message until integration. Reuse its validated
// bytes after asynchronous image probing instead of decoding large files twice.
const probed=new WeakMap<Change,AssetPayload[]>();
export async function probeChange(edit:Change,check:(assets:AssetPayload[])=>Promise<void>){
  const assets=changeAssets(edit);
  await check(assets);
  probed.set(edit,assets);
}
function takeAssets(edit:Change){
  const assets=probed.get(edit);
  if(!assets)return changeAssets(edit);
  probed.delete(edit);
  return assets;
}

/** An absolute translation must have exactly the same non-position fields.
 * In particular, never repeat a large immutable topic tree or ink sample list. */
export function compactChange<T extends Change>(before:BoardDocument,edit:T):T{
  const moves:Move[]=[];
  const put=edit.delta.put.filter(item=>{
    const old=objectById(before,item.id);
    if(!old||!("at" in item||item.kind==="mindmap"))return true;
    const key=item.kind==="mindmap"?"origin":"at";
    const a=old as unknown as Record<string,unknown>,b=item as unknown as Record<string,unknown>;
    const keys=Object.keys(b);
    if(keys.length!==Object.keys(a).length||keys.some(k=>k!==key&&a[k]!==b[k]))return true;
    const {x,y}=item.kind==="mindmap"?item.origin:item.at;
    if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y))return true;
    moves.push([item.id,x,y]);return false;
  });
  return moves.length?{...edit,delta:{...edit.delta,put},moves}:edit;
}

function expand(before:BoardDocument,{delta,moves}:Change):Revision{
  if(moves===undefined)return delta;
  if(!Array.isArray(moves)||!moves.length||moves.length>before.order.length||!Array.isArray(delta.put))return invalid();
  const moved=moves.map((entry):BoardObject=>{
    if(!Array.isArray(entry)||entry.length!==3)return invalid();
    const [id,x,y]=entry;
    if(!isId(id)||!Number.isSafeInteger(x)||!Number.isSafeInteger(y))return invalid();
    const old=objectById(before,id);
    if(old?.kind==="mindmap")return {...old,origin:{x,y}};
    if(!old||!("at" in old))return invalid();
    return {...old,at:{x,y}};
  });
  return {...delta,put:[...moved,...delta.put]};
}

function integrate({editor,vault}:SharedEditor,doc:ValidatedDocument,assets:Iterable<AssetPayload>){
  if(doc.schemaVersion===16)return invalid();
  editor.integrate(doc,replayRevision,()=>{
    const storage=vault(),before=new Set(storage.assetIds());
    try{
      for(const asset of assets){
        if(!doc.assets[asset.meta.id])continue;
        const old=storage.get(asset.meta.id);
        if(!old)storage.restore(asset);
        else if(!sameAssetMetadata(old.meta,asset.meta)||old.bytes.length!==asset.bytes.length||
          !old.bytes.every((value,i)=>value===asset.bytes[i]))invalid();
      }
      for(const id of Object.keys(doc.assets))if(!storage.metadata(id))invalid();
    }catch(error){storage.retain(before);throw error;}
  });
}

function change(before:BoardDocument,after:BoardDocument,vault:AssetVault,validatedFiles?:Files):Change|undefined{
  if(after.schemaVersion===16)return invalid();
  const diff=diffDocuments(before,after);
  const delta=revisionBetween(before,after,diff);
  if(!revisionKeys(delta).length)return;
  return {delta,files:validatedFiles??pack(vault,delta.assets)};
}

/** The host serializes commits. A stale base is allowed for unrelated objects,
 * including concurrent appends. A structural reorder depends on the whole order. */
export class HostBoard {
  private board:SharedEditor;
  private head:BoardDocument;
  private seq=0;
  private modified=new Map<string,{seq:number;author:number}>();
  private previousOrderAuthorSeq=0;
  private linkedRevision=0;
  private accepted=new Map<number,{ticket:number;base:number;seq:number}>();
  private permissions:ShareAccess;
  constructor(board:SharedEditor,readOnly=false){
    this.board=board;this.head=board.editor.doc;
    this.permissions={readOnly,revision:0};
  }
  get access(){return this.permissions;}
  setReadOnly(readOnly:boolean){
    if(this.permissions.readOnly===readOnly)return;
    this.permissions={readOnly,revision:this.permissions.revision+1};
    this.accepted.clear();
  }
  denied(proposal:Proposal):Decision|undefined{
    const {accessRevision}=proposal;
    if(!this.access.readOnly&&(accessRevision===undefined||accessRevision===this.access.revision))return;
    return {kind:"reject",seq:this.seq,...number(accessRevision)&&{accessRevision}};
  }
  get document(){return this.head;}
  leave(member:number){this.accepted.delete(member);}
  snapshot():Snapshot{
    if(this.head.schemaVersion===16)return invalid();
    return {kind:"snapshot",seq:this.seq,document:this.head,files:pack(this.board.vault(),Object.values(this.head.assets))};
  }
  private accept(doc:BoardDocument,edit:Change,author:number):Decision{
    const seq=++this.seq;
    const stamp={seq,author};
    const previousOrder=this.modified.get("order");
    for(const key of revisionKeys(edit.delta))this.modified.set(key,stamp);
    if(edit.delta.order||edit.delta.remove.length||edit.delta.put.some(item=>!this.head.objects[item.id])){
      // A concurrent append may legally follow another person's reorder. It
      // cannot grant the appending member permission to undo that reorder.
      if(previousOrder&&previousOrder.author!==author)this.previousOrderAuthorSeq=previousOrder.seq;
      this.modified.set("order",stamp);
    }
    if(this.head.schemaVersion>=9||doc.schemaVersion>=9)this.linkedRevision=seq;
    this.head=doc;
    return {kind:"commit",seq,author,...edit};
  }
  local():Decision|undefined{
    const doc=this.board.editor.doc;
    if(this.head===doc)return;
    const edit=change(this.head,doc,this.board.vault());
    if(edit)return this.accept(doc,edit,0);
    this.head=doc;
  }
  receive(author:number,proposal:Proposal,realtime=false):Decision{
    const reject:Decision={kind:"reject",seq:this.seq};
    const {base,ticket,after}=proposal,previous=this.accepted.get(author);
    this.accepted.delete(author);
    // Check at integration, even if the edit arrived before a permission change
    // and was waiting for image validation or the host's current gesture.
    const denied=this.denied(proposal);
    if(denied)return denied;
    if(!number(base)||base>this.seq||proposal.kind!=="edit")return reject;
    if(realtime){
      if(!ticket||!number(ticket)||after!==undefined&&
        (!previous||previous.ticket!==after||base<previous.base||ticket!==after+1))return reject;
    }else if(after!==undefined||ticket!==undefined||proposal.moves!==undefined)return reject;
    let next:ValidatedDocument,assets:AssetPayload[];
    try{
      const delta=expand(this.head,proposal);
      // Only a contiguous, accepted chain may depend on its own earlier
      // writes. A rejection breaks the chain. Other authors still win races.
      if(revisionKeys(delta).some(key=>{
        const last=this.modified.get(key);
        return last&&last.seq>base&&(after===undefined||last.author!==author||
          key==="order"&&this.previousOrderAuthorSeq>base);
      }))return reject;
      // A script may read a different object than it writes. Without a complete read set,
      // accept only the current snapshot or an uninterrupted chain from that author.
      const stale=base<this.seq&&(after===undefined||previous?.seq!==this.seq);
      if(stale&&(this.head.schemaVersion>=9||base<this.linkedRevision))return reject;
      next=applyRevision(this.head,delta);
      if(stale&&next.schemaVersion>=9)return reject;
      if(this.head.layerLocks&&!preservesLayerLocks(this.head,next,diffDocuments(this.head,next),new Set(this.head.layerLocks.ids)))return reject;
      assets=takeAssets(proposal);
      integrate(this.board,next,assets);
    }catch{return reject;}
    const doc=this.board.editor.doc;
    const edit=change(this.head,doc,this.board.vault(),proposal.files);
    if(!edit)return reject;
    if(ticket)this.accepted.set(author,{ticket,base,seq:this.seq+1});
    return this.accept(doc,edit,author);
  }
}

/** Old peers serialize proposals. New peers pipeline a short chain of dependent
 * edits. Publish independent movements immediately. For conflicts and structural
 * changes, drain the chain before rebasing onto the complete ordered result. */
export class GuestBoard {
  private board:SharedEditor;
  private member:number;
  private seq:number;
  private confirmed:BoardDocument;
  private realtime:boolean;
  private sent:{doc:BoardDocument;proposal:Proposal}[]=[];
  private ticket=0;
  private deferred=false;
  private rejected:BoardDocument[]=[];
  private incoming=new Map<string,AssetPayload>();
  private access?:ShareAccess;
  constructor(board:SharedEditor,member:number,seq:number,realtime=false,access?:ShareAccess){
    this.board=board;this.member=member;this.seq=seq;this.confirmed=board.editor.doc;
    this.realtime=realtime;this.access=access;
  }
  get waiting(){return !!this.sent.length;}
  /** Delivered in commit order. All writes accepted before the switch have
   * already been acknowledged. Never retry the remaining edits on unlock. */
  setAccess(access:ShareAccess){
    if(this.access&&access.revision<=this.access.revision)return;
    this.access=access;
    if(!access.readOnly)return;
    this.sent=[];this.rejected=[];this.deferred=false;
    if(this.confirmed!==this.board.editor.doc){
      integrate(this.board,this.confirmed as ValidatedDocument,this.incoming.values());
      this.confirmed=this.board.editor.doc;
    }
    this.incoming.clear();
  }
  local():Proposal|undefined{
    if(this.access?.readOnly||this.board.editor.readOnly)return;
    const doc=this.board.editor.doc;
    const previous=this.sent.at(-1),before=previous?.doc??this.confirmed;
    if(before===doc||this.deferred||this.sent.length>=(this.realtime?6:1))return;
    // Keep at most one unacknowledged file payload in memory.
    if(this.sent.some(p=>p.proposal.delta.assets.length)&&before.assets!==doc.assets)return;
    const edit=change(before,doc,this.board.vault());
    if(!edit)return;
    const proposal:Proposal={kind:"edit",base:this.seq,...edit};
    if(this.access)proposal.accessRevision=this.access.revision;
    if(this.realtime){
      proposal.ticket=++this.ticket;
      if(previous)proposal.after=previous.proposal.ticket;
    }
    this.sent.push({doc,proposal});
    return this.realtime?compactChange(before,proposal):proposal;
  }
  private advance(edit:Change,delta=expand(this.confirmed,edit)){
    const doc=applyRevision(this.confirmed,delta);
    for(const asset of takeAssets(edit))this.incoming.set(asset.meta.id,asset);
    for(const id of edit.delta.drop)this.incoming.delete(id);
    this.confirmed=doc;this.seq++;
  }
  private followMovement(delta:Revision){
    // No ordering or resource changes commute implicitly. A movement must also
    // validate against every in-flight snapshot (e.g. bound connectors).
    if(!this.realtime||this.deferred||!delta.put.length||delta.put.length>128||
      delta.remove.length||delta.assets.length||delta.drop.length||delta.order||
      delta.groups!==undefined||delta.locks!==undefined||delta.theme!==undefined)return false;
    const moved=new Set(delta.put.map(item=>item.id));
    const local=this.board.editor.doc,last=this.sent.at(-1)!.doc;
    if(delta.put.some(item=>local.objects[item.id]!==last.objects[item.id])||
      this.sent.some(({proposal:{delta}})=>delta.put.some(item=>moved.has(item.id))||delta.remove.some(id=>moved.has(id))))return false;
    try{
      const next=this.sent.map(entry=>applyRevision(entry.doc,delta));
      const visible=last===local?next.at(-1)!:applyRevision(local,delta);
      integrate(this.board,visible,[]);
      this.sent.forEach((entry,i)=>{entry.doc=next[i];});
      return true;
    }catch{return false;}
  }
  receive(event:Decision|Ack):{conflict:boolean;next?:Proposal}{
    const first=this.sent[0];
    if(event.kind==="reject"){
      if(event.accessRevision!==undefined&&this.access&&event.accessRevision<this.access.revision)return {conflict:false};
      if(event.seq!==this.seq||!first)return invalid();
      this.rejected.push(first.doc);
      this.deferred=true;
    }else if(event.kind==="ack"){
      if(!this.realtime||!first||this.rejected.length||first.proposal.ticket!==event.ticket||event.seq!==this.seq+1)return invalid();
      if(!this.deferred){
        // No intervening commit: the already validated local snapshot is exact.
        this.confirmed=first.doc;this.seq++;this.sent.shift();
        return {conflict:false,next:this.local()};
      }
      this.advance(first.proposal);
    }else if(event.kind==="commit"){
      if(event.seq!==this.seq+1||!number(event.author)||
        event.author===this.member&&(!first||this.realtime)||!this.realtime&&event.moves!==undefined)return invalid();
      const delta=expand(this.confirmed,event);
      this.advance(event,delta);
      if(first&&event.author!==this.member){
        if(event.moves?.length===delta.put.length&&this.followMovement(delta))return {conflict:false};
        this.deferred=true;
        return {conflict:false};
      }
    }else return invalid();
    if(first)this.sent.shift();
    if(this.sent.length)return {conflict:false};
    return this.reconcile(first?.doc);
  }
  private reconcile(first:BoardDocument|undefined){
    let sent=this.rejected[0]??first;
    let conflict=!!this.rejected.length;
    let visible=this.confirmed as ValidatedDocument;
    // Retry independent follow-up operations separately. A second edit to a
    // rejected object must not discard a later edit to a different object.
    for(const local of [...this.rejected.slice(1),this.board.editor.doc]){
      if(!sent||sent===local)continue;
      const subsequent=revisionBetween(sent,local,diffDocuments(sent,local));
      const other=revisionBetween(sent,visible,diffDocuments(sent,visible));
      const touched=new Set(revisionKeys(other));
      if(touched.size&&(local.schemaVersion>=9||sent.schemaVersion>=9||visible.schemaVersion>=9)||
        revisionKeys(subsequent).some(key=>touched.has(key)))conflict=true;
      else try{visible=applyRevision(visible,subsequent);}catch{conflict=true;}
      sent=local;
    }
    this.deferred=false;this.rejected=[];
    integrate(this.board,visible,this.incoming.values());
    if(visible===this.confirmed)this.confirmed=this.board.editor.doc;
    this.incoming.clear();
    return {conflict,next:this.local()};
  }
}
