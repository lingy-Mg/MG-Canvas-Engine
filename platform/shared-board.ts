import {isRecord,readDocument} from "../core/document.ts";
import type {BoardAsset,BoardDocument,ValidatedDocument} from "../core/document.ts";
import {diffDocuments} from "../core/history.ts";
import {applyRevision,replayRevision,revisionBetween,revisionKeys} from "../core/revision.ts";
import type {Revision} from "../core/revision.ts";
import {assertAsset,assetByteLimit,MAX_TOTAL_ASSET_BYTES,sameAssetMetadata} from "../features/image-assets.ts";
import type {AssetPayload,AssetVault} from "../features/image-assets.ts";
import type {EditorSession} from "../session/editor.ts";
import {decodeBase64,encodeBase64} from "./project.ts";
import type {ProjectPackage} from "./project.ts";

type Files=Record<string,string>;
type Change={delta:Revision;files:Files};
export type Snapshot={kind:"snapshot";seq:number;document:BoardDocument;files:Files};
export type Proposal={kind:"edit";base:number}&Change;
export type Decision={kind:"commit";seq:number;author:number}&Change|{kind:"reject";seq:number};
export type SharedEditor={editor:EditorSession;vault:()=>AssetVault};
const invalid=():never=>{throw new Error("共享画板数据无效。");};
const number=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>=0;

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
  let left=MAX_TOTAL_ASSET_BYTES;
  return assets.map(meta=>{
    const bytes=decodeBase64(files[meta.id],Math.min(left,assetByteLimit(meta)));
    assertAsset(meta,bytes);left-=bytes.length;
    return {meta,bytes};
  });
}

export function openSnapshot(snapshot:Snapshot):ProjectPackage{
  if(snapshot.kind!=="snapshot"||!number(snapshot.seq))return invalid();
  const document=readDocument(snapshot.document);
  return {document,assets:unpack(snapshot.files,Object.values(document.assets))};
}

export function changeAssets(edit:Change):AssetPayload[]{
  return unpack(edit.files,edit.delta.assets);
}

function integrate({editor,vault}:SharedEditor,doc:ValidatedDocument,assets:Iterable<AssetPayload>){
  editor.integrate(doc,replayRevision,()=>{
    const storage=vault(),before=new Set(storage.assetIds());
    try{
      for(const asset of assets){
        if(!doc.assets[asset.meta.id])continue;
        const old=storage.get(asset.meta.id);
        if(!old)storage.add(asset);
        else if(!sameAssetMetadata(old.meta,asset.meta)||old.bytes.length!==asset.bytes.length||
          !old.bytes.every((value,i)=>value===asset.bytes[i]))invalid();
      }
      for(const id of Object.keys(doc.assets))if(!storage.metadata(id))invalid();
    }catch(error){storage.retain(before);throw error;}
  });
}

function change(before:BoardDocument,after:BoardDocument,vault:AssetVault):Change|undefined{
  const diff=diffDocuments(before,after);
  const delta=revisionBetween(before,after,diff);
  if(!revisionKeys(delta).length)return;
  return {delta,files:pack(vault,delta.assets)};
}

/** The host serializes commits. A stale base is allowed for unrelated objects,
 * including concurrent appends. A structural reorder depends on the whole order. */
export class HostBoard {
  private board:SharedEditor;
  private head:BoardDocument;
  private seq=0;
  private modified=new Map<string,number>();
  constructor(board:SharedEditor){this.board=board;this.head=board.editor.doc;}
  snapshot():Snapshot{
    return {kind:"snapshot",seq:this.seq,document:this.head,files:pack(this.board.vault(),Object.values(this.head.assets))};
  }
  private accept(doc:BoardDocument,edit:Change,author:number):Decision{
    const seq=++this.seq;
    for(const key of revisionKeys(edit.delta))this.modified.set(key,seq);
    if(edit.delta.remove.length||edit.delta.put.some(item=>!this.head.objects[item.id]))this.modified.set("order",seq);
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
  receive(author:number,proposal:Proposal):Decision{
    const reject:Decision={kind:"reject",seq:this.seq};
    if(!number(proposal.base)||proposal.base>this.seq||proposal.kind!=="edit")return reject;
    const {delta,base}=proposal;
    let next:ValidatedDocument,assets:AssetPayload[];
    try{
      if(revisionKeys(delta).some(key=>(this.modified.get(key)??0)>base))return reject;
      next=applyRevision(this.head,delta);
      assets=changeAssets(proposal);
      integrate(this.board,next,assets);
    }catch{return reject;}
    const doc=this.board.editor.doc;
    const edit=change(this.head,doc,this.board.vault());
    return edit?this.accept(doc,edit,author):reject;
  }
}

/** One optimistic edit in flight per member. Later local edits are rebased
 * after the host replies, instead of replacing them with the acknowledged state. */
export class GuestBoard {
  private board:SharedEditor;
  private member:number;
  private seq:number;
  private confirmed:BoardDocument;
  private sent?:BoardDocument;
  private incoming=new Map<string,AssetPayload>();
  constructor(board:SharedEditor,member:number,seq:number){
    this.board=board;this.member=member;this.seq=seq;this.confirmed=board.editor.doc;
  }
  get waiting(){return !!this.sent;}
  local():Proposal|undefined{
    const doc=this.board.editor.doc;
    if(this.sent||this.confirmed===doc)return;
    const edit=change(this.confirmed,doc,this.board.vault());
    if(!edit)return;
    this.sent=doc;
    return {kind:"edit",base:this.seq,...edit};
  }
  receive(event:Decision):{conflict:boolean;next?:Proposal}{
    const sent=this.sent;
    let conflict=event.kind==="reject";
    if(event.kind==="commit"){
      if(event.seq!==this.seq+1||!number(event.author)||event.author===this.member&&!sent)return invalid();
      const doc=applyRevision(this.confirmed,event.delta);
      for(const asset of changeAssets(event))this.incoming.set(asset.meta.id,asset);
      for(const id of event.delta.drop)this.incoming.delete(id);
      this.confirmed=doc;this.seq=event.seq;
      if(sent&&event.author!==this.member)return {conflict:false};
    }else if(!conflict||event.seq!==this.seq||!sent)return invalid();
    let visible=this.confirmed as ValidatedDocument;
    const local=this.board.editor.doc;
    if(sent&&sent!==local){
      const subsequent=revisionBetween(sent,local,diffDocuments(sent,local));
      const other=revisionBetween(sent,visible,diffDocuments(sent,visible));
      const touched=new Set(revisionKeys(other));
      if(revisionKeys(subsequent).some(key=>touched.has(key)))conflict=true;
      else try{visible=applyRevision(visible,subsequent);}catch{conflict=true;}
    }
    this.sent=undefined;
    integrate(this.board,visible,this.incoming.values());
    if(visible===this.confirmed)this.confirmed=this.board.editor.doc;
    this.incoming.clear();
    return {conflict,next:this.local()};
  }
}
